/**
 * Game Attachment Module
 *
 * Handles platform-specific game launching and Chrome DevTools Protocol connection.
 * Supports both Windows (direct executable + Steam protocol) and Linux (Steam integration)
 * with automatic detection and fallback mechanisms for reliable game attachment.
 */

const { execFile, spawn } = require("child_process");
const http = require("http");
const path = require("path");
const os = require("os");
const { existsSync } = require("fs");
const { access } = require("fs").promises;
const CDP = require("chrome-remote-interface");
const { getRuntimePath } = require("../utils/runtimePaths");

const { getCdpPort, getCheatConfig, getInjectorConfig, isLinux, getLinuxTimeout } = require("../config/configManager");
const { createLogger } = require("../utils/logger");
const board = require("../cli/board");

const log = createLogger("Game");

const IDLEON_APP_ID = 1476970;
const DEFAULT_TIMEOUT = 60000;
const POLL_INTERVAL = 500;
const COMMON_STEAM_PATHS = [
    "/usr/bin/steam",
    "/usr/local/bin/steam",
    `${process.env.HOME}/.steam/steam/steam.sh`,
    `${process.env.HOME}/.local/share/Steam/steam.sh`,
];
const DEFAULT_IDLEON_PATHS = [
    path.join(
        process.env["ProgramFiles(x86)"] || "C:/Program Files (x86)",
        "Steam/steamapps/common/Legends of Idleon/LegendsOfIdleon.exe"
    ),
    path.join(
        process.env.ProgramFiles || "C:/Program Files",
        "Steam/steamapps/common/Legends of Idleon/LegendsOfIdleon.exe"
    ),
    path.join(
        process.env.ProgramW6432 || "C:/Program Files",
        "Steam/steamapps/common/Legends of Idleon/LegendsOfIdleon.exe"
    ),
    getRuntimePath("LegendsOfIdleon.exe"),
];
// Only once the process runs ("spawn"): one that can't start fails its part, not the next one.
const gameStarted = () => board.part(0, "done", { word: "Started" });
const DEFAULT_BROWSER_PATHS = {
    win32: [
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
        "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
        "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe",
        "C:/Program Files (x86)/BraveSoftware/Brave-Browser/Application/brave.exe",
        `C:/Users/${process.env.USERNAME}/AppData/Local/Google/Chrome/Application/chrome.exe`,
        `C:/Users/${process.env.USERNAME}/AppData/Local/Microsoft/Edge/Application/msedge.exe`,
        `C:/Users/${process.env.USERNAME}/AppData/Local/BraveSoftware/Brave-Browser/Application/brave.exe`,
    ],
    darwin: [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        "/Applications/Opera.app/Contents/MacOS/Opera",
        "/Applications/Opera GX.app/Contents/MacOS/Opera GX",
    ],
    linux: [
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/microsoft-edge",
        "/usr/bin/brave",
        "/usr/bin/opera",
        "/snap/bin/opera",
    ],
};

// The game this injector started or attached to; null until it starts one. Only this game is ever closed.
// { process } the program it launched, if it did that itself. Steam: { browser } the id its browser gives itself, new at
// each start, so another program that takes the port later isn't it. Web: { web, older, pageId } the tabs from before it
// and the game's own, once found.
let game = null;

/**
 * Wait for CDP endpoint to be available by polling
 * @param {number} timeout - Timeout in milliseconds
 * @returns {Promise<string>} WebSocket URL
 */
function waitForCdpEndpoint(timeout = DEFAULT_TIMEOUT) {
    const cdp_port = getCdpPort();
    const startTime = Date.now();

    return new Promise((resolve, reject) => {
        function check() {
            const req = http.get(`http://localhost:${cdp_port}/json/version`, (res) => {
                let data = "";
                res.on("data", (chunk) => {
                    data += chunk;
                });
                res.on("end", () => {
                    try {
                        const json = JSON.parse(data);
                        if (json.webSocketDebuggerUrl) {
                            return resolve(json.webSocketDebuggerUrl);
                        }
                        retry();
                    } catch {
                        retry();
                    }
                });
            });
            req.on("error", retry);
        }

        function retry() {
            if (Date.now() - startTime > timeout) {
                return reject(
                    new Error("Timeout waiting for debugger WebSocket URL. Have you set --remote-debugging-port?")
                );
            }
            setTimeout(check, POLL_INTERVAL);
        }

        check();
    });
}

/**
 * Basic attach function for launching a game executable with remote debugging
 * @param {string} name - Path to the executable
 * @returns {Promise<string>} WebSocket URL for Chrome DevTools Protocol
 */
function attach(name) {
    const cdp_port = getCdpPort();

    return new Promise((resolve, reject) => {
        // Its stdout is never read, so it isn't piped: once a pipe nobody reads fills up, the game's main process
        // blocks on its next log line and stops answering, the window's X included, until the injector exits.
        // stderr stays piped: it says where DevTools listens, and its listener keeps reading it.
        const idleon = spawn(name, [`--remote-debugging-port=${cdp_port}`], { stdio: ["ignore", "ignore", "pipe"] });
        let resolved = false;
        idleon.on("spawn", () => {
            game = { process: idleon };
            gameStarted();
        });

        idleon.stderr.on("data", (data) => {
            const match = data.toString().match(/DevTools listening on (ws:\/\/.*)/);
            if (match && !resolved) {
                resolved = true;
                clearTimeout(timeoutId);
                resolve(match[1]);
            }
        });

        idleon.on("error", (err) => {
            if (!resolved) {
                clearTimeout(timeoutId);
                reject(err);
            }
        });

        const timeoutId = setTimeout(() => {
            if (!resolved) {
                try {
                    idleon.kill("SIGTERM");
                } catch {
                    // Ignore kill errors; process may have already exited
                }

                reject(new Error("Timeout waiting for game to start"));
            }
        }, DEFAULT_TIMEOUT);

        idleon.on("close", () => {
            clearTimeout(timeoutId);
            if (!resolved) {
                reject(new Error("Game process closed before CDP was available"));
            }
        });
    });
}

/**
 * Automatic Linux attach with Steam integration
 * @param {number} timeout - Timeout in milliseconds (default: 60000)
 * @returns {Promise<string>} WebSocket URL for Chrome DevTools Protocol
 */
async function autoAttachLinux(timeout = DEFAULT_TIMEOUT) {
    const cdp_port = getCdpPort();
    let steamCmd = null;

    for (const steamPath of COMMON_STEAM_PATHS) {
        try {
            await access(steamPath);
            steamCmd = steamPath;
            break;
        } catch {
            // Expected when path doesn't exist, continue searching
        }
    }

    if (!steamCmd) {
        log.error("Steam not found - ensure Steam is installed");
        throw new Error("Steam not found");
    }

    log.info("Launching Idleon via Steam");
    const args = ["-applaunch", IDLEON_APP_ID.toString(), `--remote-debugging-port=${cdp_port}`];

    // stdout isn't read, so it isn't piped (a full pipe blocks the writer); stderr is read for a failure's message, and
    // only its start is kept, as Steam goes on writing to it for the whole session.
    const child = spawn(steamCmd, args, {
        detached: true,
        stdio: ["ignore", "ignore", "pipe"],
    });

    child.on("spawn", gameStarted);
    let stderr = "";
    child.stderr.on("data", (data) => {
        if (stderr.length < 16384) stderr += data.toString();
    });

    try {
        return await waitForCdpEndpoint(timeout);
    } catch (e) {
        throw new Error(`Failed to auto-launch with Steam: ${e.message}\nStderr: ${stderr}`);
    }
}

/**
 * Resolve the browser executable path for web injection.
 * @param {Object} injectorConfig - Injector configuration.
 * @returns {string} Path to the browser executable.
 */
function resolveBrowserPath(injectorConfig = getInjectorConfig()) {
    if (injectorConfig.browserPath) {
        if (existsSync(injectorConfig.browserPath)) {
            return injectorConfig.browserPath;
        }
        // A Windows path written with single backslashes in config.custom.js loses them: "C:\Users\..." reads "C:Users...".
        const lostSlashes = /^[a-z]:[^\\/]/i.test(injectorConfig.browserPath);
        throw new Error(
            `Configured browserPath does not exist: ${injectorConfig.browserPath}` +
                (lostSlashes
                    ? '. Write the path with / instead of \\, like "C:/Program Files/Google/Chrome/Application/chrome.exe"'
                    : "")
        );
    }

    const candidates = DEFAULT_BROWSER_PATHS[os.platform()] || [];

    for (const candidate of candidates) {
        if (existsSync(candidate)) {
            return candidate;
        }
    }

    throw new Error("Could not find a compatible Chromium-based browser");
}

/**
 * Wait for an Idleon page target to appear in CDP.
 * @param {string} idleonUrl - Idleon web URL to match.
 * @param {number} timeout - Timeout in milliseconds.
 * @param {Set<string>} [older] - ids of the tabs open before the launch, which aren't the game it opened
 * @returns {Promise<Object>} The matching CDP target.
 */
async function waitForIdleonTarget(idleonUrl, timeout = DEFAULT_TIMEOUT, older = new Set()) {
    const cdpPort = getCdpPort();
    const startTime = Date.now();

    const matchesIdleonTarget = (targetUrl) => {
        if (!targetUrl || targetUrl === "about:blank") {
            return false;
        }

        if (targetUrl === idleonUrl || targetUrl.startsWith(idleonUrl)) {
            return true;
        }

        try {
            const targetHost = new URL(targetUrl).host;
            const idleonHost = new URL(idleonUrl).host;
            return targetHost === idleonHost;
        } catch {
            return targetUrl.includes(idleonUrl);
        }
    };

    while (Date.now() - startTime < timeout) {
        try {
            const targets = await CDP.List({ port: cdpPort });
            const target = targets.find((candidate) => {
                if (candidate.type !== "page" || older.has(candidate.id)) {
                    return false;
                }

                return matchesIdleonTarget(candidate.url);
            });

            if (target) {
                return target;
            }
        } catch {
            // CDP not ready yet, will retry
        }

        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL));
    }

    throw new Error(`Timeout waiting for Idleon page at ${idleonUrl}`);
}

/**
 * Launch the browser and attach to the Idleon web session.
 * @returns {Promise<Object|string>} CDP target or WebSocket URL.
 */
async function attachToWeb() {
    const injectorConfig = getInjectorConfig();
    const idleonUrl = injectorConfig.webUrl;

    if (!idleonUrl) {
        throw new Error("webUrl is required when target is 'web'");
    }

    const timeout = isLinux() ? getLinuxTimeout() : DEFAULT_TIMEOUT;
    const cdpPort = getCdpPort();
    const browserPath = resolveBrowserPath(injectorConfig);
    const userDataDir = injectorConfig.browserUserDataDir || getRuntimePath("idleon-web-profile");
    const args = [
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        "--no-first-run",
        "--no-default-browser-check",
        // The injector's own connection sends no Origin; only the DevTools page the browser serves needs allowing.
        `--remote-allow-origins=http://localhost:${cdpPort}`,
        "--site-per-process",
        "--disable-extensions",
        "--new-window",
        idleonUrl,
    ];

    if (os.platform() === "linux") {
        args.push("--disable-gpu");
    }

    // A browser still open from an earlier start opens the game in a new window and keeps the old game tabs: those
    // lost the account to the new one, so the cheats go in the game this launch opens.
    // Only a refused connection means no browser is open yet; any other failure would leave the old game tabs in.
    const tabsBefore = await CDP.List({ port: cdpPort }).catch((err) => {
        if (err.code === "ECONNREFUSED") return [];
        throw err;
    });
    const older = new Set(tabsBefore.map((tab) => tab.id));
    log.info(`Launching browser: ${browserPath}`);
    // A browser that can't start fails the attach instead of crashing the injector (an "error" nobody listens to does).
    const browser = spawn(browserPath, args, { detached: true, stdio: "ignore" });
    browser.on("spawn", () => {
        game = { web: true, process: browser, older };
        board.part(0, "done", { word: "Opened" });
    });
    const failed = new Promise((_, reject) =>
        browser.on("error", (error) =>
            reject(
                new Error(
                    `Couldn't start the browser at ${browserPath}: ${error.message}` +
                        // Seen 2026-12-15: a browser in a folder the injector's Windows user may not run from.
                        (/EACCES|EPERM/.test(error.code)
                            ? os.platform() === "win32"
                                ? ". Windows didn't allow it: check that folder's permissions, or start the injector as administrator"
                                : ". It isn't allowed to run: check the file's permissions (chmod +x)"
                            : "")
                )
            )
        )
    );
    const browserUrl = await Promise.race([waitForCdpEndpoint(timeout), failed]).catch((error) => {
        if (!error.message.startsWith("Timeout")) throw error;
        throw new Error(
            `The browser at ${browserPath} started but didn't let the injector connect within ${timeout / 1000} seconds. ` +
                "Set browserPath to a Chromium-based browser (Chrome, Edge, Brave), or leave it empty, and try again."
        );
    });
    // Only for the in-game menu: without it (or without the web UI) the game's site needs no way to localhost.
    if (getCheatConfig().ingameUI && injectorConfig.enableUI)
        await allowMenuFrame(browserUrl, new URL(idleonUrl).origin);

    const target = await waitForIdleonTarget(idleonUrl, timeout, older);
    const hook = target.webSocketDebuggerUrl || target;
    game = { web: true, process: browser, older, pageId: target.id };

    log.info("Connected to Idleon web session");
    return hook;
}

/**
 * Chrome 142+ blocks a public page from framing localhost (Local Network Access), so the in-game menu, a frame on
 * http://localhost, showed "The connection is blocked" and never loaded, with no prompt. The game's site gets the
 * permission for this computer here, before the game loads: loopback-network since Chrome 145, local-network-access
 * before it (that older name also covers the local network; there is no narrower one there). A browser that doesn't
 * know a name refuses that one, which is fine.
 * The connection stays open for the session: Chrome drops a CDP grant when the connection that made it closes, so the
 * grant ends when the injector does.
 * @param {string} browserUrl - the browser's CDP WebSocket URL
 * @param {string} origin - the game page's origin
 */
let grantHolder = null;
async function allowMenuFrame(browserUrl, origin) {
    try {
        grantHolder = await CDP({ target: browserUrl });
        for (const name of ["local-network-access", "loopback-network"]) {
            const grant = { permission: { name }, setting: "granted", origin };
            await grantHolder.Browser.setPermission(grant).catch(() => {});
        }
    } catch (error) {
        log.warn(`The in-game menu may not load: couldn't allow the game to reach the injector (${error.message})`);
    }
}

/** Close the connection that holds the in-game menu's permission, if one was opened. Chrome drops the permission. */
function releaseMenuFrame() {
    const holder = grantHolder;
    grantHolder = null;
    return holder?.close();
}

/**
 * Find the Idleon executable on Windows
 * @param {object} [injectorConfig] - The first start asks before the config is loaded, with config.js's own
 * @returns {string|null} Path to the executable or null if not found
 */
function findIdleonExe(injectorConfig = getInjectorConfig()) {
    if (injectorConfig.gameExePath && existsSync(injectorConfig.gameExePath)) {
        return injectorConfig.gameExePath;
    }

    for (const exePath of DEFAULT_IDLEON_PATHS) {
        if (existsSync(exePath)) return exePath;
    }

    return null;
}

/**
 * Whether Steam is closed on Windows: the game then quits right after it starts. False when that can't be told, and
 * elsewhere.
 * @returns {Promise<boolean>}
 */
function isSteamClosed() {
    if (os.platform() !== "win32") return Promise.resolve(false);
    return new Promise((resolve) => {
        const args = ["/FI", "IMAGENAME eq steam.exe", "/FO", "CSV", "/NH"];
        execFile("tasklist", args, { windowsHide: true, timeout: 5000 }, (error, list) =>
            resolve(!error && !/steam\.exe/i.test(list))
        );
    });
}

/**
 * Launch Idleon via Steam protocol on Windows
 * @returns {ChildProcess} The spawned process
 */
function launchIdleonViaSteamProtocol() {
    const cdp_port = getCdpPort();

    const steamUrl = `steam://run/${IDLEON_APP_ID}//--remote-debugging-port=${cdp_port}`;
    return spawn("cmd", ["/c", "start", "", steamUrl], {
        detached: true,
        stdio: "ignore",
    });
}

/**
 * Main entry point for game attachment that handles platform detection
 * @returns {Promise<void>} once the game's browser answers
 */
async function attachToGame() {
    const platform = os.platform();
    const timeout = getLinuxTimeout() || DEFAULT_TIMEOUT;

    if (platform === "darwin") {
        throw new Error(
            "Steam target is not supported on macOS. Please set target: 'web' in your config to use the web version"
        );
    }

    game = {};
    let url;
    if (isLinux()) {
        try {
            url = await autoAttachLinux(timeout);
        } catch (autoErr) {
            // The board says it; the reason goes in the log.
            log.info("Steam auto-launch failed:", autoErr.message);
            log.warn("Steam didn't start the game. Start it yourself.");
            board.part(0, "warn", { word: "Start it yourself" });
            url = await waitForCdpEndpoint(timeout);
            gameStarted();
        }
    } else if (platform === "win32") {
        let exePath = findIdleonExe();
        if (exePath) {
            try {
                url = await attach(exePath);
            } catch (err) {
                // The Steam launch below tries again; the reason goes in the log.
                log.info(`Direct launch failed: ${err.message}`);
                exePath = null;
            }
        }
        if (!exePath) {
            log.info("Launching Idleon via Steam");
            launchIdleonViaSteamProtocol().on("spawn", gameStarted);
            url = await waitForCdpEndpoint(timeout);
        }
    } else {
        throw new Error(`Unsupported platform for Steam target: ${platform}`);
    }

    game.browser = new URL(url).pathname;
    log.info("Connected to game process");
    // The game is ready once its browser answers; the connection takes the game's window, its only page.
}

/**
 * Attach to Idleon based on the configured target.
 * @returns {Promise<string|undefined>} the game page's WebSocket URL on the web; none for Steam
 */
async function attachToTarget() {
    const injectorConfig = getInjectorConfig();
    const target = (injectorConfig.target || "steam").toLowerCase();

    if (target === "web") {
        return attachToWeb();
    }

    return attachToGame();
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** The answer to a request to the game's port, which a stuck game may never give: an error after 2 s. */
const answer = (request) => {
    let timer;
    const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("no answer")), 2000)));
    return Promise.race([request, late]).finally(() => clearTimeout(timer));
};
/** The pages open at the game's port. No connection to the game stays open for it. */
const openPages = async () => (await answer(CDP.List({ port: getCdpPort() }))).filter((page) => page.type === "page");
/** Whether the program at the game's port is the Steam game, not another one that took the port since. */
const steamGameAnswers = async () => {
    const { webSocketDebuggerUrl } = await answer(CDP.Version({ port: getCdpPort() }));
    const id = new URL(webSocketDebuggerUrl).pathname;
    return id === game.browser;
};
const running = (child) => !!child && child.exitCode === null && child.signalCode === null;

/**
 * Whether the game this injector started or attached to is still open. By its port, which works without a connection,
 * on Linux too (Proton's process ids aren't Linux's); a program the injector launched itself must have ended as well.
 * One it started but never connected to counts as open while anything new answers there: the player closes that one.
 */
async function gameIsOpen() {
    if (!game) return false;
    try {
        if (!game.web) return (await steamGameAnswers()) || !game.browser || running(game.process);
        const pages = await openPages();
        return pages.some((page) => (game.pageId ? page.id === game.pageId : !game.older.has(page.id)));
    } catch (error) {
        // Only a refused connection means closed; a game that is closing, or stuck, resets it or doesn't answer.
        if (error.code !== "ECONNREFUSED") return true;
        return !game.pageId && running(game.process);
    }
}

/**
 * A browser whose last tab was the game ends too, a moment later; a new one can't start in its place before that. One
 * that stays open without a window (macOS) is fine to start the game in.
 * @returns {Promise<boolean>} false when it still hasn't ended after 3 s
 */
async function browserEnded() {
    for (const wait = Date.now() + 3000; ; await pause(250)) {
        const late = Date.now() > wait;
        try {
            if ((await openPages()).length || late) return true;
        } catch (error) {
            if (error.code === "ECONNREFUSED" && !running(game.process)) return true;
            if (late) return false;
        }
    }
}

/**
 * Close the game this injector started or attached to, and wait until it's gone. Every connection to it must be closed
 * first: the Steam shell's window waits while one is open. The port's own close request also works on a page that is
 * paused or stuck (checked 2026-12-22 on the shell's Electron 11.5.0). Nothing is ever killed: a game that is saving
 * gets to finish.
 * @returns {Promise<boolean>} false when it is still open after `timeout` ms
 */
async function closeGame(timeout = 10000) {
    // Never connected to it: what answers at the port may be another program, so the player closes it.
    if (!game?.browser && !game?.pageId) return !(await gameIsOpen()) && (!game?.web || browserEnded());
    const end = Date.now() + timeout;
    let nextAsk = 0;
    while (await gameIsOpen()) {
        if (Date.now() > end) return false;
        if (Date.now() > nextAsk) {
            nextAsk = Date.now() + 3000;
            try {
                const pages = game.web || (await steamGameAnswers()) ? await openPages() : [];
                // The Steam game's window is a file of its own; a web page at its port is another program's.
                const isGame = ({ id, url }) => (game.web ? id === game.pageId : url.startsWith("file:"));
                for (const { id } of pages.filter(isGame)) await answer(CDP.Close({ port: getCdpPort(), id }));
            } catch {
                // The port can go away between two questions as the game closes; the next round asks again.
            }
        }
        await pause(250);
    }
    return !game.web || browserEnded();
}

module.exports = {
    attachToTarget,
    findIdleonExe,
    releaseMenuFrame,
    gameIsOpen,
    isSteamClosed,
    closeGame,
};
