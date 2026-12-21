const os = require("os");
const fs = require("fs");
const { getRuntimePath } = require("./modules/utils/runtimePaths");
const {
    loadConfiguration,
    getInjectorConfig,
    getStartupCheats,
    getCheatConfig,
    getDefaultConfig,
    getCdpPort,
    getWebPort,
} = require("./modules/config/configManager");
const { runSetupWizard } = require("./modules/config/setupWizard");
const { attachToTarget } = require("./modules/game/gameAttachment");

const { setupIntercept, createCheatContext } = require("./modules/game/cheatInjection");
const { createWebServer, startServer } = require("./modules/server/webServer");
const { setupApiRoutes } = require("./modules/server/apiRoutes");
const { startCliInterface } = require("./modules/cli/cliInterface");
const { createUpdater } = require("./modules/updateService");
const { closeWithGame } = require("./modules/shutdown");
const { createLogger, LOG_DIR } = require("./modules/utils/logger");
const { runSelfCheck } = require("./modules/selfCheck");
const { version } = require("../package.json");

const log = createLogger("Main");

// Node closes the whole program on a failed promise nobody waited for; one failed background task shouldn't.
process.on("unhandledRejection", (reason) => log.error("Something failed in the background:", reason));
// A crash outside main's own try stops like a fatal error: the window stays open until Enter, so it can be read.
process.on("uncaughtException", (error) => handleError(error));

/**
 * InjectCheatUI - Main application entry point
 *
 * This application injects cheats into a game by:
 * 1. Attaching to the game process via Chrome DevTools Protocol
 * 2. Intercepting and modifying game resources during load
 * 3. Providing both web UI and CLI interfaces for cheat management
 */

let servicesStarted = false;
let uiServicesStarted = false;
/** The fatal error's wait for Enter, while it's open. */
let fatalPrompt = null;

function printHeader() {
    log.info("=============================");
    log.info(`InjectCheatUI v${version}`);
    log.info("=============================");
    log.info("FREE & PUBLIC SOURCE SOFTWARE");
    log.info("GitHub: https://github.com/Idleon-Injector/Idleon-Injector");
    log.info("");

    // In the background, so a slow network never delays attaching to the game.
    createUpdater()
        .check()
        .then((update) => {
            if (update?.updateAvailable) log.warn(`UPDATE AVAILABLE: v${update.latestVersion} - ${update.url}`);
        });
}

function printConfiguration(injectorConfig) {
    const target = (injectorConfig.target || "steam").toLowerCase();

    log.debug(`Injection regex: ${injectorConfig.injreg}`);
    log.debug(`Log level: ${injectorConfig.logLevel}`);
    log.info(`Target platform: ${target}${target === "web" ? ` (${injectorConfig.webUrl})` : ""}`);
    log.info(`Web UI port: ${injectorConfig.webPort || 8080}`);
    log.debug(`OS Platform: ${os.platform()}`);
    if (target === "web" && injectorConfig.browserPath) {
        log.debug(`Browser: ${injectorConfig.browserPath}`);
    }
}

function initializeConfiguration() {
    loadConfiguration();

    const injectorConfig = getInjectorConfig();
    const startupCheats = getStartupCheats();
    const cheatConfig = getCheatConfig();
    const defaultConfig = getDefaultConfig();
    const cdpPort = getCdpPort();
    const webPort = getWebPort();

    return { injectorConfig, startupCheats, cheatConfig, defaultConfig, cdpPort, webPort };
}

/**
 * Run the in-game setup and report how it went.
 * @returns {Promise<boolean|null>} null when the cheats aren't in the page, else whether every hook installed
 */
async function initializeCheatContext(Runtime, context) {
    log.debug("Initializing cheat context");

    const contextExists = await Runtime.evaluate({ expression: `!!${context}` });
    if (!contextExists.result.value) {
        log.error("Cheat context not found - injection may have failed");
        return null;
    }

    const init = await Runtime.evaluate({
        expression: `setup.call(${context})`,
        awaitPromise: true,
        returnByValue: true,
        allowUnsafeEvalBlockedByCSP: true,
    });
    if (init.exceptionDetails) {
        log.error("Cheat setup failed:", init.exceptionDetails.exception?.description || init.exceptionDetails.text);
        return false;
    }
    const { message, error, hookFailures } = init.result.value;
    if (error) {
        log.error("Cheat setup failed:", error);
        return false;
    }
    log.debug("Cheat context initialized:", message);
    if (hookFailures.length === 0) return true;

    const count = hookFailures.length;
    log.warn(
        `${count} game ${count === 1 ? "hook" : "hooks"} failed to install, so the cheats that use ${count === 1 ? "it" : "them"} won't work:`
    );
    for (const failure of hookFailures) log.warn(`  ${failure}`);
    return false;
}

async function startWebServer(app, webPort, wsConfig, options) {
    try {
        await startServer(app, webPort, wsConfig, options);
    } catch (err) {
        log.error("Failed to start web server:", err);
    }
}

/** @returns {Promise<boolean>} false when the loaded page has no cheats in it */
async function handlePageLoad(gameContext, config, app) {
    const { Runtime, context, client } = gameContext;
    log.debug("Page loaded, setting up cheats");

    if (config.injectorConfig.enableUI && !uiServicesStarted) {
        uiServicesStarted = true;

        setupApiRoutes(app, context, client, {
            cheatConfig: config.cheatConfig,
            defaultConfig: config.defaultConfig,
            startupCheats: config.startupCheats,
            injectorConfig: config.injectorConfig,
            cdpPort: config.cdpPort,
        });

        await startWebServer(
            app,
            config.webPort,
            {
                runtime: Runtime,
                context: context,
            },
            { lan: !!config.injectorConfig.webUiOnNetwork }
        );
    }

    const cheatsReady = await initializeCheatContext(Runtime, context);
    if (cheatsReady === null) return false;

    if (!servicesStarted) {
        servicesStarted = true;
        if (cheatsReady) log.info("Cheats ready!");
        // A later load that got the cheats takes back the fatal error of one without them: the start worked after all,
        // and the menu's prompt gets Enter instead of the exit.
        if (fatalPrompt) {
            fatalPrompt.close();
            fatalPrompt = null;
            process.exitCode = undefined;
        }

        await startCliInterface(context, client, {
            injectorConfig: config.injectorConfig,
            cdpPort: config.cdpPort,
        });
    }
    return true;
}

function handleError(error) {
    log.error("Fatal error:", error);
    // Without a window to press Enter in (stdin closed), the program ends by itself: still as a failure.
    process.exitCode = 1;

    if (error?.message?.includes("No inspectable targets")) {
        log.info("Hint: Is Steam running? Make sure the game is not already open");
    }

    log.info(`The full log is in ${LOG_DIR}: send that file when you ask for help.`);
    log.info("Press Enter to exit");
    const readline = require("readline").createInterface({
        input: process.stdin,
        output: process.stdout,
    });
    fatalPrompt = readline;
    readline.question("", () => {
        readline.close();
        process.exit(1);
    });
}

async function main() {
    if (process.argv.includes("--self-check")) return runSelfCheck();
    try {
        const customConfigPath = getRuntimePath("config.custom.js");

        if (!fs.existsSync(customConfigPath)) {
            await runSetupWizard(customConfigPath);
        }

        const config = initializeConfiguration();

        printHeader();
        printConfiguration(config.injectorConfig);

        const app = createWebServer({ enableUI: config.injectorConfig.enableUI });

        const target = (config.injectorConfig.target || "steam").toLowerCase();
        if (os.platform() === "darwin" && target !== "web") {
            throw new Error("macOS only supports the 'web' target. Set injectorConfig.target to 'web'");
        }

        const hook = await attachToTarget();

        const client = await setupIntercept(
            hook,
            config.injectorConfig,
            config.startupCheats,
            config.cheatConfig,
            config.cdpPort
        );
        log.debug("Network interceptor ready");

        const { Runtime, Page } = client;
        // Closing the game closes the injector too: without the game there's nothing left for it to do. An update
        // closes the game on purpose and exits by itself once the updater has started; a write on its way to disk
        // gets to finish first (shutdown.js). The API's own disconnect cleanup still runs.
        client.on("disconnect", closeWithGame);

        // The game's own first load can end before the reload below, without the cheats. A page that arrives after
        // the reload was sent loads its game script through the interception, so one that loads without the cheats
        // never gets them: that start ends in an error instead of waiting for good.
        let reloadSent = false;
        let reloadArrived = false;
        Page.frameNavigated(({ frame }) => {
            if (reloadSent && !frame.parentId) reloadArrived = true;
        });
        log.debug("Registering page load handler");
        Page.loadEventFired(async () => {
            try {
                const afterReload = reloadArrived;
                const context = createCheatContext();
                const hasCheats = await handlePageLoad({ Runtime, Page, context, client }, config, app);
                if (!hasCheats && afterReload && !servicesStarted) {
                    handleError(new Error("The game loaded without the cheats. Close the game and start again."));
                }
            } catch (loadEventError) {
                log.error("Page load handler failed:", loadEventError);
            }
        });
        // add small delay to fix ERR_CERT_VERIFIER_CHANGED
        if (target === "web") {
            await new Promise((resolve) => setTimeout(resolve, 250));
        }

        log.debug("Reloading page to trigger injection");
        reloadSent = true;
        await Page.reload({ ignoreCache: true });
    } catch (error) {
        handleError(error);
    }
}

main();
