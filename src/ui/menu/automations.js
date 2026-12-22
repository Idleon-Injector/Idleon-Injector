/**
 * What the menu knows of each automation: its picture, its page and what it says of itself. Home shows them
 * (components/HomeAutomations.js), Automation › Overview their pictures.
 */

const entryOf = (settings, key, id) => (settings[key] ?? []).find((entry) => entry.id === id);
const isSwitchedOn = (settings, key, id) => entryOf(settings, key, id)?.on ?? false;
const COGS = { build: "build rate", flaggy: "flaggy rate", exp: "construction EXP" };
const BUYS = "Buys the upgrades you picked";
const CHANGE_BUYS = "Change what it buys";

/**
 * Each automation by its cheat:
 * - `place`: the place whose picture it wears, `size` points wide; `drawing`: the line icon of one the game has no
 *   picture for.
 * - `page` and `tab`: where the card's button goes (Automation › page), and `change`: what the button says.
 * - `does`: its line until it has done something.
 * - `inside(settings)`: what is in it, from cheatConfig.automation, for one whose list of switches doesn't say it;
 *   `lists`: the settings that hold its switches' "Save for it", its own name's without.
 */
export const AUTOMATIONS = {
    "automation bubbles": {
        place: "Alchemy",
        page: "alchemy",
        change: "Change what it raises",
        does: "Raises the bubbles you picked",
    },
    "automation vault": { place: "Upgrade Vault", page: "vault", change: CHANGE_BUYS, does: BUYS },
    "automation orion": { place: "Orion", page: "clickers", tab: "orion", change: CHANGE_BUYS, does: BUYS },
    "automation poppy": { place: "Poppy", page: "clickers", tab: "poppy", change: CHANGE_BUYS, does: BUYS },
    "automation tarpit": {
        place: "Tar Pit",
        drawing: "Clickers",
        page: "clickers",
        tab: "poppy",
        change: CHANGE_BUYS,
        does: BUYS,
    },
    "automation bubba": { place: "Bubba", page: "clickers", tab: "bubba", change: CHANGE_BUYS, does: BUYS },
    "automation resfund": {
        place: "Resource Fund",
        page: "resfund",
        change: "See what it buys",
        does: "Buys what your ores pay for",
        inside: () => "Every upgrade your ores pay for",
    },
    "automation shops": {
        place: "Shops",
        page: "shops",
        change: CHANGE_BUYS,
        does: "Buys the shop items you picked",
    },
    "automation gemshop": {
        place: "Gem shop",
        page: "gemshop",
        change: CHANGE_BUYS,
        does: "Buys the items you picked",
    },
    "automation sneaking": { place: "Sneaking", page: "sneaking", change: CHANGE_BUYS, does: BUYS },
    "automation summoning": { place: "Summoning", page: "summoning", change: CHANGE_BUYS, does: BUYS },
    "automation summonplay": {
        place: "Summoning",
        page: "summoning",
        change: "Change how it plays",
        does: "Plays the battle you open",
        inside: ({ summonPlayEndless }) => (summonPlayEndless ? "Keeps playing Endless" : "Plays the battle you open"),
    },
    "automation grimoire": {
        place: "Grimoire",
        page: "masterclasses",
        tab: "grimoire",
        change: CHANGE_BUYS,
        does: BUYS,
    },
    "automation compass": {
        place: "Compass",
        page: "masterclasses",
        tab: "compass",
        change: CHANGE_BUYS,
        does: BUYS,
    },
    "automation tesseract": {
        place: "Tesseract",
        page: "masterclasses",
        tab: "tesseract",
        change: CHANGE_BUYS,
        does: BUYS,
    },
    "automation armory": {
        place: "Royal Armory",
        page: "masterclasses",
        tab: "armory",
        change: CHANGE_BUYS,
        does: "Buys upgrades and rolls statues",
        lists: ["armory", "statues"],
    },
    "automation fountain": { place: "Fountain", page: "fountain", change: CHANGE_BUYS, does: BUYS },
    "automation gaming": {
        place: "Gaming",
        page: "gaming",
        change: CHANGE_BUYS,
        does: BUYS,
        also: ({ gamingAutoHarvest, gamingAutoDig }) => [gamingAutoHarvest && "harvests", gamingAutoDig && "digs"],
    },
    "automation gamingloop": {
        place: "Gaming",
        page: "gaming",
        change: "Change what it does",
        does: "Harvests and digs while the garden is open",
        inside: () => "Harvest All, shovel, squirrel, sprinkler",
    },
    "automation construction": {
        place: "Construction",
        page: "construction",
        tab: "buildings",
        change: "Change what it builds",
        does: "Levels the buildings you picked",
    },
    "automation cogs": {
        place: "Cogs",
        page: "construction",
        tab: "cogs",
        change: "Change the rate",
        does: "Keeps your cogs at their best",
        inside: ({ cogsRate }) => `Cogs arranged for ${COGS[cogsRate] ?? COGS.build}`,
    },
    "automation cooking": {
        place: "Cooking",
        page: "cooking",
        change: "Change what it levels",
        does: "Levels the kitchens and meals you picked",
        lists: ["kitchens", "meals"],
    },
    "automation refinery": {
        place: "Refinery",
        page: "refinery",
        change: "Change which salts",
        does: "Ranks up the salts you picked",
    },
    "automation dailygifts": {
        place: "Daily Gifts",
        page: "dailygifts",
        change: "Change what it opens",
        does: "Claims the daily gift and opens boxes",
        inside: (settings) =>
            [
                isSwitchedOn(settings, "dailygifts", "claim") && "Claims the daily gift",
                isSwitchedOn(settings, "dailygifts", "open") && "Opens your gift boxes",
            ]
                .filter(Boolean)
                .join(". ") || "Nothing is switched on",
    },
    "automation pets": {
        place: "Pets",
        size: 46, // his picture is small: this draws it as large as the others
        page: "pets",
        change: "Change what it pulls",
        does: "Pulls the free pet once a day",
        inside: (settings) =>
            isSwitchedOn(settings, "pets", "daily") ? "The free pet, once a day" : "Nothing is switched on",
    },
    "automation traps": {
        place: "Critter Traps",
        page: "traps",
        change: "Change when it claims",
        does: "Claims done traps, all characters",
        inside: ({ trapsMinReady }) => {
            const ready = Math.max(1, Number(trapsMinReady) || 1);
            return ready === 1 ? "Every done trap, all characters" : `Once ${ready} traps are done, all characters`;
        },
    },
    "w7 sushitools": {
        place: "Sushi Station",
        page: "sushi",
        change: "Change what it does",
        does: "Plays the Sushi board",
    },
};
// One the table doesn't know yet (new in the game code): the section's own icon and its overview.
export const aboutOf = (cheat) =>
    AUTOMATIONS[cheat] ?? { place: "Automation", page: "overview", does: "Hasn't done anything yet" };
