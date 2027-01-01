/**
 * Commands that take a value from a list (an item, a monster, a pack), #23. The cheat list has one entry per value
 * ("spawn rift2 · Rift Slug"), which the console's autocomplete wants; the WebUI shows each command once instead, with a
 * field that suggests its values and, where the command takes one, an amount (components/ValueFields.js).
 *
 * `noun` names a value in a refusal ("Not a monster."), `amount` is the amount field's word (`amountNeeded` when the
 * command fails without it), `anyText` lets a value outside the list through (nomore takes a pattern), `name` turns a
 * list entry into the name the player knows, and `says` tells what running it with that name does, for the menu's search.
 */

const stripped = (pattern) => (message, code) => message.replace(pattern, "").trim() || code;
const spaced = (message, code) => code.replace(/_/g, " ");

export const VALUE_COMMANDS = {
    drop: { label: "Drop an item", noun: "item", amount: "Amount", says: (name) => `Drop ${name}` },
    nomore: {
        label: "Stop an item dropping",
        noun: "item",
        anyText: true,
        says: (name) => `Stop ${name} dropping`,
    },
    multiplestacks: {
        label: "Chest stacks",
        noun: "item",
        amount: "Stacks",
        amountNeeded: true,
        says: (name) => `Chest stacks of ${name}`,
    },
    spawn: { label: "Spawn a monster", noun: "monster", amount: "Amount", says: (name) => `Spawn ${name}` },
    keychain: { label: "Maxed keychain stat", noun: "stat", says: (name) => `Maxed keychain with ${name}` },
    buy: {
        label: "Buy a gem shop pack",
        noun: "pack",
        name: stripped(/\s*\(One Time Use.*$/),
        says: (name) => `Buy ${name}`,
    },
    unbuy: {
        label: "Un-buy a gem shop pack",
        noun: "pack",
        says: (name) => `Un-buy ${name}`,
    },
    bulk: {
        label: "Drop all of a type",
        noun: "type",
        amount: "Amount",
        name: spaced,
        says: (name) => `Drop every ${name.toLowerCase().trim()}`,
    },
    class: {
        label: "Change class",
        noun: "class",
        name: stripped(/^Change to |\s*\(ID: \d+\)$/g),
        says: (name) => `Change class to ${name}`,
    },
    lvl: {
        label: "Set a level",
        noun: "skill",
        amount: "Level",
        amountNeeded: true,
        name: stripped(/^Change | level$/g),
        // "all stamp levels" says it already.
        says: (name) => (/levels?$/.test(name) ? `Set ${name.replace(/s levels$/, " levels")}` : `Set ${name} level`),
    },
    "w4 chips": {
        label: "Add lab chips",
        noun: "chip",
        amount: "Amount",
        amountNeeded: true,
        name: spaced,
        says: (name) => `Add ${name}`,
    },
    "w5 jargems": {
        label: "Add jar gems",
        noun: "gem",
        amount: "Amount",
        amountNeeded: true,
        name: spaced,
        says: (name) => `Add jar gem ${name}`,
    },
    "w6 sumunit": {
        label: "Always the same unit",
        noun: "unit",
        name: spaced,
        says: (name) => `Always summon ${name}`,
    },
};

// The game's own leftovers among its items, monsters and classes ("ERROR", "Filler", "Not Yet", "_"): no player looks for one.
const LEFTOVER = /^(error|error item|null|nope|filler.*|not yet|_+)$/i;
/** Whether an entry of the cheat list is for such a leftover: the search and the fields don't offer it. Its code still runs. */
export const isLeftover = ({ value, message = "" }) =>
    /^(drop|nomore|multiplestacks|spawn|class) /.test(value) &&
    LEFTOVER.test(value.startsWith("class ") ? VALUE_COMMANDS.class.name(message, "") : message);

/**
 * What running `command` with a value does, in words ("Drop Copper Ore"). A card goes by its monster's name, or by the ore it
 * shows, so it says that it is one. The game writes "|" where a long item name breaks.
 */
export const saysOf = (command, code, name) =>
    VALUE_COMMANDS[command].says(`${name.replace(/\|/g, " ")}${/^Cards[A-Z]\d+/.test(code) ? " card" : ""}`);

/** The value command `value` is one entry of ("spawn rift2" -> "spawn"), or "". */
export const valueCommandOf = (value) =>
    Object.keys(VALUE_COMMANDS).find((command) => value.startsWith(`${command} `)) ?? "";

/** One entry of value command `command` ("spawn rift2", "Rift Slug") as `{ code, name }`. */
export const valueOf = (command, cheat) => {
    const spec = VALUE_COMMANDS[command];
    const code = cheat.value.slice(command.length + 1);
    const message = cheat.message || "";
    return { code, name: (spec.name ? spec.name(message, code) : message) || code };
};

/**
 * A value command's values from the cheat list, in the list's order. A name two codes share ("Premium Stone", WIS and
 * STR) carries its code after it, "Premium Stone (StonePremSTR)", so picking it runs that one.
 */
export const valuesOf = (command, cheats) => {
    const values = cheats
        .filter((cheat) => cheat.value.startsWith(`${command} `))
        .map((cheat) => valueOf(command, cheat));
    const codes = new Map();
    for (const { name, code } of values)
        codes.set(name.toLowerCase(), (codes.get(name.toLowerCase()) ?? new Set()).add(code));
    return values.map((value) =>
        codes.get(value.name.toLowerCase()).size > 1 ? { ...value, name: `${value.name} (${value.code})` } : value
    );
};

/** What the player typed, as the code the command takes: a code or a name, any case; null when it is neither. */
export const codeOf = (typed, values) => {
    const text = typed.trim().toLowerCase();
    if (!text) return null;
    const found =
        values.find((value) => value.code.toLowerCase() === text) ??
        values.find((value) => value.name.toLowerCase() === text);
    return found ? found.code : null;
};
