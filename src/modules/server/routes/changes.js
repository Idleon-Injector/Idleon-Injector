/**
 * The change log (#31): every value a WebUI page saved this game session, grouped by the action that saved it,
 * so the History page and Undo can put the old values back. It lives here, in memory, so a WebUI reload keeps it;
 * the injector serves one game session (nothing re-attaches after the game closes), so a restart starts it empty.
 *
 * A page's write brings its entries along: they are in the log before the game gets the write, and leave it again
 * when the game says a value didn't land. So a save whose answer gets lost on the way back is in History too. An Undo's
 * write names the entries it puts back in the same way, and they are marked here once the game answered.
 *
 * The steps that belong to a change (`after`: its stat update, writes worked out from that) come along too and run here
 * once its values landed, so a page whose connection went leaves nothing half done. The action keeps its stat update:
 * an Undo of it runs that again, from wherever it is pressed.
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

/** Run a change's stat update; rejects with the reason when the game refused it or didn't answer. */
const runCommand = async (gameBridge, command) => {
    const { value, error } = await gameBridge.executeCheat(command);
    if (error) throw new Error(error.text);
    if (!value?.ok) throw new Error(value?.message ?? NO_ANSWER);
};
/** The stat update an Undo of `stored` runs again: `{ ok }` with its `error`, or undefined where it has none. */
const updateAfterUndo = async (gameBridge, { after }) => {
    if (!after) return undefined;
    return runCommand(gameBridge, after).then(
        () => ({ ok: true }),
        (error) => ({ ok: false, step: "cheat", error: error.message })
    );
};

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

const MAX_WORDS = 20;
const isText = (value) => typeof value === "string" && value.length <= 200;
/** `{ says }` with only what History reads, each part short and flat, so it can't make the log unreadable; {} for none. */
const saysOf = (says) => {
    const { name, picture, words } = says ?? {};
    const pairs = (Array.isArray(words) ? words : [])
        .filter((pair) => Array.isArray(pair) && Object(pair[0]) !== pair[0] && isText(pair[1]))
        .slice(0, MAX_WORDS)
        .map(([value, word]) => [value, word]);
    const kept = {
        ...(isText(name) && { name }),
        ...(isText(picture) && { picture }),
        ...(pairs.length && { words: pairs }),
    };
    return Object.keys(kept).length ? { says: kept } : {};
};

/** @param {ReturnType<typeof import("../saveWatch").createSaveWatch>|null} [watch] - looks at what bigger changes break */
function createChangeLog(watch = null) {
    // Oldest first; each { id, page, label, place, time, after?, entries: [{ index, path, slot, before, hasBefore, after,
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
                // A clock that runs on by itself (a plant's growth): Undo puts it back though it went up.
                ...(entry.runs === true && { runs: true }),
                // The game had nothing there: Undo takes a map's entry out again.
                ...(entry.absent === true && { absent: true }),
                // What the page knew of it, for History to say: its thing's name and picture, a value's word ({ name,
                // picture, words: [[value, word]] }).
                ...saysOf(entry.says),
                // The game hasn't answered yet.
                waiting: true,
            };
            stored.entries.push(kept);
            return { stored, kept };
        });
    };

    /** The game answered (`landed` per write), or never did (null). */
    const settlePut = (entries, landed) =>
        entries.forEach((entry, i) => {
            if (!entry) return;
            delete entry.kept.waiting;
            if (!landed) entry.kept.unsure = true;
            else if (!landed[i]) drop(entry);
        });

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
        // Put back in another place (an item whose slot was taken): no write goes over a newer save of the values.
        const elsewhere = !found.some((list) => list.length);
        const all = elsewhere ? back.map((index) => byIndex.get(index)) : found.flat();
        if (all.some((entry) => !entry)) return { refused: "no longer in History" };
        if (all.some((entry) => entry.undone)) return { refused: "already undone" };
        if (all.some((entry) => entry.waiting)) return { refused: "still saving" };
        if (all.some((entry) => entry.undo?.waiting)) return { refused: "still undoing" };
        if (elsewhere) return { stored, found, back: all, elsewhere };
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

    const settleUndo = ({ stored, found, back, elsewhere }, landed) => {
        if (elsewhere) for (const entry of back) delete entry.undo;
        found.forEach((list, i) => {
            for (const entry of list) {
                delete entry.undo.waiting;
                if (!landed) continue;
                delete entry.undo;
                if (landed[i]) entry.undone = true;
            }
        });
        if (!(elsewhere ? landed?.every(Boolean) : landed?.some((ok, i) => ok && found[i].length))) return;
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
         * Whether `undo` ({ id, entries, back }) names the entries, by their numbers, that each write puts back, and
         * those whose old value the game has already. Where no write names one, the writes together put `back` in
         * another place.
         */
        undoFits: (undo, writes) =>
            typeof undo?.id === "string" &&
            Array.isArray(undo.back) &&
            Array.isArray(undo.entries) &&
            undo.entries.length === writes.length &&
            undo.entries.every((list) => list === null || (Array.isArray(list) && list.every(Number.isInteger))),

        /**
         * Run a page's write with its entries in the log, or an Undo's with the entries it puts back marked.
         * A bigger change (`change.action.big`: one that offers Undo beside its button; or many values at once) and an
         * Undo are watched for what they break in the save.
         * @param {{ write?: string, change?: object, undo?: object, after?: { cheat: string } }} request - the write's
         *   id, what to log or what it undoes, and the steps that belong to the change
         * @param {Array<{ path: string, value: any }>} writes
         * @param {() => Promise<{ status: number, body: object, landed: Array<boolean>|null, wrote?: boolean }>} send -
         *   never rejects; `landed` says it per write, and is null when nobody knows; `wrote`: a value was written, also
         *   one the game then kept differently
         * @param {(landed: Array<boolean>|null, action: object|undefined, add: Function) => Promise<object>} [finish] -
         *   the change's own steps, run once a value was written (or nobody knows) and before anything of it can be undone;
         *   what it returns joins the answer. `add(writes, entries)` logs further writes under the same action and
         *   returns what to call with how they landed
         * @returns {Promise<{ status: number, body: object }>}
         */
        run({ write, change, undo, after }, writes, send, finish = async () => ({})) {
            let settle;
            let stored;
            const added = [];
            const add = (more, entries) => {
                const one = { entries: change ? put({ action: change.action, entries }, more) : [], landed: null };
                added.push(one);
                return (landed) => (one.landed = landed);
            };
            let answer = null;
            if (undo) {
                const taken = takeBack(undo, writes);
                if (taken.refused) answer = Promise.resolve({ status: 409, body: { error: taken.refused } });
                else {
                    taken.found.forEach((list, i) =>
                        list.forEach((entry) => (entry.undo = { value: writes[i].value, waiting: true }))
                    );
                    let settleNote = () => {};
                    if (taken.elsewhere) {
                        for (const entry of taken.back) entry.undo = { value: entry.before, waiting: true };
                        // Not in the log by itself: no older Undo of the place it went to may take it away.
                        settleNote = noteUnlogged(writes);
                    }
                    stored = taken.stored;
                    settle = (landed) => {
                        settleUndo(taken, landed);
                        settleNote(landed);
                    };
                }
            } else if (change) {
                const entries = put(change, writes);
                stored = actions.find((action) => action.id === change.action.id);
                if (after && stored) stored.after = after.cheat;
                settle = (landed) => settlePut(entries, landed);
            } else settle = noteUnlogged(writes);
            const id = change?.action.id ?? undo?.id;
            const isBig = Boolean(undo) || change?.action.big === true || (Boolean(change) && writes.length > 1);
            // Asked before the write is sent, so the game looks before it writes.
            const endWatch = answer ? undefined : watch?.start(id, { undo: Boolean(undo), watched: isBig });
            const sent = { at: Infinity };
            answer ??= send()
                .then(async ({ status, body, landed, wrote = !landed }) => {
                    const done = wrote ? await finish(landed, stored, add) : {};
                    settle(landed);
                    for (const one of added) settlePut(one.entries, one.landed);
                    return { status, body: { ...body, ...done } };
                })
                .finally(endWatch);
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
 * @param {object} gameBridge
 * @param {ReturnType<typeof import("../saveWatch").createSaveWatch>} watch
 */
function setupChangeRoutes(app, { actions, answerTo }, gameBridge, watch) {
    /** Every action this session, newest first. */
    app.get("/api/changes", (req, res) => {
        res.json({ actions: [...actions].reverse() });
    });

    /** { problems, more }: what the action `id`, or with `undo` the newest Undo of it, broke in the save and is still broken; 503 when nobody knows. */
    app.get("/api/changes/broken", async (req, res) => {
        const { searchParams } = new URL(req.url, "http://localhost");
        const broken = await watch.brokenBy(searchParams.get("id"), { undo: searchParams.has("undo") });
        if (!broken) return res.status(503).json({ error: "Couldn't check the save" });
        res.json(broken);
    });

    /** The answer to a write again, once the game gave it; 404 when that write never came here. */
    app.get("/api/changes/answer", async (req, res) => {
        const answer = answerTo(new URL(req.url, "http://localhost").searchParams.get("write"));
        if (!answer) return res.status(404).json({ error: "No such write" });
        const { status, body } = await answer;
        res.status(status).json(body);
    });

    /**
     * { id, indexes } marks those entries of the action as undone: the game has their old values already. The Undo that
     * put them back may not have got to the stats, so its stat update runs again.
     */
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
        res.json({ ok: true, after: await updateAfterUndo(gameBridge, stored) });
    });
}

module.exports = { createChangeLog, setupChangeRoutes, runCommand, updateAfterUndo, NO_ANSWER };
