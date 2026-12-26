/**
 * History › Game (#31): every value a page saved this game session, newest first, under its day. Each action that saved
 * values (a field, a button, a bulk action) is one line: when, the thing's picture, what it was and is in words ("Empty →
 * Poker Chip", services/changeWords.js), with Undo (Undo all for several values) at its end, putting the old values back
 * on the character each was saved on. The picked line's values stand beside the list (detailSide.js): the newest's until
 * one is picked. Backups (#32) are the next page in this area (SaveCopies.js).
 */
import van from "../../vendor/van-1.6.0.js";
import store from "../../state/store.js";
import { VIEWS } from "../../state/constants.js";
import { Icons } from "../../assets/icons.js";
import { fetchChanges, readCList } from "../../services/api.js";
import { changesVersion } from "../../services/changeLog.js";
import { listsFor, wordsOf } from "../../services/changeWords.js";
import { hasPicture } from "../../services/pagePictures.js";
import { menuTree } from "../../menu/pageRegistry.js";
import { PagePicture } from "../PagePicture.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";
import { AccountRow } from "./account/components/AccountRow.js";
import { ListPanel } from "./account/tabShared.js";
import { DayList, byDay, dayName, hhmm } from "./copyShared.js";
import { joinClasses } from "./account/accountShared.js";
import { EmptyState } from "../EmptyState.js";
import { ignoreHeldKey, isSecondPress } from "./account/autoSave.js";
import { undoAction } from "./account/undo.js";
import { SideHead, beside, usePicked } from "./detailSide.js";
import { placeName } from "./saveKeyNames.js";

const { div, span, button, time, details, summary } = van.tags;

const WASH_MS = 800;
// A bulk action lists this many values; the rest open under "N more".
export const SHOWN = 6;

const clock = (at) => new Date(at).toLocaleTimeString([], { hour12: false });
export const changes = (n) => `${n} ${n === 1 ? "change" : "changes"}`;
// The undo's own words ("changed since: now 12") start a line of their own here.
const sentence = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** Old → new in words; one of them alone where the other isn't known; "Changed" where only the game reads either. */
export const Turned = ({ before, after }) => {
    if (after === null) return span({ class: "change-turn" }, "Changed");
    if (before === null) return span({ class: "change-turn" }, "Set to ", span({ class: "change-turn__after" }, after));
    return span(
        { class: "change-turn", title: `${before} → ${after}` },
        span({ class: "change-turn__before" }, before),
        span({ class: "change-entry__arrow" }, "→"),
        span({ class: "change-turn__after" }, after)
    );
};

/** A line's picture: `name` as PagePicture takes it, with the drawing that holds its room. */
export const LineArt = (name, drawing = name, size = 30) =>
    span({ class: "change-art", style: `--art: ${size}px` }, PagePicture(name, size, drawing));

/** The system whose page made a change: its picture stands for a value that has none of its own. */
const systemOf = ({ place }) => {
    for (const world of menuTree.val ?? [])
        for (const { pages } of world.systems)
            for (const page of pages) if (page.id === place?.page) return page.system;
    return place?.view === VIEWS.ACCOUNT_OPTIONS.id ? "Account Options" : "History";
};

/**
 * What a line is called: the words of what was pressed ("Kitchen 1 · Speed"). A slot says of what ("4_Fiona · Chip slot
 * 2"), and what went into it stands under the name already.
 */
const titleOf = (action, words) => {
    const [entry] = action.entries;
    if (action.entries.length === 1 && entry.says?.name) return entry.says.name;
    if (!action.label) return action.page || "The menu";
    if (action.entries.length !== 1) return action.label;
    const [{ name, after }] = words;
    const parts = action.label.split(" · ");
    const at = parts.findIndex((part) => /^slot \d+$/i.test(part) && name.toLowerCase().endsWith(part.toLowerCase()));
    if (at !== -1) return [...parts.slice(0, at), name].join(" · ");
    return (parts.length > 1 && parts[parts.length - 1] === after ? parts.slice(0, -1) : parts).join(" · ");
};

/** One value of an action: its thing, old → new in words, and the character when the action saved on several. */
const Entry = (entry, words, { alone, oneCharacter, partly, system }) =>
    div(
        { class: joinClasses("change-entry", alone && "is-alone", entry.undone && "is-undone-entry") },
        LineArt(words.picture || system, system, alone ? 48 : 26),
        span(
            { class: "change-entry__words" },
            alone ? null : span({ class: "change-entry__name" }, words.name || placeName(entry.path)),
            span({ class: "change-entry__values" }, Turned(words))
        ),
        span(
            { class: "change-entry__who" },
            entry.undone && partly ? "Undone" : oneCharacter ? "" : (entry.character ?? "")
        )
    );

let opened = 0;
/**
 * One action, a line of the list: its time, its picture, what it was over what changed (the one value's old → new, or how
 * many) and where, then Undo / Undo all. Pressed, it is the picked one: its values show beside the
 * list, or under it in a small window, where a second press closes it (`picked`).
 */
const Group = (data, picked, lists) => {
    const state = van.state("idle"); // "idle" | "loading" | "refused" | "warned" (undone, with a warning)
    const reason = van.state("");
    const washed = van.state(false);
    let asked = null; // when the last refusal asked (a number moved on), so the next press is the yes
    const id = () => data.val.id;
    const detailId = `change-group-${++opened}`;
    const isOpen = () => picked.is(id());
    const said = () => (state.val === "refused" || state.val === "warned" ? reason.val : "");
    // "N more" stays as the player left it while the log refreshes (a save, an undo).
    let moreOpen = false;
    const left = () => data.val.entries.filter((entry) => !entry.undone);
    const wordsNow = () => data.val.entries.map((entry) => wordsOf(entry, lists.val));
    const title = () => titleOf(data.val, data.val.entries.length === 1 ? wordsNow() : []);
    const characters = () => [...new Set(data.val.entries.map((entry) => entry.character).filter(Boolean))];

    const undo = async (event) => {
        if (state.val === "loading") return;
        const moved = asked !== null;
        if (moved && isSecondPress(event, asked)) return;
        asked = null;
        picked.show(id());
        state.val = "loading";
        reason.val = "";
        try {
            // The log is read again once it lands (changesVersion), so the line shows what the game holds now.
            const { warning } = await undoAction(id(), { moved });
            reason.val = warning ?? "";
            state.val = warning ? "warned" : "idle";
            if (warning) picked.say(id());
            washed.val = true;
            setTimeout(() => (washed.val = false), WASH_MS);
        } catch (error) {
            // Asked where nobody sees it (another line is picked by now), the next press asks again.
            asked = error?.ask && (!beside.val || isOpen()) ? performance.now() : null;
            reason.val = sentence(error?.message || "not undone");
            state.val = "refused";
            picked.say(id());
        }
    };
    // So does a question left for another line.
    van.derive(() => {
        if (!beside.val || isOpen() || asked === null) return;
        asked = null;
        state.val = "idle";
    });

    const undoButton = button(
        {
            type: "button",
            class: "account-btn btn-quiet btn-sm change-group__button",
            // Stays while it runs (busy, not gone), so a refusal leaves focus where it was.
            hidden: () => !left().length,
            "aria-disabled": () => String(state.val === "loading"),
            "aria-label": () =>
                `${data.val.entries.length === 1 ? "Undo" : "Undo all"}: ${title()} at ${clock(data.val.time)}`,
            onclick: (event) => void undo(event),
            onkeydown: ignoreHeldKey,
        },
        Icons.Undo({ class: "undo-all__icon" }),
        () => span(data.val.entries.length === 1 ? "Undo" : "Undo all")
    );
    const opener = button(
        {
            type: "button",
            class: "row-opener change-group__head",
            "aria-expanded": () => String(isOpen()),
            "aria-controls": detailId,
            onclick: (event) => picked.press(id(), event),
        },
        time({ class: "change-group__time", datetime: () => new Date(data.val.time).toISOString() }, () =>
            hhmm(data.val.time)
        ),
        () => {
            // Several of a page's things: the page's own picture, or the first of them where it has none.
            const system = systemOf(data.val);
            const own = data.val.entries.length === 1 || !hasPicture(system);
            return LineArt((own && wordsNow().find(({ picture }) => picture)?.picture) || system, system);
        },
        span(
            { class: "account-row__titles change-group__titles" },
            span({ class: "account-row__bonus change-group__label" }, title),
            span(
                { class: "account-row__name change-group__under" },
                span({ class: "change-group__change" }, () =>
                    data.val.entries.length === 1 ? Turned(wordsNow()[0]) : span(changes(data.val.entries.length))
                ),
                span({ class: "change-group__where" }, () =>
                    [
                        data.val.label && data.val.page,
                        characters().length === 1 && !title().includes(characters()[0]) && characters()[0],
                    ]
                        .filter(Boolean)
                        .join(" · ")
                )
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
                "change-group",
                isOpen() && "is-open",
                !left().length && "is-all-undone",
                washed.val && "is-undone",
                said() && !beside.val && "is-said",
                state.val === "refused" && "is-refused"
            ),
        info: opener,
        controls: [
            span(
                {
                    class: () => joinClasses("change-group__reason", said() && !beside.val && "is-said"),
                    role: "status",
                    title: () => reason.val,
                },
                // Beside the list the side has the whole of it.
                () =>
                    said() && !beside.val
                        ? said()
                        : state.val === "loading"
                          ? "Saving…"
                          : state.val === "refused"
                            ? "Not undone"
                            : left().length
                              ? ""
                              : `Undone${data.val.undoneAt ? ` ${hhmm(data.val.undoneAt)}` : ""}`
            ),
            undoButton,
        ],
    });
    // Its values are drawn once it is picked: a full log holds thousands, and the page has to open at once.
    const drawn = van.state(false);
    van.derive(() => isOpen() && (drawn.val = true));
    const detail = div(
        { id: detailId, class: "row-detail change-group__open", hidden: () => !isOpen() },
        SideHead(
            title,
            () => [data.val.label && data.val.page, clock(data.val.time), ...characters()].filter(Boolean).join(" · "),
            said
        ),
        () => {
            if (!drawn.val) return div();
            const partly = left().length > 0 && left().length < data.val.entries.length;
            const own = {
                alone: data.val.entries.length === 1,
                oneCharacter: characters().length === 1,
                partly,
                system: systemOf(data.val),
            };
            const words = wordsNow();
            const entries = data.val.entries.map((entry, i) => Entry(entry, words[i], own));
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

export const History = () => {
    const loaded = van.state(false);
    const failed = van.state("");
    const count = van.state(0);
    const picked = usePicked("The picked change");
    // What names the values: the cheat list has every item and monster, the game its chips and prayers.
    const gameLists = van.state({});
    const lists = van.derive(() => ({ ...gameLists.val, cheats: store.data.cheats ?? [] }));
    const readLists = async (actions) => {
        const wanted = listsFor(actions.flatMap(({ entries }) => entries)).filter((name) => !gameLists.val[name]);
        const read = await Promise.all(wanted.map((name) => readCList(name).catch(() => null)));
        const come = wanted.flatMap((name, i) => (read[i] ? [[name, read[i]]] : []));
        if (come.length) gameLists.val = { ...gameLists.val, ...Object.fromEntries(come) };
    };

    // A heading per day. Lines keep their node (and Undo its focus) as the log grows; new actions go on top.
    const days = DayList();
    const datas = new Map();
    const sync = (actions) => {
        for (const action of actions) {
            if (datas.has(action.id)) datas.get(action.id).val = action;
            else datas.set(action.id, van.state(action));
        }
        days.sync(
            byDay(actions).map(([key, own]) => [
                key,
                { name: dayName(own[0].time), note: changes(own.length), startOpen: true, items: own },
            ]),
            ({ id }) => Group(datas.get(id), picked, lists),
            (id) => datas.delete(id)
        );
        if (!datas.has(picked.openId.val)) picked.openId.val = null;
        count.val = actions.length;
        picked.newestId.val = actions[0]?.id ?? null;
    };

    // Reads can overlap (a save during a read); only the newest one's answer is shown.
    let newest = 0;
    const load = async () => {
        const ticket = ++newest;
        try {
            const { actions } = await fetchChanges();
            if (ticket !== newest) return;
            await readLists(actions);
            if (ticket !== newest) return;
            sync(actions);
            failed.val = "";
        } catch (error) {
            if (ticket === newest) failed.val = error?.message || "Try again.";
        } finally {
            if (ticket === newest) loaded.val = true;
        }
    };

    // Read the log when the page opens and whenever a save or an undo changed it.
    van.derive(() => {
        changesVersion.val;
        if (store.app.activeTab === VIEWS.HISTORY.id) void load();
    });

    return div(
        { id: VIEWS.HISTORY.id, class: "tab-pane account-tab-layout" },
        div(
            { class: "account-sub-tab-content" },
            div(
                { class: "account-sub-tab-pane active history-pane" },
                AccountTabHeader({
                    title: "Game",
                    description: "What you changed since the game started. Undo puts it back.",
                }),
                () =>
                    failed.val
                        ? EmptyState({ failed: true, title: "Couldn't read the history", subtitle: failed.val })
                        : loaded.val && !count.val
                          ? EmptyState({
                                title: "No changes yet",
                                subtitle: "What you change on any page shows here, ready to undo.",
                            })
                          : span(),
                div({ class: "history-panel", hidden: () => !count.val }, ListPanel({ body: days.list }), picked.side)
            )
        )
    );
};
