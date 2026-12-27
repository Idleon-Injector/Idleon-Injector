/**
 * The top bar's search on the open page, for every page at once. As the player types it hides the page's shared rows
 * (`.account-row`) whose name or bonus doesn't match; a section left with no match hides with its heading, a tabbed
 * list's tabs say how many of their rows match, and a list left with none says so. Pages add nothing for it. A column
 * head row carries `account-row--head` and stays. A page without shared rows only gets the bar's list of the menu.
 *
 * It works on the page's DOM, so it reaches every page built from the shared rows without their code knowing; it
 * follows the page as its rows load or change, and never touches what the page itself hides.
 *
 * A list's tools act on what the search shows: they keep each entry's row and ask `shownBySearch(row)`, and their tray
 * line says "3 matching combat stamps" instead of "All 44 combat stamps" while `isSearching()`.
 *
 * Speed: what a pane's rows are found by, and which rows, sections, lists and tabs it has, is read once and kept until
 * its rows change (`readPane`); a keystroke only compares the kept words and marks the misses. The observer ignores
 * what the search itself changes (tool lines, "· 3 matching", Set all), which used to make every keystroke search the
 * page twice.
 */

import van from "../vendor/van-1.6.0.js";
import { paneOf } from "./openPage.js";
import { tabRequest } from "./pageRegistry.js";

// The rows the search leaves on the open page, or null while it isn't searching. Set only when it changes, so a tray
// line that redraws (and wakes the search) doesn't set it again.
export const searchHits = van.state(null);

/** Whether the top bar is searching the open page. */
export const isSearching = () => searchHits.val !== null;

/** Whether the search leaves `row` on screen: a tool acts on a row only when it does. */
export const shownBySearch = (row) => searchHits.val === null || searchHits.val.has(row);

const sameRows = (a, b) =>
    a === b || (a !== null && b !== null && a.size === b.size && [...a].every((row) => b.has(row)));

// A tile (Storage's item slots, a plot of the farm) is searched like a row, by its `data-search`.
const ANY = ".account-row, .item-slot, .game-tile, .press-tile";
const ROW = ".account-row:not(.account-row--head), .item-slot, .game-tile, .press-tile";
const normalize = (text) =>
    text
        .toLowerCase()
        .replace(/\u00ad/g, "") // where a long name may break (PressTile)
        .replace(/[_\s]+/g, " ")
        .trim();
// A cheat's strength open beside the page isn't the page's, and a picked square's card is that square's, as is what a
// pressed thing or a picked line shows on the right: the search leaves them as they are.
const BESIDE = ".strength-pane, .board-card, .field-card, .press-side__stage, .history-side";

const textsIn = (box, text) =>
    [...box.querySelectorAll("*")].filter((el) => !el.firstElementChild && normalize(el.textContent) === text);

/** Where to look for a line: its tab, if it names one, since another tab can say the same name. */
const boxOf = (pane, tab) => (tab && pane.querySelector(`.account-page-pane[data-tab="${tab}"]`)) || pane;

/** The rows of `box` that say a line's name, the one that also gives its bonus first; a row before a picture slot. */
const rowsOfLine = (box, name, { bonus }) => {
    const rank = (row) =>
        (textsIn(row, name).length ? 4 : 0) +
        (rowText(row).includes(normalize(bonus)) ? 2 : 0) +
        (row.matches(".account-row") ? 1 : 0);
    return [...box.querySelectorAll(ROW)]
        .filter((row) => rowText(row).includes(name))
        .map((row) => ({ row, rank: rank(row) }))
        .sort((a, b) => b.rank - a.rank)
        .map(({ row }) => row);
};

/**
 * What the menu's search found on a page (a row, a heading, a button) by its text there; a `line` the game names
 * (pageLines.js) also by its bonus and tab, since a name can stand on a page twice. Null until it is on screen: the
 * page may still load, and the tab it stands on is opened first.
 */
export const findPart = (pageId, part, line = null) => {
    const pane = paneOf(pageId);
    // The player went somewhere else meanwhile.
    if (!pane?.offsetParent) return null;
    const text = normalize(part);
    // Never outside the line's tab: its rows may come after the page shows (openTabFirst).
    const box = boxOf(pane, line?.tab);
    const [row] = line ? rowsOfLine(box, text, line) : [];
    const said = row ? [row] : textsIn(box, text);
    // A number that stands beside the page only once its picture is pressed: the picture that is found by its name.
    const found = said.length
        ? said
        : [...box.querySelectorAll(".press-tile")].filter((tile) => rowText(tile).includes(text));
    const shown = found.find((el) => el.offsetParent);
    // A place on the Map is its card, which comes up as it is found.
    if (shown) return shown.closest(`${ROW}, button, .map-card`) ?? shown;
    const hidden = found[0]?.closest(".account-page-pane--hidden");
    if (hidden) {
        // The page's own tabs and pickers (Caverns) follow a request; a list inside it has only its tab to click.
        tabRequest.val = { page: pageId, tab: hidden.dataset.tab };
        document.getElementById(hidden.getAttribute("aria-labelledby"))?.click();
    }
    return null;
};
const MISS = "data-search-miss";
const COUNT = "data-search-count";

// What a row is found by: its name and bonus (`.account-row__info`, all of it, a name that opens the row included), or,
// for a row that keeps its name elsewhere (a tile), its own words without its buttons. Pieces join with spaces ("#1"
// and "Egg" stay apart); save marks and hidden text never count, so "undo" doesn't find every row. A row's
// `data-search` adds words it is found by that the page doesn't show (a bundle's code).
const rowText = (row) => {
    const info = row.querySelector(".account-row__info");
    const byInfo = Boolean(info?.textContent.trim());
    const skip = byInfo ? "[role=status], [hidden]" : "button, [role=status], [hidden]";
    const walker = document.createTreeWalker(byInfo ? info : row, NodeFilter.SHOW_TEXT);
    const parts = row.dataset?.search ? [row.dataset.search] : [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.parentElement.closest(skip)) parts.push(node.data);
    }
    return normalize(parts.join(" "));
};

const noteFor = (query) => {
    const note = document.createElement("p");
    note.className = "page-search-none";
    note.textContent = `Nothing here matches "${query.trim()}".`;
    return note;
};

/**
 * What doesn't change while the player types: the pane's searchable rows with their words, and its sections, lists and
 * tabs with the rows in each. Read in one go (every read before any write); a parent's "is it hidden" is asked once.
 */
const readPane = (pane) => {
    const hidden = new Map();
    // A row the page itself hides, or a box around it hides (a filter, an unused entry), is neither searched nor
    // counted; a tab not open still is, so its tab can say how many of its rows match.
    const rendered = (node) => {
        if (!node || node === pane) return true;
        if (hidden.has(node)) return !hidden.get(node);
        const off =
            (!node.classList.contains("account-page-pane") && getComputedStyle(node).display === "none") ||
            !rendered(node.parentElement);
        hidden.set(node, off);
        return !off;
    };
    // A row inside another (a mob's characters) goes with the row that holds it.
    const insideRow = (row) => row.parentElement?.closest(ANY) && pane.contains(row.parentElement.closest(ANY));
    const rows = [...pane.querySelectorAll(ROW)].filter(
        (row) => !row.closest(BESIDE) && rendered(row) && !insideRow(row)
    );
    const words = new Map(rows.map((row) => [row, rowText(row)]));
    const rowsIn = (box) => rows.filter((row) => box.contains(row));
    const sections = [...pane.querySelectorAll(".account-section")]
        .map((box) => ({ box, rows: rowsIn(box) }))
        .filter(({ rows: inBox }) => inBox.length);
    const tabbed = [...pane.querySelectorAll(".tabbed-list:not(.no-tabs)")].map((list) => {
        // Its own panes, wherever the page puts them (the Sushi Station's stand beside its tabs), not a list's inside it.
        const inner = [...list.querySelectorAll(".tabbed-list")];
        const panes = [...list.querySelectorAll(".tabbed-list__body > .account-page-pane")].filter(
            (each) => !inner.some((other) => other.contains(each))
        );
        return { tabs: [...list.querySelectorAll(".tabbed-list__tabs [role=tab]")], panes: panes.map(rowsIn) };
    });
    const lists = [
        ...pane.querySelectorAll(".tabbed-list__body > .account-page-pane, .tabbed-list.no-tabs > .tabbed-list__body"),
    ];
    const boxes = (lists.length ? lists : [pane])
        .map((box) => ({ box, rows: rowsIn(box) }))
        .filter((b) => b.rows.length);
    return { rows, words, sections, tabbed, boxes };
};

/** Show only the rows of `pane` that match `query`, and return them; "" shows them all again and returns null. */
const filterPane = (pane, query, read) => {
    pane.querySelectorAll(`[${MISS}]`).forEach((node) => node.removeAttribute(MISS));
    pane.querySelectorAll(`[${COUNT}]`).forEach((node) => node.removeAttribute(COUNT));
    pane.querySelectorAll(".page-search-none").forEach((node) => node.remove());
    const words = normalize(query);
    if (!words) return null;
    const { rows, words: rowWords, sections, tabbed, boxes } = read();
    const hits = new Set(rows.filter((row) => rowWords.get(row).includes(words)));
    const anyHit = (inBox) => inBox.some((row) => hits.has(row));

    // A tile goes with its switch (PressTile's box around the two).
    rows.forEach((row) => hits.has(row) || (row.closest(".press-cell") ?? row).setAttribute(MISS, ""));
    sections.forEach(({ box, rows: inBox }) => anyHit(inBox) || box.setAttribute(MISS, ""));
    tabbed.forEach(({ tabs, panes }) =>
        tabs.forEach((tab, i) =>
            tab.setAttribute(COUNT, String((panes[i] ?? []).filter((row) => hits.has(row)).length))
        )
    );
    // What it found beside the lists (the Sushi Station's Salt) stays on screen whichever tab is open: no list says
    // "nothing" then.
    const listed = new Set(boxes.flatMap(({ rows: inBox }) => inBox));
    if ([...hits].some((row) => !listed.has(row) && !row.closest(".account-page-pane--hidden"))) return hits;
    boxes.forEach(({ box, rows: inBox }) => {
        if (anyHit(inBox)) return;
        // A list without tabs (a page's Gem shop) steps aside while another list has what the player looks for.
        const list = hits.size > 0 && box.closest(".tabbed-list.no-tabs");
        if (list) list.setAttribute(MISS, "");
        else box.append(noteFor(query));
    });
    return hits;
};

// A change the observer needs to search again for: one in a row, or one that adds, removes, shows or hides rows. What
// the search's own result redraws (a tools line, "· 3 matching", a picker's list) holds no rows and is left alone.
const targetOf = (record) => (record.target.nodeType === 1 ? record.target : record.target.parentElement);
const movesRows = (record) =>
    record.type === "childList" &&
    [...record.addedNodes, ...record.removedNodes].some(
        (node) => node.nodeType === 1 && (node.matches(ANY) || node.querySelector(ANY))
    );
// Classes a list puts on itself because the search shows its tools line ("3 matching"): the search's own redraw.
// ponytail: named one by one; a list that marks itself for the search another way adds its class here.
const OWN_CLASSES = new Set(["has-tools"]);
const ownClassChange = (record) => {
    if (record.type !== "attributes" || record.attributeName !== "class") return false;
    const before = new Set(String(record.oldValue ?? "").split(/\s+/));
    const after = new Set(String(record.target.getAttribute("class") ?? "").split(/\s+/));
    const flipped = [...before, ...after].filter((name) => before.has(name) !== after.has(name));
    return flipped.length > 0 && flipped.every((name) => OWN_CLASSES.has(name));
};
const touchesRows = (record) => {
    const target = targetOf(record);
    if (!target || ownClassChange(record)) return false;
    if (target.closest(ANY)) return true;
    return record.type === "childList" ? movesRows(record) : Boolean(target.querySelector(ANY));
};

/**
 * The kept row whose words `record` changed, when that is all it did (a value the page wrote, a save mark), or null
 * when it may add, remove, show or hide rows. Pages with live values change their rows' words every few seconds: only
 * those rows are read again, not the whole page.
 */
const wordsOnly = (record, words) => {
    const target = targetOf(record);
    if (!target || movesRows(record)) return null;
    // The row itself changing its class or hidden may show or hide it.
    if (record.type === "attributes" && target.matches(ANY)) return null;
    // A row inside another goes with the row that holds it.
    for (let row = target.closest(ANY); row; row = row.parentElement?.closest(ANY)) if (words.has(row)) return row;
    return null;
};

/**
 * The search of whichever page is open. `follow(pageId)` when another page opens ("" for none), `search(text)` as the
 * player types; `hasRows` says whether the open page has rows to search. `prime()` reads the rows ahead (the box
 * got focus), so the first key doesn't wait for them.
 */
export const createPageSearch = () => {
    const hasRows = van.state(false);
    let pageId = "";
    let query = "";
    let pane = null;
    // The pane's rows and words, read at the first keystroke and kept until they change.
    let kept = null;
    const read = () => (kept ??= readPane(pane));
    const apply = () => {
        observer.disconnect();
        const found = pageId ? paneOf(pageId) : null;
        if (found !== pane) kept = null;
        pane = found;
        hasRows.val = Boolean(pane?.querySelector(ROW));
        const hits = pane ? filterPane(pane, query, read) : null;
        // rawVal: the bar calls this inside its own derives, which must not start following the result.
        if (!sameRows(hits, searchHits.rawVal)) searchHits.val = hits;
        // The pages may not be on screen yet (the menu still loading): wait for the page to appear.
        if (!pane) return void (pageId && observer.observe(document.body, { childList: true, subtree: true }));
        // Rows load after the page opens, change as it saves, and come and go with its own filters: the search keeps
        // up with them. Its own marks are data attributes, so they don't wake it again.
        observer.observe(pane, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeOldValue: true,
            attributeFilter: ["class", "hidden"],
        });
    };
    const observer = new MutationObserver((records) => {
        // While the page isn't on screen yet, any change may be it arriving.
        if (pane && !records.some(touchesRows)) return;
        const changed = kept && records.filter(touchesRows).map((record) => wordsOnly(record, kept.words));
        if (changed && changed.every(Boolean)) new Set(changed).forEach((row) => kept.words.set(row, rowText(row)));
        else kept = null;
        apply();
    });
    return {
        hasRows,
        prime: () => void (pane && read()),
        follow: (id) => {
            if (pane) filterPane(pane, "", read);
            kept = null;
            pageId = id;
            query = "";
            apply();
        },
        search: (text) => {
            if (text === query) return;
            query = text;
            apply();
        },
    };
};
