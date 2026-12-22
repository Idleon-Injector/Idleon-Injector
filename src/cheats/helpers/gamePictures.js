/**
 * Small pictures from the running game's own files, several in one strip. Nothing is saved: the server hands the strip
 * to the menu.
 */

import { gameContext, itemDefs } from "../core/globals.js";

// The kinds of picture that are files, each a file name start in the game's assets/data. A name is the rest of the file
// name (card A0 is assets/data/CardsA0.png, card Blank the game's blank card, card-frame 3 CardsBorder3, item
// EquipmentHats38 the item's own icon, as the inventory shows it, talent 10 UISkillIcon10, royal 3 the Royal Armory's
// resource RGres3).
const FILES = { card: "Cards", "card-frame": "CardsBorder", item: "", talent: "UISkillIcon", royal: "RGres" };
// The Death Note's skulls are letters of one of the game's fonts (Objects5): its Death Note writes "0" for the Normal
// skull up to "7" for the Eclipse one, in font 474 (checked 2026-12-21).
const SKULL_FONT = 474;
// Up to 32: the longest item id is 25 (EquipmentNametagReplica10, game of 2026-12-21).
const NAME = /^[A-Za-z0-9]{1,32}$/;
// About 5 ms for 40 cards in one strip (40 PNGs one by one: 40 ms), under a frame (checked 2026-12-21, character select).
const MOST_PICTURES = 40;

const sourceOf = (image) => image.buffer.__srcCanvas ?? image.buffer.__srcImage;

/** A file of the game's loaded pictures (it loads every card picture at start), only one its own files have. */
const filePicture = (path) => {
    const assets = gameContext["lime.utils.Assets"];
    const image = assets.exists(path) ? assets.getLibrary("default").cachedImages.h[path] : null;
    return image ? { source: sourceOf(image), x: 0, y: 0, width: image.width, height: image.height } : null;
};

/** A Death Note skull, "0" to "7": its letter's place on the font's sheet. */
const skullPicture = (name) => {
    if (!/^[0-7]$/.test(name)) return null;
    const font = gameContext["com.stencyl.Data"].get().resources.get(SKULL_FONT)?.font;
    const glyph = font?._glyphs.h[name.charCodeAt(0)];
    const place = glyph && font._tileset.__data[glyph.tileID];
    return place
        ? {
              source: sourceOf(font._tileset.__bitmapData.image),
              x: place.x,
              y: place.y,
              width: place.width,
              height: place.height,
          }
        : null;
};

/**
 * Pictures of one kind side by side in one PNG, read from the game's loaded pictures (checked 2026-12-21 at character
 * select), as a data URL with each name's place in it (null for a name the game has no picture of). Only a known kind,
 * and names its own files or font have: never a free path.
 * Null when the kind is unknown, no name has a picture, or the browser won't read the images back.
 *
 * An item is only an id the game's item list has, so the kind is no way to any other file in assets/data.
 *
 * @param {string} kind - a key of FILES, or "skull"
 * @param {string[]} names - at most MOST_PICTURES
 * @returns {{ png: string, pictures: Array<{ x: number, width: number, height: number } | null> } | null}
 */
export function getGamePictures(kind, names) {
    const known = kind === "skull" || Object.prototype.hasOwnProperty.call(FILES, kind);
    if (!known || !Array.isArray(names) || names.length > MOST_PICTURES) return null;
    try {
        const images = names.map((name) => {
            if (typeof name !== "string" || !NAME.test(name)) return null;
            if (kind === "item" && !Object.prototype.hasOwnProperty.call(itemDefs, name)) return null;
            return kind === "skull" ? skullPicture(name) : filePicture(`assets/data/${FILES[kind]}${name}.png`);
        });
        if (!images.some(Boolean)) return null;
        const strip = document.createElement("canvas");
        strip.width = images.reduce((sum, image) => sum + (image?.width ?? 0), 0);
        strip.height = Math.max(...images.map((image) => image?.height ?? 0));
        const pen = strip.getContext("2d");
        let at = 0;
        const pictures = images.map((image) => {
            if (!image) return null;
            const { source, x, y, width, height } = image;
            pen.drawImage(source, x, y, width, height, at, 0, width, height);
            at += width;
            return { x: at - width, width, height };
        });
        return { png: strip.toDataURL("image/png"), pictures };
    } catch {
        // A disposed or tainted image (Steam's file:// page, if it ever taints one), or a font not loaded the way it
        // was: the rows show no pictures.
        return null;
    }
}
