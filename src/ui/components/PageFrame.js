/**
 * The desktop window's frame (900 px and up: the Steam game opens at 960): the page stands still and its list holds the window.
 *
 * - One bar over every view: the page's own picture, title and buttons stand on the search's row (`PageBar`), and its
 *   description becomes one quiet line under them. A narrower window keeps the search on its own and the page's top in
 *   the page. The search ends where the page and its cheats beside it end, on every page at the same place; the cheats
 *   start under it (SystemCheats.js).
 * - Behind it lies the page's light or its world's landscape (PageLight.js).
 * - One thing scrolls. The wheel moves it from anywhere, and so do Page Up, Page Down, Home and End outside a field. A
 *   page with a panel over its list (an automation's Settings) scrolls the two as one, the list's tabs and tools staying.
 * - On a wide window a list page lays its rows in two columns, the Cheats area in three; a table page keeps one.
 *
 * It works on the open page's DOM, as the page search does, so no page has code for it. What it finds it says in
 * `data-` attributes; how that looks is in styles/frame.css.
 */

import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { VIEWS } from "../state/constants.js";
import { openPagePane, openView } from "../menu/openPage.js";
import { searchHits } from "../menu/pageSearch.js";
import { SIDE } from "./SystemCheats.js";
import { isRail } from "./MenuLevels.js";
import { PageLight } from "./PageLight.js";
import { LIST_SCROLLERS, listOf, standHeads } from "./standingHeads.js";
import { isFramed, isSmall } from "./windowSize.js";

const { div } = van.tags;

// In rem: a list page, a table page, and a list whose rows run in two columns (its narrowest and widest).
const LIST = 48;
const TABLE = 60;
const TWO_COLUMNS = { min: 68, max: 76 };
// The Cheats area has nothing beside it: from here its short rows run in three.
const THREE_COLUMNS = 94;
// Lists at a table page's width: their rows are plain, so a wide window gives them two columns as well.
const LIST_VIEWS = [VIEWS.CHEATS.id, VIEWS.ACCOUNT_OPTIONS.id];
// Views that take the whole window beside the sidebar.
const FULL_VIEWS = [VIEWS.SEARCH.id, VIEWS.DEVTOOLS.id];

/** True while the open view's title stands on the bar, beside the search. */
export const titleOnBar = van.state(false);

const shown = (node) => node.getClientRects().length > 0;
// A notice with nothing to say stands there empty.
const says = (node) => shown(node) && node.textContent.trim() !== "";
// What the frame looks through: the open page, never the ones opened before it, or the view when it has no pages.
const openBox = (view) => (view.id === VIEWS.PAGES.id && openPagePane()) || view;

/** Works the frame out again; set once the bar is made. */
let relayout = () => {};
/** The open page has rendered: frame it before it paints. */
export const frameSoon = () => requestAnimationFrame(() => relayout());

const pageLight = PageLight();
/** What lies behind every page, the viewport's first child. */
export const pageRoom = pageLight.element;

/**
 * The search's row: on a desktop window the open view's title leads it, then its buttons, then the search, whose
 * answers (`panel`) hang from the row.
 */
export const PageBar = ({ bar, panel }, close, listLine) => {
    const lead = div({ class: "page-bar__lead" });
    const tail = div({ class: "page-bar__tail" });
    const row = div(
        { class: () => `menu-top__row${titleOnBar.val ? " page-bar" : ""}` },
        lead,
        tail,
        bar,
        panel, // before Close, so Tab goes from the field to its answers
        close
    );

    // The header whose parts are on the bar. They are the page's own nodes, so what they show and do stays the page's.
    let docked = null;
    const putBack = () => {
        const { header, icon, words, actions } = docked;
        raise();
        if (icon) header.prepend(icon);
        header.querySelector(".account-tab-header__main").prepend(...words);
        header.append(...actions);
        header.removeAttribute("data-docked");
        docked = null;
    };
    const dock = (header) => {
        if (docked?.header === header) return;
        if (docked) putBack();
        if (header) {
            const main = header.querySelector(".account-tab-header__main");
            const icon = header.querySelector(".account-tab-header__icon");
            const words = [...main.children].filter((node) => !node.classList.contains("account-tab-header__desc"));
            const actions = [...header.children].filter((node) => node !== icon && node !== main);
            lead.append(...(icon ? [icon] : []), ...words);
            tail.append(...actions);
            header.setAttribute("data-docked", "");
            docked = { header, icon, words, actions };
        }
        titleOnBar.val = Boolean(header);
    };

    // The search keeps its place and width: a long total ("5 of 8 slots building · ...") that would push it goes down to
    // the description's line, and comes back up once there is room for both.
    // Looked up each time: a page's total can be another node after a read.
    let searchWidth = 0;
    const lowered = () => docked.header.querySelector(".account-tab-header__main > .amount-left");
    const titleOf = (box) => box.querySelector(".account-tab-header__title");
    // In a small window with the sidebar folded, the line that opens the level's list is an arrow at the page's title.
    const placeLine = () => {
        const title = isSmall.val && !listLine.hidden ? titleOf(lead) : null;
        listLine.toggleAttribute("data-in-bar", Boolean(title));
        titleOf(lead)?.toggleAttribute("data-opens-list", Boolean(title));
        const before = title ?? row;
        if (before.nextSibling !== listLine) before.parentNode.insertBefore(listLine, before.nextSibling);
    };
    // The title is as much its button as the arrow is.
    lead.addEventListener("click", (e) => {
        if (e.target.closest("[data-opens-list]")) listLine.querySelector("button").click();
    });
    const raise = () => {
        const total = lowered();
        if (total) (listLine.hasAttribute("data-in-bar") ? listLine : titleOf(lead)).after(total);
    };
    const fit = () => {
        row.removeAttribute("data-tight");
        if (!docked) return;
        const pushed = () => bar.offsetWidth < searchWidth - 1;
        const free = bar.offsetLeft - tail.offsetWidth - lead.offsetLeft - lead.offsetWidth;
        if (lowered() && !pushed() && free >= lowered().offsetWidth + 16) raise();
        const total = lead.querySelector(".amount-left");
        if (pushed() && total) docked.header.querySelector(".account-tab-header__main").prepend(total);
        // A title and buttons too long even so stand smaller, then without the page's picture, which the sidebar has too.
        for (const tight of ["", "most"]) if (pushed()) row.setAttribute("data-tight", tight);
    };

    // What the frame says about the page's nodes, taken off again once it no longer holds.
    let marks = new Map();
    const say = (found) => {
        for (const [node, names] of marks)
            for (const name of Object.keys(names))
                if (!(name in (found.get(node) ?? {}))) node.removeAttribute(`data-${name}`);
        for (const [node, names] of found)
            for (const [name, value] of Object.entries(names))
                if (node.getAttribute(`data-${name}`) !== value) node.setAttribute(`data-${name}`, value);
        marks = found;
    };

    // Each page's own width in rem, as its styles say it at this width of the window, without the one the frame has set.
    const widths = new WeakMap();
    const ownWidth = (page) => {
        const inner = window.innerWidth;
        if (widths.get(page)?.inner !== inner) {
            const set = page.style.getPropertyValue("--page-measure");
            page.style.removeProperty("--page-measure");
            const own = parseFloat(getComputedStyle(page).getPropertyValue("--page-measure"));
            if (set) page.style.setProperty("--page-measure", set);
            widths.set(page, { inner, own });
        }
        return widths.get(page).own;
    };

    /**
     * The page column and the column beside it, balanced in the window. The page column stands in the same place on
     * every list page, whether or not it has cheats. Where the window can't hold both, the page takes the room.
     */
    const place = (viewport, view, page) => {
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const pad = parseFloat(getComputedStyle(viewport).getPropertyValue("--page-pad")) || 0;
        const room = viewport.clientWidth - 2 * pad;
        const own = FULL_VIEWS.includes(view.id) ? null : ownWidth(page);
        const beside = (width) => (room - width - SIDE.gap - SIDE.max) / 2;
        // Where a list page ends with its cheats beside it. The Cheats area has none, so its columns take that room.
        const listRoom = room - SIDE.gap - SIDE.max;
        const beyond = view.id === VIEWS.CHEATS.id ? room : listRoom;
        const twoColumns = Math.min(TWO_COLUMNS.max * rem, beyond);
        const wide = twoColumns >= TWO_COLUMNS.min * rem;
        const isList = (own === LIST && view.id === VIEWS.PAGES.id) || LIST_VIEWS.includes(view.id);
        let width = room;
        let inset = 0;
        let columns = 2;
        if (own && wide) {
            width = isList ? twoColumns : own * rem;
            // Every page starts at the same place, whatever its width.
            inset = Math.max(0, beside(TWO_COLUMNS.max * rem));
            if (view.id === VIEWS.CHEATS.id && room - inset >= THREE_COLUMNS * rem) {
                width = room - inset;
                columns = 3;
            }
        } else if (own && room >= LIST * rem + SIDE.gap + SIDE.min) {
            inset = Math.max(0, beside(LIST * rem));
            width = Math.min(own * rem, room);
            if (page.hasAttribute("data-cheats"))
                width = Math.max(LIST * rem, Math.min(width, room - inset - SIDE.gap - SIDE.max));
        } else if (own) width = Math.min(room, TABLE * rem);
        // Raw settings keeps its editor beside its list, so it takes what the window has.
        if (view.id === VIEWS.RAW.id) width = Math.min(room - inset, own * rem);
        // Where a list page's list ends, and with the cheats beside it the bar: the same on every page.
        const listsAreWide = listRoom >= TWO_COLUMNS.min * rem;
        const listEnd = Math.min(
            room,
            listsAreWide
                ? Math.min(TWO_COLUMNS.max * rem, listRoom)
                : Math.max(LIST * rem, Math.min(TABLE * rem, listRoom - Math.max(0, beside(LIST * rem))))
        );
        const column = Math.min(room, listEnd + SIDE.gap + SIDE.max);
        // A page that takes the whole room starts further left than a list page: its bar is that much longer.
        const listInset = Math.max(0, beside((listsAreWide ? TWO_COLUMNS.max : LIST) * rem));
        const barWidth = listInset + column - inset;
        // Home's second list ends with the search over it.
        if (view.id === VIEWS.HOME.id && window.innerWidth >= 1440) width = Math.max(width, barWidth);
        // It starts before the list's end, so it is wide enough where no cheats stand beside the page.
        const over = window.innerWidth >= 1780 ? 440 : window.innerWidth >= 1200 ? 276 : 226;
        const side = column - listEnd + over;
        // In the game Close stands at the end of it, so the search starts at the same place there; a small window's has
        // no width to give.
        searchWidth = side - (close && window.innerWidth >= 1200 ? close.offsetWidth + 10 : 0);
        viewport.style.setProperty("--list-end", `${listEnd}px`);
        viewport.style.setProperty("--bar-width", `${barWidth}px`);
        viewport.style.setProperty("--side-width", `${side}px`);
        viewport.style.setProperty("--search-width", `${searchWidth}px`);
        viewport.style.setProperty("--page-inset", `${inset}px`);
        page.style.setProperty("--page-measure", `${width / rem}rem`);
        return wide && isList ? columns : 0;
    };

    /** What stands under the bar: the page's panel, or what its description parts from (Home's two lists). */
    const markPage = (page, found, columns) => {
        const top = docked.header.closest(".account-page-top, .search-page-top") ?? docked.header;
        const under = [];
        for (let node = top.nextElementSibling; node; node = node.nextElementSibling) if (says(node)) under.push(node);
        // A notice between the title and the list stands in the panel's top; the list, its loading line or why it
        // didn't load is the panel.
        const inPages = Boolean(page.closest("#pages-tab"));
        const strips = [top];
        while (under.length > 1 && inPages) strips.push(under.shift());
        let panel = under[0] ?? null;
        while (panel && !panel.matches(".tabbed-list, .search-layout, .home-lists, .account-loader, .empty-state"))
            panel = [...panel.children].find(says) ?? null;
        const joined = Boolean(panel) && !panel.matches(".home-lists") && (inPages || !panel.matches(".empty-state"));
        for (const strip of strips) found.set(strip, { strip: "" });
        found.set(strips[strips.length - 1], { strip: joined ? "last" : "alone" });
        if (joined) found.set(panel, { joined: "" });

        const panels = [...page.querySelectorAll(".tabbed-list")].filter(
            (list) => shown(list) && !list.closest(".system-cheats")
        );
        // Two panels, or one the page wraps in a box of its own (the 3D Printer's characters): their whole box scrolls.
        const stack = panels[0]?.closest(".account-list");
        if (stack && (panels.length > 1 || panels[0].parentElement !== stack)) found.set(stack, { stack: "" });
        if (columns && panels.length) markColumns(panels[panels.length - 1], found, columns);
    };
    // Rows run in two or three columns, read across; as many on one line. A table, and a list the search has cut
    // down to one row, keep one.
    const markColumns = (list, found, columns) => {
        const rows = [...list.querySelectorAll(".account-row")].filter(shown);
        if (rows.some((row) => row.matches(".account-row--head"))) return;
        const inRow = (row) => row.parentElement.closest(".account-row");
        // Down a list the fields line up: they narrow only where none shows a max beside it, which needs the full width.
        const pane = rows[0]?.closest('[role="tabpanel"]') ?? list;
        const fields = pane.querySelector(".number-input-wrapper--capped") ? "full" : "narrow";
        for (const group of new Set(rows.filter((row) => !inRow(row)).map((row) => row.parentElement))) {
            const cells = [...group.children].filter(shown);
            if (cells.filter((node) => node.matches(".account-row")).length < 2) continue;
            found.set(group, { columns: String(columns), fields });
            // Its settings float over the page: no row there is ever higher than its neighbours for it.
            if (group.matches(".cheats-rows")) continue;
            // A row whose neighbour opened (a skull pick) keeps its own height, its words in place.
            const opened = (cell) => Boolean(cell.querySelector('[aria-expanded="true"]'));
            let line = [];
            const endLine = () => {
                for (const cell of line)
                    if (line.some((other) => other !== cell && opened(other))) found.set(cell, { beside: "" });
                line = [];
            };
            for (const cell of cells) {
                if (cell.matches(".account-row")) line.push(cell);
                if (line.length === columns || !cell.matches(".account-row")) endLine();
            }
            endLine();
        }
    };

    // A row's picture that arrives moves nothing, and measuring the page for each would halt a list that scrolls.
    const watchPage = new MutationObserver((changes) => {
        if (changes.some(({ target }) => !target.closest(".game-picture"))) soon();
    });
    const watchSize = new ResizeObserver(() => apply());
    let watched = null;
    const apply = () => {
        const viewport = row.closest(".viewport");
        const view = viewport && openView();
        if (!view) return;
        const desktop = isFramed();
        const box = openBox(view);
        const header = [...box.querySelectorAll(".account-tab-header")].find(shown) ?? null;
        // Focus on the list's arrow is lost on the way to the next page's title.
        const held = listLine.contains(document.activeElement) ? document.activeElement : null;
        dock(desktop ? header : null);
        placeLine();
        if (held !== document.activeElement) held?.focus({ preventScroll: true });
        viewport.classList.toggle("pages-frame", desktop);
        const container =
            box === view ? null : [...box.children].find((node) => node.classList.contains("tab-container"));
        const page = (docked && container) || view;
        if (watched !== page) {
            // The page left behind keeps its width: opened again it has it already, and isn't styled twice. Only a view
            // around this page gives its up, since the page would inherit it.
            if (watched?.contains(page)) watched.style.removeProperty("--page-measure");
            watchPage.disconnect();
            watchPage.observe(page, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ["class", "hidden", "data-cheats"],
            });
            watchSize.disconnect();
            watchSize.observe(viewport);
            watchSize.observe(lead);
            watched = page;
        }
        const found = new Map();
        if (docked) markPage(page, found, place(viewport, view, page));
        // Without the bar (a narrower window) both go back to their own width.
        else for (const node of [view, container]) node?.style.removeProperty("--page-measure");
        say(found);
        fit();
        // A list first, then the box it scrolls with: what stands there is the box's to say. One that is no longer such a
        // box lets go of it.
        for (const list of [...box.querySelectorAll(LIST_SCROLLERS)].filter(shown).reverse()) standHeads(list);
        const loading = [...box.querySelectorAll(".account-loader")].some(shown);
        // The page's own list, not a short one over it.
        const list =
            [...box.querySelectorAll(".tabbed-list__body")]
                .filter((body) => shown(body) && !body.closest(".system-cheats"))
                .sort((a, b) => b.scrollHeight - a.scrollHeight)[0] ??
            [...box.querySelectorAll(".account-list")].find(shown);
        pageLight.show({
            world: view.id === VIEWS.PAGES.id ? store.app.menuWorld : null,
            light: header?.dataset.light,
            listTop: loading
                ? null
                : desktop && list
                  ? list.getBoundingClientRect().top - viewport.getBoundingClientRect().top
                  : 383,
        });
    };
    let queued = false;
    const soon = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            apply();
        });
    };
    relayout = apply;
    van.derive(() => {
        store.app.activeTab;
        store.app.menuPage;
        store.app.menuWorld;
        searchHits.val;
        isRail();
        isSmall.val;
        soon();
    });
    scrollFromAnywhere();
    document.addEventListener(
        "scroll",
        ({ target }) => {
            if (target.matches?.(LIST_SCROLLERS)) standHeads(target);
        },
        { capture: true, passive: true }
    );
    return row;
};

/** The open view's one scroll: the tallest box in it that has more to show. */
const SCROLLERS = ".tabbed-list__body, .account-list, .scroll-container, .history-pane, .home-lists";
const scrolls = (node) =>
    node.scrollHeight > node.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(node).overflowY);
const pageScroll = () => {
    const view = openView();
    if (!view) return null;
    return [view, ...openBox(view).querySelectorAll(SCROLLERS)]
        .filter((node) => shown(node) && !node.matches(".system-cheats__rows") && scrolls(node))
        .sort((a, b) => b.clientHeight - a.clientHeight)[0];
};

// A move glides like the browser's own scrolling, and a second one before it ends adds to it.
let gliding = null;
const glide = (box, to) => {
    const target = Math.max(
        0,
        Math.min(to(gliding?.box === box ? gliding.target : box.scrollTop), box.scrollHeight - box.clientHeight)
    );
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        box.scrollTop = target;
        return;
    }
    const running = gliding?.box === box;
    gliding = { box, target, last: box.scrollTop };
    if (running) return;
    const step = () => {
        const { box: now, target: end } = gliding;
        // Scrolled by something else meanwhile (the bar dragged, a wheel over the list): that wins.
        if (Math.abs(now.scrollTop - gliding.last) > 2) return (gliding = null);
        const left = end - now.scrollTop;
        if (Math.abs(left) < 1) {
            now.scrollTop = end;
            return (gliding = null);
        }
        gliding.last = now.scrollTop + (Math.abs(left) < 4 ? Math.sign(left) : left * 0.28);
        now.scrollTop = gliding.last;
        requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
};

const FIELD = "input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable]";
const KEYS = {
    PageDown: (box) => (at) => at + box.clientHeight * 0.85,
    PageUp: (box) => (at) => at - box.clientHeight * 0.85,
    Home: () => () => 0,
    End: (box) => () => box.scrollHeight,
};

/**
 * What stands over a list isn't among its rows for the browser, which gives the list no wheel and no finger from there:
 * the wheel is below, a finger here, and a list let go of in a throw glides on.
 */
const dragFromHeads = () =>
    document.addEventListener("pointerdown", (down) => {
        const head = down.pointerType === "touch" && down.isPrimary && down.target.closest?.("[data-stands]");
        if (!head) return;
        const box = listOf(head);
        // A finger stops a list that still glides.
        if (gliding?.box === box) gliding.target = box.scrollTop;
        let last = down;
        let speed = 0;
        let moves = false;
        const move = (e) => {
            if (e.pointerId !== down.pointerId) return;
            // A tap on a tab may shake a little.
            moves ||= Math.abs(e.clientY - down.clientY) > 8;
            if (!moves) return;
            const by = last.clientY - e.clientY;
            speed = by / Math.max(1, e.timeStamp - last.timeStamp);
            last = e;
            box.scrollTop += by;
        };
        const end = (e) => {
            if (e.pointerId !== down.pointerId) return;
            document.removeEventListener("pointermove", move);
            document.removeEventListener("pointerup", end);
            document.removeEventListener("pointercancel", end);
            if (moves && e.type === "pointerup" && e.timeStamp - last.timeStamp < 50)
                glide(box, (at) => at + speed * 250);
        };
        document.addEventListener("pointermove", move);
        document.addEventListener("pointerup", end);
        document.addEventListener("pointercancel", end);
    });

/** The wheel and the page keys move the page's one scroll from anywhere on it. */
export const scrollFromAnywhere = () => {
    dragFromHeads();
    // Passive: nothing under the pointer scrolls when this does, so there is nothing to stop.
    document.addEventListener(
        "wheel",
        (e) => {
            if (e.ctrlKey || e.shiftKey || !e.deltaY) return;
            const viewport = e.target.closest?.(".viewport");
            if (!viewport || e.target.closest(".answers")) return;
            const by = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? window.innerHeight : 1);
            const head = e.target.closest("[data-stands]");
            if (!head && !isFramed()) return;
            const under = head && listOf(head);
            // A box under the pointer that can still move that way (the cheats' own rows) takes it.
            for (let node = e.target; node !== viewport; node = node.parentElement) {
                if (node === under || !scrolls(node)) continue;
                if (by > 0 ? node.scrollTop + node.clientHeight < node.scrollHeight - 1 : node.scrollTop > 0) return;
            }
            const box = under ?? pageScroll();
            if (box && (head || !box.contains(e.target))) glide(box, (at) => at + by);
        },
        { passive: true }
    );
    document.addEventListener("keydown", (e) => {
        const to = KEYS[e.key];
        if (!to || !isFramed() || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (e.target.closest?.(FIELD)) return;
        const box = pageScroll();
        if (!box) return;
        e.preventDefault();
        glide(box, to(box));
    });
};
