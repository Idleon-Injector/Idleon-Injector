/**
 * Path Resolver Utility
 *
 * Owns game path resolution, value operations, and watchable-property checks.
 * Raw Search paths retain their explicit Haxe wrapper segments.
 */

import { gameContext, gga } from "../core/globals.js";
import { noteCharacterWrite } from "../core/otherCharacters.js";

/**
 * Parses a path string into segments, handling both dot notation and bracket notation.
 * e.g., "gga.ItemQuantity[13]" -> ["gga", "ItemQuantity", "13"]
 * e.g., "gga.PlayerDATABASE.h._1_.h.ItemQuantity[13]" -> ["gga", "PlayerDATABASE", "h", "_1_", "h", "ItemQuantity", "13"]
 * @param {string} path
 * @returns {string[]}
 */
export function parsePath(path) {
    const segments = [];
    let current = "";

    for (let i = 0; i < path.length; i++) {
        const char = path[i];

        if (char === ".") {
            if (current) {
                segments.push(current);
                current = "";
            }
        } else if (char === "[") {
            if (current) {
                segments.push(current);
                current = "";
            }
        } else if (char === "]") {
            if (current) {
                segments.push(current);
                current = "";
            }
        } else {
            current += char;
        }
    }

    if (current) {
        segments.push(current);
    }

    return segments;
}

/**
 * Resolves a dotted path (supporting .h and bracket notation) into a target object and property.
 * @param {string} path - Path like "gga.GemsOwned" or "gga.ItemQuantity[13]"
 * @returns {{ target: object, prop: string } | { error: string }}
 */
export function resolvePath(path) {
    if (!path) return { error: "Empty path" };

    const segments = parsePath(path);
    let current = window;

    // Handle "gga" shortcut if it's the first segment
    if (segments[0] === "gga") {
        current = gga;
        segments.shift();
    } else if (segments[0] === "bEngine" && segments[1] === "gameAttributes") {
        // Handle full paths like "bEngine.gameAttributes.X" and "bEngine.gameAttributes.h.X"
        current = gga;
        segments.shift(); // remove "bEngine"
        segments.shift(); // remove "gameAttributes"
        if (segments[0] === "h") {
            segments.shift(); // remove optional explicit ".h"
        }
    }

    for (let i = 0; i < segments.length - 1; i++) {
        const seg = segments[i];
        const nextSeg = segments[i + 1];

        // Only auto-unwrap .h if the next segment is NOT explicitly "h"
        // This prevents double-unwrapping when path already contains ".h."
        if (seg !== "h" && nextSeg !== "h" && current[seg] && current[seg].h) {
            current = current[seg].h;
        } else {
            current = current[seg];
        }

        if (current === null || current === undefined || typeof current !== "object") {
            return { error: `Cannot resolve path segment: ${seg}` };
        }
    }

    const prop = segments[segments.length - 1];
    if (current === null || current === undefined) {
        return { error: "Target object is null or undefined" };
    }

    return { target: current, prop };
}

/** Require a value key for Account operations; a missing leaf value is still valid. */
function resolveValuePath(path) {
    const resolved = resolvePath(path);
    if (resolved.error) return resolved;
    if (resolved.prop === undefined) return { error: "Path must include at least one key below the root" };
    return resolved;
}

/** Resolve an existing, configurable property without changing its descriptor. */
export function resolveWatchablePath(path) {
    const resolved = resolvePath(path);
    if (resolved.error) return resolved;
    const { target, prop } = resolved;
    // Keep missing leaves on Monitor's transient-retry path without creating a property.
    if (!(prop in target)) return { error: `Cannot resolve path segment: ${prop}` };

    const original = Object.getOwnPropertyDescriptor(target, prop);
    if (original && original.configurable === false) return { error: "Property is not configurable" };
    return { target, prop, original };
}

const HAXE_KEYS = ["__id__", "hx__closures__"];
const withoutHaxeKeys = (key, value) => (HAXE_KEYS.includes(key) ? undefined : value);
/**
 * A game value as JSON. Haxe numbers the maps it hands to a closure (`__id__`), which is no data: with it, a map written
 * back (an Undo) isn't known as one (see gameValue), and one the game numbered since looks changed.
 */
export const plainJson = (value) => {
    const text = JSON.stringify(value);
    // A filter runs once per value: only for what has such a key.
    return HAXE_KEYS.some((key) => text?.includes(`"${key}"`)) ? JSON.stringify(value, withoutHaxeKeys) : text;
};

/**
 * Read a game value by dot/bracket path string.
 * @param {string} path - Path like "gga.StampLevel" or "gga.StampLevel[0][3]"
 * @returns {{ value: any } | { error: string }}
 */
export function readPath(path) {
    const resolved = resolveValuePath(path);
    if (resolved.error) return resolved;
    const { target, prop } = resolved;
    const raw = target[prop];
    // CDP returnByValue cannot serialize Haxe arrays/objects directly — they come
    // back as {}. JSON round-trip coerces them into plain serializable values.
    try {
        const value = JSON.parse(plainJson(raw));
        return { value };
    } catch {
        return { value: raw };
    }
}

/** Read multiple paths independently, preserving input order and per-path failures. */
export function readPaths(paths) {
    if (!Array.isArray(paths) || paths.length === 0) return { error: "paths must be a non-empty array" };
    if (!paths.every((path) => typeof path === "string" && path.length > 0)) {
        return { error: "paths must contain non-empty strings" };
    }

    const results = paths.map((path) => {
        try {
            const result = readPath(path);
            if (result.error) return { path, ok: false, error: result.error };
            // Keep a non-serializable value from failing the entire CDP response.
            JSON.stringify(result.value);
            return { path, ok: true, value: result.value };
        } catch (error) {
            return { path, ok: false, error: error?.message ?? String(error) };
        }
    });
    return { results };
}

/**
 * Read selected entries from a root object path.
 * Optional field picking reads from entry.h first (Haxe objects), then falls back
 * to direct entry fields.
 *
 * @param {string} rootPath - Path to an object map like "gga.ItemDefinitionsGET.h"
 * @param {string[]} keys - Entry keys to read
 * @param {string[]=} fields - Optional field names to pick from each entry
 * @returns {{ value: object } | { error: string }}
 */
export function readEntries(rootPath, keys, fields = null) {
    if (!rootPath || typeof rootPath !== "string") return { error: "Missing or invalid rootPath" };
    if (!Array.isArray(keys) || keys.length === 0) return { error: "keys must be a non-empty array" };
    if (!keys.every((key) => typeof key === "string" && key.length > 0)) {
        return { error: "keys must contain non-empty strings" };
    }
    if (fields !== null && fields !== undefined) {
        if (!Array.isArray(fields)) return { error: "fields must be an array of strings" };
        if (!fields.every((field) => typeof field === "string" && field.length > 0)) {
            return { error: "fields must contain non-empty strings" };
        }
    }

    const resolved = resolveValuePath(rootPath);
    if (resolved.error) return resolved;

    const { target, prop } = resolved;

    const root = target[prop];
    if (!root || typeof root !== "object") {
        return { error: "Resolved root is not an object" };
    }

    const value = {};
    const shouldPickFields = Array.isArray(fields) && fields.length > 0;

    for (const key of keys) {
        const entry = root[key];
        if (entry === undefined) continue;

        if (!shouldPickFields) {
            value[key] = entry;
            continue;
        }

        const source = entry && typeof entry === "object" && entry.h && typeof entry.h === "object" ? entry.h : entry;
        const picked = {};

        for (const field of fields) {
            picked[field] = source?.[field];
        }

        value[key] = picked;
    }

    return { value };
}

/**
 * Delete a game value by dot/bracket path string.
 * @param {string} path - Path like "gga.DNSM.h.GrimoireTotLV"
 * @returns {{ ok: true } | { error: string }}
 */
export function deletePath(path) {
    const resolved = resolveValuePath(path);
    if (resolved.error) return resolved;
    const { target, prop } = resolved;
    if (!delete target[prop]) return { error: `Unable to delete ${path}` };
    noteCharacterWrite(parsePath(path));
    return { ok: true };
}

/**
 * Write a game value by dot/bracket path string, and read it back in the same call. The game's code is
 * single-threaded, so no game tick runs between the two: `value` is what the write left, even for a value
 * the game changes every tick (issue #78). Callers check the write against it, not against a later read.
 * @param {string} path - Path like "gga.StampLevel[0][3]"
 * @param {any} value - JSON-serializable value to write
 * @returns {{ ok: true, value: any } | { error: string }}
 */
export function writePath(path, value) {
    if (value === undefined) return { error: "Missing value" };
    const resolved = resolveValuePath(path);
    if (resolved.error) return resolved;
    const { target, prop } = resolved;
    target[prop] = value;
    noteCharacterWrite(parsePath(path));
    return { ok: true, value: readPath(path).value };
}

/** A value from JSON as the game keeps it: its maps (`{ h: {...} }`) are of its own class. */
const gameValue = (value) => {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(gameValue);
    if (Object.keys(value).length !== 1 || !value.h || typeof value.h !== "object") return value;
    const map = new gameContext["haxe.ds.StringMap"]();
    for (const key of Object.keys(value.h)) map.h[key] = gameValue(value.h[key]);
    return map;
};

/** Make a list hold what `values` holds, touching only the entries that differ. */
const fillList = (list, values) => {
    list.length = Math.min(list.length, values.length);
    values.forEach((value, i) => {
        if (i >= list.length || plainJson(list[i]) !== JSON.stringify(value)) list[i] = gameValue(value);
    });
};

/**
 * Write many game values by dot/bracket path strings.
 *
 * Non-atomic: each entry is attempted independently; earlier successful writes
 * are not rolled back if a later entry fails. Each written entry carries `value`, read back
 * in this same call (see writePath); callers verify against it before treating the batch as committed.
 * One exception: an entry without `expect` is written only when every `expect` in the batch holds (#158), and an
 * entry with `together` only when every `together` entry's `expect` holds. When one of those can't be written, or the
 * game keeps another value, the others are put back in this same call: they stand or fall as one.
 *
 * Two kinds only a restored save copy has: `list` makes the game's own list hold what `value` holds (the list itself
 * stays: the game may be holding it), and `remove` takes a key out of its map (the answer then has `gone`).
 *
 * @param {Array<{ path: string, value?: any, expect?: any, together?: boolean, list?: boolean, remove?: boolean }>} writes
 * @returns {{ ok: boolean, results: Array<{ path: string, ok: boolean, value?: any, error?: string }> } | { error: string }}
 */
export function writePaths(writes = []) {
    if (!Array.isArray(writes) || writes.length === 0) {
        return { error: "writes must be a non-empty array" };
    }

    const hasExpect = (entry) => Object.prototype.hasOwnProperty.call(entry ?? {}, "expect");
    // `expect` is a value the read routes gave, and they give a numeric-key object as an array (normalizeReadValue in
    // routes/game.js): the game's value is read the same way first, so an unchanged one in either shape holds.
    const holds = (value, expect) => {
        const isMap = value && typeof value === "object" && !Array.isArray(value);
        const keys = isMap ? Object.keys(value).filter((key) => !HAXE_KEYS.includes(key)) : [];
        const read = keys.length > 0 && keys.every((key) => /^\d+$/.test(key)) ? Object.assign([], value) : value;
        // A missing value reads as null, as it does in the check's answer (JSON has no undefined).
        return plainJson(read ?? null) === plainJson(expect ?? null);
    };
    // An entry without `expect` was planned from the same read as the batch's guarded ones (Star Signs: the claims
    // and their points balance, #158), so it is written only when every guard holds, checked before any write.
    // A guarded entry still stands alone, so an undo puts back the values that didn't move; guarded entries marked
    // `together` (a restore's gem values) stand or fall as one, so a gem purchase never lands without its gems.
    const guardHolds = (entry) => {
        try {
            const resolved = resolveValuePath(entry.path);
            return !resolved.error && holds(resolved.target[resolved.prop], entry.expect);
        } catch {
            return false;
        }
    };
    const guardsHold = writes.every((entry) => !hasExpect(entry) || guardHolds(entry));
    const togetherHold = writes.every((entry) => !entry?.together || !hasExpect(entry) || guardHolds(entry));

    const olds = []; // each written `together` entry's old value and where it goes, by its place in the batch
    const results = writes.map((entry, index) => {
        const path = entry?.path;
        if (!path || typeof path !== "string") {
            return { path: String(path ?? ""), ok: false, error: `Invalid path at index ${index}` };
        }
        if (!entry.remove && !Object.prototype.hasOwnProperty.call(entry, "value")) {
            return { path, ok: false, error: `Missing value at index ${index}` };
        }
        if (!guardsHold && !hasExpect(entry)) return { path, ok: false, error: "changed since" };
        if (!togetherHold && entry.together) return { path, ok: false, error: "changed since" };

        try {
            const resolved = resolveValuePath(path);
            if (resolved.error) return { path, ok: false, error: resolved.error };

            const { target, prop } = resolved;
            // `expect` (an undo's write): the value checked before; refused if the game changed it since, in this
            // same evaluation, so nothing can land between the check and the write.
            if (hasExpect(entry)) {
                if (!holds(target[prop], entry.expect)) {
                    return { path, ok: false, error: "changed since" };
                }
            }
            if (entry.together) olds[index] = { target, prop, old: target[prop], isNew: !(prop in target) };
            if (entry.remove) {
                if (Array.isArray(target)) return { path, ok: false, error: "Not a map" };
                delete target[prop];
                noteCharacterWrite(parsePath(path));
                return { path, ok: !(prop in target), gone: !(prop in target) };
            }
            if (entry.list) {
                if (!Array.isArray(target[prop])) return { path, ok: false, error: "Not a list" };
                fillList(target[prop], entry.value);
            } else target[prop] = entry.value && typeof entry.value === "object" ? gameValue(entry.value) : entry.value;
            noteCharacterWrite(parsePath(path));
            const { value } = readPath(path);
            // Keep a non-serializable value from failing the entire CDP response.
            JSON.stringify(value);
            return { path, ok: true, value };
        } catch (error) {
            return { path, ok: false, error: error?.message ?? String(error) };
        }
    });

    // ponytail: a kept value is told apart for plain values only; an object reads back as a copy, checked by the caller.
    const failure = (entry, result) =>
        !result.ok
            ? result.error
            : typeof entry.value !== "object" && !holds(result.value, entry.value)
              ? "Write mismatch"
              : null;
    const at = writes.findIndex((entry, index) => entry?.together && failure(entry, results[index]));
    if (at >= 0) {
        const error = failure(writes[at], results[at]);
        // Last first, so a value written twice ends as it was.
        for (let index = olds.length - 1; index >= 0; index--) {
            if (!olds[index]) continue;
            const { target, prop, old, isNew } = olds[index];
            try {
                // One that wasn't there goes again: a list keeps no empty place at its end.
                if (!isNew) target[prop] = old;
                else if (Array.isArray(target)) target.length = Math.min(target.length, Number(prop));
                else delete target[prop];
            } catch {
                // The one that failed may refuse its old value too: it still has it.
            }
            results[index] = { path: writes[index].path, ok: false, error };
        }
    }

    return {
        ok: results.every((result) => result.ok),
        results,
    };
}

/** Read an exact path relative to a root, without implicit Haxe unwrapping. */
export function readRawPath(root, path) {
    const parts = parsePath(path);
    let cur = root;

    for (const key of parts) {
        if (cur === null || cur === undefined) return undefined;
        cur = cur[key];
    }

    return cur;
}
