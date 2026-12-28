/** Shared hooks and helpers for account feature tabs. */

import van from "../../../vendor/van-1.6.0.js";
import { gga, ggaMany, matchesVerifiedValue, readCList, readComputed, readGgaMany } from "../../../services/api.js";
import { Loader } from "../../Loader.js";
import { EmptyState } from "../../EmptyState.js";
import { formatNumber, formattedStep, parseNumber } from "../../../utils/numberFormat.js";
import { toIndexedArray } from "../../../utils/index.js";
import { captureGesture, finishChange, keepUnsure, startChange, withAction } from "../../../services/changeLog.js";

const { div } = van.tags;

/** Unwrap a plain value, van.state, or zero-arg function. */
export const resolveValue = (valueOrState) => {
    if (typeof valueOrState === "function") return valueOrState();
    if (valueOrState && typeof valueOrState === "object" && "val" in valueOrState) return valueOrState.val;
    return valueOrState;
};

/** Normalize nullable/single/array content into an array of renderable nodes. */
export const toNodes = (content) => {
    if (content === null || content === undefined) return [];
    return Array.isArray(content) ? content : [content];
};

export const joinClasses = (...parts) => parts.filter(Boolean).join(" ");

/** Reuse a keyed van.state instance across refreshes. */
export const getOrCreateState = (map, key, initial = 0) => {
    if (!map.has(key)) map.set(key, van.state(initial));
    return map.get(key);
};

/** Create a lazy indexed van.state getter for sparse numeric/list indexes. */
export const createIndexedStateGetter = (initial = 0) => {
    const states = [];
    return (index) => {
        if (!states[index]) states[index] = van.state(typeof initial === "function" ? initial(index) : initial);
        return states[index];
    };
};

// Nodes a build returned: one that a later build returns again (a box every build keeps) stays the first one's, or it would
// keep all the builds alive.
const madeBefore = new WeakSet();

/**
 * Build nodes outside a binding (after a read, in a click) so that what they follow ends with them. VanJS keeps a derive
 * made outside a binding for good, and each `class: () => ...` is one: every list built again would leave the old rows
 * following the page's states for as long as the menu runs.
 *
 * @param {() => *} build returns the nodes; what it reads itself never builds them again
 * @returns {Node[]}
 */
export const buildNodes = (build) => {
    let nodes = null;
    let own = [];
    let failed = null;
    // VanJS asks a derive's node only whether it's connected: this one is while any node first made here is.
    const owner = {
        nodeType: 1,
        get isConnected() {
            return own.some((node) => node.isConnected);
        },
    };
    van.hydrate({ replaceWith() {} }, () => {
        van.derive(() => {
            if (nodes) return;
            nodes = [];
            try {
                nodes = toNodes(build());
                own = nodes.filter((node) => node?.nodeType && !madeBefore.has(node));
                own.forEach((node) => madeBefore.add(node));
            } catch (error) {
                failed = { error }; // VanJS would only log it; the page says why its list didn't load
            }
        });
        return owner;
    });
    if (failed) throw failed.error;
    return nodes;
};

/** Rebuild a static row container only when the caller-provided signature changes. */
export const createStaticRowReconciler = (container) => {
    let currentSignature = null;

    return (signature, rows) => {
        if (signature === currentSignature) return false;

        currentSignature = signature;
        container.replaceChildren(...(typeof rows === "function" ? buildNodes(rows) : toNodes(rows)));
        return true;
    };
};

/** Coerce a value to a finite number, or return `fallback` for NaN/Infinity. */
export const toNum = (value, fallback = 0) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
};

/** Unwrap Idleon-style wrapper objects that store payload in `.h`. */
export const unwrapH = (value) => (value && typeof value === "object" && "h" in value ? value.h : value);

/**
 * Safely coerce a value to a finite integer with configurable behavior.
 * - Default: round to nearest integer.
 * - mode: "floor" for floor behavior.
 * - min: clamp lower bound (e.g. 0 for non-negative ints).
 *
 * Backward compatible call style is supported:
 *   toInt(value, fallbackNumber)
 */
export const toInt = (value, opts = 0) => {
    const hasConfig = opts !== null && typeof opts === "object" && !Array.isArray(opts);
    const fallback = hasConfig ? (opts.fallback ?? 0) : opts;
    const mode = hasConfig ? (opts.mode ?? "round") : "round";
    const min = hasConfig ? (opts.min ?? -Infinity) : -Infinity;

    const n = toNum(value, toNum(fallback, 0));
    const asInt = mode === "floor" ? Math.floor(n) : Math.round(n);
    return Math.max(min, asInt);
};

/**
 * Normalize raw NumberInput text into a finite numeric value.
 * Supports formatted strings (e.g. "1.2M", "12,345"), float/int output,
 * optional clamping (or, with `strict`, an Error naming the bound), and a nullable fallback for invalid input.
 */
export const resolveNumberInput = (
    raw,
    { formatted = false, float = false, min = -Infinity, max = Infinity, fallback = null, strict = false } = {}
) => {
    if (typeof raw === "string" && raw.trim() === "") return fallback;

    let next = null;

    if (formatted) {
        next = parseNumber(String(raw));
    }

    if (next === null) {
        const coerced = Number(raw);
        if (!Number.isFinite(coerced)) return fallback;
        next = coerced;
    }

    const normalized = float ? next : Math.round(next);
    // strict: a typed value out of range is refused with the reason instead of clamped.
    if (strict && normalized > max) throw new Error(`max ${formatNumber(max)}`);
    if (strict && normalized < min) throw new Error(`min ${formatNumber(min)}`);
    return Math.max(min, Math.min(max, normalized));
};

/**
 * Whether a number is refused for being over `limit`, the most the save can take (none when not given). One the game holds
 * above it already may still come down, also to a number that is above it too.
 */
export const isOverLimit = (value, limit, held) => value > (limit ?? Infinity) && !(value < Number(held));

// Coral Kid multiplies class EXP by up to 1.2 for every god past 10: 1e78 at 1000, and Infinity in the save past 3,900.
// Divinity and the Tome both write the count.
export const GODS_LIMIT = 1000;
// The most any of Orion's numbers takes but Feather Restart's (1-orion.js). His page and the Tome both write the Mega Resets.
export const ORION_LIMIT = 1e15;

export const resolveFormattedIntInput = (raw, fallback = null, { min = 0, max = Infinity } = {}) =>
    resolveNumberInput(raw, {
        formatted: true,
        min,
        max,
        fallback,
    });

/** Increment or decrement formatted integer input text by the least significant displayed digit. */
export const adjustFormattedIntInput = (raw, delta, fallback = 0, { min = 0, max = Infinity } = {}) => {
    const base = resolveFormattedIntInput(raw, fallback, { min, max });
    const current = base ?? fallback ?? min;
    return Math.max(min, Math.min(max, current + delta * formattedStep(current)));
};

export const largeFormatter = (raw) => {
    const n = parseNumber(String(raw));
    return n !== null ? formatNumber(n) : String(raw);
};

export const largeParser = (display) => {
    const n = parseNumber(display);
    return n !== null ? String(n) : null;
};

export const cleanName = (raw, fallback = "", { stripMarker = false } = {}) => {
    const base = String(raw ?? fallback);
    const normalized = stripMarker ? base.replace(/製.*$/, "") : base;
    // "Knockout!_(#)": the game puts a number of its own there.
    return normalized
        .replace(/_?\(#\)/g, "")
        .replace(/[|_]/g, " ")
        .trim();
};

export const cleanNameEffect = (raw, fallback = "") =>
    cleanName(
        String(raw ?? fallback)
            .replace(/^\+\{[%\s]*/, "")
            .replace(/\}x[|_\s]*/g, "")
            .replace(/[@$_^{}]/g, " ")
            .replace(/\s+/g, " "),
        fallback
    );

/**
 * A name the game writes in capitals (ROID_RAGIN) in normal case ("Roid Ragin"), keeping EXP, XP, AFK and a numbered tier's
 * Roman numeral (SPROUTLUCK_III: "Sproutluck III") as the game writes them.
 */
export const normalCase = (text) =>
    cleanName(text)
        .toLowerCase()
        .replace(/(^|\s)\S/g, (start) => start.toUpperCase())
        .replace(/\b(Exp|Xp|Afk)\b/g, (short) => short.toUpperCase())
        .replace(/\s(Ii|Iii|Iv|Vi|Vii|Viii|Ix)$/, (numeral) => numeral.toUpperCase());

/** What wearing an item gives, as the game names it: "%_DROP_RATE" and 2 is "+2% Drop Rate". */
export const itemBonusText = ({ key, value }) => {
    const name = String(key).replace(/^%_?/, "").replace("FISHIN_EFFICINCY", "FISHING_EFFICIENCY");
    return `+${value}${String(key).startsWith("%") ? "%" : ""} ${normalCase(name)}`;
};

// The number's place in a game description: "+{", "{%", "+{%", "-{%", "}x".
const BONUS_NUMBER = /[+-]?\{%?\}?%?/g;

/**
 * A bonus in the game's own words, from its description ("+{%_Mining_EXP_gain.", "Boosts_base_STR_by_+{"): the
 * number's place goes, since the game works the number out with many multipliers, and only the sentence holding it
 * shows (the others are the game's jokes, before it or after it). A short bonus whose number leads or ends it as a
 * percent ends in "%": "Mining EXP gain %", "Boosts base STR".
 *
 * `number`: the one the game writes there, for a bonus that is always the same (a lab chip's): "+20% Mining EXP gain".
 */
export const bonusText = (template = "", number = null) => {
    const sentences = String(template ?? "")
        .replace(/_/g, " ")
        .trim()
        .split(/(?<=[.!?:])\s+/);
    const said = (sentences.find((sentence) => /[{}]/.test(sentence)) ?? sentences[0])
        // The Upgrade Vault's Drop Rate goes on "also known by the IdleOn community as DR".
        .replace(/,? also known (?:by|as)\b.*$/i, "");
    if (number !== null) {
        const filled = said.replace(/[{}]/, number).replace(/\s+/g, " ").trim().replace(/[.:]$/, "");
        return filled.charAt(0).toUpperCase() + filled.slice(1);
    }
    // A multiplier half written before its place ("gives 1.{x more", "by +0.{x more") is one whole number that goes.
    const raw = said.replace(/[+-]?\d+\.[{}]x\b/g, "}x");
    // A multiplier ("}x_Sushi_Bucks") leads with the number's closing mark.
    const lead = /^(?:[+-]?\{%?\}?%?|\}x)/;
    const tail = /(?:\s+by)?\s*[+-]?\{%?\}?%?\s*$/i;
    const percent = (raw.match(lead) ?? raw.match(tail) ?? [""])[0].includes("%");
    const words = raw
        .replace(lead, "")
        .replace(tail, "")
        // A number in the middle goes with its "by" or "to" ("chance by +{% per rank": "chance per rank"), and a
        // multiplier's mark with it ("costs }x less": "costs less").
        .replace(/\s+(?:by|(?:up\s+)?to)\s+(?=[+-]?\{|\}x)/gi, " ")
        .replace(/[}>]x\b/g, "")
        .replace(BONUS_NUMBER, "")
        // A second number's mark ("up to } monsters", "+$ Scurge EXP", "a unique ^x Fuel Cap bonus") goes the same way.
        .replace(/\+?[$^{}](?:x\b)?|\+?\||@/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .split(/(?<=[.!?:])\s/)[0]
        .replace(/,?\s+(?:by|(?:up\s+)?to)\s*[+-]?\s*(?=[.,!]|$)/g, "")
        .replace(/\s+([.,!?])/g, "$1")
        .replace(/[.:]$/, "")
        // "Also, boosts Megacrop growth chance": the sentence before it isn't shown.
        .replace(/^also,?\s+/i, "");
    const text = words.charAt(0).toUpperCase() + words.slice(1);
    return percent && text && text.split(" ").length <= 5 ? `${text.replace(/!$/, "")} %` : text;
};

/** The sentences of a game description, its "Lv." kept in one piece. */
export const sentencesOf = (raw) =>
    String(raw ?? "")
        .replace(/_/g, " ")
        .replace(/\bLv\./g, "LV")
        .replace(/\s+/g, " ")
        .trim()
        .split(/(?<=[.!?])\s+/)
        .filter(Boolean);

/** An upgrade's max, null where the game writes a placeholder for none (9,999, 99,999): its level then shows alone. */
export const realMax = (raw) => {
    const max = toInt(raw, { min: 0 });
    return max > 998 ? null : max;
};

/**
 * Read GGA levels plus a definition table and map both by index.
 *
 * @param {{levelsPath: string, definitionsPath?: string, readDefinitions?: function, selectLevels?: function, selectDefinitions?: function, mapEntry: function}} opts
 * @returns {Promise<Array>}
 */
export const readLevelDefinitions = async ({
    levelsPath,
    definitionsPath = null,
    readDefinitions = () => readCList(definitionsPath),
    selectLevels = (_, levels) => levels,
    selectDefinitions = (_, definitions) => definitions,
    mapEntry,
}) => {
    const [rawLevels, rawDefinitions] = await Promise.all([gga(levelsPath), readDefinitions()]);
    const indexedRawLevels = toIndexedArray(rawLevels ?? []);
    const indexedRawDefinitions = toIndexedArray(rawDefinitions ?? []);
    const levels = toIndexedArray(selectLevels(rawLevels, indexedRawLevels) ?? []);

    return toIndexedArray(selectDefinitions(rawDefinitions, indexedRawDefinitions) ?? [])
        .map((rawDefinition, index) =>
            mapEntry({
                index,
                rawDefinition,
                definition: toIndexedArray(rawDefinition ?? []),
                rawLevel: levels[index],
                levels,
            })
        )
        .filter(Boolean);
};

/**
 * A game list as the menu search's lines (definePage's `lines`): `line(entry, index, raw)` gives its [name, bonus], or
 * nothing.
 */
export const linesOf = (raw, line) =>
    toIndexedArray(raw ?? [])
        .map((entry, index) => line(toIndexedArray(entry ?? []), index, entry))
        .filter((found) => found?.[0]);

// ponytail: the game numbers a kind's items from 1 without saying how many; 400 is over twice the longest run (hats).
/** The ids a kind of item can have ("EquipmentHats1", ...), for a read that skips those the game doesn't know. */
export const itemKeys = (kind) => Array.from({ length: 400 }, (_, n) => `${kind}${n + 1}`);

export const sortPrefixedNumericCodes = (a, b) => {
    const keyDelta = a.charCodeAt(0) - b.charCodeAt(0);
    if (keyDelta !== 0) return keyDelta;
    return Number(a.slice(1)) - Number(b.slice(1));
};

export const renderAccountLoading = () => div({ class: "account-loader" }, Loader());

export const renderAccountError = (message) => EmptyState({ failed: true, title: "LOAD FAILED", subtitle: message });

/**
 * Write a value through gga (or a compatible writer) and fail if verification
 * reports a mismatch. A value that lands goes in the change log (History, Undo).
 * With `character`, the game writes it only while that character is in play (as writeManyVerified, so a lost answer
 * isn't read back: a read can't tell whose value it is).
 * A game write whose answer failed reads the value again (`readBack`, on by default): one the game holds counts as
 * landed; otherwise, or unread, the write's own error stands. A custom writer reads nothing back:
 * the page's own writeVerified inside it does.
 * With `still` ([{ path, value, undo }], what the page shows of the thing it edits, such as the cog in a spot), the game
 * writes only while it still holds all of that, checked as it writes; otherwise nothing is written and the error has
 * `changedSince`. Those marked `undo` are logged with the save, so its Undo checks them too.
 * `undoUnless` ([{ path, value, reason }]) is for a thing only one place may hold: the save's Undo is refused with that
 * `reason` once another place holds that value. `says`: what History says of it (changeWords' tellPath); `thing`: the id of
 * its thing on a press page, where that isn't the one pressed.
 */
export const writeVerified = (
    path,
    value,
    { write = gga, character, still = null, undoUnless = null, readBack = write === gga, says, thing } = {}
) => {
    if (character !== undefined)
        return writeManyVerified([{ path, value, says, thing }], { character }).then(() => value);
    // Claimed now, while the caller's code runs, so the save joins the user action that made it. A custom writer
    // (a row handing the write to its page) saves through writeVerified itself, so only the game write logs.
    const change = write === gga ? startChange([path], [value], [{ says, thing }]) : null;
    return (async () => {
        const logged = change && (await change);
        if (logged) {
            const checks = still?.filter((entry) => entry.undo && entry.path !== path);
            if (checks?.length)
                logged.entries[0].still = checks.map((entry) => ({ path: entry.path, value: entry.value }));
            if (undoUnless?.length) logged.entries[0].unless = undoUnless;
        }
        let ok;
        let inLog = Boolean(logged);
        try {
            ok = await (still
                ? writeWhile(still, path, value, logged)
                : logged
                  ? gga(path, value, { change: logged })
                  : write(path, value));
        } catch (error) {
            const now = readBack && !error.changedSince ? await gga(path).catch(() => undefined) : undefined;
            if (now === undefined || !matchesVerifiedValue(value, now)) {
                if (inLog && error.unsure) keepUnsure(logged, error);
                else if (inLog) finishChange(logged, 0);
                throw error;
            }
            // The game holds it. A write that surely didn't land isn't what put it there, so it isn't in the log.
            ok = true;
            inLog = inLog && error.unsure === true;
        }
        if (inLog) finishChange(logged, ok ? 1 : 0);
        if (!ok) throw new Error(`Write mismatch at ${path}`);
        countSave(path);
        return value;
    })().catch((error) => {
        countFail(path);
        throw error;
    });
};

/** One game write that lands only while the game still holds every `still` entry (see writeVerified). */
const writeWhile = async (still, path, value, change) => {
    const own = still.find((entry) => entry.path === path);
    const writes = [...stillWrites(still.filter((entry) => entry !== own)), { path, value, together: true }];
    if (own) writes[writes.length - 1].expect = own.value;
    const { results } = await ggaMany(writes, { change });
    if (results.some((result) => result.error === "changed since"))
        throw Object.assign(new Error("changed since"), { changedSince: true });
    const { ok, error } = results[results.length - 1];
    if (!ok && error !== "Write mismatch") throw new Error(error);
    return ok;
};

/**
 * Checks for a batch of `together` writes: each entry as a write of what the game must still hold, which changes
 * nothing. A null is left out: it may stand for a NaN, which JSON can't say.
 */
export const stillWrites = (still) =>
    still
        .filter(({ value }) => value !== null && value !== undefined)
        .map(({ path, value }) => ({ path, value, expect: value, together: true }));

const normalizeGgaPath = (path) => String(path ?? "").replace(/^gga\./, "");

// How many saves landed at each path, and how many failed: a bulk set sees a row saved while it ran, even back to the
// value it had. A failed save may still have changed the game (it kept another value), so its row shows what the game
// holds after it. ponytail: one count per path ever written, kept for the session.
const savesByPath = new Map();
const failsByPath = new Map();
const countIn = (counts, path) => {
    const key = normalizeGgaPath(path);
    counts.set(key, (counts.get(key) ?? 0) + 1);
};
const countSave = (path) => countIn(savesByPath, path);
const countFail = (path) => countIn(failsByPath, path);
const savesOf = (path) => savesByPath.get(normalizeGgaPath(path)) ?? 0;
const failsOf = (path) => failsByPath.get(normalizeGgaPath(path)) ?? 0;

/**
 * What a page says when the game has another character in play than the one it shows, so it refuses the save. Every
 * page says these words; the game's own refusal (characterInPlay in src/cheats) says the same, pinned by a test.
 */
export const CHARACTER_CHANGED = "Character changed. Refresh.";

/**
 * What a page says when no character is in play, such as at character select: there the per-character values are
 * placeholders the game drops on PLAY, so a page shows this instead of them and refuses the save. Every page says
 * these words; the game's own refusal (characterInPlay in src/cheats) says the same, pinned by a test.
 */
export const NO_CHARACTER = "No character in play.";

/**
 * The character in play, by the game's own check (characterInPlay). Rejects with NO_CHARACTER when none is, and with
 * CHARACTER_CHANGED when `expected` (the one the page shows) is no longer the one in play.
 * @param {string} [expected]
 * @returns {Promise<string>}
 */
export const readCharacterInPlay = (expected) =>
    readComputed("player", "inPlay", expected === undefined ? [] : [expected]);

/**
 * Write many GGA paths and throw a consistent error for the first failed write.
 * Failed writes expose the original batch response on `error.results`.
 * The values that land go in the change log as one action, unless `log` is false; an Undo's own writes (`undo`, see ggaMany) take theirs back.
 * `character`, the one the writes were planned for: when another one is in play by the time the game writes, nothing
 * is written and it rejects saying who is in play.
 * `after`: the steps that belong to this change, which the injector does once the values landed, so they are done also
 * when the page's connection goes: `cheat`, its stat update, and `then`, a computed read ({ namespace, name, args }) that
 * works out further writes from the new stats (an array, or `{ writes }`); those join the action, and the stat update runs
 * again. The result's `after`, or that of an error with `results`, says how it went (see ggaMany). An Undo of the action
 * runs its stat update by itself.
 * A lost answer is asked for again (sendWrite). When nobody knows, the error is `unsure`: the values stay in the
 * change log, and the page reads the game again.
 *
 * @param {Array<{ path: string, value: any, says?: object, thing?: string }>} writes - what History says of one: `says`
 *   (tellPath's `about`), `thing` (the id of the press page's thing it is about); `still` ([{ path, value }]): what its
 *   Undo checks first
 * @param {{ log?: boolean, undo?: object, clear?: string[], after?: object, character?: string }} [options]
 * @returns {Promise<any>}
 */
export const writeManyVerified = (writes, { log = true, undo, clear, after, character } = {}) => {
    if (!writes.length) return Promise.resolve({ ok: true, results: [] });
    const change =
        undo || !log
            ? null
            : startChange(
                  writes.map((entry) => entry.path),
                  writes.map((entry) => entry.value),
                  writes
              );
    return writeManyLogged(writes, change, { character, undo, clear, after });
};

const writeManyLogged = async (writes, change, options) => {
    const logged = change && (await change);
    logged?.entries.forEach((entry, i) => {
        // A `together` write is logged as one, so its Undo puts all of it back or none.
        if (writes[i].together) entry.together = true;
        // A clock that runs on by itself (a plant's growth): its Undo doesn't ask that it stood still, only that it went up.
        if (writes[i].runs) entry.runs = true;
        // What the game must still hold for its Undo (see writeVerified's `still`).
        if (writes[i].still) entry.still = writes[i].still;
        // Nothing there yet and nothing counts as `missing` (a card from a later update as 0): Undo puts that back.
        if (entry.absent && writes[i].missing !== undefined)
            Object.assign(entry, { hasBefore: true, before: writes[i].missing });
    });
    const result = await ggaMany(writes, { ...options, change: logged }).catch((error) => {
        writes.forEach((entry) => countFail(entry.path));
        if (logged && error.unsure) keepUnsure(logged, error);
        else if (logged) finishChange(logged, 0);
        throw error;
    });
    result.results.forEach((entry, i) => (entry.ok ? countSave : countFail)(writes[i].path));
    if (logged) finishChange(logged, result.results.filter((entry) => entry.ok).length + (result.after?.saved ?? 0));
    const failed = result.results.find((entry) => !entry.ok);
    if (!failed) return result;

    const failedPath = normalizeGgaPath(failed.path);
    const failedWrite = writes.find((entry) => normalizeGgaPath(entry.path) === failedPath);
    const expected = failedWrite?.value ?? "unknown";

    // An entry that never reached its slot keeps its own reason; only a value the game didn't keep is a mismatch.
    const error = new Error(
        failed.error === "Write mismatch" ? `Write mismatch at ${failedPath}: expected ${expected}` : failed.error
    );
    throw Object.assign(error, { results: result.results, after: result.after });
};

/**
 * A failed save after which the page couldn't read the game either: why, and once that it may have saved, unless it
 * surely never got there.
 */
export const mayHaveSaved = (error) => {
    const why = error.noAnswer ? "Couldn't save." : error.message.replace(/\.?$/, ".");
    return Object.assign(new Error(`${why}${error.unsure || error.noAnswer ? "" : " It may have saved."} Refresh.`), {
        unsure: error.unsure,
        action: error.action,
    });
};

const toWriteEntries = (writeOrWrites) => {
    if (writeOrWrites === null || writeOrWrites === undefined) return [];
    return Array.isArray(writeOrWrites) ? writeOrWrites.filter(Boolean) : [writeOrWrites];
};

// The press page's thing an entry is about, for History (its tile's id).
const idOf = (entry) => {
    const all = [entry, ...Object.values(entry ?? {})]; // a plan's entry holds its line or its thing
    const withId = all.find((each) => (each?.id ?? "") !== ""); // a row's node has the id ""
    return withId?.id ?? entry?.key ?? all.find((each) => each?.index !== undefined)?.index;
};
// One of a thing's several fields ("Power · Speed"), a field alone, a row that says its own name, or the entry's own.
const fieldNameOf = (entry) => {
    const { thing, label, row, name: own } = entry?.line ?? entry ?? {};
    const name =
        typeof label === "string"
            ? [thing?.name, label].filter(Boolean).join(" · ")
            : (row?.getAttribute?.("data-change-label") ?? own);
    return typeof name === "string" && name ? { says: { name } } : null;
};

/**
 * Shared bulk setter for account rows that write target values then update local state.
 *
 * @param {object} opts
 * @param {Array|function} opts.entries
 * @param {function} opts.getTargetValue
 * @param {function} opts.getValueState
 * @param {function} [opts.getPath]
 * @param {function} [opts.getWrites]
 * @param {function} [opts.shouldWrite]
 * @param {function} [opts.applyLocal]
 * @param {string} [opts.character] - when set, the game writes only while this character is in play
 * @param {function} [opts.shownCharacter] - the character the page's rows show now, for rows every character shares:
 *   once it isn't `character` (a Refresh read another meanwhile), the rows are that one's and keep what it read
 * @returns {Promise<void>}
 */
export const runBulkSet = async ({
    character,
    shownCharacter = null,
    entries,
    getTargetValue,
    getValueState,
    getPath = null,
    getWrites = null,
    shouldWrite = ({ currentValue, targetValue }) => Number(currentValue ?? 0) !== targetValue,
    applyLocal = null,
}) => {
    const resolvedEntries = typeof entries === "function" ? entries() : (entries ?? []);
    // Only the entries written take the target afterwards: a skipped row saved meanwhile keeps what it saved.
    // Each written row's value and paths as the writes start: a row saved since (its save may have landed after these
    // writes, even back to the value it had) or whose value changed keeps what it shows.
    const targets = new Map();
    const writes = [];

    resolvedEntries.forEach((entry, index) => {
        const targetValue = getTargetValue(entry, index);
        const valueState = getValueState(entry, index);
        const currentValue = resolveValue(valueState);

        if (typeof getWrites === "function") {
            const entryWrites = toWriteEntries(getWrites({ entry, index, currentValue, targetValue, valueState }));
            if (entryWrites.length)
                targets.set(index, {
                    targetValue,
                    before: resolveValue(valueState),
                    paths: entryWrites.map((write) => write.path),
                });
            writes.push(...entryWrites.map((write) => ({ thing: idOf(entry), ...fieldNameOf(entry), ...write })));
            return;
        }

        if (!shouldWrite({ entry, index, currentValue, targetValue, valueState })) return;
        const path = getPath(entry, index, targetValue);
        targets.set(index, { targetValue, before: resolveValue(valueState), paths: [path] });
        writes.push({ path, value: targetValue, thing: idOf(entry), ...fieldNameOf(entry) });
    });

    targets.forEach((target) => {
        target.saves = target.paths.map(savesOf);
        target.fails = target.paths.map(failsOf);
    });
    const sameValue = (index, before) => Object.is(resolveValue(getValueState(resolvedEntries[index], index)), before);
    const show = (index, value) => {
        const entry = resolvedEntries[index];
        if (typeof applyLocal === "function") applyLocal(entry, index, value);
        else getValueState(entry, index).val = value;
    };
    try {
        await writeManyVerified(writes, { character });
    } catch (error) {
        // Some writes landed (the batch has results): every row only this bulk wrote shows what the game holds now,
        // landed or not; unread, it keeps what it shows. So too when nobody knows what landed. A batch that never
        // reached the game wrote nothing.
        if (error.results || error.unsure) {
            // Only this bulk wrote it, and its value is as the bulk found it; checked again after the read, so a row
            // saved while the read ran keeps what its own save shows.
            const ownOnly = ([index, { before, paths, saves, fails }]) =>
                sameValue(index, before) &&
                paths.every((path, i) => savesOf(path) + failsOf(path) === saves[i] + fails[i] + 1);
            const own = [...targets].filter(ownOnly);
            const reads = own.length ? await readGgaMany(own.map(([, { paths }]) => paths[0])).catch(() => []) : [];
            if (!shownCharacter || shownCharacter() === character)
                own.forEach((target, i) => {
                    if (reads[i]?.ok && ownOnly(target)) show(target[0], reads[i].value);
                });
        }
        throw error;
    }
    if (shownCharacter && shownCharacter() !== character) return;

    // A row saved since (each path once more is this bulk's own save) or changed keeps what it shows.
    const untouched = ([index, { before, paths, saves }]) =>
        paths.every((path, i) => savesOf(path) === saves[i] + 1) && sameValue(index, before);
    // A row whose own save failed meanwhile shows what the game holds, read from its first path (the one that takes the
    // row's value); unread, it keeps what it shows, as neither value is sure.
    const kept = [...targets].filter(untouched);

    const failed = kept.filter(([, { paths, fails }]) => paths.some((path, i) => failsOf(path) !== fails[i]));
    const reads = failed.length ? await readGgaMany(failed.map(([, { paths }]) => paths[0])).catch(() => []) : [];
    const readOf = new Map(failed.map(([index], i) => [index, reads[i] ?? { ok: false }]));
    if (failed.length && shownCharacter && shownCharacter() !== character) return;

    kept.forEach((target) => {
        const [index, { targetValue }] = target;
        const read = readOf.get(index);
        if ((read && !read.ok) || !untouched(target)) return;
        show(index, read ? read.value : targetValue);
    });
};

/**
 * Runs a page's writes one after another: a write asked for while another runs waits its turn instead of being
 * dropped, so a switch flipped on one row while another row saves still saves. Each task reads the game again
 * when its turn comes.
 *
 * `busy()` (reactive) is true while a write is queued or running. A page passes it to `useAccountLoad({ busy })`, so a
 * reload waits and reads after them (#470).
 */
export const oneAtATime = () => {
    let last = Promise.resolve();
    const waiting = van.state(0);
    const inTurn = (task) => {
        // The write is named after, and offers Undo beside, the control that asked for it, even when it waits.
        const inGesture = captureGesture();
        const run = () => inGesture(task);
        waiting.val++;
        const next = last.then(run, run);
        last = next.catch(() => {}).then(() => waiting.val--);
        return next;
    };
    inTurn.busy = () => waiting.val > 0;
    return inTurn;
};

/**
 * The newest useWriteStatus run to start or fail: `{ run, anchor, action, reason }`, the run itself (an object of its
 * own), the control that ran it, its action's id and, once it failed, why (null while it runs). A tray says its own tool's reason until that tool's
 * next try (ToolsTray).
 */
export const lastRun = van.state(null);

/**
 * Hook that wraps an async write operation with status tracking and automatic
 * status-clear timers.
 *
 * `run()` accepts per-call status labels and success/error callbacks.
 * `clearStatus()` cancels pending auto-clear timers for teardown paths that keep
 * long-lived row state outside the active pane.
 */
export const useWriteStatus = ({ successMs = 1200, errorMs = 1200 } = {}) => {
    const status = van.state(null);
    // How each run ended and which button press started it (`pressedBy`, set by ActionButton): a press says its own
    // run's result, though the colour cleared already or another press's run ended first.
    status.ended = [];
    let clearTimer = null;

    const clearStatus = () => {
        if (clearTimer) {
            clearTimeout(clearTimer);
            clearTimer = null;
        }
        status.val = null;
    };

    const scheduleClear = (ms) => {
        if (clearTimer) clearTimeout(clearTimer);
        clearTimer = setTimeout(() => {
            status.val = null;
            clearTimer = null;
        }, ms);
    };

    // Everything one run saves is one action (Undo all puts it back together).
    const run = (task, options) => withAction({}, (action) => runTracked(task, options, action));

    const runTracked = async (
        task,
        {
            loadingState = "loading",
            successState = "success",
            errorState = "error",
            onSuccess = null,
            onError = null,
        } = {},
        { id: action, anchor = null }
    ) => {
        if (clearTimer) {
            clearTimeout(clearTimer);
            clearTimer = null;
        }

        status.val = loadingState;
        const thisRun = {};
        lastRun.val = { run: thisRun, anchor, action, reason: null };
        // A press's announcement (ActionButton) tells its own run from an earlier one's result by this count.
        const id = (status.runs = (status.runs ?? 0) + 1);
        const by = status.pressedBy;
        const end = (outcome, reason = null) =>
            (status.ended = [...status.ended, { id, by, outcome, reason }].slice(-10));

        try {
            const result = await task();
            if (result?.cancelled) {
                end("cancelled");
                // A run started since says how it went (or still runs): a cancelled older one leaves its status.
                if (id === status.runs) status.val = null;
                return { ok: false, cancelled: true, result };
            }
            // Done only once onSuccess finished: if it throws, the run failed and is said so, not done as well.
            if (typeof onSuccess === "function") onSuccess(result);
            end("success");
            // A run started since says how it went (or still runs): an older one's result leaves the status to it.
            if (id !== status.runs) return { ok: true, result };
            status.val = successState;
            if (successMs > 0) scheduleClear(successMs);
            return { ok: true, result };
        } catch (error) {
            const reason = error?.message || "Couldn't save. Try again.";
            end("error", reason);
            lastRun.val = { run: thisRun, anchor, action, reason };
            if (id === status.runs) status.val = errorState;
            if (typeof onError === "function") onError(error);
            if (errorMs > 0 && id === status.runs) scheduleClear(errorMs);
            return { ok: false, error };
        }
    };

    return { status, run, clearStatus };
};
