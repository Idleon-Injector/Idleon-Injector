/**
 * The pictures of the Map page, from the player's running game and kept while the menu is open: the worlds' maps, one
 * at a time, dimmed and melting into the page at their edges, and the places' dots and rings.
 */

import { fetchGamePictures } from "./api.js";
import { art, loadArt } from "./gamePictures.js";

// The map's drawn frame, left off, and what is left of it, in the game's own pixels.
export const FRAME = 6;
export const WIDE = 799;
export const HIGH = 421;

// How much of its light each map keeps, one factor for the whole map, so its colours stay its own. The two dark maps keep more.
const LIGHT = { 1: 0.62, 2: 0.62, 3: 0.62, 4: 0.95, 5: 0.9, 6: 0.62, 7: 0.62 };

// The ribbon with the world's name lies on the map's lower right corner and stays whole where the edges melt. The same
// shape on every map, but World 4's little planet hangs on its end.
const ribbon = (world) => {
    const end = world === 4 ? 384 : 395;
    const points = [
        [570, 376],
        [588, 378],
        [588, 371],
        [593, 368],
        [609, 368],
        [652, 372],
        [692, 377],
        [729, 377],
        [748, 374],
        [748, 363],
        [766, 365],
        [783, 371],
        [783, end],
        [758, 390],
        [758, 400],
        [726, 403],
        [692, 402],
        [652, 396],
        [619, 393],
        [600, 393],
        [600, 403],
        [574, 405],
    ];
    const path = new Path2D();
    for (const [x, y] of points) path.lineTo(x, y);
    return path;
};

const makeCanvas = (width, height) => Object.assign(document.createElement("canvas"), { width, height });
const smooth = (t) => {
    const x = Math.max(0, Math.min(1, t));
    return x * x * (3 - 2 * x);
};

// Where a map shows: whole inside a wide soft oval, a little gone at the top, where the page's tabs lie over it.
let oval = null;
const maskOf = (world) => {
    if (!oval) {
        oval = new ImageData(WIDE, HIGH);
        for (let y = 0; y < HIGH; y++)
            for (let x = 0; x < WIDE; x++) {
                const across = Math.abs((x / (WIDE - 1)) * 2 - 1) ** 6;
                const down = Math.abs((y / (HIGH - 1)) * 2 - 1) ** 6;
                const inside = 1 - smooth(((across + down) ** (1 / 6) - 0.84) / 0.16);
                oval.data[(y * WIDE + x) * 4 + 3] = 255 * inside * (0.25 + 0.75 * smooth(y / 55));
            }
    }
    const mask = makeCanvas(WIDE, HIGH);
    const pen = mask.getContext("2d");
    pen.putImageData(oval, 0, 0);
    pen.filter = "blur(0.75px)";
    pen.fill(ribbon(world));
    return mask;
};

const AGAIN = 10_000;
const maps = new Map();
let last = Promise.resolve();
/** A world's map, `{ picture, mask }` in the game's own pixels, or null without a game; asked again ten seconds later. */
export const worldMap = (world) => {
    if (!maps.has(world) || maps.get(world).missed < Date.now() - AGAIN) {
        const entry = {};
        entry.made = last
            .then(async () => {
                const answer = await fetchGamePictures("background", [`UImap${world}`]);
                if (!answer?.png) return null;
                const image = new Image();
                image.src = answer.png;
                await image.decode();
                const picture = makeCanvas(WIDE, HIGH);
                const pen = picture.getContext("2d");
                pen.drawImage(image, -FRAME, -FRAME);
                pen.fillStyle = `rgba(0, 0, 0, ${1 - LIGHT[world]})`;
                pen.fillRect(0, 0, WIDE, HIGH);
                return { picture, mask: maskOf(world) };
            })
            .catch(() => null)
            .then((map) => {
                if (!map) entry.missed = Date.now();
                return map;
            });
        maps.set(world, entry);
        last = entry.made;
    }
    return maps.get(world).made;
};

/** Paint a map at `scale` screen pixels to one of its own. A whole number keeps every pixel a square. */
export const paintMap = (canvas, { picture, mask }, scale) => {
    canvas.width = Math.round(WIDE * scale);
    canvas.height = Math.round(HIGH * scale);
    const pen = canvas.getContext("2d");
    const whole = Math.ceil(scale - 0.01);
    const big = makeCanvas(WIDE * whole, HIGH * whole);
    const bigPen = big.getContext("2d");
    bigPen.imageSmoothingEnabled = false;
    bigPen.drawImage(picture, 0, 0, big.width, big.height);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(big, 0, 0, canvas.width, canvas.height);
    pen.globalCompositeOperation = "destination-in";
    pen.drawImage(mask, 0, 0, canvas.width, canvas.height);
};

// The dots and rings are drawn large once and shown smaller, so they are sharp at every size the map has.
const SIZE = 6;
/** Room around a dot for its shadow, in the game's pixels. */
export const DOT_ROOM = 3;

const glyph = (key, room) => {
    const { image, x, width, height } = art.get(key);
    const canvas = makeCanvas(width + room * 2, height + room * 2);
    canvas.getContext("2d").drawImage(image, x, 0, width, height, room, room, width, height);
    return canvas;
};
const enlarged = (small, filter = "none") => {
    const canvas = makeCanvas(small.width * SIZE, small.height * SIZE);
    const pen = canvas.getContext("2d");
    pen.imageSmoothingEnabled = false;
    pen.filter = filter;
    pen.drawImage(small, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
};
// The game never shows a locked town, so it has no dot for one: the open one without its yellow.
const greyed = (canvas) => {
    const pen = canvas.getContext("2d");
    const pixels = pen.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = pixels;
    for (let at = 0; at < data.length; at += 4) {
        const [red, green, blue] = data.slice(at, at + 3);
        if (Math.max(red, green, blue) - Math.min(red, green, blue) <= 30) continue;
        data.fill(red * 0.3 + green * 0.59 + blue * 0.11, at, at + 3);
    }
    pen.putImageData(pixels, 0, 0);
    return canvas;
};

const SHADOW = "drop-shadow(0 6px 3px rgba(0, 0, 0, 0.5))";
const OPEN = `${SHADOW} brightness(0.84) saturate(0.92)`;
// Darker than the game's, so one shows on World 6's clouds.
const LOCKED = `${SHADOW} brightness(0.7)`;

let marks = null;
/**
 * The dots of a place and of a town, open and locked, and the rings around them, as picture addresses; null without a
 * game.
 */
export const mapMarks = async () => {
    if (marks) return marks;
    await Promise.all([
        loadArt("dot", ["open", "locked", "townopen"]),
        loadArt("page", ["UImapsel", "UImapselB"]),
    ]);
    const keys = ["dot:open", "dot:locked", "dot:townopen", "page:UImapsel", "page:UImapselB"];
    if (!keys.every((key) => art.get(key))) return null;
    marks = {
        place: {
            open: enlarged(glyph("dot:open", DOT_ROOM), OPEN),
            locked: enlarged(glyph("dot:locked", DOT_ROOM), LOCKED),
            ring: enlarged(glyph("page:UImapsel", 0)),
        },
        town: {
            open: enlarged(glyph("dot:townopen", DOT_ROOM), OPEN),
            locked: enlarged(greyed(glyph("dot:townopen", DOT_ROOM)), LOCKED),
            ring: enlarged(glyph("page:UImapselB", 0)),
        },
    };
    return marks;
};
