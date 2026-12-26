// World 1 > Ore Munchers (game v145): a line per muncher with its five foods; a pressed food's bonus is the game's own
// line, read again after a save; Set all sets food levels only, never a rank or EXP (Lumi, 2026-12-13).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressedRow, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
const g = game.gga;

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const attr = (node, name) =>
    typeof node.attributes?.[name] === "function" ? node.attributes[name]() : node.attributes?.[name];
const byClass = (root, name) =>
    elements(root).filter((node) =>
        String(attr(node, "class") ?? "")
            .split(" ")
            .includes(name)
    );
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const saveState = (row) =>
    /save-state--(loading|success|error)/.exec(attr(byClass(row, "save-state")[0], "class"))?.[1];

const PAGE = "src/ui/pages/world-1/ore-munchers/ore-munchers.js";
const openPage = async () => {
    const root = (await importRepo(PAGE)).default.component();
    await until(() => tileOf(root, "Sparkie Bites"), "the foods to show");
    return root;
};
const tileOf = (root, name) =>
    byClass(root, "press-tile").find((tile) => text(byClass(tile, "press-tile__name")[0]) === name);
const noteOf = (root, name) => text(byClass(tileOf(root, name), "press-tile__note")[0]);
// What a food or a muncher opens on the right.
const pressed = async (root, name) => {
    await until(() => pressedRow(root, name), `${name} on the right`);
    return pressedRow(root, name);
};
const bonusOf = (row) => text(byClass(row, "press-head__line")[0]);
const typeAndEnter = async (row, value) => {
    const [input] = elements(row).filter((node) => node.nodeName === "input");
    input.value = String(value);
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => ["success", "error"].includes(saveState(row)), "the save to finish");
};
// The game keeps the old value whatever is written there.
const refuseWrites = (list, index) => {
    const kept = list[index];
    Object.defineProperty(list, index, { get: () => kept, set() {}, configurable: true });
    return () => Object.defineProperty(list, index, { value: kept, writable: true, configurable: true });
};
const keep = (t, list) => {
    const before = [...list];
    t.after(() => before.forEach((value, i) => (list[i] = value)));
};

test("ore munchers: a line per muncher with its five foods, the pressed one's bonus in the game's words", async () => {
    const root = await openPage();
    assert.equal(byClass(root, "munch-line").length, 7);
    assert.equal(byClass(root, "press-tile").length, 7 * 6);
    // Sparkie Bites: 5 per level at level 0, "Multiplies_your_Mining_EXP_Gain_by_}x".
    const bites = await pressed(root, "Sparkie Bites");
    assert.equal(bonusOf(bites), "Multiplies your Mining EXP Gain by 1.00x");
    const skewers = await pressed(root, "Sizzling Sparkie Skewers");
    assert.equal(bonusOf(skewers), "All Ore Munchers gain 3.4 EXP per AFK Hour claimed!");
    const maxes = elements(root).filter((node) => node.nodeName === "button" && text(node).trim() === "Max");
    assert.ok(
        maxes.every((button) => attr(button, "hidden")),
        "no Max shows"
    );
});

test("ore munchers: a food the muncher's rank doesn't unlock still shows, with the rank it needs", async (t) => {
    keep(t, g.Research[19]);
    const root = await openPage();
    // Muncher 5 (index 4) is rank 4: food 2 needs 5, food 3 needs 15, food 4 needs 25.
    const [first] = (await importRepo("src/ui/pages/world-1/ore-munchers/ore-munchers.js")).default.keywords.slice(-3);
    assert.match(noteOf(root, "Molt Nuggets"), /^Level \d+$/);
    assert.equal(noteOf(root, "Molt Melt with Grilled Onions"), "From rank 5");
    assert.equal(noteOf(root, "Triple Layer Bauble Cake"), "From rank 15");
    assert.equal(noteOf(root, "Bauble Brownie Sundae with Sprinkles"), "From rank 25");
    await typeAndEnter(await pressed(root, first.replace(" Ore Muncher", "")), 15);
    assert.equal(g.Research[19][8], 15, "the rank saves to Research[19][2m]");
    assert.equal(g.Research[19][9], 12, "its EXP stays");
    assert.match(noteOf(root, "Triple Layer Bauble Cake"), /^Level \d+$/, "the food is unlocked now");
    assert.equal(noteOf(root, "Bauble Brownie Sundae with Sprinkles"), "From rank 25");
});

test("ore munchers: a typed food level saves and its bonus line follows the game", async (t) => {
    keep(t, g.Research[20]);
    const root = await openPage();
    const row = await pressed(root, "Sparkie Bites");
    await typeAndEnter(row, 40);
    assert.equal(saveState(row), "success");
    assert.equal(g.Research[20][0], 40, "the level saves to Research[20][5m+k]");
    // The fake game's UpgBonus is 5 per level times the level it holds now: 200, shown as 3.00x.
    await until(() => bonusOf(row) === "Multiplies your Mining EXP Gain by 3.00x", "the bonus read again");
});

test("ore munchers: a level the game refuses says so on its row and keeps the game's value", async (t) => {
    keep(t, g.Research[20]);
    const root = await openPage();
    const row = await pressed(root, "Flintil Brisket with Gravy");
    const restore = refuseWrites(g.Research[20], 4);
    const realError = console.error;
    console.error = () => {};
    try {
        await typeAndEnter(row, 99);
    } finally {
        console.error = realError;
        restore();
    }
    assert.equal(saveState(row), "error");
    assert.notEqual(g.Research[20][4], 99);
});

test("ore munchers: Set all sets every food's level, never a rank or EXP", async (t) => {
    keep(t, g.Research[19]);
    keep(t, g.Research[20]);
    const root = await openPage();
    const ranks = [...g.Research[19]];
    assert.equal(text(byClass(root, "tabbed-list__tools-label")[0]), "All 35 foods");
    const control = byClass(root, "account-setall-row")[0];
    const apply = elements(control).find((node) => node.nodeName === "button" && text(node).trim() === "Set all");
    control.querySelector = () => apply; // the fake DOM has no selectors; the page asks for its button
    elements(control)
        .find((node) => node.nodeName === "input")
        .listeners.input({ target: { value: "500" } });
    await tick();
    await apply.listeners.click({ preventDefault() {} });
    await until(() => g.Research[20].slice(0, 35).every((level) => level === 500), "the levels");
    assert.deepEqual([...g.Research[19]], ranks, "ranks and EXP stay");
});
