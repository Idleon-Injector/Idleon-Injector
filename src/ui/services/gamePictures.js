/**
 * The game's small pictures for the menu's rows (cards, items), from the player's running game and kept only while the
 * menu is open: asked a strip at a time (the game side's getGamePictures), each strip shown as soon as it's in.
 */

import van from "../vendor/van-1.6.0.js";
import { fetchGamePictures } from "./api.js";

// How many pictures one strip holds: 40, the most the game puts in one (see getGamePictures). A mob costs it 2 to 4 ms
// the first time (measured 2026-12-22), so they come 8 at a time and the game never stops for long.
const stripOf = (kind) => (kind === "mob" ? 8 : 40);
/** An empty picture, for an <img> whose picture is still on its way. */
export const NOTHING = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
/**
 * The game's pictures by "kind:name": { image, x, width, height } in a strip, null for none, undefined while asked.
 */
export const art = new Map();
/** Ticks as pictures come in, so the rows paint them. */
export const artReady = van.state(0);

// The strip each picture on its way comes in, so a page that needs one another page asked for waits for it too.
const onTheirWay = new Map();

const loadStrip = async (kind, batch) => {
    const strip = await fetchGamePictures(kind, batch).catch(() => null);
    let image = null;
    if (strip?.png) {
        image = new Image();
        image.src = strip.png;
        await image.decode().catch(() => (image = null));
    }
    batch.forEach((name, i) => {
        const place = image && strip.pictures?.[i];
        art.set(`${kind}:${name}`, place ? { image, ...place } : null);
        onTheirWay.delete(`${kind}:${name}`);
    });
    artReady.val++;
};

/**
 * Asks the game for the pictures it hasn't given yet, a strip at a time; each strip shows as soon as it's in. One it
 * didn't have is asked again, and stays null until the answer, so a row that hides its box for it doesn't flicker. Done
 * once every picture in `names` is in, the ones on their way for another page too.
 */
export const loadArt = async (kind, names) => {
    const keyOf = (name) => `${kind}:${name}`;
    const wanted = [...new Set(names)].filter((name) => !art.get(keyOf(name)) && !onTheirWay.has(keyOf(name)));
    const size = stripOf(kind);
    let strip = Promise.resolve();
    for (let at = 0; at < wanted.length; at += size) {
        const batch = wanted.slice(at, at + size);
        strip = strip.then(() => loadStrip(kind, batch));
        for (const name of batch) {
            if (!art.has(keyOf(name))) art.set(keyOf(name), undefined);
            onTheirWay.set(keyOf(name), strip);
        }
    }
    await Promise.all(names.map((name) => onTheirWay.get(keyOf(name))));
};
