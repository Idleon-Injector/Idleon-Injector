/**
 * Automation: buying the game would have the player click through, done with the game's own prices and currency.
 *
 * Each system is one toggle here ("automation shops") that turns on its automation in src/cheats/automations/, and
 * one key of cheatConfig.automation holding what it buys: a list of { id, on, stopAt, ... }, one per item, as Shops
 * keeps it. A system-wide setting (a saving %, a target) is a key of its own beside the list. Account › Automation
 * lists every "automation" toggle.
 */

import { defineCheat } from "../core/registration.js";

const SAVE = 'save true is "Save for it"';
const saving = (what) => ({
    default: 10,
    description: `Automation: while ${what} saves for an upgrade, the others are bought first while each costs at most this % of the goal's price, then everything saves for it.`,
});

defineCheat({
    name: "automation",
    message: "automation",
    registerParent: false,
    subcheats: [
        { name: "shops", message: "buy switched-on town shop items into the chest with chest coins" },
        { name: "gemshop", message: "buy switched-on daily and weekly gem shop items, each up to its amount" },
        { name: "orion", message: "buy switched-on Orion upgrades with feathers" },
        {
            name: "poppy",
            message: "land Poppy's catches, play her shiny catch and buy switched-on Poppy and Tar Pit upgrades",
        },
        { name: "bubbles", message: "raise switched-on alchemy bubbles with their materials or particles" },
        {
            name: "construction",
            message: "build switched-on W3 buildings and pay their salt, as the build button does",
        },
        { name: "cogs", message: "keep the cog board arranged for build rate, flaggy rate or construction EXP" },
        { name: "cooking", message: "level switched-on kitchen upgrades with spices and meals with themselves" },
        { name: "pets", message: "pull the daily free pet when it's ready" },
        { name: "resfund", message: "buy Resource Fund upgrades your ores pay for, cheapest first" },
        { name: "dailygifts", message: "claim today's daily gift box and open unopened ones, as switched on" },
        { name: "refinery", message: "claim the full bars of switched-on salts so they rank up" },
        { name: "gaming", message: "harvest a full garden, dig and buy switched-on Gaming upgrades with bits" },
        {
            name: "gamingloop",
            message: "press Harvest All, the shovel, the squirrel and the sprinkler in turn while the garden is open",
        },
        { name: "sneaking", message: "buy switched-on Ninja Knowledge upgrades with jade coins" },
        { name: "summoning", message: "buy switched-on summoning board upgrades with essence" },
        {
            name: "summonplay",
            message: "play the summoning battle you pick: start it, place units, open the chest",
        },
        {
            name: "fountain",
            message: "claim the W5 Fountain's full coin stacks and buy switched-on Fountain upgrades with coins",
        },
        { name: "advicefish", message: "buy switched-on Advice Fish upgrades with the character's coins" },
        { name: "bubba", message: "buy switched-on Bubba upgrades with meat once the run's gift is picked" },
        { name: "grimoire", message: "buy switched-on Grimoire upgrades with bones" },
        { name: "compass", message: "buy switched-on Compass upgrades the Compass shows with dust" },
        { name: "tesseract", message: "buy switched-on Tesseract upgrades with tachyons" },
        { name: "vault", message: "buy switched-on Upgrade Vault upgrades with the character's coins" },
        {
            name: "armory",
            message:
                "buy switched-on Royal Armory upgrades with royal resources and roll switched-on statues with parchments",
        },
        {
            name: "outposts",
            message: "collect every resource node with your depots and spend outpost points on switched-on upgrades",
        },
        { name: "talents", message: "spend the character's free talent points on the talents ticked for it" },
        { name: "traps", message: "claim done critter traps with whoever is in play, as the Trapper Drone does" },
        {
            name: "farming",
            message: "grow every crop you found up to your top GMO upgrade's goal, then your picked crop on every plot",
        },
        {
            name: "jelly",
            message: "play the Jelly Operator's operations, buying the switched-on upgrades its planner picks",
        },
    ],
    config: {
        // On: switching Pets on pulls the daily free pet, which is what it's for.
        pets: {
            default: [{ id: "daily", on: true }],
            description:
                'Automation: what Pets pulls, { id: "daily", on }; its box: "legacy" for Legacy, left out for the current set.',
        },
        // On: claiming and opening are what Daily Gifts is for.
        dailygifts: {
            default: [
                { id: "claim", on: true },
                { id: "open", on: true },
            ],
            description:
                'Automation: what Daily Gifts does, { id: "claim", on } for today\'s box and { id: "open", on } for unopened boxes.',
        },
        refinery: {
            default: [],
            description: `Automation: refinery salts whose full bars it claims, { id: "Refinery1", on, stopAt }; the id is the salt's item code, stopAt the rank where it switches the salt's auto-refine on (never off).`,
        },
        gaming: {
            default: [],
            description: `Automation: Gaming upgrades to buy with bits, { id: "fertilizer0", on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        gamingSaving: saving("Gaming"),
        gamingAutoHarvest: {
            default: true,
            description:
                "Automation: while Gaming is open, harvest a full garden, leaving the plant types locked on the Mutation tab.",
        },
        gamingAutoDig: {
            default: true,
            description: "Automation: while Gaming is open, dig once the shovel is ready.",
        },
        summonPlayEndless: {
            default: false,
            description:
                "Automation: Summoning Autoplay keeps playing Endless until you're out of attempts: the next wave after a win, the same one again after a loss.",
        },
        summonPlayPlacement: {
            default: "smart",
            description:
                'Automation: where Summoning Autoplay places units. "smart": on the enemies, the nearest first; "board": every row in turn; "top" or "bottom": always that row. Gambit always plays "smart".',
        },
        summonPlayBleed: {
            default: true,
            description:
                "Automation: Summoning Autoplay first places units only along the top lane, letting enemies hit your base until those near it could bring it to 1 HP (half in Gambit, not in Bishop), for up to 60 s, as Seeing Red raises the damage of units placed after, then plays as usual.",
        },
        gamingLoopDelayMin: {
            default: 200,
            description: "Automation: Gaming Loop's shortest pause after a press, in ms.",
        },
        gamingLoopDelayMax: {
            default: 550,
            description:
                "Automation: Gaming Loop's longest usual pause after a press, in ms; now and then it pauses up to 1.5 s longer.",
        },
        shops: {
            default: [],
            description:
                'Automation: town shop items to buy, { id: "shop:item", on, stopAt }; stopAt is how many the chest should hold.',
        },
        gemshop: {
            default: [],
            description:
                'Automation: daily and weekly gem shop items to buy with gems, { id: "2_HOUR_LANTERN", on, stopAt }; stopAt is how many per day or week, none means the game\'s limit.',
        },
        // Orion's preset: The Great Mega Reset and Feather Restart are saved for, both switched off.
        orion: {
            default: [
                { id: "8", on: false, save: true },
                { id: "4", on: false, save: true },
            ],
            description: `Automation: Orion upgrades to buy, { id: row, on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        orionSaving: saving("Orion"),
        poppy: {
            default: [],
            description: `Automation: Poppy upgrades to buy, { id: row, on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        poppySaving: saving("Poppy"),
        // The Tar Pit is Poppy's second list. It was "tarpit" while the Tar Pit was an automation of its own (3.0): the
        // new name tells a config that has been moved over from one that hasn't (configManager.js).
        poppyTarpit: {
            default: [],
            description: `Automation: Tar Pit upgrades to buy, { id: row, on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        poppyTarpitSaving: saving("the Tar Pit"),
        bubbles: {
            default: [],
            description:
                'Automation: alchemy bubbles to raise, { id: "cauldron:bubble", on, stopAt, pay }; stopAt is the level it goes to, past the target % too; pay is "particles" or left out for materials.',
        },
        bubblesTarget: {
            default: 90,
            description: "Automation: bubbles that have a max are raised to this % of it (0 to 99.9).",
        },
        bubblesLinearLevel: {
            default: null,
            description:
                "Automation: bubbles without a max are raised to this level; null raises none. A bubble's own stopAt wins over this and the target %.",
        },
        construction: {
            default: [],
            description: `Automation: W3 buildings to build, { id, on, stopAt, save }; id is the building (0-8 buildings, 9-17 towers, 18-26 shrines), ${SAVE}. Empty slots take saved-for buildings first, then the rest, the closest to done first, up to stopAt; the 8th slot stays free once it feeds the Menagerie jelly.`,
        },
        cogsRate: {
            default: "build",
            description: 'Automation: the rate Cogs keeps the cog board arranged for, "build", "flaggy" or "exp".',
        },
        kitchens: {
            default: [],
            description: `Automation: kitchen upgrades to level, { id: 3 * kitchen + slot (0 Speed, 1 Fire, 2 Luck), on, stopAt, save }; ${SAVE}.`,
        },
        kitchenSaving: {
            default: Array(21).fill(10),
            description:
                "Automation: per spice, while the kitchens save for an upgrade, the other kitchen upgrades are bought first while each costs at most this % of the goal's price, then everything saves for it.",
        },
        meals: {
            default: [],
            description: "Automation: meals to level with their own quantity, { id: meal index, on, stopAt }.",
        },
        sneaking: {
            default: [],
            description: `Automation: Ninja Knowledge upgrades to buy with jade, { id: row, on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        sneakingSaving: saving("Sneaking"),
        summoning: {
            default: [],
            description: `Automation: summoning upgrades to buy, { id: "upgrade index", on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        // One saving % per essence colour (white, green, yellow, blue, purple, red, cyan, teal), so a colour's goal
        // never holds up another colour.
        summoningSaving: {
            default: Array(8).fill(10),
            description:
                "Automation: per essence colour, while summoning saves for an upgrade, the other summoning upgrades are bought first while each costs at most this % of the goal's price, then everything saves for it.",
        },
        fountain: {
            default: [],
            description: `Automation: Fountain upgrades to buy with coins, { id: 20 * water + upgrade, on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        // One saving % per coin (bronze, silver, gold, dollar, credit, treasury, moolah, shilling, greane).
        fountainSaving: {
            default: Array(9).fill(10),
            description:
                "Automation: per Fountain coin, while it saves for an upgrade, the other upgrades it buys are bought first while each costs at most this % of the goal's price, then everything saves for it.",
        },
        bubba: {
            default: [],
            description: `Automation: Bubba upgrades to buy with meat, { id, on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        bubbaSaving: saving("Bubba"),
        grimoire: {
            default: [],
            description: `Automation: Grimoire upgrades to buy with bones, { id: row, on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        grimoireSaving: {
            default: 10,
            description:
                "Automation: while a bone type saves for an upgrade, the other upgrades are bought first while each costs at most this % of the goal's price, then everything saves for it.",
        },
        compass: {
            default: [],
            description: `Automation: Compass upgrades to buy with dust, { id: row, on, stopAt, save }; stopAt is a level, ${SAVE}. Only upgrades the Compass shows are bought.`,
        },
        compassSaving: {
            default: 10,
            description:
                "Automation: while a dust saves for an upgrade, the other upgrades are bought first while each costs at most this % of the goal's price, then everything saves for it.",
        },
        tesseract: {
            default: [],
            description: `Automation: Tesseract upgrades to buy with tachyons, { id: row, on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        tesseractSaving: {
            default: 10,
            description:
                "Automation: while a tachyon saves for an upgrade, the other upgrades are bought first while each costs at most this % of the goal's price, then everything saves for it.",
        },
        armory: {
            default: [],
            description: `Automation: Royal Armory upgrades to buy with royal resources, { id: upgrade, on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        armorySaving: {
            default: 10,
            description:
                "Automation: while a royal resource saves for an upgrade, the other upgrades are bought first while each costs at most this % of the goal's price, then everything saves for it.",
        },
        statues: {
            default: [],
            description:
                "Automation: unlocked Royal Statues to roll with Parchments of Enchantment, { id: statue, on, stopAt }; the lowest level rolls first, up to stopAt.",
        },
        advicefish: {
            default: [],
            description: `Automation: Advice Fish upgrades to buy with the character's coins, { id: row, on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        advicefishSaving: saving("Advice Fish"),
        jelly: {
            default: [],
            description:
                "Automation: Jelly Operator upgrades its planner may buy with Bloodcells, { id, on, stopAt }; stopAt is a level, none means the upgrade's max.",
        },
        vault: {
            default: [],
            description:
                "Automation: Upgrade Vault upgrades to buy with the character's coins, { id: row, on, stopAt }; stopAt is a level, none means the upgrade's max.",
        },
        trapsMinReady: {
            default: 1,
            description:
                "Automation: Critter Traps claims once at least this many traps, across all characters, are done.",
        },
        farmingSkipPlots: {
            default: [],
            description:
                "Automation: plots Farming leaves alone, by number (1 is the farm's bottom left, 9 its bottom right, 36 its top right). Empty uses every plot.",
        },
        farmingInstagrow: {
            default: false,
            description:
                "Automation: Farming spends Instagrows on its Medal crops, up to one a second for each plot, while they evolve. They grow in one column of the farm. With the talent that waters a whole column, the plots left out in it grow too, as in the game.",
        },
        farmingBeanHarvest: {
            default: true,
            description:
                "Automation: Farming harvests the picked crop (farmingFinalCrop) when that gives the most crops over time, for the bean trade. false leaves it to overgrow.",
        },
        farmingExotic: {
            default: [],
            description:
                'Automation: Exotic Market upgrades Farming buys while on offer, { id: "row", on, stopAt }. No stopAt means no limit. The furthest from its goal goes first. Farming uses available plots to grow up to an hour’s worth of each crop before buying. Paid buys use the whole stock of that crop.',
        },
        farmingFinalCrop: {
            default: 229,
            description:
                "Automation: the crop Farming grows on every plot it uses once every crop has the GMO goal, by its number (229 is the last Glassy crop). null or a negative number leaves the plots as they are.",
        },
        // On: collecting the nodes is what Outposts is for.
        outposts: {
            default: [{ id: "collect", on: true }],
            description: `Automation: what Outposts does, { id: "collect", on } to collect the resource nodes, and what it spends points on, { id: 0 Barracks, 1 Logistics, 2 Education, on, stopAt, save }; stopAt is a level, ${SAVE}.`,
        },
        talents: {
            default: [],
            description:
                "Automation: the talents each character's free points go into, { id: \"its name\", talents: [0, 8] } per character; the numbers are the game's own for its talents.",
        },
    },
});
