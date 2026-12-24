/**
 * History › Save copies (#32): the copies of the save the injector keeps (one per cloud save), as a timeline. Each line
 * is one copy of the character in play: its time and what changed since the copy before it ("Cards, Stamps, 3 more"),
 * grouped by day, today's open. Other characters' copies wait in one folded group at the end.
 *
 * A picked copy is compared, beside the list (detailSide.js), with the save now, one line per save key, the values the game moves by itself in one
 * closed line. Restore puts a key's values back, Restore all all of them. A restore is a fork, not an undo: the
 * injector copies the save first ("Before restore") and after ("Restored from 18:36"), and going back is restoring
 * "Before restore" like any other copy.
 */
import van from "../../vendor/van-1.6.0.js";
import { ago } from "../../utils/numberFormat.js";
import store from "../../state/store.js";
import { VIEWS } from "../../state/constants.js";
import { Icons } from "../../assets/icons.js";
import { compareSaveCopy, fetchCopiesSince, fetchSaveCopies, restoreSaveCopy } from "../../services/api.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";
import { AccountRow } from "./account/components/AccountRow.js";
import { ListPanel } from "./account/tabShared.js";
import { NO_CHARACTER, readCharacterInPlay } from "./account/accountShared.js";
import { clearCaches } from "./account/undo.js";
import { EmptyState } from "../EmptyState.js";
import { SHOWN, shown } from "./History.js";
import { beside, usePicked } from "./detailSide.js";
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

const { div, span, button } = van.tags;

export { copyName };

const values = (n) => `${n} ${n === 1 ? "value" : "values"}`;

// The game's names for the save keys a player changes, as the menu names their systems; any other key is split at
// its capitals ("AchieveReg" → "Achieve reg").
// ponytail: the keys players touch most; a key missing here still reads, only less nicely.
const KEY_NAMES = {
    AnvilPA: "Anvil production",
    AnvilPAstats: "Anvil stats",
    ArcadeUpg: "Arcade Shop",
    Atoms: "Atom Collider",
    BribeStatus: "Bribes",
    CauldronBubbles: "Bubbles",
    CauldronInfo: "Cauldrons",
    CauldronP2W: "Pay 2 Win",
    ChestMap: "Storage items",
    ChestQuantity: "Storage amounts",
    CogMap: "Cogs",
    CurrenciesOwned: "Currencies",
    Dream: "Equinox",
    EquipmentMap: "Equipment",
    Exp0: "EXP",
    FarmCrop: "Crops",
    FarmPlot: "Farming plots",
    FarmRank: "Farming ranks",
    FarmUpg: "Farming upgrades",
    ForgeItemQuantity: "Forge",
    GemItemsPurchased: "Gem shop",
    GemsOwned: "Gems",
    GemsPacksPurchased: "Gem packs",
    ServerGemsReceived: "Gems received",
    Holes: "Hole",
    ItemMap: "Inventory items",
    ItemQuantity: "Inventory amounts",
    KRbest: "Killroy",
    Lab: "Laboratory",
    Lv0: "Levels",
    MoneyBANK: "Money bank",
    Ninja: "Sneaking",
    OptionsList: "Character options",
    OptionsListAccount: "Account options",
    Pets: "Mobs",
    PetsStored: "Stored mobs",
    PlayerDATABASE: "Other characters",
    PostOfficeInfo: "Post Office",
    PrayersActive: "Prayers in use",
    PrayersUnlocked: "Prayers",
    Printer: "3D Printer",
    QuestComplete: "Quests",
    RoyalG: "Armory",
    SaltLick: "Salt Lick",
    ShrineInfo: "Shrines",
    SkillLevels: "Talents",
    Spelunk: "Spelunking",
    StampLevel: "Stamps",
    StampLevelMAX: "Stamp max levels",
    StarSignProg: "Star sign progress",
    StarSignsUnlocked: "Star Signs",
    StatueG: "Statue tiers",
    StatueLevels: "Statues",
    Summon: "Summoning",
    Sushi: "Sushi Station",
    Territory: "Mob territory",
    Tess: "Tesseract",
    TotemInfo: "Worship",
    TowerInfo: "Construction",
    UpgVault: "Upgrade Vault",
    WeeklyBoss: "Weekly Bosses",
};
export const keyName = (key) =>
    KEY_NAMES[key] ?? key.replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/ (\w)/g, (_, c) => ` ${c.toLowerCase()}`);

/** What changed since the copy before, as a line says it: "Cards, Stamps, 3 more". */
const sinceText = (since) => {
    if (!since) return "";
    if (since.first) return "Oldest copy";
    const names = [...new Set(since.keys.map(({ key }) => keyName(key)))];
    if (!names.length) return since.itself ? "Game's own progress" : "Same as before";
    return names.length <= 3 ? names.join(", ") : `${names[0]}, ${names[1]}, ${names.length - 2} more`;
};

/** What a restore's or a fix's own copy says in the list; "" for a copy of a cloud save. */
export const labelText = (label) =>
    label?.kind === "before"
        ? "Before restore"
        : label?.kind === "fix"
          ? "Before fix"
          : label?.kind === "restored"
            ? `Restored from ${label.from ? copyName(label.from) : "a copy"}`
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
    return { ...answer, warning: cleared ? null : "Restored. Totals may be off. Refresh." };
};

/** The compare's lines: the player's own changes by key, and the values the game moved by itself by key. */
const sortGroups = (groups) => {
    const own = [];
    const itself = [];
    for (const { key, changes } of groups) {
        const mine = changes.filter((change) => !change.onItsOwn);
        const moved = changes.filter((change) => change.onItsOwn);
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
    return "Can't be restored";
};

// Where a value sits under its key, without the game's map wrapper: "Cards[0].h.mob0" → "0 › mob0".
const placeIn = (path, key) =>
    path
        .slice(key.length)
        .split(/[.[\]]+/)
        .filter((part) => part && part !== "h")
        .join(" › ");

/** One value: where it sits, the copy's value (what Restore puts back), and the value now, smaller. */
const Value = (change, key, markKept) => {
    const copy = shown(change.copy);
    const now = shown(change.now);
    return div(
        { class: `save-value ${change.restorable ? "" : "is-kept"}` },
        span({ class: "save-value__place", title: change.path }, placeIn(change.path, key) || keyName(key)),
        span({ class: "save-value__copy", title: copy.full }, copy.text),
        span({ class: "save-value__now", title: now.full }, `now ${now.text}`),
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
        const { ok, results, before, afterError, warning } = await restoreCopy(copy, select);
        const missed = results.filter((entry) => !entry.ok).length;
        const text = !before
            ? "Already the same."
            : results.some((entry) => entry.error === "changed since")
              ? "Gems came in just now. Try again."
              : missed === results.length
                ? "Couldn't restore. Try again."
                : `${missed ? `${missed} of ${results.length} not restored. ` : ""}${warning ?? `Restored ${what}.`} “Before restore” on top undoes it.${afterError ? " Its copy after couldn't be saved." : ""}`;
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
            const { groups } = await compareSaveCopy(copy.id);
            return { groups };
        },
        failedText: (error) =>
            /taken while playing/.test(error?.message ?? "")
                ? `Switch to ${copy.character} to compare.`
                : error?.message || "Couldn't read the save. Try again.",
        readingText: "Reading the save…",
        isSame: ({ groups }) => !groups.some((group) => group.changes.length),
        sameText: "Same as your save now.",
        lines: ({ groups }, restoreButton, openState) => {
            const { own, itself } = sortGroups(groups);
            const moved = itself.reduce((sum, group) => sum + group.changes.length, 0);
            return div(
                { class: "save-copy__keys" },
                ...(own.length
                    ? own.map((group) => keyRow(group, "", restoreButton, openState))
                    : [div({ class: "save-copy__note" }, "Only the game's own progress differs.")]),
                itself.length
                    ? OpenerRow({
                          name: "Game's own progress",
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
        allTitle: `Put back every value as it was at ${hhmm(copy.time)}`,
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
    const picked = usePicked("The picked copy", "Pick a copy to see what's different now.");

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
            if (ticket === newest) failed.val = error?.message || "Couldn't read the copies. Try again.";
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
                    title: "Save copies",
                    description: "A copy of your save at every cloud save.",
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
                        ? EmptyState({ failed: true, title: "Couldn't read the copies", subtitle: failed.val })
                        : loaded.val && !count.val
                          ? EmptyState({
                                title: "No copies yet",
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
