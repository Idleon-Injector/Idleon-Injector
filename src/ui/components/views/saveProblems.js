/**
 * The account check's problems in the player's words: each one as its row on Support says it, many as one short name
 * ("3 outposts"), and what a change broke ("This broke 3 outposts.") for the line beside its Undo.
 */
import { fetchBroken } from "../../services/api.js";
import { cleanName, normalCase } from "./account/accountShared.js";
import { keyName } from "./saveKeyNames.js";

const SLOT_WORDS = {
    inventory: "Inventory slot",
    chest: "Storage tab",
    equipment: "Equipment slot",
    tool: "Tool slot",
    food: "Food slot",
};
const STAMP_TABS = ["Combat", "Skills", "Misc"];
// What makes the game's windows disappear, by what the check says is wrong with it.
const WINDOW_LINES = {
    "is no monster": (whose) => `${whose} AFK target is broken`,
    "is no class": (whose) => `${whose} class is broken`,
    "is no storage tab": () => "The open storage tab doesn't exist",
    "is no players page": () => "The open Players page doesn't exist",
    "is no attack page": () => "The open attack page is broken",
    "is no whole number": () => "The minigame high score is broken",
    "is no server": () => "The server you play on doesn't exist",
    "is no language": () => "The game's language doesn't exist",
    "is no storage button": () => "A storage button is broken",
};
const LEVELS = new Set(["vial", "stamp"]);
// The check's limits in the page's words; a limit that only lumbot reads (a row's shape) isn't shown.
const HINTS = { "Item amounts are whole": "Amounts are whole numbers", "Should be a map": "" };

/** Where storage shows a slot: "Storage tab 3, slot 5", "Storage tab 3, slots 5 to 7". A tab holds 24. */
const storageSlot = (n, to) => {
    const at = (slot) => [Math.ceil(slot / 24), ((slot - 1) % 24) + 1];
    const [tab, first] = at(n);
    if (!to) return `Storage tab ${tab}, slot ${first}`;
    const [lastTab, last] = at(to);
    return tab === lastTab
        ? `Storage tab ${tab}, slots ${first} to ${last}`
        : `Storage tab ${tab}, slot ${first} to tab ${lastTab}, slot ${last}`;
};

/**
 * Where a problem is, in the player's words: the game's place for it when the check knows one ("Inventory slot 4
 * (Copper Ore)", "Copper Corona", "Stamp 6 in Combat", "Account option 199"), else the system's name ("Research").
 */
const placeWords = ({ path, place }) => {
    const [, owner, inside] = /^(?:PlayerDATABASE\.h\.([^.]+)\.(?:h\.)?)?(.*)$/.exec(path);
    if (!place) {
        // Which part of the system, so two problems in it don't read the same: "Research, part 9".
        const part = /^\w+\[(\d+)\]\[/.exec(inside)?.[1];
        const name = `${keyName(inside.split(/[.[]/)[0])}${part ? `, part ${Number(part) + 1}` : ""}`;
        return { text: `${name}${owner ? ` (${owner})` : ""}`, kind: null };
    }
    const numbers = place.to ? `${place.n} to ${place.to}` : `${place.n}`;
    const many = place.to ? "s" : "";
    let text;
    if (SLOT_WORDS[place.kind]) {
        const slots =
            place.kind === "chest" ? storageSlot(place.n, place.to) : `${SLOT_WORDS[place.kind]}${many} ${numbers}`;
        text = `${slots}${place.name ? ` (${cleanName(place.name)})` : ""}`;
        if (owner) text = `${owner}'s ${text[0].toLowerCase()}${text.slice(1)}`;
    } else if (place.kind === "vial") text = place.name ? normalCase(place.name) : `Vial${many} ${numbers}`;
    else if (place.kind === "stamp")
        text = place.name ? cleanName(place.name) : `Stamp${many} ${numbers} in ${STAMP_TABS[place.tab]}`;
    else if (place.kind === "character") text = place.name ?? `Characters ${numbers}`;
    else if (place.kind === "outpost") text = `The outpost on ${cleanName(place.name, `map ${place.n}`)}`;
    else text = `Account option ${numbers}`;
    return { text, kind: place.kind };
};

/** A problem as its row says it: what's wrong in plain words, and the game's limit under it. */
export const problemWords = (problem) => {
    const { text, kind } = placeWords(problem);
    const many = problem.count > 1;
    const { what } = problem;
    const slot = Boolean(SLOT_WORDS[kind]);
    let line = `${text} ${what}`;
    if (problem.path.startsWith("Research[5][") && what.includes("incomplete magnifier")) {
        line = `Research ${what}`;
    } else if (WINDOW_LINES[what]) {
        const owner = /^PlayerDATABASE\.h\.([^.]+)\./.exec(problem.path)?.[1];
        line = WINDOW_LINES[what](owner ? `${owner}'s` : "Your");
    } else if (/^holds an item /.test(what))
        line = `${text}: ${many ? what.replace("holds an item", "items").replace("doesn't", "don't").replace("a picture", "pictures") : what.slice(6)}`;
    else if (many && what === "has nothing saved") line = `${text} have nothing saved`;
    else if (/^is (NaN|-?Infinity|not a number)$/.test(what)) {
        if (slot) line = `${text}: the amount${many ? "s are" : " is"} broken`;
        else if (LEVELS.has(kind)) line = `${text}: the level${many ? "s are" : " is"} broken`;
        else if (kind) line = `${text} is broken`;
        else line = many ? `${text}: ${problem.count} values are broken` : `${text}: a value is broken`;
    } else if (what === "has a fraction") line = `${text}: the amount${many ? "s have fractions" : " has a fraction"}`;
    else if (kind === "vial" && /^is \d/.test(what)) line = `${text} ${many ? "are" : "is"} level ${what.slice(3)}`;
    else if (what === "is below 0") line = `${text}: the amount${many ? "s are" : " is"} below 0`;
    else if (what === "is empty")
        line = slot
            ? `${text}: the amount${many ? "s are" : " is"} missing`
            : kind && kind !== "outpost" // one outpost, many values
              ? `${text} ${many ? "are" : "is"} empty`
              : `${text}: ${many ? `${problem.count} parts are` : "a part is"} empty`;
    else if (/^has \d+ rows$/.test(what)) line = `${text}: ${what.split(" ")[1]} saved`;
    else if (what === "is a list") line = `${text}: saved the wrong way`;
    const limit = /^A filled one/.test(problem.limit) ? "" : (HINTS[problem.limit] ?? problem.limit);
    return { line, hint: limit };
};

const THINGS = {
    inventory: "inventory slot",
    chest: "storage slot",
    equipment: "equipment slot",
    tool: "tool slot",
    food: "food slot",
    vial: "vial",
    stamp: "stamp",
    outpost: "outpost",
    option: "account option",
    character: "character",
};

/**
 * What is broken, in a few words, to stand inside a sentence: "3 outposts", the one thing by its name ("the outpost on
 * Spore Meadows"), or null for several kinds of things. `more`: more is broken than the check lists.
 * @returns {{ text: string|null, count: number }}
 */
export const brokenThings = (problems, more = false) => {
    const kinds = new Set();
    const things = new Map(); // a system's values are one thing (it has no better name), and so is an outpost
    for (const problem of problems) {
        const { path, place, count } = problem;
        const system = keyName(path.replace(/^PlayerDATABASE\.h\.[^.]+\.(?:h\.)?/, "").split(/[.[]/)[0]);
        kinds.add(place?.kind ?? system);
        if (!place) things.set(system, 1);
        else things.set(place.kind === "outpost" ? `outpost ${place.owner} ${place.n}` : path, count);
        if (place?.kind === "outpost") things.set(`outpost ${place.owner} ${place.n}`, 1);
    }
    const count = [...things.values()].reduce((sum, n) => sum + n, 0);
    const [first] = problems;
    if (kinds.size !== 1) return { text: null, count };
    if (!first.place) return { text: [...kinds][0], count };
    if (count > 1 || more) return { text: `${count}${more ? "+" : ""} ${THINGS[first.place.kind]}s`, count };
    const { text, kind } = placeWords(first);
    // A vial's, a stamp's or a character's own name keeps its capital.
    const isName = (LEVELS.has(kind) && first.place.name) || first.place.owner;
    return { text: isName ? text : `${text[0].toLowerCase()}${text.slice(1)}`, count };
};

/** Whether a problem makes the game's own windows disappear. */
export const hidesWindows = ({ limit }) => Boolean(limit?.startsWith("Makes the game's windows disappear"));

/** `{ problems, more }` as "3 outposts." after `start` ("This broke"), or "" when nothing broke. */
export const brokeWords = ({ problems, more } = { problems: [] }, start = "This broke") => {
    if (!problems.length) return "";
    // What the player sees of it, whichever value it is.
    if (problems.every(hidesWindows)) return `${start} the game's windows.`;
    const { text, count } = brokenThings(problems, more);
    return `${start} ${text ?? `${count}${more ? "+" : ""} things in your save`}.`;
};

/** What the logged change `id` (`undo`: the newest Undo of it) broke, as brokeWords says it; null when nobody knows. Never rejects. */
export const brokenBy = (id, { undo = false } = {}) =>
    fetchBroken(id, { undo })
        .then((found) => brokeWords(found, undo ? "Undo broke" : undefined))
        .catch(() => null);
