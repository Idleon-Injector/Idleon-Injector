/**
 * Bundles Helper
 *
 * Functions for working with gem shop bundles.
 */

import { firebase, gameContext, gga, itemDefs } from "../core/globals.js";
import { knownBundles } from "../constants.js";
import { itemBonuses } from "./attire/outfits.js";
import { getPetSprite, isPetLate, MONSTERS_LATE } from "./petPictures.js";
import { drawToPng, noPicture } from "./readCanvas.js";
import { chestSize, isItem, takeSlots } from "./storageSlots.js";

/**
 * The free inventory slots a pack needs. The game drops a pack without them: no items, and it isn't received
 * (N.js, game version 144, ban_p and ban_q from version 145, ban_r from 146, the SERVER_ITEM_BUNDLE message):
 *   "bun_b"==b[2]?1!=BundlesReceived.h.bun_b&&3<=OpenInvSpace()&&(GiveItem(...),BundlesReceived.h.bun_b=1)
 * bun_s is received without its slot too, but then its item is lost. The others don't ask.
 * bun_a asks for one ("Blank" in InventoryOrder) and gives two items, bun_n for two and gives four: GiveItem drops what
 * has no slot, so those two need here what they give.
 * ponytail: copied from the game by hand; a game update that changes a pack's items can change its count.
 */
export const bundleSlots = {
    bun_a: 2,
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
    bun_n: 4,
    bun_o: 1,
    bun_p: 1,
    bun_q: 1,
    bun_r: 5,
    bun_s: 1,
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
    ban_p: 2,
    ban_q: 1,
    ban_r: 2,
};

/**
 * The items each pack gives, as the game's message hands them over (GiveItem; a starter pack's go on the character in
 * play). The rest of a pack (account bonuses, gems, pets, event plays) isn't an item; the Bundles page says it in words
 * (src/ui/components/views/account/packWords.js).
 * ponytail: copied from the game by hand, like bundleSlots; game-assumptions.mjs compares both with each game version.
 */
const bundleItems = {
    bun_a: { Trophy8: 1, Timecandy3: 7 },
    bun_b: { EquipmentHats45: 1, CardPack1: 4, Timecandy4: 4 },
    bun_c: { CardPack1: 4 },
    bun_d: { EquipmentHats57: 1, Timecandy2: 5, Timecandy3: 2, Timecandy5: 1 },
    bun_e: { EquipmentHats62: 1, CardPack3: 3, Timecandy5: 4 },
    bun_f: { Trophy14: 1, GemP9: 3, Timecandy2: 20 },
    bun_g: { CardPack4: 3 },
    bun_h: { EquipmentHats69: 3, Quest64: 250 },
    bun_j: { EquipmentCape0: 1, CardPack5: 3 },
    bun_k: { EquipmentCape2: 1, Quest42: 250, Quest44: 60 },
    bun_l: { EquipmentCape7: 1, CardPack6: 1, Quest72: 3, Quest73: 3 },
    bun_m: { Quest71: 100 },
    bun_n: { EquipmentCape11: 1, EquipmentNametag1: 1, CardPack5: 2, CardPack6: 2 },
    bun_o: { EquipmentCape12: 1 },
    bun_p: { EquipmentNametag7: 1 },
    bun_q: { EquipmentRingsChat11: 1 },
    bun_r: { EquipmentCape14: 1, CardPack7: 1, Quest81: 4, GemP30: 4, Quest82: 4 },
    bun_s: { Quest77: 1 },
    bun_t: { EquipmentCape16: 1, EquipmentNametag13: 1 },
    bun_u: { EquipmentGown1: 1 },
    bun_v: { EquipmentGown2: 1 },
    bun_w: { EquipmentGown3: 1, EquipmentNametag19: 1 },
    bun_x: { EquipmentGown4: 1 },
    bun_z: { EquipmentHats114: 1 },
    bon_g: { EquipmentCape18: 1 },
    bon_i: { EquipmentGown5: 1 },
    bon_l: { EquipmentHats127: 1 },
    bon_s: { EquipmentGown6: 1 },
    bon_v: { EquipmentCape19: 1 },
    ban_b: { EquipmentGown7: 1, EquipmentHats132: 1 },
    ban_c: { EquipmentCape20: 1, EquipmentNametag37: 1 },
    ban_g: { EquipmentCape21: 1 },
    ban_h: { EquipmentCape22: 1, EquipmentGown8: 1 },
    ban_j: {
        EquipmentNametag15: 1,
        EquipmentNametag16: 1,
        EquipmentNametag17: 1,
        EquipmentNametag20: 1,
        EquipmentNametag31: 1,
    },
    ban_l: { EquipmentGown9: 1 },
    ban_n: { EquipmentHats147: 1, Quest79: 500 },
    ban_o: { EquipmentCape23: 1 },
    ban_p: { EquipmentCape24: 1, EquipmentHats152: 1 },
    ban_q: { EquipmentNametag45: 1 },
    ban_r: { EquipmentNametag46: 1, Quest113: 500 },
    bon_w: { EquipmentCape10: 1 },
    bon_x: { EquipmentCape14: 1, EquipmentGown5: 1 },
    bon_y: { EquipmentCape16: 1, EquipmentGown8: 1 },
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

const has = (code) => (Number(gga.BundlesReceived.h[code]) === 1 ? 1 : 0);

/**
 * Whether a pack was received before and un-bought since: unbuyBundle leaves a 0, and one never received has no mark at
 * all. Its items were handed out then.
 */
const wasReceived = (code) => !has(code) && gga.BundlesReceived.h[code] !== undefined;

/**
 * Mark a pack that was un-bought as received again, with the slots and bonuses that come with the mark. The game's own
 * message would hand its items and event plays out a second time.
 *
 * @returns {boolean} false for a pack never received: that one has to be bought
 */
export function returnBundle(code) {
    if (!wasReceived(code)) return false;
    gga.BundlesReceived.h[code] = 1;
    noteGivenHere(code);
    return true;
}

// What the menu did to the packs' marks since the save was loaded: true for one it gave, false for one it un-bought.
// Every load makes a new BundlesReceived, so the notes end with it.
const notes = new WeakMap();
const menuNotes = () => {
    if (!notes.has(gga.BundlesReceived)) notes.set(gga.BundlesReceived, new Map());
    return notes.get(gga.BundlesReceived);
};

/**
 * Remember that the menu gave this pack, so nobody paid for it (the buy cheat, once it has sent it). The game marks bun_i
 * as received along with each starter pack.
 */
export function noteGivenHere(code) {
    menuNotes().set(code, true);
    if (code in offerCards && !has("bun_i")) menuNotes().set("bun_i", true);
}

/**
 * Why an owned pack can't be un-bought, "" when it can. At every start the game hands a pack out that was bought with
 * money and isn't marked as received (N.js: 1!=BundlesReceived.h.bun_a&&1==getLoad("bun_a")&&addToMessageQueue(...)),
 * so un-bought it would come again with all its items. getLoad answers from the save as the game loaded it, and with -1
 * for every pack when that failed: a pack counts as free only when that save already had it, or the menu gave it since.
 */
function lockedBecause(code, loadedMarks) {
    if (firebase.loadStatus() !== 1) return "The game didn't load its server save. Restart the game first.";
    if (Number(firebase.getLoad(code)) === 1) return "Paid for. The game would hand its items out again.";
    return (menuNotes().get(code) ?? Number(loadedMarks.h[code]) === 1)
        ? ""
        : "New since the game started, so it may be paid for. Restart the game first.";
}
const loadedMarks = () => (firebase.loadStatus() === 1 ? firebase.getLoadMap("BundlesReceived") : null);

/**
 * The chest slots each pack's received mark adds, from chestSize(). Its items wait in them when it isn't bought.
 * ponytail: copied from the game by hand, like bundleSlots.
 */
const CHEST_SLOTS = { bun_i: 8, bun_c: 16, bon_a: 20, bon_x: 22, bon_y: 27 };

/** Items in the chest slots a pack that isn't bought would add: they wait there until it's bought again. */
const waitingItems = (code, size) =>
    has(code) || !CHEST_SLOTS[code]
        ? 0
        : gga.ChestOrder.slice(size, size + CHEST_SLOTS[code]).filter((name) => isItem(name)).length;

/**
 * Un-buy a pack: its received mark goes, and when that takes chest or inventory slots away (bun_c, bun_i, bon_a, bon_f,
 * bon_x, bon_y), the account is left as if it never had them (see takeSlots). The chest's own items that don't fit stay
 * where they are, saved, and come back when the pack is bought again (the catalog's `waiting`).
 *
 * @param {string} code - a pack's code, `bon_x`
 * @returns {{ waiting: number }} the chest's items left in its slots
 */
export function unbuyBundle(code) {
    if (!has(code)) throw new Error("Not bought.");
    const locked = lockedBecause(code, loadedMarks());
    if (locked) throw new Error(locked);
    takeSlots(
        () => {
            gga.BundlesReceived.h[code] = 0;
            return () => (gga.BundlesReceived.h[code] = 1);
        },
        { chestWaits: true }
    );
    menuNotes().set(code, false);
    return { waiting: waitingItems(code, chestSize()) };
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
    const { width, height } = glow; // the card, without the room the menu leaves beside it
    const pet = getPetSprite(OFFER_PETS[n]);
    return drawToPng(width, height, (pen) => {
        pen.imageSmoothingEnabled = false; // pixel art, grown like the game grows it
        pen.drawImage(source(`assets/data/OffersBG${n}.png`), 0, 0);
        pen.globalAlpha = 0.6;
        pen.drawImage(glow, 0, 0);
        pen.globalAlpha = 1;
        pen.drawImage(source(`assets/data/OffersBGc${n}.png`), 0, 0);
        if (pet) {
            const [frame] = pet.canvases;
            const { bounds, feet } = pet;
            const middle = ((bounds.left + bounds.right) / 2) * 3;
            const bigTop = OFFER_BIG_PET_FEET_Y[n] - feet.y * 3;
            pen.drawImage(frame, width / 2 - middle, bigTop, frame.width * 3, frame.height * 3);
            pen.drawImage(frame, ...OFFER_SMALL_PET_AT[n]);
        }
        if (n < 2) pen.drawImage(source(`assets/data/OffersD${n}.png`), 209, 66);
    });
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
 * `locked`: why it can't be un-bought (see lockedBecause). `unknown`: a pack newer than this menu, so what it gives isn't
 * known. `outfit`: see outfitBundles. `returns`: it was received before, so it comes back without its items (see returnBundle).
 *
 * @returns {Array<{ code: string, name: string, owned: 0 | 1, locked: string, unknown: boolean, outfit: boolean, returns: boolean, slots: number, items: Array<{ item: string, name: string, amount: number, bonuses: Array<{ key: string, value: number }> }>, picture: boolean, notOutYet: boolean, starter: boolean, waiting: number }>}
 *   `slots`: see bundleSlots, none for one that returns; `items`: see bundleItems
 */
export function getBundleCatalog() {
    const assets = gameContext["lime.utils.Assets"];
    const loaded = assets.getLibrary("default").cachedImages.h;
    const chest = chestSize();
    const marks = loadedMarks();
    const known = new Set(knownBundles.map(([, code]) => code));

    return getAllBundles().map(([name, code]) => ({
        code,
        name,
        owned: has(code),
        locked: has(code) ? lockedBecause(code, marks) : "",
        unknown: !known.has(code),
        outfit: outfitBundles.has(code),
        returns: wasReceived(code),
        slots: wasReceived(code) ? 0 : (bundleSlots[code] ?? 0),
        items: Object.entries(bundleItems[code] ?? {}).map(([item, amount]) => ({
            item,
            name: String(itemDefs[item]?.h.displayName ?? item).replace(/[_|]/g, " "),
            amount,
            bonuses: itemBonuses(itemDefs[item]?.h ?? {}),
        })),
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
 * @returns {Promise<string | { png: string, again: "monsters" } | null>} with `again`, a starter pack's card still without
 *   its pet, which the browser mustn't keep
 */
export async function getBundlePicture(code) {
    if (!getAllBundles().some(([, known]) => known === code)) return null;
    const loaded = gameContext["lime.utils.Assets"].getLibrary("default").cachedImages.h;
    const source = (path) => loaded[path].buffer.__srcCanvas ?? loaded[path].buffer.__srcImage;
    if (!loaded[picturePath(code)]) return null;
    try {
        if (code in offerCards) {
            const png = await drawOfferCard(offerCards[code], source);
            return isPetLate(OFFER_PETS[offerCards[code]]) ? { png, ...MONSTERS_LATE } : png;
        }
        const { width, height } = loaded[picturePath(code)];
        return await drawToPng(width, height, (pen) => pen.drawImage(source(picturePath(code)), 0, 0));
    } catch (error) {
        // A disposed or tainted image (Steam's file:// page, if it ever taints one), or an offers picture the game
        // hasn't loaded, shows the name instead.
        return noPicture(error);
    }
}
