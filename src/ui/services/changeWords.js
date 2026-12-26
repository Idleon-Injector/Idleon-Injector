/**
 * What History says of a saved value: whose it is, what it was and is, in words and with its picture ("Chip slot 2:
 * Empty → Poker Chip"), never the save's own path or code.
 *
 * Two halves. When a value is saved, `saysOf` keeps what the page knows by then: its thing's name and picture (the
 * shared pages tell them, `tellPath`) and what its switch or pick said before and after. When History shows it, `wordsOf`
 * reads those, and for a value no page had words for, where it sits in the save says what it is.
 */

import { formatNumber } from "../utils/numberFormat.js";
import { cheatOf } from "../menu/cheatIndex.js";

/* ---- As it is saved ---- */

const told = new Map(); // path -> { name, picture, words }

/**
 * What a page shows at `path`.
 * @param {{ name: string, picture?: string, words?: Array<[*, string]> | function(*): string }} about - `picture`: "kind:name"; `words`: what a
 *   value there is called ([[0, "Locked"], [1, "Unlocked"]]), or what says it (kills, where the save counts them down)
 */
export const tellPath = (path, about) => void told.set(path, about);

const clean = (text) =>
    String(text ?? "")
        .replace(/\s+/g, " ")
        .trim();

/** What a press on `control` turns from and to, as it reads then ("Off", "On"; "Tier 1", "Tier 2"); null for any other. */
export const turnOf = (control) => {
    const choice = control?.closest?.(".press-choice");
    if (choice) {
        const nameOf = (node) => clean(node?.querySelector(".press-choice__name")?.textContent);
        const from = nameOf(choice.parentElement?.querySelector(".press-choice.is-picked"));
        return from && from !== nameOf(choice) ? [from, nameOf(choice)] : null;
    }
    if (!control?.closest?.(".toggle-switch, .row-toggle")) return null;
    const pressed = control.getAttribute("aria-checked") ?? control.getAttribute("aria-pressed");
    const on = control.querySelector?.("input")?.checked ?? (pressed === null ? null : pressed === "true");
    return on === null ? null : on ? ["On", "Off"] : ["Off", "On"];
};

/**
 * What goes into the log with a value (`says`): { name?, picture?, words? }, or undefined.
 * @param {string} path
 * @param {{ turn: [string, string] | null, before: *, after: * }} press - `turn` where this value is all the press changed
 */
export const saysOf = (path, { turn = null, before, after } = {}) => {
    const { name, picture, words = null } = told.get(path) ?? {};
    const own =
        (typeof words === "function"
            ? [before, after].filter((value) => value !== undefined).map((value) => [value, words(value)])
            : words) ??
        (turn && after !== undefined
            ? [
                  [before, turn[0]],
                  [after, turn[1]],
              ]
            : null);
    return name || own ? { ...(name && { name }), ...(picture && { picture }), ...(own && { words: own }) } : undefined;
};

/* ---- As History shows it ---- */

const EMPTY = /^(blank|none|keep|lockedinvspace|)$/i;
const isNothing = (value) => value === undefined || value === null || value === -1 || EMPTY.test(value);
const nameIn = (cheats, command) => clean(cheatOf(cheats, command)?.message?.replace(/\|/g, " "));

const itemOf = (code, { cheats }) => {
    const name = nameIn(cheats, `drop ${code}`);
    return name ? { text: name, picture: `item:${code}` } : null;
};
const mobOf = (code, { cheats }) => ({ text: nameIn(cheats, `spawn ${code}`) || "A monster", picture: `mob:${code}` });
/** The nth of a game list, by its name there: a chip, a prayer. */
const oneOf = (list, kind, word) => (value, lists) => ({
    text: clean(String(lists[list]?.[value]?.[0] ?? "").replace(/[|_]/g, " ")) || `${word} ${Number(value) + 1}`,
    picture: `${kind}:${value}`,
});
const chip = oneOf("ChipDesc", "chip", "Chip");
const prayer = oneOf("PrayerInfo", "prayer", "Prayer");
const slot = (word) => (n) => ({ name: `${word} slot ${Number(n) + 1}` });
const named = (find) => (code, lists) => {
    const { text, picture } = find(code, lists) ?? {};
    return { name: text, picture };
};

/**
 * Where the save keeps a code instead of an amount, or a thing with a name of its own: `at` its place, `thing` what sits
 * there (from the place's parts), `value` what a value there is, `list` the game list both read.
 */
const PLACES = [
    { at: /^Lab\[(?:[1-9]|1[0-2])\]\[(\d)\]$/, thing: slot("Chip"), value: chip, list: "ChipDesc" },
    { at: /^Lab\[15\]\[(\d+)\]$/, thing: named(chip), list: "ChipDesc" },
    { at: /^Prayers(?:Active)?\[(\d)\]$/, thing: slot("Prayer"), value: prayer, list: "PrayerInfo" },
    { at: /^PrayersUnlocked\[(\d+)\]$/, thing: named(prayer), list: "PrayerInfo" },
    {
        at: /^StampLevel(?:MAX)?\[([0-2])\]\[(\d+)\]$/,
        thing: (page, n, lists) => named(itemOf)(`Stamp${"ABC"[page]}${Number(n) + 1}`, lists),
    },
    {
        at: /^Statue(?:Levels|G)\[(\d+)\]/,
        thing: (n, lists) => named(itemOf)(`EquipmentStatues${Number(n) + 1}`, lists),
    },
    { at: /^(?:Cards\[0\]|KRbest)\.h\.(\w+)$/, thing: named(mobOf) },
    {
        at: /^CogOrder\[(\d+)\]$/,
        thing: () => ({ name: "Cog" }),
        value: (code) => ({ text: "A cog", picture: `cog:${String(code).replace(/^Cog/, "")}` }),
    },
    {
        at: /^Pets(?:Stored)?\[(\d+)\]$/,
        thing: slot("Mob"),
        value: (pet, lists) =>
            Array.isArray(pet) ? (isNothing(pet[0]) ? { text: "Empty" } : mobOf(pet[0], lists)) : null,
    },
];
const placeOf = (entry) => {
    for (const path of [entry.path, entry.slot ?? ""])
        for (const { at, ...place } of PLACES) {
            const parts = at.exec(path);
            if (parts) return { ...place, parts: parts.slice(1) };
        }
    return null;
};

/** The game lists the names of `entries` are in. */
export const listsFor = (entries) => [...new Set(entries.map((entry) => placeOf(entry)?.list).filter(Boolean))];

const numberText = (value) =>
    Math.abs(value) < 1e15 ? value.toLocaleString("en-US", { maximumFractionDigits: 2 }) : formatNumber(value);
/** A value on its own: an amount, On or Off, an item's name, how many a list has; null for what only the game reads. */
const plainText = (value, lists) => {
    if (isNothing(value)) return { text: "Empty" };
    if (typeof value === "number") return { text: numberText(value) };
    if (typeof value === "boolean") return { text: value ? "On" : "Off" };
    if (Array.isArray(value)) return { text: `${value.length} ${value.length === 1 ? "entry" : "entries"}` };
    if (typeof value !== "string") return null;
    if (value.trim() !== "" && Number.isFinite(Number(value))) return { text: numberText(Number(value)) };
    // A word a player reads ("Pets+"), not a code ("CogA12", "_a4b2").
    return itemOf(value, lists) ?? (/^[A-Z]?[a-z+]+( [A-Za-z+]+)*$/.test(value) ? { text: value } : null);
};

/**
 * One logged value in words: { name, picture, before, after }. `name` is its thing's, "" when nobody knows it; `before`
 * and `after` are words, null for ones only the game reads or an old value that isn't known; `picture` is the thing's
 * ("kind:name") or that of what is there now, "" for none.
 * @param {object} entry - as the server's log keeps it
 * @param {{ cheats: Array, [list: string]: Array }} lists - the cheat list (it names every item and monster) and the game
 *   lists of `listsFor`
 */
export const wordsOf = (entry, lists) => {
    const { says = {} } = entry;
    const place = placeOf(entry);
    const about = place?.thing(...place.parts, lists) ?? {};
    const wordOf = (value) => {
        const own = says.words?.find(([held]) => held === value);
        if (own) return { text: own[1] };
        return (!isNothing(value) && place?.value?.(value, lists)) || plainText(value, lists);
    };
    const after = wordOf(entry.after);
    const before = entry.hasBefore ? wordOf(entry.before) : null;
    const same = before?.text === after?.text;
    return {
        name: says.name ?? about.name ?? "",
        picture: after?.picture ?? before?.picture ?? says.picture ?? about.picture ?? "",
        before: same ? null : (before?.text ?? null),
        after: same ? null : (after?.text ?? null),
    };
};
