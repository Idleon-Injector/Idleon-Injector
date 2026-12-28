/**
 * History › Backups (#32): the copies of the save the injector keeps (one per cloud save), as a timeline. Each line is one
 * backup of the character in play: its time and what changed since the one before it ("Cards, Stamps and 3 more"), grouped
 * by day, today's open. Other characters' backups wait in one folded group at the end.
 *
 * A picked backup is compared, beside the list (detailSide.js), with the save now: "Go back to this" on top puts all of it
 * back, and under it stands what is different, one line per save key with its own Put back, the values the game moves by
 * itself in one closed line. Going back is a fork, not an undo: the injector copies the save first ("Before restore") and
 * after ("Restored from 18:36"), and returning is going back to "Before restore" like any other backup.
 */
import van from "../../vendor/van-1.6.0.js";
import { ago } from "../../utils/numberFormat.js";
import store from "../../state/store.js";
import { VIEWS } from "../../state/constants.js";
import { Icons } from "../../assets/icons.js";
import { compareSaveCopy, fetchCopiesSince, fetchSaveCopies, readCList, restoreSaveCopy } from "../../services/api.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";
import { AccountRow } from "./account/components/AccountRow.js";
import { ListPanel } from "./account/tabShared.js";
import { NO_CHARACTER, readCharacterInPlay } from "./account/accountShared.js";
import { clearCaches } from "./account/undo.js";
import { EmptyState } from "../EmptyState.js";
import { listsFor, wordsOf } from "../../services/changeWords.js";
import { SHOWN } from "./History.js";
import { keyName, keysText, placeName } from "./saveKeyNames.js";
import { beside, usePicked } from "./detailSide.js";
import { changesVersion } from "../../services/changeLog.js";
import { brokeWords } from "./saveProblems.js";
import {
    CompareBody,
    CopyLine,
    DayList,
    byDay,
    copies,
    copyName,
    dayName,
    hhmm,
    isToday,
    keepInView,
} from "./copyShared.js";

const { div, span, button, p } = van.tags;

export { copyName };

const values = (n) => `${n} ${n === 1 ? "value" : "values"}`;

/** What changed since the backup before, as a line says it: "Cards, Stamps and 3 more". */
const sinceText = (since) => {
    if (since === null) return "Can't be read";
    if (!since) return "";
    if (since.first) return "Oldest backup";
    if (since.keys.length) return keysText(since.keys.map(({ key }) => key));
    return since.itself ? "Only what the game does by itself" : "Same as before";
};

/** What a restore's or a fix's own copy says in the list; "" for a copy of a cloud save. */
export const labelText = (label) =>
    label?.kind === "before"
        ? "Before restore"
        : label?.kind === "fix"
          ? "Before fix"
          : label?.kind === "restored"
            ? `Restored from ${label.from ? copyName(label.from) : "a backup"}`
            : "";

/**
 * Put back a copy's selected values ("all" or paths from the compare), on the copy's character only. Resolves to the
 * server's answer ({ ok, results, before, after }, `before` null when nothing differed any more) with `warning` when
 * the game's cached totals weren't cleared. A gem bought a moment ago refuses the whole restore ("changed since").
 */
export const restoreCopy = async (copy, select) => {
    const answer = await restoreSaveCopy(copy.id, select);
    // The values that landed (or that the game kept differently) change the totals built from them.
    const cleared = await clearCaches(
        answer.results
            .filter((result) => result.ok || result.error === "Write mismatch")
            .map((result) => result.path.replace(/^gga\./, ""))
    );
    changesVersion.val++; // a line about what a change broke looks again
    return { ...answer, warning: cleared ? null : "Restored. Totals may be off. Refresh." };
};

// An item is its code, its amount and its stats, each in a list of its own: one line, put back together. An item without its
// amount breaks the game's item bar, and one with another's stats keeps those.
const ONE_LINE = {
    ItemQuantity: "InventoryOrder",
    ItemMap: "InventoryOrder",
    LockedSlots: "InventoryOrder",
    ChestQuantity: "ChestOrder",
    ChestMap: "ChestOrder",
    InvStorageUsed: "ChestOrder",
    EquipmentQuantity: "EquipmentOrder",
    EquipmentMap: "EquipmentOrder",
    ObolEquippedMap: "ObolEquippedOrder",
    ObolInventoryOrder: "ObolEquippedOrder",
    ObolInventoryMap: "ObolEquippedOrder",
    CogMap: "CogOrder",
};
const ITEM_LINES = new Set(Object.values(ONE_LINE));
const inLines = (groups) => {
    const lines = new Map();
    for (const { key, changes } of groups) {
        const line = ONE_LINE[key] ?? key;
        lines.set(line, [...(lines.get(line) ?? []), ...changes]);
    }
    return [...lines].map(([key, changes]) => ({ key, changes }));
};

/** The compare's lines: the player's own changes by key, and the values the game moved by itself by key. */
const sortGroups = (groups) => {
    const own = [];
    const itself = [];
    for (const { key, changes } of inLines(groups)) {
        let mine = changes.filter((change) => !change.onItsOwn);
        let moved = changes.filter((change) => change.onItsOwn);
        // Items whose amounts moved by themselves (loot): the amounts go back with the items.
        if (mine.length && ITEM_LINES.has(key)) [mine, moved] = [changes, []];
        if (mine.length) own.push({ key, changes: mine });
        if (moved.length) itself.push({ key, changes: moved });
    }
    return { own, itself };
};

/** Why a key's values stay as they are, when none of them can be restored; "" when some can. */
const keptBecause = (changes) => {
    if (changes.some((change) => change.restorable)) return "";
    if (changes.some((change) => change.gemsBought)) return "Gems bought since";
    if (changes.every((change) => change.neverRestored)) return "The game keeps count";
    if (changes.some((change) => change.newer)) return "From a game update";
    return "Can't be restored";
};

// What the values' names are read from: the cheat list and the game's own lists (changeWords.js), kept once read.
const lists = {};
const readLists = async (groups) => {
    const paths = groups.flatMap(({ changes }) => changes.map(({ path }) => ({ path })));
    await Promise.all(
        listsFor(paths)
            .filter((name) => !lists[name])
            .map(async (name) => (lists[name] = (await readCList(name).catch(() => null)) ?? undefined))
    );
};

/** One value: what it is, the backup's value (what Put back brings), and the value now, smaller. */
const Value = (change, key, markKept) => {
    const missing = change.now === undefined;
    const words = wordsOf(
        { path: change.path, hasBefore: true, before: change.copy, after: change.now },
        { ...lists, cheats: store.data.cheats ?? [] }
    );
    return div(
        { class: `save-value ${change.restorable ? "" : "is-kept"}` },
        span({ class: "save-value__place" }, words.name || placeName(change.path)),
        span(
            { class: "save-value__copy" },
            change.gone ? "None" : (words.before ?? (words.after === null ? "Different" : ""))
        ),
        span({ class: "save-value__now" }, missing ? "now none" : words.after === null ? "" : `now ${words.after}`),
        span({ class: "save-value__kept" }, markKept && !change.restorable ? "kept" : "")
    );
};

const Values = (changes, key, markKept) => {
    const rows = changes.map((change) => Value(change, key, markKept));
    const more = rows.splice(SHOWN);
    const moreOpen = van.state(false);
    return div(
        { class: "save-values" },
        ...rows,
        more.length
            ? div(
                  button(
                      {
                          type: "button",
                          class: "save-values__more",
                          "aria-expanded": () => String(moreOpen.val),
                          onclick: () => (moreOpen.val = !moreOpen.val),
                      },
                      () => (moreOpen.val ? "Fewer" : `${more.length} more`)
                  ),
                  () => (moreOpen.val ? div(...more) : span())
              )
            : null
    );
};

let opened = 0;
/** A line that opens what's under it (a key's values, the game's own progress): the shared row with its opener. */
const OpenerRow = ({ name, note, open, controls = null, rowClass = "", body }) => {
    const id = `save-open-${++opened}`;
    const row = AccountRow({
        rowClass: () => `${rowClass} ${open.val ? "is-open" : ""}`,
        info: button(
            {
                type: "button",
                class: "row-opener save-key__toggle",
                "aria-expanded": () => String(open.val),
                "aria-controls": id,
                onclick: () => (open.val = !open.val),
            },
            span(
                { class: "account-row__titles" },
                span({ class: "account-row__bonus save-key__name" }, name),
                span({ class: "account-row__name save-key__count" }, note)
            )
        ),
        controls,
    });
    row.append(div({ id, class: "save-key__under", hidden: () => !open.val }, () => (open.val ? body() : span())));
    return row;
};

/** One opened copy: what differs from the save now, by key, with Restore per key and Restore all. */
const CopyBody = (copy, onRestored) => {
    const restore = async (select, name) => {
        const what = name === "all" ? "everything" : keyName(name);
        const { ok, results, stayed, before, afterError, cloudSaved, broken, warning } = await restoreCopy(
            copy,
            select
        );
        const missed = results.filter((entry) => !entry.ok).length;
        const still = stayed.length ? ` Still different: ${keysText(stayed.map(({ key }) => key))}.` : "";
        const broke = brokeWords(broken);
        const done = still && name === "all" ? "Restored." : `Restored ${what}.`;
        const text = !before
            ? still.trim() || "Already the same."
            : results.some((entry) => entry.error === "changed since")
              ? "Gems came in just now. Try again."
              : missed === results.length
                ? "Couldn't restore. Try again."
                : `${warning ?? done}${still}${broke && ` ${broke}`} “Before restore” on top undoes it.${afterError ? " Its copy after couldn't be saved." : ""}${cloudSaved === false ? " Not saved yet: keep the game open." : ""}`;
        return { text, refused: !ok };
    };

    const keyRow = ({ key, changes }, prefix, restoreButton, openState) => {
        const restorable = changes.filter((change) => change.restorable);
        const why = keptBecause(changes);
        return OpenerRow({
            name: keyName(key),
            note: why ? `${values(changes.length)} · ${why}` : values(changes.length),
            open: openState(`${prefix}${key}`),
            rowClass: `save-key ${why ? "is-kept" : ""}`,
            controls: why
                ? span({ class: "save-key__kept" }, "Kept")
                : restoreButton(
                      restorable.map((change) => change.path),
                      key,
                      `Put back ${values(restorable.length)} as they were at ${hhmm(copy.time)}`
                  ),
            body: () => Values(changes, key, !why),
        });
    };

    return CompareBody({
        read: async () => {
            const { groups, otherGame } = await compareSaveCopy(copy.id);
            await readLists(groups);
            return { groups, otherGame };
        },
        failedText: (error) =>
            /taken while playing/.test(error?.message ?? "")
                ? `Switch to ${copy.character} to compare.`
                : error?.message || "Couldn't read the save. Try again.",
        readingText: "Reading the save…",
        isSame: ({ groups }) => !groups.some((group) => group.changes.length),
        sameText: "Same as your save now.",
        lines: ({ groups, otherGame }, restoreButton, openState) => {
            const { own: differs, itself } = sortGroups(groups);
            // What can be put back first, then what stays as it is.
            const stays = ({ changes }) => Boolean(keptBecause(changes));
            const own = [...differs.filter((group) => !stays(group)), ...differs.filter(stays)];
            const moved = itself.reduce((sum, group) => sum + group.changes.length, 0);
            return div(
                { class: "save-copy__keys" },
                otherGame
                    ? p({ class: "save-copy__note" }, "From another game version. What the update added stays.")
                    : null,
                p({ class: "save-copy__heading" }, "Different now"),
                ...(own.length
                    ? own.map((group) => keyRow(group, "", restoreButton, openState))
                    : [div({ class: "save-copy__note" }, "Only what the game does by itself.")]),
                itself.length
                    ? OpenerRow({
                          name: "What the game does by itself",
                          note: values(moved),
                          open: openState("\u0000itself"),
                          rowClass: "save-key is-itself",
                          body: () =>
                              div(
                                  { class: "save-copy__itself" },
                                  ...itself.map((g) => keyRow(g, "own:", restoreButton, openState))
                              ),
                      })
                    : null
            );
        },
        canRestore: ({ groups }) => groups.some((group) => group.changes.some((change) => change.restorable)),
        restore,
        allQuestion: `Put your whole save back to ${copyName(copy.time)}?`,
        allTitle: `Put back every value as it was at ${hhmm(copy.time)}`,
        allNote: "Your save now is kept first, as “Before restore” on top.",
        onRestored,
    });
};

/**
 * One copy in the timeline: its time, what changed since the copy before, and on the right how long ago (today) or
 * what a restore's copy is. A copy of another character names the character and its day instead, and doesn't open.
 */
const CopyRow = (copy, active, picked, since, onRestored) => {
    const mine = () => active.val !== null && copy.character === active.val;
    const isOpen = () => picked.is(copy.id) && mine();
    return CopyLine({
        copy,
        what: () => (active.val === null || mine() ? sinceText(since.val) : copy.character),
        quiet: () => mine() && Boolean(since.val) && (since.val.first || !since.val.keys.length),
        when: () =>
            mine() || active.val === null
                ? labelText(copy.label) || (isToday(copy.time) ? ago(copy.time) : "")
                : dayName(copy.time),
        isOpen,
        toggle: (event) => picked.press(copy.id, event),
        keep: picked.keep,
        body: () => CopyBody(copy, onRestored),
        opens: mine,
        other: () => !mine(),
    });
};

export const SaveCopies = () => {
    const loaded = van.state(false);
    const failed = van.state("");
    const warning = van.state("");
    const count = van.state(0);
    const active = van.state(null);
    const picked = usePicked("The picked backup", "Pick one to see what's different now.");

    // What changed in each copy since the one before, asked for a group's copies when it opens, newest first.
    const sinceOf = new Map(); // id -> state: undefined until asked, then the answer (null when unreadable)
    const asked = new Set();
    const askSince = async (ids) => {
        const wanted = ids.filter((id) => !asked.has(id));
        wanted.forEach((id) => asked.add(id));
        for (let i = 0; i < wanted.length; i += 25) {
            const chunk = wanted.slice(i, i + 25);
            try {
                const { since } = await fetchCopiesSince(chunk);
                for (const id of chunk) if (sinceOf.has(id)) sinceOf.get(id).val = since[id] ?? null;
            } catch {
                // Not said: the lines still work without it, and the next opening asks again, for this batch and
                // the ones after it.
                wanted.slice(i).forEach((id) => asked.delete(id));
                return;
            }
        }
    };

    // One folding group per day, newest first, today's open; other characters' copies in one group at the end.
    const days = DayList({ onOpen: (ids) => void askSince(ids) });
    const sync = (all) => {
        const mine = all.filter((copy) => active.val === null || copy.character === active.val);
        const others = all.filter((copy) => active.val !== null && copy.character !== active.val);
        const groups = byDay(mine).map(([key, inGroup]) => [
            key,
            {
                name: dayName(inGroup[0].time),
                note: copies(inGroup.length),
                startOpen: isToday(inGroup[0].time),
                items: inGroup,
            },
        ]);
        if (others.length)
            groups.push([
                "\u0000other",
                {
                    name: "Other characters",
                    note: `${copies(others.length)} · switch to open`,
                    startOpen: false,
                    items: others,
                },
            ]);
        days.sync(
            groups,
            (copy) => {
                sinceOf.set(copy.id, van.state(undefined));
                return CopyRow(copy, active, picked, sinceOf.get(copy.id), () => void load());
            },
            (id) => {
                sinceOf.delete(id);
                if (picked.openId.val === id) picked.openId.val = null;
            }
        );
    };

    let newest = 0;
    const load = async () => {
        const ticket = ++newest;
        try {
            const [saved, inPlay] = await Promise.all([
                fetchSaveCopies(),
                readCharacterInPlay().catch((error) => {
                    if (error.message === NO_CHARACTER) return null;
                    throw error;
                }),
            ]);
            if (ticket !== newest) return;
            active.val = inPlay;
            // A restore's two copies go on top: the open copy stays where it is on screen, under the pointer.
            const openRow = days.rows.get(picked.openId.val);
            const wasAt = openRow?.getBoundingClientRect().top;
            sync(saved.copies);
            // Beside the list the detail stays where it is by itself.
            if (!beside.val) keepInView(openRow, wasAt);
            count.val = saved.copies.length;
            warning.val = saved.warning ?? "";
            failed.val = "";
        } catch (error) {
            if (ticket === newest) failed.val = error?.message || "Couldn't read the backups. Try again.";
        } finally {
            if (ticket === newest) loaded.val = true;
        }
    };

    // Read the list whenever the tab opens: a copy comes every few minutes, and a restore or undo elsewhere changes
    // what an open compare shows, so it closes.
    van.derive(() => {
        if (store.app.activeTab !== VIEWS.SAVE_COPIES.id) return;
        picked.openId.val = null;
        void load();
    });

    return div(
        { id: VIEWS.SAVE_COPIES.id, class: "tab-pane account-tab-layout" },
        div(
            { class: "account-sub-tab-content" },
            div(
                { class: "account-sub-tab-pane active history-pane save-copies-page" },
                AccountTabHeader({
                    title: "Backups",
                    description: "Something broke? Go back to an earlier save.",
                }),
                () =>
                    warning.val
                        ? div({ class: "save-copy__warning", role: "status" }, Icons.Warning(), span(warning.val))
                        : span(),
                () =>
                    loaded.val && !failed.val && count.val && active.val === null
                        ? div({ class: "save-copies__none" }, `${NO_CHARACTER} Pick one to compare.`)
                        : span(),
                () =>
                    failed.val
                        ? EmptyState({ failed: true, title: "Couldn't read the backups", subtitle: failed.val })
                        : loaded.val && !count.val
                          ? EmptyState({
                                title: "No backups yet",
                                subtitle: "Each cloud save leaves one here.",
                            })
                          : span(),
                div(
                    { class: "save-copies__panel", hidden: () => !count.val },
                    ListPanel({ body: days.list }),
                    picked.side
                )
            )
        )
    );
};
