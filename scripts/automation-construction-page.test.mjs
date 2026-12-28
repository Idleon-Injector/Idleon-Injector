// World 3 › Construction › Automation (#92) on the fake game: Construction's switch, the build queue beside the title,
// and a row per building in the menu's three rows of nine, each with its bonus, build line, level, next cost, a
// stop-at, "Save for it" and a switch. A change saves cheatConfig.automation.construction (a plain list); the tab reads the game again after every save.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/construction/construction.js")).default.component();
const row = (name) => kit.thing(tab, name);
await until(() => kit.tile(tab, "Talent Book Library"), "the tab to load");
const saved = async (name) => kit.saveSwitch(await kit.thing(tab, name)).attributes.checked;

test("the tab shows the switch, the build queue and a row per building in the menu's three rows", async () => {
    assert.equal(status(tab, "Construction"), "Off");
    assert.match(text(tab), /5 of 8 slots building · Slot 8 kept for the jelly · 420 build\/hr/, "beside the title");
    // The Buildings tab's own; the Cogs tab beside it has its test in cogs-arrange-page.test.mjs.
    const buildings = kit.elements(tab).find((node) => node.attributes?.role === "tabpanel");
    const titles = byClass(buildings, "account-section__title").map(text);
    assert.deepEqual(titles, ["Buildings", "Towers", "Shrines"]);
    assert.deepEqual(
        byClass(buildings, "account-section").map((section) => byClass(section, "press-tile").length),
        [9, 9, 9]
    );
    const library = text(await row("Talent Book Library"));
    assert.match(library, /\+65% Checkout Refresh Speed/, "the panel's bonus line");
    assert.match(library, /Level 14 of 101Next level 80 Redox SaltsIn slot 1, 29%, 42m left/);
    assert.match(text(await row("Chest Space")), /Build Salt Lick first/);
    assert.match(text(await row("Cost Cruncher")), /Level 60 of 60/);
    assert.doesNotMatch(text(await row("Cost Cruncher")), /Next level/);
    assert.match(text(await row("Trapper Drone")), /[Ww]aiting for salt/);
    assert.equal(await saved("Talent Book Library"), false);
});

test("a small salt cost shows whole, rounded up like the game", async () => {
    const block = kit.fixture.computed._customBlock_WorkbenchStuff;
    const cost = block.TowerSaltCost;
    block.TowerSaltCost = (b, ...rest) => (b === 1 ? 79.4 : cost(b, ...rest));
    try {
        await kit.button(tab, "Refresh").listeners.click({ preventDefault() {} });
        await kit.idle();
        assert.match(text(await row("Talent Book Library")), /Next level 80 Redox Salts/);
        assert.doesNotMatch(text(await row("Talent Book Library")), /79\.4/);
    } finally {
        block.TowerSaltCost = cost;
        await kit.button(tab, "Refresh").listeners.click({ preventDefault() {} });
        await kit.idle();
    }
});

test("switching a building on saves it and leaves Construction off; its own switch starts it", async () => {
    await kit.flip(await row("Talent Book Library"), true);
    assert.deepEqual(sent("construction"), [{ id: "1", on: true }]);
    assert.deepEqual(fileSent("construction"), [{ id: "1", on: true }]);
    assert.deepEqual([kit.running("automation construction"), kit.fake.startup], [false, []]);
    await kit.flip(kit.row(tab, "Construction"), true);
    assert.deepEqual([kit.running("automation construction"), kit.fake.startup], [true, ["automation construction"]]);
});

test("Save for it saves with the building, and off saves none", async () => {
    await kit.flipSave(await row("Talent Book Library"), true);
    assert.deepEqual(sent("construction"), [{ id: "1", on: true, save: true }]);
    assert.equal(await saved("Talent Book Library"), true);
    await kit.flipSave(await row("Talent Book Library"), false);
    assert.deepEqual(sent("construction"), [{ id: "1", on: true }]);
});

test("a Save for it the game refuses goes back to the saved one and says why; the next save clears it", async () => {
    kit.fake.refuseNextUpdates = 1;
    await kit.flipSave(await row("Talent Book Library"), true);
    assert.equal(await saved("Talent Book Library"), false);
    assert.match(text(await row("Talent Book Library")), /the game is busy/);
    await kit.flipSave(await row("Talent Book Library"), true);
    assert.equal(await saved("Talent Book Library"), true);
    assert.doesNotMatch(text(await row("Talent Book Library")), /the game is busy/);
});

test("a stop-at saves on Enter beside Save for it", async () => {
    await kit.type(await row("Talent Book Library"), "30");
    assert.deepEqual(sent("construction"), [{ id: "1", on: true, stopAt: 30, save: true }]);
});

test("Enable all switches every building on in one save; Disable all asks in the tray, then keeps Save for it", async () => {
    await kit.button(tab, "Enable all").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.equal(sent("construction").filter(({ on }) => on).length, 27);
    await kit.askAndConfirm(tab, "Disable all", "Disable 27 buildings?");
    assert.ok(sent("construction").every(({ on }) => !on));
    assert.equal(sent("construction").find(({ id }) => id === "1").save, true, "Save for it stays");
});
