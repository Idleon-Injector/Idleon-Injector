/**
 * The game's small pictures for the menu's rows (cards, items), from the player's running game and kept only while the
 * menu is open: asked a strip at a time (the game side's getGamePictures), each strip shown as soon as it's in.
 */

import van from "../vendor/van-1.6.0.js";
import { fetchGamePictures } from "./api.js";

// The most pictures the game puts in one strip (see getGamePictures).
const STRIP = 40;
/** An empty picture, for an <img> whose picture is still on its way. */
export const NOTHING = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
/**
 * The game's pictures by "kind:name": { image, x, width, height } in a strip, null for none, undefined while asked.
 */
export const art = new Map();
/**
 * A page that loads again calls this for its own kinds, so a picture the game didn't have is asked again. Only its own:
 * another open page's rows hide their box by their null.
 */
export const forgetMissing = (...kinds) =>
    art.forEach((value, key) => value === null && kinds.includes(key.split(":")[0]) && art.delete(key));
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
 * Asks the game for the pictures not asked yet, STRIP at a time; each strip shows as soon as it's in. Done once every
 * picture in `names` is in, the ones asked before too.
 */
export const loadArt = async (kind, names) => {
    const wanted = [...new Set(names)].filter((name) => !art.has(`${kind}:${name}`));
    let strip = Promise.resolve();
    for (let at = 0; at < wanted.length; at += STRIP) {
        const batch = wanted.slice(at, at + STRIP);
        strip = strip.then(() => loadStrip(kind, batch));
        for (const name of batch) {
            art.set(`${kind}:${name}`, undefined);
            onTheirWay.set(`${kind}:${name}`, strip);
        }
    }
    await Promise.all(names.map((name) => onTheirWay.get(`${kind}:${name}`)));
};
