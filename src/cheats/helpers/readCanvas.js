/**
 * Canvases the injector reads back (a picture for the menu, a pin for the bar).
 *
 * The Steam game's Chromium 87 keeps every canvas on the graphics card, whatever `willReadFrequently` says. When reading
 * one back fails there, it says nothing and hands over whatever that memory held before: a picture of noise, which the
 * menu then showed until it was loaded again (2026-12-27).
 */

const TRIES = 5;
// Some browsers change what a page reads off a canvas a little, against fingerprinting: Helium moves most colours by 1 or
// 2 (2026-12-27: 733 of 866 right pictures refused). So a mark counts within NEAR of its colour, and the marks' colours
// are STEP apart, farther than two of them can meet.
const STEP = 16;
const NEAR = 7;
let marks = 0;
/** The next mark's colour, [r, g, b]: 4096 of them in turn, so none a try just before had. */
const nextMark = () => {
    marks = (marks + 1) % STEP ** 3;
    return [marks >> 8, (marks >> 4) % STEP, marks % STEP].map((level) => level * STEP + STEP / 2);
};

// The card gave none of the tries back: another try later may do. The server and the menu ask again on this text
// (routes/game.js). A plain Error: Chrome puts another class's name before its text ("CardFailed: The ...").
const CARD_FAILED = "The graphics card didn't hand a picture back";

/** What a picture helper answers when drawing failed: null, no picture; only a failed card goes on to the server. */
export function noPicture(error) {
    if (error.message === CARD_FAILED) throw error;
    return null;
}

// A canvas off the graphics card. In Chromium 87 its first read takes it off, for as long as it keeps its size.
function offTheCard(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, 1, 1);
    return canvas;
}

/**
 * The pixels of what `draw(pen)` puts on a canvas of `width` x `height`, sure to have been read back as it was drawn, with
 * a line more over and under them. Throws when the card doesn't hand the picture over.
 *
 * @param {number} width
 * @param {number} height
 * @param {(pen: CanvasRenderingContext2D) => void} draw - called again for each try
 * @returns {ImageData}
 */
export function readDrawn(width, height, draw) {
    for (let tries = 0; tries < TRIES; tries++) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height + 2;
        const pen = canvas.getContext("2d", { willReadFrequently: true });
        pen.save();
        pen.translate(0, 1);
        draw(pen);
        pen.restore();
        // The very first and last pixel, on a line of their own over and under the picture, in a colour no try just before
        // had: with both in their place, all between them came across too. An older read left in memory lies elsewhere.
        const mark = nextMark();
        pen.fillStyle = `rgb(${mark.join()})`;
        pen.clearRect(0, 0, width, 1);
        pen.clearRect(0, height + 1, width, 1);
        pen.fillRect(0, 0, 1, 1);
        pen.fillRect(width - 1, height + 1, 1, 1);
        const pixels = pen.getImageData(0, 0, width, height + 2);
        const { data } = pixels;
        const isMark = (at) => [...mark, 255].every((colour, i) => Math.abs(data[at + i] - colour) <= NEAR);
        if (!isMark(0) || !isMark(data.length - 4)) continue;
        // Nothing but the two: the card may have lost what was to be drawn. Nothing each time is an empty picture.
        // By how solid a pixel is alone: Brave changes the colour of see-through ones too.
        const isEmpty = new Uint32Array(data.buffer, 4, width * (height + 2) - 2).every((pixel) => !(pixel >>> 24));
        if (isEmpty && tries < TRIES - 1) continue;
        return pixels;
    }
    throw new Error(CARD_FAILED);
}

/** What readDrawn reads, on a canvas off the graphics card, so any further read of it is safe. */
export function drawToRead(width, height, draw) {
    const pixels = readDrawn(width, height, draw);
    const own = offTheCard(width, height);
    own.getContext("2d").putImageData(pixels, 0, -1);
    return own;
}

/**
 * What readDrawn reads, as a PNG data URL. An ImageBitmap of pixels never is on the graphics card, while the first read
 * of drawToRead's canvas waits for the card once more: a whole frame of the game with the menu in a window of its own
 * (52 ms a strip, this 18; Electron 11.5, 2026-12-27).
 */
export async function drawToPng(width, height, draw) {
    const pixels = readDrawn(width, height, draw);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("bitmaprenderer").transferFromImageBitmap(await createImageBitmap(pixels, 0, 1, width, height));
    return canvas.toDataURL("image/png");
}
