// Automation › Gem shop on the fake game: the gems, and a part per group of the game's own gem shop (Cavern, Time skips,
// Time candy, Resets, World 4 to 6), with today's or this week's buys out of the limit, the next cost, an amount and a
// switch per item. A change saves cheatConfig.automation.gemshop (a plain list); only Gem shop's own switch starts it.
// No Enable all or Disable all here (Lumi's pick, 2026-12-02), so no click spends a pile of gems.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, status, until } = kit;
const page = await importRepo("src/ui/pages/automation/gem-shop/gem-shop.js");
const tab = page.default.component();
const thing = (name) => kit.thing(tab, name);
await until(() => kit.tile(tab, "2 Hour Lantern"), "the page to load");
// The quiet lines of a pressed item: what was bought, then the next one's cost.
const lines = async (name) =>
    byClass(await thing(name), "press-head__line")
        .map(text)
        .filter(Boolean);
const refresh = async () => {
    await kit.button(tab, "Refresh").listeners.click({ preventDefault() {} });
    await kit.idle();
};
const parts = () =>
    byClass(tab, "press-part").map((part) => [
        text(byClass(part, "account-section__title")[0]),
        byClass(part, "press-tile__name").map(text),
    ]);

// Each part's items, in the shop's order.
const PARTS = {
    Cavern: ["2 Hour Lantern", "Opal"],
    "Time skips": [
        "Bottled Wind",
        "Gaming Fertilizer",
        "Sand Of Time",
        "Compost Bag",
        "Summoner Stone",
        "Stamina Battery",
    ],
    "Time candy": ["Just One, Please", "Baby's First Lolly", "Kid In A Candy Store", "Absolute Sugar Maniac"],
    Resets: ["Regular Talent Reset", "Star Talent Reset", "Pandoras Office Box"],
    "World 4": ["Console Chip", "Mainframe Jewel"],
    "World 5": ["Miracle Chest", "Ancient Artifact"],
    "World 6": ["Pristine Charm", "Life Refill"],
};

test("the page shows Gem shop's switch, the gems, and every item the game lists in its part of the shop", async () => {
    assert.equal(status(tab, "Gem shop"), "Off");
    assert.match(text(tab), /12,450 gems/);
    assert.deepEqual(parts(), Object.entries(PARTS));
    const { getAutomationGemShop } = await importRepo("src/cheats/helpers/automation/gemshop.js");
    assert.equal(getAutomationGemShop().items.length, 21);
    assert.equal(byClass(tab, "press-tile").length, 21, "no item left out");
});

test("an item shows today's or this week's buys out of the limit, and its next cost", async () => {
    assert.equal((await lines("Just One, Please"))[0], "3 of 4 bought today");
    assert.deepEqual(await lines("2 Hour Lantern"), ["0 of 8 bought today", "Next one 160 gems"]);
    assert.equal((await lines("Opal"))[0], "1 of 4 bought today");
    assert.equal((await lines("Regular Talent Reset"))[0], "1 of 10 bought this week");
    assert.equal((await lines("Pandoras Office Box"))[0], "0 of 1 bought this week");
    assert.equal((await lines("Life Refill"))[0], "0 of 15 bought today");
});

test("the amount says per day or per week", async () => {
    for (const [name, per] of [
        ["Miracle Chest", "Per day"],
        ["Ancient Artifact", "Per week"],
    ]) {
        const node = await thing(name);
        assert.equal(text(byClass(node, "press-field__word")[0]), per);
        assert.equal(kit.field(node).attributes["aria-label"], `${name} ${per.toLowerCase()}`);
    }
});

test("an item whose world isn't reached says so instead of its cost", async () => {
    assert.equal((await lines("Life Refill"))[1], "Not unlocked yet", "tab 2 page 4 needs map 200's kills");
    assert.equal((await lines("Pristine Charm"))[1], "Not unlocked yet");
    assert.equal((await lines("Miracle Chest"))[1], "Next one 275 gems");
});

test("a part whose items are all locked still has them", async () => {
    const kills = kit.gga.KillsLeft2Advance[150];
    kit.gga.KillsLeft2Advance[150] = [5, 0]; // the shop's first tab (Cavern, Time skips) needs map 150's kills
    try {
        await refresh();
        assert.deepEqual(parts(), Object.entries(PARTS));
        for (const name of [...PARTS.Cavern, ...PARTS["Time skips"]])
            assert.equal((await lines(name))[1], "Not unlocked yet", name);
    } finally {
        kit.gga.KillsLeft2Advance[150] = kills;
        await refresh();
    }
});

test("there is no Enable all or Disable all", () => {
    assert.equal(kit.button(tab, "Enable all"), undefined);
    assert.equal(kit.button(tab, "Disable all"), undefined);
});

// The field's placeholder, bound to the last read (a function in this fake DOM).
const hint = async (name) => {
    const placeholder = kit.field(await thing(name)).attributes.placeholder;
    return typeof placeholder === "function" ? placeholder() : placeholder;
};

test("an empty amount shows the game's limit, the amount the automation buys up to", async () => {
    assert.equal(await hint("2 Hour Lantern"), "Max 8");
    assert.equal(await hint("Regular Talent Reset"), "Max 10");
});

test("the limit an empty amount shows follows the game, as Opal's shrinks near its 60 in total", async () => {
    const opals = kit.gga.GemItemsPurchased[5];
    kit.gga.GemItemsPurchased[5] = 58; // 2 left in all, 1 bought today
    try {
        await refresh();
        assert.equal((await lines("Opal"))[0], "1 of 3 bought today");
        assert.equal(await hint("Opal"), "Max 3");
    } finally {
        kit.gga.GemItemsPurchased[5] = opals;
        await refresh();
    }
});

test("switching an item on while Gem shop is off buys nothing; its line says what turns it on", async () => {
    await kit.flip(await thing("Just One, Please"), true);
    assert.deepEqual([kit.running("automation gemshop"), kit.fake.startup], [false, []]);
    assert.deepEqual(sent("gemshop"), [{ id: "JUST_ONE,_PLEASE", on: true }]);
    assert.equal(status(tab, "Gem shop"), "Off. 1 picked, turn it on to start.");
    await kit.flip(kit.row(tab, "Gem shop"), true);
    assert.equal(kit.running("automation gemshop"), true);
    assert.doesNotMatch(status(tab, "Gem shop"), /^Off/);
});

test("the amount saves as the item's stopAt, and an empty amount saves none (the game's limit)", async () => {
    await kit.type(await thing("Just One, Please"), "2");
    assert.deepEqual(sent("gemshop"), [{ id: "JUST_ONE,_PLEASE", on: true, stopAt: 2 }]);
    assert.deepEqual(fileSent("gemshop"), sent("gemshop"));
    await kit.type(await thing("Just One, Please"), "");
    assert.deepEqual(sent("gemshop"), [{ id: "JUST_ONE,_PLEASE", on: true }]);
});

test("the switch saves on, and off again", async () => {
    await kit.flip(await thing("Console Chip"), true);
    assert.deepEqual(
        sent("gemshop").find(({ id }) => id === "CONSOLE_CHIP"),
        { id: "CONSOLE_CHIP", on: true }
    );
    await kit.flip(await thing("Console Chip"), false);
    assert.equal(sent("gemshop").find(({ id }) => id === "CONSOLE_CHIP")?.on ?? false, false);
});

test("the page is the Automation section's, next to Shops", async () => {
    const { WORLDS } = await importRepo("src/ui/menu/menuModel.js");
    const systems = WORLDS.find(({ id }) => id === "automation").systems;
    assert.equal(systems[systems.indexOf("Shops") + 1], "Gem shop");
    assert.equal(page.default.id, "automation.gemshop");
});
