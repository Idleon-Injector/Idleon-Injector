const fs = require("fs/promises");
const path = require("path");
const { createLogger } = require("../../utils/logger");
const { getRuntimePath } = require("../../utils/runtimePaths");
const {
    BEFORE_3,
    fileOf,
    listConfigCopies,
    beforeThree,
    takeConfigCopy,
    removeConfigCopy,
    diffSettings,
    chosenChanges,
    restoreSave,
} = require("../../configCopies");
const {
    readSettingsFile,
    saveConfiguration,
    configCopyWarning,
    pullGameConfig,
} = require("../../config/configManager");
const { track } = require("../../shutdown");

const log = createLogger("Config copies");

/**
 * History › Config copies: the copies of config.custom.js each save leaves (configCopies.js), compared with the settings
 * now and restored through the same save as the Settings page, so the running game gets them too.
 * @param {object} app - TinyRouter
 * @param {object} gameBridge
 * @param {{ cheatConfig: object, startupCheats: string[], injectorConfig: object, defaultConfig: object }} config - the
 *   live settings, as the other routes get them
 * @param {string} [dir] - where the copies are; config.custom.js and config.custom.backup.js sit beside it
 */
function setupConfigCopyRoutes(app, gameBridge, config, dir = getRuntimePath("config-copies")) {
    const now = () => ({
        startupCheats: config.startupCheats,
        cheatConfig: config.cheatConfig,
        injectorConfig: config.injectorConfig,
    });
    // Each copy's settings, read once: a copy never changes (a burst's update is a new copy). Kept for the listed ones.
    const read = new Map();
    const settingsOf = (id) => {
        if (!read.has(id)) read.set(id, readSettingsFile(fileOf(dir, id), config.defaultConfig));
        return read.get(id);
    };
    /** Every copy, newest first, with "Before 3.0" (config.custom.backup.js) placed by its time. */
    const listAll = async () => {
        const backup = await beforeThree(dir);
        const copies = await listConfigCopies(dir);
        return backup ? [...copies, backup].sort((a, b) => b.time - a.time) : copies;
    };

    /**
     * Every copy, newest first, each with what changed since the copy before it (`since`: the settings' paths, or
     * `first` for the oldest, null when it can't be read), and the last failure to keep a copy.
     */
    app.get("/api/config-copies", async (req, res) => {
        let copies;
        try {
            copies = await listAll();
        } catch (error) {
            // The folder can't be read (a file in its place, no permission): no copies, and say why.
            return res.json({
                copies: [],
                warning: configCopyWarning() ?? `The config copies in ${dir} can't be read: ${error.message}`,
            });
        }
        for (const id of read.keys()) if (!copies.some((copy) => copy.id === id)) read.delete(id);
        const listed = copies.map((copy, i) => {
            const older = copies[i + 1];
            let since = null;
            try {
                since = older
                    ? {
                          paths: diffSettings(settingsOf(older.id), settingsOf(copy.id), config.defaultConfig).map(
                              (change) => change.path
                          ),
                          first: false,
                      }
                    : { paths: [], first: true };
            } catch (error) {
                log.debug(`What changed in config copy ${copy.id} can't be read: ${error.message}`);
            }
            return { ...copy, since };
        });
        res.json({ copies: listed, warning: configCopyWarning() });
    });

    /** The copy's settings, or null when an HTTP error was sent. */
    const copySettings = (id, res) => {
        if (typeof id !== "string" || !fileOf(dir, id)) {
            res.status(400).json({ error: "Missing or invalid id" });
            return null;
        }
        try {
            return settingsOf(id);
        } catch (error) {
            read.delete(id);
            res.status(404).json({ error: `Couldn't read this copy: ${error.message}` });
            return null;
        }
    };

    /** { id } -> { id, changes: [{ path, copy, now, restorable }] }, one per setting that differs from the settings now */
    app.post("/api/config-copies/compare", async (req, res) => {
        const { id } = await req.json();
        const copy = copySettings(id, res);
        if (!copy) return;
        // The settings the game changed itself (a nomore list from its console) count as now, as the config read does.
        await pullGameConfig(gameBridge, config.cheatConfig);
        res.json({ id, changes: diffSettings(copy, now(), config.defaultConfig) });
    });

    /**
     * A restore is a fork: first a copy of config.custom.js as it is ("Before restore", the way back), then the copy's
     * settings saved as the Settings page saves them, which leaves its own copy ("Restored from …"). Each setting is
     * then checked against the settings it left. A save that fails changes nothing, and its copy before goes again.
     * One restore runs at a time, so two quick ones each get their own copy before.
     */
    async function restore(req, res) {
        const { id, select } = await req.json();
        if (
            select !== "all" &&
            !(
                Array.isArray(select) &&
                select.every((keys) => Array.isArray(keys) && keys.length && keys.every((k) => typeof k === "string"))
            )
        ) {
            return res.status(400).json({ error: 'select must be "all" or a list of setting paths' });
        }
        const copy = copySettings(id, res);
        if (!copy) return;
        await pullGameConfig(gameBridge, config.cheatConfig);
        const chosen = chosenChanges(diffSettings(copy, now(), config.defaultConfig), select);
        const save = restoreSave(chosen, select, copy, now());
        if (!save) return res.json({ ok: true, results: [], before: null, after: null });

        const text = await fs.readFile(path.join(dir, "..", "config.custom.js"), "utf8").catch((error) => {
            if (error.code === "ENOENT") return ""; // no file yet: every setting is its default
            throw error;
        });
        const before = await track(takeConfigCopy(dir, text, Date.now(), { kind: "before" }));
        const from =
            id === BEFORE_3 ? BEFORE_3 : ((await listConfigCopies(dir)).find((c) => c.id === id)?.time ?? null);
        let saved;
        try {
            saved = await saveConfiguration(save, gameBridge, { kind: "restored", from });
        } catch (error) {
            await removeConfigCopy(dir, before).catch(() => {});
            throw error;
        }
        // Read back: a setting restored is one that no longer differs from the copy.
        const left = new Set(
            diffSettings(copy, now(), config.defaultConfig).map((change) => JSON.stringify(change.path))
        );
        const results = chosen.map((change) => ({ path: change.path, ok: !left.has(JSON.stringify(change.path)) }));
        const game = saved.game;
        log.info(`Restored ${results.filter((r) => r.ok).length} of ${results.length} settings from config copy ${id}`);
        res.json({
            ok: results.every((r) => r.ok),
            results,
            before,
            after: saved.copy,
            gameKeptOld: Boolean(game && !game.gameApplied && !game.contextLost),
        });
    }

    let running = Promise.resolve();
    /**
     * { id, select: "all" | [[...keys]] } -> { ok, results: [{ path, ok }], before, after, gameKeptOld }: the ids of the
     * copies taken before and after (before null when nothing was left to restore), and whether the running game kept
     * its old settings (the file has the restored ones).
     */
    app.post("/api/config-copies/restore", async (req, res) => {
        const turn = running.then(() => restore(req, res));
        running = turn.catch(() => {});
        try {
            await turn;
        } catch (error) {
            log.error("Error in /api/config-copies/restore:", error);
            res.status(500).json({ error: error.message });
        }
    });
}

module.exports = { setupConfigCopyRoutes };
