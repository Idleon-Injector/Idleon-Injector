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
};
globals.registerCommonVariables({
    "com.stencyl.Engine": {
        engine: {
            gameAttributes: {
                h: { ItemDefinitionsGET: { h: {} }, MonsterDefinitionsGET: { h: {} }, CustomLists: { h: {} } },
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

test("only a known kind and plain names: never a path, never more than 40", () => {
    for (const kind of ["item", "toString", "constructor", "__proto__", "", undefined])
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
