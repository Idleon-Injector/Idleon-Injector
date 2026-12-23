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
import {
    SAVED_TO_LIVE,
    changesVersion,
    parseSavedPath,
    reloadPlace,
    savedPlaceOf,
} from "../../../services/changeLog.js";
import { MOVED_PAGES } from "../../../menu/menuModel.js";
import { formatNumber } from "../../../utils/numberFormat.js";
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

// The page the action was made on shows the game's values again (Pages and the area views listen); an action from
// before a page moved into the Automation section reloads it where it is now.
const reloadPlaceOf = (action) =>
    (reloadPlace.val = { ...action.place, page: MOVED_PAGES[action.place?.page] ?? action.place?.page });

// The game's cached totals that a page's save clears, by the values they are built from. Undo clears them here,
// since the page may not be open. ponytail: one row per page that clears a cache; add a row with each new one.
const CACHES = [
    [/^Bubba\[[12]\](\[|$)/, "DNSM.h.Bubba_LVzAll"],
    [/^Research\[16\](\[|$)/, "DNSM.h.CellLV_tot"],
    [/^Research\[17\](\[[89]\])?$/, "DNSM.h.JellySlotz"],
    [/^Spelunk\[49\](\[|$)/, "DNSM.h.PaletteBonz"],
    [/^OptionsListAccount\[319\]$|^Summon\[1\](\[|$)/, "DNSM.h.SummWinBonus"],
    [/^Grimoire(\[|$)/, "DNSM.h.GrimoireTotLV"],
    [/^MapBon(\[|$)/, "DNSM.h.ArcMultBon"],
    [/^OptionsListAccount\[670\]$/, "DNSM.h.CelSkl_T"],
    // Stuff2("ResFund_BonTOT") counts the bonuses again when this is gone.
    [/^ResFund(\[|$)/, "DNSM.h.ResFund_TOT"],
];
// Resolves to false when the game didn't clear one: the values are back by then, so that is a warning, not a
// failure, and nothing is tried again (a Refresh reads the totals the game holds).
export const clearCaches = (paths) => {
    const caches = CACHES.filter(([pattern]) => paths.some((path) => pattern.test(path))).map(([, cache]) => cache);
    return Promise.all(caches.map((cache) => deleteGga(cache))).then(
        () => true,
        () => false
    );
};

/** What an undo says when it landed but the game's cached totals weren't cleared. */
export const TOTALS_NOT_CLEARED = "Undone. Totals may be off. Refresh.";

/**
 * Undo every entry of the action not undone yet. Resolves to the action (with `warning` when the cached totals
 * weren't cleared: its entries are undone, so there is nothing to try again); rejects with an Error whose message
 * is the reason, short enough to show beside a field. Nothing is written when a value changed since, so a
 * refused undo leaves the game as it was (and the entry in the log). Once any old value is back, the page it
 * was made on reads the game again, even when the rest is refused.
 */
export const undoAction = async (id) => {
    const { actions } = await fetchChanges();
    const action = actions.find((entry) => entry.id === id);
    if (!action) throw new Error("no longer in History");
    const all = action.entries.filter((entry) => !entry.undone);
    if (!all.length) throw new Error("already undone");
    // The game may still take it: what it holds now says nothing yet.
    if (all.some((entry) => entry.waiting)) throw new Error("still saving");
    const indexes = all.map((entry) => entry.index);
    let todo = all;
    if (todo.some((entry) => !entry.hasBefore)) throw new Error("old value unknown");

    // At character select no one is in play: a character's live values there are placeholders the game drops.
    const active = await readCharacterInPlay().catch((error) => {
        if (error.message === NO_CHARACTER) return null;
        throw new Error("can't tell who is in play");
    });
    // Without who is in play, a character's value could go to its saved copy while the game keeps the live one.
    if (active === null && todo.some((entry) => entry.character !== null)) throw new Error(NO_CHARACTER);
    let targets = [];
    for (const entry of todo) targets.push(await targetPath(entry, active));
    let now = await readGgaMany(targets);

    // A save nobody knows the end of (`unsure`) didn't land when the game still holds the old value: nothing to put
    // back. From the last one, as the save before it is then the one the value is from.
    const open = todo.map(() => true);
    for (let i = todo.length - 1; i >= 0; i--) {
        const { unsure, before, after } = todo[i];
        const later = targets.some((path, j) => j > i && open[j] && path === targets[i]);
        if (unsure && !later && now[i]?.ok)
            open[i] = !matchesVerifiedValue(before, now[i].value) || matchesVerifiedValue(after, now[i].value);
    }
    [todo, targets, now] = [todo, targets, now].map((list) => list.filter((_item, i) => open[i]));
    // One that may have landed, with a newer save of the same value: whose value it holds can't be told.
    const unsurePaths = new Map(todo.flatMap((entry, i) => (entry.unsure ? [[targets[i], entry.index]] : [])));
    if (unsurePaths.size) {
        const others = actions.filter((other) => other !== action).flatMap((other) => other.entries);
        for (const entry of others) {
            if (entry.undone || (active === null && entry.character !== null)) continue;
            const path = await targetPath(entry, active).catch(() => null);
            if (!(entry.index > unsurePaths.get(path))) continue;
            reloadPlaceOf(action);
            throw new Error("changed since");
        }
    }

    // An action can save one value twice (the Wardrobe saves a loadout, then its food stacks): the first old value
    // goes back, and only the last new value is checked.
    const first = new Map();
    const last = new Map();
    todo.forEach((entry, i) => {
        if (!first.has(entry.path)) first.set(entry.path, i);
        last.set(entry.path, i);
    });
    const changed = todo.filter(
        (entry, i) =>
            last.get(entry.path) === i &&
            (!now[i]?.ok || !((entry.runs && !entry.unsure) || matchesVerifiedValue(entry.after, now[i].value)))
    );
    // A value that moved on: the page reads the game again, so its rows show what the game holds now.
    if (changed.length) reloadPlaceOf(action);
    if (changed.length === 1 && all.length === 1) throw new Error(`changed since: now ${shortValue(now[0].value)}`);
    if (changed.length) throw new Error(`${changed.length} of ${all.length} changed since`);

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
        const { before } = todo[first.get(todo[i].path)];
        const write = writes.find((entry) => entry.path === path);
        if (!write) writes.push({ path, value: before, ...(!todo[i].runs && { expect: now[i].value }) });
        else if (todo[i].live) write.value = before;
    });
    // A value of something that moves (a cog's stat, saved by its spot) goes back only while that thing is still there.
    // And only while the places just looked at hold what they did.
    const still = stillWrites([
        ...todo.flatMap((entry) => entry.still ?? []),
        ...unless.flatMap(({ path }, i) => (elsewhere[i]?.ok ? [{ path, value: elsewhere[i].value }] : [])),
    ]);
    // Values saved as one (a mob and the storage slot it left) go back as one too.
    if (still.length || todo.some((entry) => entry.together)) writes.forEach((write) => (write.together = true));
    try {
        // The game puts them back only while `active` is still the one in play, checked as it writes.
        if (writes.length)
            await writeManyVerified([...still, ...writes], { log: false, character: active ?? undefined });
    } catch (error) {
        const kept = new Set(
            (error.results ?? []).filter((result) => result.ok).map((result) => result.path.replace(/^gga\./, ""))
        );
        for (const { path } of still) kept.delete(path); // a check, not a value put back
        const landed = todo.filter((_entry, i) => kept.has(targets[i])).map((entry) => entry.index);
        const moved = (error.results ?? []).some((result) => result.error === "changed since");
        // A value the game kept differently changed it too: the page reads it again.
        const mismatched = (error.results ?? []).some((result) => result.error === "Write mismatch");
        if (kept.size || moved || mismatched || (error.unsure && !error.unreachable)) reloadPlaceOf(action);
        if (landed.length) await markChangesUndone(id, landed);
        // Nobody knows if the old values are back: the next Undo looks at what the game holds then.
        if (error.unsure) await markChangesUndone(id, indexes, { unsure: true }).catch(() => {});
        changesVersion.val++;
        // A value the game kept differently was still written, so the totals built from it are cleared too.
        await clearCaches(
            (error.results ?? [])
                .filter((result) => result.ok || result.error === "Write mismatch")
                .map((result) => result.path.replace(/^gga\./, ""))
        );
        const missed = writes.length - kept.size;
        throw new Error(
            !error.results
                ? error.message || "not undone"
                : missed < writes.length
                  ? `${missed} of ${writes.length} not undone`
                  : moved
                    ? "changed since"
                    : "game kept the value"
        );
    }
    reloadPlaceOf(action);
    await markChangesUndone(id, indexes);
    changesVersion.val++;
    if (!(await clearCaches(writes.map((write) => write.path)))) return { ...action, warning: TOTALS_NOT_CLEARED };
    return action;
};
