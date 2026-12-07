/**
 * Config copies: a copy of config.custom.js after every save, kept on the player's PC, compared with the settings now
 * and restored setting by setting. Each copy is the file as it was written, one .js file per copy, named by time so the
 * folder sorts by time. Saves in a burst (less than 5 minutes after the newest copy) update that copy instead of adding
 * one. Kept like save copies (pickExpired): every copy from the last 24 hours, then the newest of each day for 30 days.
 * The file an older injector wrote, kept once as config.custom.backup.js beside the folder, is the copy "Before 3.0";
 * it is never pruned.
 */
const fs = require("fs/promises");
const path = require("path");
const { objToString } = require("./utils/helpers");
const { pickExpired } = require("./saveCopies");
const { deepClone } = require("./utils/objectUtils");

const BURST_MS = 5 * 60 * 1000;
/** The id of the copy that is config.custom.backup.js. */
const BEFORE_3 = "before-3.0";
const BACKUP_FILE = "config.custom.backup.js";

// <ISO time with - for :>[~<label>].js, e.g. 2026-12-07T10-00-00-000Z.js. The label (base64url JSON) marks the copies a
// restore makes: { kind: "before" } or { kind: "restored", from }.
const FILE = /^(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)-(\d{3}Z)(?:~([\w-]+))?\.js$/;

/** The file of a copy, or null for an id that isn't one. config.custom.backup.js sits beside the folder. */
const fileOf = (dir, id) =>
    id === BEFORE_3 ? path.join(dir, "..", BACKUP_FILE) : FILE.test(`${id}.js`) ? path.join(dir, `${id}.js`) : null;

/**
 * Every copy in the folder, newest first; `label` is null for a copy of a save.
 * @returns {Promise<Array<{ id: string, time: number, size: number, label: object|null }>>}
 */
async function listConfigCopies(dir) {
    let names;
    try {
        names = await fs.readdir(dir);
    } catch (error) {
        if (error.code === "ENOENT") return [];
        throw error;
    }
    const copies = [];
    for (const name of names) {
        const m = FILE.exec(name);
        if (!m) continue;
        let size;
        try {
            ({ size } = await fs.stat(path.join(dir, name)));
        } catch (error) {
            if (error.code === "ENOENT") continue; // a save's burst or pruning removed it since the folder was read
            throw error;
        }
        let label = null;
        try {
            label = m[5] ? JSON.parse(Buffer.from(m[5], "base64url").toString("utf8")) : null;
        } catch {
            label = null;
        }
        copies.push({
            id: name.slice(0, -".js".length),
            time: Date.parse(`${m[1]}:${m[2]}:${m[3]}.${m[4]}`),
            size,
            label,
        });
    }
    return copies.sort((a, b) => b.time - a.time);
}

/** The copy "Before 3.0" (config.custom.backup.js), dated by the file, or null when there is none. */
async function beforeThree(dir) {
    try {
        const { mtimeMs, size } = await fs.stat(fileOf(dir, BEFORE_3));
        return { id: BEFORE_3, time: Math.floor(mtimeMs), size, label: { kind: BEFORE_3 } };
    } catch {
        return null;
    }
}

/** A copy's text, as the file holds it. */
async function readConfigCopy(dir, id) {
    const file = fileOf(dir, id);
    if (!file) throw new Error(`No config copy ${id}`);
    return fs.readFile(file, "utf8").catch(() => {
        throw new Error(`No config copy ${id}`);
    });
}

/**
 * Store `text` as a copy at `time` and return its id. Written to a temporary file and renamed, so a crash can't leave
 * half a copy; a copy never replaces another taken in the same millisecond.
 */
async function writeConfigCopy(dir, time, text, label = null) {
    const tag = label ? `~${Buffer.from(JSON.stringify(label)).toString("base64url")}` : "";
    await fs.mkdir(dir, { recursive: true });
    const taken = await fs.readdir(dir);
    let at = time;
    const idAt = (t) => new Date(t).toISOString().replace(/[:.]/g, "-");
    while (taken.some((name) => name.startsWith(`${idAt(at)}.`) || name.startsWith(`${idAt(at)}~`))) at++;
    const id = `${idAt(at)}${tag}`;
    const file = path.join(dir, `${id}.js`);
    await fs.writeFile(`${file}.tmp`, text);
    await fs.rename(`${file}.tmp`, file);
    return id;
}

/**
 * Keep `text` (config.custom.js as just written) as a copy. A copy of a save with the same text as the newest copy adds
 * nothing; one less than 5 minutes after the newest copy of a save replaces it (one copy per burst). A restore's own
 * copies (labelled) are always added, and never replaced. Then the copies retention no longer keeps are deleted.
 * @returns {Promise<string>} the copy's id
 */
async function takeConfigCopy(dir, text, time = Date.now(), label = null) {
    const [newest] = await listConfigCopies(dir);
    let id;
    if (!label && newest && (await readConfigCopy(dir, newest.id)) === text) id = newest.id;
    else {
        id = await writeConfigCopy(dir, time, text, label);
        if (!label && newest && !newest.label && time - newest.time < BURST_MS)
            await fs.rm(path.join(dir, `${newest.id}.js`), { force: true });
    }
    const { expired } = pickExpired(await listConfigCopies(dir), time);
    // force: a restore's copy and a save's can prune at once.
    for (const old of expired) await fs.rm(path.join(dir, `${old}.js`), { force: true });
    return id;
}

/** Delete a copy (a restore's copy before, when the restore didn't happen). */
const removeConfigCopy = (dir, id) => fs.unlink(fileOf(dir, id));

const isMap = (value) =>
    value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof RegExp);
// Own keys only: a character named "constructor" that a copy lacks isn't Object's inherited one.
const valueAt = (node, keys) =>
    keys.reduce((at, key) => (isMap(at) && Object.hasOwn(at, key) ? at[key] : undefined), node);
// A map a page fills: its default is {} (the Wardrobe's golden food per character); each entry is a setting.
const isPageMap = (defaults) => isMap(defaults) && !Object.keys(defaults).length;

/** Every setting's keys under `node`: a list, a function or a single value is one setting. */
const settingPaths = (node, defaults, keys) =>
    Object.keys(node).flatMap((key) => {
        const value = node[key];
        if (!isMap(value)) return [[...keys, key]];
        if (isPageMap(defaults?.[key])) return Object.keys(value).map((entry) => [...keys, key, entry]);
        return settingPaths(value, defaults?.[key], [...keys, key]);
    });

/** A value as the config file writes it; a switch is On or Off. */
const written = (value) =>
    value === undefined ? undefined : typeof value === "boolean" ? (value ? "On" : "Off") : objToString(value);

/**
 * A list setting's item counts (undefined when that side isn't a list), and how many of the copy's items the list
 * now lacks, which tells two lists of one length apart.
 */
const listOf = (then, now) => {
    const nowItems = new Set(Array.isArray(now) ? now.map(written) : []);
    return {
        copy: Array.isArray(then) ? then.length : undefined,
        now: Array.isArray(now) ? now.length : undefined,
        changed: Array.isArray(then) ? then.filter((item) => !nowItems.has(written(item))).length : 0,
    };
};

/**
 * Every setting that differs between a copy and the settings now, compared by their written text (functions and
 * patterns by their source). Settings are `{ startupCheats, cheatConfig, injectorConfig }` over the defaults; each
 * startup cheat is a setting of its own, On or Off. A setting the copy lacks can't be restored: a save can't take one
 * away, so only a page's map entry the copy has and the settings now lack is added back.
 * @returns {Array<{ path: string[], copy: string|undefined, now: string|undefined, restorable: boolean,
 *   list?: { copy: number|undefined, now: number|undefined, changed: number } }>}
 */
function diffSettings(copy, now, defaults) {
    const changes = [];
    for (const part of ["cheatConfig", "injectorConfig"]) {
        const seen = new Set();
        for (const keys of [
            ...settingPaths(copy[part] ?? {}, defaults[part], [part]),
            ...settingPaths(now[part] ?? {}, defaults[part], [part]),
        ]) {
            const name = JSON.stringify(keys);
            if (seen.has(name)) continue;
            seen.add(name);
            const [thenValue, nowValue] = [valueAt(copy, keys), valueAt(now, keys)];
            const then = written(thenValue);
            const current = written(nowValue);
            if (then === current) continue;
            const inPageMap = isPageMap(valueAt(defaults, keys.slice(0, -1)));
            changes.push({
                path: keys,
                copy: then,
                now: current,
                restorable: then !== undefined && (current !== undefined || inPageMap),
                ...((Array.isArray(thenValue) || Array.isArray(nowValue)) && { list: listOf(thenValue, nowValue) }),
            });
        }
    }
    for (const command of new Set([...copy.startupCheats, ...now.startupCheats])) {
        const then = copy.startupCheats.includes(command);
        if (then === now.startupCheats.includes(command)) continue;
        changes.push({ path: ["startupCheats", command], copy: written(then), now: written(!then), restorable: true });
    }
    return changes;
}

const under = (keys, select) => select.length <= keys.length && select.every((key, i) => key === keys[i]);

/** The changes a restore puts back: "all", or a list of setting paths, each selecting itself and what's under it. */
const chosenChanges = (changes, select) =>
    changes.filter(
        (change) => change.restorable && (select === "all" || select.some((keys) => under(change.path, keys)))
    );

/**
 * The save that puts `chosen` back, as saveConfiguration takes it: the copy's values in place, and the startup list
 * with the chosen cheats turned as they were (the copy's list itself for "all"). Null when nothing is chosen.
 */
function restoreSave(chosen, select, copy, now) {
    if (!chosen.length) return null;
    const save = {};
    let startup = null;
    for (const { path: keys } of chosen) {
        if (keys[0] === "startupCheats") {
            startup ??= [...now.startupCheats];
            const on = copy.startupCheats.includes(keys[1]);
            startup = on ? [...startup, keys[1]] : startup.filter((command) => command !== keys[1]);
            continue;
        }
        let at = save;
        for (const key of keys.slice(0, -1)) at = Object.hasOwn(at, key) ? at[key] : (at[key] = {});
        // A clone: the copy's settings are kept for the next compare, and the save puts these into the live ones.
        at[keys.at(-1)] = deepClone(valueAt(copy, keys));
    }
    if (startup) save.startupCheats = select === "all" ? [...copy.startupCheats] : startup;
    return save;
}

module.exports = {
    BEFORE_3,
    BURST_MS,
    fileOf,
    listConfigCopies,
    beforeThree,
    readConfigCopy,
    takeConfigCopy,
    removeConfigCopy,
    diffSettings,
    chosenChanges,
    restoreSave,
};
