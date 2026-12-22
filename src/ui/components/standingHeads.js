/**
 * What stays at the top of a list while it scrolls: a table's column names, and in a box that scrolls a panel and its
 * list as one (PageFrame.js) the list's tabs and tools too.
 *
 * They have no ground, so no row may pass behind them. One whose place has scrolled past the top leaves the rows' flow
 * and stands over the box's top edge, and the box keeps that much room there as a clear border, where its rows end. It
 * gives up as much room among the rows as it takes over them, so nothing else moves. How it looks is in
 * styles/tabbed-list.css.
 */

/** What scrolls here: a list's rows, or the box around a panel and its list. */
export const LIST_SCROLLERS = ".tabbed-list__body, [data-stack]";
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

/** Puts back what stands at the top of this scroller, all but `keep`. */
export const restHeads = (scroller, keep = []) => {
    for (const node of scroller.querySelectorAll("[data-stands]"))
        if (!keep.includes(node)) node.removeAttribute("data-stands");
    if (!keep.length) set(scroller, "--stand", "0px");
};

/** Puts what belongs at the top of this scroller there, for where it is scrolled to now. */
export const standHeads = (scroller, again = 2) => {
    const at = scroller.scrollTop;
    const { top } = rect(scroller);

    // The last of these whose own place is above `line`, while some of its list is still under it. Its place is right
    // over what follows it, also while it stands somewhere else.
    const standing = (nodes, line) => {
        for (const node of [...nodes].reverse()) {
            const next = shown(node) && follows(node);
            if (!next || rect(next).top - node.offsetHeight - top > line) continue;
            let table = node.parentElement;
            while (!shown(table)) table = table.parentElement; // a pane can be laid out as if it weren't there
            const left = rect(table).bottom - top - line - node.offsetHeight;
            return left > 0 ? { node, line, left, width: rect(next).width } : null;
        }
        return null;
    };
    const heads = scroller.matches("[data-stack]") ? [...scroller.querySelectorAll(".tabbed-list__head")] : [];
    const head = at > 0 ? standing(heads, 0) : null;
    const under = head ? head.node.offsetHeight : 0;
    const names = at > 0 ? standing((head?.node.parentElement ?? scroller).querySelectorAll(NAMES), under) : null;
    const stand = [head, names].filter(Boolean);
    const room = under + (names ? names.node.offsetHeight : 0);
    const from = stand.length ? top - rect(scroller.offsetParent).top - scroller.offsetParent.clientTop : 0;

    const nodes = stand.map((one) => one.node);
    const stood = [...scroller.querySelectorAll("[data-stands]")];
    restHeads(scroller, nodes);
    for (const { node, line, left, width } of stand) {
        set(node, "--stands-top", `${from + line}px`);
        set(node, "--stands-width", `${width}px`);
        // Its last row is on the way out, and it goes with it.
        set(node, "--stands-shows", String(Math.min(1, left / FADE)));
        node.setAttribute("data-stands", "");
    }
    scroller.toggleAttribute("data-scrolled", at > 0);
    set(scroller, "--stand", `${room}px`);
    set(scroller, "--fade", `${Math.min(at, FADE)}px`);
    // What the keyboard or the search brings into view stops under the most that can stand over it there.
    const tallest = (nodes) => Math.max(0, ...[...nodes].map((node) => node.offsetHeight));
    const lists = heads.map((node) => node.offsetHeight + tallest(node.parentElement.querySelectorAll(NAMES)));
    set(scroller, "--stand-clear", `${Math.max(tallest(scroller.querySelectorAll(NAMES)), ...lists) + FADE}px`);
    if (at > 0) {
        // The cheats beside the page open, the window changes: the rows get another width, and so does what stands here.
        watchSize ??= new ResizeObserver((sizes) => sizes.forEach(({ target }) => standHeads(target)));
        watchSize.observe(scroller, { box: "border-box" });
    }
    // The rows over one that stood are only now back in their places, so what was read of them is read again.
    if (again && stood.some((node) => !nodes.includes(node))) standHeads(scroller, again - 1);
};
