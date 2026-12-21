const os = require("os");
const { version } = require("../../../../package.json");
const { getDeepDiff } = require("../../utils/helpers");
const { getRuntimePath } = require("../../utils/runtimePaths");
const { diffSave, listCopies, readCopy } = require("../../saveCopies");
const { buildReport, cheatsOn, commandsRun, gameErrors, settingNames } = require("../../supportReport");
const { createLogger } = require("../../utils/logger");

const log = createLogger("Support");

// The Windows (or Mac, Linux) user name, so the report can take it out; os.userInfo throws for a user without a name.
const userName = () => {
    try {
        return os.userInfo().username;
    } catch {
        return process.env.USERNAME || process.env.USER || "";
    }
};

/**
 * The help report (#411), built fresh on each Copy report: the game's check of its save, the injector's own lists, and
 * the save keys changed since the newest save copy. A part that can't be read says why in its place.
 * @param {object} app - TinyRouter
 * @param {object} gameBridge
 * @param {object} config - the live config (cheatConfig, defaultConfig, startupCheats, injectorConfig, saveCopiesDir)
 * @param {Array<object>} changes - the History change log (routes/changes.js)
 */
function setupSupportRoutes(app, gameBridge, config, changes) {
    const dir = config.saveCopiesDir ?? getRuntimePath("save-copies");
    const helper = async (name) => {
        const result = await gameBridge.callHelper(name);
        if (result.error) throw new Error(result.error.text);
        return result.value;
    };

    /** Which save keys the player changed since the newest copy of the character in play, by key with a count. */
    const changedSinceCopy = async (character) => {
        // Copies are listed by the file name's form of the name (writeCopy in saveCopies.js).
        const name = String(character).replace(/\W/g, "_");
        const copy = (await listCopies(dir)).find((entry) => entry.character === name && !entry.label);
        if (!copy) return { none: "No cloud save copy yet." };
        const before = await readCopy(dir, copy.id);
        const now = JSON.parse(await helper("readSave"));
        // Values line up only while that character is in play (the same check as routes/saveCopies.js).
        if (before.character !== character || now.character !== character)
            return { none: "Character changed. Copy again." };
        const keys = diffSave(before, now)
            // A key the copy doesn't hold was added to the copies after it was made (v145's DailyGifts, ResFund): the
            // player didn't change it.
            .filter(({ key }) => key in before.save)
            .map(({ key, changes: list }) => ({ key, n: list.filter((change) => !change.onItsOwn).length }))
            .filter(({ n }) => n > 0);
        return { keys, at: copy.time };
    };

    // The names the last readable check gave, so a report made after the game closed still takes them out.
    let known = null;

    app.get("/api/support-report", async (req, res) => {
        try {
            const game = await helper("checkSave").catch((error) => ({ error: error.message }));
            if (!game.error) known = { players: game.players, guild: game.guild };
            const states = await helper("cheatStateList").catch((error) => ({ error: error.message }));
            const saveKeys = game.error
                ? { none: "Couldn't read the save." }
                : await changedSinceCopy(game.character).catch((error) => ({
                      none: `Couldn't compare: ${error.message}`,
                  }));
            const text = buildReport({
                time: Date.now(),
                version,
                target: (config.injectorConfig.target || "steam").toLowerCase(),
                user: userName(),
                game,
                known,
                errors: gameErrors(),
                cheatsOn: states.error ? [] : cheatsOn(states),
                cheatsOff: states.error ? [] : cheatsOn(states, "", false),
                cheatsOnError: states.error ? `Couldn't read: ${states.error}` : undefined,
                startup: [...config.startupCheats],
                settings: [
                    ...settingNames(getDeepDiff(config.cheatConfig, config.defaultConfig?.cheatConfig)),
                    ...settingNames(
                        getDeepDiff(config.injectorConfig, config.defaultConfig?.injectorConfig),
                        "injector"
                    ),
                ],
                changes,
                commands: commandsRun(),
                saveKeys,
            });
            res.json({ text });
        } catch (error) {
            log.error("The help report failed:", error);
            res.status(500).json({ error: error.message });
        }
    });
}

module.exports = { setupSupportRoutes };
