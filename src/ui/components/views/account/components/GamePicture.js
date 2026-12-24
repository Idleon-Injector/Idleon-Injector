import van from "../../../../vendor/van-1.6.0.js";
import { art, artReady, loadArt, NOTHING } from "../../../../services/gamePictures.js";
import { paintUrls } from "../../../../utils/index.js";
import { resolveValue } from "../accountShared.js";
import { CUTOUTS } from "./arcadeCutouts.js";

const { img, span } = van.tags;

// The most pictures the game puts in one strip (see getGamePictures), so the first strip is what the page shows first.
const STRIP = 40;

/**
 * Asks the game for a page's pictures. The first strip comes in before the rows show, so a row never gains its box
 * later and moves; the rest follow a strip at a time. `shown` is whether the game hands any over (no game yet, or
 * images it won't share: none): without pictures the rows are as they always were. Once true it stays: the menu keeps
 * the pictures it has, so a tab opened while the game is away takes no other tab's boxes with it.
 *
 * @param {string} kind a kind of getGamePictures ("item", "meal", "mob")
 * @param {string[]} names in the order the page shows them
 * @param {{ val: boolean }} shown the page's state, for its GamePictures
 */
export const loadPictures = async (kind, names, shown) => {
    await loadArt(kind, names.slice(0, STRIP));
    if (names.some((name) => art.get(`${kind}:${name}`))) shown.val = true;
    if (shown.val) void loadArt(kind, names.slice(STRIP));
};

/** The class of a value row with a picture (in its `rowClass` function), while the page shows pictures (account.css). */
export const pictureRow = (shown) => (shown.val ? "account-row--picture" : "");

/**
 * One list's pictures, one before each row's name: the three things a page needs, under one name.
 *
 *     const pictures = rowPictures({ kind: "meal", box: 48, size: 40 });
 *     // in the page's load, before its rows are made, so no row moves when they come in:
 *     await pictures.load(meals.map((meal) => String(meal.index)));
 *     // in a row:
 *     info: [pictures.of(String(meal.index)), RowTitles({ bonus, name })], rowClass: pictures.rowClass
 *
 * A row whose thing changes (an egg's rarity) gives `of` a function; an empty name (no egg there) keeps the picture's
 * room, so the names stay in line. A row of another kind in the list (Dead cells) makes its own GamePicture with
 * `shown`. A NumberList takes the whole of it. Tabs that are read together: tabPictures.
 *
 * @param {{ kind: string, box?: number, size?: number, most?: number, shown?: object }} opts as GamePicture takes them
 */
export const rowPictures = ({ kind, box = 48, size = 40, most, shown = van.state(false) }) => ({
    shown,
    load: (names) => loadPictures(kind, names, shown),
    of: (name) => GamePicture({ kind, name, shown, box, size, most }),
    rowClass: () => pictureRow(shown),
});

/**
 * The pictures of a page that reads every tab at once: `tabPictures(activeId)` gives a maker, and
 * `maker(tabId, opts)` one tab's rowPictures (a tab with pictures of two kinds makes two).
 *
 *     const activeId = van.state("boats"); // also the TabbedList's
 *     const picturesOf = tabPictures(activeId);
 *     const pictures = picturesOf("islands", { kind: "treasure" }); // then as rowPictures'
 *
 * Only the open tab's pictures are asked for, another tab's once it opens. The tabs share `shown`, so a closed tab's
 * rows have their boxes before it opens and nothing moves then; when the open tab has no pictures (no maker, or no names
 * in its load), the first one that has some asks for one, to know whether the game hands them over. Only a tab's first `load` waits for its pictures:
 * once its rows stand, a reload (after a save, say) is done without them.
 *
 * @param {{ val: string }} activeId the page's open tab
 */
export const tabPictures = (activeId) => {
    const shown = van.state(false);
    const tabs = [];
    const isOpen = (tab) => tab.id === activeId.val;
    const ask = async (tab) => {
        if (isOpen(tab) && tab.names.length) return loadPictures(tab.kind, tab.names, shown);
        // The tabs load in any order: whether the open one has pictures, and which is the first with some, is known only
        // once those have loaded, so the load that settles it asks. rawVal: opening a tab must not run again for it.
        if (shown.rawVal || tabs.some((each) => isOpen(each) && (!each.loaded || each.names.length))) return;
        const first = tabs.find((each) => !each.loaded || each.names.length);
        if (first?.loaded) await loadPictures(first.kind, first.names.slice(0, 1), shown);
    };
    van.derive(() => {
        const open = activeId.val;
        for (const tab of tabs) if (tab.id === open) void ask(tab);
    });
    return (id, opts) => {
        const tab = { id, kind: opts.kind, names: [], loaded: false, waited: false };
        tabs.push(tab);
        return {
            ...rowPictures({ ...opts, shown }),
            load: async (names) => {
                tab.names = names.filter(Boolean);
                tab.loaded = true;
                const asked = ask(tab);
                if (!tab.waited) await asked;
                tab.waited = true;
            },
        };
    };
};

/**
 * Pictures of one strip, each cut to the part it fills (alpha above 8), with the even size to draw it at (the area of a
 * `size`-px square, its longest side at most `most`), for paintUrls. Null for one whose file is blank. The strip's
 * pixels are read once: in the Steam game's Chromium each read waits for the graphics card (a read a picture held the
 * menu up for 0.16 s a strip, one for all 0.09 s, measured 2026-12-23).
 */
const cutAll = (kind, pics, size, most, ratio) => {
    const from = Math.min(...pics.map(({ x }) => x));
    const strip = document.createElement("canvas");
    strip.width = Math.max(...pics.map(({ x, width }) => x + width)) - from;
    strip.height = Math.max(...pics.map(({ height }) => height));
    const pen = strip.getContext("2d", { willReadFrequently: true });
    pen.drawImage(pics[0].image, -from, 0);
    const shot = pen.getImageData(0, 0, strip.width, strip.height);
    const pixels = shot.data;
    return pics.map(({ x: at, width, height }) => {
        const x0 = at - from;
        if (CUTOUTS[kind]) {
            const own = new Uint8ClampedArray(width * height * 4);
            const line = (y) => (y * strip.width + x0) * 4;
            for (let y = 0; y < height; y++) own.set(pixels.subarray(line(y), line(y) + width * 4), y * width * 4);
            CUTOUTS[kind](own, width, height);
            for (let y = 0; y < height; y++) pixels.set(own.subarray(y * width * 4, (y + 1) * width * 4), line(y));
        }
        let [left, top, right, bottom] = [width, height, -1, -1];
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                if (pixels[(y * strip.width + x0 + x) * 4 + 3] <= 8) continue;
                left = Math.min(left, x);
                right = Math.max(right, x);
                top = Math.min(top, y);
                bottom = y;
            }
        }
        if (right < 0) return null;
        const crop = document.createElement("canvas");
        crop.width = right - left + 1;
        crop.height = bottom - top + 1;
        crop.getContext("2d", { willReadFrequently: true }).putImageData(shot, -x0 - left, -top);
        const scale = Math.min(size / Math.sqrt(crop.width * crop.height), most / Math.max(crop.width, crop.height));
        return {
            source: crop,
            width: crop.width,
            height: crop.height,
            outWidth: Math.max(1, Math.round(crop.width * scale * ratio)),
            outHeight: Math.max(1, Math.round(crop.height * scale * ratio)),
        };
    });
};

const painted = new Map();
// The strips painted once already.
const begun = new WeakSet();
/**
 * A picture as { url, width, height }, drawn as the pets page draws its pets, crisp at any screen scale. Undefined while
 * it's on its way, null when there's none or it's blank. The first one asked for paints its whole strip, whose rows show
 * together; at another size after that (an item's opened card) each is painted by itself.
 */
const paint = (kind, name, size, most) => {
    const pic = art.get(`${kind}:${name}`);
    if (!pic) return pic;
    const ratio = window.devicePixelRatio || 1;
    const keyOf = (picture) => `${picture}|${size}|${most}|${ratio}`;
    const key = keyOf(`${kind}:${name}`);
    if (!painted.has(key)) {
        const together = begun.has(pic.image) ? [[`${kind}:${name}`, pic]] : art;
        begun.add(pic.image);
        const strip = [...together].filter(([, other]) => other?.image === pic.image);
        const cuts = new Map();
        cutAll(
            kind,
            strip.map(([, other]) => other),
            size,
            most,
            ratio
        ).forEach((own, i) => {
            if (own) cuts.set(keyOf(strip[i][0]), own);
            else painted.set(keyOf(strip[i][0]), null);
        });
        const urls = paintUrls([...cuts.values()]);
        [...cuts].forEach(([picture, { outWidth, outHeight }], i) =>
            painted.set(picture, { url: urls[i], width: outWidth / ratio, height: outHeight / ratio })
        );
    }
    return painted.get(key);
};

/**
 * The game's own small picture of a thing before its name, in the same box on every row, with no tile and no frame
 * (account.css). With no pictures from the game (or none for this name) the box goes and the row is as it always was.
 *
 * @param {object} opts
 * @param {string} opts.kind a kind of getGamePictures ("item", "meal", "mob")
 * @param {string|(() => string)} opts.name "" for nothing there now: the box keeps its room, with no picture
 * @param {{ val: boolean }} opts.shown whether the game hands the page's pictures over (loadPictures)
 * @param {number} opts.box the box's side in px, the same on every row so the names line up
 * @param {number} opts.size how big it looks: drawn with the area of a square this wide. A dial set by eye
 * @param {number} [opts.most] its longest side in px
 * @param {boolean} [opts.keepsRoom] a name with no picture keeps the box's room, so the names stay in line
 */
export const GamePicture = ({ kind, name, shown, box, size, most = box, keepsRoom = false }) => {
    const picture = () => {
        const now = resolveValue(name);
        if (now === "") return undefined;
        // Only while it's missing: with it in, the pictures still to come (the Slab has 1983) leave this row alone.
        if (!art.get(`${kind}:${now}`)) void artReady.val;
        return paint(kind, now, size, most);
    };
    return span(
        {
            class: "game-picture",
            "aria-hidden": "true",
            hidden: () => !shown.val || (!keepsRoom && picture() === null),
            style: () => {
                const now = picture();
                return `--picture-box: ${box}px; --picture-w: ${now?.width ?? 0}px; --picture-h: ${now?.height ?? 0}px`;
            },
        },
        img({ class: "game-picture__art", alt: "", src: () => picture()?.url ?? NOTHING })
    );
};
