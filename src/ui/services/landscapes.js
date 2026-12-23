/**
 * The landscape at the top of a world's pages: the world's background from the player's running game, turned into
 * evening by a worker (landscapeWorker.js) once and kept while the menu is open. Asked for one at a time.
 */

import { fetchGamePictures } from "./api.js";

// The game's background per world (picked 2026-12-22).
const BACKGROUNDS = { 1: "6bg", 2: "14bg", 3: "16bg", 4: "8bg", 5: "24bg", 6: "29bg", 7: "32bg" };

/** World 1 to 7, the worlds that have one. */
export const hasLandscape = (world) => world in BACKGROUNDS;

let worker = null;
const answers = new Map();
const paint = (key, message) =>
    new Promise((done) => {
        worker ??= Object.assign(new Worker(new URL("./landscapeWorker.js", import.meta.url)), {
            onmessage: ({ data }) => answers.get(`${data.world}:${data.wide}`)(data.bitmap),
            onerror: () => answers.forEach((answer) => answer(null)),
        });
        answers.set(key, done);
        worker.postMessage(message);
    });

const ASK_AGAIN = 10_000;
const landscapes = new Map();
let last = Promise.resolve();
/**
 * A world's landscape as an ImageBitmap, 493 high and 1668 wide (2308 for a window wider than 1920, `wide`), or null
 * without a game or without its picture; a call ten seconds later asks again.
 */
export const landscape = (world, wide) => {
    const key = `${world}:${wide}`;
    if (!landscapes.has(key) || landscapes.get(key).missed < Date.now() - ASK_AGAIN) {
        const entry = {};
        entry.made = last
            .then(() => fetchGamePictures("background", [BACKGROUNDS[world]]))
            .then((answer) => answer?.png && paint(key, { file: answer.png, world, wide }))
            .catch(() => null)
            .then((bitmap) => {
                if (!bitmap) entry.missed = Date.now();
                return bitmap || null;
            });
        landscapes.set(key, entry);
        last = entry.made;
    }
    return landscapes.get(key).made;
};
