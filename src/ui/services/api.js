/**
 * API Module
 * Centralizes all fetch requests to the backend.
 * purely handles data: Returns Promises that resolve with data or reject with Error.
 */

import { cachesOf } from "./cachedTotals.js";

const API_BASE = "/api";

/** How long a request waits for the server's answer before it fails like any other failed request. Tests lower it. */
export const requestLimit = { timeoutMs: 10000 };
/** How many requests wait for their answer right now, saves among them. */
export const running = { requests: 0 };

/**
 * Generic internal request helper
 * @param {string} endpoint - relative path (e.g. '/config')
 * @param {object} options - fetch options
 * @param {{ timeoutMs?: number, whole?: boolean }} [limit] - `timeoutMs` 0 for a call that may rightly take longer (a
 *   value search, an update); `whole`: an answer cut off halfway is no answer (a game write)
 */
async function _request(endpoint, options = {}, { timeoutMs = requestLimit.timeoutMs, whole = false } = {}) {
    // Clean endpoint to prevent double slashes when joining with API_BASE
    const cleanEndpoint = endpoint.startsWith("/") ? endpoint.slice(1) : endpoint;
    const url = `${API_BASE}/${cleanEndpoint}`;
    // Reads are the GETs and the POSTs that only read (gga/read-many, computed/read, a save copy compared, ...).
    const isRead =
        !options.method ||
        options.method === "GET" ||
        /\/read(-\w+)?$|^save-copies\/(compare|since)$/.test(cleanEndpoint);
    // Whatever may change the game goes after the reads that were asked for before it.
    if (!isRead) sendReads();
    const controller = new AbortController();
    let timer = null;
    running.requests++;
    /** What a request says that got no answer, in place of the browser's own words ("Failed to fetch"). */
    const noAnswer = (props) =>
        Object.assign(new Error(isRead ? "Couldn't load. Try again." : "Couldn't save. Try again."), {
            noAnswer: true,
            ...props,
        });

    const answer = (async () => {
        const response = await fetch(url, { ...options, signal: controller.signal });

        if (response.status === 204) return null;

        const contentType = response.headers.get("content-type");
        let data = {};

        if (contentType && contentType.includes("application/json")) {
            data = await response.json().catch((error) => {
                if (whole) throw error;
                return {};
            });
        }

        if (!response.ok) {
            const reason = data.details || data.error || data.message || `HTTP Error ${response.status}`;
            throw Object.assign(new Error(reason), { status: response.status, unsure: data.unsure === true });
        }

        return data;
    })();
    // A request with no answer after timeoutMs fails, and its answer is dropped if it comes after all: the page never
    // shows it, so it can't call a save done or put an older value over a newer one.
    const tooLate = new Promise((_resolve, reject) => {
        if (!(timeoutMs > 0)) return;
        timer = setTimeout(() => {
            reject(noAnswer({ timedOut: true }));
            controller.abort();
        }, timeoutMs);
    });

    try {
        return await Promise.race([answer, tooLate]);
    } catch (error) {
        console.error(`API Error [${endpoint}]:`, error);
        // What the browser throws when the connection is gone, or goes in the middle of the answer.
        const isCut = error instanceof TypeError || error instanceof SyntaxError;
        throw isCut ? noAnswer({ cause: error }) : error;
    } finally {
        clearTimeout(timer);
        running.requests--;
        answer.catch(() => {}); // the aborted request's own rejection, once the race is over
    }
}

export async function fetchCheatStates() {
    return _request("/cheat-states");
}

/** The cheat list, or null while the game is still loading. */
export async function fetchCheatsData() {
    return _request("/cheats");
}

/** A pet's still picture (PNG) from the running game, for an <img>. It answers 404 with no game or no picture. */
export const petPictureUrl = (id) => `${API_BASE}/game/pet-picture?id=${id}`;

/**
 * A pet's idle frames from the running game: `{ png, width, height, durations }`, the frames side by side; `{ again }` when
 * they can still come; null with no game, no picture, or a canvas the game won't hand over.
 */
export async function fetchPetFrames(id) {
    return _request(`/game/pet-frames?id=${id}`);
}

/** A monster's still picture by its key (frogG), as petPictureUrl gives a pet's. */
export const mobPictureUrl = (key) => `${API_BASE}/game/mob-picture?key=${encodeURIComponent(key)}`;

/** A monster's idle frames by its key, as fetchPetFrames. */
export async function fetchMobFrames(key) {
    return _request(`/game/mob-frames?key=${encodeURIComponent(key)}`);
}

/**
 * Up to 40 small pictures of one kind ("card": A0, Blank; "card-frame": 2; "card-set": 0; "item": StampA1; "talent": 10;
 * "royal": 3; "skull": 0 to 7, the Death Note's, and 8, the Celestial Skull; "dot": the world map's, open; "page" and "town": the pages' own
 * pictures, ClassIcons49, Doggy; "background": a
 * world's or its map, one at a time, 6bg, UImap1) from the running game's files, side by side: `{ png, pictures }`, each name's
 * `{ x, width, height }` in the strip or null, with `again` when some can still come; null with no game or no picture.
 */
export async function fetchGamePictures(kind, names) {
    return _request(`/game/pictures?kind=${encodeURIComponent(kind)}&names=${encodeURIComponent(names.join(","))}`);
}

/** A pack's picture (PNG, the gem shop's banner) from the running game, for an <img>. It answers 404 without one. */
export const bundlePictureUrl = (code) => `${API_BASE}/game/bundle-picture?code=${encodeURIComponent(code)}`;

/** Fetch bundle names, codes, and live ownership flags from the injected runtime. */
export async function fetchBundleCatalog() {
    const data = await _request("/game/bundles");
    return data.bundles;
}

/**
 * Run a cheat. `on` sets a toggle cheat to that state instead of flipping it.
 * Resolves with `{ ok: true, message }`; a cheat that failed rejects with its message, and `refused` when the game said
 * so itself (without it there was no answer, and the cheat may have worked).
 */
export async function executeCheatAction(action, on) {
    const result = await _request("/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, on }),
    });
    if (!result.ok) throw Object.assign(new Error(result.message), { refused: true });
    return result;
}

// Goes up as each config save or session update answers.
let configSaves = 0;
/** How many config saves and session updates have answered: a page shown again reads again when one came since. */
export const configSaveCount = () => configSaves;

/**
 * The config. A read that a save answered during reads again (at most twice more), so a page's Refresh that started
 * before a save can't put the settings from before it back.
 */
export async function fetchConfig() {
    for (let reads = 1; ; reads++) {
        const saves = configSaves;
        const config = await _request("/config");
        if (configSaves === saves || reads === 3) return config;
    }
}

/** List the menu's page modules and their stylesheets (paths under /pages/). */
export async function fetchPageFiles() {
    return _request("/pages");
}

export async function fetchAppInfo() {
    return _request("/app-info");
}

// Both reach GitHub: the server gives each download 30 seconds of silence, and a download takes longer than 10.
export async function checkForUpdate(force = false) {
    return _request(`/update/check${force ? "?force=1" : ""}`, {}, { timeoutMs: 0 });
}

export async function applyUpdate() {
    return _request(
        "/update/apply",
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
        },
        { timeoutMs: 0 }
    );
}

export async function updateSessionConfig(updatedConfig) {
    return _request("/config/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updatedConfig),
    }).finally(() => configSaves++);
}

export async function saveConfigFile(configToSave) {
    return _request("/config/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(configToSave),
    }).finally(() => configSaves++);
}

let configTurn = Promise.resolve();
/** Run `task` after every config read or save the menu asked for before it, so they run one at a time, in order. */
export const inConfigTurn = (task) => {
    const run = configTurn.then(task);
    configTurn = run.catch(() => {});
    return run;
};

let configRead = null;
/** The config, read in its turn; askers share the read that's on its way, unless a save was asked for after it. */
export const readConfigInTurn = () => {
    if (configRead?.turn === configTurn) return configRead.run;
    const run = inConfigTurn(fetchConfig);
    const read = (configRead = { run, turn: configTurn });
    const done = () => read === configRead && (configRead = null);
    run.then(done, done);
    return run;
};

/**
 * Save the part of the config a page changed, in its turn. `change(config)` gets the config as it is now and returns
 * (or resolves to) only what changes, like `{ cheatConfig: { w7: { sushitools } }, startupCheats }`: the server
 * merges objects into the rest key by key and takes a list (startupCheats, the Wardrobe's loadouts) whole. The server
 * writes config.custom.js first and only then takes the part into the session and sends it to the game, so a save that
 * fails changed nothing and trying again saves it once.
 * Resolves with the save's answer (its message says when the running game kept its old settings) and the config read
 * after it.
 */
export const saveConfigPart = (change) =>
    inConfigTurn(async () => {
        const result = await saveConfigFile(await change(await fetchConfig()));
        return { result, config: await fetchConfig() };
    });

/** The startup list with `cheat` on or off at start. Startup cheats toggle, so a list with its group ("w1") stays. */
export const startupWith = (list, cheat, on) =>
    on
        ? list.includes(cheat) || list.includes(cheat.split(" ")[0])
            ? list
            : [...list, cheat]
        : list.filter((command) => command !== cheat);

export async function fetchDevToolsUrl() {
    const data = await _request("/devtools-url");
    if (data && data.url) return data.url;
    throw new Error("No URL received from backend");
}

export async function checkHeartbeat() {
    try {
        return await _request("/heartbeat");
    } catch {
        return null;
    }
}

export async function openExternalUrl(url) {
    return _request("/open-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
    });
}

/** The game's top-level keys, or null while it is still loading. */
export async function fetchGgaKeys() {
    const data = await _request("/search/keys");
    return data.keys;
}

/**
 * Search GGA values.
 * @param {string} query
 * @param {string[]} keys
 * @param {{ withinPaths?: string[], compare?: { op: "gt"|"lt", value: number } }|null} [options]
 * @returns {Promise<{results: Array, totalCount: number, truncated?: boolean}>}
 */
export async function searchGga(query, keys, options = null) {
    // A value search scans the whole save, which can take longer than a request's usual limit.
    return _request(
        "/search",
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                query,
                keys,
                withinPaths: options?.withinPaths || null,
                compare: options?.compare || null,
            }),
        },
        { timeoutMs: 0 }
    );
}

const readAlone = async (path) => {
    const data = await _request("/game/gga/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
    });
    return data.value;
};

/** The most paths one request asks the game for: it reads them in one go, between two of its frames. */
export const MOST_READS = 40;
// The reads asked for in this tick: each path with everyone who waits for it. Null when none are.
let waitingReads = null;

/** Send what is waiting now, instead of at the end of the tick. */
const sendReads = () => {
    if (!waitingReads) return;
    const asked = [...waitingReads];
    waitingReads = null;
    for (let i = 0; i < asked.length; i += MOST_READS) void sendTogether(asked.slice(i, i + MOST_READS));
};

const sendTogether = async (asked) => {
    const read = new Map();
    try {
        if (asked.length > 1)
            for (const result of await readGgaMany(asked.map(([path]) => path))) read.set(result.path, result);
    } catch (error) {
        // No answer in time, or no injector: asking again for each path would only wait again.
        if (!error.status) return asked.forEach(([, askers]) => askers.forEach(({ reject }) => reject(error)));
    }
    for (const [path, askers] of asked) {
        // Each gets a value of its own: a page may change what it was given.
        const give = (value) =>
            askers.forEach(({ resolve }, i) =>
                resolve(i && value && typeof value === "object" ? JSON.parse(JSON.stringify(value)) : value)
            );
        // One that couldn't be read asks alone, so it fails by itself and with the reason a single read gives.
        if (read.get(path)?.ok) give(read.get(path).value);
        else readAlone(path).then(give, (error) => askers.forEach(({ reject }) => reject(error)));
    }
};

/**
 * Read one path. The reads of one tick go to the game as one request: a browser sends only six at a time, so a page
 * with twenty loaded in waves. Nothing is kept: a read asked for after a write reads the game after it.
 */
const readTogether = (path) =>
    new Promise((resolve, reject) => {
        if (!waitingReads) {
            waitingReads = new Map();
            queueMicrotask(sendReads);
        }
        if (!waitingReads.has(path)) waitingReads.set(path, []);
        waitingReads.get(path).push({ resolve, reject });
    });

/**
 * Read a value from cList (gga.CustomLists.h) by dot/bracket path.
 * @param {string} path - e.g. "Tome[27]" or "RANDOlist[16]"
 * @returns {Promise<any>} The resolved value (unwrapped from { value } envelope)
 */
export async function readCList(path) {
    return readTogether(`gga.CustomLists.h.${path}`);
}

/**
 * Read selected entries from a large GGA object map.
 * The "gga." prefix is automatically prepended to rootPath.
 * @param {string} rootPath - e.g. "ItemDefinitionsGET.h"
 * @param {string[]} keys - Entry keys to read
 * @param {string[]=} fields - Optional field whitelist per entry
 * @returns {Promise<object>} Object keyed by requested entries
 */
export async function readGgaEntries(rootPath, keys, fields) {
    const normalizedRootPath = rootPath.startsWith("gga.") ? rootPath : `gga.${rootPath}`;
    const data = await _request("/game/gga/read-entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rootPath: normalizedRootPath, keys, fields }),
    });
    return data.value || {};
}

const normalizeForCompare = (input) => {
    if (Array.isArray(input)) return input.map((entry) => normalizeForCompare(entry));
    if (input && typeof input === "object") {
        const out = {};
        for (const key of Object.keys(input).sort()) out[key] = normalizeForCompare(input[key]);
        return out;
    }
    return input;
};

const coerceNumericForCompare = (input) => {
    if (typeof input === "number") return Number.isNaN(input) ? undefined : input;
    if (typeof input === "string") {
        const trimmed = input.trim();
        if (!trimmed) return undefined;
        const parsed = Number(trimmed);
        return Number.isNaN(parsed) ? undefined : parsed;
    }
    return undefined;
};

const coerceBooleanForCompare = (input) => {
    if (typeof input === "boolean") return input;
    if (typeof input === "number") {
        if (input === 1) return true;
        if (input === 0) return false;
        return undefined;
    }
    if (typeof input === "string") {
        const normalized = input.trim().toLowerCase();
        if (normalized === "true" || normalized === "1") return true;
        if (normalized === "false" || normalized === "0") return false;
        return undefined;
    }
    return undefined;
};

export const matchesVerifiedValue = (expected, actual) => {
    if (typeof expected === "number") {
        const normalizedActual = coerceNumericForCompare(actual);
        if (typeof normalizedActual === "undefined") return false;
        return Object.is(expected, normalizedActual);
    }
    if (typeof expected === "string") return String(actual) === String(expected);
    if (typeof expected === "boolean") return coerceBooleanForCompare(actual) === expected;
    if (expected === null) return actual === null;
    if (Array.isArray(expected) || (expected && typeof expected === "object")) {
        return JSON.stringify(normalizeForCompare(actual)) === JSON.stringify(normalizeForCompare(expected));
    }
    if (typeof expected === "undefined") return typeof actual === "undefined";
    return Object.is(actual, expected);
};

// What a save says when nobody knows if it landed (the server says the same when the game's answer gets lost).
export const NO_ANSWER = "No answer from the game. It may have saved.";

/**
 * Send a game write. `change` (startChange's) goes along, so the server has it in the change log before the game writes.
 * An Undo's write brings `undo` in `body` instead: what it puts back, which the server marks once the game answered.
 * When the answer gets lost, the server is asked for it again: a write that landed is a success, and one that never
 * got there fails as it did, also with the injector closed since before the write (`change.unreachable`).
 * The game's cached totals built from the values go along too (`clear`), so they are cleared whether the page hears it.
 * The error is marked `unsure` when nobody knows (then the change stays in the log, and `write` is what readAnswer asks
 * later), and `unreachable` when the server can't be asked at all.
 */
async function sendWrite(endpoint, body, writes, change) {
    const write = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const clear = (body.clear ?? cachesOf(writes.map(({ path }) => path.replace(/^gga\./, "")))).map(
        (path) => `gga.${path}`
    );
    let logged;
    if (change) {
        const { id, page, label, place, big } = change.action;
        // The entries are the last writes'; the ones before are checks (writeWhile), not values saved.
        const checks = new Array(writes.length - change.entries.length).fill(null);
        logged = { action: { id, page, label, place, big }, entries: [...checks, ...change.entries] };
    }
    try {
        return await _request(
            endpoint,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...body, clear: clear.length ? clear : undefined, write, change: logged }),
            },
            { whole: true }
        );
    } catch (error) {
        if (error.status) throw Object.assign(error, { write });
        return readAnswer(write).catch((again) => {
            if (again.status === 404 || (change?.unreachable && !again.status && !again.timedOut)) throw error;
            throw again.status
                ? Object.assign(again, { write })
                : Object.assign(new Error(NO_ANSWER), { unsure: true, unreachable: !again.timedOut, write });
        });
    }
}

/**
 * What became of a write whose answer got lost (an error's `write`): its answer. Rejects with why it failed, with
 * `status` 404 when it never arrived, and without a `status` when the injector can't be asked now.
 */
export const readAnswer = (write) =>
    _request(`/changes/answer?write=${write}`, {}, { timeoutMs: Math.min(3000, requestLimit.timeoutMs), whole: true });

/**
 * Unified read/write helper with built-in typed verification.
 * Read mode:
 *   gga(path) -> returns the raw resolved value
 * Write mode:
 *   gga(path, value) -> true, or false when the game kept another value; rejects when the write failed
 *
 * Verification is semantic/coercive by design for account-page workflows:
 * - numbers can match numeric strings (e.g. 1 === "1")
 * - booleans can match 1/0 and "true"/"false"
 * - objects/arrays are normalized before structural comparison
 *
 * @param {string} path
 * @param {any=} value
 * @param {{ change?: object }} [options] - startChange's, to log with the write
 * @returns {Promise<any|boolean>}
 */
export async function gga(path, value, { change } = {}) {
    const ggaPath = `gga.${path}`;
    const isWrite = arguments.length >= 2;

    if (!isWrite) return readTogether(ggaPath);

    // The game reads the value back in the same call as the write, before a game tick can change it (#78).
    // A write that didn't reach the game rejects with why; false is only the game keeping another value.
    const write = { path: ggaPath, value };
    const { value: verifiedValue } = await sendWrite("/game/gga/write", write, [write], change);
    if (matchesVerifiedValue(value, verifiedValue)) return true;
    console.error(
        `[gga] Write mismatch at ${path}: expected ${JSON.stringify(value)}, got ${JSON.stringify(verifiedValue)}`
    );
    return false;
}

/** Delete a cached or derived GGA property by dot/bracket path. */
export async function deleteGga(path) {
    const ggaPath = path.startsWith("gga.") ? path : `gga.${path}`;
    const data = await _request("/game/gga/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: ggaPath }),
    });

    if (!data?.ok) throw new Error(`Failed to delete ${ggaPath}`);
}

/**
 * Write many GGA paths in one backend/CDP round-trip and verify each against the value the game
 * read back in that same call, with the same typed comparison as single writes.
 * With `character`, the game writes nothing unless that character is in play, and the request rejects saying who is.
 * An entry with `expect` is written only while the game still holds that; entries marked `together` stand or fall as one.
 * One with `remove` and no value takes its key out of the map it is in.
 *
 * @param {Array<{ path: string, value?: any, expect?: any, together?: boolean, remove?: boolean }>} writes
 * @param {{ character?: string, change?: object, undo?: { id: string, entries: Array<Array<number>|null>, back:
 *   number[] }, clear?: string[], after?: { cheat: string, then?: { namespace: string, name: string, args?: Array } } }}
 *   [options] - `change`: startChange's, to log with the last writes; `undo`: the entries of an action each write puts
 *   back, and those that are back already; `clear`: the cached totals to clear after (by default the ones of these
 *   paths; `cleared` says if that worked); `after`: the steps that belong to the change, see writeManyVerified
 * @returns {Promise<{ ok: boolean, results: Array<{ path: string, ok: boolean, actual?: any, error?: string }>,
 *   cleared?: boolean, after?: { ok: boolean, step?: "cheat"|"then", error?: string, value?: any, saved?: number } }>}
 */
export async function ggaMany(writes, { character, change, undo, clear, after } = {}) {
    const normalizedWrites = Array.isArray(writes)
        ? writes.map((entry) => {
              const rawPath = typeof entry?.path === "string" ? entry.path : "";
              return {
                  path: rawPath.startsWith("gga.") ? rawPath : rawPath ? `gga.${rawPath}` : "",
                  value: entry?.value,
                  expect: entry?.expect,
                  together: entry?.together,
                  remove: entry?.remove,
              };
          })
        : [];

    const writeResult = await sendWrite(
        "/game/gga/write-many",
        { writes: normalizedWrites, character, undo, clear, after },
        normalizedWrites,
        change
    );

    const writeByPath = new Map(
        Array.isArray(writeResult?.results) ? writeResult.results.map((entry) => [entry?.path, entry]) : []
    );
    const writeEntries = normalizedWrites.map(
        (entry, index) => writeByPath.get(entry.path) ?? writeResult?.results?.[index]
    );
    // Each written entry's `value` is read back in the game's same call, before a game tick can change it (#78).
    const results = normalizedWrites.map((entry, index) => {
        const writeEntry = writeEntries[index];
        if (!writeEntry?.ok) {
            return {
                path: writeEntry?.path ?? entry.path,
                ok: false,
                error: writeEntry?.error ?? "Batch write failed",
            };
        }

        const actual = writeEntry.value;
        if (!matchesVerifiedValue(entry.value, actual)) {
            console.error(
                `[ggaMany] Write mismatch at ${entry.path}: expected ${JSON.stringify(entry.value)}, got ${JSON.stringify(actual)}`
            );
            return { path: entry.path, ok: false, actual, error: "Write mismatch" };
        }

        return { path: entry.path, ok: true, actual };
    });

    return {
        ok: results.every((result) => result.ok),
        results,
        cleared: writeResult?.cleared,
        after: writeResult?.after,
    };
}

/**
 * Read a computed value from a game helper family.
 * Example: readComputed("workbench", "ExtraMaxLvAtom", [baseMax, index])
 *
 * @param {string} namespace
 * @param {string} name
 * @param {Array=} args
 * @returns {Promise<any>}
 */
export async function readComputed(namespace, name, args = []) {
    const data = await _request("/game/computed/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ namespace, name, args }),
    });
    return data.value;
}

/**
 * Read many computed values from one game helper family in one backend/CDP round-trip.
 *
 * @param {string} namespace
 * @param {string} name
 * @param {Array[]=} argSets
 * @returns {Promise<Array<{ ok: boolean, value?: any, error?: string }>>}
 */
export async function readComputedMany(namespace, name, argSets = []) {
    const data = await _request("/game/computed/read-many", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ namespace, name, argSets }),
    });
    return data.value || [];
}

/**
 * Every settings change the injector kept, newest first: what each setting was before it and after (`before`/`after`,
 * as JSON, a formula or pattern as `{ code }`; a startup cheat's value is whether it was on), and when an undo put it
 * back (`undoneAt`). An undo's own change has `label: { kind: "undo", of }`; "Before 3.0" (config.custom.backup.js),
 * last, goes from that file's settings to the settings now. `warning` is the last failure to keep a copy.
 * @returns {Promise<{ lines: Array<{ id: string, from?: string, time: number, label: object|null, entries: Array<{ path: string[], before: any, after: any, undoneAt: number|null }> }>, warning: string|null }>}
 */
export async function fetchConfigHistory() {
    return _request("/config-history");
}

/**
 * Put back what a change's settings were before it (`paths`, or every one not undone yet), in the config's turn, through
 * the same save as the Settings page: the running game gets them too, and a startup cheat turned back is turned on or
 * off in the game. Nothing is saved when one changed since: `{ ok: false, error, of, changed: [{ path, now }] }`.
 * @param {string} id
 * @param {string[][]} [paths]
 * @param {string} [from] - the older copy History showed the change from: refused when it was pruned since
 * @returns {Promise<{ ok: boolean, error?: string, undone?: number, gameKeptOld?: boolean, cheatsKept?: string[], of?: number, changed?: Array<{ path: string[], now: any }> }>}
 */
export const undoConfigChange = (id, paths, from) =>
    inConfigTurn(() =>
        // A save: a config read that started before it reads again (fetchConfig).
        _request("/config-history/undo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, from, paths }),
        }).finally(() => configSaves++)
    );

/**
 * The save copies the injector keeps (one per cloud save), newest first, and the last failure to store one.
 * @returns {Promise<{ copies: Array<{ id: string, time: number, character: string, size: number }>, warning: string|null }>}
 */
export async function fetchSaveCopies() {
    return _request("/save-copies");
}

/**
 * What changed in each copy since the one before it of the same character: the save keys the player changed, most
 * values first, and how many values moved on their own. `first` when there's no earlier copy; null when unreadable.
 * @param {string[]} ids - up to 50
 * @returns {Promise<{ since: Record<string, { keys: Array<{ key: string, n: number }>, itself: number, first: boolean } | null> }>}
 */
export async function fetchCopiesSince(ids) {
    return _request(
        "/save-copies/since",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) },
        { timeoutMs: 0 }
    );
}

/**
 * Every difference between a save copy and the save now, by top-level save key. Values marked `neverRestored`
 * (gems and bundles received from the server, the time-away stamps), `gemsBought` (gems bought since the copy) and
 * others not `restorable` are shown only; `onItsOwn` marks the values the game moves by itself.
 * Rejects when the copy was taken while playing another character.
 *
 * @param {string} id
 * @returns {Promise<{ id: string, character: string, groups: Array<{ key: string, changes: Array<{ path: string, copy: any, now: any, neverRestored: boolean, gemsBought: boolean, onItsOwn: boolean, restorable: boolean }> }> }>}
 */
// Compare and restore go through the whole save, which can take longer than a request's usual limit.
export async function compareSaveCopy(id) {
    return _request(
        "/save-copies/compare",
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id }),
        },
        { timeoutMs: 0 }
    );
}

/**
 * Put a save copy's values back. The injector first copies the save as it is ("Before restore", the way back), and
 * after the writes copies it again ("Restored from …"). `select` is "all" or a list of paths from compareSaveCopy (a
 * path selects everything under it, e.g. "Cards").
 *
 * @param {string} id
 * @param {"all" | string[]} select
 * @returns {Promise<{ ok: boolean, results: Array<{ path: string, ok: boolean, error?: string }>, before: string|null, after: string|null }>}
 */
export async function restoreSaveCopy(id, select) {
    return _request(
        "/save-copies/restore",
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, select }),
        },
        { timeoutMs: 0 }
    );
}

/**
 * Read many GGA paths in one round-trip, without verification: each result says whether its path could be read.
 * @param {string[]} paths
 * @returns {Promise<Array<{ path: string, ok: boolean, value?: any, error?: string }>>}
 */
export async function readGgaMany(paths) {
    const data = await _request("/game/gga/read-many", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths: paths.map((path) => (path.startsWith("gga.") ? path : `gga.${path}`)) }),
    });
    return data.results;
}

/**
 * The change log this game session, newest action first.
 * @returns {Promise<{ actions: Array<{ id: string, page: string, label: string, time: number, undoneAt?: number, entries: Array<{ path: string, before: any, hasBefore: boolean, after: any, character: string|null, live: boolean, undone: boolean }> }> }>}
 */
export async function fetchChanges() {
    return _request("/changes");
}

/**
 * Mark entries of an action (by their index) as undone: the game has their old values already. Its stat update runs
 * again (`after`, as ggaMany's).
 */
export async function markChangesUndone(id, indexes) {
    return _request("/changes/undone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, indexes }),
    });
}

/** The help report's text (#411), built fresh: it reads the whole save, so it may take longer than a page's read. */
export async function fetchSupportReport() {
    return _request("/support-report", {}, { timeoutMs: 30000 });
}

/** What the logged change `id`, or with `undo` the newest Undo of it, broke in the save: `{ problems, more }`, as the account check's. */
export const fetchBroken = (id, { undo = false } = {}) => _request(`/changes/broken?id=${id}${undo ? "&undo" : ""}`);

/** The account check (#411): `{ check }`, what checkSave found in the save now. */
export async function fetchAccountCheck() {
    return _request("/account-check", {}, { timeoutMs: 30000 });
}

/**
 * Fix one problem the check offers a fix for, on the character the page showed: `{ ok, before, check }`, `before`
 * being the "Before fix" save copy (null when it was gone already). With `expected`, the values from the page's
 * preview must still match the fresh check. Rejects with the reason.
 */
export async function fixAccountProblem(path, character, expected) {
    return _request(
        "/account-check/fix",
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path, character, expected }),
        },
        { timeoutMs: 30000 }
    );
}
