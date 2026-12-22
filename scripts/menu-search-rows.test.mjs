// The menu search on a page with rows: typing filters the rows and nothing covers them; a slim line says what more the
// menu has, Show or Down opens the whole list ("On this page" first), Esc folds it back. Also the row filter's speed:
// it reads the rows once, not on every key.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";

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
    querySelector: (selector) => (selector.startsWith(".account-row") ? rows[0] : null),
    querySelectorAll: (selector) =>
        selector === ".account-row:not(.account-row--head), .item-slot"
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
        matches: (selector) => selector === ".account-row, .item-slot",
        querySelector: (selector) =>
            selector === ".account-row__name" || selector === ".account-row__info" ? words : null,
    });
    words.closest = (selector) => (selector === ".account-row, .item-slot" ? node : null);
    words.parentElement = node;
    return Object.assign(node, { words });
};
const rows = ["Candy Jar", "Big Candy", "Golden Egg"].map(row);
globalThis.document.querySelector = () => pane;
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

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const pause = () => new Promise((resolve) => setTimeout(resolve, MENU_WAIT_MS + 20));
const find = (node, match) => (match(node) ? [node] : (node.childNodes ?? []).flatMap((child) => find(child, match)));
const text = (node) => (typeof node === "string" ? node : (node.data ?? (node.childNodes ?? []).map(text).join("")));
const bar = MenuSearch();
const field = find(bar, (node) => node.nodeName === "input")[0];
field.blur = field.setSelectionRange = () => {};
const type = async (value, wait = pause) => {
    field.value = value;
    field.listeners.input({ target: field });
    await wait();
};
const key = async (name) => {
    field.listeners.keydown({ key: name, preventDefault() {}, stopPropagation() {} });
    await settle();
};
const options = () => find(bar, (node) => node.attributes?.role === "option").map(text);
const groups = () =>
    find(bar, (node) => node.attributes?.role === "group").map((group) => group.attributes["aria-label"]);
const moreLine = () => find(bar, (node) => String(node.attributes?.class ?? "").includes("menu-search-more"))[0];
const showButton = () => find(moreLine(), (node) => node.nodeName === "button")[0];
const lineShown = () => !moreLine().attributes.hidden;
const attr = (name) =>
    typeof field.attributes[name] === "function" ? field.attributes[name]() : field.attributes[name];

test("on a page with rows, typing only filters the rows; a slim line says what more the menu has", async () => {
    await settle();
    assert.equal(attr("placeholder"), "Search Cheats and the menu");
    field.listeners.focus();
    await type("candy");
    assert.deepEqual(
        [...searchHits.val].map((hit) => hit.querySelector(".account-row__name").textContent),
        ["Candy Jar", "Big Candy"],
        "the rows follow the box"
    );
    assert.deepEqual(options(), [], "no list over the rows");
    assert.equal(String(attr("aria-expanded")), "false");
    assert.ok(lineShown(), "the line shows");
    assert.match(text(moreLine()), /^\d+ more in the menu·Show$/);

    field.listeners.blur();
    await settle();
    assert.ok(!lineShown(), "only while the box has focus");
    field.listeners.focus();
    await settle();
    assert.ok(lineShown());
});

test("Down opens the whole list with this page first; Esc folds it back to the line, keeping the words", async () => {
    await type("candy");
    await key("ArrowDown");
    assert.deepEqual(groups().slice(0, 2), ["On this page", "Cheats"], "this page first, then the rest of the menu");
    assert.deepEqual(options().slice(0, 2), ["Candy JarCheats", "Big CandyCheats"], "the rows, with where they are");
    assert.equal(String(attr("aria-expanded")), "true");
    assert.ok(!lineShown(), "the line steps aside for the list");

    await key("Escape");
    assert.deepEqual(options(), [], "Esc folds the list");
    assert.equal(field.value, "candy", "and keeps the words");
    assert.ok(lineShown(), "the line is back");
    await key("Escape");
    assert.equal(attr("value") ?? field.value, "", "a second Esc empties the box");
});

test("Show opens the list too; with nothing more in the menu there is no line", async () => {
    field.listeners.focus();
    await type("candy");
    showButton().listeners.mousedown({ preventDefault() {} });
    await settle();
    assert.equal(groups()[0], "On this page");
    await key("Escape");

    await type("golden egg");
    assert.deepEqual([...searchHits.val].length, 1);
    assert.ok(!lineShown(), "the menu has nothing more than the page");
});

test("the rows follow every key at once; the menu waits for a pause", async () => {
    field.listeners.focus();
    await type("cand", settle);
    assert.equal(searchHits.val.size, 2, "the rows already filtered");
    assert.ok(!lineShown(), "the menu hasn't searched yet");
    await pause();
    assert.ok(lineShown(), "after the pause it has");
});

test("a key typed before the pause doesn't search the menu for the words before it", async () => {
    field.listeners.focus();
    await type("", settle);
    await type("cand", settle);
    await key("y");
    assert.ok(!lineShown(), "still waiting for the pause");
    await type("", settle);
});

test("the row filter reads the rows once while the player types, not on every key", async () => {
    // Another view and back: the rows are read afresh.
    store.app.activeTab = VIEWS.ACCOUNT_OPTIONS.id;
    await settle();
    store.app.activeTab = VIEWS.CHEATS.id;
    await settle();
    reads.styles = reads.walks = 0;
    field.listeners.focus();
    assert.equal(reads.walks, rows.length, "the rows are read when the box gets focus, before the first key");
    for (const word of ["c", "ca", "can", "cand", "candy", "cand", "can"]) await type(word, settle);
    assert.equal(reads.walks, rows.length, "each row's words read once");
    assert.ok(reads.styles <= rows.length + 1, `each row's and parent's layout read once (${reads.styles})`);
    await type("", settle);
});

test("a live value written in a row re-reads that row only; a row added re-reads the page", async () => {
    field.listeners.focus();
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

test("a row in another tab of the Cheats area opens that tab there, not a page", async () => {
    let clicks = 0;
    const tabButton = fakeNode({ textContent: "Multipliers", click: () => clicks++ });
    const list = fakeNode({
        querySelectorAll: (selector) => (selector.includes("[role=tab]") ? [tabButton] : [hiddenPane]),
    });
    const hiddenPane = fakeNode({
        dataset: { tab: "Multipliers" },
        classList: { contains: (name) => name === "account-page-pane--hidden" },
        closest: (selector) => (selector === ".tabbed-list" ? list : null),
    });
    const hidden = row("Candy Multiplier");
    hidden.closest = (selector) => (selector.includes(".account-page-pane") ? hiddenPane : null);
    rows.push(hidden);
    pageChanged([{ type: "childList", target: pane, addedNodes: [hidden], removedNodes: [] }]);
    field.listeners.focus();
    await type("candy multiplier");
    await key("ArrowDown");
    const at = options().indexOf("Candy MultiplierMultipliers");
    assert.ok(at >= 0, `the row shows with its tab (${options()})`);
    find(bar, (node) => node.attributes?.role === "option")[at].listeners.mousedown({ preventDefault() {} });
    assert.equal(clicks, 1, "its tab opens");
    assert.equal(store.app.activeTab, VIEWS.CHEATS.id, "the Cheats area stays open");
    rows.pop();
    pageChanged([{ type: "childList", target: pane, addedNodes: [], removedNodes: [hidden] }]);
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
