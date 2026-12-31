/**
 * Cheat Injection Module
 *
 * Handles Chrome DevTools Protocol interception and script modification for injecting
 * cheat functionality into the game. Intercepts specific script requests, modifies their
 * content to include cheat hooks, and manages the injection of cheat code into the game context.
 */

const CDP = require("chrome-remote-interface");
const fs = require("fs").promises;
const { getRuntimePath } = require("../utils/runtimePaths");
const { objToString } = require("../utils/helpers");
const { gameKey, automationSwitched } = require("../server/wsServer");
const { createLogger } = require("../utils/logger");
const { noteCommand, noteGameError } = require("../supportReport");
const { saveConfiguration } = require("../config/configManager");

const log = createLogger("Injection");

/**
 * Set up CDP interception and inject cheats into the game
 * @param {string|undefined} hook - the game page's WebSocket URL; none for the Steam game, whose only page is the game
 * @param {Object} config - Configuration object containing injection settings
 * @param {Array} startupCheats - Array of cheat names to run on startup
 * @param {Object} cheatConfig - Configuration for individual cheats
 * @param {number} cdpPort - CDP port number
 * @returns {Promise<Object>} CDP client instance
 */
async function setupIntercept(hook, config, startupCheats, cheatConfig, cdpPort) {
    // Without a target the library takes the browser's first tab: a menu tab listed before the game got the cheats.
    const client = await CDP({ target: hook, port: cdpPort });
    try {
        await intercept(client, config, startupCheats, cheatConfig);
        return client;
    } catch (error) {
        // Nobody else holds this connection yet: left open, it would keep working on the game beside a Try again's.
        client.close().catch(() => {});
        throw error;
    }
}

async function intercept(client, config, startupCheats, cheatConfig) {
    const { DOM, Page, Network, Runtime, Fetch } = client;
    log.info("Setting up cheat injection");

    const cheatsPath = getRuntimePath("cheats.js");
    const cheats = await fs.readFile(cheatsPath, "utf8");
    // Built on every load from the live settings, so a reloaded game gets the ones changed since startup.
    const injectedScript = () =>
        `let startupCheats = ${JSON.stringify(startupCheats)};\n` +
        `let cheatConfig = ${objToString(cheatConfig)};\n` +
        `let webPort = ${config.webPort};\n` +
        `let pinnedCheats = ${JSON.stringify(config.pinnedCheats ?? [])};\n` +
        `let webKey = ${JSON.stringify(gameKey)};\n` +
        `${cheats}`;

    // Disable cache to ensure network interception works reliably
    await Network.setCacheDisabled({ cacheDisabled: true });

    await Page.setBypassCSP({ enabled: true });
    // The game's red lines (its uncaught errors and console.error calls) go in the help report, with their top frame.
    // A frame names the script only, not its folder, so no user path comes along.
    const frameOf = (frame) =>
        frame &&
        `${frame.functionName || "(anonymous)"} (${String(frame.url).split(/[\\/]/).pop()}:${frame.lineNumber + 1}:${frame.columnNumber + 1})`;
    // While the injector listens, the game's page keeps every object it logged and every error it threw, so an error each
    // frame would fill it over hours. Everything needed is in the event itself, so the page may let go of them.
    let letsGo = false;
    const letGo = () => {
        if (letsGo) return;
        letsGo = true;
        setTimeout(() => {
            letsGo = false;
            Runtime.releaseObjectGroup({ objectGroup: "console" }).catch(() => {}); // the game closed
        }, 1000).unref();
    };
    Runtime.consoleAPICalled((entry) => {
        if (entry.args.some((arg) => arg.objectId)) letGo();
        log.debug(entry.args.map((arg) => arg.value).join(" "));
        if (entry.args[0]?.value === "[Automations] switched") void automationSwitched();
        // A pin pressed in the game's own bar (src/cheats/ui/strip.js).
        if (entry.args[0]?.value === "[Cheats] pressed") {
            noteCommand(entry.args[1]?.value, entry.args[2]?.value);
            void automationSwitched();
        }
        // A mark on the Exotic Market's cards (src/cheats/hooks/exoticMarket.js): the game holds it, the file doesn't yet.
        if (entry.args[0]?.value === "[Cheats] setting" && entry.args[1]?.value === "farmingExotic")
            saveConfiguration({
                cheatConfig: { automation: { farmingExotic: JSON.parse(entry.args[2].value) } },
            }).catch((error) => log.error("An Exotic Market mark wasn't saved:", error.message));
        if (entry.type === "error")
            noteGameError(
                entry.args.map((arg) => arg.value ?? arg.description ?? arg.type).join(" "),
                frameOf(entry.stackTrace?.callFrames?.[0])
            );
    });
    Runtime.exceptionThrown(({ exceptionDetails: details }) => {
        letGo();
        const frame = details.stackTrace?.callFrames?.[0] ?? (details.url ? details : null);
        const text = details.exception?.description ?? details.text;
        // Whole, with its stack, in the log file: once each, as one can come back every few seconds.
        if (noteGameError(text, frameOf(frame) ?? "")) log.file("warn", "The game had an error:", text);
    });

    // Network is on for the switched-off cache only. By default it also keeps a copy of everything the game downloads, in
    // the game's own memory; nothing here reads those.
    const keepNothing = { maxTotalBufferSize: 0, maxResourceBufferSize: 0 };
    await Promise.all([Runtime.enable(), Page.enable(), Network.enable(keepNothing), DOM.enable()]);

    Fetch.requestPaused(
        async ({
            requestId,
            request,
            responseStatusCode,
            responseStatusText,
            responseHeaders,
            responseErrorReason,
        }) => {
            try {
                log.debug(`Intercepted script: ${request.url}`);

                if (responseErrorReason || responseStatusCode === undefined) {
                    await Fetch.continueRequest({ requestId });
                    return;
                }

                const response = await Fetch.getResponseBody({ requestId });
                const originalBody = response.base64Encoded
                    ? Buffer.from(response.body, "base64").toString("utf8")
                    : response.body;

                // Find the main application variable assignment to hook cheats into
                const InjRegG = new RegExp(config.injreg, "g");
                const VarName = new RegExp("^\\w+");
                const AppMain = InjRegG.exec(originalBody);

                if (!AppMain) {
                    log.error("Injection regex did not match - check injreg pattern");
                    await Fetch.continueRequest({ requestId });
                    return;
                }

                const AppVar = Array(AppMain.length).fill("");
                for (let i = 0; i < AppMain.length; i++) AppVar[i] = VarName.exec(AppMain[i])[0];

                // Inject cheats directly into the current context to persist across page reloads
                log.debug("Evaluating cheat code");
                await Runtime.evaluate({
                    expression: injectedScript(),
                    awaitPromise: true,
                    allowUnsafeEvalBlockedByCSP: true,
                });

                // Assign the game variable to a global window property for cheat access
                const replacementRegex = new RegExp(config.injreg);
                // The Steam game runs in a frame, and the cheats in the page around it: their early hooks wait for the
                // classes there. On the web that page is the game's own.
                const registry = `window.__idleon_cheats__=${AppVar[0]};`;
                const toPage = `try{window.parent.__idleon_cheats__=${AppVar[0]}}catch(e){}`;
                const newBody = originalBody.replace(replacementRegex, `${registry}${toPage};$&`);

                log.debug("Patching game script");

                // Fetch.getResponseBody returns the response body separately from its transfer
                // encoding, so remove headers that no longer match the replacement body.
                const blockedHeaders = new Set(["content-length", "content-encoding", "transfer-encoding"]);
                const newHeaders = (responseHeaders || []).filter(
                    ({ name }) => !blockedHeaders.has(name.toLowerCase())
                );

                if (!newHeaders.some(({ name }) => name.toLowerCase() === "content-type")) {
                    newHeaders.push({ name: "Content-Type", value: "text/javascript" });
                }

                newHeaders.push({
                    name: "Content-Length",
                    value: String(Buffer.byteLength(newBody, "utf8")),
                });

                await Fetch.fulfillRequest({
                    requestId,
                    responseCode: responseStatusCode,
                    responsePhrase: responseStatusText || undefined,
                    responseHeaders: newHeaders,
                    body: Buffer.from(newBody, "utf8").toString("base64"),
                });

                log.info("Cheats injected successfully!");
            } catch (error) {
                log.error("Injection failed:", error);

                // Attempt to continue with original content to prevent game from hanging
                try {
                    await Fetch.continueRequest({ requestId });
                } catch (continueError) {
                    log.error("Failed to recover from injection error:", continueError);
                }
            }
        }
    );

    await Fetch.enable({
        patterns: [
            {
                urlPattern: config.interceptPattern,
                resourceType: "Script",
                requestStage: "Response",
            },
        ],
    });

    log.debug("Request interceptor attached");
}

/**
 * Create the JavaScript context expression for accessing the game's cheat interface
 * @returns {string} JavaScript expression for accessing the cheat context
 */
function createCheatContext() {
    return "(window.__idleon_cheats__ || window.document.querySelector('iframe')?.contentWindow?.__idleon_cheats__)";
}

module.exports = {
    setupIntercept,
    createCheatContext,
};
