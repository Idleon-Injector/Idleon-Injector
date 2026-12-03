// Account › Ballot & Meritocracy on the fake game (#5): a Ballot tab and a Meritocracy tab, one row per bonus in the
// game's words with a switch; the week's bonus says "This week". The switches save cheatConfig.wide.votebonus, a list
// of { id, on }. Its default, { id: "all", on: true }, shows every switch on; switching a bonus on switches
// wide votebonus on, now and at start. Enable all and Disable all act on the open tab's bonuses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, checkbox, until, updates, saves, fake } = kit;
const page = (await importRepo("src/ui/pages/account/ballot-meritocracy/ballot-meritocracy.js")).default.component();
const GP = "Logging in each day gives +37.5 more GP to your guild than you normally do";
const SHINY = "Multiplies how many Shiny Critters you get from Trapping by 2.00x";
const row = (name) => kit.row(page, name);
await until(() => row(GP) && row(SHINY), "the page to load");
// The picks the newest update (or file save) sent.
const sent = () => updates.findLast((body) => body.cheatConfig.wide)?.cheatConfig.wide.votebonus;
const fileSent = () => saves.findLast((body) => body.cheatConfig?.wide)?.cheatConfig.wide.votebonus;
const rows = () => byClass(page, "automation-pick");
const on = (name) => checkbox(row(name)).attributes.checked;
const tool = (tab, label) =>
    kit
        .byTag(byClass(page, "automation-tools")[tab], "button")
        .find((node) => text(node).trim() === label && !node.attributes.disabled);

test("both tabs list every bonus in the game's words; nothing picked yet shows every switch on", () => {
    assert.equal(rows().length, 35 + 28);
    assert.equal(
        text(byClass(rows()[0], "account-row__name")[0]),
        "All your characters deal 1.31x more damage to enemies"
    );
    assert.ok(rows().every((node) => checkbox(node).attributes.checked));
    assert.equal(checkbox(row(GP)).attributes["aria-label"], `Give ${GP}`);
});

test("a refused save while nothing is picked yet puts every switch back on", async () => {
    // The page's own read after the save fails too, so only the save's read-back of the picks puts them back.
    const ninjaInfo = kit.gga.CustomLists.h.NinjaInfo;
    const ballot = ninjaInfo[38];
    ninjaInfo[38] = undefined;
    fake.refuseNextUpdates = 1;
    await kit.flip(row(GP), false);
    ninjaInfo[38] = ballot;
    assert.match(text(row(GP)), /the game is busy/);
    assert.ok(rows().every((node) => checkbox(node).attributes.checked));
    await kit.button(page, "Refresh").listeners.click({ preventDefault() {} });
    await kit.idle();
});

test("the week's bonus on each tab says This week", () => {
    const week = rows().filter((node) => /This week/.test(text(node)));
    assert.deepEqual(
        week.map((node) => text(byClass(node, "account-row__name")[0])),
        ["Increases STR AGI WIS and LUK for all characters by +18.8%", SHINY]
    );
});

test("switching the GP bonus off saves every other bonus on, one by one; the cheat stays as it was", async () => {
    await kit.flip(row(GP), false);
    const list = sent();
    assert.equal(list.length, 35 + 28 - 1);
    assert.ok(list.every((pick) => pick.on && pick.id !== "ballot4"));
    assert.deepEqual(fileSent(), list);
    assert.equal(on(GP), false);
    assert.equal(on(SHINY), true);
    assert.equal(fake.cheats["wide votebonus"], undefined);
});

test("Disable all on the Ballot tab asks, then saves only the Meritocracy bonuses", async () => {
    await kit.askAndConfirm(page, "Disable all", "Disable 34 bonuses?");
    await until(() => sent().length === 28, "the Ballot bonuses switched off");
    assert.ok(sent().every(({ id }) => id.startsWith("meritocracy")));
    assert.equal(on(GP), false);
    assert.equal(on(SHINY), true);
});

test("Disable all on the Meritocracy tab leaves an empty list: none picked", async () => {
    await tool(1, "Disable all").listeners.click({ preventDefault() {} });
    await until(() => byClass(page, "tabbed-list__yes").length > 0, "the question");
    await byClass(page, "tabbed-list__yes")[0].listeners.click({});
    await kit.idle();
    await until(() => sent().length === 0, "every bonus switched off");
    assert.ok(rows().every((node) => !checkbox(node).attributes.checked));
});

test("one bonus switched on saves just it and switches the cheat on, now and at start", async () => {
    await kit.flip(row(SHINY), true);
    assert.deepEqual(sent(), [{ id: "meritocracy4", on: true }]);
    assert.equal(fake.cheats["wide votebonus"], true, "on now");
    assert.ok(fake.startup.includes("wide votebonus"), "and at start");
    await kit.button(page, "Refresh").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.equal(on(SHINY), true);
    assert.equal(on(GP), false);
});

test("Enable all on the Ballot tab switches its 35 bonuses on in one save", async () => {
    await tool(0, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => sent().length === 36, "the Ballot bonuses switched on");
    assert.equal(on(GP), true);
});

test("a save the game refuses puts the switch back and says why at the row", async () => {
    fake.refuseNextUpdates = 1;
    await kit.flip(row(GP), false);
    assert.equal(on(GP), true);
    assert.match(text(row(GP)), /the game is busy/);
});

test("it is in the Account section, after Event Shop, with its cheat in the page's cheats panel", async () => {
    const { PAGE_CHEATS } = await importRepo("src/ui/menu/pageCheats.js");
    assert.deepEqual(PAGE_CHEATS["account:Ballot & Meritocracy"], [
        { cheat: "wide votebonus", label: "Ballot & Meritocracy bonuses" },
    ]);
    const { WORLDS } = await importRepo("src/ui/menu/menuModel.js");
    const systems = WORLDS.find(({ id }) => id === "account").systems;
    assert.equal(systems[systems.indexOf("Event Shop") + 1], "Ballot & Meritocracy");
});
