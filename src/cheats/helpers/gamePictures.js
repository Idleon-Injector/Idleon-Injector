/**
 * Small pictures from the running game's own files, several in one strip. Nothing is saved: the server hands the strip
 * to the menu.
 */

import { gameContext, itemDefs } from "../core/globals.js";
import { getMonsterStill } from "./petPictures.js";

// The kinds of picture that are files, each a file name start in the game's assets/data. A name is the rest of the file
// name (card A0 is assets/data/CardsA0.png, card Blank the game's blank card, card-frame 3 CardsBorder3, item
// EquipmentHats38 the item's own icon, as the inventory shows it, talent 10 UISkillIcon10, royal 3 the Royal Armory's
// resource RGres3). World 4's, each by the number its own screen draws it with (game 146, checked 2026-12-22): meal n
// (Meals[0][n]), spice n (Meals[3][n]), egg by rarity (Breeding[0][slot], from 1), breeding upgrade n (Breeding[2][n + 1]:
// the game's first upgrade has none), chip n (Lab[15][n]) and jewel n (Lab[14][n]).
const FILES = {
    card: "Cards",
    "card-frame": "CardsBorder",
    item: "",
    talent: "UISkillIcon",
    royal: "RGres",
    meal: "CookingMB",
    spice: "CookingSpice",
    egg: "PetEgg",
    "breeding-upgrade": "PetUpg",
    chip: "ConsoleChip",
    jewel: "ConsoleJwl",
    // World 5's and 7's, each by the number its own screen draws it with (game 146, checked 2026-12-22). World 5: god n,
    // artifact n (Sailing[3][n]), treasure n (Sailing[1][n]; island i's mark is its first, 1 + 2 * i), Gaming's import n and
    // plant ("a0": a letter for its colour, then its form). hole: "UIbuildUpg3" (a schematic), "UIvillager2", "POI4" (a
    // cavern), "WellFill1", "HarpNote0", "LampUpg0" (a wish), "Jar0", "JarR0" (a rupie), "JarC0" (a collectible),
    // "FountainCoin0", "FountainUpg0_1", "Gshape0".
    god: "DivGod",
    artifact: "Arti",
    treasure: "SailT",
    import: "GamingItem",
    plant: "GamingPlant",
    hole: "Hole",
    // World 7: cave "Door3" and "Rocka0" (an object: "_" for the first cave, then a, b, c, and its number), shop upgrade n
    // (SpelunkUpg[n]), legend talent n (Spelunky[26][n]), reef coral "z1", "A1" to "D1", Minehead upgrade n, observation n
    // (Occurrences[n]). sushi: "12" (a tier), "Upg3", "Button7" (salt); jelly: "Upg3", "Unit0" (a cell); menagerie:
    // "IconY3" (a mission), "IconO3" (an unlock), "IconP3" (a boost), "Jelly1".
    cave: "Cave",
    "legend-talent": "LegendTalentIcon",
    reef: "Reef",
    minehead: "MineUpg",
    observation: "ResObj",
    sushi: "Sushi",
    jelly: "Jelly",
    menagerie: "Mena",
};
// Files with words on them: how much of each is the picture (a villager's face, left of its name; an unlock's icon, above
// its page's name).
const WORDLESS = [
    { start: "HoleUIvillager", width: 64 },
    { start: "MenaIconO", height: 46 },
];
// The Death Note's skulls are letters of one of the game's fonts (Objects5): its Death Note writes "0" for the Normal
// skull up to "7" for the Eclipse one, in font 474 (checked 2026-12-21).
const SKULL_FONT = 474;
// The world map's place dots are letters too, of font 106 (checked 2026-12-22): you are here, open, and not open yet, and
// a town's two.
const DOT_FONT = 106;
const DOTS = { here: "'", open: "[", locked: "]", townhere: "\u00a5", townopen: "\u20b9" };
// The menu pages' own pictures, by name. PAGE_FILES are a file each in assets/data; the ones in TOWN stand in the game's
// towns, each the first frame of one animation of one of the game's sprites. The cards, items and other kinds above
// cover the rest of the pages (Cards: card A0, Stamps: item StampA1). Checked 2026-12-22 (web, game 146).
const PAGE_FILES = (
    "ClassIcons1 ClassIcons2 ClassIcons14 ClassIcons16 ClassIcons29 ClassIcons40 ClassIcons48 ClassIcons49 " +
    "ClassIcons50 ClassIcons52 ClassIcons53 ClassIcons54 ClassIcons55 ClassIcons57 ClassIcons58 ClassIcons59 ClassIcons60 " +
    "ClassIcons61 Pigbank BribeW PachiBall0 ConTower2 HoleUIvillager0 Boss6 LumiJel W7_fish MineH30 Sushi29 " +
    "ClassSwap VaultBut DG_Gift0 UImapsel UImapselB PetDeadCell"
).split(" ");
const TOWN = {
    Scenery: "Anvil Furnace StatueMan DesAnv Printer Refinery SaltLick PrayRock Books Kitchen Chest",
    Scenery2: "Doggy Skull Raft Weekly1 AC Mirror RiftRock Tome Computer Slab bs Owl Kangaroo Seal",
    Scenery3: "OreMunchA Hatrack Hatrack2 LilC JellyCube butler Whale CoralBoi ButtonG Ballot2",
    NPCs: "Telescope Postboy_Pablob Zenelith Musselini Glimbo Grasslands_Gary",
    Portal: "green orange blue purple red w6 w7",
};
// The big pictures: the worlds' backgrounds the menu shows and the worlds' maps, World 1 to 7.
const BACKGROUNDS = "6bg 14bg 16bg 8bg 24bg 29bg 32bg UImap1 UImap2 UImap3 UImap4 UImap5 UImap6 UImap7".split(" ");
// Up to 32: the longest item id is 25 (EquipmentNametagReplica10, game of 2026-12-21).
const NAME = /^\w{1,32}$/;
// About 5 ms for 40 cards in one strip (40 PNGs one by one: 40 ms), under a frame (checked 2026-12-21, character select).
const MOST_PICTURES = 40;

const sourceOf = (image) => image.buffer.__srcCanvas ?? image.buffer.__srcImage;

/** A file of the game's loaded pictures (it loads every card picture at start), only one its own files have. */
const filePicture = (path) => {
    const assets = gameContext["lime.utils.Assets"];
    const image = assets.exists(path) ? assets.getLibrary("default").cachedImages.h[path] : null;
    return image ? { source: sourceOf(image), x: 0, y: 0, width: image.width, height: image.height } : null;
};

/**
 * Something that stands in a town, from anywhere: the sprite's list of animations says which sheet of frames has that
 * name, and the sheets are loaded pictures like any other, so the town and its sprite needn't be loaded.
 */
const spritePicture = (spriteName, name, frame = 0) => {
    const data = gameContext["com.stencyl.Data"].get();
    const id = data.resourceNameLookup.h[`Sprite_${spriteName}`];
    if (id === undefined) return null;
    const MbsSprite = gameContext["com.stencyl.io.mbs.actortype.MbsSprite"];
    const sprite = new MbsSprite(data.resourceListMbs);
    sprite.setAddress(data.resourceListMbs.readInt(data.resourceLookup.h[id] + 4));
    const animations = sprite.getAnimations();
    for (let i = 0; i < animations.length(); i++) {
        const animation = animations.getNextObject();
        if (animation.getName() !== name) continue;
        const sheet = filePicture(`assets/graphics/1x/sprite-${id}-${animation.getId()}.png`);
        const across = animation.getAcross();
        const down = animation.getDown();
        if (!sheet || frame >= across * down) return null;
        const width = sheet.width / across;
        const height = sheet.height / down;
        return { ...sheet, x: (frame % across) * width, y: Math.floor(frame / across) * height, width, height };
    }
    return null;
};

/** One of TOWN's, as it stands there first. */
const townPicture = (name) => {
    const spriteName = Object.keys(TOWN).find((key) => TOWN[key].split(" ").includes(name));
    return spriteName ? spritePicture(spriteName, name) : null;
};

/** A captain by rarity (Captains[slot][0]): the game stands each one 18 frames after the one before (checked 2026-12-22). */
const captainPicture = (rarity) =>
    /^\d$/.test(rarity) ? spritePicture("Scenery2", "Captain", 18 * Number(rarity)) : null;

/** A boat by the frame the game shows for its levels (_customBlock_Sailing "BoatFrame"). */
const boatPicture = (frame) => (/^\d$/.test(frame) ? spritePicture("Scenery2", "CaptBoat", Number(frame)) : null);

/** A file of one of FILES' kinds, without the words some have on them. */
const kindPicture = (kind, name) => {
    const file = `${FILES[kind]}${name}`;
    const image = filePicture(`assets/data/${file}.png`);
    const cut = image && WORDLESS.find(({ start }) => file.startsWith(start));
    if (!cut) return image;
    const [width, height] = [image.width, image.height];
    return { ...image, width: Math.min(width, cut.width ?? width), height: Math.min(height, cut.height ?? height) };
};

/**
 * A world's background or map as the game's own file (20 to 210 KB). Drawing it like the others would hold the game up
 * for 30 to 60 ms, and make a PNG of 0.7 to 1.3 MB of a background.
 */
const backgroundFile = (name) => {
    if (!BACKGROUNDS.includes(name)) return null;
    const path = `assets/data/${name}.png`;
    const picture = filePicture(path);
    const file = picture && gameContext["lime.utils.Assets"].getLibrary("default").getBytes(path);
    if (!file) return null;
    let text = "";
    for (let at = 0; at < file.b.length; at += 8192) text += String.fromCharCode(...file.b.subarray(at, at + 8192));
    return {
        png: `data:image/png;base64,${btoa(text)}`,
        pictures: [{ x: 0, width: picture.width, height: picture.height }],
    };
};

/** A letter of one of the game's fonts: its place on the font's sheet. */
const letterPicture = (resource, letter) => {
    const font = resource?.font;
    const glyph = font?._glyphs.h[letter.charCodeAt(0)];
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

/** A Death Note skull, "0" to "7". */
const skullPicture = (name) =>
    /^[0-7]$/.test(name) ? letterPicture(gameContext["com.stencyl.Data"].get().resources.get(SKULL_FONT), name) : null;

/** One of the world map's place dots. The game has their font loaded from the start; asking for it here never loads it. */
const dotPicture = (name) =>
    Object.prototype.hasOwnProperty.call(DOTS, name)
        ? letterPicture(gameContext["com.stencyl.Data"].get().resources.map.h[DOT_FONT], DOTS[name])
        : null;

/**
 * Pictures of one kind side by side in one PNG, read from the game's loaded pictures (checked 2026-12-21 at character
 * select), as a data URL with each name's place in it (null for a name the game has no picture of). Only a known kind,
 * and names its own files or font have: never a free path.
 * Null when the kind is unknown, no name has a picture, or the browser won't read the images back.
 *
 * An item is only an id the game's item list has, and a page's picture, a town's or a background only one of the names
 * above, so those kinds are no way to any other file. A mob is a monster by its key (frogG), standing still.
 *
 * @param {string} kind - a key of FILES, "mob", "skull", "dot", "page", "town", "captain", "boat" or "background"
 * @param {string[]} names - at most MOST_PICTURES; one for a background, which comes as its own file
 * @returns {{ png: string, pictures: Array<{ x: number, width: number, height: number } | null> } | null}
 */
export function getGamePictures(kind, names) {
    const known =
        ["mob", "skull", "dot", "page", "town", "captain", "boat", "background"].includes(kind) ||
        Object.prototype.hasOwnProperty.call(FILES, kind);
    if (!known || !Array.isArray(names) || names.length > MOST_PICTURES) return null;
    try {
        if (kind === "background") return names.length === 1 ? backgroundFile(names[0]) : null;
        const images = names.map((name) => {
            if (typeof name !== "string" || !NAME.test(name)) return null;
            if (kind === "item" && !Object.prototype.hasOwnProperty.call(itemDefs, name)) return null;
            if (kind === "mob") return getMonsterStill(name);
            if (kind === "skull") return skullPicture(name);
            if (kind === "dot") return dotPicture(name);
            if (kind === "town") return townPicture(name);
            if (kind === "captain") return captainPicture(name);
            if (kind === "boat") return boatPicture(name);
            if (kind === "page") return PAGE_FILES.includes(name) ? filePicture(`assets/data/${name}.png`) : null;
            return kindPicture(kind, name);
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
