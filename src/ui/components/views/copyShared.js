/**
 * The pieces of History's pages (Game, Backups, Settings): the timeline of copies by day, a copy's
 * line (its time, what changed since the copy before, how long ago or what a restore's copy is), and an opened copy's
 * compare with Go back to this on top and Put back per line.
 */
import van from "../../vendor/van-1.6.0.js";
import { AccountRow } from "./account/components/AccountRow.js";
import { ignoreHeldKey } from "./account/autoSave.js";
import { ToolsTray } from "./account/tabShared.js";
import { SideHead, beside } from "./detailSide.js";

const { div, span, button, time } = van.tags;

export const dayKey = (at) => new Date(at).toDateString();
export const isToday = (at) => dayKey(at) === dayKey(Date.now());
/** A day's name in the list: "Today", "Yesterday", then the date ("Nov 22"). */
export const dayName = (at) => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (isToday(at)) return "Today";
    if (dayKey(at) === yesterday.toDateString()) return "Yesterday";
    return new Date(at).toLocaleDateString([], { month: "short", day: "numeric" });
};

export const hhmm = (at) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
/** How a restore names its copy: the time, and the day too once it isn't today's. */
export const copyName = (at) =>
    isToday(at) ? hhmm(at) : `${new Date(at).toLocaleDateString([], { day: "numeric", month: "short" })} ${hhmm(at)}`;

export const copies = (n) => `${n} ${n === 1 ? "backup" : "backups"}`;

/** Copies (newest first) by day, newest day first, as the timeline's groups: [dayKey, copies]. */
export const byDay = (all) => {
    const days = new Map();
    for (const copy of all) {
        if (!days.has(dayKey(copy.time))) days.set(dayKey(copy.time), []);
        days.get(dayKey(copy.time)).push(copy);
    }
    return [...days];
};

/**
 * The timeline: one folding group per day (or other group), in the shared list panel. `sync` puts the groups and their
 * lines in order; a group keeps its node (and whether the player opened it) and a line its node (an open compare,
 * focus) when the list is read again, so new copies go on top. `onOpen(ids)` runs for an open group's copies.
 */
export const DayList = ({ onOpen = () => {} } = {}) => {
    const list = div({ class: "save-copies__list" });
    const groups = new Map();
    const rows = new Map();

    const group = (key, startOpen) => {
        if (groups.has(key)) return groups.get(key);
        const open = van.state(startOpen);
        const name = van.state("");
        const note = van.state("");
        const ids = [];
        const lines = div({ class: "save-copies__rows", hidden: () => !open.val });
        const node = div(
            { class: "account-section save-copies__day" },
            button(
                {
                    type: "button",
                    class: "account-section__header save-copies__day-toggle",
                    "aria-expanded": () => String(open.val),
                    onclick: () => {
                        open.val = !open.val;
                        if (open.val) onOpen(ids);
                    },
                },
                span({ class: "account-section__title save-copies__day-name" }, () => name.val),
                span({ class: "account-section__note save-copies__day-count" }, () => note.val)
            ),
            lines
        );
        groups.set(key, { node, lines, name, note, open, ids });
        return groups.get(key);
    };

    const place = (into, node, i) => {
        const at = into.children[i] ?? null;
        if (at !== node) into.insertBefore(node, at);
    };

    /**
     * @param {Array<[string, { name: string, note: string, startOpen: boolean, items: Array<{ id: string }> }]>} byGroup
     * @param {(item: object) => Node} lineOf - makes a copy's line, the first time it's listed
     * @param {(id: string) => void} [onGone] - a copy no longer listed
     */
    const sync = (byGroup, lineOf, onGone = () => {}) => {
        const ids = new Set(byGroup.flatMap(([, spec]) => spec.items.map((item) => item.id)));
        for (const [id, node] of rows)
            if (!ids.has(id)) {
                node.remove();
                rows.delete(id);
                onGone(id);
            }
        const keys = new Set(byGroup.map(([key]) => key));
        for (const [key, entry] of groups)
            if (!keys.has(key)) {
                entry.node.remove();
                groups.delete(key);
            }
        byGroup.forEach(([key, spec], i) => {
            const entry = group(key, spec.startOpen);
            entry.name.val = spec.name;
            entry.note.val = spec.note;
            entry.ids.splice(0, entry.ids.length, ...spec.items.map((item) => item.id));
            place(list, entry.node, i);
            spec.items.forEach((item, j) => {
                if (!rows.has(item.id)) rows.set(item.id, lineOf(item));
                place(entry.lines, rows.get(item.id), j);
            });
            if (entry.open.val) onOpen(entry.ids);
        });
    };

    return { list, rows, sync };
};

/** After the list is read again, the open line stays where it is on screen, under the pointer. */
export const keepInView = (row, wasAt) => {
    if (!row?.isConnected) return;
    let scroller = row.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    scroller?.scrollBy?.(0, row.getBoundingClientRect().top - wasAt);
};

/**
 * One copy in the timeline: its time, `what` changed since the copy before, and on the right `when` (how long ago, or
 * what a restore's copy is). While `isOpen()` its `body()` shows where `keep` puts it (beside the list, or under the
 * line); a line that doesn't `opens()` is a plain line (`other()` marks it quiet).
 */
export const CopyLine = ({
    copy,
    what,
    quiet,
    when,
    isOpen,
    toggle,
    keep,
    body,
    opens = () => true,
    other = () => false,
}) => {
    let opened = null;
    const bodyId = `save-copy-${copy.id}`;
    const parts = () => [
        time({ class: "save-copy__time", datetime: new Date(copy.time).toISOString() }, hhmm(copy.time)),
        span({ class: () => `save-copy__what ${quiet() ? "is-quiet" : ""}` }, what),
        span({ class: () => `save-copy__when ${copy.label ? "is-label" : ""}` }, when),
    ];
    const row = AccountRow({
        rowClass: () => `save-copy ${other() ? "is-other" : ""} ${isOpen() ? "is-open" : ""}`,
        info: () =>
            opens()
                ? button(
                      {
                          type: "button",
                          class: "row-opener save-copy__head",
                          "aria-expanded": () => String(isOpen()),
                          "aria-controls": bodyId,
                          // Beside the list a second press doesn't close it, it compares again.
                          onclick: (event) => {
                              if (beside.val && isOpen()) opened?.reread?.();
                              toggle(event);
                          },
                      },
                      ...parts()
                  )
                : div({ class: "save-copy__head" }, ...parts()),
    });
    const detail = div(
        { id: bodyId, class: "row-detail save-copy__open", hidden: () => !isOpen() },
        SideHead(copyName(copy.time), when),
        () => {
            if (!isOpen()) {
                opened = null;
                return span();
            }
            opened ??= body();
            return opened;
        }
    );
    keep(row, detail, isOpen);
    return row;
};

/**
 * An opened copy: `read()` resolves to what differs from now, `lines(result, restoreButton, openState)` draws it, and
 * over it stand Go back to this, while `canRestore(result)`, and what the last restore did (`allNote` until then). Going back
 * replaces the whole save, so it asks first (`allQuestion`), as every tool that takes away does (ToolsTray). `restore(select, name)`
 * runs one restore and resolves to `{ text, refused }`; one runs at a time, then the compare is read again.
 */
export const CompareBody = ({
    read,
    failedText,
    readingText,
    isSame,
    sameText,
    lines,
    canRestore,
    restore,
    allTitle,
    allQuestion,
    allNote = "",
    onRestored,
}) => {
    const result = van.state(null);
    const failed = van.state("");
    const busy = van.state(""); // the line being restored ("all" or its name), "" when none
    const status = van.state(""); // what the last restore did
    const refused = van.state(false);
    // Lines stay as the player left them when the compare is read again after a restore.
    const openStates = new Map();
    const openState = (name) => {
        if (!openStates.has(name)) openStates.set(name, van.state(false));
        return openStates.get(name);
    };

    // Reads can overlap (a restore's read and a reopened tab's); only the newest one's answer is shown.
    let newest = 0;
    const load = async () => {
        const ticket = ++newest;
        try {
            const answer = await read();
            if (ticket !== newest) return;
            result.val = answer;
            failed.val = "";
        } catch (error) {
            if (ticket !== newest) return;
            failed.val = failedText(error);
        }
    };

    const run = async (select, name) => {
        if (busy.val) return;
        busy.val = name;
        refused.val = false;
        status.val = "";
        try {
            const said = await restore(select, name);
            status.val = said.text;
            refused.val = said.refused;
        } catch (error) {
            status.val = error?.message || "Couldn't restore. Try again.";
            refused.val = true;
        } finally {
            busy.val = "";
            onRestored();
            await load();
            // The compare is drawn on the next turn (VanJS).
            setTimeout(keepFocus);
        }
    };

    // The compare is drawn again after a restore, so the button pressed may be gone: focus goes to the first one there is, or
    // with nothing left to put back to what the copy is, never back to the top of the page.
    const isSeen = (at) => at.getClientRects().length > 0;
    const keepFocus = () => {
        const at = document.activeElement;
        if (!at || (at !== document.body && isSeen(at))) return;
        const around =
            node.closest(".history-side, .save-copy")?.querySelectorAll(".history-side__name, .row-opener") ?? [];
        [...node.querySelectorAll("button"), ...around].find(isSeen)?.focus();
    };

    const restoreButton = (select, name, title) =>
        button(
            {
                type: "button",
                class: "account-btn btn-quiet btn-sm save-key__restore",
                // Stays while it runs (busy, not gone), so a refusal leaves focus where it was.
                "aria-disabled": () => String(Boolean(busy.val)),
                title,
                onclick: () => void run(select, name),
            },
            () => span(busy.val === name ? "Putting back…" : "Put back")
        );

    void load();
    const reread = () => {
        failed.val = "";
        void load();
    };
    const isReady = () => Boolean(result.val) && !failed.val;
    const canGoBack = () => isReady() && canRestore(result.val);
    const tray = ToolsTray({
        activeId: van.state(""),
        busy: () => Boolean(busy.val),
        tools: (_, ask) => {
            const all = button(
                {
                    type: "button",
                    class: "account-btn btn-main btn-sm save-copy__restore-all",
                    "aria-disabled": () => String(Boolean(busy.val)),
                    title: allTitle,
                    onkeydown: ignoreHeldKey,
                    // A click leaves focus alone, so the answer it brings isn't ringed (ToolsTray).
                    onmousedown: (event) => event.preventDefault(),
                    onclick: () =>
                        busy.val ||
                        ask({
                            question: allQuestion,
                            confirmLabel: "Go back",
                            from: all,
                            onConfirm: () => run("all", "all"),
                        }),
                },
                () => span(busy.val === "all" ? "Going back…" : "Go back to this")
            );
            return all;
        },
    });
    van.derive(() => (tray.node.hidden = !canGoBack()));
    const node = div(
        { class: "save-copy__body" },
        // The one thing to press, over what it changes.
        div(
            // The last restore's words stay when the read after it fails: the settings did change.
            { class: "save-copy__bar", hidden: () => !status.val && !canGoBack() },
            tray.node,
            span(
                {
                    class: () => `save-copy__status ${refused.val ? "is-refused" : ""}`,
                    role: "status",
                    hidden: () => Boolean(tray.asking.val),
                },
                () => status.val || (isReady() ? allNote : "")
            )
        ),
        () => {
            if (failed.val) return div({ class: "save-copy__note is-failed", role: "status" }, failed.val);
            if (!result.val) return div({ class: "save-copy__note" }, readingText);
            if (isSame(result.val)) return div({ class: "save-copy__note" }, sameText);
            return lines(result.val, restoreButton, openState);
        }
    );
    return Object.assign(node, { reread });
};
