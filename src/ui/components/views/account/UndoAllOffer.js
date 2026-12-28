/**
 * "↶ Undo all" beside the control that made a bulk change (MAX ALL, RESET ALL, SET ALL, a page's own button):
 * one action, many values, one undo. A switch, − / +, a step picker or a dropdown pick gets none: using it again undoes
 * it (#81).
 * It lies over the space beside that control, out of the layout, so nothing moves; it stays for UNDO_MS (longer
 * while the pointer or focus is on it), then goes. Undoing shows "saving…", then confirms in place (an accent wash
 * and ✓); a refusal says why there and pulses twice.
 * A change that broke something in the save says so beside it ("This broke 3 outposts."), and then it stays until used.
 * A page's own change that isn't in the change log (a setting) offers it with `offerUndo`, which takes how to undo it.
 * Undo of a save nobody knows the end of stays until it is used, and so does one that got no answer itself: its button
 * stands beside the reason, for the next press.
 */
import van from "../../../vendor/van-1.6.0.js";
import { Icons } from "../../../assets/icons.js";
import { changesVersion, lastBulkAction, lastUndone, undoesItself } from "../../../services/changeLog.js";
import { ignoreHeldKey, isSecondPress, UNDO_MS } from "./autoSave.js";
import { undoAction } from "./undo.js";
import { brokenBy } from "../saveProblems.js";

const { span, button } = van.tags;

const GAP = 6;
const DONE_MS = 1600;

let shown = null; // { node, timer }

const isPainted = (color) => color && color !== "transparent" && !/rgba\(.*,\s*0\)$/.test(color);

/** The first painted background at or behind an element, so the offer lies on the surface it covers. */
const surfaceOf = (element) => {
    for (let at = element; at; at = at.parentElement) {
        const color = getComputedStyle(at).backgroundColor;
        if (isPainted(color)) return color;
    }
    return "";
};

/**
 * Out of the layout (absolutely placed), after the control in tab order. With a neighbour on the control's left on
 * the same line (a SET ALL value, another bulk button, a badge), it takes that neighbour's box whole, so nothing
 * shows half; with none, it takes the space to the control's left, or its right when there is no room.
 */
const middle = (element) => element.offsetTop + element.offsetHeight / 2;
const onLineWith = (anchor, element) =>
    element &&
    element.offsetParent === anchor.offsetParent &&
    Math.abs(middle(element) - middle(anchor)) < 8 &&
    !element.classList.contains("undo-all");

/**
 * Out of the layout (absolutely placed), after the control in tab order. It takes, in this order: the box of the
 * control's left neighbour on the same line (a SET ALL value, another bulk button), whole, so nothing shows half;
 * free space on the left; the right neighbour's box; free space on the right. Returns whether it covers a box.
 * Exported for its test only.
 */
export const place = (node, anchor) => {
    // A control out of sight (in a list that closed, a step picker's hidden step) has nothing to place beside.
    if (!node.offsetParent) return false;
    const natural = node.offsetWidth;
    const container = node.offsetParent.clientWidth;
    // A line of tools that asks for it (data-undo-at-end, a tabbed list's tools) keeps its controls whole: the offer
    // sits at a line's free right end. First the anchor's line; on a phone, where the tools wrap and that line is full
    // (#241), the line above the tools (the tray's words), then any other line of tools.
    const tools = anchor.closest?.("[data-undo-at-end]");
    if (tools) {
        const at = anchor.getBoundingClientRect();
        const mid = at.top + at.height / 2;
        const end = tools.getBoundingClientRect().right;
        // Tools of pictures and full-width fields keep an empty line free for it.
        const kept = tools.querySelector("[data-undo-line]");
        // Not the offer's own box: placed again for its reason, it may take the line it is on.
        const boxes = [...tools.children]
            .filter((child) => child !== kept && child !== node)
            .map((child) => child.getBoundingClientRect())
            .filter((box) => box.width);
        // The words' line ends where its words do.
        const words = document.createRange();
        if (tools.previousElementSibling) words.selectNodeContents(tools.previousElementSibling);
        const said = tools.previousElementSibling ? [words.getBoundingClientRect()] : [];
        const middleOf = (box) => box.top + box.height / 2;
        const others = boxes.filter((box) => Math.abs(middleOf(box) - mid) >= 8);
        const lines = kept
            ? [middleOf(kept.getBoundingClientRect())]
            : [mid, ...said.map(middleOf), ...others.map(middleOf)];
        for (const lineMid of lines) {
            // Beside a kept line the words may run to a second one, with their middle under it.
            const near = (box) => (kept ? box.top < lineMid + 14 && box.bottom > lineMid - 14 : false);
            const onLine = [...boxes, ...said].filter((box) => Math.abs(middleOf(box) - lineMid) < 8 || near(box));
            const used = Math.max(...onLine.map((box) => box.right));
            if (end - used < natural + GAP) continue;
            node.style.setProperty("--undo-all-bg", "transparent");
            node.style.top = `${middle(anchor) + lineMid - mid}px`;
            node.style.left = `${anchor.offsetLeft + (end - at.left) - natural}px`;
            node.style.width = `${natural}px`;
            return false;
        }
        // A reason too long for what the words leave free of the kept line takes all of it while it stands there.
        if (kept) {
            const keptMid = lines[0];
            const top = Math.min(keptMid - 14, ...said.map((box) => box.top));
            const bottom = Math.max(keptMid + 14, ...said.map((box) => box.bottom));
            const { left } = tools.getBoundingClientRect();
            node.style.setProperty("--undo-all-bg", surfaceOf(tools));
            node.style.top = `${middle(anchor) + (top + bottom) / 2 - mid}px`;
            node.style.height = `${bottom - top}px`;
            node.style.left = `${anchor.offsetLeft + left - at.left}px`;
            node.style.width = `${end - left}px`;
            return true;
        }
    }
    const right = anchor.offsetLeft - GAP;
    const cover = (box, left, width) => {
        node.style.setProperty("--undo-all-bg", surfaceOf(box.tagName === "BUTTON" ? anchor.parentElement : box));
        node.style.height = `${box.offsetHeight}px`;
        node.style.left = `${left}px`;
        node.style.width = `${width}px`;
        return true;
    };
    node.style.top = `${middle(anchor)}px`;
    const before = anchor.previousElementSibling;
    if (onLineWith(anchor, before)) {
        const width = Math.min(Math.max(natural, right - before.offsetLeft), right);
        if (width >= natural * 0.8) return cover(before, right - width, width);
    }
    if (right >= natural) {
        node.style.setProperty("--undo-all-bg", "transparent");
        node.style.left = `${right - natural}px`;
        node.style.width = `${natural}px`;
        return false;
    }
    let after = anchor.nextElementSibling;
    if (after === node) after = node.nextElementSibling;
    if (onLineWith(anchor, after)) {
        const width = Math.min(Math.max(natural, after.offsetWidth), container - after.offsetLeft);
        return cover(after, after.offsetLeft, width);
    }
    node.style.setProperty("--undo-all-bg", "transparent");
    node.style.left = `${Math.max(0, Math.min(anchor.offsetLeft + anchor.offsetWidth + GAP, container - natural))}px`;
    return false;
};

const CONTROLS = "button, input, select, textarea, a[href], [role='button'], .number-input-wrapper, .toggle-switch";
/** What lies right under `node` at a point of the window: on a phone's sheet, the sheet and not the page behind it. */
const underAt = (node, x, y) => document.elementsFromPoint?.(x, y).find((at) => !node.contains(at));
/** Whether the offer or its words lie over something to press. */
const coversControl = (node) =>
    [node, ...(node.querySelectorAll?.(".undo-all__status") ?? [])].some((part) => {
        if (!part.getBoundingClientRect) return false;
        const { left, right, top, bottom } = part.getBoundingClientRect();
        for (let x = left + 1; x < right; x += 8)
            for (const y of [top + 1, (top + bottom) / 2, bottom - 1])
                if (underAt(node, x, y)?.closest(CONTROLS)) return true;
        return false;
    });
/** Off the control's own line, right under it (`way` 1) or over it (-1), ending where the control ends. Whether it is free. */
const placeOffLine = (node, anchor, way) => {
    Object.assign(node.style, { left: "0", width: "max-content", height: "" });
    const width = node.offsetWidth;
    const end = Math.max(width, anchor.offsetLeft + anchor.offsetWidth);
    node.style.setProperty("--undo-all-bg", surfaceOf(anchor.parentElement));
    node.style.width = `${width}px`;
    node.style.left = `${Math.max(0, Math.min(end, node.offsetParent.clientWidth) - width)}px`;
    node.style.top = `${middle(anchor) + (way * (anchor.offsetHeight + node.offsetHeight)) / 2 + way * GAP}px`;
    const { left, right, top, bottom } = node.getBoundingClientRect();
    // Cut off by the list it is in, or past the window's edge, it isn't there for the player.
    const isSeen = [left + 8, right - 8].every((x) =>
        [top + 4, bottom - 4].every((y) => document.elementsFromPoint(x, y).some((at) => node.contains(at)))
    );
    return isSeen && !coversControl(node);
};

const offer = (action, anchor) => {
    const state = van.state("offer"); // "offer" | "loading" | "done" | "refused"
    const reason = van.state("");
    /** "This broke 3 outposts.": what the change broke in the save. It stands beside Undo until that puts it back. */
    const broke = van.state("");
    const isBroke = () => Boolean(broke.val) && state.val === "offer";
    const count = action.entries;
    const over = van.state(false);
    /** The next press may work, though this one was refused. */
    const again = van.state(false);
    /** The refusal was a question (a number moved on), so the next press is the yes: when it was asked. */
    let asked = null;
    let stays = Boolean(action.unsure);
    // The pointer and focus each keep the offer; it goes only once neither is on it.
    const holds = { pointer: false, focus: false };
    const held = () => holds.pointer || holds.focus;
    const self = { node: null, timer: null };

    const hide = () => {
        clearTimeout(self.timer);
        self.node.remove();
        if (shown === self) shown = null;
    };
    const hideIn = (ms) => {
        clearTimeout(self.timer);
        if (!stays) self.timer = setTimeout(hide, ms);
    };
    const hold = (by, on) => {
        holds[by] = on;
        // Only an offer or a refusal waits for the pointer and focus; "undone" goes on its own timer.
        if (state.val !== "offer" && state.val !== "refused") return;
        if (held()) clearTimeout(self.timer);
        else hideIn(UNDO_MS / 2);
    };
    const undo = async (event) => {
        if (state.val !== "offer" && !again.val) return;
        const moved = asked !== null;
        if (moved && isSecondPress(event, asked)) return;
        asked = null;
        state.val = "loading";
        again.val = false;
        clearTimeout(self.timer);
        try {
            const { warning } = (await (action.undo ? action.undo() : undoAction(action.id, { moved }))) ?? {};
            // Undone with a warning: it says so where a refusal would, and stays as long.
            reason.val = warning ?? "";
            state.val = "done";
            stays = false;
            hideIn(warning ? UNDO_MS : DONE_MS);
        } catch (error) {
            reason.val = error?.message || "not undone";
            state.val = "refused";
            asked = error?.ask ? performance.now() : null;
            again.val = Boolean(error?.again);
            stays = again.val && asked === null;
            if (!held()) hideIn(UNDO_MS);
        }
        // The words need more room than the button did; they are there from VanJS's next draw on.
        if (reason.val) setTimeout(() => self.node.isConnected !== false && settle());
    };
    const settle = () => {
        // Measured by what it says, not by the room where it stands now.
        Object.assign(self.node.style, { left: "0", width: "max-content", height: "" });
        over.val = place(self.node, anchor);
    };
    /**
     * Where the words stand: before the button, "after" it where that would move it from under the pointer, or "below" it
     * where they would lie over the page's controls for as long as they stay.
     */
    const side = van.state("before");
    /** Off the control's line (placeOffLine's `way`), once its line had no room free of other controls. */
    let offLine = 0;
    /** VanJS has drawn what changed, and the offer still stands. */
    const drawn = async () => {
        await new Promise((resolve) => setTimeout(resolve));
        return self.node.isConnected !== false && isBroke();
    };
    const makeRoom = async (was, left) => {
        if (!(await drawn())) return;
        if (offLine) return void placeOffLine(self.node, anchor, offLine);
        settle();
        const from = side.val;
        if (over.val) side.val = "below";
        else if (Math.abs(left() - was) > 1) side.val = "after";
        if (side.val !== from) {
            if (!(await drawn())) return;
            settle();
        }
        if (!coversControl(self.node)) return;
        // It stays, so it leaves the other control free: under its own, or over it. With no room there, or the pointer on it
        // already, it goes after its time as any offer does; Home and Support still say what is broken.
        if (!holds.pointer) {
            const last = side.val;
            side.val = "before";
            over.val = false;
            if (!(await drawn())) return;
            offLine = [1, -1].find((way) => placeOffLine(self.node, anchor, way)) ?? 0;
            if (offLine) return;
            side.val = last;
            if (!(await drawn())) return;
            settle();
        }
        stays = false;
        if (!held()) hideIn(UNDO_MS);
    };
    let looks = 0;
    const lookAtSave = async () => {
        if (action.id === null || self.node.isConnected === false) return;
        const look = ++looks;
        const words = await brokenBy(action.id);
        if (
            look !== looks ||
            state.val !== "offer" ||
            self.node.isConnected === false ||
            words === null ||
            words === broke.val
        )
            return;
        // Put right somewhere else since (Support, the game itself).
        if (!words) return hide();
        const undoButton = self.node.querySelector?.("button");
        const left = () => Math.round(undoButton?.getBoundingClientRect?.().left ?? 0);
        const was = left();
        stays = true;
        clearTimeout(self.timer);
        broke.val = words;
        await makeRoom(was, left);
    };

    self.node = span(
        {
            class: () =>
                `undo-all undo-all--${state.val} ${reason.val && state.val === "done" ? "undo-all--said" : ""} ${over.val ? "undo-all--over" : ""} ${isBroke() ? `undo-all--broke undo-all--${side.val}` : ""}`,
            onmouseenter: () => hold("pointer", true),
            onmouseleave: () => hold("pointer", false),
            onfocusin: () => hold("focus", true),
            onfocusout: () => hold("focus", false),
        },
        button(
            {
                type: "button",
                class: "btn-quiet btn-sm undo-all__button",
                hidden: () => (state.val === "refused" && !again.val) || state.val === "done",
                title: `Put back the ${count === 1 ? "value" : `${count} values`} this changed`,
                onclick: (event) => void undo(event),
                onkeydown: ignoreHeldKey,
            },
            Icons.Undo({ class: "undo-all__icon" }),
            span({ class: "undo-all__offer" }, count === 1 ? "Undo" : "Undo all"),
            span({ class: "undo-all__saving" }, "saving…")
        ),
        span({ class: "undo-all__status", role: "status", title: () => reason.val || broke.val }, () =>
            isBroke()
                ? broke.val
                : state.val === "refused"
                  ? reason.val
                  : state.val === "done"
                    ? reason.val || "undone"
                    : ""
        ),
        span({ class: "undo-all__mark", "aria-hidden": "true" }, () =>
            isBroke()
                ? Icons.Warning({ class: "undo-all__icon" })
                : state.val === "done"
                  ? Icons.Check({ class: "undo-all__icon" })
                  : state.val === "refused"
                    ? Icons.Warning({ class: "undo-all__icon" })
                    : span()
        )
    );
    // In the page before VanJS next draws, so it keeps its bindings (VanJS drops those of detached nodes).
    anchor.after(self.node);
    over.val = place(self.node, anchor);
    hideIn(UNDO_MS);
    // What it broke, now and after each later change: a line whose damage is gone goes.
    van.derive(() => {
        void changesVersion.val;
        void lookAtSave();
    });
    // Undone from History: there is nothing left to offer.
    van.derive(() => {
        const undone = lastUndone.val;
        if (undone?.done && undone.id === action.id && ["offer", "refused"].includes(state.rawVal)) hide();
    });
    return self;
};

/** Offer to undo what `anchor` just did with `undo`, which throws why when it can't. */
export const offerUndo = (anchor, undo) => (lastBulkAction.val = { action: { id: null, entries: 1, anchor, undo } });

van.derive(() => {
    const action = lastBulkAction.val?.action;
    const anchor = action?.anchor;
    if (!anchor || !anchor.isConnected || !anchor.parentElement || undoesItself(anchor)) return;
    // An action made by a click or key logs as its writes land: the newest count replaces the offer.
    if (shown) {
        clearTimeout(shown.timer);
        shown.node.remove();
    }
    shown = offer(action, anchor);
});
