/**
 * History › Config copies: the copies of config.custom.js the injector keeps (one per burst of settings changes), as a
 * timeline like Save copies. Each line is one copy: its time and which settings changed since the copy before it
 * ("Automation › Fountain, Shops, 2 more", by the menu's names), grouped by day, today's open. "Before 3.0" is the file
 * an older injector wrote, kept once.
 *
 * Opening a copy compares it with the settings now, one line per setting: the copy's value, and the value now under
 * it. Restore puts one setting back, Restore all all of them, through the same save as the Settings page, so the game
 * gets them too. A restore is a fork, not an undo: the injector copies the file first ("Before restore") and after
 * ("Restored from 18:36"), and going back is restoring "Before restore" like any other copy.
 */
import van from "../../vendor/van-1.6.0.js";
import store from "../../state/store.js";
import { VIEWS } from "../../state/constants.js";
import { Icons } from "../../assets/icons.js";
import { compareConfigCopy, fetchConfigCopies, restoreConfigCopy } from "../../services/api.js";
import { configDescriptions } from "../../config/configDescriptions.js";
import { settingLabel } from "../SystemCheats.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";
import { AccountRow } from "./account/components/AccountRow.js";
import { ListPanel } from "./account/tabShared.js";
import { EmptyState } from "../EmptyState.js";
import { TABS, headingOf, injectorLabel, tabOf } from "./Config.js";
import {
    CompareBody,
    CopyLine,
    DayList,
    ago,
    byDay,
    copies,
    copyName,
    dayName,
    hhmm,
    isToday,
    keepInView,
} from "./copyShared.js";

const { div, span } = van.tags;

const BEFORE_3 = "before-3.0";

// The Automation section's page for each automation setting (its key without Saving, Target and the like).
const AUTOMATION_PAGES = {
    pets: "Pets",
    refinery: "Refinery",
    gaming: "Gaming",
    shops: "Shops",
    gemshop: "Gem shop",
    orion: "Clickers",
    poppy: "Clickers",
    tarpit: "Clickers",
    bubba: "Clickers",
    bubbles: "Alchemy",
    construction: "Construction",
    kitchen: "Cooking",
    kitchens: "Cooking",
    meals: "Cooking",
    sneaking: "Sneaking",
    summoning: "Summoning",
    fountain: "Fountain",
    grimoire: "Masterclasses",
    compass: "Masterclasses",
    tesseract: "Masterclasses",
    armory: "Masterclasses",
    statues: "Masterclasses",
    vault: "Upgrade Vault",
    traps: "Critter Traps",
};
const automationPage = (key) =>
    AUTOMATION_PAGES[key.replace(/(Saving|Target|LinearLevel|AutoHarvest|AutoDig|MinReady)$/, "")] ??
    key.charAt(0).toUpperCase() + key.slice(1);

const AREA_ORDER = [...TABS.map((tab) => tab.label), "Home"];
/**
 * Where a setting lives in the menu, as `{ area, group }`: the Settings page's tab ("World 1", "Automation",
 * "Startup", "Injector") and, inside it, the system or page it belongs to ("Fountain", "Stamps"); "" for none.
 */
const placeOf = (keys) => {
    if (keys[0] === "startupCheats") return { area: "Startup", group: "" };
    if (keys[0] === "injectorConfig")
        return keys[1] === "pinnedCheats" ? { area: "Home", group: "Pins" } : { area: "Injector", group: "" };
    const path = keys.slice(1);
    const area = TABS.find((tab) => tab.id === tabOf(path[0])).label;
    if (path[0] === "automation") return { area, group: automationPage(path[1]) };
    const group = headingOf(path, configDescriptions[`cheatConfig.${path.join(".")}`] ?? "");
    return { area, group: group === area ? "" : group };
};
const placeText = ({ area, group }) => (area === "Startup" ? "Startup cheats" : group ? `${area} › ${group}` : area);

/** What changed since the copy before, as a line says it: "Automation › Fountain, Shops, 2 more". */
const sinceText = (since) => {
    if (!since) return "";
    if (since.first) return "Oldest copy";
    const places = new Map();
    for (const keys of since.paths) {
        const place = placeOf(keys);
        places.set(`${place.area} › ${place.group}`, place);
    }
    const sorted = [...places.values()].sort((a, b) => AREA_ORDER.indexOf(a.area) - AREA_ORDER.indexOf(b.area));
    if (!sorted.length) return "Same as before";
    const names = sorted.map((place, i) =>
        i && sorted[i - 1].area === place.area && place.group ? place.group : placeText(place)
    );
    return names.length <= 3 ? names.join(", ") : `${names[0]}, ${names[1]}, ${names.length - 2} more`;
};

/** What a copy is, on the right of its line: a restore's own copy, or the file from before 3.0; "" for a save's. */
const labelText = (label) =>
    label?.kind === "before"
        ? "Before restore"
        : label?.kind === BEFORE_3
          ? "Before 3.0"
          : label?.kind === "restored"
            ? `Restored from ${label.from === BEFORE_3 ? "Before 3.0" : label.from ? copyName(label.from) : "a copy"}`
            : "";

/** A setting's plain name, as the Settings page names it, cut before its details ("Fountain upgrades to buy"). */
const nameOf = (keys) => {
    if (keys[0] === "startupCheats") return keys[1];
    if (keys[0] === "injectorConfig")
        return keys[1] === "pinnedCheats"
            ? "Pinned cheats"
            : injectorLabel(
                  keys[keys.length - 1],
                  configDescriptions[`injectorConfig.${keys.slice(1).join(".")}`] ?? ""
              );
    const key = keys.join(".");
    const description = configDescriptions[key];
    // An entry of a map a page fills (the Wardrobe's golden food per character): its own key.
    if (description === undefined && configDescriptions[keys.slice(0, -1).join(".")] !== undefined)
        return keys[keys.length - 1];
    return settingLabel(key, description ?? "").split(/[,;]\s/)[0] || keys[keys.length - 1];
};

const oneLine = (text) => text.replace(/\s+/g, " ").replace(/, }/g, " }");

/**
 * A value as the config file writes it, on one line and cut short; the title has it all. When the two
 * values differ late (a long list), both start a word or two before where they differ, or at the entry
 * one of them has more.
 */
const shownValue = (text, other) => {
    if (text === undefined) return { text: "—", full: "Not set" };
    const line = oneLine(text);
    const against = other === undefined ? "" : oneLine(other);
    let differ = 0;
    while (differ < line.length && line[differ] === against[differ]) differ++;
    let from = 0;
    if (other !== undefined && differ > 14) {
        from = line.startsWith(", {", differ) ? differ + 2 : line.lastIndexOf("{", differ);
        if (from < differ - 12) {
            const space = line.indexOf(" ", differ - 12);
            from = space > -1 && space < differ ? space + 1 : differ - 12;
        }
    }
    const shown = `${from ? "…" : ""}${line.slice(from)}`;
    return { text: shown.length > 28 ? `${shown.slice(0, 27)}…` : shown, full: text };
};

/** One opened copy: one line per setting that differs from now, with Restore per setting and Restore all. */
const CopyBody = (copy, onRestored) => {
    const names = new Map(); // a line's restore name -> the setting's name, for what the restore says

    const restore = async (select, name) => {
        const answer = await restoreConfigCopy(copy.id, select).catch(() => {
            throw new Error("Couldn't restore. Try again.");
        });
        const missed = answer.results.filter((entry) => !entry.ok).length;
        const what = name === "all" ? "everything" : names.get(name);
        const text = !answer.before
            ? "Already the same."
            : missed === answer.results.length
              ? "Couldn't restore. Try again."
              : `${missed ? `${missed} of ${answer.results.length} not restored. ` : ""}Restored ${what}.${answer.gameKeptOld ? " The game kept its old settings until it reloads." : ""} “Before restore” on top undoes it.`;
        return { text, refused: !answer.ok };
    };

    const settingLine = (change, restoreButton) => {
        const name = change.path.join("\u0000");
        names.set(name, nameOf(change.path));
        const then = shownValue(change.copy, change.now);
        const now = shownValue(change.now, change.copy);
        const why = change.restorable ? "" : change.copy === undefined ? "Not in this copy" : "Not a setting now";
        return AccountRow({
            rowClass: `save-key config-setting ${why ? "is-kept" : ""}`,
            info: div(
                { class: "config-setting__info" },
                span(
                    { class: "account-row__titles" },
                    span({ class: "account-row__bonus save-key__name" }, names.get(name)),
                    span(
                        { class: "account-row__name save-key__count" },
                        [placeText(placeOf(change.path)), why].filter(Boolean).join(" · ")
                    )
                ),
                span(
                    { class: "config-setting__values" },
                    span({ class: "save-value__copy", title: then.full }, then.text),
                    span({ class: "save-value__now", title: now.full }, `now ${now.text}`)
                )
            ),
            controls: why
                ? span({ class: "save-key__kept" }, "Kept")
                : restoreButton([change.path], name, `Put back as it was at ${hhmm(copy.time)}`),
        });
    };

    return CompareBody({
        read: () => compareConfigCopy(copy.id),
        failedText: () => "Couldn't read this copy. Try again.",
        readingText: "Reading the settings…",
        isSame: ({ changes }) => !changes.length,
        sameText: "Same as your settings now.",
        lines: ({ changes }, restoreButton) =>
            div(
                { class: "save-copy__keys" },
                ...[...changes]
                    .sort((a, b) => AREA_ORDER.indexOf(placeOf(a.path).area) - AREA_ORDER.indexOf(placeOf(b.path).area))
                    .map((change) => settingLine(change, restoreButton))
            ),
        canRestore: ({ changes }) => changes.some((change) => change.restorable),
        restore,
        allTitle: `Put back every setting as it was at ${hhmm(copy.time)}`,
        onRestored,
    });
};

export const ConfigCopies = () => {
    const loaded = van.state(false);
    const failed = van.state("");
    const warning = van.state("");
    const count = van.state(0);
    const openId = van.state(null);
    const days = DayList();
    // What changed in each copy since the one before, as the newest read says it (retention can take the one before).
    const sinceOf = new Map();

    const line = (copy) => {
        const isOpen = () => openId.val === copy.id;
        const since = sinceOf.get(copy.id);
        return CopyLine({
            copy,
            what: () => sinceText(since.val),
            quiet: () => Boolean(since.val) && (since.val.first || !since.val.paths.length),
            when: () => labelText(copy.label) || (isToday(copy.time) ? ago(copy.time) : ""),
            isOpen,
            toggle: () => (openId.val = isOpen() ? null : copy.id),
            body: () => CopyBody(copy, () => void load()),
        });
    };

    let newest = 0;
    const load = async () => {
        const ticket = ++newest;
        try {
            const answer = await fetchConfigCopies();
            if (ticket !== newest) return;
            // A restore's two copies go on top: the open copy stays where it is on screen, under the pointer.
            const openRow = days.rows.get(openId.val);
            const wasAt = openRow?.getBoundingClientRect().top;
            for (const copy of answer.copies) {
                if (sinceOf.has(copy.id)) sinceOf.get(copy.id).val = copy.since;
                else sinceOf.set(copy.id, van.state(copy.since));
            }
            days.sync(
                byDay(answer.copies).map(([key, inDay]) => [
                    key,
                    {
                        name: dayName(inDay[0].time),
                        note: copies(inDay.length),
                        startOpen: isToday(inDay[0].time),
                        items: inDay,
                    },
                ]),
                line,
                (id) => sinceOf.delete(id)
            );
            keepInView(openRow, wasAt);
            count.val = answer.copies.length;
            warning.val = answer.warning ?? "";
            failed.val = "";
        } catch {
            if (ticket === newest) failed.val = "Try again.";
        } finally {
            if (ticket === newest) loaded.val = true;
        }
    };

    // Read the list whenever the tab opens: a settings change elsewhere adds or updates a copy, and changes what an
    // open compare shows, so it closes.
    van.derive(() => {
        if (store.app.activeTab !== VIEWS.CONFIG_COPIES.id) return;
        openId.val = null;
        void load();
    });

    return div(
        { id: VIEWS.CONFIG_COPIES.id, class: "tab-pane account-tab-layout" },
        div(
            { class: "account-sub-tab-content" },
            div(
                { class: "account-sub-tab-pane active history-pane save-copies-page" },
                AccountTabHeader({
                    title: "Config copies",
                    description: "A copy of your settings each time they change.",
                }),
                () =>
                    warning.val
                        ? div({ class: "save-copy__warning", role: "status" }, Icons.Warning(), span(warning.val))
                        : span(),
                () =>
                    failed.val
                        ? EmptyState({ failed: true, title: "Couldn't read the copies", subtitle: failed.val })
                        : loaded.val && !count.val
                          ? EmptyState({
                                title: "No copies yet",
                                subtitle: "Each change to your settings leaves one here.",
                            })
                          : span(),
                div({ class: "save-copies__panel", hidden: () => !count.val }, ListPanel({ body: days.list }))
            )
        )
    );
};
