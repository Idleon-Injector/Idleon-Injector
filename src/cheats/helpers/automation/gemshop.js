/**
 * Gem shop: switched-on daily and weekly items are bought with gems, each up to its amount per day or week, without
 * opening the shop. Items go into the storage chest; the other rows do what the shop's own buy does.
 *
 * The shop's buy (its Buy click, then _customEvent_MakePurchase) belongs to the shop scene, so each buy mirrors its
 * writes: the row's effect, GemsOwned = floor(GemsOwned − cost), GemItemsPurchased[i] += 1, the gemshopCloudsave flag
 * where the game sets it, then the "GemsSpent_<icon>" analytics event. Cost and limit come from cList.MTXinfo the way the
 * shop reads them, so "wide mtx" makes buys free by itself; the limit never goes past the game's own (MAX below), even
 * with "wide gembuylimit". The shop's local save (_customEvent_SaveGameLocalxD) is a shop-scene method and isn't
 * called; the flag makes the game cloud save at the next scene change, and its regular saves keep the buys.
 *
 * Settings: cheatConfig.automation.gemshop, one { id: "2_HOUR_LANTERN", on, stopAt } per item; stopAt is how many to
 * buy per day (or week); none means the game's limit.
 */

import { logDone } from "../../core/automations.js";
import { bEngine, cList, events, firebase, gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { buyCheapestFirst, countOn, inMap } from "./engine.js";
import { chestRoom, giveToChest } from "./shops.js";

const random = (list) => list[Math.floor(Math.random() * list.length)];

/** A candy row's roll, as MakePurchase makes it: randomInt(0, 99) below each cut gives that candy. */
const candy = (cuts) => ({
    items: cuts.map(([, item]) => item),
    roll: () => {
        const n = Math.floor(Math.random() * 100);
        return cuts.find(([below]) => n < below)[1];
    },
});

// Pristine charms the player has: equipped or owned (Ninja[107]), or in the sneaking inventory (Ninja[60..98]).
const pristineOwned = () => {
    const owned = [...gga.Ninja[107]];
    for (let slot = 60; slot < 99; slot++) {
        const name = String(gga.Ninja[slot][0]);
        if (name.startsWith("NjTrP")) owned[Number(name.slice(5))] = 1;
    }
    return owned;
};

/**
 * Rows that don't only hand over their item. `give` returns the buy's effect, or nothing when the game would refuse
 * the buy (the button's per-item rules) or its random pick couldn't land; then nothing is paid. `save` is true where
 * MakePurchase sets gemshopCloudsave.
 */
const SPECIAL = {
    OPAL: {
        // The 4 a day is OLA[317]; the shop refuses at 4.
        give: () => () => (gga.OptionsListAccount[317] = Math.round(Number(gga.OptionsListAccount[317]) + 1)),
    },
    "BABY'S_FIRST_LOLLY": candy([
        [34, "Timecandy1"],
        [67, "Timecandy2"],
        [100, "Timecandy3"],
    ]),
    KID_IN_A_CANDY_STORE: candy([
        [50, "Timecandy2"],
        [75, "Timecandy3"],
        [93, "Timecandy4"],
        [100, "Timecandy5"],
    ]),
    ABSOLUTE_SUGAR_MANIAC: candy([
        [33, "Timecandy3"],
        [73, "Timecandy4"],
        [95, "Timecandy5"],
        [100, "Timecandy6"],
    ]),
    MIRACLE_CHEST: {
        // AddChest drops a Miracle Chest when the loot pile is full of them; the shop doesn't check, this does.
        give: () => {
            const max = events(579)._customBlock_Sailing("MaxChests", 0, 0);
            const chests = gga.SailChests;
            const room = chests.length < max - 2 || chests.slice(0, max - 1).some((chest) => Number(chest[3]) < 5);
            return room && (() => events(579)._customBlock_AddChest(0, 0, -113));
        },
    },
    PRISTINE_CHARM: {
        save: true,
        give: () => {
            const owned = pristineOwned();
            // As the shop: a charm is not owned where its entry is 0.
            const choices = Object.keys(gga.CustomMaps.h.NjEQ.h)
                .filter((key) => key.startsWith("NjTrP"))
                .map((key) => Number(key.slice(5)))
                .filter((charm) => Number(owned[charm]) === 0);
            let free = -1;
            for (let slot = 60; slot < 99 && free < 0; slot++) if (gga.Ninja[slot][0] === "Blank") free = slot;
            if (!choices.length || free < 0) return null;
            return () => {
                gga.Ninja[free][0] = "NjTrP" + random(choices);
                gga.Ninja[free][1] = 0;
            };
        },
    },
    LIFE_REFILL: {
        give: () => Number(gga.Summon[3][0]) < 3 && (() => (gga.Summon[3][0] = Number(gga.Summon[3][0]) + 1)),
    },
    CONSOLE_CHIP: {
        save: true,
        give: () => () => {
            const chip = Math.floor(Math.random() * 22);
            gga.Lab[15][chip] = Math.round(Math.max(0, Number(gga.Lab[15][chip])) + 1);
        },
    },
    MAINFRAME_JEWEL: {
        save: true,
        // The shop re-rolls until it finds a jewel not owned, forever when all 18 are; this picks among those left.
        give: () => {
            const left = [...Array(18).keys()].filter((jewel) => Number(gga.Lab[14][jewel]) !== 1);
            return left.length > 0 && (() => (gga.Lab[14][random(left)] = 1));
        },
    },
    ANCIENT_ARTIFACT: {
        save: true,
        // The shop refuses without an artifact at normal tier (1), then re-rolls until it finds one.
        give: () => {
            const normal = [...Array(30).keys()].filter((artifact) => Number(gga.Sailing[3][artifact]) === 1);
            return normal.length > 0 && (() => (gga.Sailing[3][random(normal)] = 2));
        },
    },
};

/**
 * The 21 rows: position in MTXinfo [tab, page, row], and the game's limit per day or week (MTXinfo column 5 without
 * "wide gembuylimit"). Opal's daily limit is 4 (OLA[317]); its 60 is in total.
 */
const DAILY = [
    ["2_HOUR_LANTERN", 0, 0, 0, 8],
    ["OPAL", 0, 0, 5, 60],
    ["BOTTLED_WIND", 0, 1, 0, 4],
    ["GAMING_FERTILIZER", 0, 1, 1, 2],
    ["SAND_OF_TIME", 0, 1, 2, 6],
    ["COMPOST_BAG", 0, 1, 3, 2],
    ["SUMMONER_STONE", 0, 1, 4, 9],
    ["STAMINA_BATTERY", 0, 1, 5, 1],
    ["JUST_ONE,_PLEASE", 1, 0, 0, 4],
    ["BABY'S_FIRST_LOLLY", 1, 0, 1, 4],
    ["KID_IN_A_CANDY_STORE", 1, 0, 2, 4],
    ["ABSOLUTE_SUGAR_MANIAC", 1, 0, 3, 4],
    ["MIRACLE_CHEST", 2, 3, 0, 10],
    ["PRISTINE_CHARM", 2, 4, 1, 2],
    ["LIFE_REFILL", 2, 4, 5, 15],
];
const WEEKLY = [
    ["REGULAR_TALENT_RESET", 1, 2, 2, 10],
    ["STAR_TALENT_RESET", 1, 2, 3, 3],
    ["PANDORAS_OFFICE_BOX", 1, 2, 5, 1],
    ["CONSOLE_CHIP", 2, 2, 2, 7],
    ["MAINFRAME_JEWEL", 2, 2, 3, 2],
    ["ANCIENT_ARTIFACT", 2, 3, 3, 2],
];
const ROWS = [...DAILY.map((row) => [...row, "day"]), ...WEEKLY.map((row) => [...row, "week"])];

let bought = 0; // items bought since the last daily reset
let restock = null; // the daily reset timer last seen; it jumps up when the reset ran

/** Each row as the shop has it now: undefined when the game's row at that place isn't this item any more. */
function readRow([id, tab, page, slot, max, period]) {
    const mtx = cList.MTXinfo[tab]?.[page]?.[slot];
    if (mtx?.[1] !== id) return undefined;
    const counter = Number(mtx[4]);
    const purchased = Number(gga.GemItemsPurchased[counter]);
    const limit = Math.min(max, Number(mtx[5]));
    // The shop's tab and page clicks: tab 0 needs KillsLeft2Advance[150][0] below 1, tab 2's page p [50 * p].
    const gate = tab === 0 ? 150 : tab === 2 ? 50 * page : 0;
    const locked = gate > 0 && !(Number(gga.KillsLeft2Advance[gate][0]) < 1);
    const cost = Math.round(purchased * Number(mtx[7]) + Number(mtx[3]));
    const row = { id, name: mtx[1], period, bought: purchased, limit, cost, locked };
    // Opal: 4 a day, and never past its 60 in total.
    if (id === "OPAL") {
        row.bought = Number(gga.OptionsListAccount[317]);
        row.limit = Math.min(4, row.bought + Math.max(0, limit - purchased));
    }
    return { row, icon: mtx[0], qty: Number(mtx[6]), counter };
}

/** What the Gem shop page shows: the gems, and each row with today's (or this week's) buys out of the limit. */
export function getAutomationGemShop() {
    return {
        gems: gga.GemsOwned,
        items: ROWS.map(readRow)
            .filter(Boolean)
            .map(({ row }) => row),
    };
}

export const startGemShop = () => {
    bought = 0;
};

/** The scene is the current map, not the gem shop, character select or a tutorial. */
const inGame = () => inMap() && !bEngine.scene.name.includes("Tutorial");

/** A daily reset is due but hasn't run (ShopRestock at 0 or below), or the weekly one (OLA[39] below 0). */
const resetDue = () => Number(gga.TimeAway.h.ShopRestock) <= 0 || Number(gga.OptionsListAccount[39]) < 0;

export function runGemShop() {
    const now = Number(gga.TimeAway.h.ShopRestock);
    if (restock !== null && now > restock) bought = 0;
    restock = now;
    if (inGame() && !resetDue()) buyCheapestFirst(gemShopItems, () => gga.GemsOwned);
}

export function gemShopWaiting() {
    if (!cheatConfig.automation.gemshop.some((entry) => entry.on)) return "No gem shop item is switched on";
    if (bEngine.scene.name === "GemShop") return "Waiting for the gem shop to close";
    return inGame() ? null : "Waiting for a character to be in game";
}

export const gemShopPicks = () => {
    const ids = ROWS.filter(readRow).map(([id]) => id);
    return [countOn("item", ids, cheatConfig.automation.gemshop)];
};

export function gemShopStatus() {
    const wait = gemShopWaiting();
    if (wait) return wait;
    const on = cheatConfig.automation.gemshop.filter((entry) => entry.on).length;
    const items = on === 1 ? "1 item" : `${on} items`;
    return bought ? `Buying ${items}; ${bought} bought today` : `Buying ${items}`;
}

/** The effect of one buy, or nothing when it can't land now. */
function effect(id, icon, qty) {
    const special = SPECIAL[id];
    if (special?.give) return special.give();
    const item = special ? special.roll() : icon;
    // Every item a random row can give must fit, so a full chest never decides the roll.
    const fits = (special?.items ?? [item]).every((name) => chestRoom(name) >= qty);
    return fits && (() => giveToChest(item, qty));
}

function gemShopItems() {
    return cheatConfig.automation.gemshop.flatMap(({ id, on, stopAt }) => {
        const entry = on && ROWS.find((candidate) => candidate[0] === id);
        const read = entry && readRow(entry);
        if (!read || read.row.locked) return [];
        const { row, icon, qty, counter } = read;
        // Whole items only: an amount typed into config.custom.js can carry a fraction.
        if (row.bought >= Math.floor(Math.min(stopAt ?? Infinity, row.limit))) return [];
        const give = effect(id, icon, qty);
        if (!give) return [];

        return [
            {
                cost: row.cost,
                buy: () => {
                    // The shop's Buy and MakePurchase writes. The item comes first and the analytics event last, so a
                    // call that throws never leaves gems paid and the counter raised without the item.
                    give();
                    gga.GemsOwned = Math.floor(gga.GemsOwned - row.cost);
                    gga.GemItemsPurchased[counter] = Number(gga.GemItemsPurchased[counter]) + 1;
                    if (qty > 0 || SPECIAL[id]?.save) gga.gemshopCloudsave = 1;
                    bought++;
                    logDone("Bought", row.name, { many: "items" });
                    firebase.analyticsEvent("GemsSpent_" + icon);
                },
            },
        ];
    });
}
