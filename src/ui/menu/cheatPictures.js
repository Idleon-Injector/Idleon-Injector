/**
 * Each cheat's own picture from the game, the same wherever the cheat stands with one (Home, the search). No two cheats
 * share one, and none has an automation's, so a player finds a cheat by its picture. Either a place of
 * services/pagePictures.js ("Storage": the town chest) or a picture by its kind and name in the game's files
 * ("item:Quest21", see getGamePictures). The names are the game's own, seen in its files (game 146).
 * scripts/cheat-pictures.test.mjs checks that every cheat has one of its own.
 */

import { AUTOMATIONS } from "./automations.js";
import { pageOfCheat } from "./pageCheats.js";
import { hasPicture } from "../services/pagePictures.js";

export const CHEAT_PICTURES = {
    // Combat
    "godlike reach": "item:EquipmentBows1",
    "godlike crit": "item:StampA5",
    "godlike ability": "item:FoodPotMana2",
    "godlike food": "item:FoodHealth1",
    "godlike hitchance": "item:StampA17",
    "godlike intervention": "item:EquipmentCape0",
    "godlike speed": "item:StampA22",
    "godlike card": "item:CardPack3",
    "godlike poison": "item:Critter1A",
    "godlike respawn": "item:Grasslands1",
    "godlike hp": "item:StampA2",
    "wide giant": "item:SnowB2",
    "wide plunderous": "item:Quest55",
    "wide autoboss": "item:Quest17",

    // Multipliers
    "multiply damage": "item:EquipmentSword1",
    "multiply efficiency": "item:EquipmentTools3",
    "multiply afk": "item:Quest76",
    "multiply drop": "item:StampA15",
    "multiply money": "item:Quest19",
    "multiply classexp": "item:FoodPotYe2",
    "multiply crystal": "item:StampC3",
    "multiply skillexp": "item:TalentBook2",
    "multiply shopstock": "item:DeliveryBox",
    "multiply printer": "3D Printer",
    "multiply carrycap": "item:MaxCapBag3",

    // Items & drops
    drop: "item:Peanut",
    nomore: "item:Quest20",
    bulk: "item:Quest109",
    multiplestacks: "item:OakTree",
    spawn: "item:PetEgg",
    "qnty inv": "item:MaxCapBagM3",
    "qnty chest": "item:Quest13",
    "upstones rng": "item:StoneW1",
    "upstones use": "item:StoneA1",
    "upstones misc": "item:StoneZ1",
    "wide autoloot": "Storage",
    "wide fastballoons": "item:ExpBalloon1",
    "wide perfectobols": "item:ObolPink3",
    keychain: "item:EquipmentKeychain5",
    class: "class:9",
    lvl: "class:0",

    // Costs & limits
    daily: "item:Quest21",
    "unlock teleports": "item:Quest67",
    "unlock tickets": "item:TixCol",
    "unlock silvpen": "item:SilverPen",
    "unlock obolfrag": "item:ObolFrag",
    "unlock revive": "item:EquipmentCape14",
    "wide storagecap": "item:CopperBar",
    "wide gembuylimit": "item:Quest71",
    "wide mtx": "item:Quest31",
    "wide guild": "item:Quest38",
    "wide guildpoints": "item:Trophy3",
    "wide quest": "town:Scripticus",
    "wide gems": "item:Ore11",
    "wide candy": "item:Timecandy1",
    "wide candytime": "item:Timecandy5",
    "wide hoopshop": "item:Quest86",
    "wide dartshop": "item:Quest104",
    "wide dungeonx20": "item:DungCredits1",

    // Unlocks
    "unlock presets": "item:Quest5",
    "unlock quickref": "item:Quest6",
    "unlock achievements": "item:Trophy8",
    "unlock portals": "item:Quest74",
    "unlock questsall": "item:StampC1",
    "unlock bg": "item:Quest41",

    // Minigames
    minigame: "item:Trophy7",
    "minigame mining": "class:42",
    "minigame fishing": "class:45",
    "minigame catching": "class:47",
    "minigame choppin": "class:44",
    "minigame poing": "item:StampC8",
    "minigame hoops": "item:Trophy21",
    "minigame darts": "item:Trophy24",
    "minigame wisdom": "item:Quest83",
    "minigame scratch": "item:ItemsCoupon1",
    "minigame minehead": "item:Weight10",
    "minigame log": "item:CardPack1",
    "minigame valentine": "item:Quest40",
    "minigame goldrush": "item:GoldBar",
    "minigame card": "item:CardPack5",
    "minigame wheel": "item:LootDice",
    "minigame instawheel": "item:Hgg",

    // Display
    "wide nodmg": "item:StampA8",
    "wide nogamingpop": "import:2",
    "wide hidenames": "item:EquipmentNametag1",
    "wide noanim": "item:SnowA2",
    "wide bigmodel": "class:3",

    // Tools
    noob: "item:Quest69",
    update: "item:Quest65",
    "wide autoparty": "item:Quest25",

    // Dangerous
    equipall: "item:EquipmentCape6",
    "wipe inv": "item:MaxCapBagM1",
    "wipe invslot": "item:MaxCapBagT2",
    "wipe chest": "item:Quest26",
    "wipe chestslot": "item:Quest75",
    "wipe forge": "item:OilBarrel1",
    "wipe overpurchases": "item:GemP30",
    "wipe cogs": "cog:0B0",
    "wipe ribbon": "item:EmpPart",
    "wipe invlocked": "item:Key1",
    "wipe chips": "chip:10",
    "wipe jargems": "hole:Jar0",
    "wipe legends": "legend-talent:0",
    "wipe prisma": "item:Quest99",
    "wipe exalted": "item:StampA29",
    "wipe sumdoubler": "item:Quest82",
    "wipe exp": "item:StampA44",
    cloudz: "item:Quest24",
    fix_save: "item:Quest93",
    fix_write: "item:Quest14",
    "wide perfectequipped": "item:EquipmentCape3",

    // Account
    "wide attire": "item:EquipmentHats1",
    "wide attirestats": "item:EquipmentShirts1",
    "wide wardrobestats": "item:EquipmentPants2",
    giftmissed: "item:Quest85",
    buy: "Bundles",
    unbuy: "item:Quest62",
    "wide cardcopy": "item:CardPack2",
    "wide cardpassive": "Cards",
    "unlock eventshop": "Event Shop",
    "wide eventitems": "item:FoodEvent3",
    "wide eventspins": "item:Quest117",
    "wide task": "Task Board",
    giftcode: "item:Quest39",
    giftbox: "item:Quest113",
    "wide votebonus": "Ballot & Meritocracy",
    map: "Map",
    bags: "item:InvBag4",
    chests: "item:InvStorage3",

    // Classes
    "w6 windwalker": "dust:0_x1",
    "w6 grimoire": "bone:0_x1",
    "w6 royal": "royal:0",
    "w6 arcane": "tachyon:0_x1",
    "w6 bestdrops": "item:EquipmentWandsArc0",

    // World 1
    "w1 owl": "item:Weight6",
    "w1 stampcost": "Stamps",
    "w1 anvil": "item:StampB3",
    "w1 smith": "item:SmithingHammerChisel",
    "w1 forge": "Forge",
    "w1 companion": "mob:ram",
    "w1 follower": "item:Quest119",
    "wide star": "Star Signs",
    "unlock storagecrafting": "Anvil",

    // World 2
    "w2 roo": "poppy:FishS0",
    "w2 alchemy": "liquid:1_x1",
    "w2 vialrng": "item:StampC2",
    "w2 vialattempt": "item:StampB14",
    "w2 sigilspeed": "sigil:0",
    "w2 arcadespeed": "Arcade Shop",
    "w2 killroyreset": "Killroy",
    "w2 boss": "Weekly Bosses",
    "wide arcade": "item:StampC4",
    jackpot: "arcade-ball:cosmic",
    "wide post": "Post Office",
    "unlock islands": "Islands",

    // World 3
    "w3 refinery": "item:Refinery1",
    "w3 refineryspeed": "item:StampC22",
    "w3 collider": "Atom Collider",
    "w3 freebuildings": "building:27",
    "w3 instabuild": "building:29",
    "w3 buildspd": "item:StampB31",
    "w3 flagreq": "item:DesertB2",
    "w3 totalflags": "item:Line6",
    "w3 globalshrines": "building:19",
    "w3 bettercog": "cog:1B2",
    "w3 jeweledcogs": "item:Quest66",
    "w3 mobdeath": "item:Soul1",
    "w3 towerdamage": "building:9",
    "w3 worshipspeed": "Worship",
    "w3 freeworship": "item:WorshipSkull1",
    "w3 trapping": "item:TrapBoxSet1",
    "w3 booktime": "Library",
    "w3 book": "item:TalentBook1",
    "w3 bookcap": "item:StampC20",
    "w3 prayer": "Prayers",
    "w3 instantdreams": "Equinox",
    "w3 saltlick": "Salt Lick",
    "unlock construct": "building:28",
    cogs: "cog:1A1",

    // World 4
    "w4 eggcap": "breeding-upgrade:1",
    "w4 fasteggs": "item:StampB40",
    "w4 petchance": "breeding-upgrade:4",
    "w4 petrng": "Breeding",
    "w4 genes": "breeding-upgrade:6",
    "w4 petupgrades": "breeding-upgrade:2",
    "w4 fenceyard": "breeding-upgrade:3",
    "w4 battleslots": "item:StampA33",
    "w4 fastforaging": "breeding-upgrade:5",
    "w4 arena": "item:Trophy22",
    "w4 superpets": "item:StampA9",
    "w4 labpx": "item:StampB42",
    "w4 mainframe": "Laboratory",
    "w4 chipbonuses": "chip:3",
    "w4 chips": "chip:12",
    "w4 mealspeed": "item:StampB37",
    "w4 recipespeed": "spice:3",
    "w4 luckychef": "meal:9",
    "w4 kitchensdiscount": "item:Ladle",
    "w4 meals": "meal:0",
    "w4 platesdiscount": "meal:3",
    "w4 ribbon": "item:CraftMat2",
    "w4 spiceclaim": "spice:0",
    "unlock rifts": "Rift",

    // World 5
    "w5 sailing": "Sailing",
    "w5 endercaptains": "captain:6",
    "w5 divinity": "Divinity",
    "w5 gaming": "item:StampB44",
    "w5 betternuggets": "item:Gold",
    "w5 instantnuggets": "item:DesertA3b",
    "w5 holes": "Hole",
    "w5 lantern": "item:Quest90",
    "w5 lanternreset": "item:SpiB2",
    "w5 skillcaverns": "item:StampC24",
    "w5 instantjars": "hole:Jar2",
    "w5 jargems": "hole:JarC0",
    "unlock divinitypearl": "item:Pearl2",

    // World 6
    "w6 farming": "Farming",
    "w6 ninja": "item:StampB49",
    "w6 sneaksymbol": "charm:0",
    "w6 ninjaItem": "charm:5",
    "w6 summoning": "essence:1",
    "w6 endless": "item:StampB51",
    "w6 sumunit": "summon-unit:0",
    "w6 emperor": "Emperor",

    // World 7
    "w7 bubba": "bubba:Smokedmeat0",
    "w7 spelunk": "Spelunking",
    "w7 spelunkmana": "item:Quest108",
    "w7 spelunkdepth": "cave:Door3",
    "w7 gallery": "Gallery",
    "w7 reef": "Coral Reef",
    "w7 coralkid": "item:StampC27",
    "w7 bigfish": "Advice Fish",
    "w7 clam": "Clam Work",
    "w7 fastclusters": "item:Quest110",
    "w7 zenith": "Zenith Market",
    "w7 research": "Research",
    "w7 sushi": "sushi:12",
    "w7 minehead": "Minehead",
    "w7 glimbo": "Glimbo",
    "w7 jelly": "Jelly Operator",
    "w7 menagerie": "Menagerie",
    fix_magnifier: "observation:0",
};

/** What a cheat of no group wears: a skeleton key. */
const FALLBACK = "item:Quest120";

/**
 * A command's picture, and the drawing that holds its room until the game gives it: an automation's own or the cheat's
 * own (a longer command has its cheat's: "map openall" the map), else its page's, its world's portal, or the one for all
 * the rest.
 */
export const cheatPicture = (command) => {
    const page = pageOfCheat(command);
    for (let words = command.split(" "); words.length; words.pop()) {
        const cheat = words.join(" ");
        if (AUTOMATIONS[cheat]) {
            const { place, picture = place, drawing = place } = AUTOMATIONS[cheat];
            return { picture, drawing };
        }
        if (CHEAT_PICTURES[cheat]) return { picture: CHEAT_PICTURES[cheat], drawing: page || "Cheats" };
    }
    const [, world] = command.match(/^w([1-7]) /) ?? [];
    return { picture: hasPicture(page) ? page : world ? `World ${world}` : FALLBACK, drawing: page || "Cheats" };
};
