/**
 * Shared tints: monsters of one colour share their recoloured pictures.
 *
 * The game recolours a monster by working out every pixel of every frame of its animation, for each monster again, and
 * reads two pictures back from the graphics card for each frame. That is part of the freeze on a map change and of the
 * small ones when monsters appear. Here equal ones get the frame that is already done.
 */
import { cheatConfig } from "./state.js";
import { gameContext } from "./globals.js";
import { defineHook } from "./hooks.js";

const PER_FRAME = 8; // tints kept of one frame, so something that changes its colour all the time doesn't pile them up
const finished = new WeakMap(); // frame -> tint -> its picture; a frame the game lets go of takes them along

const isTint = (filter) => Object.getPrototypeOf(filter) === gameContext["openfl.filters.ColorMatrixFilter"].prototype;

/**
 * An empty picture as the game makes it, but known to be empty: the game reads it before it writes every pixel of it,
 * and reading waits for the graphics card.
 */
function emptyLike(frame) {
    const picture = new gameContext["openfl.display.BitmapData"](frame.width, frame.height, true, 0);
    const { image } = picture;
    gameContext["lime._internal.graphics.ImageCanvasUtil"].convertToCanvas(image);
    const { buffer } = image;
    buffer.__srcImageData = buffer.__srcContext.createImageData(buffer.width, buffer.height);
    buffer.data = new Uint8Array(buffer.__srcImageData.data.buffer);
    image.dirty = false;
    return picture;
}

let checked = false;
let gameAlone = false; // a game update changed how pictures are recoloured

const samePixels = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);

/** Recolour one frame. The first time the game does it too, and both have to be the same, pixel for pixel. */
function tint(callOriginal, frame, filters) {
    const picture = callOriginal([emptyLike(frame), frame, filters]);
    if (checked) return picture;
    const own = callOriginal();
    if (!samePixels(own.image.buffer.data, picture.image.buffer.data)) throw new Error("the pictures differ");
    checked = true;
    return picture;
}

// Around: sharing a picture means leaving the game's work out.
defineHook(
    {
        id: "sharedTints",
        target: () => gameContext["com.stencyl.graphics.BitmapAnimation"].prototype,
        method: "applyFilters",
        around: true,
    },
    (callOriginal, target, frame, filters) => {
        if (gameAlone || !cheatConfig.sharedTints || target || !filters.length || !filters.every(isTint))
            return callOriginal();
        try {
            if (!finished.has(frame)) finished.set(frame, new Map());
            const tints = finished.get(frame);
            const key = filters.map((filter) => filter.__matrix.join()).join("|");
            const picture = tints.get(key) ?? tint(callOriginal, frame, filters);
            // The one used last goes to the end; the first one is the longest unused.
            tints.delete(key);
            tints.set(key, picture);
            if (tints.size > PER_FRAME) tints.delete(tints.keys().next().value);
            return picture;
        } catch (error) {
            gameAlone = true;
            console.error("Shared tints: each monster is recoloured for itself again:", error);
            return callOriginal();
        }
    }
);
