/**
 * What the menu knows of each automation: its picture, its page and what it says of itself. Home shows them
 * (components/HomeAutomations.js), Automation › Overview their pictures.
 */

const BUYS = "Buys the upgrades you picked";

/**
 * Each automation by its cheat, in the sidebar's order, those of one page in its tabs' order (inMenuOrder):
 * - `place`: the place whose picture it wears, `size` points wide in a row's box; `picture`: one of its own instead
 *   (services/pagePictures.js), where another automation has the place's.
 * - `drawing`: the system whose line icon stands for it until the game gives the picture, where the place has none.
 * - `page` and `tab`: its page (Automation › page).
 * - `does`: its line until it has done something.
 */
export const AUTOMATIONS = {
    "automation jelly": {
        place: "Jelly Operator",
        page: "overview",
        does: "Plays your operations and buys upgrades",
    },
    "automation pets": {
        place: "Pets",
        size: 46, // his picture is small: this draws it as large as the others
        page: "pets",
        does: "Pulls the free pet once a day",
    },
    "automation resfund": {
        place: "Resource Fund",
        page: "resfund",
        does: "Buys what your ores pay for",
    },
    "automation bubbles": { place: "Alchemy", page: "alchemy", does: "Raises the bubbles you picked" },
    "automation construction": {
        place: "Construction",
        page: "construction",
        tab: "buildings",
        does: "Levels the buildings you picked",
    },
    "automation cogs": {
        place: "Cogs",
        drawing: "Construction",
        page: "construction",
        tab: "cogs",
        does: "Keeps your cogs at their best",
    },
    "automation refinery": {
        place: "Refinery",
        page: "refinery",
        does: "Ranks up the salts you picked",
    },
    "automation traps": {
        place: "Critter Traps",
        page: "traps",
        does: "Claims done traps, all characters",
    },
    "automation cooking": {
        place: "Cooking",
        page: "cooking",
        does: "Levels the kitchens and meals you picked",
    },
    "automation gaming": { place: "Gaming", page: "gaming", does: BUYS },
    "automation gamingloop": {
        place: "Gaming",
        picture: "import:1", // its shovel
        page: "gaming",
        does: "Harvests and digs while the garden is open",
    },
    "automation fountain": { place: "Fountain", page: "fountain", does: BUYS },
    "automation farming": { place: "Farming", page: "farming", does: "Grows your crops and harvests them" },
    "automation sneaking": { place: "Sneaking", page: "sneaking", does: BUYS },
    "automation summoning": { place: "Summoning", page: "summoning", does: BUYS },
    "automation summonplay": {
        place: "Summoning",
        picture: "summon-unit:7",
        page: "summoning",
        does: "Plays the battle you open",
    },
    "w7 sushitools": { place: "Sushi Station", page: "sushi", does: "Plays the Sushi board" },
    "automation advicefish": { place: "Advice Fish", page: "advicefish", does: BUYS },
    "automation orion": { place: "Orion", drawing: "Clickers", page: "clickers", tab: "orion", does: BUYS },
    "automation poppy": { place: "Poppy", drawing: "Clickers", page: "clickers", tab: "poppy", does: BUYS },
    "automation bubba": { place: "Bubba", drawing: "Clickers", page: "clickers", tab: "bubba", does: BUYS },
    "automation grimoire": { place: "Grimoire", page: "masterclasses", tab: "grimoire", does: BUYS },
    "automation compass": { place: "Compass", page: "masterclasses", tab: "compass", does: BUYS },
    "automation tesseract": { place: "Tesseract", page: "masterclasses", tab: "tesseract", does: BUYS },
    "automation armory": {
        place: "Royal Armory",
        page: "masterclasses",
        tab: "armory",
        does: "Buys upgrades and rolls statues",
    },
    "automation outposts": {
        place: "Outposts",
        page: "outposts",
        does: "Collects nodes and spends points",
    },
    "automation talents": { place: "Talents", page: "talents", does: "Spends points on the talents you ticked" },
    "automation shops": { place: "Shops", page: "shops", does: "Buys the shop items you picked" },
    "automation gemshop": { place: "Gem shop", page: "gemshop", does: "Buys the items you picked" },
    "automation vault": { place: "Upgrade Vault", page: "vault", does: BUYS },
    "automation dailygifts": {
        place: "Daily Gifts",
        page: "dailygifts",
        does: "Claims the daily gift and opens boxes",
    },
};
// One the table doesn't know yet (new in the game code): the section's own icon and its overview.
export const aboutOf = (cheat) =>
    AUTOMATIONS[cheat] ?? { place: "Automation", page: "overview", does: "Hasn't done anything yet" };

const ORDER = Object.keys(AUTOMATIONS);
const placeOf = ({ cheat }) => (ORDER.includes(cheat) ? ORDER.indexOf(cheat) : ORDER.length);
/** The game's list of automations as the menu shows it: in the sidebar's order, one the table doesn't know yet last. */
export const inMenuOrder = (list) => [...list].sort((a, b) => placeOf(a) - placeOf(b));
