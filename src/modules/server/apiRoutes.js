/** Register HTTP routes with a shared game bridge and live configuration. */
const { createGameBridge } = require("../game/gameBridge");
const { openUrl } = require("../utils/openUrl");
const { createLogger } = require("../utils/logger");
const { version } = require("../../../package.json");
const { setupGameRoutes } = require("./routes/game");
const { setupCheatRoutes } = require("./routes/cheats");
const { setupSearchRoutes } = require("./routes/search");
const { setupConfigRoutes } = require("./routes/config");
const { setupUpdateRoutes } = require("./routes/updates");
const { setupSaveCopyRoutes } = require("./routes/saveCopies");
const { setupConfigHistoryRoutes } = require("./routes/configHistory");
const { createChangeLog, setupChangeRoutes } = require("./routes/changes");
const { setupSupportRoutes } = require("./routes/support");
const { createSaveWatch } = require("./saveWatch");
const { lanAddress } = require("./lanAddress");
const { gameClosed } = require("./wsServer");

const log = createLogger("API");

/**
 * Sets up all API routes for the web UI
 * @param {Object} app - TinyRouter application instance
 * @param {string} context - JavaScript expression for game context
 * @param {Object} client - Chrome DevTools Protocol client
 * @param {Object} config - Configuration objects
 * @param {Object} config.cheatConfig - Cheat configuration object
 * @param {Array} config.startupCheats - Array of startup cheat names
 * @param {Object} config.injectorConfig - Injector configuration
 * @param {number} config.cdpPort - Chrome DevTools Protocol port
 * @param {string} [config.saveCopiesDir] - Where save copies go (the injector's folder by default)
 * @param {string} [config.configCopiesDir] - Where config copies are (the injector's folder by default)
 * @returns {(() => Promise<void>) & {pullSaveCopy: () => Promise<void>}} stops the routes' timers; resolves once a save
 *   copy being taken is stored. `pullSaveCopy` stores the copy the game still holds, for a page about to be reloaded
 */
function setupApiRoutes(app, context, client, config) {
    const gameBridge = createGameBridge(client.Runtime, context);
    const { cdpPort } = config;
    // The injector reads its own settings once, at start: one changed since waits for a restart.
    const startedWith = { ...config.injectorConfig };

    setupUpdateRoutes(app, client, config.injectorConfig);
    setupCheatRoutes(app, gameBridge, config.cheatConfig);
    const watch = createSaveWatch(gameBridge);
    const changes = createChangeLog(watch);
    setupGameRoutes(app, gameBridge, changes);
    setupChangeRoutes(app, changes, gameBridge, watch);
    setupSearchRoutes(app, gameBridge);
    setupConfigRoutes(app, gameBridge, config);
    const saveCopies = setupSaveCopyRoutes(app, gameBridge, config.saveCopiesDir, watch);
    setupConfigHistoryRoutes(app, gameBridge, config, config.configCopiesDir);
    const support = setupSupportRoutes(app, gameBridge, config, changes.actions);

    // Nothing re-attaches after the game closes, so the status stays "game closed" until a restart.
    let gameOpen = true;
    const stop = () => {
        support.stop();
        return saveCopies.stop();
    };
    client.on("disconnect", () => {
        gameOpen = false;
        void stop();
        void gameClosed();
    });

    app.get("/api/heartbeat", (req, res) => {
        res.json({ status: gameOpen ? "online" : "game closed", timestamp: Date.now() });
    });

    app.get("/api/app-info", (req, res) => {
        try {
            res.json({ version, address: lanAddress(), startedWith });
        } catch (error) {
            log.error("Error in /api/app-info:", error);
            res.status(500).json({ error: error.message });
        }
    });

    app.get("/api/devtools-url", async (req, res) => {
        try {
            const response = await client.Target.getTargetInfo();
            if (response && response.targetInfo && response.targetInfo.targetId) {
                const targetId = response.targetInfo.targetId;
                const devtoolsUrl = `http://localhost:${cdpPort}/devtools/inspector.html?ws=localhost:${cdpPort}/devtools/page/${targetId}`;
                log.debug(`Generated DevTools URL: ${devtoolsUrl}`);
                res.json({ url: devtoolsUrl });
            } else {
                log.error("Could not get target info to generate DevTools URL");
                res.status(500).json({ error: "Failed to get target information from CDP client" });
            }
        } catch (apiError) {
            log.error("Error getting DevTools URL:", apiError);
            res.status(500).json({
                error: "Internal server error while fetching DevTools URL",
                details: apiError.message,
            });
        }
    });

    app.post("/api/open-url", async (req, res) => {
        const { url } = await req.json();
        let link = null;
        try {
            link = new URL(url);
        } catch {
            // Not a URL; refused below.
        }
        // Only web pages: the opener would also run a program or open a file it's given.
        if (link?.protocol !== "http:" && link?.protocol !== "https:") {
            return res.status(400).json({ error: "Only web links can be opened" });
        }

        openUrl(link.href, (error) => {
            if (error) {
                log.error(`Failed to open URL: ${url}`, error);
                return res.status(500).json({ error: "Failed to open URL", details: error.message });
            }
            res.json({ message: "URL opened successfully" });
        });
    });

    return Object.assign(stop, { pullSaveCopy: saveCopies.pullSaveCopy });
}

module.exports = { setupApiRoutes };
