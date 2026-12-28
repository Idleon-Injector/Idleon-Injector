const { createLogger } = require("../../utils/logger");
const { createChangeLog, runCommand, updateAfterUndo, NO_ANSWER } = require("./changes");
const { valuesMatch } = require("../valuesMatch");

const log = createLogger("API");

// CDP may serialize Haxe arrays as numeric-key objects. Preserve regular object maps.
const normalizeReadValue = (value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        const keys = Object.keys(value);
        if (keys.length > 0 && keys.every((key) => /^\d+$/.test(key))) return Object.assign([], value);
    }
    return value;
};

/**
 * Write many game paths through the game's writeGamePaths helper: the write-many route, and restoring a save copy.
 * Each written entry's `value` is read back in the game's same call, so a game tick can't change it first.
 * With `character`, the game writes nothing unless that character is in play, checked in that same call.
 * `restore`: the writes put a save copy back.
 * @returns {Promise<{ ok: boolean, results: Array<{ path: string, ok: boolean, value?: any, error?: string }> }>}
 * @throws {Error} when the game couldn't run the writes at all, or refused them (`refused`: another character in play);
 *   `written: false` on the ones that say for sure that nothing was written
 */
async function writeGamePaths(gameBridge, writes, character, { restore = false } = {}) {
    const result = await gameBridge.callHelper(
        "writeGamePaths",
        character === undefined ? [writes] : restore ? [writes, character, true] : [writes, character]
    );
    if (result.error) {
        const reason = `Batch write failed: ${result.error.text}`;
        throw Object.assign(new Error(reason), {
            reason,
            written: isMissingHelper(result.error.text) ? false : undefined,
        });
    }
    const data = result.value;
    if (!data || typeof data !== "object") throw new Error("Batch write returned no data");
    if (data.error) throw Object.assign(new Error(data.error), { refused: data.refused === true, written: false });
    return data;
}

// The game's page reloads and its helpers aren't there yet: nothing ran.
const isMissingHelper = (text) => /^ReferenceError: \w+ is not defined$/.test(text);
/** The answer to a write that failed with `error`: nothing written, or nobody knows. */
const failedWrite = (error) =>
    error.written === false
        ? { status: error.refused ? 409 : 500, body: { error: error.message }, landed: [] }
        : { status: 500, body: { error: error.reason ?? NO_ANSWER, unsure: true }, landed: null };

const isText = (value) => typeof value === "string" && value !== "";
/** `clear`: the game's cached totals built from the values written, which it counts again once they are gone. */
const isClear = (clear) => Array.isArray(clear) && clear.every(isText);
/** `after`: a change's stat update (`cheat`), and the read that works out its further writes from it (`then`). */
const isAfter = (after) =>
    isText(after?.cheat) &&
    (after.then === undefined ||
        (isText(after.then?.namespace) && isText(after.then.name) && Array.isArray(after.then.args ?? [])));

/** Here, not on the page: a page that never gets a write's answer can't clear them. False when one wasn't cleared. */
async function clearTotals(gameBridge, clear) {
    const cleared = clear.map((path) =>
        gameBridge.callHelper("deleteGamePath", [path]).then((result) => !result.error && !result.value?.error)
    );
    return (await Promise.all(cleared.map((one) => one.catch(() => false)))).every(Boolean);
}

/**
 * The steps that belong to a change whose values landed: the stat update, then the writes `then` works out from it (the
 * food stacks a set of gear can carry; logged with the change through `add`), then the stat update again. Those writes
 * wait for the whole change: one that landed in part gets its stats only.
 * @returns {Promise<{ ok: boolean, step?: "cheat"|"then", error?: string, value?: any, saved?: number }>} `step`: the one
 *   that failed; `value`: what `then` read; `saved`: how many more values were saved
 */
async function runAfter(gameBridge, { cheat, then }, { whole, character, add }) {
    let step = "cheat";
    try {
        await runCommand(gameBridge, cheat);
        if (!then || !whole) return { ok: true };
        step = "then";
        const read = await gameBridge.callHelper("readComputedValue", [then.namespace, then.name, then.args ?? []]);
        const failed = read.error?.text ?? read.value?.error;
        if (failed) throw new Error(failed);
        const value = read.value?.value;
        const more = (Array.isArray(value) ? value : (value?.writes ?? [])).map((entry) => ({
            path: `gga.${entry.path.replace(/^gga\./, "")}`,
            value: entry.value,
        }));
        if (more.length) {
            const { value: olds } = await gameBridge.callHelper("readGamePaths", [more.map(({ path }) => path)]);
            const landed = add(
                more,
                // ponytail: values the character has live under the same name as saved (EquipmentQuantity). One kept
                // elsewhere (Cards[2]) needs its slot named here first.
                more.map(({ path }, i) => ({
                    path: path.slice("gga.".length),
                    before: olds?.results?.[i]?.value,
                    hasBefore: Boolean(olds?.results?.[i]?.ok) && olds.results[i].value !== undefined,
                    character: character ?? null,
                    live: character !== undefined,
                }))
            );
            let results;
            try {
                ({ results } = await writeGamePaths(gameBridge, more, character));
            } catch (error) {
                landed(failedWrite(error).landed);
                throw error;
            }
            const kept = results.map((entry, i) => entry.ok && valuesMatch(more[i].value, entry.value));
            landed(kept);
            const missed = kept.indexOf(false);
            if (missed >= 0)
                throw new Error(results[missed].error ?? `Write mismatch at ${more[missed].path.slice(4)}`);
            step = "cheat";
            await runCommand(gameBridge, cheat);
        }
        return { ok: true, value, saved: more.length };
    } catch (error) {
        log.warn(`A change's ${step === "cheat" ? "stat update" : "further values"} failed: ${error.message}`);
        return { ok: false, step, error: error.message };
    }
}

// The game makes one picture at a time, a frame apart: a page asking for many at once (all 177 at once stalls the
// game for about 0.2 s) costs it a millisecond or two a frame instead.
const PICTURE_GAP_MS = 16;
let pictureTurn = Promise.resolve();
// The game's graphics card gave none of a picture's reads back (helpers/readCanvas.js says it in these words): asked once
// more a moment later. When that fails too, the menu hears that there is a picture to ask for again (AGAIN, a 503 for an
// <img>), and the game is left alone with pictures for a moment: each failed one holds it up for a few reads. A
// background is the game's own file and never comes off the card, so it doesn't wait.
const CARD_FAILED = "The graphics card didn't hand a picture back";
const CARD_WAIT_MS = 500;
const CARD_REST_MS = 1000;
const AGAIN = { again: true };
const REST = { again: "rest" }; // not asked for: another picture just failed
let failedAt = -Infinity;

/**
 * A picture from the running game, through one of its picture helpers, or null: no game, no picture. AGAIN when the
 * graphics card didn't hand it over, REST right after that; the helper itself says `again: "monsters"` while the game hasn't loaded its monsters
 * (petPictures.js), which is no failure and rests nothing.
 * Pictures only ever come from the game on the player's PC; nothing is written to disk.
 */
function readGamePicture(gameBridge, helper, args) {
    const read = pictureTurn.then(async () => {
        if (args[0] !== "background" && Date.now() - failedAt < CARD_REST_MS) return REST;
        try {
            let result = await gameBridge.callHelper(helper, args);
            if (result.error?.text === CARD_FAILED) {
                await new Promise((resolve) => setTimeout(resolve, CARD_WAIT_MS));
                result = await gameBridge.callHelper(helper, args);
            }
            if (result.error?.text === CARD_FAILED) {
                failedAt = Date.now();
                return AGAIN;
            }
            return result.error ? null : (result.value ?? null);
        } catch {
            return null; // the game closed
        }
    });
    pictureTurn = read.then(() => new Promise((resolve) => setTimeout(resolve, PICTURE_GAP_MS)));
    return read;
}

// The kinds of picture the menu may ask the game for in one strip (getGamePictures knows each one's files).
const PICTURE_KINDS = [
    "card",
    "card-frame",
    "card-set",
    "item",
    "skull",
    "dream",
    "talent",
    "royal",
    "dot",
    "page",
    "town",
    "background",
    "meal",
    "spice",
    "egg",
    "breeding-upgrade",
    "gene",
    "chip",
    "jewel",
    "mob",
    "vault",
    "event-shop",
    "ballot",
    "meritocracy",
    "task",
    "class",
    "bubba",
    "poppy",
    "clicker",
    "grimoire",
    "bone",
    "compass",
    "dust",
    "tesseract",
    "tachyon",
    "armory",
    "royal-statue",
    "atom",
    "prayer",
    "building",
    "crop",
    "land-rank",
    "sticker",
    "farm-plant",
    "megacrop",
    "rank-star",
    "garden",
    "ninja-upgrade",
    "jade-upgrade",
    "charm",
    "ninja-item",
    "summon-upgrade",
    "essence",
    "statue",
    "bubble",
    "liquid",
    "sigil",
    "post-box",
    "arcade",
    "island",
    "arcade-ball",
    "main-bar",
    "god",
    "artifact",
    "treasure",
    "import",
    "plant",
    "hole",
    "gaming",
    "captain",
    "boat",
    "rift-bonus",
    "cave",
    "legend-talent",
    "reef",
    "minehead",
    "observation",
    "research-square",
    "sushi",
    "jelly",
    "menagerie",
    "cog",
    "summon-unit",
    "bribe",
    "vial",
    "cauldron",
    "brew",
    "island-sign",
    "skin",
    "trophy",
];

const queryOf = (req, name) => new URL(req.url, "http://localhost").searchParams.get(name);

/** A pet's picture (see getPetPicture), or null: no game, no picture, or a bad id. */
function readPetPicture(gameBridge, req, idle) {
    const id = Number(queryOf(req, "id"));
    if (!Number.isInteger(id) || id < 0) return Promise.resolve(null);
    return readGamePicture(gameBridge, "getPetPicture", [id, idle]);
}

/** A monster's picture by its key (see getMonsterPicture), or null: no game, no picture, or a bad key. */
function readMonsterPicture(gameBridge, req, idle) {
    const key = queryOf(req, "key") ?? "";
    if (!/^\w{1,40}$/.test(key)) return Promise.resolve(null);
    return readGamePicture(gameBridge, "getMonsterPicture", [key, idle]);
}

/**
 * A PNG data URL as an image for <img>; 404 without one, and the menu shows the name instead; 503 for one to ask again. A
 * picture that isn't whole yet (a starter pack without its pet) is shown and not kept.
 */
function sendPicture(res, picture) {
    if (picture?.again && !picture.png) return res.status(503).json({ error: "Not now", again: picture.again });
    const dataUrl = picture?.png ?? picture;
    if (!dataUrl) return res.status(404).json({ error: "No picture" });
    res.statusCode = 200;
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", picture.again ? "no-store" : "private, max-age=3600");
    res.end(Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"));
}

/** `changes`: the change log the pages' writes go in (routes/changes.js). */
function setupGameRoutes(app, gameBridge, changes = createChangeLog()) {
    // Frame 0 as a PNG for <img>. The menu falls back to the pet's name on a 404.
    app.get("/api/game/pet-picture", async (req, res) => {
        sendPicture(res, await readPetPicture(gameBridge, req, false));
    });

    // A monster's picture by its key, as the pet's: frame 0 for <img>, its idle frames for the hover (Death Note).
    app.get("/api/game/mob-picture", async (req, res) => {
        sendPicture(res, await readMonsterPicture(gameBridge, req, false));
    });
    app.get("/api/game/mob-frames", async (req, res) => {
        res.json(await readMonsterPicture(gameBridge, req, true));
    });

    // A pack's picture (see getBundlePicture) by its code, bundle-picture?code=bun_a; the game refuses unknown codes.
    app.get("/api/game/bundle-picture", async (req, res) => {
        sendPicture(res, await readGamePicture(gameBridge, "getBundlePicture", [queryOf(req, "code")]));
    });

    // Small pictures from the game's files in one strip (see getGamePictures), pictures?kind=card&names=A0,A1,Blank:
    // a known kind and up to 40 plain names, nothing else reaches the game. Null without a game or picture.
    app.get("/api/game/pictures", async (req, res) => {
        const kind = queryOf(req, "kind");
        const names = (queryOf(req, "names") ?? "").split(",");
        const fits =
            PICTURE_KINDS.includes(kind) && names.length <= 40 && names.every((name) => /^\w{1,32}$/.test(name));
        res.json(fits ? await readGamePicture(gameBridge, "getGamePictures", [kind, names]) : null);
    });

    // The idle frames in one strip, for the hover animation; null without a game or picture, `again` when they can still
    // come. The menu also asks it whether pictures work at all, which a 404 would log as an error in the browser.
    app.get("/api/game/pet-frames", async (req, res) => {
        res.json(await readPetPicture(gameBridge, req, true));
    });

    app.get("/api/game/bundles", async (req, res) => {
        try {
            const catalogResult = await gameBridge.callHelper("getBundleCatalog");

            if (catalogResult.error) {
                const details = catalogResult.error.details;
                return res.status(500).json({ error: "Failed to read bundle catalog", details });
            }

            const bundles = catalogResult.value;
            if (!Array.isArray(bundles)) {
                return res.status(500).json({ error: "Bundle catalog returned invalid data" });
            }

            log.debug(`Read bundle catalog (${bundles.length} bundles)`);
            res.json({ bundles });
        } catch (apiError) {
            log.error("Error in /api/game/bundles:", apiError);
            res.status(500).json({ error: "Internal server error while reading bundle catalog" });
        }
    });

    app.post("/api/game/gga/read", async (req, res) => {
        const { path } = await req.json();
        if (!path || typeof path !== "string") {
            return res.status(400).json({ error: "Missing or invalid path (must be a non-empty string)" });
        }

        try {
            const result = await gameBridge.callHelper("readGamePath", [path]);

            if (result.error) {
                return res.status(500).json({ error: "Read failed", details: result.error.text });
            }

            const data = result.value;
            if (data.error) return res.status(500).json({ error: data.error });

            log.debug(`Read path: ${path}`);
            res.json({ value: normalizeReadValue(data.value) });
        } catch (err) {
            log.error("Error in /api/game/gga/read:", err);
            res.status(500).json({ error: err.message });
        }
    });

    app.post("/api/game/gga/read-many", async (req, res) => {
        const { paths } = await req.json();
        if (!Array.isArray(paths) || paths.length === 0) {
            return res.status(400).json({ error: "paths must be a non-empty array" });
        }
        if (!paths.every((path) => typeof path === "string" && path.length > 0)) {
            return res.status(400).json({ error: "paths must contain non-empty strings" });
        }

        try {
            const result = await gameBridge.callHelper("readGamePaths", [paths]);
            if (result.error) {
                const ex = result.error;
                return res.status(500).json({ error: "Batch read failed", details: ex.details });
            }

            const data = result.value;
            if (!data || !Array.isArray(data.results)) {
                return res.status(500).json({ error: data?.error ?? "Batch read returned no results" });
            }
            res.json({
                results: data.results.map((entry) =>
                    entry.ok ? { ...entry, value: normalizeReadValue(entry.value) } : entry
                ),
            });
        } catch (err) {
            log.error("Error in /api/game/gga/read-many:", err);
            res.status(500).json({ error: err.message });
        }
    });

    app.post("/api/game/gga/read-entries", async (req, res) => {
        const { rootPath, keys, fields } = await req.json();

        if (!rootPath || typeof rootPath !== "string") {
            return res.status(400).json({ error: "Missing or invalid rootPath (must be a non-empty string)" });
        }
        if (!Array.isArray(keys) || keys.length === 0) {
            return res.status(400).json({ error: "Missing or invalid keys (must be a non-empty array)" });
        }
        if (!keys.every((key) => typeof key === "string" && key.length > 0)) {
            return res.status(400).json({ error: "keys must contain non-empty strings" });
        }
        if (fields !== undefined && fields !== null) {
            if (!Array.isArray(fields)) {
                return res.status(400).json({ error: "fields must be an array of strings when provided" });
            }
            if (!fields.every((field) => typeof field === "string" && field.length > 0)) {
                return res.status(400).json({ error: "fields must contain non-empty strings" });
            }
        }

        try {
            const result = await gameBridge.callHelper("readGameEntries", [rootPath, keys, fields ?? null]);

            if (result.error) {
                return res.status(500).json({ error: "Read entries failed", details: result.error.text });
            }

            const data = result.value;
            if (data.error) return res.status(500).json({ error: data.error });

            log.debug(`Read entries: ${rootPath} (${keys.length} keys)`);
            res.json({ value: data.value || {} });
        } catch (err) {
            log.error("Error in /api/game/gga/read-entries:", err);
            res.status(500).json({ error: err.message });
        }
    });

    app.post("/api/game/computed/read", async (req, res) => {
        const { namespace, name, args } = await req.json();

        if (!namespace || typeof namespace !== "string") {
            return res.status(400).json({ error: "Missing or invalid namespace (must be a non-empty string)" });
        }
        if (!name || typeof name !== "string") {
            return res.status(400).json({ error: "Missing or invalid name (must be a non-empty string)" });
        }
        if (args !== undefined && !Array.isArray(args)) {
            return res.status(400).json({ error: "args must be an array when provided" });
        }

        try {
            const result = await gameBridge.callHelper("readComputedValue", [namespace, name, args ?? []]);

            if (result.error) {
                const ex = result.error;
                const details = ex.details;
                return res.status(500).json({ error: "Computed read failed", details });
            }

            const data = result.value;
            if (!data || typeof data !== "object") {
                return res.status(500).json({ error: "Computed read returned no data" });
            }
            if (data.error) return res.status(500).json({ error: data.error });

            log.debug(`Read computed: ${namespace}.${name}`);
            res.json({ value: data.value });
        } catch (err) {
            log.error("Error in /api/game/computed/read:", err);
            res.status(500).json({ error: err.message });
        }
    });

    app.post("/api/game/computed/read-many", async (req, res) => {
        const { namespace, name, argSets } = await req.json();

        if (!namespace || typeof namespace !== "string") {
            return res.status(400).json({ error: "Missing or invalid namespace (must be a non-empty string)" });
        }
        if (!name || typeof name !== "string") {
            return res.status(400).json({ error: "Missing or invalid name (must be a non-empty string)" });
        }
        if (!Array.isArray(argSets)) {
            return res.status(400).json({ error: "argSets must be an array" });
        }
        if (!argSets.every(Array.isArray)) {
            return res.status(400).json({ error: "argSets must contain arrays" });
        }

        try {
            const result = await gameBridge.callHelper("readComputedValues", [namespace, name, argSets]);

            if (result.error) {
                const ex = result.error;
                const details = ex.details;
                return res.status(500).json({ error: "Computed batch read failed", details });
            }

            const data = result.value;
            if (!data || typeof data !== "object") {
                return res.status(500).json({ error: "Computed batch read returned no data" });
            }
            if (data.error) return res.status(500).json({ error: data.error });

            log.debug(`Read computed batch: ${namespace}.${name} (${argSets.length} items)`);
            res.json({ value: data.value || [] });
        } catch (err) {
            log.error("Error in /api/game/computed/read-many:", err);
            res.status(500).json({ error: err.message });
        }
    });

    app.post("/api/game/gga/write", async (req, res) => {
        const { path, value, write, change, clear = [] } = await req.json();
        if (!path || typeof path !== "string") {
            return res.status(400).json({ error: "Missing or invalid path (must be a non-empty string)" });
        }
        if (value === undefined) {
            return res.status(400).json({ error: "Missing value" });
        }

        const serialized = JSON.stringify(value);
        if (serialized === undefined) {
            return res.status(400).json({ error: "value must be JSON-serializable" });
        }

        const writes = [{ path, value }];
        if (change !== undefined && !changes.fits(change, writes)) {
            return res.status(400).json({ error: "Invalid change" });
        }

        if (!isClear(clear)) return res.status(400).json({ error: "Invalid clear" });

        const send = async () => {
            try {
                const result = await gameBridge.callHelper("writeGamePath", [path, value]);
                if (result.error) {
                    const { text } = result.error;
                    throw Object.assign(new Error(text), {
                        reason: text,
                        written: isMissingHelper(text) ? false : undefined,
                    });
                }

                const data = result.value;
                if (!data || typeof data !== "object") throw new Error("Write returned no data");
                if (data.error) throw Object.assign(new Error(data.error), { written: false });

                log.debug(`Write path: ${path} = ${serialized}`);
                // `value` is read back in the game's same call, before any game tick (writePath).
                const kept = normalizeReadValue(data.value);
                const landed = valuesMatch(value, kept);
                // A value the game kept as it was changed nothing, so its totals stay.
                const old = change?.entries[0];
                const wrote = landed || !(old?.hasBefore && valuesMatch(old.before, kept));
                return { status: 200, body: { ok: true, value: kept }, landed: [landed], wrote };
            } catch (err) {
                log.error("Error in /api/game/gga/write:", err);
                return failedWrite(err);
            }
        };
        const { status, body } = await changes.run({ write, change }, writes, send, async () =>
            clear.length ? { cleared: await clearTotals(gameBridge, clear) } : {}
        );
        res.status(status).json(body);
    });

    app.post("/api/game/gga/delete", async (req, res) => {
        const { path } = await req.json();
        if (!path || typeof path !== "string") {
            return res.status(400).json({ error: "Missing or invalid path (must be a non-empty string)" });
        }

        try {
            const result = await gameBridge.callHelper("deleteGamePath", [path]);

            if (result.error) {
                return res.status(500).json({ error: "Delete failed", details: result.error.text });
            }

            const data = result.value;
            if (!data || typeof data !== "object") {
                return res.status(500).json({ error: "Delete returned no data" });
            }
            if (data.error) return res.status(500).json({ error: data.error });

            log.debug(`Deleted path: ${path}`);
            res.json({ ok: true });
        } catch (err) {
            log.error("Error in /api/game/gga/delete:", err);
            res.status(500).json({ error: err.message });
        }
    });

    app.post("/api/game/gga/write-many", async (req, res) => {
        const { writes, character, write, change, undo, after, clear = [] } = await req.json();
        if (!Array.isArray(writes) || writes.length === 0) {
            return res.status(400).json({ error: "Missing or invalid writes (must be a non-empty array)" });
        }
        if (character !== undefined && (typeof character !== "string" || !character)) {
            return res.status(400).json({ error: "character must be a non-empty string" });
        }

        for (const [index, entry] of writes.entries()) {
            if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
                return res.status(400).json({ error: `Invalid write entry at index ${index}` });
            }
            if (!entry.path || typeof entry.path !== "string") {
                return res.status(400).json({ error: `Invalid path at index ${index}` });
            }
            // An Undo takes out what its save put in (`remove`): that has no value.
            if (entry.remove === true && entry.value === undefined) continue;
            if (!Object.prototype.hasOwnProperty.call(entry, "value")) {
                return res.status(400).json({ error: `Missing value at index ${index}` });
            }
            if (entry.value === undefined) {
                return res.status(400).json({ error: `value must not be undefined at index ${index}` });
            }
        }

        const serialized = JSON.stringify(writes);
        if (serialized === undefined) {
            return res.status(400).json({ error: "writes must be JSON-serializable" });
        }

        if (change !== undefined && !changes.fits(change, writes)) {
            return res.status(400).json({ error: "Invalid change" });
        }

        if (undo !== undefined && !changes.undoFits(undo, writes)) {
            return res.status(400).json({ error: "Invalid undo" });
        }

        if (!isClear(clear)) return res.status(400).json({ error: "Invalid clear" });
        if (after !== undefined && !isAfter(after)) return res.status(400).json({ error: "Invalid after" });

        const send = async () => {
            try {
                const data = await writeGamePaths(gameBridge, writes, character);
                log.debug(`Batch write: ${writes.length} paths`);
                const results = data.results.map((entry) =>
                    entry.ok ? { ...entry, value: normalizeReadValue(entry.value) } : entry
                );
                const landed = results.map((entry, i) => entry.ok && valuesMatch(writes[i].value, entry.value));
                return { status: 200, body: { ...data, results }, landed, wrote: results.some((entry) => entry.ok) };
            } catch (err) {
                // A refusal (another character in play) is an answer, not a fault: 409, and the reason for the page.
                if (err.refused) log.warn(`Batch write refused: ${err.message}`);
                else log.error("Error in /api/game/gga/write-many:", err);
                return failedWrite(err);
            }
        };
        // Once a value was written, or nobody knows (then it does no harm): the totals built from it, and the stats. An Undo
        // runs the stat update its action was saved with.
        const finish = async (landed, action, add) => {
            const done = {};
            // An Undo is told either way: it says so when a total may be off.
            if (undo || clear.length) done.cleared = await clearTotals(gameBridge, clear);
            const whole = Boolean(landed?.every(Boolean));
            if (undo) done.after = await updateAfterUndo(gameBridge, action);
            else if (after) done.after = await runAfter(gameBridge, after, { whole, character, add });
            return done;
        };
        const { status, body } = await changes.run({ write, change, undo, after }, writes, send, finish);
        res.status(status).json(body);
    });
}

module.exports = { setupGameRoutes, writeGamePaths, normalizeReadValue };
