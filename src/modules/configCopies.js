/**
 * Config history's copies: a copy of config.custom.js after every save, kept on the player's PC. Each change is what
 * differs between a copy and the one before it, and its undo saves the values from before. Each copy is the file as it
 * was written, one .js file per copy, named by time so the folder sorts by time. Saves in a burst (less than 5 minutes
 * after the newest copy) update that copy instead of adding one. The file as it was before a save that no copy has (the
 * first save, or a file edited by hand) is kept first, as the start the change is told from. Kept like save copies
 * (pickExpired): every copy from the last 24 hours, then the newest of each day for 30 days. The file an older injector
 * wrote, kept once as config.custom.backup.js beside the folder, is "Before 3.0"; it is never pruned.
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

/** The line that marks a config file this injector saved. */
const WRITTEN_BY_3 = " * Written by Idleon Injector 3.";
/** Whether a config file is this injector's own: one it saved, or the one its first start makes (setupWizard.js). */
const isFrom3 = (text) => text.includes(WRITTEN_BY_3) || text.includes("// Written like the WebUI writes it");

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

/**
 * The copy "Before 3.0" (config.custom.backup.js), dated by the file, or null when there is none. Up to 3.0.7 the first
 * save in a new folder kept the first start's own file there: that one isn't from before 3.0.
 */
async function beforeThree(dir) {
    try {
        if (isFrom3(await readCopyText(dir, BEFORE_3))) return null;
        const { mtimeMs, size } = await fs.stat(fileOf(dir, BEFORE_3));
        return { id: BEFORE_3, time: Math.floor(mtimeMs), size, label: { kind: BEFORE_3 } };
    } catch {
        return null;
    }
}

/** A copy's text, as the file holds it. */
async function readCopyText(dir, id) {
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
 * Keep `text` (config.custom.js as just written) as a copy. `previous`, the file before this save ("" for none), is kept
 * first (labelled "start") when it isn't the newest copy's text, so the change is told from what the file held. A copy
 * of a save with the same text as the newest copy adds nothing; one less than 5 minutes after the newest copy of a save
 * replaces it (one copy per burst). An undo's own copy (labelled) is always added, and never replaced. Then the copies
 * retention no longer keeps are deleted.
 * @returns {Promise<string>} the copy's id
 */
async function takeConfigCopy(dir, text, time = Date.now(), label = null, previous = undefined) {
    let [newest] = await listConfigCopies(dir);
    const newestText = newest ? await readCopyText(dir, newest.id) : undefined;
    if (previous !== undefined && previous !== newestText) {
        await writeConfigCopy(dir, time - 1, previous, { kind: "start" });
        [newest] = await listConfigCopies(dir);
    }
    let id;
    if (!label && newest && (await readCopyText(dir, newest.id)) === text) id = newest.id;
    else {
        id = await writeConfigCopy(dir, time, text, label);
        if (!label && newest && !newest.label && time - newest.time < BURST_MS)
            await fs.rm(path.join(dir, `${newest.id}.js`), { force: true });
    }
    const copies = await listConfigCopies(dir);
    const expired = new Set(pickExpired(copies, time).expired);
    // The copy an undo followed stays while the undo does: its change is told from that copy, so it names only what
    // the undo put back.
    for (let i = 0; i < copies.length - 1; i++)
        if (copies[i].label?.kind === "undo" && !expired.has(copies[i].id)) expired.delete(copies[i + 1].id);
    // force: an undo's copy and a save's can prune at once.
    for (const old of expired) await fs.rm(path.join(dir, `${old}.js`), { force: true });
    return id;
}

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

/** A value as the config file writes it (functions and patterns by their source), to tell two values apart. */
const written = (value) => (value === undefined ? undefined : objToString(value));
const same = (a, b) => written(a) === written(b);

/**
 * Every setting that differs between two sets of settings, compared by their written text. Settings are
 * `{ startupCheats, cheatConfig, injectorConfig }` over the defaults; each startup cheat is a setting of its own, its
 * value whether it is on the list. `before` is undefined for a page's map entry `before` lacks (and `after` likewise).
 * @returns {Array<{ path: string[], before: any, after: any }>}
 */
function diffSettings(before, after, defaults) {
    const changes = [];
    for (const part of ["cheatConfig", "injectorConfig"]) {
        const seen = new Set();
        for (const keys of [
            ...settingPaths(before[part] ?? {}, defaults[part], [part]),
            ...settingPaths(after[part] ?? {}, defaults[part], [part]),
        ]) {
            const name = JSON.stringify(keys);
            if (seen.has(name)) continue;
            seen.add(name);
            const [was, is] = [valueAt(before, keys), valueAt(after, keys)];
            if (!same(was, is)) changes.push({ path: keys, before: was, after: is });
        }
    }
    for (const command of new Set([...before.startupCheats, ...after.startupCheats])) {
        const was = before.startupCheats.includes(command);
        if (was !== after.startupCheats.includes(command))
            changes.push({ path: ["startupCheats", command], before: was, after: !was });
    }
    return changes;
}

// A drop rule a startup "nomore <item>" made, by its text: an item code's exact rule or a pattern's own.
const isRuleOf = (command, rule) => {
    const pattern = command.slice("nomore ".length);
    return String(rule) === `/^${pattern}$/` || String(rule) === `/${pattern}/`;
};

/**
 * The save that undoes `changes`, as saveConfiguration takes it: each setting's `before` value in place, and the
 * startup list `startup` (the list now) with each changed cheat turned back. A startup drop rule taken off ("nomore
 * Copper") also leaves `nomoreItems` (the drop rules now, which hold the running game's), so the file doesn't keep it.
 */
function undoSave(changes, startup, nomoreItems = []) {
    const save = {};
    let list = null;
    for (const { path: keys, before } of changes) {
        if (keys[0] === "startupCheats") {
            list ??= [...startup];
            list = before
                ? [...list.filter((command) => command !== keys[1]), keys[1]]
                : list.filter((c) => c !== keys[1]);
            continue;
        }
        let at = save;
        for (const key of keys.slice(0, -1)) at = Object.hasOwn(at, key) ? at[key] : (at[key] = {});
        // A clone: the copy's settings are kept for the next read, and the save puts these into the live ones.
        at[keys.at(-1)] = deepClone(before);
    }
    if (list) save.startupCheats = list;
    const dropped = changes.filter(
        ({ path: keys, before }) => keys[0] === "startupCheats" && !before && keys[1].startsWith("nomore ")
    );
    if (dropped.length) {
        const items = save.cheatConfig?.nomore?.items ?? nomoreItems;
        save.cheatConfig ??= {};
        save.cheatConfig.nomore = {
            ...save.cheatConfig.nomore,
            items: items.filter((rule) => !dropped.some(({ path: keys }) => isRuleOf(keys[1], rule))),
        };
    }
    return save;
}

/**
 * A value the WebUI can take as JSON: functions and patterns become `{ code }` (their source), the rest as it is.
 */
const plain = (value) => {
    if (typeof value === "function" || value instanceof RegExp) return { code: String(value) };
    if (Array.isArray(value)) return value.map(plain);
    if (value && typeof value === "object")
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
    return value;
};

module.exports = {
    WRITTEN_BY_3,
    isFrom3,
    BEFORE_3,
    BURST_MS,
    fileOf,
    listConfigCopies,
    beforeThree,
    takeConfigCopy,
    diffSettings,
    undoSave,
    same,
    plain,
    valueAt,
};
