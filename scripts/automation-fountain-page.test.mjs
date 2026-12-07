// Automation › Fountain (#443) on the fake game: the Fountain switch, the stacks full and coins held beside the title,
// a line per coin a switched-on upgrade buys with, the saving %, then a group per water with its upgrades (level, next
// cost and coin, a stop-at, "Save for it", a switch); locked ones say what unlocks them. A change saves
// cheatConfig.automation.fountain (a plain list) or fountainSaving; switching an upgrade on switches Fountain on, now
// and at start; the page reads the game again after every save.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/fountain/fountain.js")).default.component();
const sections = () => byClass(tab, "account-section");
const row = (name) => kit.row(tab, name);
// A read-only value of a row, by its column ("Level", "Next level").
const value = (node, column) =>
    kit.shown(
        byClass(node, "value-cell")
            .find((cell) => text(byClass(cell, "value-cell__label")[0]) === column)
            ?.childNodes.at(-1)
    );
const coinLine = (coin) => {
    const node = byClass(tab, "automation-currency").find((line) => text(line).startsWith(`${coin} coins`));
    return node ? text(byClass(node, "automation-row__status")[0]) : "";
};
const savingRow = () => byClass(tab, "automation-setting")[0];
const UPGRADES = 60;
await until(() => row("Fountain Filling"), "the Fountain page to load");

test("the page shows the switch, the stacks and coins, the saving %, then a group per water", () => {
    assert.deepEqual(
        sections().map((node) => text(byClass(node, "account-section__title")[0])),
        ["Settings", "Blue Water", "Yellow Water", "Green Water"]
    );
    assert.equal(status(tab, "Fountain"), "Off");
    assert.match(text(tab), /1 \/ 6\s*stacks full/, "one stack holds 8 coins, the most one can");
    assert.match(text(tab), /bronze/);
    assert.equal(byClass(tab, "automation-pick").length, UPGRADES);
    assert.equal(String(kit.field(savingRow()).attributes.value), "10");
    assert.equal(value(row("Fountain Filling"), "Level"), "10");
    assert.equal(value(row("Fountain Filling"), "Next level"), "3 bronze", "1.1^10 rounds up, as the game shows it");
    assert.match(text(row("Currency Booster I")), /\+\d+% more/, "the game's line with its bonus filled in");
    assert.match(text(row("Yellow Water")), /Unlocks once .+ is level 10/);
    assert.equal(value(row("Yellow Water"), "Next level"), "Locked");
    assert.match(text(row("Red Water")), /Unlocks once Green Water has a level/, "Green Water waits for its unlock");
    assert.equal(coinLine("Bronze"), "", "switched off, no coin says anything");
});

test("switching an upgrade on saves it, turns Fountain on now and at start, and its coin says what it does", async () => {
    await kit.flip(row("Fountain Filling"), true);
    assert.deepEqual(sent("fountain"), [{ id: "9", on: true }]);
    assert.deepEqual(fileSent("fountain"), [{ id: "9", on: true }]);
    assert.equal(kit.running("automation fountain"), true);
    assert.deepEqual(kit.fake.startup, ["automation fountain"]);
    await until(
        () => coinLine("Bronze") === "Buying cheapest first",
        () => `the bronze line, not "${coinLine("Bronze")}"`
    );
    assert.equal(coinLine("Silver"), "", "no switched-on upgrade buys with silver");
});

test("Save for it saves with the upgrade, and the coin's line names the goal", async () => {
    await kit.flipSave(row("Fountain Filling"), true);
    assert.deepEqual(sent("fountain"), [{ id: "9", on: true, save: true }]);
    await until(
        () => /^Saving for Fountain Filling \(3\)$/.test(coinLine("Bronze")),
        () => coinLine("Bronze")
    );
    await kit.flipSave(row("Fountain Filling"), false);
    await until(
        () => coinLine("Bronze") === "Buying cheapest first",
        () => coinLine("Bronze")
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
    assert.equal(coinLine("Greane"), "", "a locked upgrade can't buy yet, so its coin says nothing");
    assert.doesNotMatch(text(tab), /\d greane/, "nor is it counted beside the title");
});

test("the saving % saves and refuses what isn't 0 to 100", async () => {
    await kit.type(savingRow(), "30");
    assert.equal(sent("fountainSaving"), 30);
    const before = kit.updates.length;
    await kit.type(savingRow(), "101");
    assert.equal(kit.updates.length, before);
    assert.match(text(savingRow()), /0 to 100/);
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
