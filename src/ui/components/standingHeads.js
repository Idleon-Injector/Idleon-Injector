/**
 * What stays at the top of a list while it scrolls: a table's column names, and in a box that scrolls a panel and its
 * list as one (PageFrame.js) the list's tabs and tools too.
 *
 * They have no ground, so no row may pass behind them. One whose place has scrolled past the top leaves the rows' flow
 * and stands over the box's top edge, and the box keeps that much room there as a clear border, where its rows end. It
 * gives up as much room among the rows as it takes over them, so nothing else moves. How it looks is in
 * styles/tabbed-list.css.
 */

/**
 * What scrolls here: a list's rows, or the box around a panel and its list. In a narrow window that box (no data-stack)
 * scrolls the lists past as they are: they keep their own heads.
 */
export const LIST_SCROLLERS = ".tabbed-list__body, .account-list";
const ROWS = ".tabbed-list__body";
const NAMES = ".account-row--head";
// Over how many px the rows fade out under what stands there.
const FADE = 16;

let watchSize = null;

const shown = (node) => node.getClientRects().length > 0;
const rect = (node) => node.getBoundingClientRect();
const follows = (node) => {
    let next = node.nextElementSibling;
    while (next && !shown(next)) next = next.nextElementSibling;
    return next;
};
const set = (node, name, value) => {
    if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value);
};

// What stands at the top of this scroller, not at the top of a list inside it that scrolls by itself.
const standsAt = (scroller) =>
    [...scroller.querySelectorAll("[data-stands]")].filter(
        (node) => scroller.matches("[data-stack]") || (node.closest(ROWS) ?? scroller) === scroller
    );

/** Puts back what stands at the top of this scroller, all but `keep`, until the next `standHeads`. */
export const restHeads = (scroller, keep = []) => {
    // The browser would take the names leaving the rows or coming back for the rows moving, and scroll after them.
    scroller.style.overflowAnchor = "none";
    for (const node of standsAt(scroller)) if (!keep.includes(node)) node.removeAttribute("data-stands");
    if (!keep.length) set(scroller, "--stand", "0px");
};

/** Puts what belongs at the top of this scroller there, for where it is scrolled to now. */
export const standHeads = (scroller, again = 2) => {
    const at = scroller.scrollTop;
    const { top } = rect(scroller);
    const gone = [];

    // The last of these whose own place is above `line`, while some of its list is still under it. Its place is right
    // over what follows it, also while it stands somewhere else. The ones before it went with their rows.
    const standing = (nodes, line) => {
        for (let i = nodes.length - 1; at > 0 && i >= 0; i--) {
            const node = nodes[i];
            const next = shown(node) && follows(node);
            if (!next || rect(next).top - node.offsetHeight - top > line) continue;
            let table = node.parentElement;
            while (!shown(table)) table = table.parentElement; // a pane can be laid out as if it weren't there
            const left = rect(table).bottom - top - line - node.offsetHeight;
            gone.push(...nodes.slice(0, left > 0 ? i : i + 1));
            return left > 0 ? { node, line, left, width: rect(next).width } : null;
        }
        return null;
    };
    const heads = scroller.matches("[data-stack]") ? [...scroller.querySelectorAll(".tabbed-list__head")] : [];
    const allNames = scroller.matches(`${ROWS}, [data-stack]`) ? [...scroller.querySelectorAll(NAMES)] : [];
    const head = standing(heads, 0);
    const under = head ? head.node.offsetHeight : 0;
    const names = standing(head ? [...head.node.parentElement.querySelectorAll(NAMES)] : allNames, under);
    const stand = [head, names].filter(Boolean);
    const room = under + (names ? names.node.offsetHeight : 0);
    const from = stand.length ? top - rect(scroller.offsetParent).top - scroller.offsetParent.clientTop : 0;

    const nodes = stand.map((one) => one.node);
    const stood = standsAt(scroller);
    // Where each stops while it waits for its turn: names under the tabs of their list.
    const height = (node) => node?.offsetHeight ?? 0;
    const lines = allNames.map((node) => height(heads.find((one) => one.parentElement.contains(node))));
    // The most that can stand here: what the keyboard or the search brings into view stops under it.
    const most = Math.max(0, ...heads.map(height), ...allNames.map((node, i) => height(node) + lines[i]));

    // Written after everything is read.
    const swaps = nodes.length !== stood.length || nodes.some((node) => !stood.includes(node));
    if (swaps) restHeads(scroller, nodes);
    for (const { node, line, left, width } of stand) {
        set(node, "--stands-top", `${from + line}px`);
        set(node, "--stands-width", `${width}px`);
        // Its last row is on the way out, and it goes with it.
        set(node, "--stands-shows", String(Math.min(1, left / FADE)));
        node.setAttribute("data-stands", "");
    }
    // The browser scrolls a frame ahead of this: one on its way up stops at its line by itself until then.
    for (const [node, line] of [...heads.map((one) => [one, 0]), ...allNames.map((one, i) => [one, lines[i]])]) {
        node.toggleAttribute("data-gone", gone.includes(node));
        set(node, "--stops-at", `${line - room}px`);
    }
    scroller.toggleAttribute("data-scrolled", at > 0);
    set(scroller, "--stand", `${room}px`);
    set(scroller, "--fade", `${Math.min(at, FADE)}px`);
    set(scroller, "--stand-clear", `${most + FADE}px`);
    if (scroller.style.overflowAnchor) {
        scroller.getBoundingClientRect(); // laid out before the browser may follow its rows again
        scroller.style.overflowAnchor = "";
    }
    if (at > 0) {
        // The cheats beside the page open, the window changes: the rows get another width, and so does what stands here.
        watchSize ??= new ResizeObserver((sizes) => sizes.forEach(({ target }) => standHeads(target)));
        watchSize.observe(scroller, { box: "border-box" });
    }
    // The rows over one that stood are only now back in their places, so what was read of them is read again.
    if (again && stood.some((node) => !nodes.includes(node))) standHeads(scroller, again - 1);
};
