const { isDeepStrictEqual } = require("util");
const { createLogger } = require("../../utils/logger");
const { getRuntimePath } = require("../../utils/runtimePaths");
const {
    diffSave,
    isOtherGame,
    restoreWrites,
    whatStayed,
    writeCopy,
    listCopies,
    readCopy,
    pruneCopies,
} = require("../../saveCopies");
const { normalizeReadValue, writeGamePaths } = require("./game");
const { track } = require("../../shutdown");

const log = createLogger("Save copies");

// The game keeps the newest copy until it's taken; a save comes every ~4 minutes, so a copy waits at most this long.
const PULL_EVERY_MS = 30 * 1000;
// A cloud save is through in 1 to 5 seconds; without internet the menu shouldn't stand still for it.
const CLOUD_SAVE_MS = 10000;

/** A list as the game gave it back, without what Haxe adds to its maps (saveCopy.js leaves it out of a copy too). */
const withoutHaxe = (value) =>
    JSON.parse(JSON.stringify(value ?? null, (k, v) => (k === "__id__" || k === "hx__closures__" ? undefined : v)));

/** Whether what the game read back right after a write is what was written; null when it is, else what went wrong. */
const missed = (write, wrote) => {
    if (!wrote?.ok) return wrote?.error ?? "Write failed";
    if (write.remove) return wrote.gone ? null : "Write mismatch";
    const same =
        write.value !== null && typeof write.value === "object"
            ? isDeepStrictEqual(withoutHaxe(wrote.value), write.value)
            : isDeepStrictEqual(normalizeReadValue(wrote.value), write.value);
    return same ? null : "Write mismatch";
};

/**
 * Save copies (#32): pull each cloud save's copy from the game and store it, and the routes the History page uses.
 * @param {object} app - TinyRouter
 * @param {object} gameBridge
 * @param {string} [dir] - where the copies go; the injector's folder by default
 * @param {ReturnType<typeof import("../saveWatch").createSaveWatch>|null} [watch] - looks at what a restore breaks
 * @returns {{ pullSaveCopy: () => Promise<void>, stop: () => Promise<void> }} stop resolves once a copy being taken is stored
 */
function setupSaveCopyRoutes(app, gameBridge, dir = getRuntimePath("save-copies"), watch = null) {
    // The last failure to take or store a copy, for the History page; cleared by the next copy stored.
    let warning = null;
    const warn = (message) => {
        warning = message;
        log.warn(message);
    };

    async function pullSaveCopy() {
        let copy;
        try {
            const result = await gameBridge.callHelper("takeSaveCopy");
            if (result.error) return log.debug(`No save copy to take: ${result.error.text}`);
            copy = result.value;
        } catch (error) {
            return log.debug(`No save copy to take: ${error.message}`);
        }
        if (!copy) return;
        if (copy.error) return warn(`The game saved, but its copy couldn't be made: ${copy.error}`);
        try {
            // Tracked: if the game closes now, the injector waits for it (shutdown.js); the game kept no other copy.
            const id = await track(writeCopy(dir, copy.time, copy.json));
            warning = null;
            log.debug(`Save copy stored: ${id}`);
            const trimmed = await pruneCopies(dir);
            if (trimmed) log.info(`Removed the ${trimmed} oldest save copies: together they were over the size cap`);
        } catch (error) {
            warn(`A save copy couldn't be written to ${dir}: ${error.message}`);
        }
    }

    let pulling = Promise.resolve();
    const timer = setInterval(() => (pulling = pullSaveCopy()), PULL_EVERY_MS);
    timer.unref();

    /** The save now, as the game's JSON. */
    const readSaveNow = async () => {
        const result = await gameBridge.callHelper("readSave");
        if (result.error) throw new Error(`Couldn't read the save: ${result.error.text}`);
        return result.value;
    };

    /** Whether the game's cloud save got through, asked for now instead of up to 4 minutes from now (saveNow). */
    const saveToCloud = async () => {
        let late;
        const tooLate = new Promise((done) => (late = setTimeout(done, CLOUD_SAVE_MS, false)));
        const answer = Promise.resolve(gameBridge.callHelper("saveNow")).then(
            (result) => !result.error && result.value === "saved",
            () => false
        );
        const through = await Promise.race([answer, tooLate]);
        clearTimeout(late);
        return through;
    };

    /** The copy and the save now, or null when an HTTP error was sent. */
    async function copyAndNow(id, res) {
        if (!id || typeof id !== "string") {
            res.status(400).json({ error: "Missing or invalid id" });
            return null;
        }
        let copy;
        try {
            copy = await readCopy(dir, id);
        } catch (error) {
            res.status(404).json({ error: error.message });
            return null;
        }
        const nowJson = await readSaveNow();
        const now = JSON.parse(nowJson);
        // A character's values sit in the top-level keys only while it's in play, so they only line up then.
        if (copy.character !== now.character) {
            res.status(409).json({
                error: now.players?.includes(copy.character)
                    ? `This copy was taken while playing ${copy.character}. Switch to ${copy.character} to compare or restore it.`
                    : `This backup is from another account: ${copy.character} isn't on this one.`,
            });
            return null;
        }
        return { copy, now, nowJson };
    }

    /** Every stored copy, newest first, and the last failure to store one (null when the last copy went fine). */
    app.get("/api/save-copies", async (req, res) => {
        try {
            res.json({ copies: await listCopies(dir), warning });
        } catch (error) {
            // The folder can't be read (a file in its place, no permission): no copies, and say why.
            res.json({ copies: [], warning: warning ?? `The save copies in ${dir} can't be read: ${error.message}` });
        }
    });

    /**
     * What changed between each copy and the one before it of the same character, so the list can say it ("Cards,
     * Stamps, 3 more"). Copies never change, so each answer is kept for the run, by the copy and the one before it (the
     * one before changes when retention deletes it). A copy with no earlier one is `first`.
     */
    const sinceCache = new Map(); // "id older-id" -> { keys: [{ key, n }], itself, first }
    const parsed = new Map(); // a few read copies: the list asks newest first, so each one is the next one's older
    const readParsed = async (id) => {
        if (!parsed.has(id)) {
            if (parsed.size >= 4) parsed.delete(parsed.keys().next().value);
            parsed.set(id, await readCopy(dir, id));
        }
        return parsed.get(id);
    };
    const sinceBefore = async (copies, id) => {
        const at = copies.findIndex((c) => c.id === id);
        if (at < 0) return null;
        const keyOf = (older) => `${id} ${older?.id ?? ""}`;
        let older = null;
        for (const c of copies.slice(at + 1)) {
            if (c.character !== copies[at].character) continue;
            if (sinceCache.has(keyOf(c))) return sinceCache.get(keyOf(c));
            // One that can't be read is passed over: it says so itself.
            if (!(await readParsed(c.id).catch(() => null))) continue;
            older = c;
            break;
        }
        const key = keyOf(older);
        if (sinceCache.has(key)) return sinceCache.get(key);
        const copy = await readParsed(id); // the first one has to be readable too
        let since;
        if (!older) since = { keys: [], itself: 0, first: true };
        else {
            const counts = new Map();
            let itself = 0;
            for (const { key, changes } of diffSave(await readParsed(older.id), copy)) {
                const own = changes.filter((change) => !change.onItsOwn).length;
                itself += changes.length - own;
                if (own) counts.set(key, own);
            }
            const keys = [...counts].sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, n }));
            since = { keys, itself, first: false };
        }
        sinceCache.set(key, since);
        return since;
    };

    /** { ids } -> { since: { [id]: { keys: [{ key, n }], itself, first } | null } }, null for a copy that can't be read */
    app.post("/api/save-copies/since", async (req, res) => {
        try {
            const { ids } = await req.json();
            if (!Array.isArray(ids)) return res.status(400).json({ error: "ids must be a list" });
            const copies = await listCopies(dir);
            const since = {};
            for (const id of ids.slice(0, 50)) {
                since[id] = await sinceBefore(copies, id).catch(() => null);
            }
            res.json({ since });
        } catch (error) {
            log.error("Error in /api/save-copies/since:", error);
            res.status(500).json({ error: error.message });
        }
    });

    /** { id } -> { id, character, otherGame, groups: [{ key, changes: [{ path, copy, now, neverRestored, restorable }] }] } */
    app.post("/api/save-copies/compare", async (req, res) => {
        try {
            const { id } = await req.json();
            const both = await copyAndNow(id, res);
            if (!both) return;
            res.json({
                id,
                character: both.copy.character,
                otherGame: isOtherGame(both.copy, both.now),
                groups: diffSave(both.copy, both.now),
            });
        } catch (error) {
            log.error("Error in /api/save-copies/compare:", error);
            res.status(500).json({ error: error.message });
        }
    });

    /**
     * A restore is a fork: first a copy of the save as it is ("Before restore", the way back), then the copy's values
     * are written through the same game helper as the write-many route, each checked as the game read it back in that
     * same call (#78), then a copy of the save after it ("Restored from <copy> (<what>)"). One restore runs at a time,
     * so two quick ones each get their own before-copy.
     */
    async function restore(req, res) {
        const { id, select } = await req.json();
        if (select !== "all" && !(Array.isArray(select) && select.every((s) => typeof s === "string" && s))) {
            return res.status(400).json({ error: 'select must be "all" or a list of paths' });
        }
        const both = await copyAndNow(id, res);
        if (!both) return;
        const groups = diffSave(both.copy, both.now);
        const writes = restoreWrites(groups, select);
        if (writes.length === 0)
            return res.json({
                ok: true,
                results: [],
                stayed: whatStayed(groups, select),
                before: null,
                after: null,
                afterError: null,
                cloudSaved: null,
            });

        const before = await track(writeCopy(dir, Date.now(), both.nowJson, { kind: "before" }));
        let written;
        const endWatch = watch?.start(before);
        try {
            // Only while the copy's character is in play, checked by the game as it writes.
            written = await writeGamePaths(gameBridge, writes, both.copy.character, { restore: true });
        } catch (error) {
            if (error.refused) return res.status(409).json({ error: error.message, before });
            throw error;
        } finally {
            endWatch?.();
        }
        const results = writes.map((write, i) => {
            const error = missed(write, written.results?.[i]);
            return { path: write.path, ok: !error, ...(error && { error }) };
        });
        const failed = new Set(results.filter((r) => !r.ok).map((r) => r.path.slice(4)));
        const landed = results.filter((r) => r.ok).length;
        log.info(`Restored ${landed} of ${writes.length} values from save copy ${id}`);
        let after = null;
        let afterError = null;
        if (landed) {
            const keys = [...new Set(writes.map((write) => write.path.slice(4).split(/[.[]/)[0]))];
            const what = select === "all" ? "all" : keys.length === 1 ? keys[0] : `${keys.length} keys`;
            try {
                const copyTime = (await listCopies(dir)).find((c) => c.id === id)?.time ?? null;
                // Tracked, like the copy before: the restore already changed the game.
                after = await track(
                    writeCopy(dir, Date.now(), await readSaveNow(), { kind: "restored", from: copyTime, what })
                );
            } catch (error) {
                // The values are written by now: the restore stands, only its copy after is missing.
                afterError = error.message;
                log.warn(`The copy after a restore couldn't be made: ${error.message}`);
            }
        }
        res.json({
            ok: landed === writes.length,
            results,
            stayed: whatStayed(groups, select, failed),
            before,
            after,
            afterError,
            // Closing the game before its next cloud save would lose the restore.
            cloudSaved: landed ? await saveToCloud() : null,
            broken: (await watch?.brokenBy(before)) ?? { problems: [], more: false },
        });
    }

    /**
     * { id, select: "all" | paths } -> { ok, results: [{ path, ok, error? }], stayed: [{ key, n }], before, after,
     * afterError }: what is still different from the copy, by save key (whatStayed), the ids of the copies taken before
     * and after (null when nothing was left to restore, or nothing landed), whether the game's cloud save got through
     * after it (`cloudSaved`, null when nothing landed), what it broke in the save (`broken`: { problems, more }), and why the copy after is missing when
     * the restore landed but it couldn't be made.
     */
    let running = Promise.resolve();
    app.post("/api/save-copies/restore", async (req, res) => {
        const turn = running.then(() => restore(req, res));
        running = turn.catch(() => {});
        try {
            await turn;
        } catch (error) {
            log.error("Error in /api/save-copies/restore:", error);
            res.status(500).json({ error: error.message });
        }
    });

    const stop = () => {
        clearInterval(timer);
        return pulling;
    };
    return { pullSaveCopy, stop };
}

module.exports = { setupSaveCopyRoutes };
