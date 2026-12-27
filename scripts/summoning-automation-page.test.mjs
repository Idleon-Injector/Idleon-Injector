// World 6 › Summoning › Automation (#92) on the fake game: one group per essence colour with what it owns and what it is
// doing while the automation runs (beside its name), its saving % and its upgrades (level, next cost, a stop-at, "Save
// for it", a switch). A
// change saves cheatConfig.automation.summoning (a plain list) or that colour's place in summoningSaving; the tab reads the game again after every save. Its Settings hold Summoning
// Autoplay's switch and Endless option too.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, note, sent, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/summoning/summoning.js")).default.component();
const sections = () => byClass(tab, "press-part");
const section = (colour) =>
    sections().find((node) => text(byClass(node, "account-section__title")[0]) === `${colour} essence`);
const pick = (name) => kit.thing(tab, name);
// The part's line beside its name: what the automation does with that essence, "" while it is off.
const statusOf = (colour) => text(byClass(section(colour), "auto-doing")[0]);
const saved = async (name) => kit.saveSwitch(await kit.thing(tab, name)).attributes.checked;
await until(() => kit.tile(tab, "Familiar"), "the tab to load");
// The upgrades' tiles: the rest are the essences and Autoplay, small ones.
const UPGRADES = byClass(tab, "press-tile").length - byClass(tab, "press-tile--small").length;

test("one part per essence colour, and each essence with what it owns and its saving %", async () => {
    assert.deepEqual(
        sections().map((node) => text(byClass(node, "account-section__title")[0])),
        ["White", "Green", "Yellow", "Blue", "Purple", "Red", "Cyan", "Teal"].map((colour) => `${colour} essence`)
    );
    assert.equal(status(tab, "Summoning"), "Off");
    assert.equal(note(tab, "White"), "4.2M");
    assert.equal(statusOf("White"), "", "switched off, a colour says what it owns only");
    assert.match(text(await pick("White")), /4\.2M owned/);
    assert.equal(String(kit.field(await pick("White")).attributes.value), "10");
    const familiar = text(await pick("Familiar"));
    assert.match(familiar, /\+15% Royal Pebble bonus/);
    assert.match(familiar, /Familiars: 6 Slime, 3 Vrumbi, 1 Bloomy/);
    assert.match(familiar, /Level 15 of 50Next level 165 white/, "a cost under 1000 rounds up, as the board shows it");
    const says = [];
    for (const node of byClass(tab, "press-tile__name").slice(9)) says.push(text(await pick(text(node))));
    assert.ok(
        says.some((words) => /Unlocks once .+ has a level/.test(words)),
        "a locked one says what unlocks it"
    );
});

test("switching an upgrade on saves it and leaves Summoning off; its own switch starts it", async () => {
    await kit.flip(await pick("Familiar"), true);
    assert.deepEqual(sent("summoning"), [{ id: "2", on: true }]);
    assert.deepEqual([kit.running("automation summoning"), kit.fake.startup], [false, []]);
    await kit.flip(kit.row(tab, "Summoning"), true);
    assert.deepEqual([kit.running("automation summoning"), kit.fake.startup], [true, ["automation summoning"]]);
    await until(
        () => statusOf("White") === "Buying cheapest first",
        () => statusOf("White")
    );
});

test("Save for it saves with the upgrade, and the colour's line reads the game's new goal", async () => {
    await kit.flipSave(await pick("Familiar"), true);
    assert.deepEqual(sent("summoning"), [{ id: "2", on: true, save: true }]);
    assert.equal(await saved("Familiar"), true);
    await until(
        () => /^Saving for Familiar, \d/.test(statusOf("White")),
        () => statusOf("White")
    );
    assert.equal(statusOf("Green"), "Nothing switched on", "another colour's goal is its own");
    await kit.flipSave(await pick("Familiar"), false);
    assert.deepEqual(sent("summoning"), [{ id: "2", on: true }]);
    await until(
        () => statusOf("White") === "Buying cheapest first",
        () => statusOf("White")
    );
});

test("a colour's saving % saves its own place in the list and refuses what isn't 0 to 100", async () => {
    await kit.type(await pick("Green"), "30");
    assert.deepEqual(sent("summoningSaving"), [10, 30, 10, 10, 10, 10, 10, 10]);
    const before = kit.updates.length;
    await kit.type(await pick("White"), "101");
    assert.equal(kit.updates.length, before);
    assert.match(text(await pick("White")), /0 to 100/);
});

test("a Save for it the game refuses goes back to what the game holds, and says why at the row", async () => {
    kit.fake.refuseNextUpdates = 1;
    await kit.flipSave(await pick("Familiar"), true);
    assert.equal(await saved("Familiar"), false);
    assert.match(text(await pick("Familiar")), /the game is busy/);
});

test("Enable all switches every upgrade on in one save; Disable all asks in the tray first", async () => {
    await kit.button(tab, "Enable all").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.equal(sent("summoning").filter(({ on }) => on).length, UPGRADES);
    await kit.askAndConfirm(tab, "Disable all", `Disable ${sent("summoning").length} summoning upgrades?`);
    assert.ok(sent("summoning").every(({ on }) => !on));
});

test("Autoplay is a thing of its own on the page, with its own switch", async () => {
    assert.equal(note(tab, "Autoplay"), "Off");
    const autoplay = byClass(await pick("Autoplay"), "automation-row")[0];
    await kit.flip(autoplay, true);
    assert.equal(kit.running("automation summonplay"), true);
    await until(() => status(tab, "Summoning Autoplay") !== "Off", "its status to follow");
    await kit.flip(autoplay, false);
    assert.equal(kit.running("automation summonplay"), false);
    await until(() => status(tab, "Summoning Autoplay") === "Off", "the switch to go off");
});

test("Autoplay: Keep playing Endless saves summonPlayEndless, on and off", async () => {
    const row = kit.lineOf(await pick("Autoplay"), "Keep playing Endless");
    assert.equal(kit.checkbox(row).attributes.checked, false, "off by default");
    await kit.flip(row, true);
    await until(() => sent("summonPlayEndless") === true, "the save");
    await until(() => kit.checkbox(row).attributes.checked === true, "the switch to show the game's value");
    await kit.flip(row, false);
    await until(() => sent("summonPlayEndless") === false, "the save");
    await until(() => kit.checkbox(row).attributes.checked === false, "the switch to go off");
});

test("Autoplay's placement and bleeding save to the game and the file", async () => {
    const place = kit.lineOf(await pick("Autoplay"), "Places units");
    assert.equal(kit.selected(place), "On enemies", "the default");
    await kit.choose(place, "places units", 2);
    assert.equal(sent("summonPlayPlacement"), "top");
    assert.equal(kit.fileSent("summonPlayPlacement"), "top");
    await until(() => kit.selected(place) === "Top row", "the pick as it reads back");
    await kit.choose(place, "places units", 0);
    assert.equal(sent("summonPlayPlacement"), "smart");

    const bleed = kit.lineOf(await pick("Autoplay"), "Let enemies hit first");
    assert.equal(kit.checkbox(bleed).attributes.checked, true, "on by default");
    kit.fake.refuseNextUpdates = 1;
    await kit.flip(bleed, false);
    await until(() => kit.checkbox(bleed).checked === true, "a refused flip goes back");
    await kit.flip(bleed, false);
    await until(() => sent("summonPlayBleed") === false, "the save");
    await until(() => kit.checkbox(bleed).attributes.checked === false, "the switch to go off");
});
