/**
 * History › Settings: each change to the menu's settings, newest first under its day, like History › Game. A line says
 * the change in the menu's words ("Pets: Pets+ on for 10 pets", "Autostart: Pets+ turned on"), with Undo (Undo all for
 * several settings) at its end; the picked line's settings, old → new, each with its own Undo, stand beside the list
 * (detailSide.js). Saves less than 5 minutes apart are one change. What the menu writes down by itself (`isOwnNote`) isn't
 * shown, and no Undo here touches it. An undo puts the old values back through the settings save, so the game gets them,
 * and a startup cheat turned back is turned on or off in the game too; it is a change of its own ("Undo of 17:12"), so it
 * can be undone. "Your settings before 3.0" (the file an older injector wrote) is put back the same way, and asks first:
 * it replaces every setting.
 */
import van from "../../vendor/van-1.6.0.js";
import store from "../../state/store.js";
import { VIEWS } from "../../state/constants.js";
import { Icons } from "../../assets/icons.js";
import { fetchConfigHistory, undoConfigChange } from "../../services/api.js";
import { hasPicture } from "../../services/pagePictures.js";
import { configDescriptions } from "../../config/configDescriptions.js";
import { AUTOMATIONS } from "../../menu/automations.js";
import { cheatPicture } from "../../menu/cheatPictures.js";
import { CHEAT_NAMES } from "../../menu/cheatNames.js";
import { PAGE_RUNS, pageRowOf } from "../../menu/pageCheats.js";
import { headingOf, injectorLabel, settingLabel } from "../../menu/menuModel.js";
import { automationPageOf, placeOfSetting } from "../../menu/settingPlaces.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";
import { AccountRow } from "./account/components/AccountRow.js";
import { ListPanel, ToolsTray } from "./account/tabShared.js";
import { ignoreHeldKey, isSecondPress } from "../inPlace.js";
import { joinClasses } from "./account/accountShared.js";
import { EmptyState } from "../EmptyState.js";
import { LineArt, SHOWN, Turned, changes } from "./History.js";
import { SideHead, beside, usePicked } from "./detailSide.js";
import { DayList, byDay, copyName as when, dayName, hhmm } from "./copyShared.js";

const { div, span, button, time, details, summary } = van.tags;

const BEFORE_3 = "before-3.0";
const WASH_MS = 800;

// What an automation's list holds, when its page names it.
const NOUNS = { fountain: "upgrades", vault: "upgrades", bubbles: "bubbles", meals: "meals", traps: "traps" };
// A startup cheat a page runs itself, by the page's own word for it.
const PAGE_CHEAT_NAMES = { "w1 companion": "Pets+" };
const COMPANIONS = "cheatConfig.w1.companion.companions";
const OUTFITS = "cheatConfig.wide.attire.outfits";
// What a page keeps for itself, by the page's name; a map's entry by its own key ("1_Fiona" -> Fiona's golden food).
const KEPT_BY = { wardrobe: "Wardrobe", attire: "Attire Rack" };
const KEPT = {
    goldenfood: (who) => `${who.replace(/^\d+_/, "")}'s golden food`,
    parts: (part) => `${part} with Equip`,
    loadouts: () => "loadouts",
    outfits: () => "outfit bonuses",
};

/** What a page writes down by itself, that nobody pressed: the largest golden food stack the Wardrobe saw on a character. */
const isOwnNote = ({ path }) => path.slice(0, 4).join(".") === "cheatConfig.wide.wardrobe.goldenfood";
/** A change as the page shows it, without those notes; null where nothing else is in it. */
const seen = (line) => {
    const entries = line.entries.filter((entry) => !isOwnNote(entry));
    return entries.length || line.id === BEFORE_3 ? { ...line, entries } : null;
};

const isPlain = (value) => typeof value === "number" || (typeof value === "string" && value.length <= 16);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
// A change's id is its copy's time with - for : ("2026-12-07T16-12-00-000Z").
const timeOfId = (id) => Date.parse(id.replace(/^(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)-(\d{3}Z).*$/, "$1:$2:$3.$4"));

/** A startup cheat as the menu names it. */
const cheatLabel = (command) =>
    CHEAT_NAMES[command]?.label ??
    PAGE_CHEAT_NAMES[command] ??
    pageRowOf(command)?.label ??
    (AUTOMATIONS[command] && `${AUTOMATIONS[command].place} automation`) ??
    (PAGE_RUNS[command] ? `${PAGE_RUNS[command]} cheat` : command);

/** Where a setting is in the menu, as a line starts with it: "Autostart", "Settings", "Fountain", "Pets", "Stamps". */
const placeOf = (keys) => {
    if (keys[0] === "startupCheats") return "Autostart";
    if (keys[1] === "pinnedCheats") return "Home";
    const key = keys.join(".");
    if (keys[0] === "injectorConfig" || placeOfSetting(key)?.settings) return "Settings";
    const path = keys.slice(1);
    if (path[0] === "automation") return automationPageOf(path[1])?.[1] ?? capital(path[1]);
    if (path[0] === "w1" && path[1] === "companion") return "Pets";
    if (path[0] === "wide" && KEPT_BY[path[1]]) return KEPT_BY[path[1]];
    const world = path[0].match(/^w(\d)$/)?.[1];
    return headingOf(path, configDescriptions[key] ?? "") || (world ? `World ${world}` : "General");
};

/** A setting's plain name, as the Settings page names it, cut before its details ("Fountain upgrades to buy"). */
const nameOf = (keys) => {
    if (keys[0] === "startupCheats") return cheatLabel(keys[1]);
    if (keys[0] === "injectorConfig")
        return keys[1] === "pinnedCheats"
            ? "Pinned cheats"
            : injectorLabel(
                  keys[keys.length - 1],
                  configDescriptions[`injectorConfig.${keys.slice(1).join(".")}`] ?? ""
              );
    const key = keys.join(".");
    if (keys[1] === "wide" && KEPT_BY[keys[2]] && KEPT[keys[3]]) return KEPT[keys[3]](keys[keys.length - 1]);
    const description = configDescriptions[key];
    // An entry of a map a page fills (the Wardrobe's golden food per character): its own key.
    if (description === undefined && configDescriptions[keys.slice(0, -1).join(".")] !== undefined)
        return keys[keys.length - 1];
    return settingLabel(key, description ?? "").split(/[,;]\s/)[0] || keys[keys.length - 1];
};

const isCode = (value) =>
    value !== null && typeof value === "object" && !Array.isArray(value) && typeof value.code === "string";
const isSwitch = (item) => item !== null && typeof item === "object" && "id" in item && "on" in item;
const isSwitchList = (...lists) =>
    lists.some((list) => Array.isArray(list) && list.length) &&
    lists.every((list) => list === undefined || (Array.isArray(list) && list.every(isSwitch)));
const asText = (value) => JSON.stringify(value);

/** The Pets page's tiers ("0:1,2:0"): each pet's id -> "1" for Pets+, "0" for Normal. Empty or "none": no pets. */
const tiersOf = (value) =>
    new Map(
        typeof value === "string" && value !== "none"
            ? value
                  .split(",")
                  .filter(Boolean)
                  .map((item) => {
                      const [id, tier = "1"] = item.split(":");
                      return [id.trim(), tier.trim()];
                  })
            : []
    );

/** A value as a player reads it: On/Off, a number, a short text, a count for a list; never the file's code. */
export const valueText = (value, keys = []) => {
    if (value === undefined) return "—";
    if (typeof value === "boolean") return value ? "On" : "Off";
    if (typeof value === "number") return String(value);
    if (keys.join(".") === COMPANIONS) {
        if (value === "") return "all Pets+"; // the cheat's default: every pet
        const tiers = [...tiersOf(value).values()];
        const plus = tiers.filter((tier) => tier === "1").length;
        return tiers.length
            ? [plus && `${plus} Pets+`, tiers.length - plus && `${tiers.length - plus} Normal`]
                  .filter(Boolean)
                  .join(", ")
            : "none";
    }
    if (keys.join(".") === OUTFITS && typeof value === "string")
        return value === "" || value === "all" ? value || "none" : plural(value.split(",").length, "outfit");
    if (typeof value === "string") return value === "" ? "empty" : value.length > 24 ? `${value.slice(0, 23)}…` : value;
    if (isCode(value)) return value.code.startsWith("/") ? "pattern" : "formula";
    if (Array.isArray(value)) {
        if (!value.length) return "none";
        return value.every(isSwitch) ? `${value.filter((item) => item.on).length} on` : plural(value.length, "item");
    }
    return value && typeof value === "object" ? plural(Object.keys(value).length, "setting") : String(value);
};

/** What changed in one setting, in words after its place: "Pets+ on for 10 pets", "3 upgrades switched on". */
export const whatChanged = ({ path, before, after }) => {
    if (path[0] === "startupCheats") return `${cheatLabel(path[1])} turned ${after ? "on" : "off"}`;
    const name = nameOf(path);
    if (typeof after === "boolean" && typeof before === "boolean") return `${name} turned ${after ? "on" : "off"}`;
    if (path.join(".") === COMPANIONS) {
        if (after === "") return "pet list back to its default";
        const [was, is] = [tiersOf(before), tiersOf(after)];
        const count = (from, to, tier) => [...to].filter(([id, t]) => t === tier && from.get(id) !== tier).length;
        const off = [...was].filter(([id]) => !is.has(id)).length;
        const parts = [
            count(was, is, "1") && `Pets+ on for ${plural(count(was, is, "1"), "pet")}`,
            count(was, is, "0") && `Normal for ${plural(count(was, is, "0"), "pet")}`,
            off && `off for ${plural(off, "pet")}`,
        ].filter(Boolean);
        return parts.length ? parts.join(", ") : "pet tiers changed";
    }
    const many = (path[1] === "automation" && NOUNS[path[2]]) || "items";
    const one = many.replace(/s$/, "");
    if (isSwitchList(before, after)) {
        const [was, is] = [
            new Map((before ?? []).map((i) => [String(i.id), i])),
            new Map((after ?? []).map((i) => [String(i.id), i])),
        ];
        const on = [...is].filter(([id, item]) => item.on && !was.get(id)?.on).length;
        const off = [...was].filter(([id, item]) => item.on && !is.get(id)?.on).length;
        const changed = [...is].filter(
            ([id, item]) =>
                was.has(id) && Boolean(item.on) === Boolean(was.get(id).on) && asText(item) !== asText(was.get(id))
        ).length;
        // Added or taken away while off: neither switched on nor off.
        const added = [...is].filter(([id, item]) => !item.on && !was.has(id)).length;
        const removed = [...was].filter(([id, item]) => !item.on && !is.has(id)).length;
        const parts = [
            on && `${plural(on, one, many)} switched on`,
            off && `${on ? off : plural(off, one, many)} switched off`,
            changed && `${on || off ? changed : plural(changed, one, many)} changed`,
            added && `${on || off || changed ? added : plural(added, one, many)} added`,
            removed && `${on || off || changed || added ? removed : plural(removed, one, many)} removed`,
        ].filter(Boolean);
        return parts.length ? parts.join(", ") : `${name}: order changed`;
    }
    if (Array.isArray(before) || Array.isArray(after)) {
        const [was, is] = [(before ?? []).map(asText), (after ?? []).map(asText)];
        // A value per place (a price cap per world): how many places changed.
        if (was.length === is.length && [...was, ...is].every((item) => !/^[[{]/.test(item)))
            return `${name}: ${plural(is.filter((item, i) => item !== was[i]).length, "value")} changed`;
        const added = is.filter((item) => !was.includes(item)).length;
        const removed = was.filter((item) => !is.includes(item)).length;
        const parts = [added && `${added} added`, removed && `${removed} removed`].filter(Boolean);
        return `${name}: ${parts.length ? parts.join(", ") : "order changed"}`;
    }
    return name;
};

/** One setting's change as a sentence: "Fountain: 3 upgrades switched on". */
const sentence = (entry) => `${placeOf(entry.path)}: ${whatChanged(entry)}`;

/** A line's name: the change in words, an undo by what it undid, or the file from before 3.0. */
const titleOf = (line) =>
    line.id === BEFORE_3
        ? "Your settings before 3.0"
        : line.label?.kind === "undo"
          ? line.label.of === BEFORE_3
              ? "Put back your settings before 3.0"
              : `Undo of ${when(timeOfId(line.label.of))}`
          : sentence(line.entries[0]);

/** A line's picture: its cheat's, or the place its setting is in; the menu's own drawing where the game has none. */
const artOf = (line) => {
    const [first] = line.entries;
    if (line.id === BEFORE_3 || line.label?.kind === "undo" || !first) return LineArt("History");
    if (first.path[0] === "startupCheats") {
        const { picture, drawing } = cheatPicture(first.path[1]);
        return LineArt(picture, drawing);
    }
    const place = Object.values(KEPT_BY).includes(placeOf(first.path)) ? "Player" : placeOf(first.path);
    return LineArt(hasPicture(place) || Icons.System({ name: place }) ? place : "Settings");
};

/** Under a line's name: the rest of its change ("Autostart: Pets+ turned on · 2 more"). */
const underOf = (line) => {
    if (line.id === BEFORE_3)
        return line.entries.length
            ? `${plural(line.entries.length, "setting")} ${line.entries.length === 1 ? "differs" : "differ"} from now`
            : "Same as your settings now";
    const rest = line.label?.kind === "undo" ? line.entries : line.entries.slice(1);
    if (!rest.length) return "";
    return rest.length === 1 ? sentence(rest[0]) : `${sentence(rest[0])} · ${rest.length - 1} more`;
};

/** What an undo that saved nothing says: a setting that moved on, with its value now when it's the only one. */
const refusalText = (answer) => {
    if (answer.error !== "Changed since") return answer.error || "Not undone";
    const [one] = answer.changed;
    return answer.changed.length === 1 && answer.of === 1
        ? `Changed since: now ${valueText(one.now, one.path)}`
        : `${answer.changed.length} of ${answer.of} changed since`;
};

/** One setting of a change: what changed in words, old → new, then its own Undo (or that it's undone). */
const Entry = (entry, canUndo, undoOne) =>
    div(
        { class: joinClasses("change-entry config-entry", entry.undoneAt && "is-undone-entry") },
        span(
            { class: "change-entry__words" },
            span({ class: "change-entry__name config-entry__what", title: sentence(entry) }, sentence(entry)),
            span(
                { class: "change-entry__values" },
                Turned({ before: valueText(entry.before, entry.path), after: valueText(entry.after, entry.path) })
            )
        ),
        span(
            { class: "change-entry__who" },
            entry.undoneAt
                ? `Undone ${hhmm(entry.undoneAt)}`
                : entry.before === undefined
                  ? span({ title: "A page added it, so it can't be taken away" }, "Kept")
                  : canUndo
                    ? button(
                          {
                              type: "button",
                              class: "account-btn btn-quiet btn-sm config-entry__undo",
                              "aria-label": `Undo: ${sentence(entry)}`,
                              "data-path": JSON.stringify(entry.path),
                              onclick: () => void undoOne(entry.path),
                          },
                          "Undo"
                      )
                    : ""
        )
    );

let opened = 0;
/**
 * One change, a line of the list: its time, the change in words (the rest under it), the one value old → new when it is
 * a plain one, then Undo / Undo all (Put back for the file before 3.0). Pressed, it is the picked one: its settings show
 * beside the list, or under it in a small window (`picked`). After any undo the list is read again (`reload`).
 */
const Line = (data, picked, reload) => {
    const state = van.state("idle"); // "idle" | "loading" | "refused" | "warned" (undone, with a warning)
    const reason = van.state("");
    const washed = van.state(false);
    const id = () => data.val.id;
    const detailId = `config-change-${++opened}`;
    const isOpen = () => picked.is(id());
    const said = () => (state.val === "refused" || state.val === "warned" ? reason.val : "");
    const isBefore3 = () => id() === BEFORE_3;
    let moreOpen = false;
    const left = () => data.val.entries.filter((entry) => !entry.undoneAt && entry.before !== undefined);
    const undoneAt = () => Math.max(0, ...data.val.entries.map((entry) => entry.undoneAt ?? 0));

    // Undo all names what it puts back: a note the page keeps for itself (`seen`) isn't undone unseen with the rest.
    const undo = async (paths = left().map(({ path }) => path)) => {
        if (state.val === "loading") return;
        picked.show(id());
        state.val = "loading";
        reason.val = "";
        // A setting's own Undo: its settings are drawn again from the next read, so focus is put back after it.
        const focused = document.activeElement;
        const entryPath = focused?.classList?.contains("config-entry__undo") ? focused.getAttribute("data-path") : null;
        try {
            const answer = await undoConfigChange(id(), paths, data.val.from);
            if (!answer.ok) {
                reason.val = refusalText(answer);
                state.val = "refused";
                return;
            }
            const kept = answer.cheatsKept ?? [];
            reason.val = kept.length
                ? `${kept.map(cheatLabel).join(", ")} unchanged in the game`
                : answer.gameKeptOld
                  ? "The game keeps the old settings until it reloads."
                  : "";
            state.val = reason.val ? "warned" : "idle";
            washed.val = true;
            setTimeout(() => (washed.val = false), WASH_MS);
        } catch {
            reason.val = "Couldn't undo. Try again.";
            state.val = "refused";
        } finally {
            if (reason.val) picked.say(id());
            await reload();
            if (entryPath !== null) {
                await new Promise((resolve) => setTimeout(resolve)); // the settings are drawn on the next turn (VanJS)
                const again = [...detail.querySelectorAll(".config-entry__undo")].find(
                    (node) => node.getAttribute("data-path") === entryPath
                );
                // The same setting's Undo when it's still there (refused), else the line it's on.
                (again ?? opener).focus({ preventScroll: true });
            }
        }
    };

    // The question for Put back stands in its place on the line.
    let ask = null;
    const tray = isBefore3() ? ToolsTray({ activeId: van.state(""), tools: (_, asks) => ((ask = asks), []) }) : null;
    const isAsking = () => Boolean(tray?.asking.val);
    // Another line picked beside the list drops it.
    if (tray) van.derive(() => beside.val && !isOpen() && tray.drop());
    const askFirst = () => {
        if (state.val === "loading") return;
        picked.show(id());
        ask({
            question: "Put back your settings from before 3.0?",
            confirmLabel: "Put back",
            from: undoButton,
            onConfirm: async () => {
                await undo();
                // A clicked answer is gone, and focus with it.
                if (document.activeElement === document.body)
                    (left().length ? undoButton : opener).focus({ preventScroll: true });
            },
        });
        // Under the last line of a full list it would be out of sight.
        requestAnimationFrame(() => tray.node.scrollIntoView({ block: "nearest" }));
    };

    const label = () => (isBefore3() ? "Put back" : data.val.entries.length === 1 ? "Undo" : "Undo all");
    const undoButton = button(
        {
            type: "button",
            class: "account-btn btn-quiet btn-sm change-group__button",
            // Stays while it runs (busy, not gone), so a refusal leaves focus where it was.
            hidden: () => !left().length || isAsking(),
            "aria-disabled": () => String(state.val === "loading"),
            "aria-label": () => `${label()}: ${titleOf(data.val)}, ${when(data.val.time)}`,
            onkeydown: ignoreHeldKey,
            // A click leaves focus alone, so the answer it brings isn't ringed (ToolsTray).
            onmousedown: (event) => tray && event.preventDefault(),
            onclick: () => void (tray ? askFirst() : undo()),
        },
        Icons.Undo({ class: "undo-all__icon" }),
        () => span(label())
    );
    const opener = button(
        {
            type: "button",
            class: "row-opener change-group__head",
            "aria-expanded": () => String(isOpen()),
            "aria-controls": detailId,
            // A double press on Put back lands here once the question took its place.
            onclick: (event) => isSecondPress(event, tray?.asking.val?.askedAt) || picked.press(id(), event),
        },
        time(
            {
                class: "change-group__time",
                datetime: () => new Date(data.val.time).toISOString(),
                title: () => new Date(data.val.time).toLocaleString(),
            },
            () => hhmm(data.val.time)
        ),
        () => artOf(data.val),
        span(
            { class: "account-row__titles change-group__titles" },
            span({ class: "account-row__bonus change-group__label" }, () => titleOf(data.val)),
            span(
                { class: "account-row__name change-group__under" },
                // One plain value's change reads on the line itself ("8 → 7").
                span({ class: "change-group__change" }, () => {
                    const [entry] = data.val.entries;
                    if (isBefore3() || data.val.label || data.val.entries.length !== 1) return span();
                    if (!isPlain(entry.before) || !isPlain(entry.after)) return span();
                    return Turned({
                        before: valueText(entry.before, entry.path),
                        after: valueText(entry.after, entry.path),
                    });
                }),
                span({ class: "change-group__where" }, () => underOf(data.val))
            )
        )
    );

    // Once all of it is undone the button goes: focus moves to the line's opener, never back to the top of the page.
    van.derive(() => {
        if (!left().length && document.activeElement === undoButton) opener.focus({ preventScroll: true });
    });

    const row = AccountRow({
        rowClass: () =>
            joinClasses(
                "change-group config-change",
                isOpen() && "is-open",
                !left().length && !isBefore3() && undoneAt() && "is-all-undone",
                washed.val && "is-undone",
                said() && !beside.val && !isAsking() && "is-said",
                isAsking() && "is-asking",
                state.val === "refused" && "is-refused"
            ),
        info: opener,
        controls: [
            span(
                {
                    class: () => joinClasses("change-group__reason", said() && !beside.val && "is-said"),
                    role: "status",
                    title: () => reason.val,
                    hidden: isAsking,
                },
                // Beside the list the side has the whole of it.
                () =>
                    said() && !beside.val
                        ? said()
                        : state.val === "loading"
                          ? "Saving…"
                          : state.val === "refused"
                            ? "Not undone"
                            : left().length || isBefore3() || !undoneAt()
                              ? ""
                              : `Undone ${hhmm(undoneAt())}`
            ),
            undoButton,
            tray && div({ class: "change-group__ask", hidden: () => !isAsking() }, tray.node),
        ],
    });
    // Its settings are drawn once it is picked, so a long history opens at once.
    const drawn = van.state(false);
    van.derive(() => isOpen() && (drawn.val = true));
    const detail = div(
        {
            id: detailId,
            // The head over a plain change is its first setting's sentence.
            class: () => joinClasses("row-detail change-group__open", !data.val.label && !isBefore3() && "is-named"),
            hidden: () => !isOpen(),
        },
        SideHead(
            () => titleOf(data.val),
            () => when(data.val.time),
            said
        ),
        () => {
            if (!drawn.val) return div();
            const entries = data.val.entries.map((entry) => Entry(entry, !isBefore3(), (path) => undo([path])));
            const more = entries.splice(SHOWN);
            return div(
                { class: "change-group__entries" },
                ...entries,
                more.length
                    ? details(
                          { class: "change-group__more", open: moreOpen, ontoggle: (e) => (moreOpen = e.target.open) },
                          summary(
                              { class: "change-group__more-toggle" },
                              Icons.Chevron({ dir: "right", class: "group-chevron" }),
                              `${more.length} more`
                          ),
                          ...more
                      )
                    : null
            );
        }
    );
    picked.keep(row, detail, isOpen);
    return row;
};

export const ConfigHistory = () => {
    const loaded = van.state(false);
    const failed = van.state("");
    const warning = van.state("");
    const count = van.state(0);
    const picked = usePicked("The picked change");
    // A heading per day. Lines keep their node (and Undo its focus) as the list is read again; new changes go on top.
    const days = DayList();
    const datas = new Map();
    const sync = (all) => {
        const shown = all.map(seen).filter(Boolean);
        for (const change of shown) {
            if (datas.has(change.id)) datas.get(change.id).val = change;
            else datas.set(change.id, van.state(change));
        }
        days.sync(
            byDay(shown).map(([key, own]) => [
                key,
                { name: dayName(own[0].time), note: changes(own.length), startOpen: true, items: own },
            ]),
            ({ id }) => Line(datas.get(id), picked, load),
            (id) => datas.delete(id)
        );
        if (!datas.has(picked.openId.val)) picked.openId.val = null;
        count.val = shown.length;
        picked.newestId.val = shown[0]?.id ?? null;
    };

    // Reads can overlap (an undo's read and a reopened tab's); only the newest one's answer is shown.
    let newest = 0;
    async function load() {
        const ticket = ++newest;
        try {
            const answer = await fetchConfigHistory();
            if (ticket !== newest) return;
            sync(answer.lines);
            warning.val = answer.warning ?? "";
            failed.val = "";
        } catch {
            if (ticket === newest) failed.val = "Try again.";
        } finally {
            if (ticket === newest) loaded.val = true;
        }
    }

    // Read the list whenever the tab opens: a settings change elsewhere adds a line or updates the newest.
    van.derive(() => {
        if (store.app.activeTab === VIEWS.CONFIG_HISTORY.id) void load();
    });

    return div(
        { id: VIEWS.CONFIG_HISTORY.id, class: "tab-pane account-tab-layout" },
        div(
            { class: "account-sub-tab-content" },
            div(
                { class: "account-sub-tab-pane active history-pane config-history" },
                AccountTabHeader({
                    title: "Settings",
                    description: "What you changed in the menu's settings. Undo puts it back.",
                }),
                () =>
                    warning.val
                        ? div({ class: "save-copy__warning", role: "status" }, Icons.Warning(), span(warning.val))
                        : span(),
                () =>
                    failed.val
                        ? EmptyState({ failed: true, title: "Couldn't read the history", subtitle: failed.val })
                        : loaded.val && !count.val
                          ? EmptyState({
                                title: "No changes yet",
                                subtitle: "Each change to your settings shows here, ready to undo.",
                            })
                          : span(),
                div({ class: "history-panel", hidden: () => !count.val }, ListPanel({ body: days.list }), picked.side)
            )
        )
    );
};
