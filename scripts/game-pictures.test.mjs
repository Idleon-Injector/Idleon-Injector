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
// A stand-in for the game's font 474: its letters "0" and "7" (the Normal and Eclipse skulls) on one sheet.
const fontSheet = { buffer: { __srcImage: { label: "font474" } } };
const fonts = {
    474: {
        font: {
            _glyphs: { h: { 48: { tileID: 3 }, 55: { tileID: 9 } } },
            _tileset: {
                __bitmapData: { image: fontSheet },
                __data: { 3: { x: 40, y: 5, width: 22, height: 23 }, 9: { x: 90, y: 5, width: 24, height: 20 } },
            },
        },
    },
};
globals.registerCommonVariables({
    "com.stencyl.Data": { get: () => ({ resources: { get: (id) => fonts[id] } }) },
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
            getContext: () => ({
                drawImage: (image, sx, sy, width, height, x, y) =>
                    drawn.push(`${image.label}${sx || sy ? `[${sx},${sy}]` : ""}@${x},${y}`),
            }),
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

test("Death Note skulls are letters 0 to 7 of the game's font, cut from its sheet; only those letters", () => {
    assert.deepEqual(getGamePictures("skull", ["0", "3", "7"]), {
        png: "data:image/png;46x23;font474[40,5]@0,0 font474[90,5]@22,0",
        pictures: [
            { x: 0, width: 22, height: 23 },
            null, // a letter the font hasn't
            { x: 22, width: 24, height: 20 },
        ],
    });
    assert.equal(getGamePictures("skull", ["8", "A0", "_"]), null);
    delete fonts[474];
    try {
        assert.equal(getGamePictures("skull", ["0"]), null, "a font the game hasn't loaded");
    } finally {
        fonts[474] = { font: { _glyphs: { h: {} }, _tileset: { __bitmapData: { image: fontSheet }, __data: {} } } };
    }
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
