/**
 * The change log (#31): every value a WebUI page saved this game session, grouped by the action that saved it,
 * so the History page and Undo can put the old values back. It lives here, in memory, so a WebUI reload keeps it;
 * the injector serves one game session (nothing re-attaches after the game closes), so a restart starts it empty.
 *
 * A page's write brings its entries along: they are in the log before the game gets the write, and leave it again
 * when the game says a value didn't land. So a save whose answer gets lost on the way back is in History too.
 */

// ponytail: oldest actions drop past this; the History page shows a session, not an archive.
const MAX_ACTIONS = 300;
// The answers to the newest writes, for a page that didn't get its own (it asks right away).
const MAX_ANSWERS = 50;

const isEntry = (entry) =>
    entry &&
    typeof entry === "object" &&
    typeof entry.path === "string" &&
    entry.path.length > 0 &&
    (entry.character === null || typeof entry.character === "string");

function createChangeLog() {
    // Oldest first; each { id, page, label, place, time, entries: [{ index, path, before, hasBefore, after, character,
    // live, undone, still, unless, waiting?, unsure? }] }. `index` is an entry's own number, higher for a later one.
    const actions = [];
    const answers = new Map(); // a write's id -> { answer: Promise<{ status, body }>, logged }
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

    return {
        actions,
        answers,
        drop,

        /** Whether `change` ({ action: { id }, entries }) names one entry, or null for a mere check, per write. */
        fits: (change, writes) =>
            Boolean(change?.action) &&
            typeof change.action.id === "string" &&
            change.action.id !== "" &&
            Array.isArray(change.entries) &&
            change.entries.length === writes.length &&
            change.entries.every((entry) => entry === null || isEntry(entry)),

        /**
         * Run a page's write with its entries in the log.
         * @param {{ write?: string, change?: object }} request - the write's id, and what to log (none for an Undo's)
         * @param {Array<{ value: any }>} writes
         * @param {() => Promise<{ status: number, body: object, landed: Array<boolean>|null }>} send - never rejects;
         *   `landed` says it per write, and is null when nobody knows: those entries stay, marked `unsure`
         * @returns {Promise<{ status: number, body: object }>}
         */
        run({ write, change }, writes, send) {
            const entries = change ? put(change, writes) : [];
            const answer = send().then(({ status, body, landed }) => {
                entries.forEach((entry, i) => {
                    if (!entry) return;
                    delete entry.kept.waiting;
                    if (!landed) entry.kept.unsure = true;
                    else if (!landed[i]) drop(entry);
                });
                return { status, body };
            });
            if (typeof write === "string" && write) {
                answers.set(write, { answer, logged: entries.filter(Boolean) });
                if (answers.size > MAX_ANSWERS) answers.delete(answers.keys().next().value);
            }
            return answer;
        },
    };
}

/**
 * @param {object} app - TinyRouter
 * @param {ReturnType<typeof createChangeLog>} log - the log the write routes fill
 */
function setupChangeRoutes(app, { actions, answers, drop }) {
    /** Every action this session, newest first. */
    app.get("/api/changes", (req, res) => {
        res.json({ actions: [...actions].reverse() });
    });

    /** The answer to a write again, once the game gave it; 404 when that write never came here. */
    app.get("/api/changes/answer", async (req, res) => {
        const sent = answers.get(new URL(req.url, "http://localhost").searchParams.get("write"));
        if (!sent) return res.status(404).json({ error: "No such write" });
        const { status, body } = await sent.answer;
        res.status(status).json(body);
    });

    /** { write, missed } takes those entries of a write out: the page saw that the game kept another value. */
    app.post("/api/changes/missed", async (req, res) => {
        const { write, missed } = await req.json();
        const sent = answers.get(write);
        if (!sent || !Array.isArray(missed)) return res.status(404).json({ error: "No such write" });
        for (const index of missed) if (sent.logged[index]) drop(sent.logged[index]);
        res.json({ ok: true });
    });

    /** { id, indexes } marks those entries of the action as undone, or with `unsure` as maybe undone. */
    app.post("/api/changes/undone", async (req, res) => {
        const { id, indexes, unsure } = await req.json();
        const stored = actions.find((entry) => entry.id === id);
        if (!stored || !Array.isArray(indexes)) return res.status(404).json({ error: "No such change" });
        for (const entry of stored.entries)
            if (indexes.includes(entry.index)) entry[unsure === true ? "unsure" : "undone"] = true;
        if (unsure !== true) stored.undoneAt = Date.now();
        res.json({ ok: true });
    });
}

module.exports = { createChangeLog, setupChangeRoutes };
