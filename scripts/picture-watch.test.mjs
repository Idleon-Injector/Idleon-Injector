// The page's answer to "are the game's pictures gone?" (core/pictureWatch.js). The browser's graphics process can die
// under a running game: every canvas comes back empty at once. A yes loads the game again, so it has to be sure.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadGame } from "./known-bugs/index.mjs";

/** Canvases that hold one thing: whether anything is painted in them. */
const canvases = [];
let brokenReads = false;
const newCanvas = () => {
    const canvas = { width: 0, height: 0, ink: false };
    canvas.getContext = () => ({
        fillRect: () => (canvas.ink = true),
        clearRect: () => (canvas.ink = false),
        drawImage: (from) => (canvas.ink = from.ink),
        getImageData: () => ({ data: canvas.ink && !brokenReads ? [0, 0, 0, 255] : [0, 0, 0, 0] }),
    });
    canvases.push(canvas);
    return canvas;
};
const graphicsProcessDies = () => canvases.forEach((canvas) => (canvas.ink = false));
const document = (globalThis.document = { hidden: false, createElement: newCanvas });
const window = (globalThis.window = Object.assign(globalThis, { outerHeight: 600, innerHeight: 540 }));

const { context, gga, state } = await loadGame({ setupDone: false });
let cutByUs = 0;
const cutFrame = (ink) => {
    const canvas = Object.assign(newCanvas(), { width: 40, height: 40, ink });
    return { canvas, frame: { image: { buffer: { __srcCanvas: canvas } } } };
};
const uncut = {
    get image() {
        cutByUs++;
        return null;
    },
};
const pictures = Array.from({ length: 12 }, () => cutFrame(true));
const animations = { h: { 0: { frames: [uncut, null, cutFrame(false).frame, ...pictures.map((x) => x.frame)] } } };
context["com.stencyl.Data"] = { get: () => ({ resources: { map: { h: { 1: { animations }, 2: {} } } } }) };

const { setup } = await importRepo("src/cheats/core/setup.js");
const { picturesLost } = await importRepo("src/cheats/core/pictureWatch.js");

const inPlay = (yes) => {
    gga.PixelHelperActor = [yes ? {} : 0];
    gga.FamilyValuesMap = { h: { SwapPlayerStatus: yes ? "Login" : "Swap" } };
};
const repaint = () => canvases.forEach((canvas) => (canvas.ink = true));

test("while the injector is still being set up there is no answer", async () => {
    graphicsProcessDies();
    assert.equal(picturesLost(), false);
    repaint();
    await setup.call(context);
    assert.equal(state.setupDone, true);
});

test("a healthy game, at character select and in play, and no uncut picture is cut by the look", () => {
    for (const yes of [false, true]) {
        inPlay(yes);
        assert.equal(picturesLost(), false);
    }
    assert.equal(cutByUs, 0);
});

test("the game's own pictures emptied by the game itself are no loss", () => {
    for (const { canvas } of pictures) canvas.ink = false;
    assert.equal(picturesLost(), false);
    for (const { canvas } of pictures) canvas.ink = true;
});

test("the graphics process died: yes in play and at character select, and only there", () => {
    inPlay(true);
    graphicsProcessDies();
    assert.equal(picturesLost(), true);
    assert.equal(picturesLost(), true, "looking doesn't paint it again");

    inPlay(false);
    const { engine } = context["com.stencyl.Engine"];
    engine.scene = { name: "PlayerSwap" };
    assert.equal(picturesLost(), false, "loading");
    engine.scene = { name: "PlayerSelect" };
    assert.equal(picturesLost(), true, "character select");
    engine.scene = { name: "vSpiritaTown" };
    inPlay(true);
    document.hidden = true;
    assert.equal(picturesLost(), false, "hidden");
    document.hidden = false;
    window.outerHeight = 28;
    assert.equal(picturesLost(), false, "minimized");
    window.outerHeight = 600;
    assert.equal(picturesLost(), true);

    brokenReads = true;
    assert.equal(picturesLost(), false, "a browser that can't read any picture says nothing about the game's");
    brokenReads = false;
    pictures[3].canvas.ink = true;
    assert.equal(picturesLost(), false, "one of the game's pictures is still there");
});
