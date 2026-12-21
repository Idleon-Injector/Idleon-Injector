/**
 * Small pictures from the running game's own files, several in one strip. Nothing is saved: the server hands the strip
 * to the menu.
 */

import { gameContext, itemDefs } from "../core/globals.js";

// The kinds of picture the menu may ask for, each a file name start in the game's assets/data. A name is the rest of
// the file name (card A0 is assets/data/CardsA0.png, card Blank the game's blank card, card-frame 3 CardsBorder3,
// item EquipmentHats38 the item's own icon, as the inventory shows it, talent 10 UISkillIcon10, royal 3 the Royal
// Armory's resource RGres3).
const KINDS = { card: "Cards", "card-frame": "CardsBorder", item: "", talent: "UISkillIcon", royal: "RGres" };
// Up to 32: the longest item id is 25 (EquipmentNametagReplica10, game of 2026-12-21).
const NAME = /^[A-Za-z0-9]{1,32}$/;
// About 5 ms for 40 cards in one strip (40 PNGs one by one: 40 ms), under a frame (checked 2026-12-21, character select).
const MOST_PICTURES = 40;

/**
 * Pictures of one kind side by side in one PNG, read from the game's loaded pictures (it loads every card picture at
 * start, checked 2026-12-21 at character select), as a data URL with each name's place in it (null for a name the
 * game has no picture of). Only a known kind, and names its own files have (Assets.exists): never a free path.
 * Null when the kind is unknown, no name has a picture, or the browser won't read the images back.
 *
 * An item is only an id the game's item list has, so the kind is no way to any other file in assets/data.
 *
 * @param {string} kind - a key of KINDS
 * @param {string[]} names - at most MOST_PICTURES
 * @returns {{ png: string, pictures: Array<{ x: number, width: number, height: number } | null> } | null}
 */
export function getGamePictures(kind, names) {
    if (!Object.prototype.hasOwnProperty.call(KINDS, kind) || !Array.isArray(names) || names.length > MOST_PICTURES)
        return null;
    const assets = gameContext["lime.utils.Assets"];
    const loaded = assets.getLibrary("default").cachedImages.h;
    const images = names.map((name) => {
        if (typeof name !== "string" || !NAME.test(name)) return null;
        if (kind === "item" && !Object.prototype.hasOwnProperty.call(itemDefs, name)) return null;
        const path = `assets/data/${KINDS[kind]}${name}.png`;
        return assets.exists(path) ? (loaded[path] ?? null) : null;
    });
    if (!images.some(Boolean)) return null;
    try {
        const strip = document.createElement("canvas");
        strip.width = images.reduce((sum, image) => sum + (image?.width ?? 0), 0);
        strip.height = Math.max(...images.map((image) => image?.height ?? 0));
        const pen = strip.getContext("2d");
        let x = 0;
        const pictures = images.map((image) => {
            if (!image) return null;
            pen.drawImage(image.buffer.__srcCanvas ?? image.buffer.__srcImage, x, 0);
            x += image.width;
            return { x: x - image.width, width: image.width, height: image.height };
        });
        return { png: strip.toDataURL("image/png"), pictures };
    } catch {
        // A disposed or tainted image (Steam's file:// page, if it ever taints one): the rows show no pictures.
        return null;
    }
}
