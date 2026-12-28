/**
 * Undo (#31): put back the old values of one logged action, on the character each value belongs to.
 * Its writes go through writeManyVerified (read back and checked) and are not logged again; the action's
 * entries are marked undone instead.
 */
import {
    deleteGga,
    fetchChanges,
    markChangesUndone,
    matchesVerifiedValue,
    readGgaMany,
} from "../../../services/api.js";
import { cachesOf } from "../../../services/cachedTotals.js";
import {
    SAVED_TO_LIVE,
    changesVersion,
    lastUndone,
    parseSavedPath,
    reloadPlace,
    savedPlaceOf,
} from "../../../services/changeLog.js";
import { MOVED_PAGES } from "../../../menu/menuModel.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { brokenBy } from "../saveProblems.js";
import { NO_CHARACTER, readCharacterInPlay, stillWrites, writeManyVerified } from "./accountShared.js";

const shortValue = (value) => {
    if (typeof value === "number") return formatNumber(value);
    const text = value === undefined ? "nothing" : JSON.stringify(value);
    return text.length > 18 ? `${text.slice(0, 17)}…` : text;
};

// The shared path resolver treats dots and brackets as separators, even inside a name.
const ADDRESSABLE = /^[^.[\]]+$/;

/**
 * Where an entry's old value goes now. A character's own value goes to that character: its live copy (the
 * top-level save keys) while it is in play, its PlayerDATABASE entry while another character is.
 * Throws an Error saying why when that place can't be addressed.
 */
const targetPath = async (entry, active) => {
    if (entry.character === null) return entry.path;
    if (!ADDRESSABLE.test(entry.character)) throw new Error(`can't address ${entry.character}`);
    if (entry.live) {
        const place = savedPlaceOf(entry.path);
        return active === entry.character || place === null
            ? entry.path
            : `PlayerDATABASE.h[${entry.character}].h.${place}`;
    }
    const saved = parseSavedPath(entry.path);
    if (active !== saved.name) return entry.path;
    // That character is in play now, so its live copy is the one the game keeps.
    let live = SAVED_TO_LIVE[saved.field] ?? null;
    if (!live) {
        const [read] = await readGgaMany([saved.field]);
        if (read?.ok && read.value !== undefined && read.value !== null) live = saved.field;
    }
    if (!live) throw new Error(`${saved.name} is in play; switch first`);
    return `${live}${saved.rest}`;
};

/** The save's list a path is in, a character's saved copy apart from its live one. */
const listOf = (path) => {
    const saved = parseSavedPath(path);
    return saved ? `${saved.name}.${saved.field}` : path.replace(/[.[].*$/, "");
};

// The page the action was made on shows the game's values again (Pages and the area views listen); an action from
// before a page moved into the Automation section reloads it where it is now. `after`: how its stat update went.
const reloadPlaceOf = (action, after) =>
    (reloadPlace.val = {
        ...action.place,
        page: MOVED_PAGES[action.place?.page] ?? action.place?.page,
        ...(after && { after }),
    });

// For what isn't a page's write (a restored save copy, a fix from the account check): the cached totals of its paths.
// Resolves to false when the game didn't clear one: the values are back by then, so that is a warning, not a
// failure, and nothing is tried again (a Refresh reads the totals the game holds).
export const clearCaches = (paths) =>
    Promise.all(cachesOf(paths).map((cache) => deleteGga(cache))).then(
        () => true,
        () => false
    );

/** What an undo says when it landed but the game's cached totals weren't cleared, or the stats not worked out again. */
export const TOTALS_NOT_CLEARED = "Undone. Totals may be off. Refresh.";
const MAYBE_UNDONE = "No answer from the game. It may be undone.";
/** What the Undo of `id` broke in the save, for its warning. It is done by then, so it waits this long at most. */
const BROKE_WAIT_MS = 1000;
const undoBroke = async (id) => {
    let timer;
    const late = new Promise((resolve) => (timer = setTimeout(resolve, BROKE_WAIT_MS, "")));
    const words = await Promise.race([brokenBy(id, { undo: true }), late]);
    clearTimeout(timer);
    return words ? `${words} See Support.` : "";
};
/** A refusal that says nothing about the values: pressing Undo again may work (`again`). */
const again = (reason) => Object.assign(new Error(reason), { again: true });
const NOT_REACHED = "Couldn't undo. Try again.";
/**
 * The amounts the game adds to (or takes from) by itself all the time. Only these ask before they go back over what they
 * became: anywhere else a new number is another thing (a trap set anew, a chip put in the slot), and Undo refuses.
 */
const RUNS_ON = new Set([
    "OptionsListAccount[253]", // Orion: Feathers
    "OptionsListAccount[263]", // Orion: Feathers This Run
    "OptionsListAccount[267]", // Poppy: Bluefin Fish
    "OptionsListAccount[280]", // Poppy: Lifetime Bluefin
    "OptionsListAccount[296]", // Poppy: Tartar Fish
    "OptionsListAccount[454]", // Clam Work: Pearls
    "Bubba[0][0]", // Bubba: Meat Slices
    "Bubba[0][1]", // Bubba: Happiness
    "Bubba[0][4]", // Bubba: Made this run
    "Bubba[0][9]", // Bubba: Pennies
    "Bubba[0][10]", // Bubba: Nickels
    "Bubba[0][11]", // Bubba: Quarters
    "Bubba[0][12]", // Bubba: Dollars
    ...Array.from({ length: 12 }, (_, floor) => `Spelunk[15][${floor}]`), // Sneaking: Funeral Flowers on a floor
    "CauldronInfo[6][0]", // Cauldrons: Water Droplets
    "CauldronInfo[6][1]", // Cauldrons: Liquid Nitrogen
    "CauldronInfo[6][2]", // Cauldrons: Trench Seawater
    "CauldronInfo[6][3]", // Cauldrons: Toxic Mercury
    "Dream[0]", // Equinox: the dream bar
]);
/** The same in lists, by their slot: a character's saved copy counts as its live one. */
const RUNS_ON_LISTS = [
    /^PlayerStuff\[0\]$/, // Worship: a character's charge
    /^(Lv|Exp|ExpReq)0\[\d+\]$/, // Player: a skill's EXP, and the level the game raises from it
    /^Research\[[34]\]\[\d+\]$/, // Observations: insight EXP, and the level the game raises from it
    /^Holes\[[89]\]\[\d\]$/, // The Well: sediment, and the bars it fills
    /^Holes\[19\]\[\d+\]$/, // The Harp: a string's EXP, and the level the game raises from it
    /^Holes\[9\]\[3\d\]$/, // Fountain: coins
    /^Holes\[33\]\[\d\]$/, // Fountain: the waters' fill bars
    /^KillsLeft2Advance\[\d+\]\[\d+\]$/, // Death Note: the kills left on a map
    /^MapBon\[\d+\]\[\d+\]$/, // Tesseract: the kills on a map
    /^OptionsListAccount\[(329|33[0-3]|35[7-9]|36[0-2]|38[89]|39[0-4])\]$/, // Bones, dust and tachyons, as they drop
    /^RoyalG\[[14]\]\[\d+\]$/, // Royal Guardian: what the outposts collect
];
const runsOn = ({ path, slot }) => RUNS_ON.has(path) || RUNS_ON_LISTS.some((list) => list.test(slot));
/** Actions the server refused after the player's yes: a write that isn't in History (Search) came later. Asked no more. */
const refusedAfterYes = new Set();
/**
 * A number of RUNS_ON that moved on since its save: it goes back once the player says so. `ask` is that question for a button, the message says the same where Undo stays Undo.
 * In the page's word for it, where the game keeps another number than the page shows (kills left for kills).
 */
const movedOn = ({ before, says }, now) => {
    const word = says?.words?.find(([value]) => value === before)?.[1];
    const back = word ?? shortValue(before);
    const is = word === undefined ? `now ${shortValue(now)}` : "it went on";
    return Object.assign(again(`${is}. Undo again to put ${back} back`), { ask: `Put ${back} back?` });
};
/** The same for a bulk action, once for all `n` of its numbers that moved on. */
const allMovedOn = (n) => {
    const ask = `${formatNumber(n)} went on. Put the old ones back?`;
    return Object.assign(again(ask), { ask });
};
/** Saved along with what the player set (a level's EXP), by the name the log keeps for it (changeWords' saysOf). */
const isBeside = ({ says }) => says?.name === "";
/** An entry of one of the account's own maps, by its path: `FarmCrop.h[5]`, `WeeklyBoss.h.d_3`. */
const MAP_ENTRY = /\.h(\[[^\]]+\]|\.[^.[\]]+)$/;
/**
 * The save put in an entry that wasn't there (a crop never grown): its Undo takes it out again, as the game counts some
 * maps' entries. ponytail: the account's maps only; a character's entry may have moved to the live copy.
 */
const wasNew = (entry) => entry.absent && entry.character === null && MAP_ENTRY.test(entry.path);
const oldValue = (entry) => (wasNew(entry) ? undefined : entry.before);
const isNumber = (value) =>
    typeof value === "number" || (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)));

/**
 * Undo every entry of the action not undone yet. Resolves to the action (with `warning` when it broke something in the save, the cached totals
 * weren't cleared or the stats not worked out again: its entries are undone, so there is nothing to try again); rejects
 * with an Error whose message is the reason, short enough to show beside a field, marked `again` when the next press may
 * work. Nothing is written when a value changed since, so a
 * refused undo leaves the game as it was (and the entry in the log). An amount that runs on by itself (RUNS_ON) is asked about first
 * (the error has `ask`), once for all of a bulk action; `moved` is the player's yes. The server refuses it too when one of the values
 * has a newer save, even one that wrote the same (routes/changes.js); it marks what is undone, so an Undo whose answer
 * gets lost is marked as well. Once any old value is back, the page it was made on reads the game again, even when the
 * rest is refused.
 */
export const undoAction = (id, { moved = false } = {}) =>
    undoNow(id, moved).catch((error) => {
        throw error.noAnswer ? again(NOT_REACHED) : error;
    });

const undoNow = async (id, moved) => {
    const { actions } = await fetchChanges();
    const action = actions.find((entry) => entry.id === id);
    if (!action) throw new Error("no longer in History");
    const all = action.entries.filter((entry) => !entry.undone);
    if (!all.length) {
        // The Undo pressed just before, whose answer never came: it went through, and nothing was saved since.
        const lost = lastUndone.rawVal?.id === id && !lastUndone.rawVal.done && actions[0] === action;
        if (!lost) throw new Error("already undone");
        reloadPlaceOf(action);
        lastUndone.val = { id, done: true };
        changesVersion.val++;
        return action;
    }
    // The game may still take it: what it holds now says nothing yet.
    if (all.some((entry) => entry.waiting)) throw again("still saving");
    if (all.some((entry) => entry.undo?.waiting)) throw again("still undoing");
    let todo = all;
    if (todo.some((entry) => !entry.hasBefore && !wasNew(entry))) throw new Error("old value unknown");

    // At character select no one is in play: a character's live values there are placeholders the game drops.
    const active = await readCharacterInPlay().catch((error) => {
        if (error.message === NO_CHARACTER) return null;
        throw again("can't tell who is in play");
    });
    // Without who is in play, a character's value could go to its saved copy while the game keeps the live one.
    if (active === null && todo.some((entry) => entry.character !== null)) throw again(NO_CHARACTER);
    let targets = [];
    for (const entry of todo) targets.push(await targetPath(entry, active));
    let now = await readGgaMany(targets);

    // What needs no write, as the game holds the old value: a save nobody knows the end of (`unsure`) that didn't land,
    // and one an earlier Undo put back though its answer got lost (`undo`, with the value it wrote). From the last one:
    // the save before an unsure one is then the one the value is from.
    const open = todo.map(() => true);
    for (let i = todo.length - 1; i >= 0; i--) {
        if (!now[i]?.ok) continue;
        const { unsure, undo, after } = todo[i];
        const holds = (value) => matchesVerifiedValue(value, now[i].value);
        const later = targets.some((path, j) => j > i && open[j] && path === targets[i]);
        if (undo && holds(undo.value)) open[i] = false;
        else if (unsure && !later) open[i] = !holds(oldValue(todo[i])) || holds(after);
    }
    const back = todo.filter((_entry, i) => !open[i]).map((entry) => entry.index);
    const allTargets = targets;
    [todo, targets, now] = [todo, targets, now].map((list) => list.filter((_item, i) => open[i]));

    // An action can save one value twice (the Wardrobe saves a loadout, then its food stacks): the first old value
    // goes back, and only the last new value is checked.
    const first = new Map();
    const last = new Map();
    todo.forEach((entry, i) => {
        if (!first.has(entry.path)) first.set(entry.path, i);
        last.set(entry.path, i);
    });
    // A newer save of one isn't the game's doing, and the server never puts an older value over one: nothing to ask then.
    const newer = new Map();
    for (const { entries } of actions.filter((other) => other !== action))
        for (const { path, index, undone } of entries)
            if (!undone && !(newer.get(path) > index)) newer.set(path, index);
    const isRefused = refusedAfterYes.has(id) || todo.some(({ path, index }) => newer.get(path) > index);
    const goesOn = todo.map(
        (entry, i) =>
            !entry.unsure &&
            (entry.runs || (!isRefused && runsOn(entry) && [entry.before, entry.after, now[i]?.value].every(isNumber)))
    );
    const hasMoved = todo.map(
        (entry, i) => last.get(entry.path) === i && !(now[i]?.ok && matchesVerifiedValue(entry.after, now[i].value))
    );
    // A clock (`runs`) only goes up: under what was saved it is a new one's (the same critter's trap placed again), or
    // under what an Undo nobody knows the end of may have put there.
    const isSameClock = ({ after, undo }, value) => Number(value) >= Math.min(after, undo ? undo.value : after);
    const changed = todo.filter(
        (entry, i) => hasMoved[i] && !(now[i]?.ok && goesOn[i] && (!entry.runs || isSameClock(entry, now[i].value)))
    );
    // A value that moved on: the page reads the game again, so its rows show what the game holds now.
    if (hasMoved.includes(true)) reloadPlaceOf(action);
    if (changed.length === 1 && all.length === 1) throw new Error(`changed since: now ${shortValue(now[0].value)}`);
    if (changed.length) throw new Error(`${changed.length} of ${all.length} changed since`);
    // What the player set and the game moved on, asked about once. Not a clock or what was saved beside it: a level's EXP
    // moves all the time. The live and the saved copy of one value are one.
    const set = new Set(targets.filter((_path, i) => !isBeside(todo[i])));
    const wentOn = targets.filter((_path, i) => hasMoved[i] && !todo[i].runs && !isBeside(todo[i]));
    if (wentOn.length && !moved) {
        const [path] = wentOn;
        const at = targets.indexOf(path);
        throw set.size === 1 ? movedOn(todo[at], now[at].value) : allMovedOn(new Set(wentOn).size);
    }

    // A thing only one place may hold (a chip) stays away while another place has it.
    const unless = todo.flatMap((entry) => entry.unless ?? []);
    const elsewhere = unless.length ? await readGgaMany(unless.map(({ path }) => path)) : [];
    const taken = unless.find(({ value }, i) => elsewhere[i]?.ok && matchesVerifiedValue(value, elsewhere[i].value));
    if (taken) throw new Error(taken.reason);

    // A value saved to both copies of the character in play goes back once, as the live copy had it: the game
    // keeps that one, so the saved copy's old value may be stale. Each write is refused in the game if the value
    // moved on from what was just checked (`expect`).
    const writes = [];
    targets.forEach((path, i) => {
        if (last.get(todo[i].path) !== i) return;
        const old = todo[first.get(todo[i].path)];
        const write = writes.find((entry) => entry.path === path);
        if (!write)
            writes.push({
                path,
                ...(wasNew(old) ? { remove: true } : { value: old.before }),
                ...(!goesOn[i] && { expect: now[i].value }),
            });
        else if (todo[i].live) write.value = old.before;
    });
    // A value of something that moves (a cog's stat, saved by its spot) goes back only while that thing is still there.
    // And only while the places just looked at hold what they did.
    const held = [];
    // One in the value's own list (the trap a time is of) is where that list is now, as the value itself.
    for (const entry of todo)
        for (const { path, value } of entry.still ?? [])
            held.push({
                path: listOf(path) === listOf(entry.path) ? await targetPath({ ...entry, path }, active) : path,
                value,
            });
    const still = stillWrites([
        ...held,
        ...unless.flatMap(({ path }, i) => (elsewhere[i]?.ok ? [{ path, value: elsewhere[i].value }] : [])),
    ]);
    // Values saved as one (a mob and the storage slot it left) go back as one too.
    if (still.length || todo.some((entry) => entry.together)) writes.forEach((write) => (write.together = true));
    // Which entries each write puts back; the server marks them once the game answered, and clears the totals.
    const undo = {
        id,
        entries: [
            ...still.map(() => null),
            ...writes.map(({ path }) => todo.filter((_entry, i) => targets[i] === path).map((entry) => entry.index)),
        ],
        back,
    };
    const clear = cachesOf(allTargets);
    let cleared;
    let after;
    try {
        // The game puts them back only while `active` is still the one in play, checked as it writes.
        if (writes.length)
            ({ cleared, after } = await writeManyVerified([...still, ...writes], {
                undo,
                clear,
                character: active ?? undefined,
            }));
    } catch (error) {
        const kept = new Set(
            (error.results ?? []).filter((result) => result.ok).map((result) => result.path.replace(/^gga\./, ""))
        );
        for (const { path } of still) kept.delete(path); // a check, not a value put back
        const changedNow = (error.results ?? [error]).some(
            (result) => (result.error ?? result.message) === "changed since"
        );
        if (moved && wentOn.length && changedNow) refusedAfterYes.add(id);
        // A value the game kept differently changed it too: the page reads it again.
        const mismatched = (error.results ?? []).some((result) => result.error === "Write mismatch");
        if (kept.size || changedNow || mismatched || (error.unsure && !error.unreachable))
            reloadPlaceOf(action, error.after);
        changesVersion.val++;
        if (error.noAnswer) throw error;
        if (error.unsure) {
            lastUndone.val = { id, done: false };
            throw again(MAYBE_UNDONE);
        }
        const missed = writes.length - kept.size;
        throw new Error(
            !error.results
                ? error.message || "not undone"
                : missed < writes.length
                  ? `${missed} of ${writes.length} not undone`
                  : changedNow
                    ? "changed since"
                    : "game kept the value"
        );
    }
    // Nothing to write: the Undo that put them back may not have got to the totals and the stats.
    if (!writes.length) {
        cleared = await clearCaches(allTargets);
        ({ after } = await markChangesUndone(id, back).catch((error) => {
            reloadPlaceOf(action);
            throw error;
        }));
    }
    reloadPlaceOf(action, after);
    lastUndone.val = { id, done: true };
    changesVersion.val++;
    const broke = writes.length ? await undoBroke(id) : "";
    const totals = !cleared || after?.ok === false ? TOTALS_NOT_CLEARED : "";
    if (broke) return { ...action, warning: `${broke}${totals.replace("Undone.", "")}` };
    return totals ? { ...action, warning: totals } : action;
};
