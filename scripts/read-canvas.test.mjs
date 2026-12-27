// The Steam game's Chromium 87 keeps a canvas on the graphics card until it is read the first time, and again after its
// size changed. A read from the card that fails gives noise, so whatever the menu reads must be off it before anything is
// drawn there (readCanvas in src/ui/utils/index.js).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { importRepo, loadUi } from "./known-bugs/index.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
await loadUi();
const { art } = await importRepo("src/ui/services/gamePictures.js");
const { paintUrls, readCanvas } = await importRepo("src/ui/utils/index.js");
const { layersIn, pictureAt, pictureIn } = await importRepo("src/ui/components/views/account/components/PressPage.js");
const { MobPicture } = await importRepo("src/ui/components/views/account/components/MobPicture.js");
const { pageDrawing, pagePicture } = await importRepo("src/ui/services/pagePictures.js");

let fromCard; // reads of a drawn canvas that is on the card, and draws of one onto a canvas that isn't
let reads;
const create = globalThis.document.createElement;
globalThis.document.createElement = (name) => {
    if (name !== "canvas") return create(name);
    const size = { width: 300, height: 150 };
    let [onCard, drawn] = [true, false];
    const read = (what) => {
        reads++;
        if (onCard && drawn) fromCard.push(what);
        onCard = false;
    };
    const node = Object.assign(create(name), {
        getContext: () =>
            new Proxy(
                {
                    drawImage: (source) => {
                        if (!onCard && source.isOnCard?.()) fromCard.push("draw");
                        drawn = true;
                    },
                    putImageData: () => (drawn = true),
                    getImageData: (x, y, width, height) => {
                        read("getImageData");
                        return { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height };
                    },
                },
                { get: (own, what) => own[what] ?? (() => {}), set: () => true }
            ),
        toDataURL: () => {
            read("toDataURL");
            return "data:,";
        },
        isOnCard: () => onCard,
    });
    for (const side of ["width", "height"])
        Object.defineProperty(node, side, {
            get: () => size[side],
            set: (to) => {
                if (size[side] !== to) onCard = true;
                size[side] = to;
                drawn = false;
            },
        });
    return node;
};
after(() => (globalThis.document.createElement = create));
beforeEach(() => ([fromCard, reads] = [[], 0]));

const put = (key, width = 72, height = 72) => art.set(key, { image: {}, x: 144, width, height });

test("a picture of a page is painted without a read from the graphics card", () => {
    for (const key of ["item:Refinery1", "item:Refinery2", "vial:1"]) put(key);
    pictureAt("item:Refinery1", 40, 40);
    pictureIn("item:Refinery1", [92, 104]);
    pictureIn("item:Refinery2", [92, 104], null, true);
    layersIn([["vial:1", 0, 0], ["item:Refinery2", 5, 5]], [80, 80], [92, 104]); // prettier-ignore
    assert.ok(reads >= 4);
    assert.deepEqual(fromCard, []);
});

test("a strip's pictures of many sizes, a mob's still and a place's picture neither", () => {
    const sizes = [[72, 72, 145, 145], [30, 72, 60, 145], [72, 72, 145, 145]]; // prettier-ignore
    paintUrls(sizes.map(([width, height, outWidth, outHeight]) => ({ source: {}, x: 0, y: 0, width, height, outWidth, outHeight }))); // prettier-ignore
    put("mob:frogG");
    MobPicture("frogG");
    put("item:Shield");
    assert.ok(pagePicture("item:Shield", 40));
    assert.equal(pageDrawing("item:Shield", 40).isOnCard(), false, "an automation's page draws from it and reads that");
    assert.ok(reads >= 4);
    assert.deepEqual(fromCard, []);
});

test("one canvas serves the pictures of a job and size painted in one go, and is let go of after", async () => {
    const first = readCanvas(20, 20, "test");
    assert.equal(readCanvas(20, 20, "test"), first);
    assert.notEqual(
        readCanvas(20, 21, "test"),
        first,
        "another size is another canvas: a new size puts it back on the card"
    );
    assert.notEqual(readCanvas(20, 20), readCanvas(20, 20), "without a job each is its own");
    const last = readCanvas(20, 20, "test");
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.notEqual(readCanvas(20, 20, "test"), last, "a graphics card that started anew draws nothing on an old one");
});

test("whatever in the menu reads a canvas uses the canvases made for it", () => {
    // A worker's canvas can't be taken off the card: landscapeWorker.js names the helper and checks its read instead.
    const without = readdirSync(join(root, "src/ui"), { recursive: true })
        .map((file) => file.replaceAll("\\", "/"))
        .filter((file) => file.endsWith(".js") && !file.startsWith("vendor/"))
        .filter((file) => {
            const code = readFileSync(join(root, "src/ui", file), "utf8");
            return /\.(toDataURL|toBlob|getImageData)\(/.test(code) && !code.includes("readCanvas");
        });
    assert.deepEqual(without, []);
});
