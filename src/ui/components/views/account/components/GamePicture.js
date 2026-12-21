import van from "../../../../vendor/van-1.6.0.js";
import { art, artReady, loadArt, NOTHING } from "../../../../services/gamePictures.js";
import { paintFrame } from "../../../../utils/index.js";

const { img, span } = van.tags;

// The pictures the game puts in one strip (see getGamePictures), so the first strip is what the page shows first.
const STRIP = 40;

/**
 * Asks the game for a page's pictures. The first strip comes in before the rows show, so a row never gains its box
 * later and moves; the rest follow a strip at a time. `shown` is whether the game hands any over (no game yet, or
 * images it won't share: none): without pictures the rows are as they always were.
 *
 * @param {string} kind "item", "talent" or "royal"
 * @param {string[]} names in the order the page shows them
 * @param {{ val: boolean }} shown the page's state, for its GamePictures
 */
export const loadPictures = async (kind, names, shown) => {
    await loadArt(kind, names.slice(0, STRIP));
    shown.val = names.some((name) => art.get(`${kind}:${name}`));
    if (shown.val) void loadArt(kind, names.slice(STRIP));
};

/** The class of a value row with a picture (in its `rowClass` function), while the page shows pictures (account.css). */
export const pictureRow = (shown) => (shown.val ? "account-row--picture" : "");

const painted = new Map();
/**
 * A picture as { url, width, height }: cut to the part it fills (alpha above 8), then drawn at an even size (the area
 * of a `size`-px square, its longest side at most `most`) as the pets page draws its pets (paintFrame), crisp at any
 * screen scale. Undefined while it's on its way, null when there's none or the game's file is blank.
 */
const paint = (kind, name, size, most) => {
    const pic = art.get(`${kind}:${name}`);
    if (!pic) return pic;
    const ratio = window.devicePixelRatio || 1;
    const key = `${kind}:${name}|${size}|${most}|${ratio}`;
    if (painted.has(key)) return painted.get(key);
    const cell = document.createElement("canvas");
    cell.width = pic.width;
    cell.height = pic.height;
    const pen = cell.getContext("2d");
    pen.drawImage(pic.image, pic.x, 0, pic.width, pic.height, 0, 0, pic.width, pic.height);
    const pixels = pen.getImageData(0, 0, pic.width, pic.height).data;
    let [left, top, right, bottom] = [pic.width, pic.height, -1, -1];
    for (let y = 0; y < pic.height; y++) {
        for (let x = 0; x < pic.width; x++) {
            if (pixels[(y * pic.width + x) * 4 + 3] <= 8) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = y;
        }
    }
    let result = null;
    if (right >= 0) {
        const crop = document.createElement("canvas");
        crop.width = right - left + 1;
        crop.height = bottom - top + 1;
        crop.getContext("2d").drawImage(cell, left, top, crop.width, crop.height, 0, 0, crop.width, crop.height);
        const scale = Math.min(size / Math.sqrt(crop.width * crop.height), most / Math.max(crop.width, crop.height));
        const out = document.createElement("canvas");
        out.width = Math.max(1, Math.round(crop.width * scale * ratio));
        out.height = Math.max(1, Math.round(crop.height * scale * ratio));
        paintFrame(out, crop, 0, crop.width, crop.height);
        result = { url: out.toDataURL("image/png"), width: out.width / ratio, height: out.height / ratio };
    }
    painted.set(key, result);
    return result;
};

/**
 * The game's own small picture of a thing before its name, in the same box on every row, with no tile and no frame
 * (account.css). With no pictures from the game (or none for this name) the box goes and the row is as it always was.
 *
 * @param {object} opts
 * @param {string} opts.kind "item", "talent" or "royal"
 * @param {string} opts.name
 * @param {{ val: boolean }} opts.shown whether the game hands the page's pictures over (loadPictures)
 * @param {number} opts.box the box's side in px, the same on every row so the names line up
 * @param {number} opts.size how big it looks: drawn with the area of a square this wide. A dial set by eye
 * @param {number} [opts.most] its longest side in px
 */
export const GamePicture = ({ kind, name, shown, box, size, most = box }) => {
    const picture = () => (artReady.val, paint(kind, name, size, most));
    return span(
        {
            class: "game-picture",
            "aria-hidden": "true",
            hidden: () => !shown.val || picture() === null,
            style: () => {
                const now = picture();
                return `--picture-box: ${box}px; --picture-w: ${now?.width ?? 0}px; --picture-h: ${now?.height ?? 0}px`;
            },
        },
        img({ class: "game-picture__art", alt: "", src: () => picture()?.url ?? NOTHING })
    );
};
