// Small pictures from the game's own files in one strip (src/cheats/helpers/gamePictures.js), on stand-in images: no
// game picture is ever in the repo or its tests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";

const globals = await importRepo("src/cheats/core/globals.js");
const { drawGamePictures, getGamePictures } = await importRepo("src/cheats/helpers/gamePictures.js");
const { getMonsterPicture } = await importRepo("src/cheats/helpers/petPictures.js");
const { getBundlePicture } = await importRepo("src/cheats/helpers/bundles.js");

// A stand-in picture as the game keeps one: lime's image, its browser image in buffer.__srcImage.
const picture = (label, width, height) => ({ width, height, buffer: { __srcImage: { label } } });
const files = {
    "assets/data/CardsA0.png": picture("A0", 28, 36),
    "assets/data/CardsB3.png": picture("B3", 28, 36),
    "assets/data/CardsBlank.png": picture("Blank", 28, 36),
    "assets/data/CardsBorder2.png": picture("Border2", 31, 43),
    "assets/data/CardSet0.png": picture("Set0", 28, 36),
    // In the game's files but not loaded.
    "assets/data/CardsC9.png": null,
    "assets/data/BribeOafk.png": picture("BribeOafk", 315, 80),
    "assets/data/ForgeB.png": picture("ForgeB", 114, 100),
    "assets/data/ExaltFrag.png": picture("ExaltFrag", 31, 22),
    "assets/data/SignStar2a.png": picture("SignStar2a", 30, 30),
    "assets/data/Coins5.png": picture("Coins5", 21, 21),
    "assets/data/EquipmentHats38.png": picture("Hats38", 36, 36),
    "assets/data/StampA1.png": picture("StampA1", 30, 30),
    "assets/data/EquipmentNametagReplica10.png": picture("Nametag", 40, 20),
    "assets/data/UISkillIcon10.png": picture("Talent10", 40, 40),
    "assets/data/RGres3.png": picture("Royal3", 26, 24),
    "assets/data/CookingMB73.png": picture("Meal73", 82, 56),
    "assets/data/CookingSpice0.png": picture("Spice0", 36, 36),
    "assets/data/PetEgg11.png": picture("Egg11", 38, 43),
    "assets/data/PetUpg11.png": picture("Upgrade11", 133, 96),
    "assets/data/ConsoleChip21.png": picture("Chip21", 42, 42),
    "assets/data/ConsoleJwl20.png": picture("Jewel20", 66, 66),
    "assets/data/VaultUpg89.png": picture("VaultUpg89", 51, 56),
    "assets/data/EventShopBuy72.png": picture("EventShopBuy72", 40, 40),
    "assets/data/VoteBon34.png": picture("VoteBon34", 26, 26),
    "assets/data/MeritBon27.png": picture("MeritBon27", 26, 26),
    "assets/data/TaskAchA1.png": picture("TaskAchA1", 43, 43),
    "assets/data/ClassIcons42.png": picture("ClassIcons42", 38, 36),
    "assets/data/BubbaSmokedmeat4.png": picture("BubbaSmokedmeat4", 16, 60),
    "assets/data/RooReset4.png": picture("RooReset4", 46, 40),
    "assets/data/GrimoireUpg51.png": picture("GrimoireUpg51", 43, 43),
    "assets/data/Bone0_x1.png": picture("Bone0_x1", 36, 36),
    "assets/data/CompassUpg119.png": picture("CompassUpg119", 57, 57),
    "assets/data/Dust4_x1.png": picture("Dust4_x1", 36, 36),
    "assets/data/ArcaneUpg58.png": picture("ArcaneUpg58", 43, 43),
    "assets/data/Tach5_x1.png": picture("Tach5_x1", 36, 36),
    "assets/data/RAupg82.png": picture("RAupg82", 48, 48),
    "assets/data/Atom16.png": picture("Atom16", 100, 81),
    "assets/data/Prayer24.png": picture("Prayer24", 78, 78),
    "assets/data/ConTowerB26.png": picture("Building26", 66, 66),
    "assets/data/FarmCrop329.png": picture("Crop329", 20, 20),
    "assets/data/FarmCropBean.png": picture("Bean", 20, 20),
    "assets/data/RankUpg19.png": picture("Rank19", 47, 43),
    "assets/data/FarmStickerB0.png": picture("Sticker0", 80, 80),
    "assets/data/FarmPlant42.png": picture("Plant42", 86, 78),
    "assets/data/FarmStickerM6.png": picture("Megacrop6", 40, 40),
    "assets/data/RankStar6.png": picture("Star6", 86, 22),
    "assets/data/GamingFert.png": picture("Garden", 600, 150),
    "assets/data/GamingMut.png": picture("Mutation", 40, 40),
    "assets/data/Cooking_x1.png": picture("Ladle", 36, 36),
    "assets/data/CookingF1.png": picture("Flame", 13, 16),
    "assets/data/CookingNew.png": picture("New", 60, 30),
    "assets/data/GemP43.png": picture("GemP43", 70, 70),
    "assets/data/GemP53.png": picture("GemP53", 70, 70),
    "assets/data/NjUpgI16.png": picture("Ninja16", 4, 2),
    "assets/data/NjUpgI17.png": picture("Ninja17", 4, 2),
    "assets/data/NjJupg43.png": picture("Jade43", 132, 78),
    "assets/data/NjTrP22.png": picture("Charm22", 56, 56),
    "assets/data/SumUpgIc81.png": picture("Summon81", 42, 42),
    "assets/data/SummC8.png": picture("Stone8", 25, 26),
    "assets/data/StatueG4.png": picture("Statue4Gold", 41, 50),
    "assets/data/aUpgradesO12.png": picture("BubbleO12", 70, 70),
    "assets/data/Liquid1_x1.png": picture("Liquid1", 36, 36),
    "assets/data/aSiga23.png": picture("Sigil23", 36, 36),
    "assets/data/UIboxUpg8.png": picture("Box8", 96, 80),
    "assets/data/PachiShopICON39.png": picture("Arcade39", 62, 62),
    "assets/data/PachiBall0.png": picture("Ball", 22, 22),
    "assets/data/PachiShopBG.png": picture("ArcadeShop", 858, 470),
    "assets/data/UImain_a.png": picture("BarA", 960, 66),
    "assets/data/WeekShop.png": picture("WeekShop", 359, 448),
    "assets/data/aVials6.png": picture("Vial6", 104, 120),
    "assets/data/aVialsOverlay6.png": picture("VialOverlay6", 104, 104),
    "assets/data/aEmptyCauldronB3.png": picture("Cauldron3", 148, 88),
    "assets/data/aBubbles05.png": picture("Brew05", 110, 58),
    "assets/data/IslandSail0.png": picture("IslandSail0", 61, 37),
    "assets/data/aSigLOCK.png": picture("SigilLock", 37, 37),
    "assets/data/KillsSkullB.png": picture("KillsSkullB", 24, 26),
    "assets/data/Island0_x1.png": picture("Garbage", 36, 36),
    "assets/data/UImain_c.png": picture("BarC", 960, 66),
    "assets/data/DivGod0.png": picture("God0", 78, 78),
    "assets/data/GamingPlanta0.png": picture("Planta0", 40, 44),
    "assets/data/HoleUIbuildUpg3.png": picture("Schematic3", 60, 60),
    "assets/data/HoleUIvillager0.png": picture("Villager0", 303, 64),
    "assets/data/CaveRock_0.png": picture("Rock_0", 28, 14),
    "assets/data/MenaIconO0.png": picture("Unlock0", 44, 55),
    "assets/data/MenaIconP0.png": picture("Boost0", 42, 55),
    "assets/data/BubbaHappyIcon2.png": picture("Happy2", 88, 58),
    "assets/data/ClassIcons49.png": picture("Saw", 38, 36),
    "assets/data/DG_Gift0.png": picture("Gift", 77, 72),
    "assets/data/6bg.png": picture("World1", 1200, 674),
    // Two sheets of frames the game's sprites have by number: 3 across and 2 down, and a single one.
    "assets/graphics/1x/sprite-84-36.png": picture("Pablob", 90, 40),
    "assets/graphics/1x/sprite-54-19.png": picture("Spikes", 112, 105),
    "assets/graphics/1x/sprite-359-42.png": picture("Raft", 70, 64),
    "assets/graphics/1x/sprite-359-19.png": picture("Captains", 324, 385),
    "assets/graphics/1x/sprite-359-20.png": picture("Boats", 135, 120),
    "assets/graphics/1x/sprite-359-46.png": picture("RiftBonuses", 160, 156),
    "assets/graphics/1x/sprite-673-58.png": picture("Statues", 390, 510),
    "assets/graphics/1x/sprite-673-49.png": picture("Fires", 376, 329),
    "assets/data/Sushi12.png": picture("Sushi12", 40, 40),
    "assets/data/Cog1B2.png": picture("Cog1B2", 36, 36),
    "assets/data/SummMob7.png": picture("SummMob7", 70, 66),
    "assets/graphics/1x/sprite-84-7.png": picture("Scripticus", 207, 156),
    "assets/data/Dream_Cloud.png": picture("Dream_Cloud", 60, 40),
    "assets/data/Dream_Cloud2.png": picture("Dream_Cloud2", 60, 44),
    // A picture in assets/data that is no item's icon.
    "assets/data/Secret.png": picture("Secret", 10, 10),
};
// A stand-in for the game's font 474: its letters "0", "7" and "8" (the Normal, Eclipse and Celestial skulls) on one
// sheet, and a "9" that is no skull.
const fontSheet = { buffer: { __srcImage: { label: "font474" } } };
const fonts = {
    474: {
        font: {
            _glyphs: { h: { 48: { tileID: 3 }, 55: { tileID: 9 }, 56: { tileID: 10 }, 57: { tileID: 10 } } },
            _tileset: {
                __bitmapData: { image: fontSheet },
                __data: {
                    3: { x: 40, y: 5, width: 22, height: 23 },
                    9: { x: 90, y: 5, width: 24, height: 20 },
                    10: { x: 120, y: 5, width: 26, height: 21 },
                },
            },
        },
    },
};
// The fonts of the Sushi Station's signs, each a letter of its own; the Bucks one also has the letter of the Fuel sign.
for (const [id, letters] of [
    [472, [0x7b52, 0x501f]],
    [223, [0x501f]],
    [650, [0x8077]],
])
    fonts[id] = {
        font: {
            _glyphs: { h: Object.fromEntries(letters.map((letter, i) => [letter, { tileID: i }])) },
            _tileset: {
                __bitmapData: { image: { buffer: { __srcImage: { label: `font${id}` } } } },
                __data: letters.map((_, i) => ({ x: 10 * i, y: 2, width: 24 - i, height: 22 })),
            },
        },
    };
// Equinox's font: its first upgrade "a" and its last "n".
fonts[221] = {
    font: {
        _glyphs: { h: { 97: { tileID: 0 }, 109: { tileID: 1 }, 110: { tileID: 1 } } },
        _tileset: {
            __bitmapData: { image: { buffer: { __srcImage: { label: "font221" } } } },
            __data: [
                { x: 4, y: 6, width: 50, height: 48 },
                { x: 60, y: 6, width: 52, height: 46 },
            ],
        },
    },
};
// Font 106, loaded: its letters "[" (an open place) and U+20B9 (an open town).
const loadedFonts = {
    106: {
        font: {
            _glyphs: { h: { 91: { tileID: 1 }, 8377: { tileID: 2 } } },
            _tileset: {
                __bitmapData: { image: { buffer: { __srcImage: { label: "font106" } } } },
                __data: { 1: { x: 3, y: 94, width: 23, height: 18 }, 2: { x: 185, y: 4, width: 29, height: 24 } },
            },
        },
    },
};
// A stand-in for the game's list of sprites, as its MbsSprite reads it: each sprite's animations at an address, by name.
// Owl's sheet isn't loaded, Secret isn't one of the menu's, and Portal is gone from this game.
const animation = (id, name, across, down) => ({
    getId: () => id,
    getName: () => name,
    getAcross: () => across,
    getDown: () => down,
});
const sprites = {
    840: [animation(35, "Secret", 1, 1), animation(36, "Postboy_Pablob", 3, 2), animation(7, "Scripticus", 3, 3)],
    540: [animation(19, "SpikeTrap", 4, 3)],
    3590: [
        animation(42, "Raft", 1, 1),
        animation(85, "Owl", 3, 3),
        animation(19, "Captain", 12, 11),
        animation(20, "CaptBoat", 3, 3),
        animation(46, "RiftBonus", 4, 4),
    ],
    6730: [animation(57, "RGstatC", 3, 3), animation(58, "RGstat", 3, 3), animation(49, "Charfire", 8, 7)],
};
class MbsSprite {
    setAddress(address) {
        this.list = sprites[address];
    }
    getAnimations() {
        let next = 0;
        return { length: () => this.list.length, getNextObject: () => this.list[next++] };
    }
}
// The game's sprite of every monster, once it has loaded it: frogG fills 20x10 of its 30x20 frames, from 5,8.
const frogFrame = { image: { buffer: { __srcCanvas: { label: "frogG", width: 30, height: 20 } } }, readable: true };
const monsterSprite = {
    animations: { h: { 0: { animName: "frogG", frames: [frogFrame, frogFrame], durations: [100, 100] } } },
};
let bytesOf = () => ({ b: Uint8Array.from([137, 80, 78, 71]) });
globals.registerCommonVariables({
    "com.stencyl.Data": {
        get: () => ({
            // Fonts the game has loaded are in the map; get would load one.
            resources: { get: (id) => (id === 2 ? monsterSprite : fonts[id]), map: { h: loadedFonts } },
            resourceNameLookup: {
                h: { Sprite_NPCs: 84, Sprite_Scenery: 54, Sprite_Scenery2: 359, Sprite_Scenery3: 673 },
            },
            resourceLookup: { h: { 54: 536, 84: 836, 359: 3586, 673: 6726 } },
            resourceListMbs: { readInt: (at) => at },
        }),
    },
    "com.stencyl.io.mbs.actortype.MbsSprite": MbsSprite,
    "com.stencyl.Engine": {
        engine: {
            gameAttributes: {
                h: {
                    // Items the game knows; EquipmentHats1 has no picture in its files.
                    ItemDefinitionsGET: {
                        h: {
                            EquipmentHats38: { h: {} },
                            StampA1: { h: {} },
                            EquipmentNametagReplica10: { h: {} },
                            EquipmentHats1: { h: {} },
                        },
                    },
                    MonsterDefinitionsGET: { h: { frogG: { h: { MovingFrame: 2 } }, mushG: { h: {} } } },
                    CustomLists: { h: { CompanionDB: { 128: ["frogG"] } } },
                },
            },
        },
    },
    "scripts.CustomMapsREAL": { GemPopupBundleMessages: () => ({ h: {} }) },
    "lime.utils.Assets": {
        exists: (path) => path in files,
        getLibrary: () => ({
            cachedImages: { h: Object.fromEntries(Object.entries(files).filter(([, image]) => image)) },
            getBytes: (path) => bytesOf(path),
        }),
    },
});

// A canvas that writes down what's drawn where; its "PNG" is that list. A read of the whole of it has the marks drawToRead
// puts on its first and last pixel, unless the card fails (`reads`: what the next ones hand over instead).
let taint = false;
const reads = [];
let asked = 0; // how many reads there were
const readWhole = (width, height, marks, drawn) => {
    // A mob's frame (30x20) isn't full to its edges: it stands in the middle.
    const isMob = (i) => i % width >= 5 && i % width < 25 && i >= 9 * width && i < 19 * width;
    const inked = drawn.some((one) => !one.startsWith("-"));
    const data = new Uint8ClampedArray(width * height * 4);
    if (inked) data.forEach((_, i) => (data[i] = width !== 30 || height !== 22 || isMob(i >> 2) ? 255 : 0));
    for (const [x, y, colour] of marks) data.set([...colour.match(/\d+/g), 255], (y * width + x) * 4);
    return { data, drawn: drawn.filter((one) => !one.startsWith("-")) };
};
// The pixels a picture with a painted-in tile has; what's put back is written down as how solid each one is.
let tiled = null;
globalThis.createImageBitmap = async ({ drawn }) => ({ drawn: [...drawn] });
globalThis.document = {
    createElement: () => {
        let drawn = [];
        const marks = [];
        const pen = {
            fillStyle: "",
            save() {},
            restore() {},
            translate() {},
            drawImage: (image, sx, sy, width, height, x, y) =>
                drawn.push(`${image.label}${sx || sy ? `[${sx},${sy}]` : ""}@${x},${y}`),
            fillRect: (x, y) => marks.push([x, y, pen.fillStyle]),
            getImageData: (x, y, width, height) => {
                asked++;
                if (marks.length)
                    return reads.shift()?.(width, height, marks) ?? readWhole(width, height, marks, drawn);
                return (
                    tiled ?? {
                        data: Uint32Array.from({ length: width * height }, (_, i) =>
                            i % width >= 5 && i % width < 25 && i >= 8 * width && i < 18 * width ? 0xff0000ff : 0
                        ),
                    }
                );
            },
            clearRect: (x, y, width, height) => drawn.push(`-${width}x${height}@${x},${y}`),
            putImageData: (pixels, x, y) => {
                if (pixels.drawn) drawn = [...pixels.drawn];
                else drawn.push(`${pixels.data.filter((_, i) => i % 4 === 3)}@${x},${y}`);
            },
        };
        return {
            width: 0,
            height: 0,
            getContext: (kind) =>
                kind === "bitmaprenderer" ? { transferFromImageBitmap: (bitmap) => (drawn = bitmap.drawn) } : pen,
            toDataURL(type) {
                if (taint) throw new Error("SecurityError: tainted canvas");
                return `data:${type};${this.width}x${this.height};${drawn.join(" ")}`;
            },
        };
    },
};

test("cards side by side in one strip, each name's place in it, null for one the game has no picture of", async () => {
    assert.deepEqual(await getGamePictures("card", ["A0", "ZZ9", "Blank", "C9", "B3"]), {
        png: "data:image/png;84x36;A0@0,0 Blank@28,0 B3@56,0",
        pictures: [
            { x: 0, width: 28, height: 36 },
            null, // not in the game's files
            { x: 28, width: 28, height: 36 },
            null, // in its files, not loaded
            { x: 56, width: 28, height: 36 },
        ],
    });
    assert.deepEqual(await getGamePictures("card-frame", ["2"]), {
        png: "data:image/png;31x43;Border2@0,0",
        pictures: [{ x: 0, width: 31, height: 43 }],
    });
    // A card region by its own picture, the one file whose name goes on differently (CardSet, not CardsSet).
    assert.deepEqual(await getGamePictures("card-set", ["0", "99"]), {
        png: "data:image/png;28x36;Set0@0,0",
        pictures: [{ x: 0, width: 28, height: 36 }, null],
    });
});

test("Death Note skulls are letters 0 to 8 of the game's font, cut from its sheet; only those letters", async () => {
    assert.deepEqual(await getGamePictures("skull", ["0", "3", "7"]), {
        png: "data:image/png;46x23;font474[40,5]@0,0 font474[90,5]@22,0",
        pictures: [
            { x: 0, width: 22, height: 23 },
            null, // a letter the font hasn't
            { x: 22, width: 24, height: 20 },
        ],
    });
    assert.deepEqual((await getGamePictures("skull", ["8"])).pictures, [{ x: 0, width: 26, height: 21 }]);
    assert.equal(await getGamePictures("skull", ["9", "A0", "_"]), null);
    delete fonts[474];
    try {
        assert.equal(await getGamePictures("skull", ["0"]), null, "a font the game hasn't loaded");
    } finally {
        fonts[474] = { font: { _glyphs: { h: {} }, _tileset: { __bitmapData: { image: fontSheet }, __data: {} } } };
    }
});

test("Equinox's upgrades are letters a to m of the game's font, and a dream's cloud one of its two files", async () => {
    assert.deepEqual(await getGamePictures("dream", ["Upg0", "Upg12", "Upg13", "Cloud", "Cloud2", "toString"]), {
        png: "data:image/png;222x48;font221[4,6]@0,0 font221[60,6]@50,0 Dream_Cloud@102,0 Dream_Cloud2@162,0",
        pictures: [
            { x: 0, width: 50, height: 48 },
            { x: 50, width: 52, height: 46 },
            null, // the fourteenth has an empty letter
            { x: 102, width: 60, height: 40 },
            { x: 162, width: 60, height: 44 },
            null,
        ],
    });
});

test("the world map's place dots are letters of a font the game has loaded; asking never loads it", async () => {
    assert.deepEqual(await getGamePictures("dot", ["open", "locked", "townopen", "toString", "["]), {
        png: "data:image/png;52x24;font106[3,94]@0,0 font106[185,4]@23,0",
        pictures: [
            { x: 0, width: 23, height: 18 },
            null, // a letter the font hasn't
            { x: 23, width: 29, height: 24 },
            null,
            null,
        ],
    });
    const font = loadedFonts[106];
    delete loadedFonts[106];
    try {
        assert.equal(await getGamePictures("dot", ["open"]), null, "a font the game hasn't loaded");
    } finally {
        loadedFonts[106] = font;
    }
});

test("World 4's pictures: a meal, a spice, an egg by its rarity, a breeding upgrade, a chip and a jewel", async () => {
    for (const [kind, name, label, width, height] of [
        ["meal", "73", "Meal73", 82, 56],
        ["spice", "0", "Spice0", 36, 36],
        ["egg", "11", "Egg11", 38, 43],
        ["breeding-upgrade", "11", "Upgrade11", 133, 96],
        ["chip", "21", "Chip21", 42, 42],
        ["jewel", "20", "Jewel20", 66, 66],
    ]) {
        assert.deepEqual(await getGamePictures(kind, [name, "99"]), {
            png: `data:image/png;${width}x${height};${label}@0,0`,
            pictures: [{ x: 0, width, height }, null],
        });
    }
    assert.equal(await getGamePictures("egg", ["0"]), null, "an empty egg slot");
});

test("the Account's and the Classes' pictures, each kind's own files", async () => {
    for (const [kind, name, label, width, height] of [
        ["vault", "89", "VaultUpg89", 51, 56],
        ["event-shop", "72", "EventShopBuy72", 40, 40],
        ["ballot", "34", "VoteBon34", 26, 26],
        ["meritocracy", "27", "MeritBon27", 26, 26],
        ["task", "AchA1", "TaskAchA1", 43, 43],
        ["class", "42", "ClassIcons42", 38, 36],
        ["bubba", "Smokedmeat4", "BubbaSmokedmeat4", 16, 60],
        ["poppy", "Reset4", "RooReset4", 46, 40],
        ["grimoire", "51", "GrimoireUpg51", 43, 43],
        ["bone", "0_x1", "Bone0_x1", 36, 36],
        ["compass", "119", "CompassUpg119", 57, 57],
        ["dust", "4_x1", "Dust4_x1", 36, 36],
        ["tesseract", "58", "ArcaneUpg58", 43, 43],
        ["tachyon", "5_x1", "Tach5_x1", 36, 36],
        ["armory", "82", "RAupg82", 48, 48],
    ]) {
        assert.deepEqual(await getGamePictures(kind, [name, "999"]), {
            png: `data:image/png;${width}x${height};${label}@0,0`,
            pictures: [{ x: 0, width, height }, null],
        });
    }
});

test("World 3's and 6's pictures, each by the number its own screen draws it with", async () => {
    for (const [kind, name, label, width, height] of [
        ["atom", "16", "Atom16", 100, 81],
        ["prayer", "24", "Prayer24", 78, 78],
        ["building", "26", "Building26", 66, 66],
        ["crop", "329", "Crop329", 20, 20],
        ["crop", "Bean", "Bean", 20, 20],
        ["land-rank", "19", "Rank19", 47, 43],
        ["sticker", "0", "Sticker0", 80, 80],
        ["farm-plant", "42", "Plant42", 86, 78],
        ["megacrop", "6", "Megacrop6", 40, 40],
        ["ninja-upgrade", "16", "Ninja16", 4, 2],
        ["jade-upgrade", "43", "Jade43", 132, 78],
        ["charm", "22", "Charm22", 56, 56],
        ["summon-upgrade", "81", "Summon81", 42, 42],
        ["essence", "8", "Stone8", 25, 26],
    ]) {
        assert.deepEqual(await getGamePictures(kind, [name, "999"]), {
            png: `data:image/png;${width}x${height};${label}@0,0`,
            pictures: [{ x: 0, width, height }, null],
        });
    }
});

test("World 1's: a bribe's letter, the forge, and the page's own files", async () => {
    for (const [kind, name, label, width, height] of [
        ["bribe", "Oafk", "BribeOafk", 315, 80],
        ["page", "ForgeB", "ForgeB", 114, 100],
        ["page", "ExaltFrag", "ExaltFrag", 31, 22],
        ["page", "SignStar2a", "SignStar2a", 30, 30],
        ["page", "Coins5", "Coins5", 21, 21],
    ]) {
        assert.deepEqual(await getGamePictures(kind, [name, "Nothing"]), {
            png: `data:image/png;${width}x${height};${label}@0,0`,
            pictures: [{ x: 0, width, height }, null],
        });
    }
});

test("World 2's: a vial and what stands before its item, a cauldron, an island's sign, and the page's own files", async () => {
    for (const [kind, name, label, width, height] of [
        ["vial", "6", "Vial6", 104, 120],
        ["vial", "Overlay6", "VialOverlay6", 104, 104],
        ["cauldron", "CauldronB3", "Cauldron3", 148, 88],
        ["brew", "05", "Brew05", 110, 58],
        ["island-sign", "0", "IslandSail0", 61, 37],
        ["page", "aSigLOCK", "SigilLock", 37, 37],
        ["page", "KillsSkullB", "KillsSkullB", 24, 26],
    ]) {
        assert.deepEqual(await getGamePictures(kind, [name, "Nothing"]), {
            png: `data:image/png;${width}x${height};${label}@0,0`,
            pictures: [{ x: 0, width, height }, null],
        });
    }
});

test("a main bar's skin is a wide piece of the bar", async () => {
    assert.deepEqual(await getGamePictures("skin", ["a", "z"]), {
        png: "data:image/png;262x58;BarA[550,4]@0,0",
        pictures: [{ x: 0, width: 262, height: 58 }, null],
    });
});

test("the trophy comes without the shop's ground around it: up to the first black pixel from both sides", async () => {
    // Two rows of six pixels: ground, ground, black, gold, black, ground; then nothing but ground.
    const ground = [0x30, 0x1e, 0x0e, 255];
    const black = [0, 0, 0, 255];
    const gold = [0xfe, 0xd8, 0x1b, 255];
    const row = (...colours) => [...colours, ...Array(20).fill(ground)];
    tiled = { data: [...row(ground, ground, black, gold, black, ground), ...row(...Array(6).fill(ground))].flat() };
    for (let i = 2; i < 20; i++) tiled.data.push(...row(...Array(6).fill(ground)).flat());
    try {
        const { png, pictures } = await getGamePictures("trophy", ["cup"]);
        assert.deepEqual(pictures, [{ x: 0, width: 26, height: 20 }]);
        const solid = png
            .match(/;WeekShop\[13,10\]@0,0 ([\d,]+)@/)[1]
            .split(",")
            .map(Number);
        assert.deepEqual(solid.slice(0, 6), [0, 0, 255, 255, 255, 0]);
        assert.ok(!solid.slice(6).some(Boolean), "the ground is gone everywhere else");
    } finally {
        tiled = null;
    }
});

test("what stands for a cheat on Home: a cog, a unit of the summoning battle, and Scripticus as he stands in town", async () => {
    for (const [kind, name, label, width, height] of [
        ["cog", "1B2", "Cog1B2", 36, 36],
        ["summon-unit", "7", "SummMob7", 70, 66],
        ["town", "Scripticus", "Scripticus", 69, 52],
    ]) {
        assert.deepEqual(await getGamePictures(kind, [name, "999"]), {
            png: `data:image/png;${width}x${height};${label}@0,0`,
            pictures: [{ x: 0, width, height }, null],
        });
    }
});

test("a Royal Statue is its own frame of the statues' sheet", async () => {
    assert.deepEqual(await getGamePictures("royal-statue", ["0", "4", "9", "10", "x"]), {
        png: "data:image/png;260x170;Statues@0,0 Statues[130,170]@130,0",
        pictures: [{ x: 0, width: 130, height: 170 }, { x: 130, width: 130, height: 170 }, null, null, null],
    });
});

test("a Ninja Knowledge upgrade painted on the game's tile comes without the tile; the others stay as they are", async () => {
    // Two rows of four greys: the tile's edge and fill, then the picture, then a fill off by a few. The second row's
    // picture has the first row's tile colour, and starts see-through.
    const greys = [60, 120, 200, 63, 0, 30, 60, 27];
    tiled = { data: Uint8ClampedArray.from(greys.flatMap((grey) => [grey, grey, grey, grey && 255])) };
    try {
        assert.equal(
            (await getGamePictures("ninja-upgrade", ["16", "17"])).png,
            "data:image/png;8x2;Ninja16@0,0 Ninja17@4,0 0,0,255,0,0,0,255,0@4,0"
        );
    } finally {
        tiled = null;
    }
});

test("a plot's rank star comes without the bar it stands on, and keeps what it closes in", async () => {
    // The bar fills the star's square in a shade per row, but for the star in columns 2 to 14; at 10,10 the star closes in
    // a pixel of the bar's colour, and at 18,5 there's one a little off it.
    const pixels = Array.from({ length: 22 * 22 }, (_, i) => {
        const [column, row] = [i % 22, Math.floor(i / 22)];
        const star = column >= 2 && column <= 14 && !(column === 10 && row === 10);
        if (star) return [240, 230, 120, 255];
        const off = column === 18 && row === 5 ? 10 : 0;
        return [80 + row + off, 160, 60 + off, 255];
    });
    const data = Uint8ClampedArray.from(pixels.flat());
    tiled = { data };
    try {
        assert.deepEqual((await getGamePictures("rank-star", ["6", "7", "x"])).pictures, [
            { x: 0, width: 22, height: 22 },
            null,
            null,
        ]);
    } finally {
        tiled = null;
    }
    const seen = pixels.map((_, i) => data[i * 4 + 3] > 0);
    for (let row = 0; row < 22; row++)
        for (let column = 0; column < 22; column++)
            assert.equal(seen[row * 22 + column], column <= 14, `${column},${row}`);
});

test("what Gaming's garden levels comes without the ground it's painted on", async () => {
    // White, the grey shade under it, and dark ground.
    const data = Uint8ClampedArray.from([255, 255, 255, 255, 127, 120, 90, 255, 40, 80, 30, 255]);
    tiled = { data };
    try {
        assert.deepEqual((await getGamePictures("garden", ["0", "mutation", "3", "toString"])).pictures, [
            { x: 0, width: 105, height: 66 },
            { x: 105, width: 27, height: 26 },
            null,
            null,
        ]);
    } finally {
        tiled = null;
    }
    assert.deepEqual([data[3], data[7], data[11]], [255, 0, 0]);
});

test("the pictures only one page shows: a kitchen's upgrades and a gem shop item without one of its own", async () => {
    assert.deepEqual(
        await getGamePictures("page", ["Cooking_x1", "CookingF1", "CookingNew", "GemP43", "GemP44", "GemP53"]),
        {
            png: "data:image/png;249x70;Ladle@0,0 Flame@36,0 New@49,0 GemP43@109,0 GemP53@179,0",
            pictures: [
                { x: 0, width: 36, height: 36 },
                { x: 36, width: 13, height: 16 },
                { x: 49, width: 60, height: 30 },
                { x: 109, width: 70, height: 70 },
                null,
                { x: 179, width: 70, height: 70 },
            ],
        }
    );
});

test("World 1's and 2's: a statue in its tier, a bubble, a liquid, a sigil, a box and an arcade upgrade", async () => {
    for (const [kind, name, label, width, height] of [
        ["statue", "G4", "Statue4Gold", 41, 50],
        ["bubble", "O12", "BubbleO12", 70, 70],
        ["liquid", "1_x1", "Liquid1", 36, 36],
        ["sigil", "23", "Sigil23", 36, 36],
        ["post-box", "8", "Box8", 96, 80],
        ["arcade", "39", "Arcade39", 62, 62],
        ["island", "0_x1", "Garbage", 36, 36],
    ]) {
        assert.deepEqual(await getGamePictures(kind, [name, "99"]), {
            png: `data:image/png;${width}x${height};${label}@0,0`,
            pictures: [{ x: 0, width, height }, null],
        });
    }
});

test("arcade balls and main bars are a square of a bigger file; only the named ones", async () => {
    assert.deepEqual(await getGamePictures("arcade-ball", ["normal", "gold", "toString", "3", "omega"]), {
        png: "data:image/png;58x22;Ball@0,0 ArcadeShop[80,60]@22,0 ArcadeShop[12,58]@38,0",
        pictures: [
            { x: 0, width: 22, height: 22 },
            { x: 22, width: 16, height: 16 },
            null,
            null,
            { x: 38, width: 20, height: 20 },
        ],
    });
    assert.deepEqual(await getGamePictures("main-bar", ["a", "c", "z"]), {
        png: "data:image/png;116x58;BarA[600,4]@0,0 BarC[600,4]@58,0",
        pictures: [{ x: 0, width: 58, height: 58 }, { x: 58, width: 58, height: 58 }, null],
    });
});

test("World 5's and 7's pictures: a god, a plant, a schematic, a cave's object and a boost", async () => {
    for (const [kind, name, label, width, height] of [
        ["god", "0", "God0", 78, 78],
        ["plant", "a0", "Planta0", 40, 44],
        ["hole", "UIbuildUpg3", "Schematic3", 60, 60],
        ["cave", "Rock_0", "Rock_0", 28, 14],
        ["menagerie", "IconP0", "Boost0", 42, 55],
    ]) {
        assert.deepEqual(await getGamePictures(kind, [name, "z99"]), {
            png: `data:image/png;${width}x${height};${label}@0,0`,
            pictures: [{ x: 0, width, height }, null],
        });
    }
});

test("Bubba's happy face comes without the word above it", async () => {
    assert.deepEqual(await getGamePictures("bubba", ["HappyIcon2"]), {
        png: "data:image/png;88x46;Happy2[0,12]@0,0",
        pictures: [{ x: 0, width: 88, height: 46 }],
    });
});

test("a villager comes without its name, and a Menagerie unlock without its page's", async () => {
    assert.deepEqual((await getGamePictures("hole", ["UIvillager0"])).pictures, [{ x: 0, width: 56, height: 64 }]);
    assert.deepEqual((await getGamePictures("menagerie", ["IconO0"])).pictures, [{ x: 0, width: 44, height: 46 }]);
});

test("the Sushi Station's fires by their colour and its signs, beside its own files", async () => {
    assert.deepEqual(
        await getGamePictures("sushi", ["12", "Fire0", "Fire4", "Fire5", "Bucks", "Fuel", "Perfect", "toString"]),
        {
            // Frame 3 stands on the sheet's first line, frame 43 on its sixth.
            png: "data:image/png;206x47;Sushi12@0,0 Fires[141,0]@40,0 Fires[141,235]@87,0 font472[0,2]@134,0 font223[0,2]@158,0 font650[0,2]@182,0",
            pictures: [
                { x: 0, width: 40, height: 40 },
                { x: 40, width: 47, height: 47 },
                { x: 87, width: 47, height: 47 },
                null, // no such colour
                { x: 134, width: 24, height: 22 },
                { x: 158, width: 24, height: 22 },
                { x: 182, width: 24, height: 22 },
                null,
            ],
        }
    );
    const font = fonts[223];
    delete fonts[223];
    try {
        assert.equal(await getGamePictures("sushi", ["Fuel"]), null, "a font the game doesn't have");
    } finally {
        fonts[223] = font;
    }
});

test("a clicker's upgrades are letters without their tile's shade; what it makes is a letter or a square", async () => {
    // Orion's first two, the Tar Pit's last, Bubba's first and his button's sign.
    for (const [id, letters] of [
        [652, [0xe7, 0xea, 0x3061, 0x60]],
        [739, [0x5f, 0x74]],
        [336, [0xed, 0x8482]],
        [726, [0x26]],
    ])
        fonts[id] = {
            font: {
                _glyphs: { h: Object.fromEntries(letters.map((letter, i) => [letter, { tileID: i }])) },
                _tileset: {
                    __bitmapData: { image: { buffer: { __srcImage: { label: `font${id}` } } } },
                    __data: letters.map((_, i) => ({ x: 10 * i, y: 0, width: 24, height: 2 })),
                },
            },
        };
    // The shade's colour (off by a few), the picture's own, and nothing.
    const [shade, bronze, nothing] = [
        [118, 54, 50, 255],
        [238, 181, 118, 255],
        [0, 0, 0, 0],
    ];
    tiled = { data: Uint8ClampedArray.from([shade, bronze, nothing].flat()) };
    try {
        assert.deepEqual(
            await getGamePictures("clicker", ["Orion1", "Orion9", "Bubba0", "ResetPoints", "Nobody3", "toString"]),
            {
                png: "data:image/png;68x2;font652[10,0]@0,0 font739@24,0 font652[30,0]@48,0 0,255,0@0,0",
                pictures: [
                    { x: 0, width: 24, height: 2 },
                    null, // no such upgrade
                    { x: 24, width: 24, height: 2 },
                    { x: 48, width: 20, height: 2 }, // the button's sign, not its word
                    null,
                    null,
                ],
            }
        );
        tiled = null;
        assert.equal((await getGamePictures("clicker", ["TarPit7", "Feathers"])).pictures.length, 2);
        assert.equal(await getGamePictures("clicker", ["ShinyFeathers"]), null, "a file the game hasn't loaded");

        // Bubba's meat and the hand that pats him.
        assert.equal(
            (await getGamePictures("clicker", ["MeatSlices", "Pats"])).png,
            "data:image/png;48x2;font336[10,0]@0,0 font726@24,0"
        );

        // The red line down the end of Bubba's 21st stays out.
        fonts[739].font._tileset.__data[1].width = 58;
        assert.equal((await getGamePictures("clicker", ["Bubba20"])).pictures[0].width, 57);

        // Only the bar goes from the shiny fish, not what has a colour of it; only the ground from the feathers.
        files["assets/data/RooBars2.png"] = { width: 79, height: 21, buffer: { __srcImage: { label: "bars" } } };
        assert.equal(
            (await getGamePictures("clicker", ["ShinyBar"])).png,
            "data:image/png;21x21;bars[58,0]@0,0 -1x1@0,7 -1x1@0,8 -2x1@0,9 -2x1@0,10 -3x1@0,11 -4x1@0,12 -5x1@0,13"
        );
        files["assets/data/OwlBG.png"] = { width: 613, height: 465, buffer: { __srcImage: { label: "owl" } } };
        // Its outline, black, beside the ground's colour (off by a few).
        tiled = { data: Uint8ClampedArray.from([0, 0, 0, 255, 53, 31, 28, 255]) };
        assert.equal(
            (await getGamePictures("clicker", ["ShinyFeathers"])).png,
            "data:image/png;20x20;owl[463,429]@0,0 255,0@0,0"
        );
    } finally {
        tiled = null;
        delete files["assets/data/RooBars2.png"];
        delete files["assets/data/OwlBG.png"];
        for (const id of [652, 739, 336, 726]) delete fonts[id];
    }
});

test("Gaming's signs are letters, its drawings come clean, and the Hole's letters too", async () => {
    for (const [id, letters] of [
        [585, [0x3a, 0xa5]],
        [675, [0x6d, 0x72]],
        [324, [0x8a87]],
    ])
        fonts[id] = {
            font: {
                _glyphs: { h: Object.fromEntries(letters.map((letter, i) => [letter, { tileID: i }])) },
                _tileset: {
                    __bitmapData: { image: { buffer: { __srcImage: { label: `font${id}` } } } },
                    __data: letters.map((_, i) => ({ x: 10 * i, y: 0, width: 24, height: 2 })),
                },
            },
        };
    files["assets/data/GamingMut.png"] = picture("Mutations", 640, 440);
    files["assets/data/GamingBG.png"] = picture("Screen", 800, 440);
    files["assets/data/GamingRatCrown.png"] = picture("Crown", 26, 22);
    globals.cList.HolesInfo = { 51: ["\u8a87"] };
    // White, the screen's grey, its shadow.
    tiled = { data: Uint8ClampedArray.from([255, 255, 255, 255, 80, 80, 80, 255, 36, 36, 36, 255]) };
    try {
        assert.deepEqual(
            await getGamePictures("gaming", ["DNA", "RatKing", "Crown", "Bits", "GamingFert", "toString"]),
            {
                png: "data:image/png;74x22;font585@0,0 font585[10,0]@24,0 Crown@48,0",
                pictures: [
                    { x: 0, width: 24, height: 2 },
                    { x: 24, width: 24, height: 2 },
                    { x: 48, width: 26, height: 22 },
                    null, // a font the game doesn't have
                    null,
                    null,
                ],
            }
        );
        // A garden drawing goes without its ground, and the evolution's without the end of a word in its corner.
        assert.deepEqual(await getGamePictures("garden", ["evolve", "palette"]), {
            png: "data:image/png;148x77;Mutations[508,121]@0,0 Screen[729,367]@94,0 255,0,0@0,0 -3x11@0,0 255,0,0@94,0",
            pictures: [
                { x: 0, width: 94, height: 77 },
                { x: 94, width: 54, height: 50 },
            ],
        });
        // Six harp strings, C to A; the measurements by the game's own row of signs. A file of the Hole stays itself.
        assert.deepEqual(
            (await getGamePictures("hole", ["String0", "String5", "String6", "Measure0", "Measure1", "UIbuildUpg3"]))
                .png,
            "data:image/png;132x60;font675@0,0 font675[10,0]@24,0 font324@48,0 Schematic3@72,0"
        );
    } finally {
        tiled = null;
        delete files["assets/data/GamingMut.png"];
        delete files["assets/data/GamingBG.png"];
        delete files["assets/data/GamingRatCrown.png"];
        delete globals.cList.HolesInfo;
        for (const id of [585, 675, 324]) delete fonts[id];
    }
});

test("a captain by rarity and a boat by the frame its levels give it; no frame past the sheet", async () => {
    assert.deepEqual(await getGamePictures("captain", ["0", "2", "8", "-1", "x"]), {
        png: "data:image/png;54x35;Captains@0,0 Captains[0,105]@27,0",
        pictures: [{ x: 0, width: 27, height: 35 }, { x: 27, width: 27, height: 35 }, null, null, null],
    });
    assert.deepEqual(await getGamePictures("boat", ["5", "9"]), {
        png: "data:image/png;45x40;Boats[90,40]@0,0",
        pictures: [{ x: 0, width: 45, height: 40 }, null],
    });
});

test("what the Rift unlocks, each as its sign stands there: never the lock, no frame past the sheet", async () => {
    assert.deepEqual(await getGamePictures("rift-bonus", ["0", "13", "15", "-1", "x"]), {
        png: "data:image/png;80x39;RiftBonuses[40,0]@0,0 RiftBonuses[80,117]@40,0",
        pictures: [{ x: 0, width: 40, height: 39 }, { x: 40, width: 40, height: 39 }, null, null, null],
    });
});

test("mobs stand still in one strip, cut to the mob; asked for again until the game has loaded its monsters", async () => {
    const later = { again: "monsters" };
    const readsLeft = reads.length;
    reads.push(() => assert.fail("nothing is drawn or read before that"));
    assert.deepEqual(await getGamePictures("mob", ["frogG", "none"]), later, "loading them here would stall the game");
    assert.deepEqual(await getMonsterPicture("frogG"), later);
    assert.deepEqual(await getMonsterPicture("frogG", true), later, "the idle frames too");
    assert.equal(await getGamePictures("mob", ["none"]), null, "no monster at all");
    assert.equal(await getMonsterPicture("none"), null);
    reads.length = readsLeft;
    loadedFonts[2] = {};
    try {
        // Brave changes the colour of see-through pixels too: neither a lost read nor the mob's box goes by them.
        const inBrave = (drawn) => (width, height, marks) => {
            const read = readWhole(width, height, marks, drawn);
            for (let at = 0; at < read.data.length; at += 4) if (!read.data[at + 3]) read.data[at] = 1;
            return read;
        };
        reads.push(...Array(5).fill(inBrave([])), inBrave(["frogG@0,0"]));
        assert.equal(await getGamePictures("mob", ["frogG"]), null, "lost for now, and not remembered as having none");
        assert.deepEqual(await getGamePictures("mob", ["frogG", "mushG", "none", "frogG"]), {
            png: "data:image/png;40x10;frogG[5,8]@0,0 frogG[5,8]@20,0",
            pictures: [
                { x: 0, width: 20, height: 10 },
                null, // a monster the sprite has no animation of
                null, // an empty slot of the fence yard
                { x: 20, width: 20, height: 10 },
            ],
        });
    } finally {
        delete loadedFonts[2];
    }
});

test("a starter pack's card without its pet yet says so, and isn't kept", async (t) => {
    const names = ["OffersBG0", "OffersBGb0", "OffersBGc0", "OffersD0"];
    for (const name of names) {
        files[`assets/data/${name}.png`] = picture(name, 268, 446);
        Object.assign(files[`assets/data/${name}.png`].buffer.__srcImage, { width: 268, height: 446 });
    }
    t.after(() => {
        for (const name of names) delete files[`assets/data/${name}.png`];
        delete loadedFonts[2];
    });
    // A pet read before is remembered for the session: this one is another.
    globals.monsterDefs.Pet0 = { h: { MovingFrame: 1 } };
    globals.cList.CompanionDB[128] = ["Pet0"];
    monsterSprite.animations.h[1] = { animName: "Pet0", frames: [frogFrame], durations: [100] };
    const early = await getBundlePicture("bon_w");
    assert.equal(early.again, "monsters");
    assert.match(early.png, /OffersBG0/);
    assert.doesNotMatch(early.png, /frogG/);
    loadedFonts[2] = {};
    const card = await getBundlePicture("bon_w");
    assert.match(card, /^data:image\/png;268x446;.*OffersBG0.*frogG/);
});

test("an item's own icon, by the item's id: any item, not only hats", async () => {
    assert.deepEqual(await getGamePictures("item", ["EquipmentHats38", "EquipmentHats1", "StampA1"]), {
        png: "data:image/png;66x36;Hats38@0,0 StampA1@36,0",
        pictures: [{ x: 0, width: 36, height: 36 }, null, { x: 36, width: 30, height: 30 }],
    });
});

test("a talent's icon and a Royal Armory resource by number; each kind finds only its own files", async () => {
    assert.deepEqual(await getGamePictures("talent", ["10", "9999"]), {
        png: "data:image/png;40x40;Talent10@0,0",
        pictures: [{ x: 0, width: 40, height: 40 }, null],
    });
    assert.deepEqual(await getGamePictures("royal", ["3"]), {
        png: "data:image/png;26x24;Royal3@0,0",
        pictures: [{ x: 0, width: 26, height: 24 }],
    });
    // Each kind only finds its own files.
    assert.equal(await getGamePictures("talent", ["3", "RGres3", "CardsA0"]), null);
    assert.equal(await getGamePictures("royal", ["10", "../RGres3"]), null);
});

test("the longest item id (25 letters) is a name too; nothing past 32 is", async () => {
    assert.deepEqual((await getGamePictures("item", ["EquipmentNametagReplica10"])).pictures, [
        { x: 0, width: 40, height: 20 },
    ]);
    assert.equal(await getGamePictures("card", ["A".repeat(33)]), null);
});

test("an item is only an id the game's item list has: no other file in assets/data", async () => {
    // A card's file, a picture that is no item's icon, and names every object has.
    for (const name of ["CardsA0", "Secret", "toString", "constructor", "__proto__", "hasOwnProperty"])
        assert.equal(await getGamePictures("item", [name]), null, name);
});

test("a page's own picture by file name, underscores too; only the listed ones, each null on its own", async () => {
    assert.deepEqual(await getGamePictures("page", ["ClassIcons49", "BribeW", "DG_Gift0"]), {
        png: "data:image/png;115x72;Saw@0,0 Gift@38,0",
        pictures: [
            { x: 0, width: 38, height: 36 },
            null, // listed, but not in this game's files
            { x: 38, width: 77, height: 72 },
        ],
    });
    // Files the game has that aren't on the list, and a path.
    assert.equal(await getGamePictures("page", ["Secret", "StampA1", "6bg", "../data/DG_Gift0"]), null);
});

test("a town's picture is the first frame of its sheet, found by its name in the game's sprites", async () => {
    assert.deepEqual(await getGamePictures("town", ["Postboy_Pablob", "Raft"]), {
        png: "data:image/png;100x64;Pablob@0,0 Raft@30,0",
        pictures: [
            { x: 0, width: 30, height: 20 },
            { x: 30, width: 70, height: 64 },
        ],
    });
});

test("the spike trap shows with its spikes up, seven frames after its first", async () => {
    assert.deepEqual(await getGamePictures("town", ["SpikeTrap"]), {
        png: "data:image/png;28x35;Spikes[84,35]@0,0",
        pictures: [{ x: 0, width: 28, height: 35 }],
    });
});

test("a town picture that's gone, renamed, not loaded or not the menu's is null, and the others still come", async () => {
    // Owl: in the sprite, its sheet not loaded. Seal: no such animation. green: no such sprite. Secret: not on the list.
    const { pictures } = await getGamePictures("town", [
        "Owl",
        "Seal",
        "green",
        "Secret",
        "Raft",
        "toString",
        "Anvil Furnace",
    ]);
    assert.deepEqual(pictures, [null, null, null, null, { x: 0, width: 70, height: 64 }, null, null]);
    assert.equal(await getGamePictures("town", ["Owl"]), null);
});

test("a world's background is the game's own file, one at a time, never drawn", async () => {
    assert.deepEqual(await getGamePictures("background", ["6bg"]), {
        png: "data:image/png;base64,iVBORw==",
        pictures: [{ x: 0, width: 1200, height: 674 }],
    });
    assert.equal(await getGamePictures("background", ["6bg", "6bg"]), null, "one at a time");
    assert.equal(await getGamePictures("background", []), null);
    assert.equal(await getGamePictures("background", ["14bg"]), null, "a background this game doesn't have");
    assert.equal(await getGamePictures("background", ["1bg"]), null, "not one of the menu's");
    assert.equal(await getGamePictures("background", ["ClassIcons49"]), null, "another file");
    const had = bytesOf;
    try {
        bytesOf = () => null;
        assert.equal(await getGamePictures("background", ["6bg"]), null, "a game that keeps no file bytes");
        bytesOf = () => {
            throw new Error("gone");
        };
        assert.equal(await getGamePictures("background", ["6bg"]), null, "a game that can't read them");
    } finally {
        bytesOf = had;
    }
});

test("only a known kind and plain names: never a path, never more than 40", async () => {
    for (const kind of ["pet", "Cards", "toString", "constructor", "__proto__", "", undefined])
        assert.equal(await getGamePictures(kind, ["A0"]), null, `kind ${kind}`);
    // A name is only ever the rest of a file name in assets/data: these find nothing, so nothing is drawn.
    assert.equal(await getGamePictures("card", ["../CardsA0", "A0.png", "A0/", "", 5, null]), null);
    assert.equal(await getGamePictures("card", "A0"), null);
    assert.equal(await getGamePictures("card", Array(41).fill("A0")), null);
    assert.equal((await getGamePictures("card", Array(40).fill("A0"))).pictures.length, 40);
});

test("an image the browser won't read back gives no strip, so the rows show no pictures", async () => {
    taint = true;
    try {
        assert.equal(await getGamePictures("card", ["A0"]), null);
    } finally {
        taint = false;
    }
});

test("the server lets the menu ask for every kind of picture there is", async () => {
    const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    const between = (text, from, to) => text.split(from)[1].split(to)[0];
    const made = read("cheats/helpers/gamePictures.js");
    const allowed = between(read("modules/server/routes/game.js"), "PICTURE_KINDS = [", "]");
    const kinds = ["FILES", "PARTS"].flatMap((list) =>
        [...between(made, `const ${list} = {`, "\n};").matchAll(/^ {4}"?([\w-]+)"?:/gm)].map((match) => match[1])
    );
    kinds.push(
        ...[...between(made, "const DRAWN = new Map([", "\n]);").matchAll(/^ {4}\["([\w-]+)"/gm)].map(
            (match) => match[1]
        )
    );
    assert.ok(kinds.length > 75);
    const names = (text) => [...text.matchAll(/"([^"]+)"/g)].flatMap((match) => match[1].trim().split(" "));
    assert.deepEqual(
        [...new Set(kinds)].sort(),
        names(allowed)
            .filter((kind) => kind !== "background")
            .sort()
    );
    const pages = names(between(made, "const PAGE_FILES = (", ").split"));
    assert.equal(new Set(pages).size, pages.length, "a page's file stands in the list once");
});

test("a browser that changes each read a little against fingerprinting gets its pictures, each read once", async () => {
    const right = await getGamePictures("card", ["A0", "B3"]);
    const nudged = (by) => (width, height, marks) => {
        const read = readWhole(width, height, marks, ["A0@0,0", "B3@28,0"]);
        read.data.forEach((level, i) => (read.data[i] = i % 4 === 3 ? level : level + ((i % 3) - 1) * by));
        return read;
    };
    asked = 0;
    for (const by of [1, 2, 4, -4]) {
        reads.push(nudged(by));
        assert.deepEqual(await getGamePictures("card", ["A0", "B3"]), right);
    }
    assert.equal(asked, 4);
    // Brave changes see-through pixels too: a read whose drawing the card lost is still seen as empty.
    const lost = (width, height, marks) => {
        const read = readWhole(width, height, marks, []);
        read.data[(width + 3) * 4] = 1;
        return read;
    };
    reads.push(lost);
    assert.deepEqual(await getGamePictures("card", ["A0", "B3"]), right);
    assert.equal(asked, 6);
});

test("a picture the graphics card doesn't hand over is read again, and is none when it never comes", async () => {
    asked = 0;
    const right = await getGamePictures("card", ["A0"]);
    assert.equal(asked, 1, "each read can cost the game a frame");
    // What Chromium 87 gives then: whatever was in that memory, even an older read of the same picture, moved a little.
    const noise = (width, height) => ({
        data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => i * 7),
    });
    const leftover = (width, height) => {
        const old = readWhole(
            width,
            height,
            [
                [1, 0, "rgb(8,8,8)"],
                [width - 1, height - 1, "rgb(8,8,8)"],
            ],
            ["Old@0,0"]
        );
        return old;
    };
    const empty = (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) });
    // The mark of the try before, in its place: that try's picture still lies there.
    let last;
    const stale = (width, height, marks) => readWhole(width, height, last ?? marks, last ? ["Old@0,0"] : []);
    reads.push(
        (width, height, marks) => (stale(width, height, marks), (last = [...marks]), noise(width, height)),
        stale
    );
    assert.deepEqual(await getGamePictures("card", ["A0"]), right, "not the picture of the try before");
    reads.push(noise, leftover, empty);
    assert.deepEqual(await getGamePictures("card", ["A0"]), right);
    assert.equal(reads.length, 0, "each bad read seen");
    reads.push(...Array(5).fill(noise));
    // As Chrome tells it to the server, which goes by the text alone: the class's name, then the message.
    const told = await getGamePictures("card", ["A0"]).catch((error) => `${error.constructor.name}: ${error.message}`);
    assert.equal(told, "Error: The graphics card didn't hand a picture back");
    reads.push(...Array(5).fill(noise));
    assert.equal(drawGamePictures("card", ["A0"]), null, "a pin keeps its line icon and is drawn again later");
    assert.deepEqual(await getGamePictures("card", ["A0"]), right, "asked again it's there");
});
