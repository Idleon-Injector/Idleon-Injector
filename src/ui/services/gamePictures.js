/**
 * The game's small pictures for the menu's rows (cards, items), from the player's running game and kept only while the
 * menu is open: asked a strip at a time (the game side's getGamePictures), each strip shown as soon as it's in.
 */

import van from "../vendor/van-1.6.0.js";
import { fetchGamePictures } from "./api.js";
import { placeMadeOn, reloadPlace } from "./changeLog.js";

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

// What the game's graphics card didn't hand over (the server's `again`), or the menu heard no answer for, by strip or
// <img> address: a function that asks for it once more and says whether that is settled. Asked one after another, and
// less often while the card goes on failing.
const missed = new Map();
const WAITS_MS = [2000, 5000, 10000];
let failures = 0;
let asking = false;
// The missed ones among the pictures of strips, by "kind:name", with the pages that asked for each (by view and page): a
// page that got no picture at first stands without any until it is read again.
const missedBy = new Map();
/** The pages reading right now (useAccountLoad): what a read asks for is its page's, whatever page is open by then. */
export const pagesReading = new Set();

// The pages to read again once their pictures came.
const late = new Map();
const readLate = async () => {
    const places = [...late.values()];
    late.clear();
    for (const place of places) {
        reloadPlace.val = { ...place, unsure: true, pictures: true };
        await new Promise((resolve) => setTimeout(resolve)); // the pages hear of one place at a time
    }
};

const askMissed = async () => {
    for (const [key, ask] of missed) {
        const isSettled = await ask();
        missed.delete(key);
        if (!isSettled) {
            missed.set(key, ask); // to the end: one that never comes keeps none of the others waiting
            setTimeout(askMissed, WAITS_MS[Math.min(++failures, WAITS_MS.length - 1)]);
            return void readLate(); // those that came don't wait for it either
        }
        failures = 0;
    }
    asking = false;
    void readLate();
};

const askLater = (key, ask) => {
    missed.set(key, ask);
    if (asking) return;
    asking = true;
    setTimeout(askMissed, WAITS_MS[0]);
};

/** Asks for one strip; false when the card didn't hand it over, or no answer came. */
const takeStrip = async (kind, batch) => {
    const strip = await fetchGamePictures(kind, batch).catch((error) => ({ again: error.noAnswer }));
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
    return !strip?.again;
};

const loadStrip = async (kind, batch) => {
    const keys = batch.map((name) => `${kind}:${name}`);
    if (!(await takeStrip(kind, batch))) {
        for (const key of keys) missedBy.set(key, new Map());
        askLater(keys.join(), async () => {
            if (!(await takeStrip(kind, batch))) return false;
            for (const key of keys) {
                for (const [id, place] of missedBy.get(key)) late.set(id, place);
                missedBy.delete(key);
            }
            return true;
        });
    }
    for (const key of keys) onTheirWay.delete(key);
};

// The <img>s waiting for the card, by address, and the ones that got their answer, with the address it was for: its next
// error is the page's to hear.
const blank = new Map();
const answered = new WeakMap();

const askImage = async (url) => {
    const waiting = () => [...blank.get(url)].filter((target) => target.src === url); // not on another picture by now
    const isOnPage = () => waiting().some((target) => target.isConnected);
    const answer = isOnPage() && (await fetch(url).catch(() => null));
    if (isOnPage() && (!answer || answer.status === 503)) return false;
    // One that left the page meanwhile gets the same answer, or none: a row shown again later has its name and can retry.
    const targets = waiting();
    blank.delete(url);
    for (const target of targets) {
        answered.set(target, url);
        if (answer.ok) {
            target.src = url;
        } else {
            target.dispatchEvent(new Event("error"));
            answered.delete(target); // for one off the page, whose error the document doesn't hear
        }
    }
    return true;
};

/**
 * Asks again for each <img> of a game picture (a pet, a mob, a pack) that the card didn't hand over; it stays blank until
 * then. For the menu's document, whose capture hears an error before the page's own `onerror`. An error that comes after
 * the answer is the page's: the game has no such picture, or handed over one that doesn't show.
 */
export const watchPictures = () =>
    document.addEventListener(
        "error",
        (event) => {
            const { target } = event;
            const url = target.src;
            if (target.tagName !== "IMG" || !url.includes("/api/game/")) return;
            const isAnswered = answered.get(target) === url;
            answered.delete(target);
            if (isAnswered) return;
            event.stopPropagation();
            if (blank.has(url)) return void blank.get(url).add(target);
            blank.set(url, new Set([target]));
            void askImage(url).then((isSettled) => isSettled || askLater(url, () => askImage(url)));
        },
        true
    );

/**
 * Asks the game for the pictures it hasn't given yet, a strip at a time; each strip shows as soon as it's in. One it
 * didn't have is asked again, and stays null until the answer, so a row that hides its box for it doesn't flicker; one
 * the card didn't hand over is asked for again on its own time, and its page is read again then. Done once every picture
 * in `names` is in, the ones on their way for another page too.
 */
export const loadArt = async (kind, names) => {
    const keyOf = (name) => `${kind}:${name}`;
    // Before any wait: the player may be on another page after it. Not currentPlace: a row's binding can ask here.
    const places = [placeMadeOn(), ...pagesReading];
    const wanted = [...new Set(names)].filter((name) =>
        [art, onTheirWay, missedBy].every((known) => !known.get(keyOf(name)))
    );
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
    for (const name of names)
        for (const place of places) missedBy.get(keyOf(name))?.set(`${place.view} ${place.page}`, place);
};
