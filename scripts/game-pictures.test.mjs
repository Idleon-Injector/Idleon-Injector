// Small pictures from the game's own files in one strip (src/cheats/helpers/gamePictures.js), on stand-in images: no
// game picture is ever in the repo or its tests.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";

const globals = await importRepo("src/cheats/core/globals.js");
const { getGamePictures } = await importRepo("src/cheats/helpers/gamePictures.js");

// A stand-in picture as the game keeps one: lime's image, its browser image in buffer.__srcImage.
const picture = (label, width, height) => ({ width, height, buffer: { __srcImage: { label } } });
const files = {
    "assets/data/CardsA0.png": picture("A0", 28, 36),
    "assets/data/CardsB3.png": picture("B3", 28, 36),
    "assets/data/CardsBlank.png": picture("Blank", 28, 36),
    "assets/data/CardsBorder2.png": picture("Border2", 31, 43),
    // In the game's files but not loaded.
    "assets/data/CardsC9.png": null,
    "assets/data/EquipmentHats38.png": picture("Hats38", 36, 36),
    "assets/data/StampA1.png": picture("StampA1", 30, 30),
    "assets/data/EquipmentNametagReplica10.png": picture("Nametag", 40, 20),
    "assets/data/UISkillIcon10.png": picture("Talent10", 40, 40),
    "assets/data/RGres3.png": picture("Royal3", 26, 24),
    // A picture in assets/data that is no item's icon.
    "assets/data/Secret.png": picture("Secret", 10, 10),
};
globals.registerCommonVariables({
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
                    MonsterDefinitionsGET: { h: {} },
                    CustomLists: { h: {} },
                },
            },
        },
    },
    "lime.utils.Assets": {
        exists: (path) => path in files,
        getLibrary: () => ({
            cachedImages: { h: Object.fromEntries(Object.entries(files).filter(([, image]) => image)) },
        }),
    },
});

// A canvas that writes down what's drawn where; its "PNG" is that list.
let taint = false;
globalThis.document = {
    createElement: () => {
        const drawn = [];
        return {
            width: 0,
            height: 0,
            getContext: () => ({ drawImage: (image, x, y) => drawn.push(`${image.label}@${x},${y}`) }),
            toDataURL(type) {
                if (taint) throw new Error("SecurityError: tainted canvas");
                return `data:${type};${this.width}x${this.height};${drawn.join(" ")}`;
            },
        };
    },
};

test("cards side by side in one strip, each name's place in it, null for one the game has no picture of", () => {
    assert.deepEqual(getGamePictures("card", ["A0", "ZZ9", "Blank", "C9", "B3"]), {
        png: "data:image/png;84x36;A0@0,0 Blank@28,0 B3@56,0",
        pictures: [
            { x: 0, width: 28, height: 36 },
            null, // not in the game's files
            { x: 28, width: 28, height: 36 },
            null, // in its files, not loaded
            { x: 56, width: 28, height: 36 },
        ],
    });
    assert.deepEqual(getGamePictures("card-frame", ["2"]), {
        png: "data:image/png;31x43;Border2@0,0",
        pictures: [{ x: 0, width: 31, height: 43 }],
    });
});

test("an item's own icon, by the item's id: any item, not only hats", () => {
    assert.deepEqual(getGamePictures("item", ["EquipmentHats38", "EquipmentHats1", "StampA1"]), {
        png: "data:image/png;66x36;Hats38@0,0 StampA1@36,0",
        pictures: [{ x: 0, width: 36, height: 36 }, null, { x: 36, width: 30, height: 30 }],
    });
});

test("a talent's icon and a Royal Armory resource by number; each kind finds only its own files", () => {
    assert.deepEqual(getGamePictures("talent", ["10", "9999"]), {
        png: "data:image/png;40x40;Talent10@0,0",
        pictures: [{ x: 0, width: 40, height: 40 }, null],
    });
    assert.deepEqual(getGamePictures("royal", ["3"]), {
        png: "data:image/png;26x24;Royal3@0,0",
        pictures: [{ x: 0, width: 26, height: 24 }],
    });
    // Each kind only finds its own files.
    assert.equal(getGamePictures("talent", ["3", "RGres3", "CardsA0"]), null);
    assert.equal(getGamePictures("royal", ["10", "../RGres3"]), null);
});

test("the longest item id (25 letters) is a name too; nothing past 32 is", () => {
    assert.deepEqual(getGamePictures("item", ["EquipmentNametagReplica10"]).pictures, [
        { x: 0, width: 40, height: 20 },
    ]);
    assert.equal(getGamePictures("card", ["A".repeat(33)]), null);
});

test("an item is only an id the game's item list has: no other file in assets/data", () => {
    // A card's file, a picture that is no item's icon, and names every object has.
    for (const name of ["CardsA0", "Secret", "toString", "constructor", "__proto__", "hasOwnProperty"])
        assert.equal(getGamePictures("item", [name]), null, name);
});

test("only a known kind and plain names: never a path, never more than 40", () => {
    for (const kind of ["pet", "Cards", "toString", "constructor", "__proto__", "", undefined])
        assert.equal(getGamePictures(kind, ["A0"]), null, `kind ${kind}`);
    // A name is only ever the rest of a file name in assets/data: these find nothing, so nothing is drawn.
    assert.equal(getGamePictures("card", ["../CardsA0", "A0.png", "A0/", "", 5, null]), null);
    assert.equal(getGamePictures("card", "A0"), null);
    assert.equal(getGamePictures("card", Array(41).fill("A0")), null);
    assert.equal(getGamePictures("card", Array(40).fill("A0")).pictures.length, 40);
});

test("an image the browser won't read back gives no strip, so the rows show no pictures", () => {
    taint = true;
    try {
        assert.equal(getGamePictures("card", ["A0"]), null);
    } finally {
        taint = false;
    }
});
