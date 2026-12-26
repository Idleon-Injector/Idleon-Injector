// A page's cheats panel waits for the page before it places itself and shows a search hit. A page that never shows
// (left at once, the menu hidden) used to ask for a frame forever, twice over.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store } = await loadUi(router);
globalThis.CSS = { escape: (s) => s };
const { PAGE_CHEATS } = await importRepo("src/ui/menu/pageCheats.js");
const { SystemCheats } = await importRepo("src/ui/components/SystemCheats.js");
const { VIEWS } = await importRepo("src/ui/state/constants.js");

// Frames run only when the test runs them.
let frames = [];
globalThis.requestAnimationFrame = (callback) => frames.push(callback);
const runFrames = (most) => {
    let ran = 0;
    while (frames.length && ran < most) {
        const now = frames;
        frames = [];
        for (const callback of now) callback();
        ran++;
    }
    return ran;
};
const { createElement } = globalThis.document;
// Resize watchers the test can call, as the browser does when a hidden page shows.
const watchers = [];
globalThis.ResizeObserver = class {
    constructor(callback) {
        this.callback = callback;
        this.watched = [];
        watchers.push(this);
    }
    observe(el) {
        this.watched.push(el);
    }
    disconnect() {}
};

// Two systems' pages, each with a cheat every tab shows: a search hit is shown by the first panel that has its cheat.
const [first, second] = Object.entries(PAGE_CHEATS)
    .filter(([, list]) => list.some((row) => !row.tab))
    .map(([key, list]) => {
        const [world, system] = key.split(":");
        return { page: { world, system, id: key }, cheat: list.find((row) => !row.tab).cheat };
    });
// A hit found on a page opens the menu's pages, as store.openMenu does.
const hit = (cheat) => {
    store.app.cheatFocus = { cheat, setting: "", focus: false, fill: "", n: store.app.cheatFocus.n + 1 };
    store.app.activeTab = VIEWS.PAGES.id;
};

test("a panel whose page never shows stops asking for frames, with a search hit waiting", async () => {
    await store.loadCheats();
    frames = [];
    SystemCheats(first.page, createElement("div"));
    hit(first.cheat);
    await until(() => frames.length, "the panel asks for its first frame");
    assert.ok(runFrames(10000) < 10000, "it still asks for a frame after 10000 frames");
});

// VanJS cleans up once a second and drops what follows a state on a node outside the document: a panel made between two
// frames, waiting out there for its place, had a button that never opened.
test("the panel is in its page from the start, and seen once it has its place", () => {
    const content = createElement("div");
    const panel = SystemCheats(first.page, content);
    assert.equal(panel.parentNode, content);
    assert.equal(panel.hidden, true);
});

test("a hidden page's panel is placed and shows the search hit once the page shows", async () => {
    frames = [];
    const pane = createElement("div");
    const content = createElement("div");
    const header = createElement("div");
    header.className = "account-tab-header";
    header.offsetWidth = 600;
    header.closest = () => null;
    content.append(header);
    pane.append(content);
    content.parentElement = pane;
    pane.closest = () => null; // no search bar over it that is wider than the page
    pane.getBoundingClientRect = () => ({ left: 240, top: 84 });
    // The bar over the page, which holds its title and the search.
    globalThis.document.querySelector = (selector) =>
        selector === ".menu-top__row" ? { getBoundingClientRect: () => ({ bottom: 66 }) } : null;
    pane.clientWidth = 0; // hidden
    const panel = SystemCheats(second.page, content);
    hit(second.cheat);
    await until(() => frames.length, "the panel asks for its first frame");
    runFrames(10000);
    assert.equal(panel.hidden, true, "a hidden page has no room to measure");

    pane.clientWidth = 1200; // shown
    const watcher = watchers.at(-1);
    assert.ok(watcher.watched.includes(content), "the panel watches its page's content");
    const styles = {};
    panel.style.setProperty = (name, value) => (styles[name] = value);
    watcher.callback();
    assert.equal(panel.parentNode, pane, "placed beside the page");
    assert.equal(styles["--cheats-left"], "888px", "48 px right of the page");
    assert.equal(styles["--cheats-top"], "66px", "under the search");
    await until(() => String(panel.attributes.class).includes("is-open"), "the search hit opens the panel");
});

test("a search hit opens the panel of the page search opened, not another page of the system kept hidden", async () => {
    const page = (id) => ({ ...first.page, id });
    const placed = (panel) => Object.assign(panel, { hidden: false });
    const kept = placed(SystemCheats(page("kept-hidden"), createElement("div")));
    const opened = placed(SystemCheats(page("opened"), createElement("div")));
    const isOpen = (panel) => String(panel.attributes.class).includes("is-open");
    store.app.menuPage = "opened";
    hit(first.cheat);
    await until(() => isOpen(opened), "the opened page's panel to show the hit");
    assert.equal(isOpen(kept), false, "the hidden page's panel stays as it was");
});

test("a page cheat's setting picked from search opens in the Cheats area, not on the page last visited", async () => {
    const page = (id) => ({ ...first.page, id });
    const placed = (panel) => Object.assign(panel, { hidden: false });
    const last = placed(SystemCheats(page("last-visited"), createElement("div")));
    const isOpen = (panel) => String(panel.attributes.class).includes("is-open");
    store.app.menuPage = "last-visited";
    store.app.activeTab = VIEWS.CHEATS.id;
    store.app.cheatFocus = { cheat: first.cheat, setting: "x", focus: false, fill: "", n: store.app.cheatFocus.n + 1 };
    // VanJS runs its derives on a 0 ms timer set at the change; this one, set after it, runs after them.
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(isOpen(last), false, "the page's panel stays as it was");
});

// The list and a cheat's strength take each other's place under the pointer.
test("the second press of a double press on a cheat's name does nothing on what came up there", async () => {
    const content = createElement("div");
    const panel = SystemCheats(first.page, content);
    const heard = (more) => {
        let stopped = false;
        const e = { isTrusted: true, preventDefault() {}, stopPropagation: () => (stopped = true), ...more };
        panel.listeners.click(e);
        return stopped;
    };
    await until(() => heard({ timeStamp: performance.now() }), "the list just came up");
    assert.equal(heard({ timeStamp: performance.now() + 400 }), false, "a new press");
    assert.equal(heard({ timeStamp: performance.now(), isTrusted: false }), false, "one the page makes itself");
});
