/**
 * Canvases the injector reads back (a picture for the menu, a pin for the bar).
 *
 * The Steam game's Chromium 87 keeps every canvas on the graphics card, whatever `willReadFrequently` says. When reading
 * one back fails there, it says nothing and hands over whatever that memory held before: a picture of noise, which the
 * menu then showed until it was loaded again (2026-12-27).
 */

const TRIES = 5;
let marks = 0;

// A canvas off the graphics card. In Chromium 87 its first read takes it off, for as long as it keeps its size.
function offTheCard(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, 1, 1);
    return canvas;
}

/**
 * A canvas of `width` x `height` with what `draw(pen)` puts on it, sure to have been read back as it was drawn and off
 * the graphics card from then on, so any further read of it is safe. Throws when the card doesn't hand the picture over.
 *
 * @param {number} width
 * @param {number} height
 * @param {(pen: CanvasRenderingContext2D) => void} draw - called again for each try
 * @returns {HTMLCanvasElement}
 */
export function drawToRead(width, height, draw) {
    for (let tries = 0; tries < TRIES; tries++) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height + 2;
        const pen = canvas.getContext("2d", { willReadFrequently: true });
        pen.save();
        pen.translate(0, 1);
        draw(pen);
        pen.restore();
        // The very first and last pixel, on a line of their own over and under the picture, in a colour no try before
        // had: with both in their place, all between them came across too. An older read left in memory lies elsewhere.
        const mark = (marks = (marks % 0xffffff) + 1);
        pen.fillStyle = `#${mark.toString(16).padStart(6, "0")}`;
        pen.clearRect(0, 0, width, 1);
        pen.clearRect(0, height + 1, width, 1);
        pen.fillRect(0, 0, 1, 1);
        pen.fillRect(width - 1, height + 1, 1, 1);
        const pixels = pen.getImageData(0, 0, width, height + 2);
        const { data } = pixels;
        const isMark = (at) => ((data[at] << 16) | (data[at + 1] << 8) | data[at + 2]) === mark && data[at + 3] === 255;
        if (!isMark(0) || !isMark(data.length - 4)) continue;
        // Nothing but the two: the card may have lost what was to be drawn. Nothing each time is an empty picture.
        const isEmpty = new Uint32Array(data.buffer, 4, width * (height + 2) - 2).every((pixel) => !pixel);
        if (isEmpty && tries < TRIES - 1) continue;
        const own = offTheCard(width, height);
        own.getContext("2d").putImageData(pixels, 0, -1);
        return own;
    }
    throw new Error("The graphics card didn't hand a picture back");
}
