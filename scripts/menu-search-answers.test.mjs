// The search's answers under the field: what players look for before a word is typed, then one list with the best first,
// seven and "Show more", a cheat's own control in its line, and the keys that walk and use them.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { beforeEach, test } from "node:test";
import { holdsControls, importRepo, loadUi, turns, until } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);
const TinyRouter = require("../src/modules/server/tinyRouter");
const { setupCheatRoutes } = require("../src/modules/server/routes/cheats");

const CHEATS = [
    { value: "wide autoloot", message: "loot goes to your chest", category: "wide", toggle: true },
    { value: "multiply drop", message: "multiply drop rate", category: "multiply", toggle: true, needsParam: true },
    { value: "drop Copper", message: "Copper Ore", category: "drop", needsParam: true },
    { value: "nomore Copper", message: "Copper Ore", category: "nomore" },
    { value: "wipe inv", message: "wipes the inventory", category: "wipe", dangerous: true },
];
const ran = [];
const router = new TinyRouter();
setupCheatRoutes(router, {
    callHelper: async () => ({ value: CHEATS }),
    executeCheat: async (action) => {
        ran.push(action);
        return { value: { ok: true, message: "Done." } };
    },
});
const { store } = await loadUi(router);
store.app.config = { cheatConfig: {} };
store.data.accountSchema = { 0: { name: "Unrelated" } };
await store.loadCheats();

const { menuTree, tabRequest } = await importRepo("src/ui/menu/pageRegistry.js");
const { buildMenuTree } = await importRepo("src/ui/menu/menuModel.js");
const { readLines } = await importRepo("src/ui/menu/pageLines.js");
const page = (id, system, names) => ({
    id,
    world: 1,
    system,
    description: "x",
    keywords: [],
    lines: () => names,
});
menuTree.val = buildMenuTree([
    page("w1.pets", "Pets", [["Dog", "+5% Drop Rate"]]),
    page("w1.stamps", "Stamps", [
        ["Clover Stamp", "Drop Rate %", "misc"],
        ...Array.from({ length: 12 }, (_, i) => [`Copper Stamp ${i + 1}`]),
    ]),
    page("w1.statues", "Statues", [
        ["Shipinabottle", "Drop Rate %"],
        ["Power", "Base Damage"],
    ]),
    page("w1.forge", "Forge", [
        ["Statue Bonanza", "More from the Power, Speed and Mining Statues"],
        ["Clover Shrine", "Drop Rate %"],
        ["Dropper", "Drop Rate of all characters on the same map, which nobody reads"],
    ]),
    { ...page("account.storage-tabs", "Storage", []), world: "account" },
]);
globalThis.window.requestIdleCallback = (fn) => setImmediate(fn);
await readLines();

holdsControls();
// What the search listens to on the page.
const onPage = {};
globalThis.document.addEventListener = (type, listener) => (onPage[type] ??= []).push(listener);
globalThis.document.querySelector ??= () => null;
globalThis.document.querySelectorAll ??= () => [];
const { MenuSearch, MENU_WAIT_MS } = await importRepo("src/ui/components/MenuSearch.js");
const { bar, panel, open } = MenuSearch();

const text = (node) => (typeof node === "string" ? node : (node.data ?? (node.childNodes ?? []).map(text).join("")));
const settle = turns;
const field = bar.querySelector(".menu-search-input");
const answers = () => panel.querySelectorAll(".answer");
const names = () => answers().map((row) => text(row.querySelector(".account-row__bonus")));
const wheres = () => answers().map((row) => text(row.querySelector(".account-row__name")));
const line = (name) => answers()[names().indexOf(name)];
const switchOf = (row) => row.querySelectorAll('[role="switch"]')[0];
const picked = () => names()[answers().findIndex((row) => row.classList.contains("is-picked"))];
const key = async (name, more) => {
    field.listeners.keydown({ key: name, preventDefault() {}, ...more });
    await settle();
};
const press = async (node, detail = 1) => {
    const row = node.closest(".answer");
    row.listeners.click({ target: node, detail });
    await settle();
};
const type = async (value) => {
    field.value = value;
    field.listeners.input({ target: field });
    await new Promise((resolve) => setTimeout(resolve, MENU_WAIT_MS));
    await settle();
};
const more = () => panel.querySelector(".answers__more");
const headings = () => panel.querySelectorAll(".answers__heading").map(text);

beforeEach(async () => {
    for (const listener of onPage.keydown) listener({ key: "Escape", target: field, preventDefault() {} });
    await settle();
    ran.length = 0;
    globalThis.document.activeElement = globalThis.document.body;
    field.listeners.focus();
    await settle();
});

/** Opens the search anew, before a word is typed. */
const showEmpty = async () => {
    onPage.keydown[0]({ key: "Escape", target: field, preventDefault() {} });
    await settle();
    field.listeners.focus();
    await settle();
};

test("with nothing used yet it lists what players look for, the things that are there", () => {
    assert.deepEqual(headings(), ["Popular"]);
    assert.deepEqual(names(), ["Loot straight to chest", "Drop rate", "Pets", "Stamps"]);
    assert.deepEqual(wheres(), ["Cheats › Wide", "Cheats › Multiply", "World 1", "World 1"]);
    assert.ok(more().hidden);
});

test("one list, the cheat first, then the pages' lines by what they give, a third one of the same name behind", async () => {
    await type("drop rate");
    assert.equal(names()[0], "Drop rate");
    more().listeners.click({ detail: 1 });
    assert.ok(wheres().includes("World 1 › Stamps › Clover Stamp"), wheres().join(" | "));
    const last = names().lastIndexOf("Drop Rate %");
    assert.equal(names().filter((name) => name === "Drop Rate %").length, 3);
    assert.ok(names().slice(0, last).includes("+5% Drop Rate"), names().join(" | "));
    assert.ok(names().indexOf("Dropper") > names().lastIndexOf("Drop Rate %"), "what a sentence says comes last");
    assert.deepEqual(headings(), ["In descriptions"]);
});

test("a line is found by its name with its page's, before a line that only speaks of the two", async () => {
    await type("power statue");
    assert.deepEqual(names(), ["Power", "Statue Bonanza"]);
    assert.deepEqual(wheres(), ["World 1 › Statues", "World 1 › Forge"]);
    assert.deepEqual(headings(), ["In descriptions"], "it says why the second is there");
});

test("one letter finds the pages and cheats it starts, not the thousands of lines", async () => {
    await type("s");
    for (const name of ["Stamps", "Statues"]) assert.ok(names().includes(name), name);
    assert.ok(!names().includes("Shipinabottle"));
});

test("seven lines, then Show more adds the rest under them", async () => {
    await type("copper");
    assert.equal(answers().length, 7);
    const first = answers();
    more().listeners.click({ detail: 1 });
    assert.ok(answers().length > 12);
    assert.deepEqual(answers().slice(0, 7), first, "the ones that stood there stay");
    assert.ok(more().hidden);
});

test("a cheat's switch works in its line and the search stays open; Enter flips it too", async () => {
    await type("wide autoloot");
    switchOf(answers()[0]).listeners.change({ target: { checked: true }, currentTarget: { checked: true } });
    await settle();
    assert.deepEqual(ran, ["wide autoloot"]);
    assert.ok(open.val);
    let clicks = 0;
    switchOf(answers()[0]).click = () => clicks++;

    await key("Enter");
    await key("Enter", { repeat: true });
    assert.equal(clicks, 1, "a key held down flips it once");
});

test("an item's name is picked already: only the amount is asked for", async () => {
    await type("copper ore");
    const drop = line("Drop Copper Ore");
    assert.equal(drop.querySelector(".value-fields__choice"), null);
    const amount = drop.querySelector(".value-fields__amount");
    await key("Enter");
    assert.equal(globalThis.document.activeElement, amount, "Enter goes to it");
    amount.listeners.input({ target: { value: "5" } });
    await drop
        .querySelector(".system-cheats__run")
        .listeners.click({ currentTarget: drop.querySelector(".system-cheats__run") });
    assert.deepEqual(ran, ["drop Copper 5"]);
    assert.ok(line("Stop Copper Ore dropping"), "what nomore does, in words");
});

test("Enter in the field of a cheat that is on sets the new value; without one it turns the cheat off", async () => {
    await type("drop rate");
    const row = answers()[0];
    const field = row.querySelector(".system-cheats__value");
    field.matches = (selector) => selector === "input[type=text]";
    let clicks = 0;
    switchOf(row).click = () => clicks++;
    const enter = (more) =>
        row.querySelector(".system-cheats__controls").listeners.keydown({
            key: "Enter",
            target: field,
            currentTarget: row.querySelector(".system-cheats__controls"),
            preventDefault() {},
            ...more,
        });
    field.value = "5";
    enter();
    assert.equal(clicks, 1, "off: its switch turns it on with the value");
    store.data.activeCheatStates = { multiply: { drop: true } };
    await settle();
    enter({ repeat: true });
    await enter();
    assert.deepEqual(ran, ["multiply drop 5"]);
    assert.equal(clicks, 1);
    assert.equal(answers()[0], row, "the line stays as it is");
    field.value = "";
    enter();
    assert.equal(clicks, 2);
    store.data.activeCheatStates = {};
    await settle();
});

test("a key still held doesn't press the Run it moved to", async () => {
    await type("copper ore");
    const controls = line("Stop Copper Ore dropping").querySelector(".system-cheats__controls");
    let stopped = 0;
    const held = { key: "Enter", repeat: true, target: controls.querySelector("button"), currentTarget: controls };
    controls.listeners.keydown({ ...held, preventDefault: () => stopped++ });
    assert.equal(stopped, 1);
});

test("a dangerous cheat's Run is not pressed by one Enter", async () => {
    await type("wipe inv");
    await key("Enter");
    assert.deepEqual(ran, []);
    assert.equal(globalThis.document.activeElement, answers()[0].querySelector(".system-cheats__run"));
});

test("a press on a line opens its page on its tab; a press on a cheat's controls stays", async () => {
    await type("clover stamp");
    await press(line("Clover Stamp").querySelector(".account-row__bonus"));
    assert.equal(store.app.menuPage, "w1.stamps");
    assert.equal(tabRequest.val.tab, "misc");
    assert.equal(open.val, false);

    field.listeners.focus();
    await type("wide autoloot");
    const opens = store.app.menuOpens;
    await press(answers()[0].querySelector(".system-cheats__controls"));
    assert.equal(store.app.menuOpens, opens);
    await press(answers()[0].querySelector(".account-row__bonus"));
    assert.equal(store.app.cheatFocus.cheat, "wide autoloot");
    assert.equal(open.val, false);
});

test("the arrows walk the list and wrap; new words start at the best again", async () => {
    await type("copper");
    await key("ArrowDown");
    assert.equal(picked(), names()[1]);
    await key("ArrowUp");
    await key("ArrowUp");
    assert.equal(picked(), names()[6]);
    await type("drop rate");
    assert.equal(picked(), names()[0]);
});

test("Enter before the pause answers the words typed now", async () => {
    await type("drop rate");
    field.value = "statues";
    field.listeners.input({ target: field });
    await key("Enter");
    assert.equal(store.app.menuPage, "w1.statues");
});

test("Enter between the pause and the list answers the words typed too", async () => {
    await type("drop rate");
    field.value = "statues";
    field.listeners.input({ target: field });
    // The pause starts with VanJS's next update. Once it is over its timer runs first, the list's after this one.
    const tick = () => new Promise((resolve) => setTimeout(resolve));
    await tick();
    const over = performance.now() + MENU_WAIT_MS + 5;
    while (performance.now() < over);
    await tick();
    await key("Enter");
    assert.equal(store.app.menuPage, "w1.statues");
});

test("nothing found says so, with the ways to ask", async () => {
    await type("zzqx");
    assert.match(text(panel), /Nothing found for "zzqx"\..*Ask on Discord.*Open Support/);
    await key("Enter");
    assert.ok(open.val, "Enter has nothing to open");
});

test("a press or focus outside the search closes it; one inside doesn't", () => {
    const at = (type, target) => onPage[type].forEach((listener) => listener({ target }));
    at("pointerdown", more());
    at("focusin", field);
    assert.ok(open.val);
    at("pointerdown", globalThis.document.body);
    assert.equal(open.val, false);
});

test("what a search found takes the focus, unless the player moved it on while the page loaded", async () => {
    const { revealFound } = await importRepo("src/ui/utils/index.js");
    let focused = 0;
    let there = false;
    const found = {
        offsetParent: {},
        classList: { add() {}, remove() {} },
        scrollIntoView() {},
        addEventListener() {},
        dispatchEvent() {},
        matches: () => true,
        focus: () => focused++,
    };
    const look = async () => {
        there = false;
        let seen = false;
        revealFound(() => there && (seen = true) && found, true);
        return async () => {
            there = true;
            await until(() => seen, "it to be found");
            await settle();
        };
    };
    await (
        await look()
    )();
    assert.equal(focused, 1);
    const appears = await look();
    globalThis.document.activeElement = field;
    await appears();
    assert.equal(focused, 1);
});

test("before a word is typed it lists what was used last, the newest first, then what players look for", async () => {
    localStorage.removeItem("searchLast");
    // From the search: a page's line, then a cheat used right in its line.
    await type("clover stamp");
    await press(line("Clover Stamp").querySelector(".account-row__bonus"));
    field.listeners.focus();
    await type("wide autoloot");
    await press(switchOf(answers()[0]));
    // From the sidebar: a page; the one before it was opened by the answer, so it isn't listed twice.
    store.openMenu({ world: 1, page: "w1.forge" });
    await settle();
    store.openMenu({ world: 1, page: "w1.statues" });
    await settle();
    await showEmpty();
    assert.deepEqual(headings(), ["Last used", "Popular"]);
    assert.deepEqual(
        names(),
        ["Forge", "Loot straight to chest", "Clover Stamp", "Drop rate", "Pets", "Stamps"],
        "the open page is left out, what was used isn't popular as well"
    );
    assert.equal(wheres()[2], "World 1 › Stamps");
    await key("ArrowDown");
    assert.equal(picked(), "Loot straight to chest", "the arrows pass over the headings");

    // Kept as text by the browser: anything odd, and what the menu no longer has, is left out.
    const gone = { label: "Old page", target: { world: 1, page: "w1.gone" } };
    const old = { kind: "Cheat", label: "gone", command: "gone", target: { view: "CHEATS", cheat: "gone" } };
    localStorage.setItem("searchLast", JSON.stringify([null, 3, {}, gone, old]));
    await showEmpty();
    assert.deepEqual(headings(), ["Popular"]);
    // A page that moved since is still offered, on the tab it became.
    const moved = { label: "Bags & Chests", target: { world: "account", page: "account.storage" } };
    localStorage.setItem("searchLast", JSON.stringify([moved]));
    await showEmpty();
    assert.deepEqual(headings(), ["Last used", "Popular"]);
    await press(answers()[0]);
    assert.equal(store.app.menuPage, "account.storage-tabs");
    assert.equal(tabRequest.val?.tab, "bags");
    await showEmpty();
    localStorage.setItem("searchLast", "{");
    await showEmpty();
    assert.deepEqual(headings(), ["Popular"]);
    localStorage.removeItem("searchLast");
});

test("on the Cheats page the cheats used last and the popular ones are still listed", async () => {
    localStorage.removeItem("searchLast");
    await type("wide autoloot");
    await press(switchOf(answers()[0]));
    store.openMenu({ view: "CHEATS" });
    await settle();
    await showEmpty();
    assert.deepEqual(names(), ["Loot straight to chest", "Drop rate", "Pets", "Stamps"]);
    assert.deepEqual(headings(), ["Last used", "Popular"], "the Cheats page itself isn't listed");
    localStorage.removeItem("searchLast");
});

test("a setting of the Settings page used last goes by its own name, and Settings isn't listed for it", async () => {
    localStorage.removeItem("searchLast");
    await type("which browser");
    assert.equal(names()[0], "Which browser");
    await press(answers()[0]);
    await settle();
    store.openMenu({ world: 1, page: "w1.statues" });
    await settle();
    await showEmpty();
    assert.deepEqual(names().slice(0, 2), ["Which browser", "Loot straight to chest"]);
    localStorage.removeItem("searchLast");
});

test("a stored entry that is damaged is left out, the others are listed", async () => {
    const forge = { label: "Forge", where: "World 1", target: { world: 1, page: "w1.forge" } };
    localStorage.setItem(
        "searchLast",
        JSON.stringify([
            { label: "x", target: { bonus: "y" } },
            { label: "x", target: { world: 1, page: "w1.forge", bonus: null } },
            forge,
        ])
    );
    await showEmpty();
    assert.deepEqual(headings(), ["Last used", "Popular"]);
    assert.equal(names()[0], "Forge");
    localStorage.removeItem("searchLast");
});
