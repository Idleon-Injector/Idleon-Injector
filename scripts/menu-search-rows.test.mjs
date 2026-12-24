// "This page only": the search filters the open page's rows, with nothing over them; without it, it looks everywhere and
// leaves the page's rows alone. Also the row filter's speed: it reads the rows once, not on every key.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { holdsControls, importRepo, loadUi, turns } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);
const TinyRouter = require("../src/modules/server/tinyRouter");
const { setupCheatRoutes } = require("../src/modules/server/routes/cheats");

const SUGGESTIONS = [
    { value: "wide", message: "all account-wide cheats", category: "wide" },
    { value: "wide candy", message: "candy use everywhere", category: "wide" },
    { value: "drop Timecandy1", message: "24 Hr Time Candy", category: "drop", needsParam: true },
];
const router = new TinyRouter();
setupCheatRoutes(router, {
    callHelper: async () => ({ value: SUGGESTIONS }),
    executeCheat: async () => ({ value: { ok: true, message: "" } }),
});
const { store } = await loadUi(router);
store.app.config = { cheatConfig: {} };
await store.loadCheats();

// The open view's rows, just what the row filter and the list read: a name, the row's words, no layout.
const reads = { styles: 0, walks: 0 };
const fakeNode = (extra) => ({
    attributes: {},
    classList: { contains: () => false },
    closest: () => null,
    setAttribute(name, value) {
        this.attributes[name] = value;
    },
    removeAttribute(name) {
        delete this.attributes[name];
    },
    ...extra,
});
const pane = fakeNode({
    nodeType: 1,
    notes: [],
    append(note) {
        this.notes.push(note);
    },
    contains: (node) => rows.includes(node),
    getAttribute: () => "cheats",
    querySelector: (selector) => (selector.startsWith(".account-row") ? rows[0] : null),
    querySelectorAll: (selector) =>
        selector === ".account-row:not(.account-row--head), .item-slot, .game-tile, .press-tile"
            ? rows
            : selector.startsWith("[data-search")
              ? [...rows, pane].filter((node) => selector.slice(1, -1) in node.attributes)
              : [],
});
const row = (name) => {
    const words = fakeNode({ nodeType: 1, textContent: name, matches: () => false });
    const node = fakeNode({
        nodeType: 1,
        parentElement: pane,
        matches: (selector) => selector === ".account-row, .item-slot, .game-tile, .press-tile",
        querySelector: (selector) =>
            selector === ".account-row__name" || selector === ".account-row__info" ? words : null,
    });
    words.closest = (selector) => (selector === ".account-row, .item-slot, .game-tile, .press-tile" ? node : null);
    words.parentElement = node;
    return Object.assign(node, { words });
};
const rows = ["Candy Jar", "Big Candy", "Golden Egg"].map(row);
globalThis.document.querySelector = () => ({ children: [pane] });
globalThis.NodeFilter = { SHOW_TEXT: 4 };
globalThis.document.createTreeWalker = (info) => {
    reads.walks++;
    let done = false;
    return { nextNode: () => (done ? null : ((done = true), { data: info.textContent, parentElement: fakeNode() })) };
};
globalThis.getComputedStyle = () => {
    reads.styles++;
    return { display: "flex" };
};

// The page's changes, as the search's observer hears them.
const observers = [];
globalThis.MutationObserver = class {
    constructor(callback) {
        observers.push(callback);
    }
    observe() {}
    disconnect() {}
};
const pageChanged = (records) => observers.forEach((callback) => callback(records));

const { MenuSearch, MENU_WAIT_MS } = await importRepo("src/ui/components/MenuSearch.js");
const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
const { VIEWS } = await importRepo("src/ui/state/constants.js");
store.app.activeTab = VIEWS.CHEATS.id;

holdsControls();
const settle = turns;
const pause = () => new Promise((resolve) => setTimeout(resolve, MENU_WAIT_MS)).then(turns);
const find = (node, match) => (match(node) ? [node] : (node.childNodes ?? []).flatMap((child) => find(child, match)));
const { bar, open } = MenuSearch();
const [field, box] = find(bar, (node) => node.nodeName === "input");
const type = async (value, wait = pause) => {
    field.value = value;
    field.listeners.input({ target: field });
    await wait();
};
const onlyThisPage = async (checked) => {
    box.listeners.change({ target: { checked } });
    await settle();
};
const attr = (name) =>
    typeof field.attributes[name] === "function" ? field.attributes[name]() : field.attributes[name];
const matching = () => searchHits.val && [...searchHits.val].map((hit) => hit.words.textContent);

test("the search looks everywhere and leaves the page alone, until This page only is ticked", async () => {
    await settle();
    assert.equal(attr("placeholder"), "Search everything");
    field.listeners.focus();
    await type("candy");
    assert.equal(matching(), null, "the page keeps all its rows");
    assert.equal(open.val, true, "the answers are open");

    await onlyThisPage(true);
    assert.equal(attr("placeholder"), "Search Cheats");
    assert.deepEqual(matching(), ["Candy Jar", "Big Candy"], "the rows follow the same words");
    assert.equal(open.val, false, "nothing lies over them");
    await type("cand", settle);
    assert.deepEqual(matching(), ["Candy Jar", "Big Candy"], "and every key at once");
    assert.equal(open.val, false);

    await onlyThisPage(false);
    assert.equal(matching(), null, "unticked, the page shows all its rows again");
    assert.equal(open.val, true, "and the answers are back");
});

test("a line that stands in a picked line's detail beside the list is left alone (#735)", async () => {
    await onlyThisPage(true);
    const { closest } = rows[0];
    rows[0].closest = (selector) => (selector.includes(".history-side") ? rows[0] : null);
    const moved = { type: "childList", target: pane, addedNodes: [rows[0]], removedNodes: [] };
    try {
        await type("candy", settle);
        pageChanged([moved]);
        assert.deepEqual(matching(), ["Big Candy"], "it isn't searched, so it isn't hidden either");
    } finally {
        rows[0].closest = closest;
        pageChanged([moved]);
        await type("", settle);
        await onlyThisPage(false);
    }
});

test("another page starts the search fresh", async () => {
    await onlyThisPage(true);
    await type("candy", settle);
    store.app.activeTab = VIEWS.ACCOUNT_OPTIONS.id;
    await settle();
    assert.equal(matching(), null);
    assert.equal(attr("value"), "", "the words are gone");
    assert.equal(attr("placeholder"), "Search everything", "and so is This page only");
    store.app.activeTab = VIEWS.CHEATS.id;
    await settle();
});

test("the row filter reads the rows once while the player types, not on every key", async () => {
    // Another view and back: the rows are read afresh.
    store.app.activeTab = VIEWS.ACCOUNT_OPTIONS.id;
    await settle();
    store.app.activeTab = VIEWS.CHEATS.id;
    await settle();
    reads.styles = reads.walks = 0;
    field.listeners.focus();
    await onlyThisPage(true);
    assert.equal(reads.walks, rows.length, "the rows are read when the box gets focus, before the first key");
    for (const word of ["c", "ca", "can", "cand", "candy", "cand", "can"]) await type(word, settle);
    assert.equal(reads.walks, rows.length, "each row's words read once");
    assert.ok(reads.styles <= rows.length + 1, `each row's and parent's layout read once (${reads.styles})`);
    await type("", settle);
});

test("a live value written in a row re-reads that row only; a row added re-reads the page", async () => {
    await type("candy", settle);
    reads.styles = reads.walks = 0;
    // The page writes a new value into Big Candy's row.
    rows[1].words.textContent = "Big Candy 12";
    pageChanged([{ type: "characterData", target: { nodeType: 3, parentElement: rows[1].words } }]);
    assert.equal(reads.walks, 1, "that row's words, read again");
    assert.equal(reads.styles, 0, "no layout read");
    assert.equal(searchHits.val.size, 2, "the rows stay filtered");

    // A list showing its tools line for the search ("2 matching") is the search's own redraw.
    const list = (before, after) => ({
        type: "attributes",
        attributeName: "class",
        oldValue: before,
        target: {
            nodeType: 1,
            getAttribute: () => after,
            matches: () => false,
            closest: () => null,
            querySelector: () => rows[0],
        },
    });
    pageChanged([list("tabbed-list", "tabbed-list has-tools")]);
    assert.equal(reads.walks, 1, "its tools line reads nothing again");
    pageChanged([list("tabbed-list", "tabbed-list is-collapsed")]);
    assert.equal(reads.walks, 1 + rows.length, "another class on a box of rows may hide them: every row read again");

    rows.push(row("Candy Cane"));
    pageChanged([{ type: "childList", target: pane, addedNodes: [rows[3]], removedNodes: [] }]);
    assert.equal(reads.walks, 1 + 3 + rows.length, "a row added: every row read again");
    assert.equal(searchHits.val.size, 3, "and the new one is found");
    rows.pop();
    rows[1].words.textContent = "Big Candy";
    pageChanged([{ type: "childList", target: pane, addedNodes: [], removedNodes: [rows[0]] }]);
    await type("", settle);
});

// Review of #632: "salt" lit the Salt beside the Sushi Station's slots, and the slots said "Nothing here matches".
test("a row found beside the lists keeps them from saying nothing matches", async (t) => {
    const notes = [];
    const list = fakeNode({
        contains: (node) => rows.indexOf(node) < 2,
        append: (note) => notes.push(note.textContent),
    });
    const all = pane.querySelectorAll;
    pane.querySelectorAll = (selector) => (selector.startsWith(".tabbed-list__body >") ? [list] : all(selector));
    t.after(() => (pane.querySelectorAll = all));
    store.app.activeTab = VIEWS.ACCOUNT_OPTIONS.id;
    await settle();
    store.app.activeTab = VIEWS.CHEATS.id;
    await settle();
    await onlyThisPage(true);
    await type("golden", settle);
    assert.deepEqual(matching(), ["Golden Egg"]);
    assert.deepEqual(notes, []);
    await type("sushi", settle);
    assert.deepEqual(notes, ['Nothing here matches "sushi".'], "nothing at all is still said");
    await type("", settle);
});

test("a setting picked on its page opens in that page's Cheats panel", () => {
    store.openMenu({
        world: 5,
        page: "w5.caverns",
        cheat: "w5 holes",
        setting: "cheatConfig.w5.holes.Cost_FountainUPG",
    });
    assert.equal(store.app.cheatFocus.cheat, "w5 holes");
    assert.equal(store.app.cheatFocus.setting, "cheatConfig.w5.holes.Cost_FountainUPG");
    assert.equal(store.app.activeTab, VIEWS.PAGES.id, "on the page, not the Cheats area");
});
