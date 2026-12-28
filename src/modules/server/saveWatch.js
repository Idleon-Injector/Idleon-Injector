/**
 * What a change broke in the save: the account check (checkSave, on the game side) right before a bigger change is
 * written and right after, compared. Only places that were whole before count, so what was broken already is never the
 * change's. The look before goes to the game just ahead of the write and nothing waits for either look; one that fails,
 * or a character switched in between, finds nothing.
 */
const { setSaveBroken } = require("./wsServer");

// Changes remembered: as many as the change log keeps (routes/changes.js).
const MAX_CHANGES = 300;
// A game that stops answering holds nobody up: the restore of a backup waits for this answer.
const ANSWER_MS = 3000;

/** A check's problems one place each, by a name that stays the same from check to check: a run's ends move. */
const byPlace = ({ problems }) => {
    const places = new Map();
    for (const problem of problems) {
        const { path, place } = problem;
        // An outpost is one thing, whatever of it is broken.
        if (place?.kind === "outpost") {
            const name = `outpost ${place.owner ?? ""} ${place.n}`;
            if (!places.has(name)) places.set(name, problem);
            continue;
        }
        const [, list, from, to] = /^(.*)\[(\d+)…(\d+)\]$/.exec(path) ?? [];
        if (!list) places.set(path, problem);
        else
            for (let i = Number(from); i <= Number(to); i++) {
                const one = { path: `${list}[${i}]`, what: problem.what, limit: problem.limit, count: 1, place };
                if (place) one.place = { ...place, n: place.n + i - from, to: undefined };
                places.set(one.path, one);
            }
    }
    return places;
};

const undoOf = (id) => `undo ${id}`;

/** @param {object} gameBridge */
function createSaveWatch(gameBridge) {
    // A change's id -> { had: the look before its first write, broke: the places it broke, who, compared: Promise }
    const changes = new Map();
    // Changes whose first write wasn't looked at: what was broken before them, nobody knows.
    const unseen = new Set();
    let running = 0; // writes sent, or their own steps, that aren't over
    let endOpen = null; // ends the change being written now with the look it's given

    /** The save now: `{ who, places, cut }` (`cut`: more is broken than the check lists), or null. Never rejects. */
    const look = async () => {
        try {
            const { value: check, error } = await gameBridge.callHelper("checkSave");
            if (error) return null;
            void setSaveBroken(check.total > 0);
            const listed = check.problems.reduce((sum, { count }) => sum + count, 0);
            return {
                who: `${check.inPlay} ${check.character}`,
                places: byPlace(check),
                cut: check.total > listed,
            };
        } catch {
            return null;
        }
    };
    const end = (seen) => {
        endOpen?.(seen);
        endOpen = null;
    };

    const compare = (change, had, before, after) => {
        // With more broken before than the check lists, a place that is listed now may be an old one.
        if (!had || !before || !after || before.who !== after.who || before.cut || had.cut) return;
        // Another character's values had other paths then.
        if (had.who !== after.who) return;
        change.who = after.who;
        for (const [name, problem] of after.places)
            if (!before.places.has(name) && !had.places.has(name)) change.broke.set(name, problem);
    };

    const stillBroken = async (change) => {
        await change?.compared;
        if (!change?.broke.size) return { problems: [], more: false };
        const now = await look();
        // Another character's values stand in the same places.
        if (now?.who !== change.who) return null;
        for (const name of [...change.broke.keys()]) {
            if (now.places.has(name)) continue;
            // Not listed isn't put right while the list is cut.
            if (now.cut) return null;
            // Put right: broken again later, it's something else's doing.
            change.broke.delete(name);
        }
        return { problems: [...change.broke.values()], more: now.cut };
    };

    return {
        /**
         * Call right before a write is sent, any write. One that isn't `watched` only ends the change before it: what it
         * breaks isn't that one's. A change sent while another write still runs gets no blame at all, as the other's own
         * steps (a stat update) may come after it. `undo`: it puts the change `id` back; what was broken before that change
         * isn't the Undo's doing either, and nothing is where that wasn't looked at. The change keeps its own record: the
         * game may refuse the Undo.
         * @returns {() => void} call once the write and its own steps are over
         */
        start(id, { undo = false, watched = true } = {}) {
            const alone = running++ === 0;
            if (!watched) {
                if (id && !changes.has(id)) unseen.add(id);
                if (endOpen) end(look());
                return () => void running--;
            }
            const before = look();
            end(before);
            const known = changes.get(id);
            const undone = { had: unseen.has(id) ? null : known?.had, broke: new Map(), compared: null };
            const change = undo ? undone : (known ?? { had: before, broke: new Map(), compared: null });
            const name = undo ? undoOf(id) : id;
            changes.delete(name);
            changes.set(name, change);
            if (changes.size > MAX_CHANGES) changes.delete(changes.keys().next().value);
            const after = new Promise((resolve) => (endOpen = resolve));
            const mine = endOpen;
            change.compared = Promise.all([change.had, before, after, change.compared]).then(([had, was, is]) =>
                alone ? compare(change, had, was, is) : null
            );
            return () => {
                running--;
                if (endOpen === mine) end(look());
            };
        },

        /**
         * What the change `id` (`undo`: the newest Undo of it) broke that is still broken: `{ problems, more }`, the check's own entries (`more`: beyond
         * those it lists). Null when that can't be told now: the check failed or lists too little, another character is in
         * play, or the game doesn't answer in time.
         */
        async brokenBy(id, { undo = false } = {}) {
            let timer;
            const late = new Promise((resolve) => (timer = setTimeout(resolve, ANSWER_MS, null)));
            const found = await Promise.race([stillBroken(changes.get(undo ? undoOf(id) : id)), late]);
            clearTimeout(timer);
            return found;
        },
    };
}

module.exports = { createSaveWatch };
