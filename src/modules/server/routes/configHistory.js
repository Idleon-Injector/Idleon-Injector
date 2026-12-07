const { createLogger } = require("../../utils/logger");
const { getRuntimePath } = require("../../utils/runtimePaths");
const { broadcastCheatStates } = require("../wsServer");
const {
    BEFORE_3,
    fileOf,
    listConfigCopies,
    beforeThree,
    diffSettings,
    undoSave,
    same,
    plain,
    valueAt,
} = require("../../configCopies");
const {
    readSettingsFile,
    saveConfiguration,
    configCopyWarning,
    pullGameConfig,
} = require("../../config/configManager");

const log = createLogger("Config history");

const keyOf = (path) => JSON.stringify(path);

/** A toggle cheat's state in the game's cheat states ("w1 companion" -> states.w1.companion), or undefined. */
const toggleState = (states, command) => {
    const words = command.split(" ");
    if (words.length === 1) {
        const group = states[`${words[0]}s`]; // a group's own switch ("godlike")
        return typeof group === "boolean"
            ? group
            : typeof states[words[0]] === "boolean"
              ? states[words[0]]
              : undefined;
    }
    const state = words.length === 2 ? states[words[0]]?.[words[1]] : undefined;
    return typeof state === "boolean" ? state : undefined;
};

/**
 * History › Config history: each settings change (what differs between a copy of config.custom.js and the copy before
 * it, configCopies.js), with Undo through the same save as the Settings page, so the running game gets the old values
 * too, and a startup cheat's running state follows. "Before 3.0" (config.custom.backup.js) is put back the same way.
 * @param {object} app - TinyRouter
 * @param {object} gameBridge
 * @param {{ cheatConfig: object, startupCheats: string[], injectorConfig: object, defaultConfig: object }} config - the
 *   live settings, as the other routes get them
 * @param {string} [dir] - where the copies are; config.custom.js and config.custom.backup.js sit beside it
 */
function setupConfigHistoryRoutes(app, gameBridge, config, dir = getRuntimePath("config-copies")) {
    const now = () => ({
        startupCheats: config.startupCheats,
        cheatConfig: config.cheatConfig,
        injectorConfig: config.injectorConfig,
    });
    const liveValue = (path) =>
        path[0] === "startupCheats" ? config.startupCheats.includes(path[1]) : valueAt(now(), path);

    // Each copy's settings, read once: a copy never changes (a burst's update is a new copy).
    const read = new Map();
    const settingsOf = (id) => {
        if (!read.has(id)) read.set(id, readSettingsFile(fileOf(dir, id), config.defaultConfig));
        return read.get(id);
    };

    /**
     * Every change, newest first: `{ id, time, label, entries: [{ path, before, after, undoneAt }] }`, the copy's id and
     * what each setting was before it and after; `undoneAt` is when an undo (not undone itself) put it back. A copy
     * that can't be read leaves out its change and the one after it. "Before 3.0" is last: its entries go from the file
     * before 3.0 to the settings now.
     */
    const history = async () => {
        const copies = await listConfigCopies(dir);
        for (const id of read.keys()) if (!copies.some((copy) => copy.id === id)) read.delete(id);
        const lines = [];
        for (let i = 0; i < copies.length - 1; i++) {
            try {
                const entries = diffSettings(
                    settingsOf(copies[i + 1].id),
                    settingsOf(copies[i].id),
                    config.defaultConfig
                );
                if (entries.length) lines.push({ ...copies[i], from: copies[i + 1].id, entries });
            } catch (error) {
                log.debug(`The change in config copy ${copies[i].id} can't be read: ${error.message}`);
            }
        }
        // What each change's undos put back, newest undo first; an undo that is undone itself puts nothing back.
        const undos = new Map();
        for (const line of lines)
            if (line.label?.kind === "undo") undos.set(line.label.of, [...(undos.get(line.label.of) ?? []), line]);
        const undone = new Map();
        const undoneOf = (line) => {
            if (undone.has(line.id)) return undone.get(line.id);
            const back = new Map();
            for (const undo of undos.get(line.id) ?? []) {
                const redone = undoneOf(undo);
                for (const entry of undo.entries) {
                    const key = keyOf(entry.path);
                    if (!redone.has(key) && !back.has(key)) back.set(key, undo.time);
                }
            }
            undone.set(line.id, back);
            return back;
        };
        const backup = await beforeThree(dir);
        if (backup) {
            try {
                const entries = diffSettings(
                    readSettingsFile(fileOf(dir, BEFORE_3), config.defaultConfig),
                    now(),
                    config.defaultConfig
                );
                lines.push({ ...backup, entries });
            } catch (error) {
                log.debug(`The settings before 3.0 can't be read: ${error.message}`);
            }
        }
        return lines.map((line) => {
            const back = line.id === BEFORE_3 ? new Map() : undoneOf(line);
            return {
                ...line,
                entries: line.entries.map((entry) => ({ ...entry, undoneAt: back.get(keyOf(entry.path)) ?? null })),
            };
        });
    };

    /** Every change, newest first (see history), as JSON, and the last failure to keep a copy. */
    app.get("/api/config-history", async (req, res) => {
        try {
            const lines = await history();
            res.json({
                lines: lines.map(({ id, from, time, label, entries }) => ({
                    id,
                    from,
                    time,
                    label,
                    entries: entries.map(({ path, before, after, undoneAt }) => ({
                        path,
                        before: plain(before),
                        after: plain(after),
                        undoneAt,
                    })),
                })),
                warning: configCopyWarning(),
            });
        } catch (error) {
            // The folder can't be read (a file in its place, no permission): say why.
            log.error("Error in /api/config-history:", error);
            res.status(500).json({ error: `Couldn't read ${dir}: ${error.message}` });
        }
    });

    /**
     * Each startup cheat the undo turned back runs as it now starts: on or off in the running game too. Answers the
     * cheats the game didn't take (an empty list when no game runs: nothing to follow).
     */
    const followStartup = async (changes) => {
        const commands = changes.filter((change) => change.path[0] === "startupCheats");
        if (!commands.length || !(await gameBridge.isAttached().catch(() => false))) return [];
        const states = await gameBridge.callHelper("cheatStateList").catch((error) => ({ error }));
        if (states.error || !states.value) return commands.map((change) => change.path[1]);
        const missed = [];
        let toggled = false;
        for (const { path, before } of commands) {
            const running = toggleState(states.value, path[1]);
            // A drop rule ("nomore Copper") is set on or off as asked, whatever it is now; other commands only run.
            if (running === undefined ? !path[1].startsWith("nomore ") : running === before) continue;
            const result = await gameBridge.executeCheat(path[1], before).catch((error) => ({ error }));
            if (result.error || !result.value?.ok) missed.push(path[1]);
            else toggled = true;
        }
        // The menu's switches show the game's cheats, as after any cheat run.
        if (toggled) await broadcastCheatStates().catch(() => {});
        return missed;
    };

    /**
     * Put back what a change's settings were before it: `paths` (each a setting's path), or every one not undone yet.
     * Nothing is saved when any of them changed since; a setting a page added (no value before) can't be taken away.
     */
    async function undo({ id, from, paths }) {
        // The settings the game changed itself (a nomore list from its console) count as now, as the config read does.
        await pullGameConfig(gameBridge, config.cheatConfig);
        let refused = null;
        let chosen = [];
        // Checked in the save's own turn: no other save can land between the check and the write.
        const saved = await saveConfiguration(
            async () => {
                const line = (await history()).find((entry) => entry.id === id);
                if (!line) return ((refused = { ok: false, error: "No longer in History" }), null);
                // Its older copy was pruned since History was read: the line now holds other changes.
                if (from !== undefined && line.from !== from)
                    return ((refused = { ok: false, error: "History changed. Open it again." }), null);
                const wanted = paths ? new Set(paths.map(keyOf)) : null;
                chosen = line.entries.filter((entry) =>
                    wanted ? wanted.has(keyOf(entry.path)) : !entry.undoneAt && entry.before !== undefined
                );
                if (!chosen.length) refused = { ok: false, error: "Nothing left to undo" };
                else if (chosen.some((entry) => entry.undoneAt)) refused = { ok: false, error: "Already undone" };
                else if (chosen.some((entry) => entry.before === undefined))
                    refused = { ok: false, error: "Added by a page, so it can't be taken away" };
                if (refused) return null;
                // "Before 3.0" goes from the file to the settings now: nothing there can have changed since.
                const changed = chosen.filter((entry) => !same(liveValue(entry.path), entry.after));
                if (changed.length) {
                    refused = {
                        ok: false,
                        error: "Changed since",
                        of: chosen.length,
                        changed: changed.map((entry) => ({ path: entry.path, now: plain(liveValue(entry.path)) })),
                    };
                    return null;
                }
                return undoSave(chosen, config.startupCheats, config.cheatConfig.nomore?.items);
            },
            gameBridge,
            { kind: "undo", of: id }
        );
        if (refused) return refused;
        const cheatsKept = await followStartup(chosen);
        log.info(`Undid ${chosen.length} setting(s) of config change ${id}`);
        const game = saved.game;
        return {
            ok: true,
            undone: chosen.length,
            gameKeptOld: Boolean(game && !game.gameApplied && !game.contextLost),
            cheatsKept,
        };
    }

    let running = Promise.resolve();
    /**
     * { id, from?, paths?: [[...keys]] } -> { ok, undone, gameKeptOld, cheatsKept }: how many settings went back, whether the
     * running game kept its old settings (the file has the undone ones) and the startup cheats it kept running as they
     * were. `{ ok: false, error, of?, changed? }` when nothing was saved: a setting changed since (each with its value
     * now), already undone, nothing left, or `from` (the older copy History showed the line from) no longer the line's.
     * One undo runs at a time.
     */
    app.post("/api/config-history/undo", async (req, res) => {
        // Read before it waits its turn: a request that waits gone (its page closed) can't hold up the undos after it.
        const body = await req.json().catch(() => null);
        const { id, from, paths } = body ?? {};
        if (
            typeof id !== "string" ||
            (from !== undefined && typeof from !== "string") ||
            (paths !== undefined && (!Array.isArray(paths) || !paths.every(Array.isArray)))
        )
            return res.status(400).json({ error: "Missing or invalid id, from or paths" });
        const turn = running.then(() => undo({ id, from, paths }));
        running = turn.catch(() => {});
        try {
            res.json(await turn);
        } catch (error) {
            log.error("Error in /api/config-history/undo:", error);
            res.status(500).json({ error: error.message });
        }
    });
}

module.exports = { setupConfigHistoryRoutes, toggleState };
