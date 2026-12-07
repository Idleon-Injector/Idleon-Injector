// Automation › Fountain (#443) on the fake game: the Fountain switch and the stacks full beside the title, then one tab
// per water (Lumi's pick 2026-12-07); in each, a group per coin with what it holds and does, its own saving % and its
// upgrades (level, next cost, a stop-at, "Save for it", a switch); locked ones say what unlocks them. A change saves
// cheatConfig.automation.fountain (a plain list) or that coin's place in fountainSaving; switching an upgrade on
// switches Fountain on, now and at start; the page reads the game again after every save.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, byTag, sent, fileSent, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/fountain/fountain.js")).default.component();
const sections = () => byClass(tab, "account-section");
const section = (coin) =>
    sections().find((node) => text(byClass(node, "account-section__title")[0]) === `${coin} coins`);
const row = (name) => kit.row(tab, name);
// A read-only value of a row, by its column ("Level", "Next level").
const value = (node, column) =>
    kit.shown(
        byClass(node, "value-cell")
            .find((cell) => text(byClass(cell, "value-cell__label")[0]) === column)
            ?.childNodes.at(-1)
    );
// What a coin's group says beside its name: what it holds, then what it is doing.
const meta = (coin) => text(byClass(section(coin), "automation-group__meta")[0]);
const statusOf = (coin) => meta(coin).split(" · ")[1] ?? "";
const savingRow = (coin) => byClass(section(coin), "automation-setting")[0];
const UPGRADES = 60;
await until(() => row("Fountain Filling"), "the Fountain page to load");

test("the page shows the switch and the stacks, then a tab per water with a group per coin", () => {
    const head = byClass(tab, "tabbed-list__head").at(-1);
    assert.deepEqual(byTag(head, "button").map(text), ["Blue Water", "Yellow Water", "Green Water"]);
    const panes = byClass(tab, "tabbed-list__body").at(-1).childNodes;
    assert.deepEqual(
        panes.map((pane) => byClass(pane, "account-section__title").map(text)),
        [
            ["Bronze coins", "Silver coins", "Gold coins"],
            ["Gold coins", "Dollar coins", "Credit coins", "Treasury coins"],
            ["Treasury coins", "Moolah coins", "Shilling coins", "Greane coins"],
        ],
        "a water's own coins, and another water's coin where one of its upgrades costs that"
    );
    const yellowGold = byClass(panes[1], "account-section")[0];
    assert.ok(kit.row(yellowGold, "Marble Filling"), "Marble Filling costs gold");
    assert.equal(kit.row(byClass(panes[0], "account-section")[2], "Marble Filling"), undefined);
    assert.equal(text(byClass(tab, "account-section__title")[0]), "Settings");
    assert.equal(status(tab, "Fountain"), "Off");
    assert.match(text(tab), /1 \/ 6\s*stacks full/, "one stack holds 8 coins, the most one can");
    assert.equal(byClass(tab, "automation-pick").length, UPGRADES);
    assert.match(meta("Bronze"), /^[\d.,KMB]+ owned$/, "switched off, a coin says only what it holds");
    assert.equal(String(kit.field(savingRow("Bronze")).attributes.value), "10");
    assert.ok(kit.row(section("Bronze"), "Fountain Filling"), "an upgrade sits in its coin's group");
    assert.equal(value(row("Fountain Filling"), "Level"), "10");
    assert.equal(value(row("Fountain Filling"), "Next level"), "3", "1.1^10 rounds up, as the game shows it");
    assert.match(text(row("Currency Booster I")), /\+\d+% more/, "the game's line with its bonus filled in");
    assert.match(
        text(row("Extra Space")),
        /Coins can appear in 6 different areas on the ground\. This means your current max coin capacity is 48 coins/,
        "the line's $ and # filled in as the Fountain's menu does"
    );
    assert.match(text(row("Yellow Water")), /Unlocks once .+ is level 10/);
    assert.equal(value(row("Yellow Water"), "Next level"), "Locked");
    assert.match(text(row("Red Water")), /Unlocks once Green Water has a level/, "Green Water waits for its unlock");
});

test("switching an upgrade on saves it, turns Fountain on now and at start, and its coin says what it does", async () => {
    await kit.flip(row("Fountain Filling"), true);
    assert.deepEqual(sent("fountain"), [{ id: "9", on: true }]);
    assert.deepEqual(fileSent("fountain"), [{ id: "9", on: true }]);
    assert.equal(kit.running("automation fountain"), true);
    assert.deepEqual(kit.fake.startup, ["automation fountain"]);
    await until(
        () => statusOf("Bronze") === "Buying cheapest first",
        () => `the bronze line, not "${meta("Bronze")}"`
    );
    assert.equal(statusOf("Silver"), "Nothing switched on");
});

test("Save for it saves with the upgrade, and the coin's line names the goal", async () => {
    await kit.flipSave(row("Fountain Filling"), true);
    assert.deepEqual(sent("fountain"), [{ id: "9", on: true, save: true }]);
    await until(
        () => statusOf("Bronze") === "Saving for Fountain Filling (3)",
        () => meta("Bronze")
    );
    await kit.flipSave(row("Fountain Filling"), false);
    await until(
        () => statusOf("Bronze") === "Buying cheapest first",
        () => meta("Bronze")
    );
});

test("a stop-at saves with the upgrade's switch, and a locked upgrade can be switched on ahead", async () => {
    await kit.type(row("Fountain Filling"), "25");
    assert.deepEqual(
        sent("fountain").find(({ id }) => id === "9"),
        { id: "9", on: true, stopAt: 25 }
    );
    await kit.flip(row("Red Water"), true);
    assert.ok(sent("fountain").some(({ id, on }) => id === "40" && on));
    assert.equal(statusOf("Greane"), "Waiting for an unlock", "a locked upgrade can't buy yet");
});

test("a coin whose switched-on upgrades are all at their stop-at says so, not that it buys", async () => {
    await kit.type(row("Fountain Filling"), "10"); // its level
    await until(
        () => statusOf("Bronze") === "All at their stop-at",
        () => meta("Bronze")
    );
    await kit.type(row("Fountain Filling"), "25");
    await until(
        () => statusOf("Bronze") === "Buying cheapest first",
        () => meta("Bronze")
    );
});

test("a coin's saving % saves its own place in the list and refuses what isn't 0 to 100", async () => {
    await kit.type(savingRow("Silver"), "30");
    assert.deepEqual(sent("fountainSaving"), [10, 30, 10, 10, 10, 10, 10, 10, 10]);
    // Gold's group shows in Blue Water and in Yellow Water (Marble Filling): one % behind both fields.
    const golds = sections().filter((node) => text(byClass(node, "account-section__title")[0]) === "Gold coins");
    await kit.type(byClass(golds[1], "automation-setting")[0], "40");
    assert.deepEqual(sent("fountainSaving"), [10, 30, 40, 10, 10, 10, 10, 10, 10]);
    await until(
        () =>
            String(kit.field(byClass(golds[0], "automation-setting")[0]).value ?? "") === "40" ||
            String(kit.field(byClass(golds[0], "automation-setting")[0]).attributes.value) === "40",
        "Blue Water's gold field to follow"
    );
    const before = kit.updates.length;
    await kit.type(savingRow("Bronze"), "101");
    assert.equal(kit.updates.length, before);
    assert.match(text(savingRow("Bronze")), /0 to 100/);
});

test("Enable all switches every upgrade on in one save, keeping stop-ats; Disable all asks in the tray", async () => {
    await kit.button(tab, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => sent("fountain")?.filter(({ on }) => on).length === UPGRADES, "every upgrade to be sent");
    assert.equal(sent("fountain").find(({ id }) => id === "9").stopAt, 25);
    await kit.idle();
    await kit.askAndConfirm(tab, "Disable all", `Disable ${UPGRADES} Fountain upgrades?`);
    await until(() => !sent("fountain")?.some(({ on }) => on), "every upgrade switched off");
    assert.equal(sent("fountain").find(({ id }) => id === "9")?.stopAt, 25, "Disable all keeps the stop-at");
});

test("switched off, the switch row says Off", async () => {
    await kit.flip(row("Fountain"), false);
    await until(() => status(tab, "Fountain") === "Off", "the switch row to say Off");
    assert.equal(kit.running("automation fountain"), false);
});
