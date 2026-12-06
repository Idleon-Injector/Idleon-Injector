// Automation (#92): the buying rule every system shares ("Save for it" and saving %, decided with Lumi on 2026-11-10,
// one switch since #205), and the shop automation on top of it: "automation shops" buys the switched-on town shop items into the
// chest with chest coins, cheapest first, up to the stop-at, only what the chest can take, every second.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { choosePurchase, buyCheapestFirst } = await importRepo("src/cheats/helpers/automation/engine.js");
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

const item = (name, cost, save = false) => ({ name, cost, save });
const pick = (items, money, saving = 10) => choosePurchase(items, money, saving)?.name ?? null;

test("without Save for it, items buy cheapest first, and nothing buys what the money can't reach", () => {
    const items = [item("b", 30), item("a", 10), item("c", 20)];
    assert.equal(pick(items, 100), "a");
    assert.equal(pick(items, 5), null);
    assert.equal(pick([], 100), null);
});

test("an affordable saved-for item goes first, even before a cheaper one", () => {
    assert.equal(pick([item("cheap", 1), item("saved", 50, true)], 60), "saved");
});

test("saved-for items are saved for cheapest first", () => {
    const items = [item("big goal", 900, true), item("small goal", 300, true)];
    assert.equal(pick(items, 500), "small goal");
    assert.equal(pick(items, 200), null, "200 saves for the 300");
});

test("while saving, the other items may spend saving% of the goal first, with whatever is held", () => {
    const items = [item("goal", 1000, true), item("small", 90), item("big", 150)];
    // 10% of 1000 is a budget of 100: small fits it from little money, big never does.
    assert.equal(pick(items, 95, 10), "small", "others buy first, even far below the goal");
    assert.equal(pick(items, 80, 10), null, "but never past the money held");
    assert.equal(pick([item("goal", 1000, true), item("big", 150)], 500, 10), null, "150 is over the 100 budget");
    assert.equal(choosePurchase(items, 500, 10, 20)?.name ?? null, null, "20 spent leaves 80, under small's 90");
    assert.equal(choosePurchase(items, 500, 10, 10)?.name, "small", "10 spent leaves exactly 90");
    assert.equal(pick(items, 1000, 10), "goal", "the goal buys once affordable");
    assert.equal(pick([item("goal", 1000, true), item("small", 1)], 999, 0), null, "0% keeps everything for the goal");
    assert.equal(pick([item("goal", 1000, true), item("big", 150)], 500, 100), "big");
    // A saving % above 100, typed into the config file, still never buys past the money held.
    assert.equal(pick([item("goal", 1000, true), item("big", 600)], 500, 200), null, "600 is more than the 500 held");
    assert.equal(pick([item("goal", 1000, true), item("big", 150)], 500, 200), "big");
});

test("Lumi's numbers: at 50% of a 32.1M restart, the others spend 16M in all, then everything saves", () => {
    // Her Orion on 2026-12-03: 4.35M feathers, Feather Restart 32.1M, While saving 50. Each buy costs 1M.
    let money = 4.35e6;
    let restarts = 0;
    let restartCost = 32.1e6;
    let others = 0;
    const read = () => [
        { id: 4, cost: restartCost, save: true, buy: () => ((money -= restartCost), restarts++, (restartCost *= 2)) },
        { id: 0, cost: 1e6, save: false, buy: () => ((money -= 1e6), others++) },
    ];
    const tick = () => buyCheapestFirst(read, () => money, 50, "lumi-orion");
    assert.equal(tick(), 4, "others buy right away from 4.35M");
    // Income keeps coming: the others stop at 16M of the 16.05M budget, and the rest saves for the restart.
    while (restarts === 0) {
        money += 1e6;
        tick();
    }
    assert.equal(others, 16, "16 of the 1M buys before the restart");
    // After it, the 64.2M restart gives a new budget of 32.1M: the others buy again.
    money = 3e6;
    assert.equal(tick(), 3);
});

test("the budget counts per pot, and a goal that costs more starts it again", () => {
    let money = 10e6;
    let goalCost = 100e6;
    const read = () => [
        { id: 0, cost: goalCost, save: true, buy: () => assert.fail("not affordable") },
        { id: 1, cost: 1e6, save: false, buy: () => (money -= 1e6) },
    ];
    assert.equal(
        buyCheapestFirst(read, () => money, 5, "pot-a"),
        5,
        "5% of 100M is 5M: five 1M buys"
    );
    money = 10e6;
    assert.equal(
        buyCheapestFirst(read, () => money, 5, "pot-a"),
        0,
        "the budget is spent"
    );
    assert.equal(
        buyCheapestFirst(read, () => money, 5, "pot-b"),
        5,
        "another pot has its own"
    );
    goalCost = 120e6; // the player bought a level of the goal
    assert.equal(
        buyCheapestFirst(read, () => money, 5, "pot-a"),
        5,
        "6M budget: but only 5M is held"
    );
});

test("the budget counts what buys really took: a refused buy costs nothing, a bought goal starts it again", () => {
    let money = 10;
    let refuse = true;
    const read = () => [
        { id: 0, cost: 100, save: true, buy: () => (money -= 100) },
        { id: 1, cost: 4, save: false, buy: () => refuse || (money -= 4) },
    ];
    // 10% of 100 is 4: a refused buy leaves the 4 untouched, so the next tick still buys.
    buyCheapestFirst(read, () => money, 4, "refused");
    refuse = false;
    assert.equal(
        buyCheapestFirst(read, () => money, 4, "refused"),
        1
    );
    assert.equal(money, 6);
    assert.equal(
        buyCheapestFirst(read, () => money, 4, "refused"),
        0,
        "the 4 is spent"
    );
    // The goal is bought at the same price it had (a familiar): the others get a fresh 4.
    money = 104;
    assert.equal(
        buyCheapestFirst(read, () => money, 4, "refused"),
        2
    );
    assert.equal(money, 0);
});

test("buying re-reads after every buy and stops after 100 in one tick", () => {
    let money = 35;
    const stock = { a: 3, b: 1 };
    const read = () =>
        Object.entries(stock)
            .filter(([, left]) => left > 0)
            .map(([name], i) => ({ cost: 10 + i, buy: () => (stock[name]--, (money -= 10 + i)) }));
    assert.equal(
        buyCheapestFirst(read, () => money),
        3
    );
    assert.deepEqual(stock, { a: 0, b: 1 });

    let buys = 0;
    const endless = () => [{ cost: 0, buy: () => buys++ }];
    assert.equal(
        buyCheapestFirst(endless, () => 0),
        100
    );
    assert.equal(buys, 100);
});

// Two shops: shop 0 in a W1 town (map 3), shop 1 in a W3 town (map 101).
const given = [];
const setShopGame = () => {
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    Object.assign(gga.CustomLists.h, {
        ShopNames: [
            ["CopperOre", "Sword"],
            ["Bread", "Cloth"],
        ],
        ShopLocations: ["3", "101"],
        MapDispName: Object.assign(Array(110).fill("Somewhere"), { 3: "Blunder_Hills", 101: "Frostbite_Town" }),
        MapName: Object.assign(Array(110).fill("Other"), { 3: "Town" }),
    });
    Object.assign(gga.ItemDefinitionsGET.h, {
        CopperOre: { h: { displayName: "Copper_Ore", typeGen: "dOre" } },
        Sword: { h: { displayName: "Wooden_Sword", typeGen: "aWeapon" } },
        Bread: { h: { displayName: "Bread", typeGen: "cFood" } },
        Cloth: { h: { displayName: "Cloth", typeGen: "dCloth" } },
    });
    Object.assign(gga, {
        CurrentMap: 3,
        ShopStock: [
            [100, 2],
            [50, 10],
        ],
        ChestOrder: ["CopperOre", "Blank", "Blank", "Bread", "Locked"],
        ChestQuantity: [40, 0, 0, 5, 0],
        ChestSlotsOwned: 4,
        MoneyBANK: 1000,
        // Every world reached: a world's first map has no kills left to advance.
        KillsLeft2Advance: Array.from({ length: 350 }, () => [0]),
    });
    const prices = { CopperOre: 2, Sword: 100, Bread: 5, Cloth: 1 };
    context["scripts.ActorEvents_12"]._customBlock_RunCodeOfTypeXforThingY = (kind, name) =>
        kind === "BuyPrice" ? prices[name] : 0;
    given.length = 0;
    // Like the game: a stack merges into its slot or takes a blank one; equipment takes one blank slot each.
    context["scripts.ActorEvents_124"]._customBlock_GiveItem = (name, amount) => {
        given.push([name, amount, gga.DummyText2]);
        const stacks = gga.DummyText2.endsWith("nocap");
        for (let left = stacks ? 1 : amount; left > 0; left--) {
            let slot = stacks ? gga.ChestOrder.indexOf(name) : -1;
            if (slot < 0) slot = gga.ChestOrder.indexOf("Blank");
            gga.ChestOrder[slot] = name;
            gga.ChestQuantity[slot] += stacks ? amount : 1;
        }
        return "done";
    };
};
const setShops = (entries) => state.updateCheatConfig({ automation: { shops: entries } });
const shops = () => getAutomations().find(({ id }) => id === "account.automation.shops");

test("the Shops tab reads every shop by world, with today's stock", () => {
    setShopGame();
    assert.deepEqual(readComputed("automation", "shops").value, [
        {
            shop: 0,
            world: 1,
            locked: false,
            town: "Blunder_Hills",
            items: [
                { item: "CopperOre", name: "Copper_Ore", stock: 100 },
                { item: "Sword", name: "Wooden_Sword", stock: 2 },
            ],
        },
        {
            shop: 1,
            world: 3,
            locked: false,
            town: "Frostbite_Town",
            items: [
                { item: "Bread", name: "Bread", stock: 50 },
                { item: "Cloth", name: "Cloth", stock: 10 },
            ],
        },
    ]);
});

test("automation shops buys switched-on items into the chest each second, cheapest first, up to the stop-at", async () => {
    setShopGame();
    setShops([
        { id: "0:CopperOre", on: true, stopAt: 100 },
        { id: "1:Bread", on: true },
        { id: "1:Cloth", on: false },
    ]);
    assert.equal((await cheat("automation shops")).ok, true);
    assert.equal(shops().on, true);
    assert.deepEqual(
        readComputed("automation", "list").value.map(({ id, label, on }) => [id, label, on]),
        [
            ["w7.sushi", "Sushi Auto Play", false],
            ["classes.automation.armory", "Royal Armory", false],
            ["w7.automation.bubba", "Bubba", false],
            ["w2.automation.bubbles", "Bubbles", false],
            ["w1.automation.orion", "Orion", false],
            ["w2.automation.poppy", "Poppy", false],
            ["w2.automation.tarpit", "Tar Pit", false],
            ["classes.automation.compass", "Compass", false],
            ["w3.automation.construction", "Construction", false],
            ["w4.automation.cooking", "Cooking", false],
            ["w5.automation.gaming", "Gaming", false],
            ["account.automation.gemshop", "Gem shop", false],
            ["classes.automation.grimoire", "Grimoire", false],
            ["w1.automation.pets", "Pets", false],
            ["w3.automation.refinery", "Refinery", false],
            ["account.automation.shops", "Shops", true],
            ["w6.automation.sneaking", "Sneaking", false],
            ["w6.automation.summoning", "Summoning", false],
            ["classes.automation.tesseract", "Tesseract", false],
            ["classes.automation.traps", "Critter Traps", false],
            ["account.automation.vault", "Upgrade Vault", false],
        ],
        "the overview lists the automations with a label (autoboss stays a cheat)"
    );

    mock.timers.tick(1000);
    // Copper (2 each) first: the chest holds 40, so 60 more reach the stop-at; then Bread (5 each), all 50.
    assert.deepEqual(given, [
        ["CopperOre", 60, "YESputInChest8910nocap"],
        ["Bread", 50, "YESputInChest8910nocap"],
    ]);
    assert.equal(gga.MoneyBANK, 1000 - 120 - 250);
    assert.deepEqual(gga.ShopStock, [
        [40, 2],
        [0, 10],
    ]);
    assert.equal(gga.DummyText2, "done");
    assert.equal(shops().status, "Buying 2 items; 110 bought since it started");

    // Nothing left to buy: the chest holds the stop-at and Bread is sold out.
    assert.deepEqual(gga.ChestQuantity, [100, 0, 0, 55, 0]);
    mock.timers.tick(1000);
    assert.equal(given.length, 2);

    await cheat("automation shops", false);
    assert.equal(shops().on, false);
});

test("a shop in a world the account hasn't reached is locked and buys nothing", async () => {
    setShopGame();
    gga.KillsLeft2Advance[100][0] = 7; // W3 not reached yet
    assert.deepEqual(
        readComputed("automation", "shops").value.map(({ world, locked }) => [world, locked]),
        [
            [1, false],
            [3, true],
        ]
    );
    setShops([
        { id: "0:CopperOre", on: true, stopAt: 50 },
        { id: "1:Bread", on: true },
    ]);
    await cheat("automation shops", true);
    mock.timers.tick(1000);
    assert.deepEqual(given, [["CopperOre", 10, "YESputInChest8910nocap"]], "only the W1 shop buys");

    // A stale id from an older game version is skipped, not a broken tick.
    setShops([
        { id: "9:Gone", on: true },
        { id: "0:CopperOre", on: true, stopAt: 60 },
        { id: "1:Bread", on: true },
    ]);
    mock.timers.tick(1000);
    assert.deepEqual(given.at(-1), ["CopperOre", 10, "YESputInChest8910nocap"]);

    gga.KillsLeft2Advance[100][0] = 0; // now reached
    mock.timers.tick(1000);
    assert.deepEqual(given.at(-1), ["Bread", 50, "YESputInChest8910nocap"]);
    await cheat("automation shops", false);
});

test("it buys only what the coins and the chest can take, and nothing outside a character's map", async () => {
    setShopGame();
    gga.MoneyBANK = 250;
    gga.ChestOrder = ["CopperOre", "Blank", "Bread", "Bread", "Locked"];
    setShops([
        { id: "0:Sword", on: true },
        { id: "1:Cloth", on: true },
    ]);
    await cheat("automation shops", true);

    // Character select: the scene isn't the current map's.
    context["com.stencyl.Engine"].engine.scene = { name: "CharSelect" };
    mock.timers.tick(1000);
    assert.deepEqual(given, []);
    assert.equal(shops().status, "Waiting for a character to be in game");

    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    mock.timers.tick(1000);
    // Cloth (1 each) takes the one blank slot; the swords (equipment, one per slot) then find no room.
    assert.deepEqual(given, [["Cloth", 10, "YESputInChest8910nocap"]]);
    assert.equal(gga.MoneyBANK, 240);
    assert.deepEqual(gga.ShopStock[0], [100, 2]);

    // With a blank slot again, coins buy two 100-coin swords; equipment goes in with the capped chest flag.
    gga.ChestOrder[2] = "Blank";
    gga.ChestOrder[3] = "Blank";
    mock.timers.tick(1000);
    assert.deepEqual(given.at(-1), ["Sword", 2, "YESputInChest8910"]);
    assert.equal(gga.MoneyBANK, 40);

    setShops([]);
    assert.equal(shops().status, "No shop item is switched on");
    await cheat("automation shops", false);
});

test("it buys whole items only, even when a stop-at in the config file has a fraction", async () => {
    setShopGame();
    setShops([{ id: "0:CopperOre", on: true, stopAt: 40.5 }]);
    await cheat("automation shops", true);
    mock.timers.tick(1000);
    assert.deepEqual(given, [], "half an item is no buy");
    assert.deepEqual(gga.ShopStock[0], [100, 2]);

    setShops([{ id: "0:CopperOre", on: true, stopAt: 45.7 }]);
    mock.timers.tick(1000);
    assert.deepEqual(given, [["CopperOre", 5, "YESputInChest8910nocap"]]);
    assert.equal(gga.MoneyBANK, 990);
    await cheat("automation shops", false);
});
