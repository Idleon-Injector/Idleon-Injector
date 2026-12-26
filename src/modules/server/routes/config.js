const { parseConfigFromJson, prepareConfigForJson } = require("../../utils/helpers");
const {
    pullGameConfig,
    heldForGame,
    saveConfiguration,
    unsavedSettings,
    updateSessionConfiguration,
} = require("../../config/configManager");
const { createLogger } = require("../../utils/logger");

const log = createLogger("API");

function setupConfigRoutes(app, gameBridge, config) {
    const { cheatConfig, defaultConfig, startupCheats, injectorConfig } = config;

    app.get("/api/config", async (req, res) => {
        // Settings changed in the game (like its in-game console) show up here and are kept by the next save.
        // `gameRead` says whether they did: without it, cheatConfig is only the injector's copy.
        const gameRead = await pullGameConfig(gameBridge, cheatConfig);
        try {
            const serializableCheatConfig = prepareConfigForJson(cheatConfig);

            let serializableDefaultConfig = {};
            if (defaultConfig) {
                serializableDefaultConfig = prepareConfigForJson(defaultConfig);
            }

            const fullConfigResponse = {
                startupCheats: startupCheats,
                cheatConfig: serializableCheatConfig,
                injectorConfig: injectorConfig,
                defaultConfig: serializableDefaultConfig,
                gameRead,
                // Settings the pages save that the game holds but config.custom.js doesn't (a file save failed).
                unsavedSettings: unsavedSettings(cheatConfig),
                // Saved settings the running game refused: cheatConfig shows them, the game still runs its old ones.
                heldForGame: prepareConfigForJson(heldForGame()),
            };
            res.json(fullConfigResponse);
        } catch (error) {
            log.error("Error preparing full config for JSON:", error);
            res.status(500).json({ error: "Internal server error while preparing configuration" });
        }
    });

    app.post("/api/config/update", async (req, res) => {
        const receivedFullConfig = await req.json();

        if (!receivedFullConfig || typeof receivedFullConfig !== "object") {
            return res.status(400).json({
                error: "Invalid configuration data received",
            });
        }

        try {
            const result = await updateSessionConfiguration(receivedFullConfig, config, gameBridge);
            if (result.contextLost) {
                return res.status(200).json({
                    message: "Configuration updated on server, but failed to apply in game (context lost)",
                });
            }

            if (!result.gameApplied) {
                return res.status(200).json({
                    message: "Configuration updated on server, but failed to apply in game",
                    details: result.details,
                });
            }

            res.json({ message: "Configuration updated successfully", details: result.details });
        } catch (apiError) {
            log.error("Error in /api/config/update:", apiError);
            res.status(500).json({
                error: "Internal server error while updating configuration",
                details: apiError.message,
            });
        }
    });

    app.post("/api/config/save", async (req, res) => {
        const receivedFullConfig = await req.json();

        // Saving merges into the current settings, so every part is optional.
        if (
            !receivedFullConfig ||
            typeof receivedFullConfig !== "object" ||
            (receivedFullConfig.startupCheats !== undefined && !Array.isArray(receivedFullConfig.startupCheats))
        ) {
            return res.status(400).json({
                error: "Invalid configuration data received for saving. Expected { startupCheats?: [...], cheatConfig?: {...} }",
            });
        }

        // Code that doesn't parse would be kept as text, and the cheat that calls it would fail.
        try {
            parseConfigFromJson(receivedFullConfig.cheatConfig ?? {}, { strict: true });
        } catch (error) {
            return res.status(400).json({ error: error.message });
        }

        try {
            const { brokenFileKeptAs, game } = await saveConfiguration(receivedFullConfig, gameBridge);
            // A game that isn't there (contextLost) gets the saved settings when it's injected again.
            const gameKeptOld = game && !game.gameApplied && !game.contextLost;
            let message = "Configuration successfully saved to config.custom.js";
            if (brokenFileKeptAs || gameKeptOld) message = "Configuration saved to config.custom.js";
            if (brokenFileKeptAs) message += `. The old file had an error, so it was kept as ${brokenFileKeptAs}`;
            if (gameKeptOld) message += `. The running game kept its old settings (${game.details})`;
            res.json({ message });
        } catch (apiError) {
            log.error("Error in /api/config/save:", apiError);
            res.status(500).json({
                error: "Internal server error while saving configuration file",
                details: apiError.message,
            });
        }
    });
}

module.exports = { setupConfigRoutes };
