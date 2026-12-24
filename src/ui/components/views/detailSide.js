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
    const side = aside(
        { class: "history-side", "aria-label": label, onpointerdown: stay, onfocusin: stay },
        p({ class: "history-side__none" }, hint)
    );
    return {
        openId,
        newestId,
        side,
        is: (id) => shown() === id,
        /** A press on a line picks it; under the line, a second press closes it again. */
        press: (id) => (openId.val = !beside.val && openId.val === id ? null : id),
        /** What an action on a line changed shows beside the list; under the lines nothing opens by itself. */
        show: (id) => beside.val && (openId.val = id),
        /** Keeps a line's `detail` where it belongs: in the side while it is the picked one and there's room. */
        keep: (row, detail, isOpen) =>
            van.derive(() => {
                const home = isOpen() && beside.val ? side : row;
                if (detail.parentNode !== home) home.append(detail);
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
        h3(title),
        p(under),
        p({ class: "history-side__said", role: "status", hidden: () => !said() }, said)
    );
