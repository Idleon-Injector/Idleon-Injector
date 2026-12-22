// Automation › Resource Fund (Lumi's picks, 2026-12-13): "automation resfund" buys every Resource Fund upgrade the
// account's ores pay for, cheapest first, as the Stamps menu's buy does: removeitems, the row's flag, the owned-items
// map recounted, then Stuff2 "ResFund_BonTOT". Every live tab is covered, stand-in tabs never; the Stamps menu open
// (MenuType2 14) pauses it. A tick with nothing affordable reads each ore once and buys nothing.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

const world = {};
const COSTS = ["10", "100", "250", "1000", "5000", "20000", "100000", "1000000", "25000000", "1000000000"];
// [name, resource, cost tier, bonus type, amount, _]
const MINING = [
    ["Starting_Copper_Investment", "Copper", "0", "0", "10", "_"],
    ["Small_Stash_of_Copper", "Copper", "1", "0", "15", "_"],
    ["Starting_Iron_Investment", "Iron", "0", "1", "10", "_"],
    ["Two_Fiddy_Copper", "Copper", "2", "0", "20", "_"],
    ["Starting_Behemoure_Investment", "Ore14", "0", "1", "725", "_"],
];
const STAND_IN = Array.from({ length: 3 }, () => ["More_Ore", "OakTree", "0", "0", "10", "_"]);
const CLASS = [["Small_Copper_Class_Grant", "Copper", "3", "0", "10", "_"]];

function setGame({ inventory = [], chest = [], owned = null } = {}) {
    context["com.stencyl.Engine"].engine.scene = { name: "W1_Town" };
    Object.assign(gga.CustomLists.h, {
        MapName: ["W1_Town"],
        ResourceFund: [MINING, STAND_IN, [], [], CLASS],
        ResourceFundInfo: [[], [], [], [], [], COSTS],
    });
    gga.ItemDefinitionsGET = {
        h: {
            Copper: { h: { displayName: "Copper_Ore" } },
            Iron: { h: { displayName: "Iron_Ore" } },
            Ore14: { h: { displayName: "Behemoure_Ore" } },
        },
    };
    Object.assign(gga, {
        CurrentMap: 0,
        MenuType2: 0,
        ResFund: owned ?? [Array(MINING.length).fill(0), Array(3).fill(0), [], [], Array(CLASS.length).fill(0), [], []],
        InventorySlotsOwned: inventory.length,
        InventoryOrder: inventory.map(([item]) => item),
        ItemQuantity: inventory.map(([, n]) => n),
        Refinery: [[], [], []],
        ChestSlotsOwned: chest.length,
        ChestOrder: chest.map(([item]) => item),
        ChestQuantity: chest.map(([, n]) => n),
    });
    Object.assign(world, { removed: [], recounts: 0, bonusCounts: 0, order: [] });
    const ownedMap = { _ItemsAndStorageOWNED: { h: {} } };
    ownedMap._customEvent_PostOfficeIMG = () => {
        world.recounts++;
        world.order.push("recount");
    };
    gga.PixelHelperActor = [];
    gga.PixelHelperActor[5] = {
        behaviors: { getBehavior: (name) => name === "ActorEvents_232" && ownedMap },
        shout: (event) => ownedMap[event](),
    };
    // The game's removeitems with "InventoryStorage": the active character's inventory, then the chest.
    context["scripts.ActorEvents_189"]._customBlock_removeitems = (item, amount, where) => {
        world.removed.push([item, amount, where]);
        world.order.push("remove");
        let left = amount;
        const take = (list, i) => {
            const taken = Math.min(list[i], left);
            list[i] -= taken;
            left -= taken;
        };
        for (let i = 0; i < gga.InventorySlotsOwned; i++) if (gga.InventoryOrder[i] === item) take(gga.ItemQuantity, i);
        for (let i = 0; i < gga.ChestSlotsOwned; i++) if (gga.ChestOrder[i] === item) take(gga.ChestQuantity, i);
        assert.equal(left, 0, `asked for ${amount} ${item}, more than the inventory and chest hold`);
    };
    context["scripts.ActorEvents_579"]._customBlock_Stuff2 = (kind, tab) => {
        assert.equal(kind, "ResFund_BonTOT");
        assert.equal(tab, -1);
        world.bonusCounts++;
        world.order.push("bonuses");
        return 0;
    };
}
const automation = () => getAutomations().find(({ id }) => id === "w1.automation.resfund");
const tick = () => mock.timers.tick(1000);
const turnOn = async () => {
    if (!automation().on) assert.equal((await cheat("automation resfund")).ok, true);
};
const turnOff = async () => {
    if (automation().on) await cheat("automation resfund");
};

test("off: nothing is bought, and the page reads the live upgrades owned", () => {
    setGame({ chest: [["Copper", 1e6]] });
    gga.ResFund[0][1] = 1;
    tick();
    assert.equal(world.removed.length, 0);
    assert.deepEqual(readComputed("automation", "resfund").value, { status: "Off", owned: 1, total: 6 });
});

test("buys what the ores pay for, cheapest first, as the menu does; skips the rest", async () => {
    // 360 Copper pays 10 + 100 + 250 = 360 (the Class grant's 1000 doesn't fit); 5 Iron can't pay 10.
    setGame({
        inventory: [["Copper", 60]],
        chest: [
            ["Copper", 300],
            ["Iron", 5],
        ],
    });
    await turnOn();
    assert.equal(automation().status, "Next: Starting Copper Investment for 10 Copper.");
    tick();
    assert.deepEqual(gga.ResFund[0], [1, 1, 0, 1, 0]);
    assert.deepEqual(gga.ResFund[4], [0], "the Class grant waits for more Copper");
    assert.deepEqual(world.removed, [
        ["Copper", 10, "InventoryStorage"],
        ["Copper", 100, "InventoryStorage"],
        ["Copper", 250, "InventoryStorage"],
    ]);
    assert.equal(gga.ItemQuantity[0] + gga.ChestQuantity[0], 0, "inventory first, then the chest");
    assert.equal(gga.ChestQuantity[1], 5, "Iron untouched");
    assert.deepEqual(world.order.slice(-2), ["recount", "bonuses"], "one recount, then the bonuses, after the buys");
    assert.match(automation().status, /^Bought Two Fiddy Copper, 0m ago \(3 since it started\)\.$/);
    assert.deepEqual(didOf("w1.automation.resfund"), ["Bought 3 upgrades"]);
    await turnOff();
});

test("covers every live tab, never the stand-ins", async () => {
    setGame({
        chest: [
            ["Copper", 1e6],
            ["OakTree", 1e6],
        ],
    });
    await turnOn();
    tick();
    assert.deepEqual(gga.ResFund[4], [1], "the Class tab");
    assert.deepEqual(gga.ResFund[1], [0, 0, 0], "Choppin's stand-ins");
    assert.ok(!world.removed.some(([item]) => item === "OakTree"));
    await turnOff();
});

test("a tick with nothing to afford buys nothing and doesn't recount", async () => {
    const did = didOf("w1.automation.resfund");
    setGame({ chest: [["Copper", 5]] });
    await turnOn();
    tick();
    tick();
    assert.equal(world.removed.length, 0);
    assert.equal(world.recounts, 0);
    assert.deepEqual(didOf("w1.automation.resfund"), did);
    assert.equal(world.bonusCounts, 0);
    await turnOff();
});

test("everything owned: nothing to do, and it says so", async () => {
    setGame({
        chest: [["Copper", 1e9]],
        owned: [Array(MINING.length).fill(1), [0, 0, 0], [], [], [1], [], []],
    });
    await turnOn();
    tick();
    assert.equal(world.removed.length, 0);
    assert.equal(automation().status, "Every upgrade is owned.");
    await turnOff();
});

test("waits while the Stamps menu is open, and outside a map", async () => {
    setGame({ chest: [["Copper", 1e6]] });
    gga.MenuType2 = 14;
    await turnOn();
    tick();
    assert.equal(world.removed.length, 0);
    assert.equal(automation().status, "Waiting for Stamps to close.");
    gga.MenuType2 = 0;
    context["com.stencyl.Engine"].engine.scene = { name: "Title" };
    tick();
    assert.equal(world.removed.length, 0);
    assert.equal(automation().status, "Waiting for a character to be in game.");
    context["com.stencyl.Engine"].engine.scene = { name: "W1_Town" };
    tick();
    assert.ok(world.removed.length > 0, "buys once both clear");
    await turnOff();
});

test("never buys from a tab the menu refuses, even one the game filled with real names", async () => {
    setGame({ chest: [["Copper", 1e6]] });
    gga.CustomLists.h.ResourceFund[2] = [["Real_Looking_Fishing_Grant", "Copper", "0", "0", "10", "_"]];
    gga.ResFund[2] = [0];
    await turnOn();
    tick();
    assert.deepEqual(gga.ResFund[2], [0], "Fishing stays locked, as the menu's popup 187 keeps it");
    assert.deepEqual(gga.ResFund[4], [1], "the Class tab still buys");
    await turnOff();
});

test("a row whose cost tier the game doesn't list is left, as the menu leaves it", async () => {
    setGame({ chest: [["Copper", 1e6]] });
    gga.CustomLists.h.ResourceFund[4] = [["Unpriced_Class_Grant", "Copper", "99", "0", "10", "_"]];
    await turnOn();
    tick();
    assert.deepEqual(gga.ResFund[4], [0]);
    assert.ok(!world.removed.some(([, amount]) => !Number.isFinite(amount)), "no removeitems with NaN");
    await turnOff();
});

test("once the last upgrade is bought, it says every upgrade is owned", async () => {
    setGame({
        chest: [
            ["Copper", 1e6],
            ["Iron", 1e6],
            ["Ore14", 1e6],
        ],
    });
    await turnOn();
    tick();
    assert.equal(automation().status, "Every upgrade is owned.");
    await turnOff();
});
