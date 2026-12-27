/**
 * Storage slots: what the chest and every character's inventory hold, slot by slot, and the inventory bags and storage
 * chests that make them bigger.
 *
 * Using one in game writes the item's slots under its ID: InvBagsUsed (a character's) or InvStorageUsed (shared), then
 * works the size out again (N.js 145, "INVENTORY_"/"STORAGE_" in the inventory's drag code). The same is done here, so a
 * switched-on bag or chest can't be told from a used one, and its slots are there at once.
 */

import { cList, events, gameContext, gga, itemDefs } from "../core/globals.js";
import { plainJson } from "../utils/pathResolver.js";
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

/**
 * Open the slots a used bag or chest adds, as the game does: new sizes, the slots unlocked, a chest past 480 longer.
 * Also what a page's change to the used maps, and its Undo, end with: the sizes are this session's, not the save's.
 */
export function openSlots() {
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

// Counted the moment they're picked up (_customEvent_ItemPickupInTheFirstPlace, N.js 146), or only in the menu (Bits,
// #411), so a slot never holds one.
const COUNTED = [
    "Bits",
    "XP",
    "XPskill",
    "Cash",
    "Cashb",
    "LootDice",
    "Motherlode",
    "MotherlodeTREE",
    "Bug14",
    "Fish14",
];

/**
 * Whether `item` is something a bag or chest slot holds: not the game's placeholders and error items, obols (their own
 * inventory), cards (the card book), or recipes and talent books, whose amount says which one (GiveItem, N.js 146), nor
 * what its pickup counts elsewhere (genes, pearls, dust: "DUNGEON_EVAPORATE"). The game's list also has unused rows with
 * a stand-in name ("Filler", "ERROR", "REPLACE_ME", game of 2026-12-21). ponytail: names checked by hand; a new stand-in
 * name shows until it's added here.
 */
const isHeld = (item) =>
    !COUNTED.includes(item) &&
    itemDefs[item].h.Type !== "DUNGEON_EVAPORATE" &&
    !/^(NothingERROR|aError|aRecipe|aTalentBook|dCard)$|^aObol/.test(String(itemDefs[item].h.typeGen)) &&
    !/^(filler|error|replace_me|dontfill)/i.test(itemDefs[item].h.displayName);

/** What the page calls an item, and its type, which says how many a slot holds. An ID the game dropped is its own name. */
const described = (item) => ({
    name: String(itemDefs[item]?.h.displayName ?? item)
        .replace(/[_|]/g, " ")
        .trim(),
    type: String(itemDefs[item]?.h.typeGen ?? ""),
});

/**
 * Every item Account > Storage can add, by its game name: `out` is false for one the game lists before its update is
 * out (the anvil's rule, see unreleasedItems), which can't be added.
 *
 * @returns {Array<{ item: string, name: string, type: string, out: boolean }>}
 */
export function addableItems() {
    const unreleased = unreleasedItems(cList);
    return Object.keys(itemDefs)
        .filter(isHeld)
        .map((item) => ({ item, ...described(item), out: !unreleased.has(item) }));
}

/**
 * The chest, or `character`'s inventory (the one in play's is the game's own), with the slots the game takes items in
 * now: the chest's and the one in play's from their last load (see takeSlots), fewer once a restored backup took bags or
 * chests away; another character's from its bags, as
 * the game works it out when it loads, since a bag switched on here opens its slots at once (see openSlots).
 * `locks`: the inventory slots the player locked in the game (1), which nothing here changes; the chest has none.
 * `path`: where the game keeps the three lists, for a page that writes an amount.
 */
function holder(kind, character) {
    if (kind === "chests") {
        characterInPlay();
        return {
            where: "the chest",
            order: gga.ChestOrder,
            quantity: gga.ChestQuantity,
            map: gga.ChestMap,
            size: Math.min(gga.ChestSlotsOwned, chestSize()),
            locks: [],
        };
    }
    const owner = bagOwner(character);
    const player = owner === gga.UserInfo[0] ? gga : gga.PlayerDATABASE.h[owner].h;
    return {
        owner,
        where: `${owner}'s inventory`,
        order: player.InventoryOrder,
        quantity: player.ItemQuantity,
        map: player.ItemMap,
        size: Math.min(player === gga ? gga.InventorySlotsOwned : Infinity, inventorySize(player.InvBagsUsed)),
        locks: player.LockedSlots ?? [],
    };
}

const isLocked = ({ locks }, slot) => Number(locks[slot]) === 1;

/**
 * The most one slot of the chest or `owner`'s inventory holds of a type: one piece of equipment (a type starting with
 * "a"), 2E9 of anything else in the chest, and in an inventory its carry capacity. NaN when a broken stat makes the
 * game's capacity NaN.
 * ponytail: another character's comes from its own pouches with the talents and star signs of the one in play, the only
 * ones the game has loaded.
 */
function slotLimit(kind, type, owner) {
    if (type.charAt(0) === "a") return 1;
    if (kind === "chests") return CHEST_STACK;
    const pouches = gga.MaxCarryCap;
    // MaxCapacity reads the pouches of the character in play, so for this one call it finds the owner's.
    if (owner !== gga.UserInfo[0]) gga.MaxCarryCap = gga.PlayerDATABASE.h[owner].h.MaxCarryCap;
    try {
        return Math.floor(Number(events(12)._customBlock_MaxCapacity(type)));
    } finally {
        gga.MaxCarryCap = pouches;
    }
}

/** The item to add, by its ID in any case (`stonew1`), and the most a slot takes of it. Throws when it can't be added. */
function addable(kind, item, amount, owner) {
    const id = Object.keys(itemDefs).find((known) => known.toLowerCase() === String(item).toLowerCase());
    if (!id) throw new Error(`No item is called ${item}.`);
    const { name, type } = described(id);
    if (!isHeld(id)) throw new Error(`${name} can't go in a bag or chest slot.`);
    if (unreleasedItems(cList).has(id)) throw new Error(`${name} isn't out yet.`);
    if (!Number.isSafeInteger(amount) || amount < 1) throw new Error("Add a whole number, 1 or more.");
    const limit = slotLimit(kind, type, owner);
    // An amount worked out from a NaN capacity is NaN too, and one of those in a bag stops the game from drawing its
    // bottom bar.
    if (!(limit >= 1)) throw new Error("Couldn't read the carry capacity.");
    return { id, name, limit };
}

/**
 * The stats of a slot's item live beside it, in the holder's map list under the same slot: what was added to a piece of
 * equipment, on top of its definition. The game swaps the whole map when an item moves, but one that's used up or sold
 * leaves its map behind on the empty slot. So a new item gets a new map, never the one it finds.
 */
function newStats(id) {
    const map = new gameContext["haxe.ds.StringMap"]();
    const { typeGen, UQ1txt, UQ2txt } = itemDefs[id].h;
    if (String(typeGen).charAt(0) !== "a") return map;
    // What GiveItem gives new equipment: its own stats, nothing added.
    for (const stat of ["Speed", "Reach", "Weapon_Power", "STR", "AGI", "WIS", "LUK", "Defence"]) map.h[stat] = 0;
    if (String(UQ1txt) !== "0") map.h.UQ1txt = 0;
    if (String(UQ2txt) !== "0") map.h.UQ2txt = 0;
    // A keychain is nothing but its two bonuses, which the game rolls as it makes one (_customBlock_keychainn): one of
    // the list's rows for this keychain (some have two, "_WIS" and "_LUK"), and any other. Here both are its own rows,
    // at the best roll.
    const rows = cList.DungKEYCHAINS.filter(([keychain]) => keychain === id);
    [rows[0], rows[rows.length - 1]].forEach((row, i) => {
        if (row) Object.assign(map.h, { [`UQ${i + 1}txt`]: row[1], [`UQ${i + 1}val`]: Number(row[4]) });
    });
    return map;
}

function setSlot({ order, quantity, map }, slot, item, amount, stats) {
    order[slot] = item;
    quantity[slot] = amount;
    map[slot] = stats;
}

/**
 * Add `amount` of an item to the chest or `character`'s inventory, as the game's GiveItem does (N.js 146): first onto
 * its stacks with room, then into empty slots, a stack never past the game's limit (slotLimit). Slots the player locked
 * are passed over. Without room for all of it nothing changes, and the Error says how many fit.
 *
 * @param {"bags" | "chests"} kind - "bags": an inventory
 * @param {string} item - its ID, `StoneW1`
 * @param {number} amount - a whole number, 1 or more
 * @param {string} [character] - whose inventory: the one in play when not given
 * @returns {{ name: string, where: string }}
 */
export function addStorageItem(kind, item, amount, character) {
    const to = holder(kind, character);
    const { id, name, limit } = addable(kind, item, amount, to.owner);

    const plan = []; // [slot, its new quantity]
    let left = amount;
    const open = [...Array(to.size).keys()].filter((slot) => !isLocked(to, slot));
    for (const slot of open) {
        const had = Number(to.quantity[slot]) || 0;
        if (!left || to.order[slot] !== id || had >= limit) continue;
        const put = Math.min(left, limit - had);
        plan.push([slot, had + put]);
        left -= put;
    }
    for (const slot of open) {
        if (!left || isItem(to.order[slot])) continue;
        const put = Math.min(left, limit);
        plan.push([slot, put]);
        left -= put;
    }
    if (left) {
        const fit = amount - left;
        throw new Error(fit ? `Only ${fit.toLocaleString("en-US")} fit in ${to.where}.` : `No room in ${to.where}.`);
    }

    for (const [slot, count] of plan) {
        if (to.order[slot] === id) to.quantity[slot] = count;
        else setSlot(to, slot, id, count, newStats(id));
    }
    return { name, where: to.where };
}

/**
 * A short mark of a slot's stats, so two pieces of the same equipment aren't taken for each other: the page sends back
 * the one it was shown with the item it changes.
 */
function statsMark(map) {
    let mark = 7;
    for (const letter of JSON.stringify(map?.h ?? {})) mark = (mark * 31 + letter.charCodeAt(0)) % 2147483647;
    return mark.toString(36);
}

// What removeSlotItem took out, the newest last: each item with its amount and its own stats map, as the game had them.
// Gone with the game's page, and each once it's back. An `id` is never used twice, not even after a reload.
const removed = [];
let lastId = 0;
/** Those of the account in play: the game signs out and into another one without a new page. */
const waiting = () => removed.filter(({ by }) => gga.GetPlayersUsernames.includes(by));

const INVENTORY_SLOTS = 112;
const CHEST_PAGE = 24;

/**
 * The slots of the chest or of one character's inventory as they are now, for Account > Storage > Items.
 *
 * `slots`: [item, amount, statsMark] or null for an empty one, in the game's order. Those from `size` on aren't the
 * player's yet (a bag, chest or pack opens them): the rest of an inventory, and of the chest's last page or as far as
 * items wait there (see takeSlots). `locked`: the slots the player locked in the game. `limits`: the most one slot
 * holds, by item type (null: the game's own number is broken). `paths`: where the game keeps the slots' items, amounts
 * and locks. `owner` is whose inventory this is: the one asked for, or the one in play when it's gone. `account`: its
 * first character, which tells it from another. `undo`: what undoRemove can put back here, of what the typed commands took
 * out ([{ id, slot, item, amount, put }], the newest last; `put` is what changeSlotItem put in its place).
 *
 * @param {"bags" | "chests"} kind
 * @param {string} [asked]
 */
export function storageSlots(kind, asked) {
    const inPlay = characterInPlay();
    const owner = asked in gga.PlayerDATABASE.h ? asked : inPlay;
    const from = holder(kind, owner);
    const { order, quantity, map } = from;
    const size = Math.min(from.size, order.length);
    let shown = kind === "chests" ? CHEST_PAGE * Math.ceil(size / CHEST_PAGE) : INVENTORY_SLOTS;
    if (kind === "chests") order.forEach((item, slot) => (shown = isItem(item) ? Math.max(shown, slot + 1) : shown));
    const slots = order
        .slice(0, shown)
        .map((item, slot) => (isItem(item) ? [item, Number(quantity[slot]) || 0, statsMark(map[slot])] : null));
    const types = [...new Set(Object.values(itemDefs).map(({ h }) => String(h.typeGen)))];
    const root = owner === inPlay ? "" : `PlayerDATABASE.h[${owner}].h.`;
    return {
        owner,
        inPlay,
        account: gga.GetPlayersUsernames[0],
        characters: gga.GetPlayersUsernames.filter((name) => name in gga.PlayerDATABASE.h),
        size,
        slots,
        locked: slots.map((_, slot) => slot).filter((slot) => isLocked(from, slot)),
        items: Object.fromEntries(slots.filter(Boolean).map(([item]) => [item, described(item)])),
        limits: Object.fromEntries(
            types.map((type) => {
                const limit = slotLimit(kind, type, owner);
                return [type, limit >= 1 ? limit : null];
            })
        ),
        paths:
            kind === "chests"
                ? { order: "ChestOrder", quantity: "ChestQuantity", locks: null }
                : {
                      order: `${root}InventoryOrder`,
                      quantity: `${root}ItemQuantity`,
                      locks: from.locks.length ? `${root}LockedSlots` : null,
                  },
        undo: waiting()
            .filter((was) => was.kind === kind && (kind === "chests" || was.owner === owner))
            .map(({ id, slot, item, amount, put }) => ({
                id,
                slot,
                item,
                amount: Number(amount) || 0,
                ...(put && { put: put.item }), // changed to this one
            })),
    };
}

/** What a change says when the slot no longer holds what the page showed; the page reads the slots again. */
const MOVED = "It changed in the game. Look again.";

/** The chest or an inventory with one slot to change, or an Error for a slot nothing here may touch. */
function openHolder(kind, slot, character) {
    const at = holder(kind, character);
    if (!Number.isInteger(slot) || slot < 0 || slot >= Math.min(at.size, at.order.length))
        throw new Error(`That slot isn't open in ${at.where}.`);
    if (isLocked(at, slot)) throw new Error("Locked in the game. Unlock it there first.");
    return at;
}

/** The item to put in one slot, or an Error for one or an amount it can't hold. */
function fits(at, kind, item, amount) {
    const found = addable(kind, item, amount, at.owner);
    if (amount > found.limit) throw new Error(`A slot holds ${found.limit.toLocaleString("en-US")} at most.`);
    return found;
}

/**
 * Empty one slot. Its stats map goes with the item and the slot gets a new one, as when the game moves an item away;
 * undoRemove puts all of it back.
 *
 * @param {"bags" | "chests"} kind
 * @param {number} slot - from 0
 * @param {string} seen - the item the player saw there, with its statsMark behind a # when the page knows it
 *   (`EquipmentHats1#k3f9`). Anything else there now changes nothing.
 * @param {string} [character] - whose inventory: the one in play when not given
 * @returns {{ name: string, where: string }}
 */
export function removeSlotItem(kind, slot, seen, character) {
    const at = openHolder(kind, slot, character);
    const [item, mark] = String(seen).split("#");
    if (!isItem(item) || at.order[slot] !== item) throw new Error(MOVED);
    if (mark !== undefined && statsMark(at.map[slot]) !== mark) throw new Error(MOVED);
    const empty = () => new gameContext["haxe.ds.StringMap"]();
    const [amount, stats] = [at.quantity[slot], at.map[slot] ?? empty()];
    lastId = Math.max(Date.now(), lastId + 1);
    removed.push({ id: lastId, by: characterInPlay(), kind, owner: at.owner, slot, item, amount, stats });
    setSlot(at, slot, "Blank", 0, empty());
    return { name: described(item).name, where: at.where };
}

/**
 * Put another item in the place of the one in a slot, in one step of the game, so nothing lands in between. undoRemove
 * puts the old one back, and takes the new one out again while it is still there as it was put.
 *
 * @param {"bags" | "chests"} kind
 * @param {number} slot - from 0
 * @param {string} seen - the item the player saw there, as removeSlotItem's
 * @param {string} item - the new one's ID, `StoneW1`
 * @param {number} amount - a whole number, 1 or more
 * @param {string} [character] - whose inventory: the one in play when not given
 * @returns {{ from: string, name: string, where: string }}
 */
export function changeSlotItem(kind, slot, seen, item, amount, character) {
    const at = openHolder(kind, slot, character);
    const { id, name } = fits(at, kind, item, amount);
    const { name: from } = removeSlotItem(kind, slot, seen, character);
    setSlot(at, slot, id, amount, newStats(id));
    removed[removed.length - 1].put = { item: id, amount, mark: statsMark(at.map[slot]) };
    return { from, name, where: at.where };
}

/**
 * Put back what removeSlotItem took out, exactly as it was: in its own slot, or in the first empty one when something
 * else is there by now (loot takes the first empty slot). What changeSlotItem put in its place goes only while it's as
 * it was put, stats included. Gear of its kind with other stats can be it, upgraded, or the player's own, so that stays
 * and undo says why. Each only once.
 *
 * @param {number} [id] - which one (storageSlots' `undo`): the one taken out last when not given
 * @returns {{ name: string, where: string, slot: number }}
 */
export function undoRemove(id = waiting().pop()?.id) {
    const was = waiting().find((entry) => entry.id === id);
    if (!was) throw new Error("Nothing to put back.");
    const back = putItemBack(was);
    removed.splice(removed.indexOf(was), 1);
    return back;
}

function putItemBack(was) {
    const { kind, owner, item, amount, stats } = was;
    const at = holder(kind, owner);
    const isSame = isItem(at.order[was.slot]) && at.order[was.slot] === was.put?.item;
    const hasStats = isSame && statsMark(at.map[was.slot]) === was.put.mark;
    if (isSame && !hasStats && described(was.put.item).type.charAt(0) === "a")
        throw new Error(`The ${described(was.put.item).name} here changed since. Move it in the game, then undo.`);
    const isPut = (slot) => slot === was.slot && hasStats && Number(at.quantity[slot]) === was.put.amount;
    const free = [was.slot, ...at.order.keys()].find(
        (slot) =>
            slot < at.size && slot < at.order.length && (!isItem(at.order[slot]) || isPut(slot)) && !isLocked(at, slot)
    );
    if (free === undefined) throw new Error(`No room in ${at.where}. Empty a slot, then try again.`);
    setSlot(at, free, item, amount, stats);
    return { name: described(item).name, where: at.where, slot: free };
}

/**
 * Put `amount` of an item in one empty slot, up to what a slot holds.
 *
 * @param {"bags" | "chests"} kind
 * @param {number} slot - from 0
 * @param {string} item - its ID, `StoneW1`
 * @param {number} amount - a whole number, 1 or more
 * @param {string} [character] - whose inventory: the one in play when not given
 * @returns {{ name: string, where: string }}
 */
export function fillSlot(kind, slot, item, amount, character) {
    const at = openHolder(kind, slot, character);
    const { id, name } = fits(at, kind, item, amount);
    if (isItem(at.order[slot])) throw new Error("That slot isn't empty any more.");
    setSlot(at, slot, id, amount, newStats(id));
    return { name, where: at.where };
}

const CHANGES = {
    on: useStorageItem,
    off: dropStorageItem,
    all: useAllStorage,
    remove: removeSlotItem,
    change: changeSlotItem,
    fill: fillSlot,
    back: putItemBack,
};
/**
 * What one of the changes above would write, for Account > Storage: the page writes it, so it is in the change log with
 * its Undo like every page's save. The change runs for real, what it left is compared with what was there, and all of
 * it is put back, in one step of the game. So the page's changes and the commands' are the same code, refusals included.
 *
 * Each write has what it is (`part`: a slot's "order", "quantity" or "map", or the "used" bags or chests), its `slot`,
 * its `owner` (null: the chest's) and the value it replaces (`expect`). A slot that gets or loses an item has all three
 * parts, changed or not, so its Undo brings back that item with its amount and stats, or nothing.
 *
 * "back" puts an item back that a change took out ({ kind, owner, slot, item, amount, stats, put }, `put` being what the
 * change left there: { item, amount, stats }), as undoRemove does. `asLeft`: the slot still holds exactly that.
 *
 * @param {"on" | "off" | "all" | "remove" | "change" | "fill" | "back"} what
 * @param {...any} args - that change's own
 * @returns {{ inPlay: string, account: string, writes: Array<object>, names: object, slot?: number, asLeft?: boolean }}
 */
export function planStorage(what, ...args) {
    const inPlay = characterInPlay();
    const players = Object.keys(gga.PlayerDATABASE.h).map((name) => ({ name, saved: gga.PlayerDATABASE.h[name].h }));
    const rootOf = (name) => `PlayerDATABASE.h[${name}].h.`;
    const holders = [
        { owner: null, root: "", order: "ChestOrder", quantity: "ChestQuantity", map: "ChestMap", from: gga },
        ...players.map(({ name, saved }) => ({
            owner: name,
            ...(name === inPlay ? { root: "", from: gga } : { root: rootOf(name), from: saved }),
            order: "InventoryOrder",
            quantity: "ItemQuantity",
            map: "ItemMap",
        })),
    ].map(({ owner, root, from, ...keys }) => ({
        owner,
        parts: Object.entries(keys).map(([part, key]) => ({
            part,
            path: root + key,
            list: from[key],
            old: [...from[key]],
        })),
    }));
    const used = [
        { owner: null, path: "InvStorageUsed", map: gga.InvStorageUsed },
        { owner: inPlay, path: "InvBagsUsed", map: gga.InvBagsUsed },
        ...players.map(({ name, saved }) => ({
            owner: name,
            path: `${rootOf(name)}InvBagsUsed`,
            map: saved.InvBagsUsed,
        })),
    ].map((one) => ({ ...one, old: { ...one.map.h } }));
    const sizes = [gga.ChestSlotsOwned, gga.InventorySlotsOwned];
    const undos = [...removed];

    const more = {};
    if (what === "back") {
        const [was] = args;
        const put = { ...was.put, mark: statsMark(was.put.stats) };
        const { order, quantity, map } = holder(was.kind, was.owner);
        more.asLeft =
            order[was.slot] === put.item &&
            Number(quantity[was.slot]) === Number(put.amount) &&
            statsMark(map[was.slot]) === put.mark;
        args = [{ ...was, put }];
    }
    const writes = [];
    try {
        const done = CHANGES[what](...args);
        if (what === "back") more.slot = done.slot;
        for (const { owner, path, map, old } of used) {
            if (plainJson(map.h) === plainJson(old)) continue;
            // The saved copy of the one in play gets what its live one holds: an Undo puts back only that one, so the
            // saved one can lag behind until the game saves, and the next Undo would take it for changed since.
            const { h: now } = owner === inPlay ? gga.InvBagsUsed : map;
            writes.push({ part: "used", owner, path, value: { h: { ...now } }, expect: { h: old } });
        }
        for (const { owner, parts } of holders) {
            const [order] = parts;
            order.list.forEach((item, slot) => {
                const isNew = slot >= order.old.length;
                const differs = ({ list, old }) =>
                    list[slot] !== old[slot] && plainJson(list[slot]) !== plainJson(old[slot]);
                const changed = parts.filter((part) => isNew || differs(part));
                const hasItem = isItem(item) || (!isNew && isItem(order.old[slot]));
                for (const { part, path, list, old } of changed.length && hasItem ? parts : changed) {
                    const none = { order: LOCKED, quantity: 0, map: { h: {} } }[part];
                    writes.push({
                        part,
                        owner,
                        slot,
                        path: `${path}[${slot}]`,
                        // A slot can have no stats map, and nothing can't be sent: an empty one is the same to the game.
                        value: list[slot] ?? none,
                        // Nothing there yet: a slot the chest didn't have, which its Undo locks again, or such a map.
                        ...(old[slot] === undefined ? { missing: none } : { expect: old[slot] }),
                    });
                }
            });
        }
        const items = writes.filter(({ part }) => part === "order").flatMap(({ value, expect }) => [value, expect]);
        const names = Object.fromEntries(items.filter((i) => i && isItem(i)).map((i) => [i, described(i).name]));
        // Copied now: what is put back below must not change it.
        return JSON.parse(plainJson({ inPlay, account: gga.GetPlayersUsernames[0], writes, names, ...more }));
    } finally {
        for (const { list, old } of holders.flatMap(({ parts }) => parts)) {
            list.length = old.length;
            old.forEach((value, slot) => (list[slot] = value));
        }
        for (const { map, old } of used) {
            for (const id of Object.keys(map.h)) if (!(id in old)) delete map.h[id];
            Object.assign(map.h, old);
        }
        [gga.ChestSlotsOwned, gga.InventorySlotsOwned] = sizes;
        removed.splice(0, removed.length, ...undos);
    }
}
