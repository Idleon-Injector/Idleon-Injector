/**
 * The game's small pictures for the menu's rows (cards, items), from the player's running game and kept only while the
 * menu is open: asked a strip at a time (the game side's getGamePictures), each strip shown as soon as it's in.
 */

import van from "../vendor/van-1.6.0.js";
import { fetchGamePictures } from "./api.js";
import { onScreen } from "../state/onScreen.js";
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

// The missed ones among the pictures of strips, by "kind:name", with the pages that asked for each (by view and page): a
// page that got no picture at first stands without any until it is read again.
const missedBy = new Map();
/** The pages reading right now (useAccountLoad): what a read asks for is its page's, whatever page is open by then. */
export const pagesReading = new Set();

// The pages to read again once their pictures came.
const late = new Map();
let reading = false;
const readLate = async () => {
    if (reading) return; // for the other queue's pages: these come after them
    reading = true;
    for (const [id, place] of late) {
        late.delete(id);
        reloadPlace.val = { ...place, unsure: true, pictures: true };
        await new Promise((resolve) => setTimeout(resolve)); // the pages hear of one place at a time
    }
    reading = false;
};

// Pictures to ask for once more, by strip or <img> address: `ask` says what it still waits for (the server's `again`),
// if anything. Asked one after another, until one still has to wait: less and less often while the game's graphics card
// fails (or no answer comes), and at one pace for monsters the game hasn't loaded yet, as at its character select. Nothing
// tells the menu when a character enters; one ask stands for all monsters and reads no picture until then.
// The server's "rest" is another picture's failure and says nothing about the one asked for.
const CARD_WAITS_MS = [2000, 5000, 10000];
const PACE_MS = 3000;
const makeQueue = () => {
    const missed = new Map();
    let failures = 0;
    let asking = false;
    const askMissed = async () => {
        if (!onScreen()) return void setTimeout(askMissed, PACE_MS); // nobody sees them now
        for (const [key, ask] of missed) {
            const again = await ask();
            missed.delete(key);
            if (again === true) failures++;
            else if (again !== "rest") failures = 0;
            if (again) {
                missed.set(key, ask); // to the end: one that never comes keeps none of the others waiting
                const cardWait = CARD_WAITS_MS[Math.min(failures, CARD_WAITS_MS.length - 1)];
                setTimeout(askMissed, again === true ? cardWait : PACE_MS);
                return void readLate(); // those that came don't wait for it either
            }
        }
        asking = false;
        void readLate();
    };
    return (key, ask) => {
        missed.set(key, ask);
        if (asking) return;
        asking = true;
        setTimeout(askMissed, CARD_WAITS_MS[0]);
    };
};
// The pictures with monsters on them wait on their own, whatever for, so neither they nor the others hold each other up:
// strips of mobs, and an <img> of a pet or a mob.
const monsterQueue = makeQueue();
const otherQueue = makeQueue();
const askLater = (key, ask) => (/^mob:|\/(pet|mob)-picture\?/.test(key) ? monsterQueue : otherQueue)(key, ask);

/** Asks for one strip; what it still waits for (see makeQueue) when it, or some of it, didn't come. */
const takeStrip = async (kind, batch) => {
    const strip = await fetchGamePictures(kind, batch).catch((error) => ({ again: error.noAnswer }));
    let image = null;
    if (strip?.png) {
        image = new Image();
        image.src = strip.png;
        await image.decode().catch(() => (image = null));
    }
    let isNews = false;
    batch.forEach((name, i) => {
        const key = `${kind}:${name}`;
        const place = image && strip.pictures?.[i];
        isNews ||= Boolean(place) || art.get(key) === undefined;
        art.set(key, place ? { image, ...place } : null);
    });
    if (isNews) artReady.val++; // rows drawn anew for nothing, each time they are asked for, would flicker
    return strip?.again;
};

const loadStrip = async (kind, batch) => {
    const keys = batch.map((name) => `${kind}:${name}`);
    const again = await takeStrip(kind, batch);
    if (again) {
        for (const key of keys) missedBy.set(key, new Map());
        askLater(keys.join(), async () => {
            // Not those that came: the game would read them again each time, and a failed read would take them away.
            const stillAgain = await takeStrip(
                kind,
                batch.filter((name) => !art.get(`${kind}:${name}`))
            );
            if (stillAgain) return stillAgain;
            for (const key of keys) {
                for (const [id, place] of missedBy.get(key)) late.set(id, place);
                missedBy.delete(key);
            }
            return null;
        });
    }
    for (const key of keys) onTheirWay.delete(key);
};

// The <img>s waiting for their picture, by address, and the ones that got their answer, with the address it was for: its next
// error is the page's to hear.
const blank = new Map();
const answered = new WeakMap();
// One waiting is out of sight in its place: Chromium draws a frame and a torn picture for it. Whatever loads in it shows.
const show = ({ target }) => (target.style.visibility = "");

// Asks for one; what it still waits for (see makeQueue), or null once it is settled.
const askImage = async (url) => {
    const waiting = () => [...blank.get(url)].filter((target) => target.src === url); // not on another picture by now
    const isOnPage = () => waiting().some((target) => target.isConnected);
    const answer = isOnPage() && (await fetch(url).catch(() => null));
    if (isOnPage() && !answer) return true;
    if (isOnPage() && answer.status === 503) return (await answer.json().catch(() => null))?.again ?? true;
    // One that left the page meanwhile gets the same answer, or none: a row shown again later has its name and can retry.
    const targets = waiting();
    blank.delete(url);
    for (const target of targets) {
        answered.set(target, url);
        if (answer?.ok) {
            target.src = url;
        } else {
            show({ target });
            target.dispatchEvent(new Event("error"));
            answered.delete(target); // for one off the page, whose error the document doesn't hear
        }
    }
    return null;
};

/**
 * Asks again for each <img> of a game picture (a pet, a mob, a pack) that can still come (a 503); it stays blank until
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
            target.style.visibility = "hidden";
            target.addEventListener("load", show, { once: true });
            if (blank.has(url)) return void blank.get(url).add(target);
            blank.set(url, new Set([target]));
            void askImage(url).then((again) => again && askLater(url, () => askImage(url)));
        },
        true
    );

/**
 * Asks the game for the pictures it hasn't given yet, a strip at a time; each strip shows as soon as it's in. One it
 * didn't have is asked again, and stays null until the answer, so a row that hides its box for it doesn't flicker; one
 * that can still come (the card failed, the monsters aren't loaded) is asked for again on its own time, and its page is read again then. Done once every picture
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
