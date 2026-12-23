/**
 * The change log (#31): every value a WebUI page saved this game session, grouped by the action that saved it,
 * so the History page and Undo can put the old values back. It lives here, in memory, so a WebUI reload keeps it;
 * the injector serves one game session (nothing re-attaches after the game closes), so a restart starts it empty.
 *
 * A page's write brings its entries along: they are in the log before the game gets the write, and leave it again
 * when the game says a value didn't land. So a save whose answer gets lost on the way back is in History too. An Undo's
 * write names the entries it puts back in the same way, and they are marked here once the game answered.
 */

// ponytail: oldest actions drop past this; the History page shows a session, not an archive.
const MAX_ACTIONS = 300;
// How long a write's answer is kept for a page that didn't get its own: it asks within seconds.
const ANSWER_MS = 60000;
// What the page says when a write's answer from the game got lost (api.js says the same when it can't ask any more).
const NO_ANSWER = "No answer from the game. It may have saved.";

const isEntry = (entry) =>
    entry &&
    typeof entry === "object" &&
    typeof entry.path === "string" &&
    entry.path.length > 0 &&
    (entry.character === null || typeof entry.character === "string");

const plainPath = (path) => path.replace(/^gga\./, "");
/** A path and every one it is inside of (`CogMap[3].h`: also `CogMap[3]` and `CogMap`). */
const withParents = (path) => [...[...path.matchAll(/[.[]/g)].map((end) => path.slice(0, end.index)), path];
/**
 * The newest save (its number) of each path, to ask whether one is newer than `index` at a path, inside it or around
 * it. Looked up instead of compared one by one: the server answers nothing else meanwhile, and a log can be big.
 */
const newestSaves = () => {
    const at = new Map();
    const inside = new Map();
    const keep = (map, path, index) => {
        if (!(map.get(path) >= index)) map.set(path, index);
    };
    return {
        add: (path, index) => {
            keep(at, path, index);
            for (const parent of withParents(path)) keep(inside, parent, index);
        },
        isAfter: (index, path) =>
            inside.get(path) > index || withParents(path).some((parent) => at.get(parent) > index),
    };
};

function createChangeLog() {
    // Oldest first; each { id, page, label, place, time, entries: [{ index, path, slot, before, hasBefore, after,
    // character, live, undone, still, unless, waiting?, unsure?, undo? }] }. `index` is an entry's own number, higher
    // for a later one. `waiting`: the game hasn't answered its save yet; `unsure`: it never did. `undo` ({ value,
    // waiting? }): an Undo wrote `value` there, and the game hasn't answered that yet, or never did.
    const actions = [];
    const answers = new Map(); // a write's id -> { answer: Promise<{ status, body }>, at }, null once that is too old
    const unlogged = new Map(); // path -> the number of the newest write there that isn't in the log (Search)
    let entryCount = 0;

    const put = ({ action, entries }, writes) => {
        let stored = actions.find((entry) => entry.id === action.id);
        if (!stored) {
            stored = {
                id: action.id,
                page: String(action.page ?? ""),
                label: String(action.label ?? ""),
                // Where it was made ({ view, page }), so an undo can have that page read the game again.
                place: { view: String(action.place?.view ?? ""), page: String(action.place?.page ?? "") },
                time: Date.now(),
                entries: [],
            };
            actions.push(stored);
            if (actions.length > MAX_ACTIONS) actions.shift();
        }
        return entries.map((entry, i) => {
            if (!entry) return null;
            const kept = {
                index: entryCount++,
                path: entry.path,
                // Where the character's value is, live or saved (`Lv0[2]`); the account's: its path.
                slot: typeof entry.slot === "string" ? entry.slot : entry.path,
                before: entry.before,
                hasBefore: entry.hasBefore === true,
                after: writes[i].value,
                character: entry.character,
                live: entry.live === true,
                undone: false,
                // What the game must still hold for an Undo to put it back, beside the value itself ([{ path, value }]).
                still: Array.isArray(entry.still) ? entry.still : [],
                // What another place must not hold by then, with the reason Undo gives ([{ path, value, reason }]).
                unless: Array.isArray(entry.unless) ? entry.unless : [],
                // Saved as one with the action's others marked so: Undo puts all of them back, or none.
                ...(entry.together === true && { together: true }),
                // Runs on by itself (a plant's growth): Undo puts it back though it moved.
                ...(entry.runs === true && { runs: true }),
                // The game hasn't answered yet.
                waiting: true,
            };
            stored.entries.push(kept);
            return { stored, kept };
        });
    };

    const drop = ({ stored, kept }) => {
        stored.entries = stored.entries.filter((entry) => entry !== kept);
        if (!stored.entries.length && actions.includes(stored)) actions.splice(actions.indexOf(stored), 1);
    };

    /**
     * What an Undo's write puts back, per write, or why it may not: a value with a newer save stays as it is. Asked as
     * the write is sent: a save that came here before it reaches the game before it too.
     */
    const takeBack = ({ id, entries, back }, writes) => {
        const stored = actions.find((action) => action.id === id);
        const byIndex = new Map(stored?.entries.map((entry) => [entry.index, entry]));
        const found = entries.map((indexes) => (indexes ?? []).map((index) => byIndex.get(index)));
        const all = found.flat();
        if (all.some((entry) => !entry)) return { refused: "no longer in History" };
        if (all.some((entry) => entry.undone)) return { refused: "already undone" };
        if (all.some((entry) => entry.waiting)) return { refused: "still saving" };
        if (all.some((entry) => entry.undo?.waiting)) return { refused: "still undoing" };
        const mine = new Set([...all.map((entry) => entry.index), ...back]);
        // The same value is the same slot of the same character; in doubt whose it is, the same path.
        const slots = new Map();
        const [ofAccount, ofCharacters, others] = [newestSaves(), newestSaves(), newestSaves()];
        for (const entry of actions.flatMap((action) => action.entries)) {
            if (entry.undone || mine.has(entry.index)) continue;
            const { character, index } = entry;
            if (!slots.has(character)) slots.set(character, newestSaves());
            slots.get(character).add(entry.slot, index);
            (character === null ? ofAccount : ofCharacters).add(entry.path, index);
        }
        for (const [path, index] of unlogged) others.add(path, index);
        const isNewer = ({ index, character, slot, path }) =>
            slots.get(character)?.isAfter(index, slot) ||
            (character === null ? ofCharacters : ofAccount).isAfter(index, path) ||
            others.isAfter(index, path);
        const written = found.some((list, i) =>
            list.some((entry) => others.isAfter(entry.index, plainPath(writes[i].path)))
        );
        if (written || all.some(isNewer)) return { refused: "changed since" };
        return { stored, found, back: back.map((index) => byIndex.get(index)).filter(Boolean) };
    };

    const settleUndo = ({ stored, found, back }, landed) => {
        found.forEach((list, i) => {
            for (const entry of list) {
                delete entry.undo.waiting;
                if (!landed) continue;
                delete entry.undo;
                if (landed[i]) entry.undone = true;
            }
        });
        if (!landed?.some((ok, i) => ok && found[i].length)) return;
        for (const entry of back) entry.undone = true;
        stored.undoneAt = Date.now();
    };

    /** A write that isn't in the log counts as a newer save of its path all the same. */
    const noteUnlogged = (writes) => {
        const index = entryCount++;
        const paths = writes.map((write) => plainPath(write.path));
        const old = paths.map((path) => unlogged.get(path));
        for (const path of paths) unlogged.set(path, index);
        return (landed) =>
            paths.forEach((path, i) => {
                if (!landed || landed[i] || unlogged.get(path) !== index) return;
                if (old[i] === undefined) unlogged.delete(path);
                else unlogged.set(path, old[i]);
            });
    };

    return {
        actions,

        /** The answer to a write sent here, once there is one; null when it never came here. */
        answerTo: (write) => {
            if (!answers.has(write)) return null;
            return answers.get(write)?.answer ?? { status: 500, body: { error: NO_ANSWER, unsure: true } };
        },

        /** Whether `change` ({ action: { id }, entries }) names one entry, or null for a mere check, per write. */
        fits: (change, writes) =>
            Boolean(change?.action) &&
            typeof change.action.id === "string" &&
            change.action.id !== "" &&
            Array.isArray(change.entries) &&
            change.entries.length === writes.length &&
            change.entries.every((entry) => entry === null || isEntry(entry)),

        /**
         * Whether `undo` ({ id, entries, back, clear }) names the entries, by their numbers, that each write puts
         * back, those whose old value the game has already, and the game's cached totals to clear after.
         */
        undoFits: (undo, writes) =>
            typeof undo?.id === "string" &&
            Array.isArray(undo.back) &&
            Array.isArray(undo.clear) &&
            undo.clear.every((path) => typeof path === "string") &&
            Array.isArray(undo.entries) &&
            undo.entries.length === writes.length &&
            undo.entries.every((list) => list === null || (Array.isArray(list) && list.every(Number.isInteger))),

        /**
         * Run a page's write with its entries in the log, or an Undo's with the entries it puts back marked.
         * @param {{ write?: string, change?: object, undo?: object }} request - the write's id, and what to log or
         *   what it undoes
         * @param {Array<{ path: string, value: any }>} writes
         * @param {() => Promise<{ status: number, body: object, landed: Array<boolean>|null }>} send - never rejects;
         *   `landed` says it per write, and is null when nobody knows
         * @returns {Promise<{ status: number, body: object }>}
         */
        run({ write, change, undo }, writes, send) {
            let settle;
            let answer = null;
            if (undo) {
                const taken = takeBack(undo, writes);
                if (taken.refused) answer = Promise.resolve({ status: 409, body: { error: taken.refused } });
                else {
                    taken.found.forEach((list, i) =>
                        list.forEach((entry) => (entry.undo = { value: writes[i].value, waiting: true }))
                    );
                    settle = (landed) => settleUndo(taken, landed);
                }
            } else if (change) {
                const entries = put(change, writes);
                settle = (landed) =>
                    entries.forEach((entry, i) => {
                        if (!entry) return;
                        delete entry.kept.waiting;
                        if (!landed) entry.kept.unsure = true;
                        else if (!landed[i]) drop(entry);
                    });
            } else settle = noteUnlogged(writes);
            const sent = { at: Infinity };
            answer ??= send().then(({ status, body, landed }) => {
                settle(landed);
                return { status, body };
            });
            sent.answer = answer.then((given) => {
                sent.at = Date.now();
                return given;
            });
            // ponytail: the ids stay for the session, so a late question isn't told that the write never came.
            for (const [id, old] of answers) if (old && Date.now() - old.at > ANSWER_MS) answers.set(id, null);
            if (typeof write === "string" && write) answers.set(write, sent);
            return sent.answer;
        },
    };
}

/**
 * @param {object} app - TinyRouter
 * @param {ReturnType<typeof createChangeLog>} log - the log the write routes fill
 */
function setupChangeRoutes(app, { actions, answerTo }) {
    /** Every action this session, newest first. */
    app.get("/api/changes", (req, res) => {
        res.json({ actions: [...actions].reverse() });
    });

    /** The answer to a write again, once the game gave it; 404 when that write never came here. */
    app.get("/api/changes/answer", async (req, res) => {
        const answer = answerTo(new URL(req.url, "http://localhost").searchParams.get("write"));
        if (!answer) return res.status(404).json({ error: "No such write" });
        const { status, body } = await answer;
        res.status(status).json(body);
    });

    /** { id, indexes } marks those entries of the action as undone: the game has their old values already. */
    app.post("/api/changes/undone", async (req, res) => {
        const { id, indexes } = await req.json();
        const stored = actions.find((entry) => entry.id === id);
        if (!stored || !Array.isArray(indexes)) return res.status(404).json({ error: "No such change" });
        for (const entry of stored.entries) {
            if (!indexes.includes(entry.index)) continue;
            entry.undone = true;
            delete entry.undo;
        }
        stored.undoneAt = Date.now();
        res.json({ ok: true });
    });
}

module.exports = { createChangeLog, setupChangeRoutes, NO_ANSWER };
