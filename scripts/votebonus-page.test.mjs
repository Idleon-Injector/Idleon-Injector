// Account › Ballot & Meritocracy on the fake game (#5): a Ballot tab and a Meritocracy tab, each with wide votebonus's
// own switch on top, then one row per bonus in the game's words with a switch; the week's bonus says "This week". The
// bonus switches save cheatConfig.wide.votebonus, a list of { id, on }. Its default, { id: "all", on: true }, shows
// every switch on; switching a bonus on switches wide votebonus on, now and at start. Enable all and Disable all act
// on the open tab's bonuses. The cheat has no row in the page's Cheats panel: its switch is the page's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, checkbox, until, updates, saves, fake, commands } = kit;
const page = (await importRepo("src/ui/pages/account/ballot-meritocracy/ballot-meritocracy.js")).default.component();
const GP = "Logging in each day gives +37.5 more GP to your guild than you normally do";
const SHINY = "Multiplies how many Shiny Critters you get from Trapping by 2.00x";
const row = (name) => kit.row(page, name);
await until(() => row(GP) && row(SHINY), "the page to load");
// The picks the newest update (or file save) sent.
const sent = () => updates.findLast((body) => body.cheatConfig.wide)?.cheatConfig.wide.votebonus;
const fileSent = () => saves.findLast((body) => body.cheatConfig?.wide)?.cheatConfig.wide.votebonus;
const rows = () => byClass(page, "automation-pick");
const MAIN = "Ballot & Meritocracy";
// The cheat's switch row on each tab (both show the same switch).
const mains = () =>
    byClass(page, "automation-row").filter((node) => text(byClass(node, "account-row__name")[0]) === MAIN);
const mainLine = () => text(byClass(mains()[0], "automation-row__status")[0]);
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

test("each tab starts with the cheat's own switch, off, under Settings", () => {
    assert.equal(mains().length, 2);
    for (const node of mains()) {
        assert.equal(checkbox(node).attributes["aria-label"], "Ballot & Meritocracy bonuses");
        assert.equal(Boolean(checkbox(node).attributes.checked), false);
    }
    assert.equal(mainLine(), "Off");
    assert.equal(byClass(page, "account-section__title").filter((node) => text(node) === "Settings").length, 2);
});

test("the main switch turns wide votebonus on and off, now and at start", async () => {
    await kit.flip(mains()[0], true);
    assert.deepEqual(commands.at(-1), ["wide votebonus", true]);
    assert.equal(fake.cheats["wide votebonus"], true, "on now");
    assert.ok(fake.startup.includes("wide votebonus"), "and at start");
    assert.equal(mainLine(), "On");
    assert.ok(mains().every((node) => checkbox(node).attributes.checked));
    await kit.flip(mains()[0], false);
    assert.deepEqual(commands.at(-1), ["wide votebonus", false]);
    assert.equal(fake.cheats["wide votebonus"], false, "off now");
    assert.ok(!fake.startup.includes("wide votebonus"), "and at start");
    assert.equal(mainLine(), "Off");
});

test("a main switch the game refuses goes back and says why at its row; the next try works", async () => {
    fake.refuseToggle = true;
    await kit.flip(mains()[0], true);
    assert.equal(fake.cheats["wide votebonus"], false);
    assert.equal(Boolean(checkbox(mains()[0]).checked), false);
    assert.match(text(mains()[0]), /The game didn't run wide votebonus/);
    await kit.flip(mains()[0], true);
    assert.equal(fake.cheats["wide votebonus"], true);
    assert.doesNotMatch(text(mains()[0]), /didn't run/);
    await kit.flip(mains()[0], false);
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

test("switching the GP bonus off saves every other bonus on, one by one; the cheat stays off", async () => {
    await kit.flip(row(GP), false);
    const list = sent();
    assert.equal(list.length, 35 + 28 - 1);
    assert.ok(list.every((pick) => pick.on && pick.id !== "ballot4"));
    assert.deepEqual(fileSent(), list);
    assert.equal(on(GP), false);
    assert.equal(on(SHINY), true);
    assert.equal(fake.cheats["wide votebonus"], false);
    assert.equal(mainLine(), "Off");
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
    assert.ok(
        mains().every((node) => checkbox(node).attributes.checked),
        "the main switch shows it"
    );
    assert.equal(mainLine(), "On, since a bonus was switched on");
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

test("the main switch's read-back waits its turn behind a bonus save asked for after it", async () => {
    await kit.flip(mains()[0], false);
    let release;
    fake.holdUpdates = new Promise((resolve) => (release = resolve));
    const reads = fake.stateReads;
    const before = updates.length;
    checkbox(mains()[0]).listeners.change({ target: { checked: true } });
    checkbox(row(SHINY)).listeners.change({ target: { checked: false } });
    await until(() => updates.length > before, "the bonus save");
    await kit.settle(50);
    assert.equal(fake.stateReads, reads, "no read of the page while the save it queued behind waits");
    fake.holdUpdates = null;
    release();
    await kit.idle();
    await kit.idle();
    assert.equal(on(SHINY), false);
    assert.equal(mainLine(), "On");
    assert.ok(!sent().some(({ id, on }) => id === "meritocracy4" && on));
});

test("it is in the Account section, after Event Shop; its cheat runs from the page, not its Cheats panel", async () => {
    const { PAGE_CHEATS, PAGE_RUNS, cheatsOfPage, isPageCheat } = await importRepo("src/ui/menu/pageCheats.js");
    assert.equal(PAGE_CHEATS["account:Ballot & Meritocracy"], undefined);
    assert.deepEqual(cheatsOfPage({ world: "account", system: "Ballot & Meritocracy" }), []);
    assert.equal(PAGE_RUNS["wide votebonus"], "Ballot & Meritocracy");
    assert.equal(isPageCheat("wide votebonus"), true, "out of the Cheats area too; it stays a command");
    const { WORLDS } = await importRepo("src/ui/menu/menuModel.js");
    const systems = WORLDS.find(({ id }) => id === "account").systems;
    assert.equal(systems[systems.indexOf("Event Shop") + 1], "Ballot & Meritocracy");
});
