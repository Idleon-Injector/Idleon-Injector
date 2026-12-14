// World 1 > Ore Munchers (game v145): a tab per muncher with its rank and five foods; a food's bonus is the game's own
// line, read again after a save; Set all sets food levels only, never a rank or EXP (Lumi, 2026-12-13).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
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
    await until(() => foodRow(root, "Sparkie Bites"), "the foods to show");
    return root;
};
const foodRow = (root, name) =>
    byClass(root, "account-row").find((row) => text(byClass(row, "account-row__name")[0]) === name);
const rankRow = (root, m) =>
    byClass(root, "account-row").filter((row) => text(byClass(row, "account-row__name")[0]) === "Rank")[m];
const bonusOf = (row) => text(byClass(row, "account-row__bonus")[0]);
const noteOf = (row) => {
    const note = byClass(row, "account-row__note")[0];
    return note && !attr(note, "hidden") ? text(note) : "";
};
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

test("ore munchers: seven tabs, each with its rank and its five foods, the bonus in the game's words", async () => {
    const root = await openPage();
    assert.equal(byClass(root, "tabbed-list__tab").length, 7);
    assert.equal(byClass(root, "account-row").length, 7 * 6);
    const bites = foodRow(root, "Sparkie Bites");
    // Sparkie Bites: 5 per level at level 0, "Multiplies_your_Mining_EXP_Gain_by_}x".
    assert.equal(bonusOf(bites), "Multiplies your Mining EXP Gain by 1.00x");
    assert.equal(
        bonusOf(foodRow(root, "Sizzling Sparkie Skewers")),
        "All Ore Munchers gain 3.4 EXP per AFK Hour claimed!"
    );
    const maxes = elements(root).filter((node) => node.nodeName === "button" && text(node).trim() === "Max");
    assert.ok(
        maxes.every((button) => attr(button, "hidden")),
        "no Max shows"
    );
    assert.ok(!text(root).includes(" / "), "no cap after a level");
});

test("ore munchers: a food the muncher's rank doesn't unlock still shows, with the rank it needs", async (t) => {
    keep(t, g.Research[19]);
    const root = await openPage();
    // Muncher 5 (index 4) is rank 4: food 2 needs 5, food 3 needs 15, food 4 needs 25.
    assert.equal(noteOf(foodRow(root, "Molt Nuggets")), "");
    assert.equal(noteOf(foodRow(root, "Molt Melt with Grilled Onions")), "Rank 5");
    assert.equal(noteOf(foodRow(root, "Triple Layer Bauble Cake")), "Rank 15");
    assert.equal(noteOf(foodRow(root, "Bauble Brownie Sundae with Sprinkles")), "Rank 25");
    await typeAndEnter(rankRow(root, 4), 15);
    assert.equal(g.Research[19][8], 15, "the rank saves to Research[19][2m]");
    assert.equal(g.Research[19][9], 12, "its EXP stays");
    assert.equal(noteOf(foodRow(root, "Triple Layer Bauble Cake")), "", "the food is unlocked now");
    assert.equal(noteOf(foodRow(root, "Bauble Brownie Sundae with Sprinkles")), "Rank 25");
});

test("ore munchers: a typed food level saves and its bonus line follows the game", async (t) => {
    keep(t, g.Research[20]);
    const root = await openPage();
    const row = foodRow(root, "Sparkie Bites");
    await typeAndEnter(row, 40);
    assert.equal(saveState(row), "success");
    assert.equal(g.Research[20][0], 40, "the level saves to Research[20][5m+k]");
    // The fake game's UpgBonus is 5 per level times the level it holds now: 200, shown as 3.00x.
    await until(() => bonusOf(row) === "Multiplies your Mining EXP Gain by 3.00x", "the bonus read again");
});

test("ore munchers: a level the game refuses says so on its row and keeps the game's value", async (t) => {
    keep(t, g.Research[20]);
    const root = await openPage();
    const row = foodRow(root, "Flintil Brisket with Gravy");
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

test("ore munchers: Set all sets the open tab's five food levels, never a rank or EXP", async (t) => {
    keep(t, g.Research[19]);
    keep(t, g.Research[20]);
    const root = await openPage();
    const nextMuncher = g.Research[20][5];
    assert.equal(text(byClass(root, "tabbed-list__tools-label")[0]), "All 5 foods");
    const control = byClass(root, "account-setall-row")[0];
    const apply = elements(control).find((node) => node.nodeName === "button" && text(node).trim() === "Set all");
    control.querySelector = () => apply; // the fake DOM has no selectors; the page asks for its button
    elements(control)
        .find((node) => node.nodeName === "input")
        .listeners.input({ target: { value: "500" } });
    await tick();
    await apply.listeners.click({ preventDefault() {} });
    await until(() => g.Research[20].slice(0, 5).every((level) => level === 500), "the five levels");
    assert.deepEqual(g.Research[19].slice(0, 2), [31, 93], "rank and EXP stay");
    assert.equal(g.Research[20][5], nextMuncher, "the next muncher's foods stay");
});
