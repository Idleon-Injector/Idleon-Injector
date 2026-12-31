// Automation (#92): the buying rule every system shares ("Save for it" and saving %, decided with Lumi on 2026-11-10,
// one switch since #205), and the shop automation on top of it: "automation shops" buys the switched-on town shop items into the
// chest with chest coins, cheapest first, up to the stop-at, only what the chest can take, every second.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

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

test("saved-for items are saved for cheapest first", () => {
    const items = [item("big goal", 900, true), item("small goal", 300, true)];
    assert.equal(pick(items, 500), "small goal");
    assert.equal(pick(items, 200), null, "200 saves for the 300");
});

test("Lumi's rule: saving for 100B at 25%, every other upgrade up to 25B is bought first, then the goal", () => {
    const goal = item("goal", 100e9, true);
    assert.equal(
        pick([goal, item("cheap", 1e9)], 200e9, 25),
        "cheap",
        "under 25B goes first, even with the goal affordable"
    );
    assert.equal(pick([goal, item("at cap", 25e9)], 30e9, 25), "at cap", "exactly 25B still counts");
    assert.equal(pick([goal, item("pricey", 26e9)], 30e9, 25), null, "over 25B waits: the money saves for the goal");
    assert.equal(pick([goal, item("pricey", 26e9)], 100e9, 25), "goal", "the goal buys once affordable");
    assert.equal(pick([goal, item("mid", 15e9)], 50e9, 10), null, "at 10% the cap is 10B");
    assert.equal(pick([goal, item("cheap", 20e9)], 10e9, 25), null, "a capped buy still waits for its own price");
    assert.equal(pick([goal, item("small", 1)], 99e9, 0), null, "0% keeps everything for the goal");
    assert.equal(pick([item("a", 30), item("b", 10)], 100, 25), "b", "without a goal it is cheapest first");
});

test("Lumi's Poppy on 2026-12-05: the 0.5B upgrades keep buying while saving for a 30.4B goal at 25%", () => {
    let money = 21.2e9;
    let cost = 0.5e9;
    let goalBought = false;
    const read = () => [
        { id: 9, cost: 30.4e9, save: true, buy: () => ((money -= 30.4e9), (goalBought = true)) },
        { id: 0, cost, save: false, buy: () => ((money -= cost), (cost *= 1.07)) },
    ];
    assert.ok(buyCheapestFirst(read, () => money, 25) > 0, "21.2B held buys others, not nothing");
    // With income, the others rise past 7.6B (25% of 30.4B); after that the money saves and the goal is bought.
    for (let minute = 0; !goalBought && minute < 1000; minute++) {
        money += 8.62e9;
        buyCheapestFirst(read, () => money, 25);
    }
    assert.ok(goalBought, "the goal is bought in the end");
    assert.ok(cost > 7.6e9, "only after the other upgrade passed the cap");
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
        // Every world reached: each town's portal to the next world is open.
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
            ["w7.automation.advicefish", "Advice Fish", false],
            ["classes.automation.armory", "Royal Armory", false],
            ["w7.automation.bubba", "Bubba", false],
            ["w2.automation.bubbles", "Bubbles", false],
            ["w1.automation.orion", "Orion", false],
            ["w2.automation.poppy", "Poppy", false],
            ["w3.automation.cogs", "Cogs", false],
            ["classes.automation.compass", "Compass", false],
            ["w3.automation.construction", "Construction", false],
            ["w4.automation.cooking", "Cooking", false],
            ["account.automation.dailygifts", "Daily Gifts", false],
            ["w6.automation.farming", "Farming", false],
            ["w5.automation.fountain", "Fountain", false],
            ["w5.automation.gaming", "Gaming", false],
            ["w5.automation.gamingloop", "Gaming Loop", false],
            ["account.automation.gemshop", "Gem shop", false],
            ["classes.automation.grimoire", "Grimoire", false],
            ["w7.automation.jelly", "Jelly Operator", false],
            ["classes.automation.outposts", "Outposts", false],
            ["w1.automation.pets", "Pets", false],
            ["w3.automation.refinery", "Refinery", false],
            ["w1.automation.resfund", "Resource Fund", false],
            ["account.automation.shops", "Shops", true],
            ["w6.automation.sneaking", "Sneaking", false],
            ["w6.automation.summoning", "Summoning", false],
            ["w6.automation.summonplay", "Summoning Autoplay", false],
            ["classes.automation.talents", "Talents", false],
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
    assert.equal(shops().status, "Buying cheapest first");
    assert.deepEqual(didOf("account.automation.shops"), ["Bought 50 Bread", "Bought 60 Copper Ore"]);
    assert.deepEqual(standsOf("account.automation.shops").picks, [{ what: "item", on: 2, total: 4 }]);

    // Nothing left to buy: the chest holds the stop-at and Bread is sold out.
    assert.deepEqual(gga.ChestQuantity, [100, 0, 0, 55, 0]);
    mock.timers.tick(1000);
    assert.equal(given.length, 2);

    await cheat("automation shops", false);
    assert.equal(shops().on, false);
});

test("a shop in a world the account hasn't reached is locked and buys nothing", async () => {
    setShopGame();
    // Like the game's world map: W3 is reached once W2's town portal (map 50, portal 0) is open. W3's own
    // portal on to W4 (map 100) is still closed, which doesn't lock W3's shop.
    gga.KillsLeft2Advance[50][0] = 1; // W3 not reached yet
    gga.KillsLeft2Advance[100][0] = 1;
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

    gga.KillsLeft2Advance[50][0] = 0; // now reached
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
