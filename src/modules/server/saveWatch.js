/**
 * What a change broke in the save: the account check (checkSave, on the game side) right before a bigger change is
 * written and right after, compared. Only places that were whole before count, so what was broken already is never the
 * change's. The look before goes to the game just ahead of the write and nothing waits for either look; one that fails,
 * or a character switched in between, finds nothing.
 */
const { setSaveBroken } = require("./wsServer");

// Changes remembered: as many as the change log keeps (routes/changes.js).
const MAX_CHANGES = 300;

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

/** @param {object} gameBridge */
function createSaveWatch(gameBridge) {
    // A change's id -> { had: the look before its first write, broke: the places it broke, who, compared: Promise }
    const changes = new Map();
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
        if (!before || !after || before.who !== after.who || before.cut || had?.cut) return;
        change.who = after.who;
        for (const [name, problem] of after.places)
            if (!before.places.has(name) && !had?.places.has(name)) change.broke.set(name, problem);
    };

    return {
        /**
         * Call right before the write is sent. `undo`: it puts the change `id` back; what was broken before that change
         * isn't the Undo's doing either.
         * @returns {() => void} call once the write and its own steps are over
         */
        start(id, { undo = false } = {}) {
            const before = look();
            end(before);
            const known = changes.get(id);
            const change = known && !undo ? known : { had: known?.had ?? before, broke: new Map(), compared: null };
            changes.delete(id);
            changes.set(id, change);
            if (changes.size > MAX_CHANGES) changes.delete(changes.keys().next().value);
            const after = new Promise((resolve) => (endOpen = resolve));
            const mine = endOpen;
            change.compared = Promise.all([change.had, before, after, change.compared]).then(([had, was, is]) =>
                compare(change, had, was, is)
            );
            return () => {
                if (endOpen === mine) end(look());
            };
        },

        /** Another write goes to the game: what it breaks isn't the running change's. */
        cut() {
            if (endOpen) end(look());
        },

        /**
         * What the change `id` broke that is still broken: `{ problems, more }`, the check's own entries (`more`: beyond
         * those it lists). Null when that can't be told now: the check failed, or another character is in play.
         */
        async brokenBy(id) {
            const change = changes.get(id);
            await change?.compared;
            if (!change?.broke.size) return { problems: [], more: false };
            const now = await look();
            // Another character's values stand in the same places.
            if (now?.who !== change.who) return null;
            const still = [...change.broke].filter(([name]) => now.places.has(name)).map(([, problem]) => problem);
            return { problems: still, more: still.length > 0 && now.cut };
        },
    };
}

module.exports = { createSaveWatch };
