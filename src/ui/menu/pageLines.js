/**
 * The single lines inside the pages (a stamp, a vial, a vault upgrade), for the menu's search. The game names them, so
 * each page with `lines` (definePage) reads its own from the game: once while the menu is open, a few pages at a time in
 * the browser's idle moments. A page that can't be read yet (no character in play), or whose lines change
 * (`linesChange`), is asked again the next time the search opens.
 */

import van from "../vendor/van-1.6.0.js";
import { idle } from "../services/pagePictures.js";
import { placeOfPage } from "./menuModel.js";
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

/** What a line gives, when that is a name ("Drop Rate %") and not a sentence, or nothing much ("LV"). */
const isName = (bonus) => bonus.length <= 34 && !bonus.includes(",") && /[a-z]{3}/i.test(bonus);

/**
 * A page's lines ([name, bonus, tab, pick]) as search entries: no blanks, and the same line only once. Two of one name on
 * different tabs ("Bucket Fill Rate" of the Hole's Caverns) end with their tab, so they never read the same.
 */
export const linesToEntries = (lines, { world, system, page }) => {
    const where = placeOfPage(world, system, page);
    const entries = new Map();
    const named = lines.filter((line) => line?.[0]);
    const tabsOf = new Map();
    for (const [name, , tab] of named) tabsOf.set(name, (tabsOf.get(name) ?? new Set()).add(tab));
    const tabName = (id) => page.tabs?.find((tab) => tab.id === id)?.label;
    for (const [name, bonus = "", tab, pick] of named)
        entries.set([name, bonus, tab, pick].join("|"), {
            label: name,
            where: tabsOf.get(name).size > 1 && tabName(tab) ? `${where} › ${tabName(tab)}` : where,
            ...(isName(bonus) ? { gives: bonus } : { description: bonus }),
            target: { world: world.id, page: page.id, tab, pick, part: name, bonus },
        });
    return [...entries.values()];
};

// How many pages are read at once. Their reads go to the game together, as a few requests (api.js); a small group
// leaves room between them for what the player does meanwhile.
const PAGES_AT_ONCE = 8;

const entriesOf = async (place) => {
    try {
        return linesToEntries(await place.page.lines(), place);
    } catch (error) {
        console.warn(`The search can't find the lines of ${place.page.id} yet: ${error.message}`);
        return [];
    }
};

/** Read the lines of every page not read yet. */
export const readLines = async () => {
    if (reading || !menuTree.rawVal) return;
    reading = true;
    let isNew = false;
    const places = menuTree.rawVal
        .flatMap((world) => world.systems.flatMap((system) => system.pages.map((page) => ({ world, system, page }))))
        .filter(({ page }) => page.lines && (!read.has(page.id) || page.linesChange));
    for (let i = 0; i < places.length; i += PAGES_AT_ONCE) {
        await new Promise(idle);
        const group = places.slice(i, i + PAGES_AT_ONCE);
        // Kept in the menu's order, whichever page answered first.
        for (const [at, entries] of (await Promise.all(group.map(entriesOf))).entries()) {
            const { id } = group[at].page;
            if (!entries.length || JSON.stringify(entries) === JSON.stringify(read.get(id))) continue;
            read.set(id, entries);
            isNew = true;
        }
    }
    reading = false;
    if (isNew) lineEntries.val = [...read.values()].flat();
};
