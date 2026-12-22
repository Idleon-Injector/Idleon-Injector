/**
 * The single lines inside the pages (a stamp, a vial, a vault upgrade), for the menu's search. The game names them, so
 * each page with `lines` (definePage) reads its own from the game: once while the menu is open, page by page in the
 * browser's idle moments. A page that can't be read yet (no character in play), or whose lines change (`linesChange`),
 * is asked again the next time the search opens.
 */

import van from "../vendor/van-1.6.0.js";
import { idle } from "../services/pagePictures.js";
import { pageTitle } from "./menuModel.js";
import { menuSearchEntries, menuTree } from "./pageRegistry.js";

/** The lines read so far, as search entries. */
const lineEntries = van.state([]);
const read = new Map(); // each page's, by its id
let reading = false;

/** Everything the menu's search finds that isn't a cheat or an account option: the pages and what stands on them. */
export const placeEntries = van.derive(() => {
    const lines = lineEntries.val;
    if (!lines.length) return menuSearchEntries.val;
    // A part of a page the game names too is that line, with what it gives.
    const keyOf = ({ target }) => `${target.page}:${target.part.toLowerCase()}`;
    const named = new Set(lines.map(keyOf));
    return [...menuSearchEntries.val.filter((entry) => !entry.target.part || !named.has(keyOf(entry))), ...lines];
});

/** A page's lines ([name, bonus, tab, pick]) as search entries: no blanks, and the same line only once. */
export const linesToEntries = (lines, { world, system, page }) => {
    const place = [world.label, page.system, system.pages.length > 1 ? pageTitle(page, system) : ""];
    const where = [...new Set(place)].filter(Boolean).join(" › ");
    const entries = new Map();
    for (const [name, bonus = "", tab, pick] of lines.filter((line) => line?.[0]))
        entries.set([name, bonus, tab, pick].join("|"), {
            label: name,
            where,
            words: bonus ? [bonus] : [],
            target: { world: world.id, page: page.id, tab, pick, part: name, bonus },
        });
    return [...entries.values()];
};

/** Read the lines of every page not read yet. */
export const readLines = async () => {
    if (reading || !menuTree.rawVal) return;
    reading = true;
    let isNew = false;
    for (const world of menuTree.rawVal)
        for (const system of world.systems)
            for (const page of system.pages) {
                if (!page.lines || (read.has(page.id) && !page.linesChange)) continue;
                await new Promise(idle);
                try {
                    const entries = linesToEntries(await page.lines(), { world, system, page });
                    if (!entries.length || JSON.stringify(entries) === JSON.stringify(read.get(page.id))) continue;
                    read.set(page.id, entries);
                    isNew = true;
                } catch (error) {
                    console.warn(`The search can't find the lines of ${page.id} yet: ${error.message}`);
                }
            }
    reading = false;
    if (isNew) lineEntries.val = [...read.values()].flat();
};
