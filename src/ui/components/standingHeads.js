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
// Looked up as live collections, which the browser keeps between two scrolls: these run for every scrolled frame, and a
// search of a long page's list reads thousands of elements each time.
const HEADS = "tabbed-list__head";
const NAMES = "account-row--head";
// Over how many px the rows fade out under what stands there.
const FADE = 16;
// Node.DOCUMENT_POSITION_FOLLOWING
const AFTER = 4;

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

/**
 * The one box whose scrolling moves this head: the box around a panel and its list, or else the list's own rows. Lists
 * lie in each other, so each box only touches its own heads.
 */
export const listOf = (head) => head.closest("[data-stack]") ?? head.closest(ROWS);

// What stands anywhere now: a few nodes, for the same reason.
const standNow = new Set();
// A box that was a stack until now lets go of the tabs that stood there, so what has no box counts too.
const standsAt = (scroller) =>
    [...standNow].filter((node) => scroller.contains(node) && (listOf(node) ?? scroller) === scroller);

/** Puts back what stands at the top of this scroller, all but `keep`, until the next `standHeads`. */
export const restHeads = (scroller, keep = []) => {
    // The browser would take the names leaving the rows or coming back for the rows moving, and scroll after them.
    scroller.style.overflowAnchor = "none";
    for (const node of standsAt(scroller)) {
        if (keep.includes(node)) continue;
        node.removeAttribute("data-stands");
        standNow.delete(node);
    }
    if (!keep.length) set(scroller, "--stand", "0px");
};

/** Puts what belongs at the top of this scroller there, for where it is scrolled to now. */
export const standHeads = (scroller) => {
    const at = scroller.scrollTop;
    const { top } = rect(scroller);
    const gone = [];
    const stood = standsAt(scroller);
    const border = parseFloat(scroller.style.getPropertyValue("--stand")) || 0;

    // How far under the box's top this would be if nothing stood: the border moved it down, and each head that stands
    // moved what comes after it up again.
    const place = (y, comesAfter) =>
        y - top - border + stood.filter(comesAfter).reduce((sum, node) => sum + node.offsetHeight, 0);

    // The last of these whose own place is above `line`, while some of its list is still under it. Its place is right
    // over what follows it, also while it stands somewhere else. The ones before it went with their rows.
    const standing = (nodes, line) => {
        for (let i = nodes.length - 1; at > 0 && i >= 0; i--) {
            const node = nodes[i];
            const next = shown(node) && follows(node);
            if (!next) continue;
            const start = place(rect(next).top, (one) => one.compareDocumentPosition(next) & AFTER);
            if (start - node.offsetHeight > line) continue;
            let table = node.parentElement;
            while (!shown(table)) table = table.parentElement; // a pane can be laid out as if it weren't there
            const end = place(
                rect(table).bottom,
                (one) => table.contains(one) || one.compareDocumentPosition(table) & AFTER
            );
            const left = end - line - node.offsetHeight;
            gone.push(...nodes.slice(0, left > 0 ? i : i + 1));
            return left > 0 ? { node, line, left, width: rect(next).width } : null;
        }
        return null;
    };
    const heads = scroller.matches("[data-stack]") ? [...scroller.getElementsByClassName(HEADS)] : [];
    const allNames = [...scroller.getElementsByClassName(NAMES)].filter((node) => listOf(node) === scroller);
    const head = standing(heads, 0);
    const under = head ? head.node.offsetHeight : 0;
    const names = standing(head ? allNames.filter((node) => head.node.parentElement.contains(node)) : allNames, under);
    const stand = [head, names].filter(Boolean);
    const room = under + (names ? names.node.offsetHeight : 0);
    const from = stand.length ? top - rect(scroller.offsetParent).top - scroller.offsetParent.clientTop : 0;

    const nodes = stand.map((one) => one.node);
    // Where each stops while it waits for its turn: names under the tabs of their list.
    const height = (node) => node?.offsetHeight ?? 0;
    const lines = allNames.map((node) => height(heads.find((one) => one.parentElement.contains(node))));
    // The most that can stand here: what the keyboard or the search brings into view stops under it.
    const most = Math.max(0, ...heads.map(height), ...allNames.map((node, i) => height(node) + lines[i]));

    const padding = parseFloat(getComputedStyle(scroller).paddingTop) || 0;

    // Written after everything is read.
    const swaps = nodes.length !== stood.length || nodes.some((node) => !stood.includes(node));
    if (swaps) {
        restHeads(scroller, nodes);
        // A table drawn again left its old names behind.
        for (const node of standNow) if (node.isConnected === false) standNow.delete(node);
    }
    for (const { node, line, left, width } of stand) {
        set(node, "--stands-top", `${from + line}px`);
        set(node, "--stands-width", `${width}px`);
        // Its last row is on the way out, and it goes with it.
        set(node, "--stands-shows", String(Math.min(1, left / FADE)));
        node.setAttribute("data-stands", "");
        standNow.add(node);
    }
    // The browser scrolls a frame ahead of this: one on its way up stops at its line by itself until then. It counts
    // from under the box's padding and the clear border, so a head would stop short of the top by as much.
    for (const [node, line] of [...heads.map((one) => [one, 0]), ...allNames.map((one, i) => [one, lines[i]])]) {
        node.toggleAttribute("data-gone", gone.includes(node));
        set(node, "--stops-at", `${line - room - padding}px`);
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
};
