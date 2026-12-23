/**
 * Town shops: switched-on items are bought into the storage chest with chest coins, cheapest first, from whatever
 * map the character is in (like the chest, the shops need no visit).
 *
 * Shop i sells cList.ShopNames[i] in the town map cList.ShopLocations[i]; maps 0-49 are W1, 50-99 W2, ...
 * A shop in a world the account hasn't reached is locked and buys nothing.
 * Settings: cheatConfig.automation.shops, one { id: "shop:item", on, stopAt } per item; stopAt counts what the
 * chest holds.
 */

import { logDone } from "../../core/automations.js";
import { cList, events, gga, itemDefs } from "../../core/globals.js";
import { cheatConfig, cheatState } from "../../core/state.js";
import { buyCheapestFirst, countOn, inMap } from "./engine.js";

let bought = 0; // items bought since the automation turned on

const worldOf = (shop) => Math.floor(Number(cList.ShopLocations[shop]) / 50) + 1;
// The game's world map: world w is reached once the town portal of the world before it is open, map 50 * (w - 2)
// portal 0 (W2 checks map 0, W7 map 250). Its portals call one open below 1 kill left.
const reached = (world) => world === 1 || Number(gga.KillsLeft2Advance[50 * (world - 2)][0]) < 1;

/** Every shop with today's stock, for the Shops tab. */
export function getAutomationShops() {
    return cList.ShopNames.map((items, shop) => {
        const world = worldOf(shop);
        return {
            shop,
            world,
            locked: !reached(world),
            town: cList.MapDispName[Number(cList.ShopLocations[shop])],
            items: items.map((item, slot) => ({
                item,
                name: itemDefs[item].h.displayName,
                stock: gga.ShopStock[shop][slot],
            })),
        };
    });
}

export const startShops = () => {
    bought = 0;
};

/**
 * One tick: buy what qualifies, paying with chest coins and delivering into the chest.
 * The shop's own buy (ShopTap) only fills the inventory, so each buy mirrors its Money/ShopStock changes and hands
 * the items to GiveItem with the chest flag, the way the refinery and printer do. It skips the extras ShopTap
 * counts (the Golden Dubloon task, a quest step, an achievement).
 */
export function runShops() {
    if (inMap()) buyCheapestFirst(shopItems, () => gga.MoneyBANK);
}

export function shopsWaiting() {
    if (!cheatConfig.automation.shops.some((entry) => entry.on)) return "No shop item is switched on";
    return inMap() ? null : "Waiting for a character to be in game";
}

export const shopsPicks = () => {
    const ids = cList.ShopNames.flatMap((items, shop) => items.map((item) => `${shop}:${item}`));
    return [countOn("item", ids, cheatConfig.automation.shops)];
};

export function shopsStatus() {
    const wait = shopsWaiting();
    if (wait) return wait;
    const on = cheatConfig.automation.shops.filter((entry) => entry.on).length;
    const items = on === 1 ? "1 item" : `${on} items`;
    return bought ? `Buying ${items}; ${bought} bought since it started` : `Buying ${items}`;
}

function shopItems() {
    const chest = readChest();

    return cheatConfig.automation.shops.flatMap(({ id, on, stopAt }) => {
        if (!on) return [];
        const [shop, item] = id.split(":");
        const slot = cList.ShopNames[shop]?.indexOf(item) ?? -1;
        const stock = gga.ShopStock[shop]?.[slot];
        if (!(stock > 0)) return [];
        if (!reached(worldOf(shop))) return [];

        const price = events(12)._customBlock_RunCodeOfTypeXforThingY("BuyPrice", item);
        // Stop-at counts what the chest already holds.
        const held = chest.held.get(item)?.total ?? 0;
        let amount = Math.min(stock, (stopAt ?? Infinity) - held, chestRoom(item, chest));
        if (price > 0) amount = Math.min(amount, Math.floor(gga.MoneyBANK / price));
        // Whole items only: a stop-at typed into config.custom.js can carry a fraction.
        amount = Math.floor(amount);
        if (!(amount > 0)) return [];

        return [
            {
                cost: price,
                buy: () => {
                    gga.MoneyBANK -= amount * price;
                    gga.ShopStock[shop][slot] -= amount;
                    giveToChest(item, amount);
                    bought += amount;
                    logDone("Bought", itemDefs[item].h.displayName, { count: amount, many: "items" });
                },
            },
        ];
    });
}

const stackable = (item) => itemDefs[item].h.typeGen[0] !== "a";

/** The chest in one walk: its blank slots, and of each item the total and the amount in its first stack. */
function readChest() {
    const held = new Map();
    let blanks = 0;
    gga.ChestOrder.slice(0, gga.ChestSlotsOwned).forEach((name, index) => {
        if (name === "Blank") blanks++;
        const amount = Number(gga.ChestQuantity[index]);
        const seen = held.get(name);
        if (seen) seen.total += amount;
        else held.set(name, { total: amount, first: amount });
    });
    return { blanks, held };
}

/**
 * How many of an item the storage chest can take now. GiveItem silently drops whatever does not fit, so buys stay
 * within this. A stack merges into the first matching stack (up to 2e9 unless storagecap lifts it) or takes one blank
 * slot; equipment, bags and stamps hold one per slot.
 */
export function chestRoom(item, { blanks, held } = readChest()) {
    if (!stackable(item)) return blanks;
    if (!held.has(item)) return blanks ? Infinity : 0;
    return cheatState.wide.storagecap ? Infinity : 2e9 - held.get(item).first;
}

/** Hand items to the chest, the way the refinery and printer do; "nocap" would merge equipment, so it gets the capped flag. */
export function giveToChest(item, amount) {
    gga.DummyText2 = stackable(item) ? "YESputInChest8910nocap" : "YESputInChest8910";
    gga.DummyText2 = "" + events(124)._customBlock_GiveItem(item, amount);
}
