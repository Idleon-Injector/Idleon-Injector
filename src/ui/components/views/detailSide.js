/**
 * Where a History page shows what's in the picked line: beside the list, where the cheats stand beside a page, in a
 * window with room for both (nothing in the list moves), and under the line in a smaller one.
 */
import van from "../../vendor/van-1.6.0.js";

const { aside, div, h3, p } = van.tags;

// The width from which Raw settings has its picked setting beside its list too (raw-settings.css, history.css).
const room = window.matchMedia?.("(min-width: 1280px)");
export const beside = van.state(Boolean(room?.matches));
room?.addEventListener?.("change", () => (beside.val = room.matches));

// What a field hears of focus while the page moves it to another place.
const FOCUS = ["focusout", "blur", "focusin", "focus"];
const hush = (e) => e.stopImmediatePropagation();

/**
 * Moves `detail` into `home`. The page moves it, not the player: a field in use stays in use, and hears nothing of it,
 * so a half-typed value stays a draft instead of saving as if the field was left.
 */
const move = (detail, home) => {
    const used = detail.contains(document.activeElement) ? document.activeElement : null;
    if (!used) return void home.append(detail);
    for (const type of FOCUS) detail.addEventListener(type, hush, true);
    try {
        home.append(detail);
        used.focus();
    } finally {
        for (const type of FOCUS) detail.removeEventListener(type, hush, true);
    }
};

/**
 * A History list's picked line and the side its detail stands in (`side`, placed after the list).
 * @param {string} label - what the side is, for screen readers
 * @param {string} [hint] - what it says while no line is picked
 */
export const usePicked = (label, hint = "") => {
    const openId = van.state(null);
    // Set by a page whose newest line shows beside the list until another is picked.
    const newestId = van.state(null);
    const shown = () => openId.val ?? (beside.val ? newestId.val : null);
    // What the player touches in the side stays there when a newer line comes.
    const stay = () => (openId.val = shown());
    let open = null; // { row, detail } of the line whose detail stands in the side
    // Its place in the list is a list's length away with Tab, so Escape goes back to it.
    let typed = null; // what the field Escape was pressed in said before anything heard the key
    const leave = (e) => {
        if (e.key !== "Escape" || !open) return;
        // A question in the side or on a line takes it first (ToolsTray).
        if (side.parentNode.querySelector(".is-question")) return;
        e.stopPropagation();
        const { row } = open;
        const back = () => row.querySelector(".row-opener")?.focus();
        if (e.target?.tagName !== "INPUT") return back();
        // In a field Escape takes the draft back first; the page shows that a moment later.
        const before = typed;
        setTimeout(() => e.target.value === before && back());
    };
    const side = aside(
        { class: "history-side", "aria-label": label, onpointerdown: stay, onfocusin: stay, onkeydown: leave },
        p({ class: "history-side__none" }, hint)
    );
    side.addEventListener("keydown", (e) => (typed = e.target?.value), true);
    return {
        openId,
        newestId,
        side,
        is: (id) => shown() === id,
        /**
         * A press on a line picks it; under the line, a second press closes it again. A key's press (`event.detail` 0)
         * goes on into the side: its buttons stand after the whole list.
         */
        press: (id, event) => {
            openId.val = !beside.val && openId.val === id ? null : id;
            if (beside.val && event?.detail === 0)
                setTimeout(() => open?.detail.querySelector(".history-side__name")?.focus());
        },
        /** What an action on a line changed shows beside the list; under the lines nothing opens by itself. */
        show: (id) => beside.val && (openId.val = id),
        /** The side has something new to say about a line, at its top. */
        say: (id) => {
            if (beside.val && shown() === id) side.scrollTop = 0;
        },
        /** Keeps a line's `detail` where it belongs: in the side while it is the picked one and there's room. */
        keep: (row, detail, isOpen) =>
            van.derive(() => {
                const home = isOpen() && beside.val ? side : row;
                if (home === side) open = { row, detail };
                else if (open?.detail === detail) open = null;
                if (detail.parentNode !== home) move(detail, home);
            }),
    };
};

/**
 * What the picked line is, over its detail beside the list; under the line it stands there already. `said` is what its
 * last undo has to say (a refusal, a warning), with room for a sentence the line hasn't.
 */
export const SideHead = (title, under, said = () => "") =>
    div(
        { class: "history-side__head" },
        h3({ class: "history-side__name", tabIndex: -1 }, title),
        p(under),
        p({ class: "history-side__said", role: "status", hidden: () => !said() }, said)
    );
