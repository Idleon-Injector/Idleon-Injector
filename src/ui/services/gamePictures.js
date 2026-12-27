/**
 * The game's small pictures for the menu's rows (cards, items), from the player's running game and kept only while the
 * menu is open: asked a strip at a time (the game side's getGamePictures), each strip shown as soon as it's in.
 */

import van from "../vendor/van-1.6.0.js";
import { fetchGamePictures } from "./api.js";
import { currentPlace, reloadPlace } from "./changeLog.js";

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

// What the game's graphics card didn't hand over (the server's `again`), by strip or <img>: a function that asks for it
// once more and says whether that is settled. Asked one after another, and less often while the card goes on failing.
const missed = new Map();
const WAITS_MS = [2000, 5000, 10000];
let failures = 0;
let asking = false;
// The pages whose strips came late: one that got no picture at first stands without any until it is read again.
const late = new Map();

const askMissed = async () => {
    for (const [key, ask] of missed) {
        if (!(await ask())) {
            failures++;
            missed.delete(key);
            missed.set(key, ask); // to the end: one that never comes keeps none of the others waiting
            return void setTimeout(askMissed, WAITS_MS[Math.min(failures, WAITS_MS.length - 1)]);
        }
        failures = 0;
        missed.delete(key);
    }
    asking = false;
    const places = [...late.values()];
    late.clear();
    for (const place of places) {
        reloadPlace.val = { ...place, unsure: true };
        await new Promise((resolve) => setTimeout(resolve)); // the pages hear of one place at a time
    }
};

const askLater = (key, ask) => {
    missed.set(key, ask);
    if (asking) return;
    asking = true;
    setTimeout(askMissed, WAITS_MS[0]);
};

/** Asks for one strip; false when the card didn't hand it over. */
const takeStrip = async (kind, batch) => {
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
    return !strip?.again;
};

const loadStrip = async (kind, batch) => {
    const place = currentPlace();
    if (await takeStrip(kind, batch)) return;
    askLater(`${kind}:${batch}`, async () => {
        const missing = batch.filter((name) => !art.get(`${kind}:${name}`));
        if (missing.length && !(await takeStrip(kind, missing))) return false;
        late.set(`${place.view} ${place.page}`, place);
        return true;
    });
};

// The <img>s whose error is the page's to hear: the game has no such picture.
const settled = new WeakSet();

/**
 * Asks again for each <img> of a game picture (a pet, a mob, a pack) that the card didn't hand over; it stays blank until
 * then. For the menu's document, whose capture hears an error before the page's own `onerror`.
 */
export const watchPictures = () =>
    document.addEventListener(
        "error",
        (event) => {
            const { target } = event;
            if (target.tagName !== "IMG" || !target.src.includes("/api/game/") || settled.delete(target)) return;
            event.stopPropagation();
            const url = target.src;
            const ask = async () => {
                if (target.src !== url) return true; // another picture by now
                const answer = await fetch(url).catch(() => null);
                if (answer?.status === 503) return false;
                if (answer?.ok) {
                    target.src = url;
                } else {
                    settled.add(target);
                    target.dispatchEvent(new Event("error"));
                }
                return true;
            };
            void ask().then((isSettled) => isSettled || askLater(target, ask));
        },
        true
    );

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
