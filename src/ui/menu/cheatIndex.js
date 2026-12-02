/**
 * The cheat list, looked up instead of scanned. In game it holds about 9,500 cheats (one per item, monster and pack a
 * command takes) and every cheat row asks it something, so each question is a Map lookup, not a walk of the list.
 * ponytail: one index per cheat list, kept while the list lives; the store only ever replaces the list whole, so an index
 * can't go stale. The first of two equal commands wins, as the scans this replaced did.
 */

import { valueCommandOf } from "./valueCommands.js";

const indexes = new WeakMap();

const indexOf = (cheats) => {
    let index = indexes.get(cheats);
    if (index) return index;
    index = { byCommand: new Map(), byFirstWord: new Map(), byValueCommand: new Map() };
    const add = (map, key, cheat) => (map.get(key) ?? map.set(key, []).get(key)).push(cheat);
    const rows = new Set();
    for (const cheat of cheats) {
        if (!index.byCommand.has(cheat.value)) index.byCommand.set(cheat.value, cheat);
        const space = cheat.value.indexOf(" ");
        if (space >= 0) add(index.byFirstWord, cheat.value.slice(0, space), cheat);
        const valueCommand = valueCommandOf(cheat.value);
        if (valueCommand) add(index.byValueCommand, valueCommand, cheat);
        rows.add(valueCommand || cheat.value);
    }
    index.rows = [...rows].sort((a, b) => a.localeCompare(b));
    indexes.set(cheats, index);
    return index;
};

/** The cheat whose command is `command` ("w4 chips"), or undefined. */
export const cheatOf = (cheats, command) => indexOf(cheats).byCommand.get(command);

/** The cheats whose command is `word` and more ("class" -> "class mage", "class archer"), in the list's order. */
export const familyOf = (cheats, word) => indexOf(cheats).byFirstWord.get(word) ?? [];

/** A value command's entries in the list ("spawn" -> "spawn rift2", ...), in the list's order. */
export const entriesOf = (cheats, command) => indexOf(cheats).byValueCommand.get(command) ?? [];

/** A row per command, A to Z, as the Cheats area has them: a value command's entries are its one row ("drop"). */
export const rowCommandsOf = (cheats) => indexOf(cheats).rows;
