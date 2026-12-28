// World 4 › Cooking › Automation (#92) on the fake game: a Kitchens sub-tab (the spices with their saving %, then each
// kitchen's Speed, Fire and Luck with a stop-at, "Save for it" and a switch) and a Meals sub-tab. A change
// saves cheatConfig.automation.kitchens, meals or one spice's place in kitchenSaving; the tab reads the game again after every save; Enable all / Disable all cover the open sub-tab.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/cooking/cooking.js")).default.component();
const part = (title) =>
    byClass(tab, "press-part").find((node) => text(byClass(node, "account-section__title")[0]) === title);
const kitchen = (number, upgrade) => kit.thing(tab, upgrade, part(`Kitchen ${number}`));
const row = (name) => kit.thing(tab, name);
const SPICE = "Encroaching Forest";
await until(() => kit.tile(tab, "Egg"), "the tab to load");

test("the tab lists each kitchen's Speed, Fire and Luck, and each meal, with what the game shows", async () => {
    assert.equal(status(tab, "Cooking"), "Off");
    assert.match(text(await kitchen(1, "Speed")), /1\.5K\/hrLevel 80Next level 121 Grasslands Spice/);
    assert.match(text(await kitchen(2, "Luck")), /1\.25x luckLevel \d+Next level 311 Stinky Sewers Spice/);
    assert.match(text(await kitchen(5, "Speed")), /Kitchen not bought yet/);
    assert.match(text(await row("Egg")), /\+138\.60% Meal Cooking SpeedLevel 14 of 90Next level 600, 535K held/);
    assert.match(text(await row("Pie")), /Not discovered yet/);
    assert.equal(kit.isHidden(part("Spices")), true, "no spice is in use yet");
});

test("switching an upgrade on saves it and leaves Cooking off; its own switch starts it, and its spice says what for", async () => {
    await kit.flip(await kitchen(2, "Speed"), true);
    assert.deepEqual(sent("kitchens"), [{ id: "3", on: true }]);
    assert.deepEqual(fileSent("kitchens"), [{ id: "3", on: true }]);
    assert.equal(sent("kitchenSaving"), undefined, "the saving list saves only when it changes");
    assert.deepEqual([kit.running("automation cooking"), kit.fake.startup], [false, []]);
    await kit.flip(kit.row(tab, "Cooking"), true);
    assert.deepEqual([kit.running("automation cooking"), kit.fake.startup], [true, ["automation cooking"]]);
    assert.equal(byClass(part("Spices"), "press-tile").length, 1, "only the spice it pays with");
    const spice = await row(SPICE);
    await until(() => /Saving for|Buying cheapest first/.test(text(spice)), "the spice's line");
});

test("Save for it saves on, and off again", async () => {
    const speed = await kitchen(2, "Speed");
    await kit.flipSave(speed, true);
    assert.deepEqual(sent("kitchens"), [{ id: "3", on: true, save: true }]);
    await kit.flipSave(speed, false);
    assert.deepEqual(sent("kitchens"), [{ id: "3", on: true }]);
});

test("a stop-at and a spice's saving % save on Enter; a saving over 100 is refused at its field", async () => {
    await kit.type(await kitchen(2, "Speed"), "150");
    assert.deepEqual(sent("kitchens"), [{ id: "3", on: true, stopAt: 150 }]);
    await kit.type(await row(SPICE), "35");
    assert.equal(sent("kitchenSaving")[2], 35, "spice 2 is Encroaching Forest");
    assert.equal(sent("kitchenSaving")[0], 10, "the others keep theirs");
    const before = kit.updates.length;
    await kit.type(await row(SPICE), "101");
    assert.equal(kit.updates.length, before);
    assert.match(text(await row(SPICE)), /a whole number from 0 to 100/);
});

test("a save the game refuses puts the switch back and says why at the row", async () => {
    kit.fake.refuseNextUpdates = 1;
    const fire = await kitchen(1, "Fire");
    await kit.flip(fire, true);
    assert.equal(kit.checkbox(fire).checked, false);
    assert.match(text(fire), /the game is busy/);
});

test("switched off, a spice line says only what it holds", async () => {
    await kit.flip(await row("Cooking"), false);
    await until(() => /^Off\. \d+ picked/.test(status(tab, "Cooking")), "the switch to go off");
    assert.match(text(await row(SPICE)), /owned/);
    assert.match(text(await row(SPICE)), /Cooking is off\./);
    assert.doesNotMatch(text(await row(SPICE)), /Saving for|Buying cheapest first/);
});

test("on the Meals tab, Enable all switches every meal on in one save; Disable all asks in the tray first", async () => {
    await byClass(tab, "tabbed-list__tab")
        .find((node) => text(node).trim() === "Meals")
        .listeners.click({ preventDefault() {} });
    await kit.settle();
    assert.match(text(tab), /2 Food Lust stacks · priciest meal first/, "beside the title, on the Meals tab");
    const kitchensBefore = sent("kitchens");
    await kit.button(tab, "Enable all").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.ok(sent("meals").length > 1 && sent("meals").every(({ on }) => on));
    assert.deepEqual(sent("kitchens"), kitchensBefore, "the kitchens stay as they were");
    assert.equal(kit.running("automation cooking"), false, "Cooking stays off");
    await kit.askAndConfirm(tab, "Disable all", `Disable ${sent("meals").length} meals?`);
    assert.ok(sent("meals").every(({ on }) => !on));
});
