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
 * A page that loads again deletes the nulls first, so a picture the game didn't have is asked again.
 */
export const art = new Map();
/** Ticks as pictures come in, so the rows paint them. */
export const artReady = van.state(0);

/** Asks the game for the pictures not asked yet, STRIP at a time; each strip shows as soon as it's in. */
export const loadArt = async (kind, names) => {
    const wanted = [...new Set(names)].filter((name) => !art.has(`${kind}:${name}`));
    wanted.forEach((name) => art.set(`${kind}:${name}`, undefined));
    for (let at = 0; at < wanted.length; at += STRIP) {
        const batch = wanted.slice(at, at + STRIP);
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
        });
        artReady.val++;
    }
};
