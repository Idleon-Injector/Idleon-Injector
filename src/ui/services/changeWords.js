/**
 * What History says of a saved value: whose it is, what it was and is, in words and with its picture ("Chip slot 2:
 * Empty → Poker Chip"), never the save's own path or code.
 *
 * Two halves. When a value is saved, `saysOf` keeps what the page knows by then: its thing's name and picture (a press
 * page's own, `tellThings`, or `tellPath`) and what its switch or pick said before and after. When History shows it,
 * `lineOf` makes one line of all a press changed, and `wordsOf` reads each value's; for one no page had words for, where it
 * sits in the save says what it is.
 */

import { formatNumber } from "../utils/numberFormat.js";
import { cheatOf } from "../menu/cheatIndex.js";

/* ---- As it is saved ---- */

const told = new Map(); // path -> what a page said of it
const pages = new WeakMap(); // a press page's right side, or its list -> { open, of }

/**
 * What a page shows at `path`. A write can say the same of itself (`says`, writeManyVerified), which goes first.
 * @param {{ name?: string, picture?: string, words?: Array<[*, string]>, word?: (value: *) => string, beside?: boolean }} about
 *   `picture`: "kind:name"; `words`: what a value there is called ([[0, "Locked"], [1, "Unlocked"]]); `word`: the same as a
 *   function, where the game keeps something else than the page shows (kills left for kills); `beside`: only goes along
 *   with another value of the save (the EXP under a level): History leaves it out, Undo puts it back
 */
export const tellPath = (path, about) => void told.set(path, about);

/**
 * The things of a press page by the node they are pressed or changed in: `open()` the pressed one, `of(id)` any, each
 * { name, picture } or null.
 */
export const tellThings = (node, things) => void pages.set(node, things);
export const thingsAt = (node) => {
    for (let at = node; at; at = at.parentNode) if (pages.has(at)) return pages.get(at);
    return null;
};

const clean = (text) =>
    String(text ?? "")
        .replace(/\s+/g, " ")
        .trim();

const OPTION = ".pick-in-place__option";
/** The option of a list that opens in place (PickInPlace) that `node` is in: { name, pick }, its own words and the list's. */
export const optionAt = (node) => {
    // Enter in the list's search field picks the first one.
    const field = node?.closest?.(".pick-in-place__search");
    const option = field
        ? field.closest(".pick-in-place")?.querySelector(`${OPTION}:not(:disabled)`)
        : node?.closest?.(OPTION);
    if (!option) return null;
    const list = option.closest('[role="listbox"]');
    return { name: wordsOn(option), pick: clean(list?.getAttribute("aria-label")), list };
};
// Only what an option is called: its picture and its quiet line ("1B") say something else.
const wordsOn = (option) => clean(option?.getAttribute("data-label") ?? option?.textContent);

/**
 * What a press on `control` turns from and to, as it reads then ("Off", "On"; "Tier 1", "Tier 2"); null for any other.
 * `key`: the one that moves a step picker.
 */
export const turnOf = (control, key = "") => {
    const option = optionAt(control);
    if (option) {
        const from = wordsOn(option.list?.querySelector(`${OPTION}.is-picked`));
        return from && from !== option.name ? [from, option.name] : null;
    }
    const choice = control?.closest?.(".press-choice");
    if (choice) {
        if (choice.closest("[data-each]")) return onOff(choice.getAttribute("aria-pressed") === "true");
        // In full where the label is short: "Tier 1, 45 cards" for "1".
        const nameOf = (node) =>
            clean(
                node?.getAttribute?.("aria-label")?.split(",")[0] ??
                    node?.querySelector(".press-choice__name")?.textContent
            );
        const from = nameOf(choice.parentElement?.querySelector(".press-choice.is-picked"));
        return from && from !== nameOf(choice) ? [from, nameOf(choice)] : null;
    }
    const picker = control?.closest?.(".step-picker");
    if (picker) {
        const steps = [...picker.querySelectorAll(".step-picker__step")];
        const at = steps.findIndex((step) => step.matches(".is-picked"));
        const pressed = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: steps.length - 1 }[key];
        const [from, to] = [steps[at], steps[pressed ?? steps.findIndex((step) => step.contains(control))]].map(
            (step) => clean(step?.getAttribute("aria-label") ?? step?.textContent)
        );
        return from && to && from !== to ? [from, to] : null;
    }
    if (!control?.closest?.(".toggle-switch, .row-toggle")) return null;
    const pressed = control.getAttribute("aria-checked") ?? control.getAttribute("aria-pressed");
    const on = control.querySelector?.("input")?.checked ?? (pressed === null ? null : pressed === "true");
    return on === null ? null : onOff(on);
};
const onOff = (on) => (on ? ["On", "Off"] : ["Off", "On"]);

// What a value is known by in `words`: itself, or a short mark of a list, which the log keeps no copy of.
const markOf = (value) => {
    if (Object(value) !== value) return value;
    const text = JSON.stringify(value);
    return `${text.length}:${text.slice(-60)}`;
};

/**
 * What goes into the log with a value (`says`): { name?, picture?, words? }, or undefined. The name "" stands for a value
 * that only goes along with another.
 * @param {string} path
 * @param {{ turn: [string, string] | null, before: *, after: * }} press - `turn` where this value is all the press changed
 * @param {object} [about] - what the save itself says of it, over what the page told (tellPath's)
 */
export const saysOf = (path, { turn = null, before, after } = {}, about = null) => {
    const { name, picture, words = null, word = null, beside = false } = { ...told.get(path), ...about };
    if (beside) return { name: "" };
    const pair = turn ?? (word && after !== undefined && [before === undefined ? "" : word(before), word(after)]);
    const own =
        words ??
        (pair && after !== undefined
            ? [
                  [markOf(before), pair[0]],
                  [markOf(after), pair[1]],
              ]
            : null);
    return name || picture || own
        ? { ...(name && { name }), ...(picture && { picture }), ...(own && { words: own }) }
        : undefined;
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
        at: /^StatueLevels\[(\d+)\]/,
        thing: (n, lists) => named(itemOf)(`EquipmentStatues${Number(n) + 1}`, lists),
    },
    {
        at: /^StatueG\[(\d+)\]/,
        thing: (n, lists) => named(itemOf)(`EquipmentStatues${Number(n) + 1}`, lists),
        words: ["Stone", "Gold", "Onyx", "Zenith"].map((tier, n) => [n, tier]),
    },
    // Where a number stands for a word.
    { at: /^AchieveReg\[/, words: [[-1, "Done"]] },
    {
        at: /^BribeStatus\[/,
        words: [
            [-1, "Locked"],
            [0, "Not paid"],
            [1, "Paid"],
        ],
    },
    { at: /^SkillLevelsMAX\[/, words: [[-1, "Locked"]] },
    {
        at: /^WeeklyBoss\.h\.UI_/,
        words: [
            [0, "Locked"],
            [1, "Unlocked"],
        ],
    },
    {
        at: /^(?:Cards\[2\]|CardEquip)\[(\d)\]$/,
        thing: slot("Card"),
        value: (code, lists) => (code === "B" ? { text: "Empty" } : mobOf(code, lists)),
    },
    { at: /^(?:Cards\[3\]|CSetEq)/, thing: () => ({ name: "Card set" }) },
    { at: /^ObolEquippedOrder(?:\[0\])?\[(\d+)\]$/, thing: slot("Obol") },
    { at: /^ObolEquippedOrder\[1\]\[(\d+)\]$/, thing: slot("Family obol") },
    { at: /^EquipmentQuantity\[2\]\[(\d+)\]$/, thing: slot("Food") },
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

const fullText = (value) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });
/** Short from 100,000 on, as the pages' pictures say it ("1.05B"). */
const numberText = (value) => (Math.abs(value) < 1e5 ? fullText(value) : formatNumber(value));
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
    const about = place?.thing?.(...place.parts, lists) ?? {};
    const wordOf = (value) => {
        const own = [...(says.words ?? []), ...(place?.words ?? [])].find(([held]) => held === markOf(value));
        const plain = (!isNothing(value) && place?.value?.(value, lists)) || plainText(value, lists);
        return own ? { text: own[1], picture: plain?.picture } : plain;
    };
    let after = wordOf(entry.after);
    let before = entry.hasBefore ? wordOf(entry.before) : null;
    // Two big numbers close to each other read the same when short.
    const isClose = before && before.text === after?.text && entry.before !== entry.after;
    if (isClose && [entry.before, entry.after].every((value) => Number.isFinite(value) && Math.abs(value) < 1e15))
        [before, after] = [entry.before, entry.after].map((value) => ({ text: fullText(value) }));
    const same = before?.text === after?.text;
    return {
        name: says.name || about.name || "",
        picture: after?.picture ?? before?.picture ?? says.picture ?? about.picture ?? "",
        before: same ? null : (before?.text ?? null),
        after: same ? null : (after?.text ?? null),
    };
};

/** Names as a line says them: "Cards, Stamps and 3 more". */
export const listText = (names) => {
    if (names.length < 2) return names[0] ?? "";
    const last = names.length > 3 ? `${names.length - 2} more` : names[names.length - 1];
    return `${names.slice(0, names.length > 3 ? 2 : -1).join(", ")} and ${last}`;
};

const ARROW = " → ";
/** How many a list of the game's holds ("12 unlocked"), or one it keeps as text with commas. */
export const countWord = (list, word) =>
    `${
        (Array.isArray(list)
            ? list
            : String(list ?? "")
                  .split(",")
                  .filter(Boolean)
        ).length
    } ${word}`;

/** An action's name in the log: what was pressed, and what that turned from and to where a switch or a pick did it. */
export const labelWith = (label, turn) => (turn ? [label, turn.join(ARROW)].filter(Boolean).join(" · ") : label);
const partsOf = (label) => {
    const parts = label.split(" · ");
    const turn = parts[parts.length - 1].split(ARROW);
    return turn.length === 2 ? { parts: parts.slice(0, -1), turn } : { parts, turn: null };
};

/**
 * What a line is called: the words of what was pressed ("Kitchen 1 · Speed"). A slot says of what ("4_Fiona · Chip slot
 * 2"), and what went into it stands under the name already, as what Max did does.
 */
const titleOf = ({ page }, { parts: pressed, turn }, values) => {
    // What went into it stands under its name already, and so does what Max did.
    const last = pressed[pressed.length - 1];
    const parts = pressed.length > 1 && ["Max", turn?.[1]].includes(last) ? pressed.slice(0, -1) : pressed;
    const label = parts.join(" · ");
    // A switch says of what it is; the value behind it can be a count of several ("25 territories").
    if (label && /^(On|Off)$/.test(turn?.[1])) return label;
    if (values.length === 1) {
        const [{ entry, name, after }] = values;
        const own = entry.says?.name;
        // An empty slot's first pick ("Slot 8 mob: Frog").
        if (label.endsWith(`: ${after}`)) return label.slice(0, -after.length - 2);
        if (own) return label === own || label.startsWith(`${own} `) ? label : own;
        const at = parts.findIndex(
            (part) => /^slot \d+$/i.test(part) && name.toLowerCase().endsWith(part.toLowerCase())
        );
        if (at !== -1) return [...parts.slice(0, at), name].join(" · ");
        if (parts.length > 1 && parts[parts.length - 1] === after) return parts.slice(0, -1).join(" · ");
    }
    return label || values.find(({ entry }) => entry.says?.name)?.name || page || "The menu";
};

const isMoved = ({ before, hasBefore, after }) => !hasBefore || JSON.stringify(before) !== JSON.stringify(after);

/**
 * A logged action as History shows it: `title`, `change` ({ before, after }: what it was and is; { things, after } of a
 * press on many: which, and what all of them have now), `picture` ("" where its things have different ones) and `values`,
 * each one's words with its `entry` and `who`. A value that only went along, or that was the same already, isn't listed,
 * and a character's two copies of one are one.
 */
export const lineOf = (action, lists) => {
    const { parts, turn } = partsOf(action.label);
    const all = action.entries.map((entry) => ({ entry, who: entry.character ?? "", ...wordsOf(entry, lists) }));
    const told = all.filter(({ entry }) => entry.says?.name !== "" && isMoved(entry));
    const seen = new Set();
    const values = (told.length ? told : all.slice(0, 1)).filter(({ entry: { character, slot, path, after } }) => {
        const key = JSON.stringify([character, slot ?? path, after]);
        return !seen.has(key) && seen.add(key);
    });
    const title = titleOf(action, { parts, turn }, values);
    const pictures = [...new Set(values.map(({ picture }) => picture))];
    const line = { title, picture: pictures.length === 1 ? pictures[0] : "", several: values.length > 1, values };
    if (values.length === 1) {
        const [{ before, after }] = values;
        const change = turn ? { before: turn[0], after: turn[1] } : { before, after };
        return { ...line, change, values: [{ ...values[0], ...change }] };
    }
    // One thing's on several characters: they say which is which.
    if (new Set(values.map(({ name }) => name)).size === 1 && new Set(values.map(({ who }) => who)).size > 1)
        line.values = values.map((value) => ({ ...value, name: value.who, who: "" }));
    if (turn) return { ...line, change: { before: turn[0], after: turn[1] } };
    const names = [...new Set(line.values.map(({ name }) => name))];
    const known = names.filter(Boolean);
    const afters = new Set(values.map(({ after }) => after));
    return {
        ...line,
        change: {
            things: known.length
                ? listText([...known, ...(known.length < names.length ? ["1 more"] : [])])
                : `${values.length} changes`,
            after: known.length && afters.size === 1 && !title.endsWith(values[0].after) ? values[0].after : null,
        },
    };
};
