// Un-buy cleans up after itself. Lumi: players buy all three starter packs, un-buy two so the account doesn't look
// odd, and expect slots that work. The game works the chest and inventory sizes out again at the next load from the
// received marks, but leaves the slots past them as they are: the chest shows emptied ones as open and takes nothing
// in them, and an inventory writes "LockedInvSpace" over everything past its size when it opens, items included
// (seen on the test account, 2026-12-01). So unbuyBundle moves the items in, locks the empty slots, and says what
// can't move.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { createFakeGame } from "./page-shots/fake-game.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
// The game's live bonuses: the starter packs add 22 and 27 chest slots, and 15 and 19 to every inventory.
const received = (code) => (Number(fixture.gga.BundlesReceived.h[code]) === 1 ? 1 : 0);
fixture.computed._customBlock_Thingies = {
    ExtraStorage: () => 22 * received("bon_x") + 27 * received("bon_y"),
    ExtraInventory: () => 15 * received("bon_x") + 19 * received("bon_y"),
};
const game = await createFakeGame(fixture);
const gga = game.gga;
const { bEngine, gameContext } = await importRepo("src/cheats/core/globals.js");
const { getBundleCatalog, unbuyBundle } = await importRepo("src/cheats/helpers/bundles.js");

const LOCKED = "LockedInvSpace";
const KEYS = [
    "BundlesReceived", "InvStorageUsed", "TowerInfo", "GemItemsPurchased", "ChestOrder", "ChestQuantity", "ChestMap",
    "ChestSlotsOwned", "InventoryOrder", "ItemQuantity", "ItemMap", "InvBagsUsed", "InventorySlotsOwned", "UserInfo",
    "GetPlayersUsernames", "PlayerDATABASE",
]; // prettier-ignore
const map = (stats = {}) => ({ h: { ...stats } });
// `length` slots: the items given by slot, the first `open` slots empty, the rest locked.
const slots = (length, open, items = {}) => {
    const order = Array.from({ length }, (_, slot) => items[slot]?.[0] ?? (slot < open ? "Blank" : LOCKED));
    const quantity = order.map((_, slot) => items[slot]?.[1] ?? 0);
    const maps = order.map((_, slot) => map(items[slot]?.[2]));
    return { order, quantity, maps };
};
const inventory = (open, items) => {
    const { order, quantity, maps } = slots(112, open, items);
    return { InventoryOrder: order, ItemQuantity: quantity, ItemMap: maps, InvBagsUsed: map({ 0: 10 }) };
};

/**
 * A small account: both outfit starter packs bought and loaded. The chest is 54 + 22 + 27 = 103 slots (81 without
 * Balloonfish, 54 without both); each inventory 16 + 10 bags + 15 + 19 = 60 (45, 26). `fill` gives items by slot.
 */
function account({ chest = {}, me = {}, other = {}, packs = { bon_x: 1, bon_y: 1 } } = {}) {
    const saved = KEYS.map((key) => [key, gga[key]]);
    const chestSlots = slots(120, 103, chest);
    Object.assign(gga, {
        BundlesReceived: map(packs),
        InvStorageUsed: map(),
        TowerInfo: [0, 0, 0, 0, 0],
        GemItemsPurchased: Array(110).fill(0),
        ChestOrder: chestSlots.order,
        ChestQuantity: chestSlots.quantity,
        ChestMap: chestSlots.maps,
        ChestSlotsOwned: 103,
        InventorySlotsOwned: 60,
        UserInfo: ["Me"],
        GetPlayersUsernames: ["Me", "Other"],
        ...inventory(60, me),
    });
    gga.PlayerDATABASE = map({ Me: map(inventory(60)), Other: map(inventory(60, other)) });
    return () => {
        for (const [key, value] of saved) value === undefined ? delete gga[key] : (gga[key] = value);
    };
}
const other = () => gga.PlayerDATABASE.h.Other.h;
const full = (from, to, name = "Stone") =>
    Object.fromEntries([...Array(to - from).keys()].map((n) => [from + n, [name, 1]]));

test("unbuy: the empty slots a pack gave are locked again, as if it was never bought", () => {
    const restore = account();
    try {
        assert.deepEqual(unbuyBundle("bon_x"), { waiting: 0 });
        assert.equal(gga.BundlesReceived.h.bon_x, 0);
        assert.deepEqual(gga.ChestOrder.slice(81, 103), Array(22).fill(LOCKED), "the chest's 22 slots");
        assert.equal(gga.ChestOrder[80], "Blank", "the chest's own stay open");
        assert.deepEqual(gga.InventoryOrder.slice(45, 60), Array(15).fill(LOCKED), "the inventory in play's 15");
        assert.deepEqual(other().InventoryOrder.slice(45, 60), Array(15).fill(LOCKED), "and another character's");
        assert.equal(gga.ChestSlotsOwned, 81, "this session takes nothing in them either");
        assert.equal(gga.InventorySlotsOwned, 45);
    } finally {
        restore();
    }
});

test("unbuy: items in those slots move into free slots inside the new size, with their stats", () => {
    const restore = account({
        chest: { 90: ["Copper", 9, { Power: 3 }] },
        me: { 50: ["Copper", 5], ...full(0, 40) },
        other: { 55: ["Iron", 7, { Power: 8 }] },
    });
    try {
        assert.deepEqual(unbuyBundle("bon_x"), { waiting: 0 });
        assert.deepEqual([gga.ChestOrder[0], gga.ChestQuantity[0], gga.ChestMap[0].h], ["Copper", 9, { Power: 3 }]);
        assert.equal(gga.ChestOrder[90], LOCKED, "the slot it left is locked");
        assert.equal(gga.ChestQuantity[90], 0);
        assert.deepEqual(
            [gga.InventoryOrder[40], gga.ItemQuantity[40]],
            ["Copper", 5],
            "the first free slot of its own"
        );
        assert.deepEqual(
            [other().InventoryOrder[0], other().ItemQuantity[0], other().ItemMap[0].h],
            ["Iron", 7, { Power: 8 }]
        );
        assert.equal(other().InventoryOrder[55], LOCKED, "another character's too");
    } finally {
        restore();
    }
});

test("unbuy: an inventory without room sends its items to the chest", () => {
    const restore = account({ other: { ...full(0, 45), 50: ["Iron", 7] } });
    try {
        unbuyBundle("bon_x");
        assert.deepEqual([gga.ChestOrder[0], gga.ChestQuantity[0]], ["Iron", 7]);
        assert.equal(other().InventoryOrder[50], LOCKED);
    } finally {
        restore();
    }
});

test("unbuy: chest items without room wait in their slots, and the pack says how many", () => {
    const restore = account({ chest: { ...full(0, 81), 85: ["Copper", 9], 99: ["Iron", 2] } });
    try {
        assert.deepEqual(unbuyBundle("bon_x"), { waiting: 2 });
        assert.deepEqual([gga.ChestOrder[85], gga.ChestOrder[99]], ["Copper", "Iron"], "kept, still saved");
        assert.equal(gga.ChestOrder[86], LOCKED, "the empty ones around them are locked");
        assert.equal(getBundleCatalog().find(({ code }) => code === "bon_x").waiting, 2, "the catalog says so too");
        assert.equal(getBundleCatalog().find(({ code }) => code === "bon_w").waiting, 0, "a pack without chest slots");
    } finally {
        restore();
    }
});

test("unbuy: when an inventory's items fit nowhere, nothing changes and it says why", () => {
    // The game would delete them when that inventory opens.
    const restore = account({ chest: full(0, 81), other: { ...full(0, 45), 50: ["Iron", 7], 51: ["Iron", 1] } });
    const before = JSON.stringify([gga.ChestOrder, other().InventoryOrder]);
    try {
        assert.throws(() => unbuyBundle("bon_x"), { message: "Needs room for 2 items first." });
        assert.equal(gga.BundlesReceived.h.bon_x, 1, "still bought");
        assert.equal(JSON.stringify([gga.ChestOrder, other().InventoryOrder]), before);
    } finally {
        restore();
    }
});

test("unbuy: both outfit packs, one after the other, leave the account as before either", () => {
    const restore = account({ me: { 30: ["Copper", 5] }, other: { 58: ["Iron", 7] } });
    try {
        unbuyBundle("bon_x");
        unbuyBundle("bon_y");
        assert.deepEqual(gga.ChestOrder.slice(54, 103), Array(49).fill(LOCKED), "54 chest slots, as never bought");
        assert.deepEqual(gga.InventoryOrder.slice(26, 112), Array(86).fill(LOCKED));
        assert.deepEqual([gga.InventoryOrder[0], other().InventoryOrder[0]], ["Copper", "Iron"]);
        assert.deepEqual([gga.ChestSlotsOwned, gga.InventorySlotsOwned], [54, 26]);
    } finally {
        restore();
    }
});

test("unbuy: a pack that gives no slots only loses its mark", () => {
    const restore = account({ packs: { bon_x: 1, bun_a: 1 }, chest: { 110: ["Copper", 1] } });
    const before = JSON.stringify([gga.ChestOrder, gga.InventoryOrder, other().InventoryOrder]);
    try {
        assert.deepEqual(unbuyBundle("bun_a"), { waiting: 0 });
        assert.equal(gga.BundlesReceived.h.bun_a, 0);
        assert.equal(JSON.stringify([gga.ChestOrder, gga.InventoryOrder, other().InventoryOrder]), before);
        assert.throws(() => unbuyBundle("bun_a"), { message: "Not bought." });
    } finally {
        restore();
    }
});

test("unbuy: a pack that gives slots needs a character in play; one that doesn't, doesn't", () => {
    const restore = account({ packs: { bon_x: 1, bun_a: 1 } });
    const scene = bEngine.scene.name;
    bEngine.scene.name = "PlayerSelect"; // character select: the inventory in play isn't loaded yet
    try {
        assert.throws(() => unbuyBundle("bon_x"), { message: "No character in play." });
        assert.equal(gga.BundlesReceived.h.bon_x, 1, "still bought");
        assert.deepEqual(unbuyBundle("bun_a"), { waiting: 0 });
    } finally {
        bEngine.scene.name = scene;
        restore();
    }
});

test("unbuy: a pack bought since the last load (its slots never shown) changes nothing but its mark", () => {
    // Buy, then un-buy right away: the game hasn't grown the chest or the inventories yet.
    const restore = account();
    gga.ChestSlotsOwned = 54;
    gga.InventorySlotsOwned = 26;
    for (const order of [gga.ChestOrder]) order.fill(LOCKED, 54);
    gga.InventoryOrder.fill(LOCKED, 26);
    const before = JSON.stringify([gga.ChestOrder, gga.InventoryOrder]);
    try {
        unbuyBundle("bon_x");
        assert.equal(JSON.stringify([gga.ChestOrder, gga.InventoryOrder]), before);
        assert.deepEqual([gga.ChestSlotsOwned, gga.InventorySlotsOwned], [54, 26], "nothing grows");
    } finally {
        restore();
    }
});

test("unbuy: the cheat says what happened", async () => {
    await importRepo("src/cheats/cheats/standalone.js");
    const { runCheat } = await importRepo("src/cheats/core/registration.js");
    const restore = account({ chest: { ...full(0, 81), 85: ["Copper", 9] } });
    try {
        assert.deepEqual(runCheat("unbuy bon_x", {}), {
            ok: true,
            message: "bon_x un-bought. 1 item waits in its slots.",
        });
        // The chest is 54 slots then: the 27 in its slots 54 to 80 wait in Bubba's.
        assert.deepEqual(runCheat("unbuy bon_y", {}), {
            ok: true,
            message: "bon_y un-bought. 27 items wait in its slots.",
        });
        assert.deepEqual(runCheat("unbuy bon_y", {}), { ok: false, message: "Not bought." });
    } finally {
        restore();
    }
    const plain = account();
    try {
        assert.deepEqual(runCheat("unbuy bon_x", {}), { ok: true, message: "bon_x un-bought." });
    } finally {
        plain();
    }
});

// CodeRabbit on #358: a failure after the mark comes off, before anything moved, puts it back.
test("unbuy: a failure while it works the new sizes out leaves the pack bought", () => {
    const restore = account();
    const sizes = fixture.computed._customBlock_Thingies.ExtraStorage;
    fixture.computed._customBlock_Thingies.ExtraStorage = () => {
        if (!received("bon_x")) throw new Error("the game broke");
        return sizes();
    };
    try {
        assert.throws(() => unbuyBundle("bon_x"), { message: "the game broke" });
        assert.equal(gga.BundlesReceived.h.bon_x, 1, "still bought, so it can be tried again");
    } finally {
        fixture.computed._customBlock_Thingies.ExtraStorage = sizes;
        restore();
    }
});

// A pack switched off and on again hands nothing out twice. unbuyBundle leaves a 0 where one never received has no mark
// (seen in the test account's save, 2026-12-23: 32 packs, "bon_y": 0, and none of the others in it).
test("buy: a pack un-bought before comes back without its items, one never received is bought", async () => {
    await importRepo("src/cheats/cheats/standalone.js");
    const { runCheat } = await importRepo("src/cheats/core/registration.js");
    const restore = account({ packs: { bun_b: 1 }, me: full(0, 60) });
    const sent = [];
    game.firebase.addToMessageQueue = (...message) => sent.push(message);
    const pack = (code) => getBundleCatalog().find((bundle) => bundle.code === code);
    try {
        assert.deepEqual([pack("bun_b").returns, pack("bun_a").returns, pack("bun_b").slots], [false, false, 3]);
        unbuyBundle("bun_b");
        assert.deepEqual([pack("bun_b").owned, pack("bun_b").returns, pack("bun_b").slots], [0, true, 0]);
        assert.deepEqual(
            runCheat("buy bun_b", {}),
            { ok: true, message: "bun_b is back. Its items were given before." },
            "though the inventory is full"
        );
        assert.equal(gga.BundlesReceived.h.bun_b, 1);
        assert.deepEqual(sent, [], "the game isn't asked for its items again");
        assert.equal(runCheat("buy bun_i", {}).ok, true);
        assert.deepEqual(sent, [["SERVER_CODE", "SERVER_ITEM_BUNDLE", "bun_i"]]);
    } finally {
        delete game.firebase.addToMessageQueue;
        restore();
    }
});

test("unbuy: a pack paid for stays, as the game would hand its items out again at the next start", () => {
    const restore = account({ packs: { bun_a: 1, bun_b: 1 } });
    fixture.server = { bun_a: 1 };
    try {
        assert.deepEqual(
            getBundleCatalog()
                .filter(({ locked }) => locked)
                .map(({ code, locked }) => [code, locked]),
            [["bun_a", "Paid for. The game would hand its items out again."]]
        );
        assert.throws(() => unbuyBundle("bun_a"), {
            message: "Paid for. The game would hand its items out again.",
        });
        assert.equal(gga.BundlesReceived.h.bun_a, 1);
        unbuyBundle("bun_b");
        assert.equal(gga.BundlesReceived.h.bun_b, 0);
    } finally {
        delete fixture.server;
        restore();
    }
});

// Review of #693: the server's answer is from the last load, so it doesn't know a pack paid for since.
test("unbuy: a pack the game got since the load stays, as it may be paid for", async () => {
    await importRepo("src/cheats/cheats/standalone.js");
    const { runCheat } = await importRepo("src/cheats/core/registration.js");
    const SINCE = "New since the game started, so it may be paid for. Restart the game first.";
    const restore = account({ packs: { bun_a: 1, bun_b: 1 } });
    fixture.loaded = { BundlesReceived: map({ bun_a: 1, bun_c: 0 }) };
    game.firebase.addToMessageQueue = () => {};
    const locked = (code) => getBundleCatalog().find((bundle) => bundle.code === code).locked;
    try {
        assert.equal(locked("bun_b"), SINCE);
        assert.throws(() => unbuyBundle("bun_b"), { message: SINCE });
        assert.equal(gga.BundlesReceived.h.bun_b, 1);

        // The menu's own packs are known to be free: sent by it, or put back by it.
        assert.equal(runCheat("buy bun_d", {}).ok, true);
        gga.BundlesReceived.h.bun_d = 1;
        assert.equal(locked("bun_d"), "");
        unbuyBundle("bun_d");
        unbuyBundle("bun_a");
        assert.equal(runCheat("buy bun_a", {}).ok, true);
        assert.equal(locked("bun_a"), "", "put back by the menu");

        // A starter pack brings bun_i's mark with it.
        gga.EquipmentOrder[0][15] = "Blank";
        assert.equal(runCheat("buy bon_x", {}).ok, true);
        gga.BundlesReceived.h.bun_i = 1;
        assert.equal(locked("bun_i"), "");

        // Un-bought here, then marked by the game: bought in the gem shop since.
        unbuyBundle("bun_a");
        gga.BundlesReceived.h.bun_a = 1;
        gga.BundlesReceived.h.bun_d = 1;
        assert.deepEqual([locked("bun_a"), locked("bun_d")], [SINCE, SINCE]);
    } finally {
        delete fixture.loaded;
        delete game.firebase.addToMessageQueue;
        restore();
    }
});

test("unbuy: without the server's save every pack stays, as nothing says which were paid for", () => {
    const restore = account({ packs: { bun_a: 1 } });
    try {
        for (const status of [0, 2, 3]) {
            fixture.loadStatus = status;
            const message = "The game didn't load its server save. Restart the game first.";
            assert.throws(() => unbuyBundle("bun_a"), { message });
            const catalog = getBundleCatalog();
            assert.equal(catalog.find(({ code }) => code === "bun_a").locked, message);
            assert.equal(catalog.find(({ code }) => code === "bun_b").locked, "", "one not owned can be bought");
        }
        assert.equal(gga.BundlesReceived.h.bun_a, 1);
    } finally {
        delete fixture.loadStatus;
        restore();
    }
});

test("catalog: a pack from a newer game is marked, and so are the packs that put an outfit on", () => {
    const messages = gameContext["scripts.CustomMapsREAL"].GemPopupBundleMessages().h;
    messages.bzz_z = "New";
    const pack = (code) => getBundleCatalog().find((bundle) => bundle.code === code);
    try {
        assert.deepEqual([pack("bzz_z").unknown, pack("bun_a").unknown], [true, false]);
        assert.deepEqual([pack("bon_w").outfit, pack("bon_x").outfit, pack("bun_a").outfit], [false, true, false]);
    } finally {
        delete messages.bzz_z;
    }
});

// Seen in the game: Lava Supporter Pack with a full inventory never came, and the page couldn't say why.
test("catalog: every pack that gives items needs a slot for each of them", () => {
    const short = getBundleCatalog()
        .filter(({ slots, items, outfit }) => !outfit && slots < items.length) // a starter pack's go on the character
        .map(({ code, slots, items }) => [code, slots, items.length]);
    assert.deepEqual(short, []);
});

test("buy: Lava Supporter Pack asks for its slots before it is sent", async () => {
    await importRepo("src/cheats/cheats/standalone.js");
    const { runCheat } = await importRepo("src/cheats/core/registration.js");
    const restore = account({ packs: { bon_x: 1, bon_y: 1 }, me: full(0, 59) });
    try {
        assert.deepEqual(runCheat("buy bun_a", {}), { ok: false, message: "Needs 2 free inventory slots." });
    } finally {
        restore();
    }
});

test("catalog: a pack lists the items the game gives with it, and none where it gives only bonuses", () => {
    const items = (code) =>
        getBundleCatalog()
            .find((bundle) => bundle.code === code)
            .items.map(({ item, amount }) => [item, amount]);
    assert.deepEqual(items("bun_h"), [
        ["EquipmentHats69", 3],
        ["Quest64", 250],
    ]);
    assert.deepEqual(items("bun_i"), []);
    assert.deepEqual(items("ban_r"), [
        ["EquipmentNametag46", 1],
        ["Quest113", 500],
    ]);
    assert.deepEqual(items("bon_x"), [
        ["EquipmentCape14", 1],
        ["EquipmentGown5", 1],
    ]);
});

test("catalog: an item says what wearing it gives, by the game's own definition of it", () => {
    const { h } = gga.ItemDefinitionsGET;
    const had = h.EquipmentCape18;
    h.EquipmentCape18 = {
        h: {
            displayName: "Chains",
            UQ1txt: "%_CLASS_EXP_MULTI",
            UQ1val: 100,
            UQ2txt: "%_DROP_RATE_MULTI",
            UQ2val: "40",
        },
    };
    try {
        const [item] = getBundleCatalog().find(({ code }) => code === "bon_g").items;
        assert.deepEqual(item.bonuses, [
            { key: "%_CLASS_EXP_MULTI", value: 100 },
            { key: "%_DROP_RATE_MULTI", value: 40 },
        ]);
        h.EquipmentCape18 = { h: { displayName: "Chains", UQ1txt: "0", UQ1val: 0 } };
        assert.deepEqual(getBundleCatalog().find(({ code }) => code === "bon_g").items[0].bonuses, []);
    } finally {
        if (had) h.EquipmentCape18 = had;
        else delete h.EquipmentCape18;
    }
});
