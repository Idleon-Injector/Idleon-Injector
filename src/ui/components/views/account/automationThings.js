/**
 * What each automation has to switch on: turned on by the player with none of it on yet, it switches all of it on
 * (automation.js' switchNow, for its page's switch, "Turn on", the Overview and Home alike). The ids are the ones its
 * page's Enable all covers, locked ones too; a page with tabs has all of them here. scripts/automation-turn-on.test.mjs
 * compares every page with this list.
 *
 * Not here, so turning them on switches nothing else on:
 * - Gem shop: it spends gems.
 * - Outposts: its three upgrades share an outpost's points, and a point spent doesn't come back.
 * - Pets: today's one free pull is from the current set or from Legacy; the player says which first.
 * - Cogs, Critter Traps, Resource Fund, Gaming Loop, Autoplay and Sushi have nothing to switch on.
 */

import { readComputed } from "../../../services/api.js";

const idsOf = (list) => list.map(({ id }) => String(id));
const upgrades = (read) => idsOf(read.upgrades);

// Each automation's saved lists: what the game reads one by (readComputed("automation", ...)), and its ids in that read.
const LISTS = {
    "automation vault": { vault: ["vault", upgrades] },
    "automation refinery": { refinery: ["refinery", (read) => idsOf(read.salts)] },
    "automation construction": { construction: ["construction", (read) => idsOf(read.buildings)] },
    "automation bubbles": {
        bubbles: ["bubbles", (read) => read.cauldrons.flatMap(({ bubbles }) => idsOf(bubbles))],
    },
    "automation cooking": {
        kitchens: ["cooking", upgrades],
        meals: ["cooking", (read) => idsOf(read.meals)],
    },
    "automation gaming": { gaming: ["gaming", upgrades] },
    "automation fountain": { fountain: ["fountain", upgrades] },
    "automation sneaking": { sneaking: ["sneaking", upgrades] },
    "automation summoning": { summoning: ["summoning", upgrades] },
    "automation advicefish": { advicefish: ["advicefish", upgrades] },
    "automation orion": { orion: ["orion", upgrades] },
    "automation poppy": { poppy: ["poppy", upgrades], poppyTarpit: ["tarpit", upgrades] },
    "automation bubba": { bubba: ["bubba", upgrades] },
    "automation grimoire": { grimoire: ["grimoire", upgrades] },
    "automation compass": { compass: ["compass", upgrades] },
    "automation tesseract": { tesseract: ["tesseract", upgrades] },
    "automation armory": { armory: ["armory", upgrades], statues: ["armory", (read) => idsOf(read.statues)] },
    "automation shops": {
        shops: ["shops", (read) => read.flatMap(({ shop, items }) => items.map(({ item }) => `${shop}:${item}`))],
    },
    // Those of the character in play; with ticks for another one it isn't empty.
    "automation talents": {
        talents: [
            "talents",
            ({ character, pages }) => pages.flatMap((page) => idsOf(page.talents).map((id) => `${character}:${id}`)),
        ],
    },
    "automation dailygifts": { dailygifts: [null, () => ["claim", "open"]] },
};

/** Whether turning `cheat` on can switch its things on too. */
export const hasThings = (cheat) => cheat in LISTS || cheat === "automation farming";

/**
 * What to save so that all of `cheat`'s things are on, from `saved` (cheatConfig.automation): { settings, count }, the
 * settings it changes and how many things that is; null while at least one is on. `withOn(list, ids)` gives a list with
 * `ids` switched on.
 */
export const allOnOf = async (cheat, saved, withOn) => {
    if (cheat === "automation farming") {
        // A plot is in unless it is left out: only with every one left out is none on.
        const { plots } = await readComputed("automation", "farming");
        const out = [saved.farmingSkipPlots ?? []].flat().map(Number);
        const isNone = plots.length > 0 && plots.every((_, i) => out.includes(i + 1));
        return isNone ? { settings: { farmingSkipPlots: [] }, count: plots.length } : null;
    }
    const lists = Object.entries(LISTS[cheat]);
    if (lists.some(([key]) => (saved[key] ?? []).some(({ on }) => on))) return null;
    const names = [...new Set(lists.map(([, [name]]) => name).filter(Boolean))];
    const reads = Object.fromEntries(
        await Promise.all(names.map(async (name) => [name, await readComputed("automation", name)]))
    );
    const ids = lists.map(([key, [name, of]]) => [key, of(reads[name])]);
    const count = ids.reduce((n, [, own]) => n + own.length, 0);
    // Talents without a character in play: nothing to switch on yet.
    if (!count) return null;
    return {
        settings: Object.fromEntries(ids.map(([key, own]) => [key, withOn(saved[key] ?? [], own)])),
        count,
    };
};
