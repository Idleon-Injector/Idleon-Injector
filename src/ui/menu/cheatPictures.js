/**
 * What stands before a cheat's name in the search, on Home and in the strip in the game's top bar: the game's picture of
 * the very thing the cheat is about (Orion for Orion boosts, a jar for jars), or a line icon that says what the cheat
 * does. The rule for a picture: would a player who searches its own name mean this cheat? A stamp for a drop rate or a
 * quest item for a wipe is a riddle, so those have the icon. Cheats may share either: the name tells them apart.
 *
 * A picture is a place of services/pagePictures.js ("Storage": the town chest) or one by its kind and name in the game's
 * files ("item:PetEgg", see getGamePictures; the names are the game's own, seen in its files, game 146). A line icon is
 * "does:" and its drawing (Icons.System, assets/icons.js).
 * scripts/cheat-pictures.test.mjs checks that every cheat has one, and that no picture comes in as a stand-in.
 */

import { AUTOMATIONS } from "./automations.js";
import { pageOfCheat } from "./pageCheats.js";
import { hasPicture } from "../services/pagePictures.js";

// What a cheat does, each with one drawing.
const DROP = "does:Drop"; // something falls to the ground
const ADD = "does:Add"; // one more of a thing
const MORE = "does:More"; // a number goes up: stronger, bigger, better chances
const FASTER = "does:Faster";
const SURE = "does:Sure"; // always hits, never fails
const NO_LIMIT = "does:No limit"; // never runs out, no cap
const FREE = "does:Free"; // costs nothing, or less
const UNLOCK = "does:Unlock";
const SET = "does:Settings"; // to the number or choice the player picks
const AGAIN = "does:Again"; // starts over
const FIX = "does:Fix";
const WIPE = "does:Wipe";
const STOP = "does:Stop";
const HIDE = "does:Hide";
const KILL = "does:Killroy"; // his drawing is a skull
const DONE = "does:Task Board"; // its drawing is a ticked list
const GAME = "does:Cheats"; // its drawing is a controller
const PERSON = "does:Player";

export const CHEAT_PICTURES = {
    // Combat
    "godlike reach": MORE,
    "godlike crit": SURE,
    "godlike ability": FREE,
    "godlike food": NO_LIMIT,
    "godlike hitchance": SURE,
    "godlike intervention": FASTER,
    "godlike speed": FASTER,
    "godlike card": "Cards",
    "godlike poison": FASTER,
    "godlike respawn": FASTER,
    "godlike hp": NO_LIMIT,
    "wide giant": SURE,
    "wide plunderous": SURE,
    "wide autoboss": AGAIN,

    // Multipliers
    "multiply damage": MORE,
    "multiply efficiency": MORE,
    "multiply afk": MORE,
    "multiply drop": MORE,
    "multiply money": MORE,
    "multiply classexp": MORE,
    "multiply crystal": MORE,
    "multiply skillexp": MORE,
    "multiply shopstock": MORE,
    "multiply printer": "3D Printer",
    "multiply carrycap": MORE,

    // Items & drops
    drop: DROP,
    nomore: STOP,
    bulk: DROP,
    multiplestacks: "Storage",
    spawn: ADD,
    "qnty inv": SET,
    "qnty chest": SET,
    "upstones rng": SURE,
    "upstones use": FREE,
    "upstones misc": SURE,
    "wide autoloot": "Storage",
    "wide fastballoons": "item:ExpBalloon1",
    "wide perfectobols": "item:ObolPink3",
    keychain: "item:EquipmentKeychain5",
    class: "Classes",
    lvl: SET,

    // Costs & limits
    daily: AGAIN,
    "unlock teleports": "item:Quest67", // Bottled World, what a teleport costs
    "unlock tickets": "item:TixCol",
    "unlock silvpen": "item:SilverPen",
    "unlock obolfrag": "item:ObolFrag",
    "unlock revive": NO_LIMIT,
    "wide storagecap": NO_LIMIT,
    "wide gembuylimit": "Gem shop",
    "wide mtx": "Gem shop",
    "wide guild": FREE,
    "wide guildpoints": ADD,
    "wide quest": FREE,
    "wide gems": "Gem shop", // its picture is a gem
    "wide candy": "item:Timecandy1",
    "wide candytime": "item:Timecandy1",
    "wide hoopshop": FREE,
    "wide dartshop": FREE,
    "wide dungeonx20": MORE,

    // Unlocks
    "unlock presets": UNLOCK,
    "unlock quickref": UNLOCK,
    "unlock achievements": UNLOCK,
    "unlock portals": "Map", // its picture is a portal
    "unlock questsall": DONE,
    "unlock bg": UNLOCK,

    // Minigames: a skill's has the skill's own sign
    minigame: GAME,
    "minigame mining": "class:42",
    "minigame fishing": "class:45",
    "minigame catching": "class:47",
    "minigame choppin": "class:44",
    "minigame poing": GAME,
    "minigame hoops": GAME,
    "minigame darts": GAME,
    "minigame wisdom": GAME,
    "minigame scratch": GAME,
    "minigame minehead": "Minehead",
    "minigame log": GAME,
    "minigame valentine": "item:Quest40", // the Choco Box
    "minigame goldrush": FASTER,
    "minigame card": GAME,
    "minigame wheel": SURE,
    "minigame instawheel": FASTER,

    // Display
    "wide nodmg": HIDE,
    "wide nogamingpop": HIDE,
    "wide hidenames": HIDE,
    "wide noanim": HIDE,
    "wide bigmodel": SET,

    // Tools
    noob: KILL,
    update: AGAIN,
    "wide autoparty": PERSON,

    // Dangerous
    equipall: UNLOCK,
    "wipe inv": WIPE,
    "wipe invslot": WIPE,
    "wipe chest": WIPE,
    "wipe chestslot": WIPE,
    "wipe forge": WIPE,
    "wipe overpurchases": FIX,
    "wipe cogs": WIPE,
    "wipe ribbon": WIPE,
    "wipe invlocked": WIPE,
    "wipe chips": WIPE,
    "wipe jargems": WIPE,
    "wipe legends": WIPE,
    "wipe prisma": WIPE,
    "wipe exalted": WIPE,
    "wipe sumdoubler": WIPE,
    "wipe exp": WIPE,
    cloudz: STOP,
    fix_save: FIX,
    fix_write: FIX,
    "wide perfectequipped": MORE,

    // Account
    "wide attire": MORE,
    "wide attirestats": AGAIN,
    "wide wardrobestats": AGAIN,
    giftmissed: "Daily Gifts",
    buy: "Bundles",
    unbuy: "Bundles",
    "wide cardcopy": "Cards",
    "wide cardpassive": "Cards",
    "unlock eventshop": "Event Shop",
    "wide eventitems": NO_LIMIT,
    "wide eventspins": NO_LIMIT,
    "wide task": "Task Board",
    giftcode: "Daily Gifts",
    giftbox: "Daily Gifts",
    "wide votebonus": "Ballot & Meritocracy",
    map: "Map",
    bags: "item:InvBag4",
    chests: "item:InvStorage3",

    // Classes
    "w6 windwalker": "Compass", // his own sign
    "w6 grimoire": "Grimoire",
    "w6 royal": "Royal Armory",
    "w6 arcane": "Tesseract",
    "w6 bestdrops": MORE,

    // World 1
    "w1 owl": "Orion",
    "w1 stampcost": "Stamps",
    "w1 anvil": "Anvil",
    "w1 smith": "Anvil",
    "w1 forge": "Forge",
    "w1 companion": "Pets",
    "w1 follower": "Pets",
    "wide star": "Star Signs",
    "unlock storagecrafting": "Anvil",

    // World 2
    "w2 roo": "Poppy",
    "w2 alchemy": "Alchemy",
    "w2 vialrng": SURE,
    "w2 vialattempt": NO_LIMIT,
    "w2 sigilspeed": "sigil:0",
    "w2 arcadespeed": "Arcade Shop",
    "w2 killroyreset": "Killroy",
    "w2 boss": "Weekly Bosses",
    "wide arcade": "Arcade Shop",
    jackpot: "Arcade Shop",
    "wide post": "Post Office",
    "unlock islands": "Islands",

    // World 3
    "w3 refinery": "Refinery",
    "w3 refineryspeed": "Refinery",
    "w3 collider": "Atom Collider",
    "w3 freebuildings": FREE,
    "w3 instabuild": FASTER,
    "w3 buildspd": FASTER,
    "w3 flagreq": UNLOCK,
    "w3 totalflags": MORE,
    "w3 globalshrines": "building:19", // a shrine
    "w3 bettercog": "cog:1B2",
    "w3 jeweledcogs": NO_LIMIT,
    "w3 mobdeath": KILL,
    "w3 towerdamage": "building:9", // a tower
    "w3 worshipspeed": "Worship",
    "w3 freeworship": "Worship",
    "w3 trapping": "item:TrapBoxSet1",
    "w3 booktime": "Library",
    "w3 book": "item:TalentBook1",
    "w3 bookcap": MORE,
    "w3 prayer": "Prayers",
    "w3 instantdreams": "Equinox",
    "w3 saltlick": "Salt Lick",
    "unlock construct": UNLOCK,
    cogs: "cog:1A1",

    // World 4
    "w4 eggcap": "item:PetEgg",
    "w4 fasteggs": FASTER,
    "w4 petchance": MORE,
    "w4 petrng": MORE,
    "w4 genes": FREE,
    "w4 petupgrades": FREE,
    "w4 fenceyard": UNLOCK,
    "w4 battleslots": UNLOCK,
    "w4 fastforaging": FASTER,
    "w4 arena": NO_LIMIT,
    "w4 superpets": MORE,
    "w4 labpx": MORE,
    "w4 mainframe": "Laboratory",
    "w4 chipbonuses": "chip:3",
    "w4 chips": "chip:3",
    "w4 mealspeed": "Cooking",
    "w4 recipespeed": FASTER,
    "w4 luckychef": MORE,
    "w4 kitchensdiscount": "Cooking",
    "w4 meals": "meal:0",
    "w4 platesdiscount": FREE,
    "w4 ribbon": ADD,
    "w4 spiceclaim": "spice:0",
    "unlock rifts": "Rift",

    // World 5
    "w5 sailing": "Sailing",
    "w5 endercaptains": "captain:6", // an ender captain
    "w5 divinity": "Divinity",
    "w5 gaming": "Gaming",
    "w5 betternuggets": MORE,
    "w5 instantnuggets": FASTER,
    "w5 holes": "Hole",
    "w5 lantern": NO_LIMIT,
    "w5 lanternreset": AGAIN,
    "w5 skillcaverns": NO_LIMIT,
    "w5 instantjars": "hole:Jar2",
    "w5 jargems": "hole:JarC0",
    "unlock divinitypearl": "item:Pearl2",

    // World 6
    "w6 farming": "Farming",
    "w6 ninja": "Sneaking",
    "w6 bettersneaking": "ninja-item:Gem0",
    "w6 sneaksymbol": SURE,
    "w6 ninjaItem": ADD,
    "w6 summoning": "Summoning",
    "w6 endless": "Summoning",
    "w6 sumunit": SURE,
    "w6 emperor": "Emperor",

    // World 7
    "w7 bubba": "Bubba",
    "w7 spelunk": "Spelunking",
    "w7 spelunkmana": NO_LIMIT,
    "w7 spelunkdepth": SET,
    "w7 gallery": "Gallery",
    "w7 reef": "Coral Reef",
    "w7 coralkid": FREE,
    "w7 bigfish": "Advice Fish",
    "w7 clam": "Clam Work",
    "w7 fastclusters": "item:Quest110", // a Zenith Cluster
    "w7 zenith": "Zenith Market",
    "w7 research": "Research",
    "w7 sushi": "Sushi Station",
    "w7 minehead": "Minehead",
    "w7 glimbo": "Glimbo",
    "w7 jelly": "Jelly Operator",
    "w7 menagerie": "Menagerie",
    fix_magnifier: FIX,
};

// A command that ends in one thing of the game has that thing's own picture ("drop Copper", "spawn mushG", "bags on InvBag3").
const OF_A_THING = [
    [/^(?:drop|nomore|multiplestacks) (\S+)$/, "item"],
    [/^(?:bags|chests) (?:on|off) (\S+)$/, "item"],
    [/^spawn (\S+)$/, "mob"],
];

/**
 * A command's picture (null for one with a line icon) and its drawing: the line icon, or what holds the picture's room
 * until the game gives it. An automation has its own; a longer command has its cheat's ("map openall" the map), one of no
 * list its page's, else the drawing for cheats.
 */
export const cheatPicture = (command) => {
    const page = pageOfCheat(command);
    for (let words = command.split(" "); words.length; words.pop()) {
        const cheat = words.join(" ");
        if (AUTOMATIONS[cheat]) {
            const { place, picture = place, drawing = place } = AUTOMATIONS[cheat];
            return { picture, drawing };
        }
        const own = CHEAT_PICTURES[cheat];
        if (!own) continue;
        const does = own.startsWith("does:") ? own.slice(5) : "";
        for (const [pattern, kind] of OF_A_THING) {
            const name = command.match(pattern)?.[1];
            if (name) return { picture: `${kind}:${name}`, drawing: does || page || "Cheats" };
        }
        if (does) return { picture: null, drawing: does };
        return { picture: own, drawing: page || (own.includes(":") ? "Cheats" : own) };
    }
    return { picture: hasPicture(page) ? page : null, drawing: page || "Cheats" };
};
