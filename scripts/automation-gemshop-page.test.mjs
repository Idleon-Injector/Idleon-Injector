// Automation › Gem shop on the fake game: the gems, the Daily and Weekly lists with today's or this week's buys out of
// the limit, the next cost, an amount per day or week and a switch per item. A change saves
// cheatConfig.automation.gemshop (a plain list); switching an item on switches Gem shop on. No Enable all or Disable
// all here (Lumi's pick, 2026-12-02), so no click spends a pile of gems.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, status, until } = kit;
const page = await importRepo("src/ui/pages/automation/gem-shop/gem-shop.js");
const tab = page.default.component();
const row = (name) => kit.row(tab, name);
await until(() => row("2 Hour Lantern"), "the page to load");
// A read-only value of a row, by its column ("Bought", "Cost").
const value = (node, column) =>
    text(
        byClass(node, "value-cell")
            .find((cell) => text(byClass(cell, "value-cell__label")[0]) === column)
            ?.childNodes.at(-1)
    );
const heads = () => byClass(tab, "value-head").map((head) => text(head));

test("the page shows Gem shop's switch, the gems, and the Daily and Weekly lists with every item", () => {
    assert.equal(status(tab, "Gem shop"), "Off");
    assert.match(text(tab), /Gems: 12,450/);
    assert.equal(heads().length, 2);
    assert.match(heads()[0], /^Daily.*Bought.*Cost.*Per day.*On/);
    assert.match(heads()[1], /^Weekly.*Bought.*Cost.*Per week.*On/);
    for (const name of ["2 Hour Lantern", "Opal", "Just One, Please", "Baby's First Lolly", "Life Refill"])
        assert.ok(row(name), name);
    for (const name of ["Regular Talent Reset", "Pandoras Office Box", "Console Chip", "Ancient Artifact"])
        assert.ok(row(name), name);
    assert.equal(byClass(tab, "automation-pick").length, 21);
});

test("each row shows today's or this week's buys out of the limit, and its next cost", () => {
    assert.equal(value(row("Just One, Please"), "Bought"), "today 3/4");
    assert.equal(value(row("2 Hour Lantern"), "Cost"), "160");
    assert.equal(value(row("2 Hour Lantern"), "Bought"), "today 0/8");
    assert.equal(value(row("Opal"), "Bought"), "today 1/4");
    assert.equal(value(row("Regular Talent Reset"), "Bought"), "week 1/10");
    assert.equal(value(row("Pandoras Office Box"), "Bought"), "week 0/1");
    assert.equal(value(row("Life Refill"), "Bought"), "today 0/15");
});

test("a row on a page whose world isn't reached shows Locked instead of its cost", () => {
    assert.equal(value(row("Life Refill"), "Cost"), "Locked", "tab 2 page 4 needs map 200's kills");
    assert.equal(value(row("Pristine Charm"), "Cost"), "Locked");
    assert.equal(value(row("Miracle Chest"), "Cost"), "275");
});

test("there is no Enable all or Disable all", () => {
    assert.equal(kit.button(tab, "Enable all"), undefined);
    assert.equal(kit.button(tab, "Disable all"), undefined);
    assert.equal(byClass(tab, "tabbed-list__head").length, 0, "no tray");
});

// The field's placeholder, bound to the last read (a function in this fake DOM).
const hint = (name) => {
    const placeholder = kit.field(row(name)).attributes.placeholder;
    return typeof placeholder === "function" ? placeholder() : placeholder;
};

test("an empty amount shows the game's limit, the amount the automation buys up to", () => {
    assert.equal(hint("2 Hour Lantern"), "8");
    assert.equal(hint("Regular Talent Reset"), "10");
});

test("the limit an empty amount shows follows the game, as Opal's shrinks near its 60 in total", async () => {
    const opals = kit.gga.GemItemsPurchased[5];
    kit.gga.GemItemsPurchased[5] = 58; // 2 left in all, 1 bought today
    try {
        await kit.button(tab, "Refresh").listeners.click({ preventDefault() {} });
        await kit.idle();
        assert.equal(value(row("Opal"), "Bought"), "today 1/3");
        assert.equal(hint("Opal"), "3");
    } finally {
        kit.gga.GemItemsPurchased[5] = opals;
        await kit.button(tab, "Refresh").listeners.click({ preventDefault() {} });
        await kit.idle();
    }
});

test("switching an item on while Gem shop is off switches Gem shop on too, now and at start", async () => {
    await kit.flip(row("Just One, Please"), true);
    assert.equal(kit.running("automation gemshop"), true);
    assert.deepEqual(kit.fake.startup, ["automation gemshop"]);
    assert.deepEqual(sent("gemshop"), [{ id: "JUST_ONE,_PLEASE", on: true }]);
    await until(() => status(tab, "Gem shop") !== "Off", "the switch row to show it on");
});

test("the amount saves as the item's stopAt, and an empty amount saves none (the game's limit)", async () => {
    await kit.type(row("Just One, Please"), "2");
    assert.deepEqual(sent("gemshop"), [{ id: "JUST_ONE,_PLEASE", on: true, stopAt: 2 }]);
    assert.deepEqual(fileSent("gemshop"), sent("gemshop"));
    await kit.type(row("Just One, Please"), "");
    assert.deepEqual(sent("gemshop"), [{ id: "JUST_ONE,_PLEASE", on: true }]);
});

test("the switch saves on, and off again", async () => {
    await kit.flip(row("Console Chip"), true);
    assert.deepEqual(
        sent("gemshop").find(({ id }) => id === "CONSOLE_CHIP"),
        { id: "CONSOLE_CHIP", on: true }
    );
    await kit.flip(row("Console Chip"), false);
    assert.equal(sent("gemshop").find(({ id }) => id === "CONSOLE_CHIP")?.on ?? false, false);
});

test("the page is the Automation section's, next to Shops", async () => {
    const { WORLDS } = await importRepo("src/ui/menu/menuModel.js");
    const systems = WORLDS.find(({ id }) => id === "automation").systems;
    assert.equal(systems[systems.indexOf("Shops") + 1], "Gem shop");
    assert.equal(page.default.id, "automation.gemshop");
});
