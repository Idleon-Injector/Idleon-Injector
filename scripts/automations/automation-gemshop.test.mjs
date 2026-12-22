// Automation: "automation gemshop" buys the switched-on daily and weekly gem shop items with gems, each up to its
// amount per day or week, without opening the shop (approved by Lumi on 2026-12-02). Each buy mirrors the shop's Buy
// click and its MakePurchase branch; items go to the storage chest.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

// The game's rows (MTXinfo, 2026-11 web game): id, tab, page, row, icon, base cost, counter, max, item qty, cost step.
const ROWS = [
    ["2_HOUR_LANTERN", 0, 0, 0, "Quest90", 160, 0, 8, 1, 0],
    ["OPAL", 0, 0, 5, "GemP43", 250, 5, 60, 0, 0],
    ["BOTTLED_WIND", 0, 1, 0, "Quest72", 240, 128, 4, 1, 0],
    ["GAMING_FERTILIZER", 0, 1, 1, "Quest73", 290, 132, 2, 1, 0],
    ["SAND_OF_TIME", 0, 1, 2, "GemP30", 110, 138, 6, 1, 0],
    ["COMPOST_BAG", 0, 1, 3, "Quest81", 295, 150, 2, 1, 0],
    ["SUMMONER_STONE", 0, 1, 4, "Quest82", 95, 151, 9, 1, 0],
    ["STAMINA_BATTERY", 0, 1, 5, "Quest108", 595, 13, 1, 1, 0],
    ["JUST_ONE,_PLEASE", 1, 0, 0, "Timecandy1", 40, 47, 4, 1, 0],
    ["BABY'S_FIRST_LOLLY", 1, 0, 1, "Timecandy2", 80, 48, 4, 1, 0],
    ["KID_IN_A_CANDY_STORE", 1, 0, 2, "Timecandy3", 150, 49, 4, 1, 0],
    ["ABSOLUTE_SUGAR_MANIAC", 1, 0, 3, "Timecandy4", 270, 50, 4, 1, 0],
    ["MIRACLE_CHEST", 2, 3, 0, "GemP20", 275, 127, 10, 0, 0],
    ["PRISTINE_CHARM", 2, 4, 1, "GemP28", 790, 136, 2, 0, 0],
    ["LIFE_REFILL", 2, 4, 5, "GemP32", 60, 140, 15, 0, 9],
    ["REGULAR_TALENT_RESET", 1, 2, 2, "ResetCompleted", 200, 73, 10, 1, 0],
    ["STAR_TALENT_RESET", 1, 2, 3, "ResetCompletedS", 300, 74, 3, 1, 0],
    ["PANDORAS_OFFICE_BOX", 1, 2, 5, "ResetBox", 250, 76, 1, 1, 0],
    ["CONSOLE_CHIP", 2, 2, 2, "GemQ12", 385, 121, 7, 0, 0],
    ["MAINFRAME_JEWEL", 2, 2, 3, "GemQ13", 450, 122, 2, 0, 0],
    ["ANCIENT_ARTIFACT", 2, 3, 3, "GemP26", 690, 134, 2, 0, 0],
];
const row = (id) => ROWS.find((entry) => entry[0] === id);
const WEEKLY = new Set(ROWS.slice(15).map(([id]) => id));
const ITEM_ROWS = ROWS.filter(
    (entry) =>
        entry[8] > 0 && !["BABY'S_FIRST_LOLLY", "KID_IN_A_CANDY_STORE", "ABSOLUTE_SUGAR_MANIAC"].includes(entry[0])
);

// The shop's list as the game builds it (strings), 3 tabs x 6 pages x 8 rows, Blank where nothing sells; then the
// game hooks go on, as setup puts them, so "wide mtx" and "wide gembuylimit" reach these rows.
const mtx = [0, 1, 2].map(() =>
    [0, 1, 2, 3, 4, 5].map(() => Array.from({ length: 8 }, () => "Blank NAME_OF_ITEM desc 250 3 100000 1 0".split(" ")))
);
for (const [id, tab, page, slot, icon, base, counter, max, qty, step] of ROWS)
    mtx[tab][page][slot] = [icon, id, "desc", base, counter, max, qty, step].map(String);
gga.CustomLists.h.MTXinfo = mtx;
(await importRepo("src/cheats/core/hooks.js")).installHooks();

const given = [];
const analytics = [];
const chests = [];
const setGame = () => {
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    Object.assign(gga.CustomLists.h, { MapName: Object.assign(Array(10).fill("Other"), { 3: "Town" }) });
    const items = [...new Set(ROWS.map((entry) => entry[4])), "Timecandy5", "Timecandy6"];
    for (const item of items) gga.ItemDefinitionsGET.h[item] = { h: { displayName: item, typeGen: "dQuest" } };
    Object.assign(gga, {
        CurrentMap: 3,
        GemsOwned: 100000,
        GemItemsPurchased: Array(160).fill(0),
        OptionsListAccount: Object.assign(Array(400).fill(0), { 39: 3 }),
        TimeAway: { h: { ShopRestock: 5000 } },
        KillsLeft2Advance: Array.from({ length: 260 }, () => [0]),
        ChestOrder: Array(10).fill("Blank"),
        ChestQuantity: Array(10).fill(0),
        ChestSlotsOwned: 10,
        // Sneaking inventory 60-98; Ninja[107] says which pristine charms are owned.
        Ninja: Object.assign(
            Array.from({ length: 108 }, () => ["Blank", 0]),
            { 107: [1, 0, 0] }
        ),
        CustomMaps: { h: { NjEQ: { h: { NjTrP0: 0, NjTrP1: 0, NjTrP2: 0, NjEq5: 0 } } } },
        Summon: [0, 0, 0, [0]],
        Lab: Object.assign(Array(16).fill(0), { 14: Array(18).fill(0), 15: Array(22).fill(0) }),
        Sailing: [0, 0, 0, Object.assign(Array(30).fill(0), { 4: 1, 9: 2 })],
        SailChests: [],
        gemshopCloudsave: 0,
    });
    given.length = analytics.length = chests.length = 0;
    context.FirebaseStorage.analyticsEvent = (name) => analytics.push(name);
    context["scripts.ActorEvents_579"]._customBlock_Sailing = (kind) => (kind === "MaxChests" ? 5 : 0);
    context["scripts.ActorEvents_579"]._customBlock_AddChest = (...args) => {
        chests.push(args);
        gga.SailChests.push([0, 0, 0, 5]);
    };
    // Like the game: a stack merges into its slot or takes a blank one.
    context["scripts.ActorEvents_124"]._customBlock_GiveItem = (name, amount) => {
        given.push([name, amount, gga.DummyText2]);
        let slot = gga.ChestOrder.indexOf(name);
        if (slot < 0) slot = gga.ChestOrder.indexOf("Blank");
        gga.ChestOrder[slot] = name;
        gga.ChestQuantity[slot] += amount;
        return "done";
    };
};
const setPicks = (entries) => state.updateCheatConfig({ automation: { gemshop: entries } });
const only = (id, stopAt) => setPicks([{ id, on: true, stopAt }]);
const gemShop = () => getAutomations().find(({ id }) => id === "account.automation.gemshop");
const read = () => readComputed("automation", "gemshop").value;
const tick = () => mock.timers.tick(10000);
const run = async (body) => {
    await cheat("automation gemshop", true);
    try {
        await body();
    } finally {
        await cheat("automation gemshop", false);
        setPicks([]);
    }
};

test("the Gem shop page reads the gems and all 21 rows, daily and weekly, with bought, limit and next cost", () => {
    setGame();
    gga.GemItemsPurchased[140] = 3;
    gga.OptionsListAccount[317] = 1;
    gga.GemItemsPurchased[5] = 59;
    const { gems, items } = read();
    assert.equal(gems, 100000);
    assert.equal(items.length, 21);
    assert.deepEqual(items[0], {
        id: "2_HOUR_LANTERN",
        name: "2_HOUR_LANTERN",
        period: "day",
        bought: 0,
        limit: 8,
        cost: 160,
        locked: false,
    });
    for (const item of items) assert.equal(item.period, WEEKLY.has(item.id) ? "week" : "day", item.id);
    const byId = Object.fromEntries(items.map((item) => [item.id, item]));
    assert.deepEqual([byId.LIFE_REFILL.bought, byId.LIFE_REFILL.cost], [3, 60 + 9 * 3], "stepped price");
    // Opal: today's count out of 4, but only 1 more of its 60 in total.
    assert.deepEqual([byId.OPAL.bought, byId.OPAL.limit], [1, 2]);
});

test("a page whose world isn't reached yet is locked and buys nothing", async () => {
    setGame();
    gga.KillsLeft2Advance[150][0] = 12; // map 150's kills: tab 0 and tab 2 page 3
    const locked = read()
        .items.filter((item) => item.locked)
        .map((item) => item.id);
    assert.deepEqual(locked, [
        ...ROWS.filter(([, tab, page]) => tab === 0 || (tab === 2 && page === 3)).map(([id]) => id),
    ]);
    gga.KillsLeft2Advance[200][0] = 1; // map 200's kills: tab 2 page 4
    assert.equal(read().items.find((item) => item.id === "LIFE_REFILL").locked, true);

    await run(() => {
        only("2_HOUR_LANTERN");
        tick();
        assert.equal(gga.GemItemsPurchased[0], 0);
        assert.equal(gga.GemsOwned, 100000);
    });
});

test("nothing buys while no row is switched on, or while the automation is off", async () => {
    setGame();
    only("2_HOUR_LANTERN");
    tick();
    assert.equal(gga.GemItemsPurchased[0], 0, "automation off");
    await run(() => {
        setPicks([{ id: "2_HOUR_LANTERN", on: false }]);
        tick();
        assert.equal(gga.GemItemsPurchased[0], 0);
        assert.equal(gemShop().status, "No gem shop item is switched on");
    });
});

for (const [id, , , , icon, base, counter, max] of ITEM_ROWS) {
    test(`${id}: buys up to the game's limit into the chest, paying what the shop charges`, async () => {
        setGame();
        await run(() => {
            only(id);
            tick();
            assert.equal(gga.GemItemsPurchased[counter], max);
            assert.equal(gga.GemsOwned, 100000 - max * base);
            assert.deepEqual(given, Array(max).fill([icon, 1, "YESputInChest8910nocap"]));
            assert.deepEqual(analytics, Array(max).fill(`GemsSpent_${icon}`), "one analytics event per buy");
            assert.equal(gga.gemshopCloudsave, 1);
            assert.match(didOf("account.automation.gemshop")[0], max > 1 ? new RegExp("^Bought " + max) : /^Bought \D/);
            assert.deepEqual(standsOf("account.automation.gemshop").picks, [{ what: "item", on: 1, total: 21 }]);
            tick();
            assert.equal(gga.GemItemsPurchased[counter], max, "the next tick buys nothing more today");
        });
    });
}

test("the amount stops it per day, and an empty amount means the game's limit", async () => {
    setGame();
    await run(() => {
        only("BOTTLED_WIND", 3);
        tick();
        assert.equal(gga.GemItemsPurchased[128], 3);
        only("BOTTLED_WIND", 2.5);
        tick();
        assert.equal(gga.GemItemsPurchased[128], 3, "a lower amount buys nothing");
        only("BOTTLED_WIND", 50);
        tick();
        assert.equal(gga.GemItemsPurchased[128], 4, "never past the game's 4");
        assert.equal(gga.GemsOwned, 100000 - 4 * 240);
    });
});

test("random candies give one of the row's candies, rolled as the shop rolls", async (t) => {
    for (const [id, low, high] of [
        ["BABY'S_FIRST_LOLLY", "Timecandy1", "Timecandy3"],
        ["KID_IN_A_CANDY_STORE", "Timecandy2", "Timecandy5"],
        ["ABSOLUTE_SUGAR_MANIAC", "Timecandy3", "Timecandy6"],
    ]) {
        setGame();
        const [, , , , icon, base, counter] = row(id);
        const rolls = t.mock.method(Math, "random", () => 0);
        await run(() => {
            only(id, 1);
            tick();
            only(id, 2);
            rolls.mock.mockImplementation(() => 0.995);
            tick();
        });
        rolls.mock.restore();
        assert.deepEqual(
            given.map(([name]) => name),
            [low, high],
            id
        );
        assert.equal(gga.GemItemsPurchased[counter], 2);
        assert.equal(gga.GemsOwned, 100000 - 2 * base);
        assert.deepEqual(analytics, [`GemsSpent_${icon}`, `GemsSpent_${icon}`], "the event names the row's icon");
    }
});

test("opal: 4 a day (OLA[317]) and never past its 60 in total", async () => {
    setGame();
    await run(() => {
        only("OPAL");
        tick();
        assert.deepEqual([gga.OptionsListAccount[317], gga.GemItemsPurchased[5]], [4, 4]);
        assert.equal(gga.GemsOwned, 100000 - 4 * 250);
        assert.equal(gga.gemshopCloudsave, 0, "the shop doesn't flag a save for opal");

        setGame();
        gga.GemItemsPurchased[5] = 58;
        tick();
        assert.deepEqual([gga.OptionsListAccount[317], gga.GemItemsPurchased[5]], [2, 60]);
        tick();
        assert.equal(gga.GemItemsPurchased[5], 60);
    });
});

test("life refill: one life per buy while below 3, at 60 + 9 per buy today", async () => {
    setGame();
    gga.Summon[3][0] = 1;
    await run(() => {
        only("LIFE_REFILL");
        tick();
        assert.equal(gga.Summon[3][0], 3);
        assert.equal(gga.GemItemsPurchased[140], 2);
        assert.equal(gga.GemsOwned, 100000 - 60 - 69);
        tick();
        assert.equal(gga.GemItemsPurchased[140], 2, "at 3 lives the shop refuses");
        gga.Summon[3][0] = 0;
        tick();
        assert.equal(gga.GemsOwned, 100000 - 60 - 69 - 78 - 87 - 96);
    });
});

test("miracle chest: goes to the sailing loot pile, and waits while the pile is full of miracle chests", async () => {
    setGame();
    await run(() => {
        only("MIRACLE_CHEST");
        tick();
        // MaxChests 5: AddChest pushes while below 3, then replaces a chest that isn't a miracle chest.
        assert.deepEqual(chests, Array(3).fill([0, 0, -113]));
        assert.equal(gga.GemItemsPurchased[127], 3);
        assert.equal(gga.GemsOwned, 100000 - 3 * 275);
        assert.deepEqual(given, []);
    });
});

test("pristine charm: a charm not owned, into the sneaking inventory; never when all are owned or it's full", async () => {
    setGame();
    gga.Ninja[60] = ["NjTrP1", 0]; // charm 1 in the inventory, charm 0 owned: only charm 2 is left
    await run(() => {
        only("PRISTINE_CHARM");
        tick();
        assert.deepEqual(gga.Ninja[61], ["NjTrP2", 0]);
        assert.equal(gga.GemItemsPurchased[136], 1, "all owned now: the second buy is skipped, not looped");
        assert.equal(gga.GemsOwned, 100000 - 790);
        assert.equal(gga.gemshopCloudsave, 1);

        setGame();
        for (let slot = 60; slot < 99; slot++) gga.Ninja[slot] = ["NjTrP9", 0];
        tick();
        assert.equal(gga.GemItemsPurchased[136], 0, "the sneaking inventory is full");
        assert.equal(gga.GemsOwned, 100000);
    });
});

test("console chip: one random chip into the lab per buy", async () => {
    setGame();
    await run(() => {
        only("CONSOLE_CHIP");
        tick();
        assert.equal(
            gga.Lab[15].reduce((sum, chips) => sum + chips, 0),
            7
        );
        assert.equal(gga.GemItemsPurchased[121], 7);
        assert.equal(gga.GemsOwned, 100000 - 7 * 385);
        assert.deepEqual(analytics, Array(7).fill("GemsSpent_GemQ12"));
    });
});

test("mainframe jewel: a jewel not owned; skipped, never looped, once all are owned", async () => {
    setGame();
    gga.Lab[14] = Object.assign(Array(18).fill(1), { 6: 0 });
    await run(() => {
        only("MAINFRAME_JEWEL");
        tick();
        assert.equal(gga.Lab[14][6], 1);
        assert.equal(gga.GemItemsPurchased[122], 1);
        assert.equal(gga.GemsOwned, 100000 - 450);
    });
});

test("ancient artifact: a normal-tier artifact becomes ancient; skipped when none is at normal tier", async () => {
    setGame();
    await run(() => {
        only("ANCIENT_ARTIFACT");
        tick();
        assert.equal(gga.Sailing[3][4], 2);
        assert.equal(gga.Sailing[3][9], 2, "an ancient one stays");
        assert.equal(gga.GemItemsPurchased[134], 1);
        assert.equal(gga.GemsOwned, 100000 - 690);
    });
});

test("wide mtx: gems stay and the counters still rise; wide gembuylimit doesn't lift the limit", async () => {
    setGame();
    state.updateCheatConfig({ wide: { gembuylimit: 1000 } });
    await cheat("wide mtx", true);
    await cheat("wide gembuylimit", true);
    try {
        assert.equal(read().items[0].cost, 0);
        await run(() => {
            only("2_HOUR_LANTERN");
            tick();
            assert.equal(gga.GemItemsPurchased[0], 8);
            assert.equal(gga.GemsOwned, 100000);
        });
    } finally {
        await cheat("wide mtx", false);
        await cheat("wide gembuylimit", false);
    }
});

test("a reset that is due but hasn't run buys nothing; after it, buying starts again from 0", async () => {
    setGame();
    await run(() => {
        only("SAND_OF_TIME");
        tick();
        assert.equal(gga.GemItemsPurchased[138], 6);
        assert.equal(gemShop().status, "Buying 1 item; 6 bought today");

        // The day ended: the game's timer is at 0 and its reset runs a moment later.
        gga.TimeAway.h.ShopRestock = 0;
        gga.GemItemsPurchased[138] = 0;
        tick();
        assert.equal(gga.GemItemsPurchased[138], 0, "daily reset due");

        gga.TimeAway.h.ShopRestock = 86400;
        gga.OptionsListAccount[39] = -1;
        tick();
        assert.equal(gga.GemItemsPurchased[138], 0, "weekly reset due");
        assert.equal(gemShop().status, "Buying 1 item", "the count starts again with the day");

        gga.OptionsListAccount[39] = 6;
        tick();
        assert.equal(gga.GemItemsPurchased[138], 6);
    });
});

test("only what the gems pay for: a row it can't afford gets nothing, and cheaper rows still buy", async () => {
    setGame();
    gga.GemsOwned = 159;
    await run(() => {
        setPicks([
            { id: "2_HOUR_LANTERN", on: true },
            { id: "JUST_ONE,_PLEASE", on: true },
        ]);
        tick();
        assert.equal(gga.GemItemsPurchased[0], 0);
        assert.equal(gga.GemItemsPurchased[47], 3);
        assert.equal(gga.GemsOwned, 39, "never below 0");
        assert.deepEqual(given, Array(3).fill(["Timecandy1", 1, "YESputInChest8910nocap"]));
    });
});

test("a full chest changes nothing: no gems, no counter, no item", async () => {
    setGame();
    gga.ChestOrder.fill("Other");
    await run(() => {
        setPicks([
            { id: "COMPOST_BAG", on: true },
            { id: "ABSOLUTE_SUGAR_MANIAC", on: true },
        ]);
        tick();
        assert.deepEqual([gga.GemsOwned, gga.GemItemsPurchased[150], gga.GemItemsPurchased[50]], [100000, 0, 0]);
        assert.deepEqual([given, analytics], [[], []]);

        // One stack of a candy isn't enough for a random row: every candy it can give must fit.
        gga.ChestOrder[0] = "Timecandy3";
        tick();
        assert.equal(gga.GemItemsPurchased[50], 0);
    });
});

test("a call that throws never leaves gems paid without the item (CodeRabbit on #409)", async () => {
    setGame();
    await run(() => {
        only("BOTTLED_WIND", 1);
        // The item can't be given: nothing is paid or counted.
        context["scripts.ActorEvents_124"]._customBlock_GiveItem = () => {
            throw new Error("the chest call failed");
        };
        tick();
        assert.deepEqual([gga.GemsOwned, gga.GemItemsPurchased[128]], [100000, 0]);
        assert.deepEqual(analytics, []);

        // The analytics call fails after the item landed: the buy stands, paid and counted once.
        setGame();
        context.FirebaseStorage.analyticsEvent = () => {
            throw new Error("the analytics call failed");
        };
        tick();
        assert.deepEqual(given, [["Quest72", 1, "YESputInChest8910nocap"]]);
        assert.deepEqual([gga.GemsOwned, gga.GemItemsPurchased[128]], [100000 - 240, 1]);
        tick();
        assert.equal(gga.GemItemsPurchased[128], 1, "the amount is reached, so nothing more is bought");
    });
});

test("it waits while the gem shop is open, in a tutorial and at character select", async () => {
    setGame();
    await run(() => {
        only("2_HOUR_LANTERN");
        for (const [scene, status] of [
            ["GemShop", "Waiting for the gem shop to close"],
            ["CharSelect", "Waiting for a character to be in game"],
        ]) {
            context["com.stencyl.Engine"].engine.scene = { name: scene };
            tick();
            assert.equal(gga.GemItemsPurchased[0], 0, scene);
            assert.equal(gemShop().status, status);
        }
        gga.CustomLists.h.MapName[3] = "Tutorial_A";
        context["com.stencyl.Engine"].engine.scene = { name: "Tutorial_A" };
        tick();
        assert.equal(gga.GemItemsPurchased[0], 0, "tutorial");
        assert.equal(gemShop().status, "Waiting for a character to be in game");
    });
});
