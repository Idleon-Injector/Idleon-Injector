const os = require("os");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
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
const {
    attachToTarget,
    releaseMenuFrame,
    gameIsOpen,
    isSteamClosed,
    closeGame,
} = require("./modules/game/gameAttachment");

const { setupIntercept, createCheatContext } = require("./modules/game/cheatInjection");
const { watchForCrash } = require("./modules/game/crashRescue");
const { createWebServer, startServer, stopServer } = require("./modules/server/webServer");
const { broadcastCheatStates, connectGame } = require("./modules/server/wsServer");
const { setupApiRoutes } = require("./modules/server/apiRoutes");
const { startCliInterface } = require("./modules/cli/cliInterface");
const { createUpdater } = require("./modules/updateService");
const { closeWithGame, exitAfterWrites, settle } = require("./modules/shutdown");
const { createLogger, logFile } = require("./modules/utils/logger");
const board = require("./modules/cli/board");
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
// The menu's one start, resolving to why it failed, or null. Every page load waits for it: one without the cheats returns
// before the board shows it, and one that comes while the menu still starts must not report it early.
let menuStart = null;
// From the stop screen on: the game closing doesn't close the injector then, as Try again is still there.
let stopShown = false;
// Held so the stop screen can let go of them (letGo): the menu's port, the routes' timers (save copies, help report)
// and the game connection.
let gameClient = null;
let stopApi = null;
let menuServer = null;
let target = "steam";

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
            if (!update?.updateAvailable) return;
            log.info(`UPDATE AVAILABLE: v${update.latestVersion} - ${update.url}`);
            board.setUpdate(update.latestVersion);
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
 * @returns {Promise<{ready: boolean, startup?: Object[], failed?: boolean}|null>} null when the cheats aren't in the
 *   page; else whether every hook installed, each startup cheat and how it went (first setup only), and whether the
 *   setup itself failed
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
        return { ready: false, failed: true };
    }
    const { message, error, hookFailures, startup } = init.result.value;
    if (error) {
        log.error("Cheat setup failed:", error);
        return { ready: false, failed: true };
    }
    log.debug("Cheat context initialized:", message);
    if (hookFailures.length === 0) return { ready: true, startup };

    const count = hookFailures.length;
    // One entry, so the names stay in the log at the warn level too; the board shows only its first line.
    log.warn(
        `${count} game ${count === 1 ? "hook" : "hooks"} failed to install, so the cheats that use ${count === 1 ? "it" : "them"} won't work. The log file names ${count === 1 ? "it" : "them"}.` +
            hookFailures.map((failure) => `\n  ${failure}`).join("")
    );
    return { ready: false, startup, hooksFailed: count };
}

const listNames = (names) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The board's Cheats part: whether they loaded, and the startup cheats that didn't start, named under the block. */
function showCheats({ startup = [], failed, hooksFailed }) {
    if (failed) return board.part(2, "fail", { word: "Didn't load" });
    const missed = startup.filter((run) => !run.ok);
    // The board names them below; the reasons go in the log, kept at the warn level too.
    for (const run of missed) log.file("warn", `Startup cheat ${run.cheat} didn't start: ${run.message}`);
    if (missed.length) {
        const names = missed.map((run) => run.cheat);
        const count = `${missed.length} ${missed.length === 1 ? "cheat" : "cheats"}`;
        const rest = missed.length < startup.length ? " The rest work." : "";
        board.log("warn", `${count} didn't start: ${listNames(names)}.${rest}`);
        return board.part(2, "warn", { word: `${missed.length} didn't start` });
    }
    if (hooksFailed)
        return board.part(2, "warn", { word: `${hooksFailed} ${hooksFailed === 1 ? "hook" : "hooks"} failed` });
    board.part(2, "done", { word: "Loaded" });
}

/** @returns {Promise<string|null>} why the menu didn't start (startServer logged it), or null */
async function startWebServer(app, webPort, wsConfig, options) {
    try {
        menuServer = await startServer(app, webPort, wsConfig, options);
        return null;
    } catch (err) {
        return err.code === "EADDRINUSE" ? `Port ${webPort} is busy` : "Didn't start";
    }
}

/** @returns {Promise<boolean>} false when the loaded page has no cheats in it */
async function handlePageLoad(gameContext, config, app) {
    // The game was let go of at the stop screen: nothing starts for it anymore.
    if (stopShown) return true;
    const { Runtime, context, client } = gameContext;
    log.debug("Page loaded, setting up cheats");

    if (config.injectorConfig.enableUI && !menuStart) {
        stopApi = setupApiRoutes(app, context, client, {
            cheatConfig: config.cheatConfig,
            defaultConfig: config.defaultConfig,
            startupCheats: config.startupCheats,
            injectorConfig: config.injectorConfig,
            cdpPort: config.cdpPort,
        });

        menuStart = startWebServer(
            app,
            config.webPort,
            {
                runtime: Runtime,
                context: context,
            },
            { lan: !!config.injectorConfig.webUiOnNetwork }
        );
    }

    const menuFailed = await menuStart;

    const cheats = await initializeCheatContext(Runtime, context);
    if (cheats === null) return false;
    // Every load starts from the startup cheats, with the menu on or off.
    connectGame(Runtime, context);
    void broadcastCheatStates();

    if (!servicesStarted) {
        if (stopShown) return true;
        servicesStarted = true;
        if (cheats.ready) log.info("Cheats ready!");
        showCheats(cheats);
        if (!config.injectorConfig.enableUI) board.part(3, "off", { word: "Off" });
        else if (menuFailed) board.part(3, "fail", { word: menuFailed });
        else {
            const url = `http://localhost:${config.webPort}`;
            board.part(3, "done", { word: url, link: true });
        }
        board.ready();

        await startCliInterface(context, client, {
            injectorConfig: config.injectorConfig,
            cdpPort: config.cdpPort,
        });
    }
    return true;
}

// The game, or the web's browser, didn't answer.
const NO_ANSWER = /timeout|didn't let the injector connect|closed before|no inspectable targets|ECONNREFUSED/i;

/**
 * What a fatal error means for the player: the failed part's word, a head, and one line on what to do. Without the board
 * (plain lines) there is no Try again, so the line says to start the injector again.
 */
function explain(error, steamClosed) {
    const text = String(error?.message ?? error);
    const web = target === "web";
    const plain = board.isPlain();
    const thenAgain = plain ? "then start the injector again." : "then press Enter.";
    if (/without the cheats/.test(text))
        return {
            word: "Didn't load",
            head: "The cheats didn't load.",
            hint: plain ? `Close the game, ${thenAgain}` : "Press Enter to try again. The game restarts.",
        };
    if (NO_ANSWER.test(text)) {
        if (steamClosed)
            return {
                word: "Closed again",
                head: "Steam isn't running.",
                hint: `Start Steam, ${thenAgain}`,
                steamClosed,
            };
        return {
            word: "Didn't answer",
            head: "Can't reach the game.",
            hint: `Close ${web ? "its browser window" : "the game"} if it's open, ${thenAgain}`,
        };
    }
    if (/Steam not found/.test(text))
        return { word: "Not found", head: "Can't find Steam.", hint: `Install or start Steam, ${thenAgain}` };
    if (/browser/i.test(text))
        return {
            word: "Didn't open",
            head: "Can't open the browser.",
            hint: `Fix browserPath in config.custom.js, or leave it empty, ${thenAgain}`,
        };
    return {
        word: "Stopped",
        head: "The injector stopped.",
        hint: plain
            ? "Start the injector again."
            : `Press Enter to try again.${gameClient ? " The game restarts." : ""}`,
    };
}

/**
 * Let go of the game and the menu. The Steam shell's X waits while anything is connected to the game, and without the
 * cheats there is no click listener to close it either (setup.js), so at a stop screen the X did nothing (2026-12-22).
 * First the routes' timers, with a save copy the game is handing over right now: the game keeps no other one, so its
 * connection stays open for it. Then the menu's port, which the next copy's menu listens on, with the open tabs'
 * connections; the game connection; and in web mode the browser connection that lets the game reach the menu.
 */
async function letGo() {
    // ponytail: 2 s cap each, as a game or browser that stopped answering may never confirm the close. One that fails
    // is only logged: Try again waits for this, and closeGame checks for itself that the game is gone.
    const capped = (closing) =>
        Promise.race([closing, new Promise((resolve) => setTimeout(resolve, 2000))]).catch((error) =>
            log.debug("Couldn't let go of everything at the stop:", error)
        );
    if (stopApi) await capped(stopApi());
    if (menuStart) await capped(menuStart);
    // chrome-remote-interface doesn't tell when the close is our own, and the crash rescue would go on watching.
    gameClient?.emit("disconnect");
    await Promise.all([
        menuServer && capped(stopServer(menuServer)),
        gameClient && capped(gameClient.close()),
        capped(releaseMenuFrame()),
    ]);
}

/**
 * Close the old game, wait until it's gone, then start a fresh copy of the injector in this window and end with its
 * exit code.
 * @returns {Promise<boolean>} false when the game is still open: no second one starts beside it
 */
async function tryAgain() {
    if (await gameIsOpen()) board.stopText("Closing the game…");
    // Also when the player closed it already: a browser that is still ending is waited for.
    if (!(await closeGame())) return false;
    board.handoff();
    // The new copy reads the settings as it starts, so one still on its way to disk lands first.
    await settle();
    const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit" });
    child.on("exit", (code) => exitAfterWrites(code ?? 1));
    child.on("error", () => exitAfterWrites(1));
    return true;
}

async function handleError(error) {
    // Without a window to press Enter in (stdin closed), the program ends by itself: still as a failure.
    process.exitCode = 1;
    log.error("Fatal error:", error);
    // One stop screen: a second error while it shows leaves it as it is.
    if (stopShown) return;
    stopShown = true;
    const file = logFile();
    const relative = path.relative(process.cwd(), file);
    // Only asked then: any other stop shows, and lets go of the game, at once.
    const steamClosed =
        target === "steam" && NO_ANSWER.test(String(error?.message ?? error)) ? await isSteamClosed() : false;
    const why = {
        ...explain(error, steamClosed),
        error: String(error?.message ?? error).split("\n")[0],
        logFile: relative.startsWith("..") || path.isAbsolute(relative) ? file : relative,
    };
    const released = letGo();
    for (let shown = why; ; shown = { ...why, head: "The game is still open.", hint: "Close it, then press Enter." }) {
        let waiting = true;
        const choice = board.stop(shown).finally(() => (waiting = false));
        // The player closes the game at the screen, or closed it just before: it says so. Not without a game to close.
        void (async () => {
            await released;
            for (let wasOpen = !!gameClient; waiting; wasOpen = true) {
                if (!(await gameIsOpen())) {
                    if (wasOpen && waiting)
                        board.stopText(
                            why.head,
                            why.steamClosed ? why.hint : "The game is closed. Press Enter to start it again."
                        );
                    return;
                }
                await new Promise((resolve) => setTimeout(resolve, 1000));
            }
        })();
        if ((await choice) !== "retry") return exitAfterWrites(1);
        await released;
        if (await tryAgain()) return;
    }
}

async function main() {
    if (process.argv.includes("--self-check")) return runSelfCheck();
    try {
        // From here the console window shows the board; the first start's questions and a warning while the config loads
        // land under it.
        board.start();
        const customConfigPath = getRuntimePath("config.custom.js");
        if (!fs.existsSync(customConfigPath)) await runSetupWizard(customConfigPath);

        const config = initializeConfiguration();
        target = (config.injectorConfig.target || "steam").toLowerCase();
        board.platform(target === "web");

        printHeader();
        printConfiguration(config.injectorConfig);

        const app = createWebServer({ enableUI: config.injectorConfig.enableUI });

        if (os.platform() === "darwin" && target !== "web") {
            throw new Error("macOS only supports the 'web' target. Set injectorConfig.target to 'web'");
        }

        board.part(0, "work");
        const hook = await attachToTarget();

        const client = await setupIntercept(
            hook,
            config.injectorConfig,
            config.startupCheats,
            config.cheatConfig,
            config.cdpPort
        );
        log.debug("Network interceptor ready");
        gameClient = client;
        // Something crashed while this start was still attaching: the stop screen shows, so it goes no further.
        if (stopShown) return await letGo();
        board.part(1, "done", { word: "Connected" });

        const { Runtime, Page } = client;
        // Closing the game closes the injector too: without the game there's nothing left for it to do. An update
        // closes the game on purpose and exits by itself once the updater has started; a write on its way to disk
        // gets to finish first (shutdown.js). The API's own disconnect cleanup still runs. Not at the stop screen.
        client.on("disconnect", () => stopShown || closeWithGame());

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
                if (!hasCheats && afterReload) {
                    if (servicesStarted)
                        log.warn("The game loaded without the cheats. Close the game and start again.");
                    else handleError(new Error("The game loaded without the cheats."));
                }
            } catch (loadEventError) {
                log.error("Page load handler failed:", loadEventError);
            }
        });
        await watchForCrash(client, config.injectorConfig, async () => stopApi?.pullSaveCopy());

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
