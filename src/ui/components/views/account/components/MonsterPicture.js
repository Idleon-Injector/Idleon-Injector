import van from "../../../../vendor/van-1.6.0.js";
import { paintFrame } from "../../../../utils/index.js";

const { img, span } = van.tags;

/*
 * A monster's picture from the running game (a pet, a Death Note mob), in the same 56 px box on every row of a list
 * (account.css .monster-picture) and at an even size. Never saved anywhere: the game hands each one over.
 */

// Each monster's idle frames, by the key its page asks for them by, kept while the menu runs, so a monster hovered
// again doesn't ask the game twice.
const strips = new Map();

/**
 * A monster's idle frames, `{ png, width, height, durations, image }` with the strip decoded, or null (no game, no
 * picture). `fetchFrames` asks the game; a failed read is asked again next time (the game may be back).
 *
 * @param {string} key - "pet:3", "mob:frogG": the same key for the same monster
 * @param {() => Promise<object|null>} fetchFrames
 */
export const loadMonsterFrames = (key, fetchFrames) => {
    if (!strips.has(key)) {
        const frames = fetchFrames().then(async (strip) => {
            if (!strip) throw new Error("No picture");
            const image = new Image();
            image.src = strip.png;
            await image.decode();
            return { ...strip, image };
        });
        frames.catch(() => strips.delete(key));
        strips.set(key, frames);
    }
    return strips.get(key).catch(() => null);
};

// How big a monster looks: each one is drawn with the area of a MONSTER_SIZE-px square (√(width × height) =
// MONSTER_SIZE, from its trimmed frame 0), so flat and wide ones look as big as tall ones; the longest side still fits
// the 56 px box. A tuning dial, set by eye on the real Pets tab: at 42 about one pet in five is held back by the box
// (wide ones); at 44 it's one in three, and those wide pets start to look bigger than the rest.
const MONSTER_SIZE = 42;

// The part of a picture the monster fills (alpha above 8), from the menu's own copy of frame 0.
const trimmedSize = (image) => {
    const copy = document.createElement("canvas");
    copy.width = image.naturalWidth;
    copy.height = image.naturalHeight;
    const pen = copy.getContext("2d", { willReadFrequently: true });
    pen.drawImage(image, 0, 0);
    const pixels = pen.getImageData(0, 0, copy.width, copy.height).data;
    let left = copy.width;
    let top = copy.height;
    let right = -1;
    let bottom = -1;
    for (let y = 0; y < copy.height; y++) {
        for (let x = 0; x < copy.width; x++) {
            if (pixels[(y * copy.width + x) * 4 + 3] <= 8) continue;
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            bottom = y;
        }
    }
    return right < 0
        ? { width: copy.width, height: copy.height }
        : { width: right - left + 1, height: bottom - top + 1 };
};

/**
 * Frame 0 stands still; `play` loops the idle frames at the same size while the pointer is on its row (never with
 * reduced motion), `stop` puts frame 0 back. With no picture the box goes away and the row shows the name as it always
 * did; `retry` asks the game again for one that failed (a Refresh: the game may be back).
 *
 * @param {object} opts
 * @param {string} opts.key - its idle frames' key (see loadMonsterFrames)
 * @param {string | (() => string|null|undefined)} opts.stillUrl - frame 0 as a PNG, a 404 without one. As a function
 *   (MobPicture): null for no picture, undefined while it's on its way, which leaves the box blank until `retry`
 * @param {() => Promise<object|null>} opts.fetchFrames
 * @param {number} [opts.size] - how big it looks, for a page whose box isn't a row's (the Fenceyard's)
 * @returns {{ box: HTMLElement, play: () => void, stop: () => void, retry: () => void }}
 */
export const MonsterPicture = ({ key, stillUrl, fetchFrames, size = MONSTER_SIZE }) => {
    const box = span({ class: "monster-picture", "aria-hidden": "true" });
    // Loads frame 0 lazily; once it's in, the canvas takes its place.
    const still = img({ class: "monster-picture__art", alt: "", loading: "lazy" });
    let asked = false;
    const ask = () => {
        const url = typeof stillUrl === "function" ? stillUrl() : stillUrl;
        box.hidden = url === null;
        asked = Boolean(url);
        if (url) still.src = url;
    };
    const canvas = van.tags.canvas({ class: "monster-picture__art" });
    // The idle frames, each painted once at the monster's size, after the first hover.
    let painted = null;
    let timer = 0;
    let hovered = false;

    still.onload = () => {
        const { naturalWidth: width, naturalHeight: height } = still;
        const monster = trimmedSize(still);
        // The box's side comes from the style (read from it: a tab switched away mid-load has no layout). The picture
        // holds every idle frame, so it's what has to fit; frame 0's trimmed monster sets the size.
        const side = parseFloat(getComputedStyle(box).width);
        const scale = Math.min(size / Math.sqrt(monster.width * monster.height), side / Math.max(width, height));
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(width * scale * ratio));
        canvas.height = Math.max(1, Math.round(height * scale * ratio));
        box.style.setProperty("--picture-w", `${canvas.width / ratio}px`);
        box.style.setProperty("--picture-h", `${canvas.height / ratio}px`);
        paintFrame(canvas, still, 0, width, height);
        still.replaceWith(canvas);
    };
    still.onerror = () => (box.hidden = true);
    box.append(still);
    ask();
    const retry = () => {
        if (box.hidden || !asked) ask();
    };

    const show = (frame) => {
        const pen = canvas.getContext("2d");
        pen.clearRect(0, 0, canvas.width, canvas.height);
        pen.drawImage(painted[frame], 0, 0);
    };

    const play = async () => {
        hovered = true;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !canvas.isConnected) return;
        const strip = await loadMonsterFrames(key, fetchFrames);
        // Left again while the frames came, already playing, or a monster with one idle frame: it stays still.
        if (!strip || !hovered || timer || strip.durations.length < 2) return;
        painted ??= strip.durations.map((_, index) => {
            const frame = document.createElement("canvas");
            frame.width = canvas.width;
            frame.height = canvas.height;
            paintFrame(frame, strip.image, index, strip.width, strip.height);
            return frame;
        });
        let frame = 0;
        const next = () => {
            // A row taken off the page gets no mouseleave: its loop ends here.
            if (!box.isConnected) return stop();
            frame = (frame + 1) % painted.length;
            show(frame);
            timer = setTimeout(next, strip.durations[frame]);
        };
        timer = setTimeout(next, strip.durations[0]);
    };

    const stop = () => {
        hovered = false;
        clearTimeout(timer);
        timer = 0;
        if (painted) show(0);
    };

    return { box, play, stop, retry };
};
