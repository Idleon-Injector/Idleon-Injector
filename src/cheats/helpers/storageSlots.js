/**
 * Storage slots: what the chest and every character's inventory hold, and the inventory bags and storage chests that
 * make them bigger.
 *
 * Using one in game writes the item's slots under its ID: InvBagsUsed (a character's) or InvStorageUsed (shared), then
 * works the size out again (N.js 145, "INVENTORY_"/"STORAGE_" in the inventory's drag code). The same is done here, so a
 * switched-on bag or chest can't be told from a used one, and its slots are there at once.
 */

import { cList, events, gameContext, gga, itemDefs } from "../core/globals.js";
import { characterInPlay } from "./wardrobe/perfect.js";
import { unreleasedItems } from "./wardrobe/planner.js";

const total = (map) => Object.values(map.h).reduce((sum, value) => sum + Number(value), 0);
const pack = (code) => (Number(gga.BundlesReceived.h[code]) === 1 ? 1 : 0);
const thingies = (name) => events(579)._customBlock_Thingies(name, 0, 0);

/**
 * The chest's size as the game works it out when a character loads (N.js, game of 2026-11-21, ChestSlotsOwned). Read
 * live, not ChestSlotsOwned, which keeps the size from the last load: a pack bought since hasn't added its slots yet.
 */
export function chestSize() {
    return (
        54 +
        total(gga.InvStorageUsed) +
        2 * Number(gga.TowerInfo[4]) +
        8 * pack("bun_i") +
        16 * pack("bun_c") +
        20 * pack("bon_a") +
        9 * Number(gga.GemItemsPurchased[109]) +
        thingies("ExtraStorage") // bon_x 22, bon_y 27, with event shop and vault bonuses
    );
}

/** A character's inventory size from its bags, as the game works it out when it loads (InventorySlotsOwned). */
const inventorySize = (bags) => Math.min(112, uncappedInventory(bags));
const uncappedInventory = (bags) => 16 + thingies("ExtraInventory") + total(bags) + 5 * pack("bun_i");

// What a slot the account doesn't have holds: the game locks the chest's this way, and an inventory's when it opens.
const LOCKED = "LockedInvSpace";
export const isItem = (name) => name !== "Blank" && name !== LOCKED;

/**
 * The chest, and every character's inventory: the one in play is the game's own, the others are in PlayerDATABASE,
 * which the game's cloud save writes back for every character (InventoryOrder_N, ItemQTY_N, IMm_N).
 */
function storages() {
    const me = gga.UserInfo[0];
    const inventories = Object.keys(gga.PlayerDATABASE.h).map((name) => {
        const player = name === me ? gga : gga.PlayerDATABASE.h[name].h;
        const { InventoryOrder: order, ItemQuantity: quantity, ItemMap: map, InvBagsUsed: bags } = player;
        return { order, quantity, map, size: () => inventorySize(bags) };
    });
    const chest = { order: gga.ChestOrder, quantity: gga.ChestQuantity, map: gga.ChestMap, size: chestSize };
    return [...inventories, chest];
}

/** The slots inside `size` an item can go in: empty, or locked ones the game unlocks when the storage opens. */
const freeSlots = (storage, size) => [...Array(size).keys()].filter((slot) => !isItem(storage.order[slot]));

/**
 * Take slots away and leave the account as if it never had them. The game works the sizes out again at the next load,
 * but leaves the slots past them as they are: the chest shows those emptied by an opened chest as open, yet takes
 * nothing in them, and an inventory writes LOCKED over everything past its size when it next opens, items included.
 * So the items in those slots move into free slots inside the new size: each inventory's into its own, then into the
 * chest. An inventory's that don't fit anywhere would be lost, so then nothing changes. Every empty slot past a size is
 * locked again. All in one step of the game, which saves it the next time it saves.
 *
 * @param {() => () => void} remove - takes away what gives the slots; returns how to put it back
 * @param {{ chestWaits?: boolean }} [options] - `chestWaits`: the chest's items that don't fit stay past its size,
 *   saved, until the slots come back. Otherwise they need room too, and items that wait past its size already (a pack
 *   that isn't bought) move down with the pack's slots, so buying it again still brings them all back.
 */
export function takeSlots(remove, { chestWaits = false } = {}) {
    const all = storages();
    const before = all.map((storage) => storage.size());
    const putBack = remove();
    // Until the items move, any failure puts back what gave the slots: nothing has changed yet.
    let after, shrunk, chest, sizeOf;
    const moves = [];
    try {
        after = all.map((storage) => storage.size());
        shrunk = all.filter((storage, index) => after[index] < before[index]);
        if (!shrunk.length) return;

        chest = all[all.length - 1];
        sizeOf = (storage) => after[all.indexOf(storage)];
        const chestBefore = before[before.length - 1];
        const chestFree = freeSlots(chest, sizeOf(chest));
        let homeless = 0;
        for (const storage of shrunk) {
            const size = sizeOf(storage);
            const free = storage === chest ? chestFree : freeSlots(storage, size);
            for (let slot = size; slot < storage.order.length; slot++) {
                if (!isItem(storage.order[slot])) continue;
                if (free.length) moves.push([storage, slot, storage, free.shift()]);
                else if (storage !== chest && chestFree.length) moves.push([storage, slot, chest, chestFree.shift()]);
                else if (storage === chest && chestWaits) continue;
                else if (storage === chest && slot >= chestBefore)
                    moves.push([chest, slot, chest, slot - (chestBefore - size)]);
                else homeless++;
            }
        }
        // The items go to the character in play's inventory too; at character select it isn't loaded yet.
        characterInPlay();
        if (homeless) throw new Error(`Needs room for ${homeless} item${homeless === 1 ? "" : "s"} first.`);
    } catch (error) {
        putBack();
        throw error;
    }

    for (const [from, slot, to, free] of moves) {
        const emptyMap = to.map[free];
        to.order[free] = from.order[slot];
        to.quantity[free] = from.quantity[slot];
        to.map[free] = from.map[slot];
        from.order[slot] = "Blank";
        from.quantity[slot] = 0;
        from.map[slot] = emptyMap;
    }
    for (const storage of shrunk) {
        for (let slot = sizeOf(storage); slot < storage.order.length; slot++) {
            if (storage.order[slot] === "Blank") storage.order[slot] = LOCKED;
        }
    }
    // The sizes the game works out at the next load, so this session takes nothing into the slots either. A pack bought
    // since the last load hasn't grown them yet.
    gga.ChestSlotsOwned = Math.min(gga.ChestSlotsOwned, sizeOf(chest));
    gga.InventorySlotsOwned = Math.min(gga.InventorySlotsOwned, inventorySize(gga.InvBagsUsed));
}

/** Open the slots a used bag or chest adds, as the game does: new sizes, the slots unlocked, a chest past 480 longer. */
function openSlots() {
    gga.ChestSlotsOwned = chestSize();
    gga.InventorySlotsOwned = inventorySize(gga.InvBagsUsed);
    while (gga.ChestOrder.length < 24 * Math.ceil(gga.ChestSlotsOwned / 24)) {
        gga.ChestOrder.push(LOCKED);
        gga.ChestQuantity.push(0);
        gga.ChestMap.push(new gameContext["haxe.ds.StringMap"]());
    }
    for (const { order, quantity, size } of storages()) {
        const slots = size();
        for (let slot = 0; slot < slots; slot++) {
            if (order[slot] !== LOCKED) continue;
            order[slot] = "Blank";
            quantity[slot] = 0;
        }
    }
}

// PlayerCapacities[0] and [1] are the bags and chests on the game's Capacity screen: [ID, "1" once it's out, item].
const KINDS = { bags: 0, chests: 1 };

// Using one of these gives it to every character (N.js 145: 19<ID&&26>ID||112==ID), and at PLAY the game adds 112
// again for everyone while the first character has it. So they're on or off for all characters together.
const SHARED_BAGS = [20, 21, 22, 23, 24, 25, 112];

// The bags a task board merit gives every character while the first one has them: ID -> the merit's level
// (Tasks[2][0][0]) from which it does, each time a character loads.
const MERIT_BAGS = { 0: 1, 1: 1, 2: 2, 4: 3, 5: 4, 7: 5 };

/** Why the game would give this bag of `name`'s back after it's switched off, or null. */
function bagStays(id, name) {
    // PLAY writes the first n of 20 to 25 again, n being how many the gem shop sold.
    if (id >= 20 && id <= 25 && Number(gga.GemItemsPurchased[55]) > id - 20)
        return "Bought in the gem shop. The game adds it back.";
    const first = gga.GetPlayersUsernames[0];
    const merit = id in MERIT_BAGS && Number(gga.Tasks[2][0][0]) >= MERIT_BAGS[id];
    // The first one's live bags: in play, PlayerDATABASE holds an old copy.
    if (merit && first !== name && id in ownBags(first).h)
        return `A merit gives it to everyone while ${first} has it. Switch it off there first.`;
    return null;
}

/** A character's used bags: in play the game's own, which PlayerDATABASE can hold a second copy of. */
const bagsOf = (name) => [
    gga.PlayerDATABASE.h[name].h.InvBagsUsed.h,
    ...(name === gga.UserInfo[0] ? [gga.InvBagsUsed.h] : []),
];

/** The map the game reads a character's bags from: in play its own, else PlayerDATABASE's, which its cloud save writes. */
const ownBags = (name) => (name === gga.UserInfo[0] ? gga.InvBagsUsed : gga.PlayerDATABASE.h[name].h.InvBagsUsed);

/**
 * The character whose bags a command is for: the one named, else the one in play. A character has to be in play all
 * the same: items moved out of the slots can go to its inventory (see takeSlots).
 */
function bagOwner(name) {
    const inPlay = characterInPlay();
    if (name === undefined) return inPlay;
    if (!(name in gga.PlayerDATABASE.h)) throw new Error(`${name} isn't a character on this account.`);
    return name;
}

/** The used maps of each holder: every character's for the bags, the one shared map for the chests. */
const holdersOf = (kind) =>
    kind === "bags" ? Object.keys(gga.PlayerDATABASE.h).map(bagsOf) : [[gga.InvStorageUsed.h]];

/** The used maps an item is written in: for a bag, `owner`'s, or every character's when it's shared. */
function usedMaps(kind, id, owner) {
    if (kind === "chests") return [gga.InvStorageUsed.h];
    return (SHARED_BAGS.includes(id) ? Object.keys(gga.PlayerDATABASE.h) : [owner]).flatMap(bagsOf);
}

/** Every bag or chest the game has out, by its Capacity screen. Names only: no character needed. */
export const storageItems = (kind) =>
    cList.PlayerCapacities[KINDS[kind]]
        .filter(([, out]) => Number(out) === 1)
        .map(([, , item]) => ({
            item,
            id: Number(itemDefs[item].h.ID),
            name: itemDefs[item].h.displayName.replace(/[_|]/g, " "),
            slots: Number(itemDefs[item].h.lvReqToCraft),
        }));

/**
 * One character's bags and the shared chests, for Account > Storage. Throws at character select.
 *
 * `character` is whose bags these are: the one asked for, or the one in play when none is or it's gone. `characters`:
 * every character, in the game's order. `slots` is what it adds, or for a used one what it added (an old save can hold
 * another number). `shared`: on or off for every character together. `stays`: why it can't be switched off (the game
 * would add it back), or null. `uncapped` is the inventory's size without the game's cap, so bags past it add nothing:
 * `size` is the real one. `everyone`: every character uses every bag.
 *
 * @param {string} [asked] - the character whose bags to show
 * @returns {{
 *   character: string,
 *   characters: string[],
 *   bags: { items: Array<{ item: string, name: string, slots: number, used: boolean, shared: boolean, stays: string | null }>, size: number, uncapped: number, everyone: boolean },
 *   chests: { items: Array<{ item: string, name: string, slots: number, used: boolean }>, size: number },
 * }}
 */
export function storageStatus(asked) {
    const inPlay = characterInPlay();
    const character = asked in gga.PlayerDATABASE.h ? asked : inPlay;
    const bags = ownBags(character);
    const rows = (kind, used, more = () => ({})) =>
        storageItems(kind).map(({ id, item, name, slots }) => ({
            item,
            name,
            slots: id in used ? Number(used[id]) : slots,
            used: id in used,
            ...more(id, id in used),
        }));
    return {
        character,
        characters: gga.GetPlayersUsernames.filter((name) => name in gga.PlayerDATABASE.h),
        bags: {
            items: rows("bags", bags.h, (id, used) => ({
                shared: SHARED_BAGS.includes(id),
                stays: used ? bagStays(id, character) : null,
            })),
            size: inventorySize(bags),
            uncapped: uncappedInventory(bags),
            everyone: holdersOf("bags").every((maps) =>
                storageItems("bags").every(({ id }) => maps.every((map) => id in map))
            ),
        },
        chests: { items: rows("chests", gga.InvStorageUsed.h), size: chestSize() },
    };
}

function storageItem(kind, item) {
    const found = storageItems(kind).find((row) => row.item.toLowerCase() === item?.toLowerCase());
    if (!found) throw new Error(`No ${kind === "bags" ? "bag" : "chest"} is called ${item}.`);
    return found;
}

// What the game writes: the item's own number, as its definition holds it.
const use = (map, { id, item }) => (map[id] = itemDefs[item].h.lvReqToCraft);

/**
 * Use one bag or chest, without the item.
 *
 * @param {"bags" | "chests"} kind
 * @param {string} item - `InvBag5`, `InvStorage12`
 * @param {string} [character] - whose bag: the one in play when not given
 * @returns {string} its name
 */
export function useStorageItem(kind, item, character) {
    const owner = bagOwner(character);
    const found = storageItem(kind, item);
    const maps = usedMaps(kind, found.id, owner);
    if (maps.every((map) => found.id in map)) throw new Error("Already used.");
    for (const map of maps) if (!(found.id in map)) use(map, found);
    openSlots();
    return found.name;
}

/**
 * Use every bag on every character, or every chest. One that's used already keeps its number.
 *
 * @param {"bags" | "chests"} kind
 * @returns {number} how many weren't used yet (bags: over all characters)
 */
export function useAllStorage(kind) {
    characterInPlay();
    let added = 0;
    for (const found of storageItems(kind)) {
        for (const maps of holdersOf(kind)) {
            const missing = maps.filter((map) => !(found.id in map));
            for (const map of missing) use(map, found);
            if (missing.length) added++;
        }
    }
    openSlots();
    return added;
}

/**
 * Switch one bag or chest off, as if it was never used. The items in its slots move to free ones first; without room
 * nothing changes and the Error says for how many (see takeSlots).
 *
 * @param {"bags" | "chests"} kind
 * @param {string} item - `InvBag5`, `InvStorage12`
 * @param {string} [character] - whose bag: the one in play when not given
 * @returns {string} its name
 */
export function dropStorageItem(kind, item, character) {
    const owner = bagOwner(character);
    const found = storageItem(kind, item);
    const held = usedMaps(kind, found.id, owner)
        .filter((map) => found.id in map)
        .map((map) => [map, map[found.id]]);
    if (!held.length) throw new Error("Not used.");
    const stays = kind === "bags" && bagStays(found.id, owner);
    if (stays) throw new Error(stays);
    takeSlots(() => {
        for (const [map] of held) delete map[found.id];
        return () => held.forEach(([map, slots]) => (map[found.id] = slots));
    });
    return found.name;
}

// The most a chest slot holds: the game tops a chest stack up to 2E9 (N.js 146, GiveItem into the chest, the anvil).
const CHEST_STACK = 2e9;

/**
 * Whether `item` is something a bag or chest slot holds: not the game's placeholders and error items, obols (their own
 * inventory), cards (the card book), or recipes and talent books, whose amount says which one (GiveItem, N.js 146).
 * Bits only live in the menu (#411). The game's list also has unused rows with a stand-in name ("Filler", "ERROR",
 * "REPLACE_ME", game of 2026-12-21). ponytail: names checked by hand; a new stand-in name shows until it's added here.
 */
const isHeld = (item) =>
    item !== "Bits" &&
    !/^(NothingERROR|aError|aRecipe|aTalentBook|dCard)$|^aObol/.test(String(itemDefs[item].h.typeGen)) &&
    !/^(filler|error|replace_me|dontfill)/i.test(itemDefs[item].h.displayName);

/**
 * Every item Account > Storage can add, by its game name: `out` is false for one the game lists before its update is
 * out (the anvil's rule, see unreleasedItems), which can't be added.
 *
 * @returns {Array<{ item: string, name: string, out: boolean }>}
 */
export function addableItems() {
    const unreleased = unreleasedItems(cList);
    return Object.keys(itemDefs)
        .filter(isHeld)
        .map((item) => ({
            item,
            name: itemDefs[item].h.displayName.replace(/[_|]/g, " "),
            out: !unreleased.has(item),
        }));
}

/**
 * The chest, or `character`'s inventory (the one in play's is the game's own), with the slots the game takes items in
 * now: the chest's and the one in play's from their last load (see takeSlots); another character's from its bags, as
 * the game works it out when it loads, since a bag switched on here opens its slots at once (see openSlots).
 */
function holder(kind, character) {
    if (kind === "chests") {
        characterInPlay();
        return {
            where: "the chest",
            order: gga.ChestOrder,
            quantity: gga.ChestQuantity,
            map: gga.ChestMap,
            size: Number(gga.ChestSlotsOwned),
        };
    }
    const owner = bagOwner(character);
    const player = owner === gga.UserInfo[0] ? gga : gga.PlayerDATABASE.h[owner].h;
    return {
        where: `${owner}'s inventory`,
        order: player.InventoryOrder,
        quantity: player.ItemQuantity,
        map: player.ItemMap,
        size: player === gga ? Number(gga.InventorySlotsOwned) : inventorySize(player.InvBagsUsed),
    };
}

/** An item by its ID, in any case (`stonew1`). */
function itemById(item) {
    const found = Object.keys(itemDefs).find((id) => id.toLowerCase() === String(item).toLowerCase());
    if (!found) throw new Error(`No item is called ${item}.`);
    return found;
}

/**
 * How many of `item` the chest or `character`'s inventory holds.
 *
 * @param {"bags" | "chests"} kind - "bags": an inventory
 * @param {string} item
 * @param {string} [character] - whose inventory: the one in play when not given
 */
export function heldCount(kind, item, character) {
    const { order, quantity, size } = holder(kind, character);
    let count = 0;
    for (let slot = 0; slot < size; slot++) if (order[slot] === item) count += Number(quantity[slot]) || 0;
    return count;
}

/**
 * Add `amount` of an item to the chest or `character`'s inventory, as the game's GiveItem does (N.js 146): first onto
 * its stacks with room, then into empty slots, a stack never past the game's limit. Equipment (a type starting with
 * "a") is one per slot; in an inventory the rest stacks up to the character's carry capacity (MaxCapacity, the
 * in-play one's: ponytail: another character's own cap needs it loaded); in the chest up to 2E9. Without room for all
 * of it nothing changes, and the Error says how many fit.
 *
 * @param {"bags" | "chests"} kind - "bags": an inventory
 * @param {string} item - its ID, `StoneW1`
 * @param {number} amount - a whole number, 1 or more
 * @param {string} [character] - whose inventory: the one in play when not given
 * @returns {{ name: string, where: string }}
 */
export function addStorageItem(kind, item, amount, character) {
    const id = itemById(item);
    const definition = itemDefs[id].h;
    const name = definition.displayName.replace(/[_|]/g, " ");
    if (!isHeld(id)) throw new Error(`${name} can't go in a bag or chest slot.`);
    if (unreleasedItems(cList).has(id)) throw new Error(`${name} isn't out yet.`);
    if (!Number.isSafeInteger(amount) || amount < 1) throw new Error("Add a whole number, 1 or more.");
    const { where, order, quantity, map, size } = holder(kind, character);
    const type = String(definition.typeGen);
    const cap =
        type.charAt(0) === "a"
            ? 1
            : kind === "chests"
              ? CHEST_STACK
              : Math.floor(Number(events(12)._customBlock_MaxCapacity(type)));
    // A save with a broken stat can make the game's capacity NaN. An amount worked out from it is NaN too, and one of
    // those in a bag stops the game from drawing its bottom bar.
    if (Number.isNaN(cap)) throw new Error("Couldn't read the carry capacity.");

    const plan = []; // [slot, its new quantity]
    let left = amount;
    for (let slot = 0; slot < size && left; slot++) {
        const had = Number(quantity[slot]) || 0;
        if (order[slot] !== id || had >= cap) continue;
        const put = Math.min(left, cap - had);
        plan.push([slot, had + put]);
        left -= put;
    }
    for (let slot = 0; slot < size && left; slot++) {
        if (isItem(order[slot])) continue;
        const put = Math.min(left, cap);
        plan.push([slot, put]);
        left -= put;
    }
    if (left) {
        const fit = amount - left;
        throw new Error(fit ? `Only ${fit.toLocaleString("en-US")} fit in ${where}.` : `No room in ${where}.`);
    }

    for (const [slot, count] of plan) {
        if (order[slot] !== id && type.charAt(0) === "a") {
            // What GiveItem gives new equipment: its own stats, nothing added.
            map[slot] ??= new gameContext["haxe.ds.StringMap"]();
            for (const stat of ["Speed", "Reach", "Weapon_Power", "STR", "AGI", "WIS", "LUK", "Defence"])
                map[slot].h[stat] = 0;
            if (String(definition.UQ1txt) !== "0") map[slot].h.UQ1txt = 0;
            if (String(definition.UQ2txt) !== "0") map[slot].h.UQ2txt = 0;
        }
        order[slot] = id;
        quantity[slot] = count;
    }
    return { name, where };
}
