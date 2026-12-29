// Automation › Talents on the fake game: the talent pages of the character in play with their points, the ticks (saved per
// character), Tick all and Tick none, a page of its own, another character, and character select. Only its own switch
// starts it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, status, until, gga, fake } = kit;
const { cheatConfig } = await importRepo("src/cheats/core/state.js");
const { bEngine } = await importRepo("src/cheats/core/globals.js");
const { default: page } = await importRepo("src/ui/pages/automation/talents/talents.js");
const tab = page.component();
await until(() => kit.tile(tab, "Power Strike"), "the page to load");
const ticks = () => [...cheatConfig.automation.talents].filter(({ on }) => on).map(({ id }) => id);
const click = { preventDefault() {} };
const pick = async (label) => {
    byClass(tab, "picture-row__item")
        .find((node) => text(byClass(node, "picture-row__name")[0]) === label)
        .listeners.click({});
    await kit.settle();
};
const flip = (name) => kit.tile(tab, name).listeners.click({ detail: 1, target: { closest: () => ({}) } });
const title = () => text(byClass(tab, "auto-rest__title")[0]);
const line = (name) => {
    const part = byClass(tab, "press-part").find((node) => text(byClass(node, "account-section__title")[0]) === name);
    return text(byClass(part, "auto-doing")[0]);
};

test("the character's talent pages, their points, and each talent's level, ticked or not", async () => {
    assert.equal(status(tab, "Talents"), "Off");
    assert.match(text(tab), /Lumi_Main in play/);
    assert.deepEqual(
        byClass(tab, "picture-row__item").map((node) => text(node)),
        ["All talents73", "Rage Basics12 left", "Warrior40 left", "Special430 left"]
    );
    assert.equal(line("Rage Basics"), "12 points left, nothing ticked");
    assert.equal(kit.note(tab, "Mana Booster"), "7 / 150");
    assert.equal(kit.note(tab, "Health Booster"), "Locked");
    const side = text(await kit.thing(tab, "Mana Booster"));
    assert.match(side, /Level 7 of 150/);
    assert.doesNotMatch(side, /Stop at/, "a talent goes to its max");
});

test("a tick saves for this character, says where the points go, and starts nothing", async () => {
    await flip("Mana Booster");
    await kit.idle();
    assert.deepEqual(sent("talents"), [{ id: "Lumi_Main:1", on: true }]);
    assert.deepEqual(fileSent("talents"), [{ id: "Lumi_Main:1", on: true }]);
    assert.equal(line("Rage Basics"), "12 points left for Mana Booster");
    assert.deepEqual([kit.running("automation talents"), fake.startup], [false, []]);
    assert.equal(status(tab, "Talents"), "Off. 1 picked, turn it on to start.");
    // Quick presses: the last one counts.
    flip("Mana Booster");
    flip("Star Player");
    await flip("Mana Booster");
    await kit.idle();
    assert.deepEqual(ticks().sort(), ["Lumi_Main:1", "Lumi_Main:8"]);
    assert.equal(line("Rage Basics"), "12 points left for Mana Booster and Star Player");
});

test("Tick all ticks every talent, locked ones too; Tick none asks first", async () => {
    await kit.button(tab, "Tick all").listeners.click(click);
    await kit.idle();
    assert.equal(ticks().length, 73);
    assert.equal(title(), "All 73 talents73 ticked");
    await kit.askAndConfirm(tab, "Tick none", "Untick 73 talents?");
    assert.deepEqual(ticks(), []);
});

test("on one talent page both act on its talents only", async () => {
    await pick("Warrior");
    await kit.button(tab, "Tick all").listeners.click(click);
    await kit.idle();
    assert.equal(title(), "All 15 Warrior talents15 ticked");
    assert.equal(ticks().length, 15);
    assert.ok(ticks().includes("Lumi_Main:90"));
    await pick("All talents");
    assert.equal(title(), "All 73 talents15 ticked");
});

test("another character has its own talents and ticks, and the first one's stay", async () => {
    const [levels, cls] = [gga.SkillLevels, gga.CharacterClass];
    Object.assign(gga, { UserInfo: ["Lumi_Reaper", 0, 0], CharacterClass: 14 });
    await kit.button(tab, "Refresh").listeners.click(click);
    await until(() => kit.tile(tab, "Wraith Form"), "the Death Bringer's talents");
    await kit.idle();
    assert.equal(title(), "All 118 talents0 ticked");
    await flip("Wraith Form");
    await kit.idle();
    assert.equal(ticks().length, 16);
    assert.equal(ticks().at(-1), "Lumi_Reaper:195");
    Object.assign(gga, { UserInfo: ["Lumi_Main", 0, 0], CharacterClass: cls, SkillLevels: levels });
    await kit.button(tab, "Refresh").listeners.click(click);
    await until(() => !kit.tile(tab, "Wraith Form"), "the Warrior's talents");
    assert.equal(title(), "All 73 talents15 ticked");
});

test("a refused save goes back and says so on its tile; the next one works", async () => {
    fake.refuseNextUpdates = 1;
    await flip("Star Player");
    await kit.idle();
    assert.equal(kit.note(tab, "Star Player"), "Not saved");
    assert.ok(!ticks().includes("Lumi_Main:8"));
    await flip("Star Player");
    await kit.idle();
    assert.equal(kit.note(tab, "Star Player"), "56 / 200");
    assert.ok(ticks().includes("Lumi_Main:8"));
});

test("at character select an open page keeps its talents; a new one says there is no character, and nothing to tick", async () => {
    bEngine.scene.name = "PlayerSelect";
    try {
        await kit.button(tab, "Refresh").listeners.click(click);
        await kit.idle();
        assert.match(text(tab), /Lumi_Main was in play last/);
        assert.ok(kit.tile(tab, "Star Player"));
        const other = page.component();
        await until(() => kit.row(other, "Talents"), "its switch");
        await kit.idle();
        assert.match(text(other), /No character in play/);
        assert.equal(status(other, "Talents"), "Off");
        assert.equal(kit.button(other, "Tick all"), undefined);
        await kit.flip(kit.row(other, "Talents"), true);
        assert.equal(status(other, "Talents"), "Waiting for a character to be in game");
        await kit.flip(kit.row(other, "Talents"), false);
    } finally {
        bEngine.scene.name = "";
    }
});

test("turned on with ticks for another character only, it leaves this one's alone", async () => {
    await kit.askAndConfirm(tab, "Tick none", "Untick 16 talents?");
    assert.deepEqual(ticks(), ["Lumi_Reaper:195"]);
    await kit.flip(kit.row(tab, "Talents"), true);
    assert.deepEqual(ticks(), ["Lumi_Reaper:195"]);
    await kit.flip(kit.row(tab, "Talents"), false);
});
