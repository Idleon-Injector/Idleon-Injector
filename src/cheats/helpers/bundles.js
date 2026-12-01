/**
 * Bundles Helper
 *
 * Functions for working with gem shop bundles.
 */

import { events, gameContext, gga } from "../core/globals.js";
import { knownBundles } from "../constants.js";
import { getPetSprite } from "./petPictures.js";
import { characterInPlay } from "./wardrobe/perfect.js";

/**
 * The free inventory slots a pack needs. The game drops a pack without them: no items, and it isn't received
 * (N.js, game version 144, the SERVER_ITEM_BUNDLE message):
 *   "bun_b"==b[2]?1!=BundlesReceived.h.bun_b&&3<=OpenInvSpace()&&(GiveItem(...),BundlesReceived.h.bun_b=1)
 * The other packs (bun_a only needs a "Blank" anywhere in InventoryOrder) don't ask.
 * ponytail: copied from the game by hand; a game update that changes a pack's items can change its count.
 */
export const bundleSlots = {
    bun_b: 3,
    bun_c: 1,
    bun_d: 4,
    bun_e: 3,
    bun_f: 3,
    bun_g: 1,
    bun_h: 4,
    bun_j: 2,
    bun_k: 3,
    bun_l: 4,
    bun_m: 1,
    bun_n: 2,
    bun_o: 1,
    bun_p: 1,
    bun_q: 1,
    bun_r: 5,
    bun_t: 2,
    bun_u: 1,
    bun_v: 1,
    bun_w: 2,
    bun_x: 1,
    bun_z: 1,
    bon_g: 1,
    bon_i: 1,
    bon_l: 1,
    bon_s: 1,
    bon_v: 1,
    // The starter packs ask for none, but with the cape slot taken and no free slot their cape replaces whatever
    // sits in inventory slot 16 (ItemQuantity[15]=1, InventoryOrder[15]=cape). One free slot keeps that item.
    bon_w: 1,
    bon_x: 1,
    bon_y: 1,
    ban_b: 2,
    ban_c: 2,
    ban_g: 1,
    ban_h: 2,
    ban_j: 5,
    ban_l: 1,
    ban_n: 2,
    ban_o: 1,
};

/**
 * The packs that put an outfit on the character in play: the game writes it over the worn one
 * (EquipmentOrder[0][15]="EquipmentGown5"), which is lost.
 */
export const outfitBundles = new Set(["bon_x", "bon_y"]);

/** The character in play's free inventory slots, counted as the game's OpenInvSpace does. */
export function freeInventorySlots() {
    let free = 0;
    for (let slot = 0; slot < Number(gga.InventorySlotsOwned); slot++) {
        if (gga.InventoryOrder[slot] === "Blank" && Number(gga.ItemQuantity[slot]) === 0) free++;
    }
    return free;
}

const total = (map) => Object.values(map.h).reduce((sum, value) => sum + Number(value), 0);
const has = (code) => (Number(gga.BundlesReceived.h[code]) === 1 ? 1 : 0);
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
        8 * has("bun_i") +
        16 * has("bun_c") +
        20 * has("bon_a") +
        9 * Number(gga.GemItemsPurchased[109]) +
        thingies("ExtraStorage") // bon_x 22, bon_y 27, with event shop and vault bonuses
    );
}

/** A character's inventory size from its bags, as the game works it out when it loads (InventorySlotsOwned). */
const inventorySize = (bags) => Math.min(112, 16 + thingies("ExtraInventory") + total(bags) + 5 * has("bun_i"));

/**
 * The chest slots each pack's received mark adds, from chestSize(). Its items wait in them when it isn't bought.
 * ponytail: copied from the game by hand, like bundleSlots.
 */
const CHEST_SLOTS = { bun_i: 8, bun_c: 16, bon_a: 20, bon_x: 22, bon_y: 27 };

// What a slot the account doesn't have holds: the game locks the chest's this way, and an inventory's when it opens.
const LOCKED = "LockedInvSpace";
const isItem = (name) => name !== "Blank" && name !== LOCKED;

/** Items in the chest slots a pack that isn't bought would add: they wait there until it's bought again. */
const waitingItems = (code, size) =>
    has(code) || !CHEST_SLOTS[code]
        ? 0
        : gga.ChestOrder.slice(size, size + CHEST_SLOTS[code]).filter((name) => isItem(name)).length;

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
 * Un-buy a pack: its received mark goes, and when that takes chest or inventory slots away (bun_c, bun_i, bon_a, bon_f,
 * bon_x, bon_y), the account is left as if it never had them. The game works the sizes out again at the next load,
 * but leaves the slots past them as they are: the chest shows those emptied by an opened chest as open, yet takes
 * nothing in them, and an inventory writes LOCKED over everything past its size when it next opens, items included.
 * So the items in those slots move into free slots inside the new size: each inventory's into its own, then into the
 * chest. The chest's own that don't fit stay where they are, saved, and come back when the pack is bought again (the
 * catalog's `waiting`). An inventory's that don't fit anywhere would be lost, so then nothing changes. Every empty slot
 * past a size is locked again. All in one step of the game, which saves it the next time it saves.
 *
 * @param {string} code - a pack's code, `bon_x`
 * @returns {{ waiting: number }} the chest's items left in its slots
 */
export function unbuyBundle(code) {
    if (!has(code)) throw new Error("Not bought.");
    const all = storages();
    const before = all.map((storage) => storage.size());
    gga.BundlesReceived.h[code] = 0;
    // Until the items move, any failure puts the mark back: nothing has changed yet.
    let after, shrunk, chest, sizeOf;
    const moves = [];
    try {
        after = all.map((storage) => storage.size());
        shrunk = all.filter((storage, index) => after[index] < before[index]);
        if (!shrunk.length) return { waiting: 0 };

        chest = all[all.length - 1];
        sizeOf = (storage) => after[all.indexOf(storage)];
        const chestFree = freeSlots(chest, sizeOf(chest));
        let homeless = 0;
        for (const storage of shrunk) {
            const size = sizeOf(storage);
            const free = storage === chest ? chestFree : freeSlots(storage, size);
            for (let slot = size; slot < storage.order.length; slot++) {
                if (!isItem(storage.order[slot])) continue;
                if (free.length) moves.push([storage, slot, storage, free.shift()]);
                else if (storage !== chest && chestFree.length) moves.push([storage, slot, chest, chestFree.shift()]);
                else if (storage !== chest) homeless++;
            }
        }
        // The items go to the character in play's inventory too; at character select it isn't loaded yet.
        characterInPlay();
        if (homeless) throw new Error(`Needs room for ${homeless} item${homeless === 1 ? "" : "s"} first.`);
    } catch (error) {
        gga.BundlesReceived.h[code] = 1;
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
    return { waiting: waitingItems(code, sizeOf(chest)) };
}

// The starter packs have no banner: their picture is their card in the game's offers menu, by its place there.
const offerCards = { bon_w: 0, bon_x: 1, bon_y: 2 };

// Where the game keeps a pack's picture (the gem shop's banner, or the offers menu's card) in its files.
const picturePath = (code) =>
    code in offerCards ? `assets/data/OffersBG${offerCards[code]}.png` : `assets/data/${code}.png`;

// The offers menu (N.js, MenuType2 104) puts card n at 109+289n,27 with each pack's pet (CompanionDB 128, 38, 49):
// grown 3x around its feet, which stand at 273, 270, 263 + its height, and at 1x by the items, at 270,404 / 540,390 /
// 828,395. Below, those places are less the card's.
const OFFER_PETS = [128, 38, 49];
const OFFER_BIG_PET_FEET_Y = [296, 347, 306];
const OFFER_SMALL_PET_AT = [
    [161, 377],
    [142, 363],
    [141, 368],
];

/**
 * A starter pack's card as the game's offers menu shows it: the card, its glow (the menu pulses it at 50 to 80%), its
 * words, its pet big in the middle and small by the items, and the discount badge of the first two. The Buy button is
 * left out, and the big pet, which walks about the card, stands in its middle. Before the game has loaded its monsters
 * (character select), the card has no pets.
 */
function drawOfferCard(n, source) {
    const glow = source(`assets/data/OffersBGb${n}.png`);
    const canvas = document.createElement("canvas");
    canvas.width = glow.width; // the card, without the room the menu leaves beside it
    canvas.height = glow.height;
    const pen = canvas.getContext("2d");
    pen.imageSmoothingEnabled = false; // pixel art, grown like the game grows it
    pen.drawImage(source(`assets/data/OffersBG${n}.png`), 0, 0);
    pen.globalAlpha = 0.6;
    pen.drawImage(glow, 0, 0);
    pen.globalAlpha = 1;
    pen.drawImage(source(`assets/data/OffersBGc${n}.png`), 0, 0);
    const pet = getPetSprite(OFFER_PETS[n]);
    if (pet) {
        const [frame] = pet.canvases;
        const { bounds, feet } = pet;
        const middle = ((bounds.left + bounds.right) / 2) * 3;
        const bigTop = OFFER_BIG_PET_FEET_Y[n] - feet.y * 3;
        pen.drawImage(frame, canvas.width / 2 - middle, bigTop, frame.width * 3, frame.height * 3);
        pen.drawImage(frame, ...OFFER_SMALL_PET_AT[n]);
    }
    if (n < 2) pen.drawImage(source(`assets/data/OffersD${n}.png`), 209, 66);
    return canvas;
}

const getBundleMessages = () => {
    return gameContext["scripts.CustomMapsREAL"].GemPopupBundleMessages().h || {};
};

/**
 * Every pack the game has, in the order it added them: its gem shop popup's list (bun_a..bun_z, then bon_a.., then
 * ban_a..), which is release order, then the offers menu's starter packs, which that list leaves out. A pack the game
 * adds later is in it, named by its code until knownBundles has its name (the game keeps names only in its pictures).
 *
 * @returns {Array<[string, string]>} Array of [displayName, bundleCode] tuples
 */
export function getAllBundles() {
    const names = new Map(knownBundles.map(([name, code]) => [code, name]));
    const codes = Object.keys(getBundleMessages()).filter((code) => code !== "Blank");
    for (const code of Object.keys(offerCards)) if (!codes.includes(code)) codes.push(code);
    return codes.map((code) => [names.get(code) ?? `New pack (${code})`, code]);
}

/**
 * Return the current bundle catalog with live ownership flags, in getAllBundles' order.
 * Ownership is intentionally read-only here: buying is handled by the existing
 * game/Firebase cheat flow.
 *
 * `picture`: the game has the pack's picture loaded, so getBundlePicture can hand it over. `notOutYet`: the game's
 * files have no picture for the pack (Robot Pack, game of 2026-11-21): the game lists it but doesn't sell it yet, and
 * buying it gives nothing but the received mark. `starter`: one of the offers menu's starter packs (its own tab).
 * `waiting`: items in the chest slots the pack would add, which come back when it's bought again (see unbuyBundle).
 *
 * @returns {Array<{ code: string, name: string, owned: 0 | 1, slots: number, picture: boolean, notOutYet: boolean, starter: boolean, waiting: number }>}
 *   `slots`: see bundleSlots
 */
export function getBundleCatalog() {
    const bundlesReceived = gga.BundlesReceived.h;
    const assets = gameContext["lime.utils.Assets"];
    const loaded = assets.getLibrary("default").cachedImages.h;
    const chest = chestSize();

    return getAllBundles().map(([name, code]) => ({
        code,
        name,
        owned: Number(bundlesReceived[code]) === 1 ? 1 : 0,
        slots: bundleSlots[code] ?? 0,
        picture: Boolean(loaded[picturePath(code)]),
        notOutYet: !assets.exists(picturePath(code)),
        starter: code in offerCards,
        waiting: waitingItems(code, chest),
    }));
}

/**
 * A pack's picture, read from the running game: the gem shop's banner for it (711x130 for most), or for a starter pack
 * its offers menu card (268x446, see drawOfferCard), as a PNG data URL. Nothing is saved: the server hands it to the
 * menu. The game loads every pack's banner and the offers menu's pictures with its other pictures at start (checked
 * 2026-11-27 and 2026-12-01, character select and in play), so nothing has to open the gem shop.
 * Null for a code that isn't a known pack, a pack without a loaded picture, or an image the browser won't read back.
 * About 8 ms a picture (they're big), so the server hands them out one at a time.
 *
 * @param {string} code - a pack's code, `bun_a`
 * @returns {string | null}
 */
export function getBundlePicture(code) {
    if (!getAllBundles().some(([, known]) => known === code)) return null;
    const loaded = gameContext["lime.utils.Assets"].getLibrary("default").cachedImages.h;
    const source = (path) => loaded[path].buffer.__srcCanvas ?? loaded[path].buffer.__srcImage;
    if (!loaded[picturePath(code)]) return null;
    try {
        if (code in offerCards) return drawOfferCard(offerCards[code], source).toDataURL("image/png");
        const image = loaded[picturePath(code)];
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext("2d").drawImage(source(picturePath(code)), 0, 0);
        return canvas.toDataURL("image/png");
    } catch {
        // A disposed or tainted image (Steam's file:// page, if it ever taints one), or an offers picture the game
        // hasn't loaded, shows the name instead.
        return null;
    }
}

/**
 * Get a map from bundle code to display name.
 *
 * @returns {Map<string, string>} Map of bundleCode -> displayName
 */
export function getBundleCodeToNameMap() {
    return new Map(getAllBundles().map(([name, code]) => [code, name]));
}
