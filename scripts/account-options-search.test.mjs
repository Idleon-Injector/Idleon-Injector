// The menu search finds Account Options' slots, by the names the page shows, and opens the page searched
// for the picked slot.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { holdsControls, importRepo, loadUi, turns, until } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);
const TinyRouter = require("../src/modules/server/tinyRouter");
const { setupCheatRoutes } = require("../src/modules/server/routes/cheats");
const SCHEMA = require("../src/ui/config/optionsAccountSchema.json");

const { optionSearchEntries, optionNote, searchMenu } = await importRepo("src/ui/menu/menuModel.js");

// A slot's row as the page's own search reads it: "#1", its name, its note and warning, lower case.
const rowText = (index) =>
    [`#${index}`, SCHEMA[index].name, optionNote(SCHEMA[index]), SCHEMA[index].warning ?? ""]
        .join(" ")
        .toLowerCase()
        .replace(/[_\s]+/g, " ");
const rowsMatching = (words) => Object.keys(SCHEMA).filter((index) => rowText(index).includes(words));

const options = optionSearchEntries(SCHEMA);
const page = { label: "Talent Book", where: "World 1", words: [], target: { world: 1, page: "w1.talent" } };
const cheat = {
    kind: "Cheat",
    label: "talent points",
    where: "Cheat · Cheats › General",
    command: "talent points",
    description: "Free talent points",
    target: { view: "CHEATS", cheat: "talent points" },
};

test("a search that only slots match shows the best three, then one line for the rest, which the page shows too", () => {
    const hits = searchMenu(options, "quick tap");
    const matching = rowsMatching("quick tap");
    assert.ok(matching.length > 4, "the slot list has more than four Quick Tap slots");
    assert.equal(hits.length, 4);
    assert.ok(hits.every((hit) => hit.kind === "Option"));
    assert.deepEqual(
        hits.slice(0, 3).map((hit) => hit.label),
        ["#1 Storage Chest - Quick Tap", "#3 Shop - Quick Tap", "#4 Shop - Quick Tap Tip Seen"],
        "slots named for it, in slot order"
    );
    const more = hits[3];
    assert.equal(more.label, `${matching.length - 3} more in Account Options`);
    assert.deepEqual(more.target, { view: "ACCOUNT_OPTIONS", query: "quick tap" }, "it opens the page searched");
});

test("a slot opens the page searched for that slot alone", () => {
    const [first] = searchMenu(options, "quick tap");
    assert.deepEqual(first.target, { view: "ACCOUNT_OPTIONS", query: "#1 Storage Chest - Quick Tap", slot: 1 });
    assert.deepEqual(rowsMatching(first.target.query.toLowerCase()), ["1"], "the page's search leaves one row");
    assert.equal(first.description, SCHEMA[1].description, "what it does, under its name");
});

test("pages and cheats keep their room next to the slots, and pages stay first", () => {
    const hits = searchMenu([page, cheat, ...options], "talent");
    const kinds = hits.map((hit) => hit.kind ?? "Page");
    assert.equal(kinds[0], "Page");
    assert.ok(kinds.includes("Cheat"));
    assert.equal(kinds.filter((kind) => kind === "Option").length, 4, "three slots and the rest line");
    assert.ok(hits.length <= 8, "at most 8 results");
    assert.match(hits.at(-1).label, /^\d+ more in Account Options$/);
});

test("a search nothing matches shows nothing, and a slot's number finds it", () => {
    assert.deepEqual(searchMenu([page, cheat, ...options], "zzzz"), []);
    assert.equal(searchMenu(options, "#606")[0].label, `#606 ${SCHEMA[606].name}`);
    assert.match(searchMenu(options, "#40")[0].description, /^Unchecked AI guess\. /, "a guess says so");
});

// The bar itself, in the fake DOM: its lines, keys, and what a pick opens.
const router = new TinyRouter();
setupCheatRoutes(router, { callHelper: async () => ({ value: [] }), executeCheat: async () => ({ value: {} }) });
const { store } = await loadUi(router);
// The fake DOM has no pages on show: the page search finds no pane for the page that opens.
globalThis.document.querySelector ??= () => null;
store.app.config = { cheatConfig: {} };
// The page's slot list, as the search's first use loads it (the fake server doesn't serve files).
store.data.accountSchema = SCHEMA;
const { MenuSearch, MENU_WAIT_MS } = await importRepo("src/ui/components/MenuSearch.js");
holdsControls();
const settle = turns;
// Typing, then the pause the menu's search waits for.
const pause = () => new Promise((resolve) => setTimeout(resolve, MENU_WAIT_MS)).then(turns);
const find = (node, match) => (match(node) ? [node] : (node.childNodes ?? []).flatMap((child) => find(child, match)));
const text = (node) => (typeof node === "string" ? node : (node.data ?? (node.childNodes ?? []).map(text).join("")));
const { bar, panel, open } = MenuSearch();
const field = find(bar, (node) => node.nodeName === "input")[0];
const value = () => field.attributes.value;
const { pickedSlot } = await importRepo("src/ui/components/views/account/AccountOptionsTab.js");
const key = async (name) => {
    field.listeners.keydown({ key: name, preventDefault() {}, stopPropagation() {} });
    await settle();
};
const type = async (value, wait = pause) => {
    field.value = value;
    field.listeners.input({ target: field });
    await wait();
};
const answers = () => panel.querySelectorAll(".answer");
const picked = () => text(panel.querySelector(".is-picked"));

test("the slots are lines of the one list; the keys walk to them and Enter opens the page searched", async () => {
    await type("quick tap");
    await until(() => answers().length > 3, "the slots to show");
    const lines = answers().map(text);
    assert.equal(lines[0], "#1 Storage Chest - Quick TapAccount Options", "its name, then where it is");
    assert.match(lines[3], /^\d+ more in Account OptionsOpens them there$/, "the rest is one line");

    await key("ArrowDown");
    assert.equal(picked(), lines[1]);
    await key("ArrowUp");
    await key("ArrowUp");
    assert.equal(picked(), lines.at(-1), "the keys wrap");
    await key("ArrowDown");

    await key("Enter");
    assert.equal(store.app.activeTab, "account-options-tab", "Account Options opens");
    assert.equal(pickedSlot.val, 1, "the picked slot shows even with Hide AI guesses on");
    assert.equal(value(), "#1 Storage Chest - Quick Tap", "with the page searched for the slot");
    assert.equal(open.val, false, "the answers close");
});

test("picking a slot while Account Options is open searches it there, even with Enter before the pause", async () => {
    await type("", settle);
    find(bar, (node) => node.attributes?.type === "checkbox")[0].listeners.change({ target: { checked: false } });
    await type("talent points", settle);
    await key("Enter");
    assert.equal(store.app.activeTab, "account-options-tab");
    assert.match(value(), /^#\d+ Talent Points/, "the first slot that matches, searched on the page");
});

test("slots that load after the typing show without another key", async () => {
    find(bar, (node) => node.attributes?.type === "checkbox")[0].listeners.change({ target: { checked: false } });
    store.data.accountSchema = {};
    await type("#606");
    await until(() => !answers().length, "the slots to go");
    store.data.accountSchema = SCHEMA;
    await until(() => answers().length > 0, "the slots to show");
    await type("", settle);
});

test("with Hide AI guesses on, the page keeps a guessed slot the search picked, until the switch is flipped", async () => {
    // The values the page shows (its own read fails here: the fake server has only the cheat routes).
    store.data.accountOptions = Array.from({ length: 50 }, (_, i) => i);
    const { AccountOptionsTab } = await importRepo("src/ui/components/views/account/AccountOptionsTab.js");
    const root = AccountOptionsTab();
    await settle();
    const slots = () =>
        find(root, (node) => node.attributes?.["data-index"] !== undefined).map((row) => row.attributes["data-index"]);
    const hide = find(root, (node) => node.nodeName === "input" && node.attributes?.type === "checkbox")[0];
    const flip = async (checked) => {
        hide.listeners.change({ target: { checked } });
        await settle();
    };
    assert.ok(SCHEMA[40].AI, "slot 40 is a guess");
    pickedSlot.val = 40;
    await flip(true);
    assert.equal(
        slots().length,
        49,
        "flipping the switch hides every guess (40 is the only one here), the picked one too"
    );
    assert.ok(!slots().includes(40));
    pickedSlot.val = 40;
    await settle();
    assert.ok(slots().includes(40), "a guess the search picks while the switch is on shows");
});

test("a slot is a line; its field is drawn once it is picked, here or by the menu's search", async () => {
    store.data.accountOptions = Array.from({ length: 50 }, (_, i) => i);
    pickedSlot.val = null;
    const { AccountOptionsTab } = await importRepo("src/ui/components/views/account/AccountOptionsTab.js");
    const root = AccountOptionsTab();
    await settle();
    const has = (node, name) =>
        String(node.attributes?.class ?? "")
            .split(" ")
            .includes(name);
    const rows = () => find(root, (node) => node.attributes?.["data-index"] !== undefined);
    const drawn = () => rows().filter((row) => find(row, (node) => has(node, "option-item")).length);
    const open = () => rows().filter((row) => has(row, "is-open"));
    assert.equal(rows().length, 50);
    assert.equal(drawn().length, 0, "no field before one is picked");
    // The line cuts a long note short; the page's search reads all of it.
    assert.ok(rows()[0].attributes["data-search"].includes(SCHEMA[0].description));

    pickedSlot.val = 7;
    await settle();
    assert.deepEqual(open(), [rows()[7]], "the slot the search went to is open");
    assert.equal(drawn().length, 1);
    find(rows()[3], (node) => has(node, "option-row__head"))[0].listeners.click({});
    await settle();
    assert.deepEqual(open(), [rows()[3]]);
    pickedSlot.val = 7;
    await settle();
    assert.deepEqual(open(), [rows()[7]], "searched again, it opens again");
    pickedSlot.val = null;
});

// Game v145: the Crystal Skull drop needs riftBonus 12 (Rift[0] >= 65, Rift 65 cleared), and the Drop Rate and Research
// EXP bonuses are (skulls - 19)% and 3 x (skulls - 39)%, so the 20th and 40th skulls already count.
test("v145: the Celestial Skulls slots say when they unlock and from which skull each bonus counts", () => {
    assert.deepEqual(
        [SCHEMA[670].name, SCHEMA[671].name],
        ["Celestial Skulls", "Celestial Skulls - Crystal Skulls found"]
    );
    assert.match(SCHEMA[670].description, /once Rift 65 is cleared/);
    assert.match(
        SCHEMA[670].description,
        /from the 20th on, each also gives \+1% Drop Rate, and from the 40th on also \+3%/
    );
    assert.deepEqual(rowsMatching("celestial skull"), ["670", "671"], "the page's search finds both");
    for (const index of [334, 335, 336]) assert.match(SCHEMA[index].description, /\(77 targets\)/);
});
