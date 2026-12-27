// Inventory bags and storage chests without the items (#527): the same entry, slots and sizes the game gives when one
// is used, and a switch-off that never costs an item. The numbers are the game's own (N.js 145): PlayerCapacities'
// "1" is an item that's out, ItemDefinitionsGET's lvReqToCraft the slots it adds.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { createFakeGame } from "./page-shots/fake-game.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

// item, ID, slots, out
const BAGS = [
    ["InvBag1", 0, 1, 1],
    ["InvBag8", 7, 2, 1],
    ["InvBag9", 8, 2, 0],
    ["InvBag10", 9, 0, 0], // no definition at all
    ["InvBag21", 20, 4, 1],
    ["InvBag102", 102, 4, 1],
    ["InvBag112", 112, 8, 1],
];
const CHESTS = [
    ["InvStorage1", 0, 3, 1],
    ["InvStorage14", 14, 5, 1], // 14 and 15 have each other's place as ID
    ["InvStorage15", 13, 6, 1],
    ["InvStorage29", 28, 5, 0],
    ["InvStorage31", 30, 9, 1],
];
const map = (stats = {}) => ({ h: { ...stats } });
const definitions = Object.fromEntries(
    [...BAGS, ...CHESTS]
        .filter(([, , slots]) => slots)
        .map(([item, ID, slots]) => [item, map({ ID, lvReqToCraft: String(slots), displayName: `The_${item}|X` })])
);

// Items to add: [item, name, typeGen, more]. Brimstone1 has a recipe in the anvil but no crafting level: not out yet.
const ITEMS = [
    ["StoneW1", "Weapon_Upgrade|Stone_I", "dStone"],
    ["Quest77", "Gold|Pocketwatch", "dQuest"],
    ["Copper", "Copper_Ore", "bOre"],
    ["EquipmentRings13", "Silver_Stopwatch", "aRing", { UQ1txt: "_ACCURACY", UQ2txt: "0" }],
    ["Brimstone1", "Brimstone_Sword", "aWeapon"],
    ["Bits", "Bits", "dQuest"],
    ["ObolBronze0", "Bronze_Obol", "aObolCircle"],
    ["CardsA0", "DONTFILL", "dCard"],
    ["SmithingRecipes1", "Recipe", "aRecipe"],
    ["CraftMat15", "Filler", "bCraft"],
    ["XP", "Experience", "dQuest", { Type: "CURRENCY" }],
    ["Genetic0", "Grassy_Gene|Spiral", "dQuest", { Type: "DUNGEON_EVAPORATE" }],
    ["EquipmentKeychain4", "Card_Keychain", "aKeychain", { UQ1txt: "0", UQ2txt: "0" }],
    ["EquipmentKeychain7", "Wis_Keychain", "aKeychain", { UQ1txt: "0", UQ2txt: "0" }],
    ["Blank", "ERROR", "NothingERROR"],
];
const fixture = fakeGameData();
fixture.gga.ItemDefinitionsGET = map({
    ...fixture.gga.ItemDefinitionsGET.h,
    ...definitions,
    ...Object.fromEntries(
        ITEMS.map(([item, displayName, typeGen, more]) => [item, map({ displayName, typeGen, ...more })])
    ),
});
fixture.gga.CustomLists.h.ItemToCraftNAME = [["EquipmentRings13", "Brimstone1"]];
fixture.gga.CustomLists.h.ItemToCraftEXP = [["5"]];
// The game's rows for two keychains, the second with two (N.js 146): ID, bonus, and what the game rolls it at.
fixture.gga.CustomLists.h.DungKEYCHAINS = [
    ["EquipmentKeychain4", "%_CARD_DROP_CHANCE", "3", "6", "10"],
    ["EquipmentKeychain7", "_WIS", "2", "4", "6"],
    ["EquipmentKeychain7", "_LUK", "2", "4", "6"],
];
// The carry capacity of the character in play (N.js MaxCapacity): copper ore stacks to 100 here.
fixture.computed._customBlock_MaxCapacity = { bOre: 100, dStone: 999999999, dQuest: 999999999 };
fixture.gga.CustomLists.h.PlayerCapacities = [BAGS, CHESTS].map((items) =>
    items.map(([item, id, , out]) => [String(id), String(out), item])
);
const game = await createFakeGame(fixture);
const gga = game.gga;
const { bEngine, gameContext } = await importRepo("src/cheats/core/globals.js");
gameContext["haxe.ds.StringMap"] = function StringMap() {
    this.h = {};
};
const {
    addStorageItem,
    changeSlotItem,
    dropStorageItem,
    fillSlot,
    openSlots,
    planStorage,
    removeSlotItem,
    storageSlots,
    storageStatus,
    undoRemove,
    useAllStorage,
    useStorageItem,
} = await importRepo("src/cheats/helpers/storageSlots.js");
const { getBundleCatalog } = await importRepo("src/cheats/helpers/bundles.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");
const { runCheat } = await importRepo("src/cheats/core/registration.js");
const { readPath, writePaths } = await importRepo("src/cheats/utils/pathResolver.js");

const LOCKED = "LockedInvSpace";
const KEYS = [
    "BundlesReceived", "InvStorageUsed", "TowerInfo", "GemItemsPurchased", "Tasks", "ChestOrder", "ChestQuantity",
    "ChestMap", "ChestSlotsOwned", "InventoryOrder", "ItemQuantity", "ItemMap", "InvBagsUsed", "InventorySlotsOwned",
    "UserInfo", "GetPlayersUsernames", "PlayerDATABASE", "LockedSlots", "MaxCarryCap",
]; // prettier-ignore
const slots = (length, open, items = {}) => {
    const order = Array.from({ length }, (_, slot) => items[slot]?.[0] ?? (slot < open ? "Blank" : LOCKED));
    return [order, order.map((_, slot) => items[slot]?.[1] ?? 0), order.map((_, slot) => map(items[slot]?.[2]))];
};
const full = (from, to) => Object.fromEntries([...Array(to - from).keys()].map((n) => [from + n, ["Stone", 1]]));

/**
 * Three characters; `First` is the account's first, `Me` is in play. An inventory is 16 slots and its bags', the chest
 * 54 and its chests'. Each of `First`, `Me`, `Last`: { bags, items by slot, locked slots, pouches }; `chest`:
 * { used, items }.
 */
function account(t, { First = {}, Me = {}, Last = {}, chest = {}, gems = {}, merit = 0, towers = 0 } = {}) {
    const saved = KEYS.map((key) => [key, gga[key]]);
    const scene = bEngine.scene.name;
    t.after(() => {
        bEngine.scene.name = scene;
        for (const [key, value] of saved) value === undefined ? delete gga[key] : (gga[key] = value);
    });
    const sum = (used = {}) => Object.values(used).reduce((a, b) => a + Number(b), 0);
    const inventory = ({ bags, items, locked = [], pouches = {} }) => {
        const [InventoryOrder, ItemQuantity, ItemMap] = slots(112, Math.min(112, 16 + sum(bags)), items);
        const LockedSlots = InventoryOrder.map((_, slot) => (locked.includes(slot) ? 1 : 0));
        return {
            InventoryOrder, ItemQuantity, ItemMap, LockedSlots, InvBagsUsed: map(bags), MaxCarryCap: map(pouches),
        }; // prettier-ignore
    };
    const chestSize = 54 + 2 * towers + sum(chest.used);
    const [ChestOrder, ChestQuantity, ChestMap] = slots(480, chestSize, chest.items);
    Object.assign(gga, {
        BundlesReceived: map(),
        InvStorageUsed: map(chest.used),
        TowerInfo: [0, 0, 0, 0, towers],
        GemItemsPurchased: Object.assign(Array(110).fill(0), gems),
        Tasks: [[], [], [[merit]]],
        ChestOrder,
        ChestQuantity,
        ChestMap,
        ChestSlotsOwned: chestSize,
        InventorySlotsOwned: Math.min(112, 16 + sum(Me.bags)),
        UserInfo: ["Me"],
        GetPlayersUsernames: ["First", "Me", "Last"],
        ...inventory(Me),
        PlayerDATABASE: map({ First: map(inventory(First)), Me: map(inventory(Me)), Last: map(inventory(Last)) }),
    });
}
const saved = (name) => gga.PlayerDATABASE.h[name].h;
const everything = () => JSON.stringify(KEYS.map((key) => gga[key]));
/** Every item with its number and stats, wherever it is: nothing may go missing. */
const allItems = () =>
    [
        [gga.ChestOrder, gga.ChestQuantity, gga.ChestMap],
        [gga.InventoryOrder, gga.ItemQuantity, gga.ItemMap],
        ...["First", "Last"].map((name) => [saved(name).InventoryOrder, saved(name).ItemQuantity, saved(name).ItemMap]),
    ]
        .flatMap(([order, quantity, maps]) =>
            order.map((item, slot) => JSON.stringify([item, quantity[slot], maps[slot].h]))
        )
        .filter((row) => !row.startsWith('["Blank"') && !row.startsWith(`["${LOCKED}"`))
        .sort();

test("storage: lists what's out, with its name, slots and whether it's used", (t) => {
    account(t, { Me: { bags: { 0: 1 } }, chest: { used: { 13: 6, 30: 7 } } });
    const { value } = readComputed("storage", "status");
    assert.equal(value.character, "Me");
    assert.deepEqual(
        value.bags.items.map(({ item, used, shared }) => [item, used, shared]),
        [
            ["InvBag1", true, false],
            ["InvBag8", false, false],
            ["InvBag21", false, true],
            ["InvBag102", false, false],
            ["InvBag112", false, true],
        ],
        "InvBag9 and InvBag10 aren't out"
    );
    assert.equal(value.bags.items[0].name, "The InvBag1 X");
    assert.deepEqual([value.bags.size, value.bags.uncapped], [17, 17]);
    assert.deepEqual(
        value.chests.items.map(({ item, slots: adds, used }) => [item, adds, used]),
        [
            ["InvStorage1", 3, false],
            ["InvStorage14", 5, false],
            ["InvStorage15", 6, true],
            ["InvStorage31", 7, true], // an old save's number, as the size counts it
        ]
    );
    assert.equal(value.chests.size, 54 + 6 + 7);
});

test("storage: a bag on writes the game's entry for the character in play, and its slots are there at once", (t) => {
    account(t);
    assert.equal(useStorageItem("bags", "InvBag102"), "The InvBag102 X");
    assert.deepEqual(gga.InvBagsUsed.h, { 102: "4" }, "the definition's own value, as the game writes it");
    assert.deepEqual(saved("Me").InvBagsUsed.h, { 102: "4" }, "the second copy agrees");
    assert.deepEqual([saved("First").InvBagsUsed.h, saved("Last").InvBagsUsed.h], [{}, {}]);
    assert.equal(gga.InventorySlotsOwned, 20);
    assert.deepEqual(gga.InventoryOrder.slice(15, 21), ["Blank", "Blank", "Blank", "Blank", "Blank", LOCKED]);
});

test("storage: a chest on is written by its ID, not its number", (t) => {
    account(t);
    useStorageItem("chests", "invstorage14");
    assert.deepEqual(gga.InvStorageUsed.h, { 14: "5" });
    assert.equal(gga.ChestSlotsOwned, 59);
    assert.deepEqual(gga.ChestOrder.slice(58, 60), ["Blank", LOCKED]);
});

test("storage: gem shop and anniversary bags go to every character, as using one does, and come off together", (t) => {
    account(t);
    useStorageItem("bags", "InvBag112");
    for (const name of ["First", "Me", "Last"]) assert.deepEqual(saved(name).InvBagsUsed.h, { 112: "8" }, name);
    assert.equal(gga.InventorySlotsOwned, 24);
    dropStorageItem("bags", "InvBag112");
    for (const name of ["First", "Me", "Last"]) assert.deepEqual(saved(name).InvBagsUsed.h, {}, name);
    assert.equal(saved("Last").InventoryOrder[16], LOCKED);
});

test("storage: use all gives every character every bag, and leaves used ones as they are", (t) => {
    account(t, { First: { bags: { 0: 1, 7: 2 } }, Me: { bags: { 102: 3 } } });
    const all = { 0: "1", 7: "2", 20: "4", 102: "4", 112: "8" };
    assert.equal(useAllStorage("bags"), 3 + 4 + 5);
    assert.deepEqual(saved("First").InvBagsUsed.h, { ...all, 0: 1, 7: 2 });
    assert.deepEqual(gga.InvBagsUsed.h, { ...all, 102: 3 });
    assert.deepEqual(saved("Last").InvBagsUsed.h, all);
    assert.equal(gga.InventorySlotsOwned, 16 + 18);
    assert.deepEqual(saved("Last").InventoryOrder.slice(34, 36), ["Blank", LOCKED]);
    assert.equal(useAllStorage("bags"), 0, "again: nothing left");
    assert.equal(useAllStorage("chests"), 4);
    assert.deepEqual(gga.InvStorageUsed.h, { 0: "3", 13: "6", 14: "5", 30: "9" });
});

test("storage: one that's used, unused, not out or unknown changes nothing and says so", (t) => {
    account(t, { Me: { bags: { 0: 1 } } });
    const before = everything();
    assert.throws(() => useStorageItem("bags", "InvBag1"), { message: "Already used." });
    assert.throws(() => dropStorageItem("bags", "InvBag8"), { message: "Not used." });
    assert.throws(() => useStorageItem("bags", "InvBag9"), { message: "No bag is called InvBag9." });
    assert.throws(() => useStorageItem("chests", "InvBag8"), { message: "No chest is called InvBag8." });
    assert.equal(everything(), before);
});

test("storage: a chest off moves its items to free slots, with their stats", (t) => {
    const items = { ...full(0, 50), 55: ["Copper", 9, { Power: 3 }], 56: ["Iron", 2] };
    account(t, { chest: { used: { 0: 3 }, items } });
    const before = allItems();
    dropStorageItem("chests", "InvStorage1");
    assert.deepEqual(allItems(), before);
    assert.deepEqual([gga.ChestOrder[50], gga.ChestQuantity[50], gga.ChestMap[50].h], ["Copper", 9, { Power: 3 }]);
    assert.deepEqual(gga.ChestOrder.slice(54, 58), Array(4).fill(LOCKED));
    assert.deepEqual([gga.InvStorageUsed.h, gga.ChestSlotsOwned], [{}, 54]);
});

test("storage: a chest off without room changes nothing and says for how many", (t) => {
    const items = { ...full(0, 53), 54: ["Copper", 9], 55: ["Iron", 2], 56: ["Iron", 1] };
    account(t, { chest: { used: { 0: 3 }, items } });
    const before = everything();
    assert.throws(() => dropStorageItem("chests", "InvStorage1"), { message: "Needs room for 2 items first." });
    assert.equal(everything(), before);
});

test("storage: items of a pack that isn't bought, waiting past the chest, move down with its slots", (t) => {
    // 54 slots and InvStorage1's 3, then the 16 of bun_c, every one holding an item that waits for it.
    const items = { ...full(0, 54), ...full(57, 72), 72: ["Copper", 9, { Power: 3 }] };
    account(t, { chest: { used: { 0: 3 }, items } });
    const before = allItems();
    const waiting = () => getBundleCatalog().find(({ code }) => code === "bun_c").waiting;
    assert.equal(waiting(), 16);
    dropStorageItem("chests", "InvStorage1");
    assert.deepEqual(allItems(), before, "nothing is lost");
    assert.equal(waiting(), 16, "buying the pack again still brings all of them back");
    assert.deepEqual([gga.ChestOrder[69], gga.ChestQuantity[69], gga.ChestMap[69].h], ["Copper", 9, { Power: 3 }]);
    assert.deepEqual(gga.ChestOrder.slice(70, 74), Array(4).fill(LOCKED));
    gga.BundlesReceived.h.bun_c = 1;
    assert.equal(storageStatus().chests.size, 70);
});

test("storage: waiting items take the free slots left after the chest's own, and the rest move down", (t) => {
    const items = { ...full(0, 52), 56: ["Iron", 2], 60: ["Copper", 9], 72: ["Gold", 4] };
    account(t, { chest: { used: { 0: 3 }, items } });
    const before = allItems();
    dropStorageItem("chests", "InvStorage1");
    assert.deepEqual(allItems(), before);
    assert.deepEqual(
        [52, 53, 69].map((slot) => gga.ChestOrder[slot]),
        ["Iron", "Copper", "Gold"]
    );
});

test("storage: a bag named for a character not in play goes on its saved bags only, its items kept when it's off", (t) => {
    const items = { ...full(0, 16), 16: ["Copper", 9, { Power: 3 }], 17: ["Iron", 2], 19: ["Gold", 4] };
    account(t, { First: { bags: { 102: 4 }, items }, chest: { items: full(0, 51) } });
    const run = (command) => runCheat(command, {});
    // The saved copy is what the game's cloud save writes for a character not in play (InvBagsUsed_0).
    assert.deepEqual(run("bags on InvBag8 First"), { ok: true, message: "The InvBag8 X used. Inventory: 22 slots." });
    assert.deepEqual(saved("First").InvBagsUsed.h, { 7: "2", 102: 4 });
    assert.deepEqual([gga.InvBagsUsed.h, saved("Me").InvBagsUsed.h, saved("Last").InvBagsUsed.h], [{}, {}, {}]);
    assert.deepEqual(saved("First").InventoryOrder.slice(19, 23), ["Gold", "Blank", "Blank", LOCKED]);
    assert.equal(gga.InventorySlotsOwned, 16, "the one in play keeps its size");
    const status = storageStatus("First");
    assert.deepEqual([status.character, status.characters, status.bags.size], ["First", ["First", "Me", "Last"], 22]);
    assert.equal(status.bags.items.find((bag) => bag.item === "InvBag8").used, true);
    // Off: First's items past its slots go to its own free ones, then the chest's.
    const before = allItems();
    assert.equal(run("bags off InvBag8 First").message, "The InvBag8 X switched off. Inventory: 20 slots.");
    assert.equal(run("bags off InvBag102 First").message, "The InvBag102 X switched off. Inventory: 16 slots.");
    assert.deepEqual(allItems(), before);
    assert.deepEqual(saved("First").InvBagsUsed.h, {});
    assert.deepEqual(gga.ChestOrder.slice(51, 54), ["Copper", "Iron", "Gold"]);
    assert.deepEqual([gga.ChestMap[51].h, saved("First").InventoryOrder[16]], [{ Power: 3 }, LOCKED]);
});

test("storage: a character that isn't there changes nothing; the status shows the one in play instead", (t) => {
    account(t, { Me: { bags: { 0: 1 } } });
    const before = everything();
    const none = { ok: false, message: "Gone isn't a character on this account." };
    assert.deepEqual(runCheat("bags on InvBag8 Gone", {}), none);
    assert.deepEqual(runCheat("bags off InvBag1 Gone", {}), none);
    assert.equal(everything(), before);
    assert.equal(readComputed("storage", "status", ["Gone"]).value.character, "Me");
    assert.equal(readComputed("storage", "status", ["Last"]).value.bags.size, 16);
});

test("storage: the status says whether every character uses every bag", (t) => {
    account(t);
    assert.equal(storageStatus().bags.everyone, false);
    useAllStorage("bags");
    assert.equal(storageStatus().bags.everyone, true);
    delete saved("Last").InvBagsUsed.h[7];
    assert.equal(storageStatus().bags.everyone, false, "another character misses one");
});

test("storage: a bag off spreads its items over the inventory, then the chest", (t) => {
    const items = { ...full(0, 15), 16: ["Copper", 9, { Power: 3 }], 17: ["Iron", 2], 19: ["Gold", 4] };
    account(t, { Me: { bags: { 102: 4 }, items }, chest: { items: full(0, 52) } });
    const before = allItems();
    dropStorageItem("bags", "InvBag102");
    assert.deepEqual(allItems(), before);
    assert.deepEqual([gga.InventoryOrder[15], gga.ItemMap[15].h], ["Copper", { Power: 3 }]);
    assert.deepEqual([gga.ChestOrder[52], gga.ChestOrder[53], gga.ChestQuantity[53]], ["Iron", "Gold", 4]);
    assert.equal(gga.InventorySlotsOwned, 16);
});

test("storage: a shared bag off without room for another character's items changes no character", (t) => {
    const bags = { 20: 4 };
    account(t, {
        First: { bags },
        Me: { bags, items: { 18: ["Gold", 1] } },
        Last: { bags, items: full(0, 18) },
        chest: { items: full(0, 53) },
    });
    const before = everything();
    assert.throws(() => dropStorageItem("bags", "InvBag21"), { message: "Needs room for 1 item first." });
    assert.equal(everything(), before);
});

test("storage: past 112 slots a bag adds nothing, and taking it off moves nothing", (t) => {
    account(t, { Me: { bags: { 999: 94 }, items: full(0, 110) } }); // 16 + 94 = 110
    useStorageItem("bags", "InvBag102");
    const { size, uncapped } = storageStatus().bags;
    assert.deepEqual([size, uncapped, gga.InventorySlotsOwned], [112, 114, 112]);
    useStorageItem("bags", "InvBag8");
    const before = JSON.stringify(gga.InventoryOrder);
    dropStorageItem("bags", "InvBag8");
    assert.equal(JSON.stringify(gga.InventoryOrder), before);
    assert.equal(gga.InventorySlotsOwned, 112);
});

test("storage: a chest past 480 slots gets longer, in the game's pages of 24", (t) => {
    account(t, { towers: 210 }); // 54 + 420 = 474
    useStorageItem("chests", "InvStorage31"); // 483
    for (const key of ["ChestOrder", "ChestQuantity", "ChestMap"]) assert.equal(gga[key].length, 504, key);
    assert.deepEqual(gga.ChestOrder.slice(482, 484), ["Blank", LOCKED]);
    assert.deepEqual(gga.ChestMap[503].h, {});
});

test("storage: a bag the game would give back stays on and says why", (t) => {
    const bags = { 7: 2, 20: 4 };
    account(t, { First: { bags }, Me: { bags }, gems: { 55: 1 }, merit: 5 });
    const before = everything();
    const gem = "Bought in the gem shop. The game adds it back.";
    const merit = "A merit gives it to everyone while First has it. Switch it off there first.";
    const stays = Object.fromEntries(storageStatus().bags.items.map((bag) => [bag.item, bag.stays]));
    assert.deepEqual([stays.InvBag21, stays.InvBag8, stays.InvBag102], [gem, merit, null]);
    const first = Object.fromEntries(storageStatus("First").bags.items.map((bag) => [bag.item, bag.stays]));
    assert.deepEqual([first.InvBag21, first.InvBag8], [gem, null], "First itself can switch the merit's bag off");
    assert.throws(() => dropStorageItem("bags", "InvBag21"), { message: gem });
    assert.throws(() => dropStorageItem("bags", "InvBag8"), { message: merit });
    assert.equal(everything(), before);
    // The merit's level is one short of this bag.
    gga.Tasks[2][0][0] = 4;
    dropStorageItem("bags", "InvBag8");
    assert.equal(gga.InvBagsUsed.h[7], undefined);
});

test("storage: with the first character in play, the merit check reads its live bags, not PlayerDATABASE's copy", (t) => {
    account(t, { First: { bags: { 7: 2 } }, Last: { bags: { 7: 2 } }, merit: 5 });
    gga.UserInfo[0] = "First";
    gga.InvBagsUsed = map({}); // the live map: switched off this session
    const free = storageStatus("Last").bags.items.find((bag) => bag.item === "InvBag8");
    assert.equal(free.stays, null, "the old copy still has it, the live map doesn't");
    gga.InvBagsUsed = map({ 7: 2 });
    saved("First").InvBagsUsed = map({}); // and the other way round
    const merit = "A merit gives it to everyone while First has it. Switch it off there first.";
    assert.equal(storageStatus("Last").bags.items.find((bag) => bag.item === "InvBag8").stays, merit);
    assert.throws(() => dropStorageItem("bags", "InvBag8", "Last"), { message: merit });
});

test("storage: at character select everything says there's no character", (t) => {
    account(t, { Me: { bags: { 0: 1 } } });
    bEngine.scene.name = "PlayerSelect";
    const before = everything();
    const none = { message: "No character in play." };
    assert.throws(() => useStorageItem("chests", "InvStorage1"), none);
    assert.throws(() => useAllStorage("bags"), none);
    assert.throws(() => dropStorageItem("bags", "InvBag1"), none);
    assert.deepEqual(readComputed("storage", "status"), { error: none.message });
    assert.equal(everything(), before);
});

test("storage: the typed commands", (t) => {
    account(t, { Me: { bags: { 999: 94 } } });
    const run = (command) => runCheat(command, {});
    assert.deepEqual(run("bags on InvBag102"), {
        ok: true,
        message: "The InvBag102 X used. Inventory: 112 slots (114 without the game's cap).",
    });
    assert.deepEqual(run("bags off InvBag102").message, "The InvBag102 X switched off. Inventory: 110 slots.");
    assert.deepEqual(run("bags off"), { ok: false, message: "Say which bag, like bags off InvBag5" });
    assert.deepEqual(run("chests all").message, "4 used. Chest: 77 slots.");
    assert.deepEqual(run("chests all").message, "Every chest is already used. Chest: 77 slots.");
    const [size, first] = run("bags status").message.split("\n");
    assert.deepEqual([size, first], ["Inventory: 110 slots.", "InvBag1, The InvBag1 X, 1 slot, not used"]);
});

test("add: tops up the stacks with room first, then fills empty slots, never past the carry capacity", (t) => {
    account(t, { Me: { items: { 0: ["Copper", 90], 1: ["Copper", 100], 3: ["StoneW1", 7] } } });
    assert.deepEqual(addStorageItem("bags", "Copper", 150), { name: "Copper Ore", where: "Me's inventory" });
    assert.deepEqual(
        gga.InventoryOrder.slice(0, 5).map((item, slot) => [item, gga.ItemQuantity[slot]]),
        [["Copper", 100], ["Copper", 100], ["Copper", 100], ["StoneW1", 7], ["Copper", 40]]
    ); // prettier-ignore
    addStorageItem("bags", "stonew1", 5); // the ID in any case
    assert.equal(gga.ItemQuantity[3], 12);
});

test("add: the chest stacks up to 2E9, as the game does, and an inventory past its size stays out", (t) => {
    account(t, { chest: { items: { 5: ["Quest77", 19e8] } } });
    assert.deepEqual(addStorageItem("chests", "Quest77", 2e8), { name: "Gold Pocketwatch", where: "the chest" });
    assert.deepEqual([gga.ChestOrder[0], gga.ChestQuantity[0], gga.ChestQuantity[5]], ["Quest77", 1e8, 2e9]);
});

// A new ring's stats: its own, nothing added; its second bonus doesn't exist, so it has no entry.
const NEW_RING = {
    Speed: 0, Reach: 0, Weapon_Power: 0, STR: 0, AGI: 0, WIS: 0, LUK: 0, Defence: 0, UQ1txt: 0,
}; // prettier-ignore

test("add: equipment goes one to a slot with its own stats, never onto one already there", (t) => {
    account(t, { Me: { items: { 0: ["EquipmentRings13", 1, { STR: 9 }] } } });
    gga.ItemMap[1].h = { STR: 4, UQ1txt: "_LUK", UQ1val: 3 };
    addStorageItem("bags", "EquipmentRings13", 2);
    assert.deepEqual(gga.InventoryOrder.slice(0, 4), [
        "EquipmentRings13",
        "EquipmentRings13",
        "EquipmentRings13",
        "Blank",
    ]);
    assert.deepEqual(gga.ItemQuantity.slice(0, 3), [1, 1, 1]);
    assert.equal(gga.ItemMap[0].h.STR, 9, "the one there keeps its stats");
    // What GiveItem writes (N.js 146), and nothing of what the last item left on the slot (its bonus of 3).
    assert.deepEqual(gga.ItemMap[1].h, NEW_RING);
    assert.notEqual(gga.ItemMap[1], gga.ItemMap[2], "each has a map of its own");
});

test("add: a keychain comes with its bonuses, as the game never makes one without", (t) => {
    account(t);
    addStorageItem("bags", "EquipmentKeychain4", 1);
    fillSlot("chests", 0, "EquipmentKeychain7", 1);
    const bonuses = ({ UQ1txt, UQ1val, UQ2txt, UQ2val }) => [UQ1txt, UQ1val, UQ2txt, UQ2val];
    assert.deepEqual(bonuses(gga.ItemMap[0].h), ["%_CARD_DROP_CHANCE", 10, "%_CARD_DROP_CHANCE", 10]);
    assert.deepEqual(bonuses(gga.ChestMap[0].h), ["_WIS", 6, "_LUK", 6]);
});

test("add: without room for all of it nothing changes, and it says how many fit", (t) => {
    account(t, { Me: { items: { ...full(0, 15), 15: ["Copper", 60] } }, chest: { items: full(0, 54) } });
    const before = everything();
    assert.throws(() => addStorageItem("bags", "Copper", 41), { message: "Only 40 fit in Me's inventory." });
    assert.throws(() => addStorageItem("bags", "StoneW1", 1), { message: "No room in Me's inventory." });
    assert.throws(() => addStorageItem("chests", "StoneW1", 1), { message: "No room in the chest." });
    assert.equal(everything(), before);
    addStorageItem("bags", "Copper", 40);
    assert.equal(gga.ItemQuantity[15], 100);
});

test("add: a carry capacity that isn't a number writes nothing, so no slot gets NaN", (t) => {
    account(t);
    const capacity = fixture.computed._customBlock_MaxCapacity;
    t.after(() => (capacity.bOre = 100));
    capacity.bOre = NaN;
    const before = everything();
    assert.throws(() => addStorageItem("bags", "Copper", 5), { message: "Couldn't read the carry capacity." });
    assert.equal(everything(), before);
});

test("add: refuses what isn't out yet, what a slot can't hold, and amounts that aren't whole", (t) => {
    account(t);
    const before = everything();
    assert.throws(() => addStorageItem("chests", "Brimstone1", 1), { message: "Brimstone Sword isn't out yet." });
    for (const item of ["Bits", "XP", "Genetic0", "ObolBronze0", "CardsA0", "SmithingRecipes1", "CraftMat15", "Blank"])
        assert.throws(() => addStorageItem("chests", item, 1), /can't go in a bag or chest slot\.$/, item);
    assert.throws(() => addStorageItem("chests", "Nope", 1), { message: "No item is called Nope." });
    for (const amount of [0, -3, 1.5, NaN, 2 ** 60])
        assert.throws(() => addStorageItem("chests", "StoneW1", amount), {
            message: "Add a whole number, 1 or more.",
        });
    assert.equal(everything(), before);
});

test("add: another character's items go in its saved inventory, its locked slots inside its bags' size too", (t) => {
    account(t, { Last: { bags: { 0: 2 }, items: { ...full(0, 16), 16: [LOCKED, 0] } } });
    addStorageItem("bags", "StoneW1", 3, "Last");
    assert.deepEqual([saved("Last").InventoryOrder[16], saved("Last").ItemQuantity[16]], ["StoneW1", 3]);
    assert.equal(gga.InventoryOrder.includes("StoneW1"), false, "not the one in play's");
    assert.throws(() => addStorageItem("bags", "EquipmentRings13", 2, "Last"), {
        message: "Only 1 fit in Last's inventory.",
    });
    assert.throws(() => addStorageItem("bags", "StoneW1", 1, "Gone"), {
        message: "Gone isn't a character on this account.",
    });
});

test("add: lists every item it can add by its game name, and which aren't out yet", (t) => {
    account(t);
    const { value } = readComputed("storage", "items");
    const byItem = Object.fromEntries(value.map((row) => [row.item, row]));
    assert.deepEqual(byItem.StoneW1, {
        item: "StoneW1", name: "Weapon Upgrade Stone I", type: "dStone", out: true,
    }); // prettier-ignore
    assert.equal(byItem.Brimstone1.out, false);
    for (const item of ["Bits", "ObolBronze0", "CardsA0", "SmithingRecipes1", "CraftMat15", "Blank"])
        assert.equal(byItem[item], undefined, item);
});

test("add: the typed commands, and nothing at character select", (t) => {
    account(t);
    const run = (command) => runCheat(command, {});
    assert.deepEqual(run("chests add StoneW1 1000"), {
        ok: true,
        message: "Added 1,000 Weapon Upgrade Stone I to the chest.",
    });
    assert.equal(run("bags add Quest77").message, "Added 1 Gold Pocketwatch to Me's inventory.");
    assert.equal(run("bags add Quest77 2 Last").message, "Added 2 Gold Pocketwatch to Last's inventory.");
    assert.deepEqual(run("bags add"), { ok: false, message: "Say which item, like bags add StoneW1 5" });
    bEngine.scene.name = "PlayerSelect";
    const before = everything();
    assert.throws(() => addStorageItem("chests", "StoneW1", 1), { message: "No character in play." });
    assert.deepEqual(readComputed("storage", "slots", ["chests"]), { error: "No character in play." });
    assert.deepEqual(run("bags remove 1 Quest77"), { ok: false, message: "No character in play." });
    assert.deepEqual(run("chests fill 9 Quest77"), { ok: false, message: "No character in play." });
    assert.equal(everything(), before);
});

test("add: passes over the slots the player locked, stacks and empty ones", (t) => {
    account(t, { Me: { items: { 0: ["Copper", 90] }, locked: [0, 1] } });
    addStorageItem("bags", "Copper", 5);
    assert.deepEqual(gga.InventoryOrder.slice(0, 3), ["Copper", "Blank", "Copper"]);
    assert.deepEqual(gga.ItemQuantity.slice(0, 3), [90, 0, 5]);
});

// ── One slot at a time (Account > Storage > Items) ─────────────────────────────

const GEAR = { STR: 9, Weapon_Power: 3, Upgrade_Slots_Left: -2, UQ1txt: "_LUK", UQ1val: 7 };
const slotOf = (kind, slot, character) => readComputed("storage", "slots", [kind, character]).value.slots[slot];
/** The item as the page sends it back: with the mark of the stats it was shown. */
const seen = (kind, slot, character) => {
    const [item, , mark] = slotOf(kind, slot, character);
    return `${item}#${mark}`;
};
/** The three lists of the chest, or of a character's inventory. */
const lists = (kind, name = "Me") =>
    kind === "chests"
        ? [gga.ChestOrder, gga.ChestQuantity, gga.ChestMap]
        : name === "Me"
          ? [gga.InventoryOrder, gga.ItemQuantity, gga.ItemMap]
          : [saved(name).InventoryOrder, saved(name).ItemQuantity, saved(name).ItemMap];
const PLACES = [["chests"], ["bags"], ["bags", "Last"]];
const gearAt4 = (t) => {
    const items = { 4: ["EquipmentRings13", 1, GEAR], 5: ["Copper", 60] };
    account(t, { Me: { items }, Last: { items }, chest: { items } });
};

test("slots: the chest's and an inventory's, with what's closed, locked and the most each type stacks to", (t) => {
    const items = { 1: ["Copper", 60], 2: ["EquipmentRings13", 1, GEAR], 3: ["Dropped_from|game", 5] };
    account(t, { Me: { items, locked: [1, 7] }, chest: { items: { ...items, 75: ["Copper", 8] } } });
    const mine = readComputed("storage", "slots", ["bags"]).value;
    assert.deepEqual([mine.owner, mine.inPlay, mine.characters], ["Me", "Me", ["First", "Me", "Last"]]);
    assert.deepEqual([mine.size, mine.slots.length, mine.locked], [16, 112, [1, 7]]);
    assert.equal(mine.slots[0], null);
    assert.deepEqual(mine.slots[1].slice(0, 2), ["Copper", 60]);
    assert.deepEqual(mine.items.Copper, { name: "Copper Ore", type: "bOre" });
    assert.deepEqual(mine.items["Dropped_from|game"], { name: "Dropped from game", type: "" });
    assert.deepEqual([mine.limits.bOre, mine.limits.aRing], [100, 1]);
    assert.deepEqual(mine.paths, { order: "InventoryOrder", quantity: "ItemQuantity", locks: "LockedSlots" });
    const last = storageSlots("bags", "Last");
    assert.equal(last.paths.quantity, "PlayerDATABASE.h[Last].h.ItemQuantity");
    assert.equal(storageSlots("bags", "Gone").owner, "Me");
    // 54 slots are open; the game's third page of 24 ends at 72, and one item waits past it.
    const chest = storageSlots("chests", "Last");
    assert.deepEqual([chest.owner, chest.size, chest.slots.length, chest.locked], ["Last", 54, 76, []]);
    assert.deepEqual([chest.limits.bOre, chest.paths.locks], [2e9, null]);
    assert.doesNotThrow(() => JSON.stringify([mine, chest]));
});

test("slots: a carry capacity that isn't a number is no limit, not a made-up one", (t) => {
    account(t);
    const capacity = fixture.computed._customBlock_MaxCapacity;
    t.after(() => (capacity.bOre = 100));
    capacity.bOre = NaN;
    assert.equal(storageSlots("bags").limits.bOre, null);
    const before = everything();
    assert.throws(() => fillSlot("bags", 0, "Copper", 5), { message: "Couldn't read the carry capacity." });
    assert.equal(everything(), before);
});

test("slots: another character's stacks go by its own pouches, and the one in play keeps its own", (t) => {
    account(t, { Me: { pouches: { bOre: 100 } }, Last: { pouches: { bOre: 40 } } });
    const capacity = fixture.computed._customBlock_MaxCapacity;
    const live = (get) => Object.defineProperty(capacity, "bOre", { configurable: true, enumerable: true, ...get });
    live({ get: () => gga.MaxCarryCap.h.bOre });
    t.after(() => (delete capacity.bOre, (capacity.bOre = 100)));
    assert.deepEqual([storageSlots("bags").limits.bOre, storageSlots("bags", "Last").limits.bOre], [100, 40]);
    assert.throws(() => fillSlot("bags", 0, "Copper", 41, "Last"), { message: "A slot holds 40 at most." });
    assert.equal(gga.MaxCarryCap.h.bOre, 100);
});

for (const [kind, character] of PLACES) {
    const place =
        kind === "chests" ? "the chest" : character ? "another character's inventory" : "the inventory in play";

    test(`remove: in ${place} the stats go with the item, and undo brings back all of it`, (t) => {
        gearAt4(t);
        const before = everything();
        const [order, quantity, stats] = lists(kind, character);
        const map = stats[4];
        removeSlotItem(kind, 4, seen(kind, 4, character), character);
        assert.deepEqual([order[4], quantity[4], stats[4].h], ["Blank", 0, {}]);
        const { id, ...undo } = storageSlots(kind, character).undo.pop();
        assert.deepEqual([undo, id > 0], [{ slot: 4, item: "EquipmentRings13", amount: 1 }, true]);
        const elsewhere = kind === "chests" ? ["bags"] : character ? ["bags", "Me"] : ["chests"];
        const offers = (...place) => storageSlots(...place).undo.some((entry) => entry.id === id);
        assert.equal(offers(...elsewhere), false, "it's not another place's to put back");
        assert.deepEqual([order[5], quantity[5]], ["Copper", 60], "the slot beside it stays");
        const { name, slot } = undoRemove(id);
        assert.deepEqual([name, slot], ["Silver Stopwatch", 4]);
        assert.equal(stats[4], map, "the game's own map, so every stat is there");
        assert.equal(everything(), before, "and nothing else changed");
        assert.equal(offers(kind, character), false);
        assert.throws(() => undoRemove(id), { message: "Nothing to put back." });
        assert.equal(everything(), before, "a second undo makes no copy");
    });

    test(`fill: in ${place} a new item takes nothing from the one removed before it`, (t) => {
        gearAt4(t);
        const [order, quantity, stats] = lists(kind, character);
        removeSlotItem(kind, 4, "EquipmentRings13", character);
        fillSlot(kind, 4, "EquipmentRings13", 1, character);
        assert.deepEqual([order[4], quantity[4], stats[4].h], ["EquipmentRings13", 1, NEW_RING]);
        // Undo then finds the slot taken: the old ring goes in the first empty one, the new one stays.
        assert.equal(undoRemove().slot, 0);
        assert.deepEqual([order[0], quantity[0], stats[0].h], ["EquipmentRings13", 1, GEAR]);
        assert.deepEqual(stats[4].h, NEW_RING);
    });

    test(`change: in ${place} the new item takes the old one's place, and undo brings back all of it`, (t) => {
        gearAt4(t);
        const before = everything();
        const [order, quantity, stats] = lists(kind, character);
        const no = (args, message) => {
            assert.throws(() => changeSlotItem(kind, 4, ...args, character), { message });
            assert.equal(everything(), before, "nothing changed");
        };
        const ring = seen(kind, 4, character);
        no(["Copper", "StoneW1", 1], "It changed in the game. Look again.");
        no(
            [ring, "Copper", 2e9 + 1],
            `A slot holds ${storageSlots(kind, character).limits.bOre.toLocaleString("en-US")} at most.`
        );
        no([ring, "Brimstone1", 1], "Brimstone Sword isn't out yet.");
        no([ring, "Copper", 0], "Add a whole number, 1 or more.");

        const { from, name } = changeSlotItem(kind, 4, ring, "Copper", 5, character);
        assert.deepEqual([from, name], ["Silver Stopwatch", "Copper Ore"]);
        assert.deepEqual([order[4], quantity[4], stats[4].h], ["Copper", 5, {}]);
        const { id, ...undo } = storageSlots(kind, character).undo.at(-1);
        assert.deepEqual(undo, { slot: 4, item: "EquipmentRings13", amount: 1, put: "Copper" });
        assert.equal(undoRemove(id).slot, 4);
        assert.equal(everything(), before, "the copper is gone again");
    });

    test(`change: in ${place} undo leaves the new item when it isn't as it was put any more`, (t) => {
        gearAt4(t);
        const [order, quantity] = lists(kind, character);
        changeSlotItem(kind, 4, seen(kind, 4, character), "Copper", 5, character);
        quantity[4] = 7; // looted two more
        assert.equal(undoRemove().slot, 0);
        assert.deepEqual([order[0], order[4], quantity[4]], ["EquipmentRings13", "Copper", 7]);
    });

    test(`change: in ${place} undo never takes gear with other stats than it was put with`, (t) => {
        gearAt4(t);
        const [order, quantity, stats] = lists(kind, character);
        const before = everything();
        const undoRefused = () => {
            const held = everything();
            assert.throws(() => undoRemove(), {
                message: "The Silver Stopwatch here changed since. Move it in the game, then undo.",
            });
            assert.equal(everything(), held);
        };
        const swap = () => changeSlotItem(kind, 4, seen(kind, 4, character), "EquipmentRings13", 1, character);
        swap();
        stats[4].h.STR = 3; // upgraded
        undoRefused();
        stats[4] = map({ ...GEAR, STR: 9 }); // the player's own of the same kind, in its place
        undoRefused();
        // Moved away, it leaves the old one its slot.
        [order[4], quantity[4], stats[4]] = ["Blank", 0, map()];
        assert.equal(undoRemove().slot, 4);
        assert.equal(everything(), before);
        // As it was put, it goes.
        swap();
        undoRemove();
        assert.equal(everything(), before);
    });

    test(`remove: in ${place} a slot that holds something else by now stays as it is`, (t) => {
        gearAt4(t);
        const [order, quantity, stats] = lists(kind, character);
        const moved = { message: "It changed in the game. Look again." };
        const ring = seen(kind, 4, character);
        const run = (task) => {
            const before = everything();
            assert.throws(task, moved);
            assert.equal(everything(), before);
        };
        // The player swapped it with the ore beside it.
        for (const list of [order, quantity, stats]) [list[4], list[5]] = [list[5], list[4]];
        run(() => removeSlotItem(kind, 4, ring, character));
        // Another ring of the same kind, with other stats.
        [order[4], quantity[4], stats[4]] = ["EquipmentRings13", 1, map({ STR: 1 })];
        run(() => removeSlotItem(kind, 4, ring, character));
        [order[4], quantity[4], stats[4]] = ["Blank", 0, map()];
        run(() => removeSlotItem(kind, 4, ring, character));
        run(() => removeSlotItem(kind, 4, "Blank", character));
    });
}

test("fill: stats an item used up in the game left on its slot don't go to the next one", (t) => {
    account(t);
    gga.ItemMap[2].h = { ...GEAR };
    fillSlot("bags", 2, "EquipmentRings13", 1);
    assert.deepEqual(gga.ItemMap[2].h, NEW_RING);
    gga.ItemMap[3].h = { ...GEAR };
    fillSlot("bags", 3, "copper", 100);
    assert.deepEqual([gga.InventoryOrder[3], gga.ItemQuantity[3], gga.ItemMap[3].h], ["Copper", 100, {}]);
});

test("fill: whole amounts from 1 to what the slot holds, one piece of equipment, only what's out", (t) => {
    account(t);
    const before = everything();
    const no = (args, message) => assert.throws(() => fillSlot(...args), { message }, String(args));
    no(["bags", 0, "Copper", 101], "A slot holds 100 at most.");
    no(["bags", 0, "EquipmentRings13", 2], "A slot holds 1 at most.");
    no(["chests", 0, "Quest77", 2e9 + 1], "A slot holds 2,000,000,000 at most.");
    for (const amount of [0, -1, 1.5, NaN, Infinity, "5"])
        no(["chests", 0, "Quest77", amount], "Add a whole number, 1 or more.");
    no(["chests", 0, "Brimstone1", 1], "Brimstone Sword isn't out yet.");
    no(["chests", 0, "ObolBronze0", 1], "Bronze Obol can't go in a bag or chest slot.");
    assert.equal(everything(), before);
    fillSlot("chests", 0, "Quest77", 2e9);
    assert.equal(gga.ChestQuantity[0], 2e9);
    const filled = everything();
    no(["chests", 0, "StoneW1", 1], "That slot isn't empty any more.");
    assert.equal(everything(), filled);
});

test("slots locked in the game, not the player's yet or past the end are never touched", (t) => {
    const items = { 1: ["Copper", 60], 20: ["Copper", 5] };
    account(t, { Me: { items, locked: [1, 2] }, Last: { items, locked: [1] }, chest: { items: { 60: ["Iron", 2] } } });
    const before = everything();
    const locked = { message: "Locked in the game. Unlock it there first." };
    assert.throws(() => removeSlotItem("bags", 1, "Copper"), locked);
    assert.throws(() => fillSlot("bags", 2, "Copper", 1), locked);
    assert.throws(() => removeSlotItem("bags", 1, "Copper", "Last"), locked);
    for (const slot of [16, 20, 112, -1, 1.5, NaN]) {
        assert.throws(() => removeSlotItem("bags", slot, "Copper"), {
            message: "That slot isn't open in Me's inventory.",
        });
        assert.throws(() => fillSlot("bags", slot, "Copper", 1), {
            message: "That slot isn't open in Me's inventory.",
        });
    }
    assert.throws(() => removeSlotItem("chests", 60, "Iron"), { message: "That slot isn't open in the chest." });
    assert.throws(() => fillSlot("chests", 480, "Copper", 1), { message: "That slot isn't open in the chest." });
    assert.equal(everything(), before);
});

test("undo: the item waits while there's no room, and never goes in a locked slot", (t) => {
    account(t, { Me: { items: { ...full(0, 14), 14: ["EquipmentRings13", 1, GEAR] }, locked: [15] } });
    removeSlotItem("bags", 14, "EquipmentRings13");
    fillSlot("bags", 14, "Copper", 1);
    const before = everything();
    assert.throws(() => undoRemove(), { message: "No room in Me's inventory. Empty a slot, then try again." });
    assert.equal(everything(), before);
    gga.InventoryOrder[3] = "Blank";
    assert.equal(undoRemove().slot, 3);
    assert.deepEqual(gga.ItemMap[3].h, GEAR);
});

test("undo: by its id, each removed item comes back, not the one removed last", (t) => {
    gearAt4(t);
    const before = everything();
    removeSlotItem("chests", 4, "EquipmentRings13");
    removeSlotItem("chests", 5, "Copper");
    removeSlotItem("bags", 4, "EquipmentRings13");
    const [ring, copper] = storageSlots("chests").undo.slice(-2);
    assert.deepEqual([ring.item, copper.item, copper.id > ring.id], ["EquipmentRings13", "Copper", true]);
    assert.equal(undoRemove(ring.id).slot, 4);
    assert.deepEqual([gga.ChestOrder[4], gga.ChestMap[4].h, gga.ChestOrder[5]], ["EquipmentRings13", GEAR, "Blank"]);
    // The same through the page's command; one that's back already is refused, and nothing else comes back for it.
    assert.equal(runCheat(`chests undo ${ring.id}`, {}).message, "Nothing to put back.");
    assert.equal(gga.InventoryOrder[4], "Blank");
    assert.equal(runCheat(`chests undo ${copper.id}`, {}).message, "Copper Ore is back in slot 6 of the chest.");
    undoRemove();
    assert.equal(everything(), before);
});

test("undo: another account never gets what was removed on the one before it", (t) => {
    gearAt4(t);
    removeSlotItem("chests", 4, "EquipmentRings13");
    const [{ id }] = storageSlots("chests").undo.slice(-1);
    const names = gga.GetPlayersUsernames;
    // Signed out and into another account: the same page, other characters.
    gga.GetPlayersUsernames = ["Stranger"];
    gga.UserInfo[0] = "Stranger";
    gga.PlayerDATABASE.h.Stranger = gga.PlayerDATABASE.h.Me;
    assert.deepEqual(storageSlots("chests").undo, []);
    for (const command of ["chests undo", `chests undo ${id}`])
        assert.equal(runCheat(command, {}).message, "Nothing to put back.");
    assert.equal(gga.ChestOrder[4], "Blank");
    gga.GetPlayersUsernames = names;
    gga.UserInfo[0] = "Me";
    // A space after the command names no item.
    assert.equal(runCheat("chests undo ", {}).message, "Silver Stopwatch is back in slot 5 of the chest.");
});

test("undo: goes back to the character it came from, whoever is in play by then", (t) => {
    gearAt4(t);
    const { InventoryOrder, ItemQuantity, ItemMap } = gga;
    removeSlotItem("bags", 4, "EquipmentRings13");
    // The game saves the one in play and loads the next.
    Object.assign(saved("Me"), { InventoryOrder, ItemQuantity, ItemMap });
    gga.UserInfo[0] = "Last";
    for (const key of ["InventoryOrder", "ItemQuantity", "ItemMap", "InvBagsUsed", "MaxCarryCap", "LockedSlots"])
        gga[key] = saved("Last")[key];
    undoRemove();
    assert.deepEqual([saved("Me").InventoryOrder[4], saved("Me").ItemMap[4].h], ["EquipmentRings13", GEAR]);
    assert.equal(gga.InventoryOrder[4], "EquipmentRings13", "Last's own ring is still its own");
});

test("undo: an amount the game wrote as text or NaN comes back as it was", (t) => {
    account(t, { chest: { items: { 0: ["Copper", "12"], 1: ["Copper", NaN] } } });
    for (const slot of [0, 1]) {
        const had = gga.ChestQuantity[slot];
        removeSlotItem("chests", slot, "Copper");
        undoRemove();
        assert.ok(Object.is(gga.ChestQuantity[slot], had));
    }
    assert.deepEqual(slotOf("chests", 1).slice(0, 2), ["Copper", 0], "the page shows a broken amount as 0");
});

test("slots: the typed commands, counting slots from 1", (t) => {
    gearAt4(t);
    const run = (command) => runCheat(command, {});
    assert.deepEqual(run(`bags remove 5 ${seen("bags", 4, "Last")} Last`), {
        ok: true,
        message: "Silver Stopwatch removed from Last's inventory. bags undo puts it back.",
    });
    assert.equal(run("bags undo").message, "Silver Stopwatch is back in slot 5 of Last's inventory.");
    assert.equal(run("chests fill 1 StoneW1 1000").message, "Added 1,000 Weapon Upgrade Stone I to the chest.");
    assert.equal(gga.ChestOrder[0], "StoneW1");
    assert.equal(
        run("chests change 1 StoneW1 Copper 10").message,
        "Weapon Upgrade Stone I changed to 10 Copper Ore in the chest. chests undo puts it back."
    );
    assert.equal(run("chests change 1 Copper").ok, false);
    assert.equal(run("chests undo").message, "Weapon Upgrade Stone I is back in slot 1 of the chest.");
    assert.equal(run("chests remove 5").ok, false);
    assert.equal(run("chests fill x StoneW1").message, "That slot isn't open in the chest.");
});

test("plan: every change is only worked out, the game is left as it was, refusals too", (t) => {
    const items = { 0: ["Copper", 5], 4: ["EquipmentRings13", 1, { STR: 12 }] };
    account(t, {
        Me: { bags: { 102: 4 }, items: { ...items, 18: ["StoneW1", 9] } },
        Last: { items },
        chest: { items },
    });
    const refs = [gga.ChestOrder, gga.ChestMap[4], gga.InventoryOrder, gga.InvBagsUsed.h];
    const before = everything();
    const plans = [
        ["remove", "chests", 4, "EquipmentRings13"],
        ["change", "bags", 4, "EquipmentRings13", "Copper", 7, "Last"],
        ["fill", "bags", 2, "StoneW1", 3, "Me"],
        ["on", "chests", "InvStorage31"],
        ["off", "bags", "InvBag102", "Me"],
        ["all", "bags"],
    ];
    for (const plan of plans) {
        const { writes, inPlay, account: who } = planStorage(...plan);
        assert.ok(writes.length > 0, plan.join(" "));
        assert.deepEqual([inPlay, who], ["Me", "First"]);
        assert.equal(everything(), before, plan.join(" "));
    }
    assert.throws(() => planStorage("remove", "chests", 0, "StoneW1"), {
        message: "It changed in the game. Look again.",
    });
    assert.throws(() => planStorage("on", "bags", "InvBag102", "Me"), { message: "Already used." });
    assert.equal(everything(), before);
    assert.ok(
        refs.every((ref, i) => ref === [gga.ChestOrder, gga.ChestMap[4], gga.InventoryOrder, gga.InvBagsUsed.h][i])
    );
    assert.throws(() => undoRemove(), { message: "Nothing to put back." }, "a planned Remove took nothing out");
});

test("plan: what it writes is what the change does", (t) => {
    const items = { 4: ["EquipmentRings13", 1, { STR: 12 }], 58: ["Copper", 3] };
    const start = { Me: { bags: { 102: 4 }, items: { 18: ["StoneW1", 9] } }, chest: { used: { 30: 9 }, items } };
    for (const [plan, run] of [
        [["remove", "chests", 4, "EquipmentRings13"], () => removeSlotItem("chests", 4, "EquipmentRings13")],
        [["off", "chests", "InvStorage31"], () => dropStorageItem("chests", "InvStorage31")],
        [["off", "bags", "InvBag102", "Me"], () => dropStorageItem("bags", "InvBag102", "Me")],
        [["all", "bags"], () => useAllStorage("bags")],
        [["all", "chests"], () => useAllStorage("chests")],
    ]) {
        account(t, start);
        const { writes } = planStorage(...plan);
        const { ok } = writePaths(writes.map((write) => ({ ...write, path: `gga.${write.path}` })));
        assert.equal(ok, true, plan.join(" "));
        openSlots();
        const written = everything();
        account(t, start);
        run();
        assert.equal(written, everything(), plan.join(" "));
    }
});

test("plan: a saved copy of the bags that lags behind the live ones is brought up to date with them", (t) => {
    account(t, { Me: { bags: { 7: 2, 102: 4 } } });
    gga.PlayerDATABASE.h.Me.h.InvBagsUsed = map({ 102: 4 }); // as an Undo of 7 leaves it, until the game saves
    const used = planStorage("off", "bags", "InvBag102", "Me").writes.filter(({ part }) => part === "used");
    assert.deepEqual(
        used.map(({ path, value, expect }) => [path, value.h, expect.h]),
        [
            ["InvBagsUsed", { 7: 2 }, { 7: 2, 102: 4 }],
            ["PlayerDATABASE.h[Me].h.InvBagsUsed", { 7: 2 }, { 102: 4 }],
        ]
    );
    assert.deepEqual(gga.PlayerDATABASE.h.Me.h.InvBagsUsed.h, { 102: 4 }, "only planned");
});

test("plan: a chest past 480 slots gets longer, and Undo locks what it added", (t) => {
    account(t, { chest: { used: { 0: 3 } }, towers: 210 });
    const { writes } = planStorage("on", "chests", "InvStorage31");
    const [added] = writes.filter(({ slot, part }) => slot === 480 && part === "order");
    assert.equal(gga.ChestOrder.length, 480);
    assert.deepEqual([added.missing, "expect" in added], [LOCKED, false]);
    assert.equal(
        writes.filter(({ part }) => part === "map").every(({ missing }) => missing.h),
        true
    );
});

test("plan: a slot without a stats map takes an item and gives one back, each with its Undo", (t) => {
    account(t, { chest: { used: { 30: 9 }, items: { 2: ["Copper", 5], 58: ["StoneW1", 3] } } });
    gga.ChestMap[0] = gga.ChestMap[2] = undefined;
    // The item past the chest's new end goes in slot 1, whose missing map would go to where the item was.
    const off = planStorage("off", "chests", "InvStorage31").writes;
    const { writes } = planStorage("remove", "chests", 2, "Copper");
    for (const write of [...off, ...writes]) {
        assert.ok("value" in write, write.path);
        assert.ok("expect" in write || "missing" in write, write.path);
    }
    assert.deepEqual(writes.find(({ part }) => part === "map").missing, { h: {} });
    assert.equal(writePaths(off.map((write) => ({ ...write, path: `gga.${write.path}` }))).ok, true);
    assert.deepEqual([gga.ChestOrder[0], gga.ChestQuantity[0], gga.ChestMap[0].h], ["StoneW1", 3, {}]);
});

test("a value the game numbered since the page read it still counts as unchanged", (t) => {
    t.after(() => delete gga.Numbered);
    gga.Numbered = { 0: "a", 1: "b", __id__: 4, hx__closures__: {} };
    const { value } = readPath("gga.Numbered");
    assert.deepEqual(value, { 0: "a", 1: "b" });
    // The read route gives numeric keys as a list (normalizeReadValue), and that is what an Undo expects.
    const expect = Object.assign([], value);
    assert.equal(writePaths([{ path: "gga.Numbered", value: ["c"], expect }]).ok, true);
});

test("a restored list keeps the game's own map where only its number differs", (t) => {
    t.after(() => delete gga.Numbered);
    const own = Object.assign(map({ STR: 3 }), { __id__: 9 });
    gga.Numbered = [own, map({ STR: 1 })];
    writePaths([{ path: "gga.Numbered", value: [map({ STR: 3 }), map({ STR: 2 })], list: true }]);
    assert.equal(gga.Numbered[0], own);
    assert.deepEqual(gga.Numbered[1].h, { STR: 2 });
});

test("writes that stand or fall as one leave nothing behind where there was nothing", (t) => {
    t.after(() => ["Longer", "Keyed", "Stuck"].forEach((key) => delete gga[key]));
    Object.assign(gga, { Longer: ["a"], Keyed: map({ a: 1 }) });
    // The game keeps its own value here.
    Object.defineProperty(gga, "Stuck", { get: () => 1, set() {}, configurable: true });
    const paths = ["Longer[0]", "Longer[1]", "Longer[2]", "Keyed.h.b", "Stuck"];
    const { ok } = writePaths(paths.map((path) => ({ path: `gga.${path}`, value: 2, together: true })));
    assert.equal(ok, false);
    assert.deepEqual([gga.Longer, Object.keys(gga.Keyed.h)], [["a"], ["a"]]);
});
