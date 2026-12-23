// The search's walk of the cheat list (about 9,500 entries in game) waits until the menu has painted: at the start it
// held up Home, twice. Counted, not timed, so a fast machine can't hide it coming back.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { holdsControls, importRepo, loadUi, turns } from "./known-bugs/index.mjs";

const TinyRouter = createRequire(import.meta.url)("../src/modules/server/tinyRouter");
const { store } = await loadUi(new TinyRouter());
const { default: vanX } = await importRepo("src/ui/vendor/van-x-0.6.3.js");
const { menuTree } = await importRepo("src/ui/menu/pageRegistry.js");
const { buildMenuTree } = await importRepo("src/ui/menu/menuModel.js");
holdsControls();
globalThis.document.addEventListener = () => {};
globalThis.document.querySelector ??= () => null;
globalThis.document.querySelectorAll ??= () => [];
const { MenuSearch } = await importRepo("src/ui/components/MenuSearch.js");

// The browser's idle moments come when the test says so.
let waiting = [];
globalThis.window.requestIdleCallback = (fn) => waiting.push(fn);
const idleNow = async () => {
    for (const fn of waiting.splice(0)) fn();
    await turns();
};

let reads = 0;
const CHEATS = [{ value: "wide autoloot", message: "loot goes to your chest", category: "wide", toggle: true }];
const counted = new Proxy(CHEATS, {
    get(target, key, receiver) {
        if (key === "0") reads++;
        return Reflect.get(target, key, receiver);
    },
});
store.data.accountSchema = { 0: { name: "Unrelated" } };

/** A menu whose cheat list and pages just came in, in that order, as at the start. */
const start = async () => {
    waiting = [];
    menuTree.val = null;
    store.data.cheats = [];
    await turns();
    const search = MenuSearch();
    store.data.cheats = vanX.noreactive(counted);
    await turns();
    menuTree.val = buildMenuTree([]);
    await turns();
    reads = 0;
    return search;
};
const often = ({ panel }) => panel.querySelectorAll(".answer").length;

test("the cheat list is walked for the search in an idle moment, not while the menu starts", async () => {
    const search = MenuSearch();
    store.data.cheats = vanX.noreactive(counted);
    menuTree.val = buildMenuTree([]);
    await turns();
    assert.equal(reads, 0, "nothing walked the list before the browser was idle");
    assert.ok(waiting.length > 0, "it asked for an idle moment");
    await idleNow();
    assert.ok(reads > 0, "then it is read ahead, before the search is used");
    reads = 0;
    search.bar.querySelector(".menu-search-input").listeners.focus();
    await turns();
    assert.equal(often(search), 1, "and the first use finds the cheat");
});

test("a search used before that moment doesn't wait for it", async () => {
    const search = await start();
    search.bar.querySelector(".menu-search-input").listeners.focus();
    await turns();
    assert.ok(waiting.length > 0, "no idle moment came yet");
    assert.equal(often(search), 1);
    assert.ok(reads > 0, "the first use walked the list");
    reads = 0;
    await idleNow();
    assert.equal(reads, 0, "so the idle moment doesn't walk it again");
});
