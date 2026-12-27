/**
 * Small pictures from the running game's own files, several in one strip. Nothing is saved: the server hands the strip
 * to the menu.
 */

import { cList, gameContext, itemDefs } from "../core/globals.js";
import { getMonsterStill, isMonsterLate, MONSTERS_LATE } from "./petPictures.js";
import { drawToPng, drawToRead, noPicture } from "./readCanvas.js";

// The kinds of picture that are files, each a file name start in the game's assets/data. A name is the rest of the file
// name (card A0 is assets/data/CardsA0.png, card Blank the game's blank card, card-frame 3 CardsBorder3, card-set 0
// the card region Blunder Hills, CardSets[0][2], as the card screen shows each region, item
// EquipmentHats38 the item's own icon, as the inventory shows it, talent 10 UISkillIcon10, royal 3 the Royal Armory's
// resource RGres3). World 4's, each by the number its own screen draws it with (game 146, checked 2026-12-22): meal n
// (Meals[0][n]), spice n (Meals[3][n]), egg by rarity (Breeding[0][slot], from 1), breeding upgrade n (Breeding[2][n + 1]:
// the game's first upgrade has none), gene n (PetGenes[n], as a mob in a fight shows it once it is ready; game 146), chip n
// (Lab[15][n]) and jewel n (Lab[14][n]). The Account's and the Classes', each
// by the number the game draws it with (game 146, checked 2026-12-22): vault upgrade n (UpgVault[n]), event shop item n
// (NinjaInfo[39][2 * n]), Ballot bonus n (NinjaInfo[38][3 * n]) and Meritocracy bonus n (NinjaInfo[41][3 * n]); task: a
// merit shop upgrade by its own file (TaskShopDesc[world][n][10], "Sa1") or an achievement ("AchA1": World 1's first, 70 a
// world); class: a class by its number, a skill by its level's (Lv0[n] is 41 + n); bubba: "Gift0", "Dice20", "Smokedmeat4",
// "HappyIcon2" (his happiness by its rank, 0 to 4);
// poppy: "FishS0" (shiny fish, OptionsListAccount[281 + n]) and "Reset0" (the spiral upgrades, [291 + n]); grimoire,
// tesseract and armory upgrade n; compass: the number CompassIconz gives upgrade n, plus 106, else n; and what those
// classes collect, as it drops ("0_x1"): bone n, dust n, tachyon n. World 3's and 6's, found the same way:
// atom n (Atoms[n]), prayer n (PrayerInfo[n]), building n (TowerInfo[n]), crop n (FarmCrop[n], Bean the magic bean), Land
// Rank upgrade n (FarmRank[2][n]), sticker n (Research[9][n]), Ninja Knowledge upgrade n (NinjaUpg[n]), Jade Emporium
// upgrade by the number in its own row (JadeUpg[n][3]), charm n (NjTrP<n>), summoning upgrade n (SummonUPG[n]) and the
// stone of an essence colour (Summon[2][n], from 1). The farm's field: farm-plant is a bed with what grows on it, 0 empty,
// else 6 * seed + 1 + its stage from 0 to 5 (FarmPlot[plot][0] and [1]); megacrop the one big crop a plant can grow, by its
// seed (Research[10][plot]). Seen in the running game 2026-12-22.
// World 1's and 2's, the same way: statue by its tier's letter and its place from 1 (none, G gold, O onyx, Z zenith:
// StatueG4 is StatueLevels[3] in gold), bubble by its cauldron's letter (O, G, P, Y) and number, liquid n_x1 (from 1,
// CauldronInfo[6][n - 1]), sigil n (CauldronP2W[4][2n]), post office box n (PostOffUpgradeInfo[n]), arcade upgrade n
// (ArcadeShopInfo[n]) and the Trash Island's garbage and bottle (island 0_x1 and 1_x1: garbage's icon as an item is blank).
const FILES = {
    card: "Cards",
    "card-frame": "CardsBorder",
    "card-set": "CardSet",
    item: "",
    talent: "UISkillIcon",
    royal: "RGres",
    meal: "CookingMB",
    spice: "CookingSpice",
    egg: "PetEgg",
    "breeding-upgrade": "PetUpg",
    gene: "GeneReady",
    chip: "ConsoleChip",
    jewel: "ConsoleJwl",
    vault: "VaultUpg",
    "event-shop": "EventShopBuy",
    ballot: "VoteBon",
    meritocracy: "MeritBon",
    task: "Task",
    class: "ClassIcons",
    bubba: "Bubba",
    poppy: "Roo",
    grimoire: "GrimoireUpg",
    bone: "Bone",
    compass: "CompassUpg",
    dust: "Dust",
    tesseract: "ArcaneUpg",
    tachyon: "Tach",
    armory: "RAupg",
    atom: "Atom",
    prayer: "Prayer",
    building: "ConTowerB",
    crop: "FarmCrop",
    "land-rank": "RankUpg",
    sticker: "FarmStickerB",
    "farm-plant": "FarmPlant",
    megacrop: "FarmStickerM",
    "ninja-upgrade": "NjUpgI",
    "jade-upgrade": "NjJupg",
    charm: "NjTrP",
    // Any of Sneaking's items by its code without "Nj": "Item3" (a hat), "Wep0", "Gl0", "Tr9", "TrP1", "Gem0", "Sym0".
    "ninja-item": "Nj",
    "summon-upgrade": "SumUpgIc",
    essence: "SummC",
    statue: "Statue",
    bubble: "aUpgrades",
    liquid: "Liquid",
    sigil: "aSiga",
    "post-box": "UIboxUpg",
    arcade: "PachiShopICON",
    island: "Island",
    // World 5's and 7's, each by the number its own screen draws it with (game 146, checked 2026-12-22). World 5: god n,
    // artifact n (Sailing[3][n]), treasure n (Sailing[1][n]; island i's mark is its first, 1 + 2 * i), Gaming's import n and
    // plant ("a0": a letter for its colour, then its form). hole: "UIbuildUpg3" (a schematic), "UIvillager2", "POI4" (a
    // cavern), "WellFill1", "HarpNote0", "LampUpg0" (a wish), "Jar0", "JarR0" (a rupie), "JarC0" (a collectible),
    // "FountainCoin0", "FountainUpg0_1", "Gshape0", and what no file has ("String0", "Measure0": holePicture).
    god: "DivGod",
    artifact: "Arti",
    treasure: "SailT",
    import: "GamingItem",
    plant: "GamingPlant",
    hole: "Hole",
    // World 7: cave "Door3", "Rocka0" (an object: "_" for the first cave, then a, b, c, and its number) and "ShopUpg3"
    // (SpelunkUpg[3]), legend talent n (Spelunky[26][n]), reef coral "z1", "A1" to "D1", Minehead upgrade n, observation
    // n (Occurrences[n]). sushi: "12" (a tier), "Upg3", "Button7" (salt), and what no file has
    // (sushiPicture); jelly: "Upg3", "Unit0" (a cell); menagerie: "IconY3" (a mission), "IconO3" (an unlock), "IconP3"
    // (a boost), "Jelly1".
    cave: "Cave",
    "legend-talent": "LegendTalentIcon",
    reef: "Reef",
    minehead: "MineUpg",
    observation: "ResObj",
    // A square of the research grid by its max and its level ("4_2"), and the look of the shape on it ("H3": Research[1][n]),
    // as the grid draws them (checked in the code of game 146, 2026-12-26).
    "research-square": "ResSq",
    sushi: "Sushi",
    jelly: "Jelly",
    menagerie: "Mena",
    // A cog of the Construction board by its own file ("1B2": three gold ones) and a unit of the Summoning battle (0 to 7).
    // The names are the game's files (game 146).
    cog: "Cog",
    "summon-unit": "SummMob",
    // World 1's: a bribe letter by its kind ("Oafk", "Opigbank": BribeDescriptions[n][3]) and "W", the Bribes' own mark
    // (game 146, checked 2026-12-24).
    bribe: "Bribe",
    // World 2's: a vial by its level ("6": the bottle, "Overlay6": what stands before its item, CauldronInfo[4][n]), a
    // cauldron ("Cauldron" for brewing, golden "CauldronB" by OptionsListAccount[32]; liquid cauldron n "CauldronB0",
    // golden "CauldronB0b", draconic "CauldronB0c" by OptionsListAccount[123]), what boils in brewing cauldron n (brew
    // "05": the cauldron, then the frame), and an island by its sign (0 Trash Island to 5 Fractal Isle, 6 the lock of one
    // that isn't open: OptionsListAccount[169]). Checked in the code and files of game 146, 2026-12-24.
    vial: "aVials",
    cauldron: "aEmpty",
    brew: "aBubbles",
    "island-sign": "IslandSail",
};
// The kinds that are a piece of a bigger file: the file, the piece's place in it, its width and its height (a square
// without one). The arcade's rarer balls stand only beside their counts in its shop. A main bar's skin is a piece of the
// bar, right of its health and mana, clear of its lines (UImain_a is WeeklySHOP[0][0]); skin is the same bar between two
// of its lines, wide enough to know it by (plain is the bar without one). trophy is the cup at the top of the weekly boss'
// shop, whose ground goes (clearAround). Checked 2026-12-22 and 2026-12-24 (game 146).
const BALLS = new Map([
    ["normal", ["PachiBall0", 0, 0, 22]],
    ["gold", ["PachiShopBG", 80, 60, 16]],
    ["cosmic", ["PachiShopBG", 13, 23, 18]],
    ["omega", ["PachiShopBG", 12, 58, 20]],
]);
// What Gaming's garden levels: the white pictures of its Fertilizer page (0 to 2) and its mutations' own, which stand on
// painted ground (clearGround). Checked 2026-12-23 (game 146).
const GARDEN = new Map([
    ["0", ["GamingFert", 48, 43, 105, 66]],
    ["1", ["GamingFert", 244, 35, 97, 75]],
    ["2", ["GamingFert", 437, 38, 111, 73]],
    ["mutation", ["GamingMut", 7, 7, 27, 26]],
    ["evolve", ["GamingMut", 508, 121, 94, 77]],
    ["palette", ["GamingBG", 729, 367, 54, 50]],
]);
// rank-star: the star of a plot's rank, its tier 0 to 6, at the left end of the bar its rank is written on. The strip takes
// the bar off (clearBar).
const STAR_SIZE = 22;
const PARTS = {
    "arcade-ball": (name) => BALLS.get(name),
    "main-bar": (letter) => [`UImain_${letter}`, 600, 4, 58],
    garden: (name) => GARDEN.get(name),
    skin: (name) => [name === "plain" ? "UImain" : `UImain_${name}`, 550, 4, 262, 58],
    trophy: () => ["WeekShop", 13, 10, 26, 20],
    "rank-star": (tier) => (/^[0-6]$/.test(tier) ? [`RankStar${tier}`, 0, 0, STAR_SIZE] : null),
};
// The Ninja Knowledge upgrades from this one on have the game's brown tile painted into their files.
const FIRST_TILED_UPGRADE = 17;
// Files with words on them: how much of each is the picture (a villager, left of its name; an unlock's icon, above
// its page's name; Bubba's happy face, under its rank's name).
const WORDLESS = [
    { start: "HoleUIvillager", width: 56 },
    { start: "MenaIconO", height: 46 },
    { start: "BubbaHappyIcon", top: 12 },
];
// The Death Note's skulls are letters of one of the game's fonts (Objects5): its Death Note writes "0" for the Normal
// skull up to "7" for the Eclipse one, in font 474 (checked 2026-12-21).
const SKULL_FONT = 474;
// The world map's place dots are letters too, of font 106 (checked 2026-12-22): you are here, open, and not open yet, and
// a town's two.
const DOT_FONT = 106;
const DOTS = { here: "'", open: "[", locked: "]", townhere: "\u00a5", townopen: "\u20b9" };
// Equinox: an upgrade ("Upg0" to "Upg12") is a letter of font 221, "a" for the first (the 14th's letter is empty); a
// dream's cloud is a file, and the ones from the 37th dream on have the second (checked in the code of game 146).
const DREAM_FONT = 221;
const DREAM_CLOUDS = { Cloud: "Dream_Cloud", Cloud2: "Dream_Cloud2" };
// The signs the Sushi Station's screen writes as letters: beside its Bucks and its Fuel, and on a perfect sushi, each
// [font, letter] (checked 2026-12-22, game 146).
const SUSHI_SIGNS = { Bucks: [472, "\u7b52"], Fuel: [223, "\u501f"], Perfect: [650, "\u8077"] };
// What World 5's Gaming screens show besides its imports and plants (gaming): signs written as letters ([font, letter]).
// The white drawings of its upgrades are the garden kind's. Checked in the code of game 146.
const GAMING_SIGNS = {
    Bits: [336, "\u8ff7"],
    DNA: [585, ":"],
    KingToken: [585, "\uc570"],
    RatKing: [585, "\u00a5"],
    Nugget: [585, "'"],
    Acorn: [585, "]"],
    Mail: [585, "7"],
};
// The Hole's harp strings stand by their note in one font (C, D, E, F, G and A, as Holes[19] keeps them), and the
// Measurer's screen draws measurement n as letter n of its own row of signs (HolesInfo[51]) in another.
const HARP_FONT = 675;
const HARP_NOTES = "mnopqr";
const MEASURE_FONT = 324;
// The clickers' upgrades (clicker) are letters of a font, a letter each in the order of the game's lists: "Orion0" is
// Owlz[0], "Poppy0" Owlz[9], "TarPit0" Owlz[21], "Bubba0" BubbaUpg[0], "Attribute0" Bubba's first one (Spelunky[36][0]).
// The first three have the shade of the tile the game puts them on, in the tile's own colour, which goes (clearShade).
const CLICKER_UPGRADES = {
    Orion: { font: 652, letters: "\u00e7\u00ea\u00d9\u00e6\u00ce\u00ee\u00df\u00ff\u00f6", shade: [116, 56, 49] },
    Poppy: {
        font: 652,
        letters: "\u8eb2\u8eab\u8e7f\u8e72\u8e69\u8e66\u8e44\u8680\u865a\u8654\u8611\u7ec8",
        shade: [40, 75, 113],
    },
    TarPit: { font: 652, letters: "\u3072\u306f\u306d\u306c\u306b\u306a\u3068\u3061", shade: [81, 72, 74] },
    // The last column of Bubba's "t" (Bubba20) is a red line in the game's font, which stays out.
    Bubba: { font: 739, letters: "_abcdefghijklmnopqrstuvwxyzA", widths: { 20: 57 } },
    Attribute: { font: 739, letters: "OPQRST" },
};
// What the clickers make, as their screens show it beside the number: letters too ([font, letter]), or a square of a
// bigger file: the shiny feathers' on a ground of one colour (clearShade), the shiny fish on the end of its bar, whose
// first px of each row from the 8th on are the bar's (checked in the code and files of game 146). Bubba's screen has a sign
// for his Meat Slices only: his pats get the game's pointing hand.
const CLICKER_SIGNS = {
    Feathers: [336, "\u00ed"],
    FeathersMade: [652, "\u00f9"],
    Bluefin: [336, "\u00c7"],
    BluefinCaught: [652, "\u00c4"],
    Tartar: [336, "\u00fa"],
    MeatSlices: [336, "\u8482"],
    Pats: [726, "&"],
};
const CLICKER_SQUARES = { ShinyFeathers: ["OwlBG", 463, 429, 20], ShinyBar: ["RooBars2", 58, 0, 21] };
const SHINY_FEATHERS_GROUND = [51, 33, 28];
const SHINY_BAR = { from: 7, widths: [1, 1, 2, 2, 3, 4, 5] };
// The sign of Poppy's reset points stands on her Bonuses button, before its word.
const RESET_POINTS = { font: 652, letter: "`", width: 20 };
// The menu pages' own pictures, by name. PAGE_FILES are a file each in assets/data; the ones in TOWN stand in the game's
// towns, each the first frame of one animation of one of the game's sprites. The cards, items and other kinds above
// cover the rest of the pages (Cards: card A0, Stamps: item StampA1). Checked 2026-12-22 (web, game 146).
const PAGE_FILES = (
    "ClassIcons1 ClassIcons2 ClassIcons14 ClassIcons16 ClassIcons29 ClassIcons40 ClassIcons48 ClassIcons49 " +
    "ClassIcons50 ClassIcons52 ClassIcons53 ClassIcons54 ClassIcons55 ClassIcons57 ClassIcons58 ClassIcons59 ClassIcons60 " +
    "ClassIcons61 Pigbank BribeW PachiBall0 ConTower2 HoleUIvillager0 Boss6 LumiJel W7_fish MineH30 Sushi29 " +
    "ClassSwap VaultBut DG_Gift0 UImapsel UImapselB PetDeadCell Coins3 Coins5 ForgeB ExaltFrag SignStar2a " +
    "Cooking_x1 CookingF1 CookingNew GemP26 GemP28 GemP32 GemP43 GemP53 aSigLOCK KillsSkullB RAupg42 " +
    // The Tome's records.
    "Opal Qindicator1 Afkz5 LootDrop_x1 HoopB Boss2B SummSt0 SumFam0 TournyRank2 Lavaflame2"
).split(" ");
const TOWN = {
    Scenery:
        "Anvil Furnace StatueMan DesAnv Printer Refinery SaltLick PrayRock Books Kitchen Chest SpikeTrap Colosseum",
    Scenery2: "Doggy Skull Raft Weekly1 AC Mirror RiftRock Tome Computer Slab bs Owl Kangaroo Seal Grave",
    Scenery3:
        "OreMunchA OreMunchB OreMunchC OreMunchD OreMunchE OreMunchF OreMunchG Hatrack Hatrack2 LilC JellyCube butler Whale CoralBoi ButtonG Ballot2",
    NPCs:
        "Telescope Postboy_Pablob Zenelith Musselini Glimbo Grasslands_Gary Desert_Davey Iceland_Irwin Nebula_Neddy " +
        "Lava_Larry Spirit_Sungmin Wavey_Wayne Scripticus",
    Portal: "green orange blue purple red w6 w7",
};
// The big pictures: the worlds' backgrounds the menu shows and the worlds' maps, World 1 to 7.
const BACKGROUNDS = "6bg 14bg 16bg 8bg 24bg 29bg 32bg UImap1 UImap2 UImap3 UImap4 UImap5 UImap6 UImap7".split(" ");
// Up to 32: the longest item id is 25 (EquipmentNametagReplica10, game of 2026-12-21).
const NAME = /^\w{1,32}$/;
// About 5 ms for 40 cards in one strip (40 PNGs one by one: 40 ms), under a frame (checked 2026-12-21, character select).
const MOST_PICTURES = 40;

const sourceOf = (image) => image.buffer.__srcCanvas ?? image.buffer.__srcImage;

/** A file of the game's loaded pictures (it loads every card picture at start), only one its own files have. */
const filePicture = (path) => {
    const assets = gameContext["lime.utils.Assets"];
    const image = assets.exists(path) ? assets.getLibrary("default").cachedImages.h[path] : null;
    return image ? { source: sourceOf(image), x: 0, y: 0, width: image.width, height: image.height } : null;
};

/** A piece of a bigger file (PARTS), a square where it says one size. */
const partPicture = (kind, name) => {
    const [file, x, y, width, height = width] = PARTS[kind](name) ?? [];
    const whole = file && filePicture(`assets/data/${file}.png`);
    return whole ? { ...whole, x, y, width, height } : null;
};

/**
 * Something that stands in a town, from anywhere: the sprite's list of animations says which sheet of frames has that
 * name, and the sheets are loaded pictures like any other, so the town and its sprite needn't be loaded.
 */
const spritePicture = (spriteName, name, frame = 0) => {
    const data = gameContext["com.stencyl.Data"].get();
    const id = data.resourceNameLookup.h[`Sprite_${spriteName}`];
    if (id === undefined) return null;
    const MbsSprite = gameContext["com.stencyl.io.mbs.actortype.MbsSprite"];
    const sprite = new MbsSprite(data.resourceListMbs);
    sprite.setAddress(data.resourceListMbs.readInt(data.resourceLookup.h[id] + 4));
    const animations = sprite.getAnimations();
    for (let i = 0; i < animations.length(); i++) {
        const animation = animations.getNextObject();
        if (animation.getName() !== name) continue;
        const sheet = filePicture(`assets/graphics/1x/sprite-${id}-${animation.getId()}.png`);
        const across = animation.getAcross();
        const down = animation.getDown();
        if (!sheet || frame >= across * down) return null;
        const width = sheet.width / across;
        const height = sheet.height / down;
        return { ...sheet, x: (frame % across) * width, y: Math.floor(frame / across) * height, width, height };
    }
    return null;
};

// Those that show nothing yet in their first frame: the one that does.
const TOWN_FRAMES = { SpikeTrap: 7 }; // its spikes are down before
/** One of TOWN's, as it stands there first. */
const townPicture = (name) => {
    const spriteName = Object.keys(TOWN).find((key) => TOWN[key].split(" ").includes(name));
    return spriteName ? spritePicture(spriteName, name, TOWN_FRAMES[name]) : null;
};

/** Royal Statue n (RoyalG[0][n]) as it stands in its town: the game shows frame n of one animation for it. */
const royalStatuePicture = (n) => (/^\d$/.test(n) ? spritePicture("Scenery3", "RGstat", Number(n)) : null);

/** A captain by rarity (Captains[slot][0]): the game stands each one 18 frames after the one before (checked 2026-12-22). */
const captainPicture = (rarity) =>
    /^\d$/.test(rarity) ? spritePicture("Scenery2", "Captain", 18 * Number(rarity)) : null;

/** A boat by the frame the game shows for its levels (_customBlock_Sailing "BoatFrame"). */
const boatPicture = (frame) => (/^\d$/.test(frame) ? spritePicture("Scenery2", "CaptBoat", Number(frame)) : null);

/**
 * What the Rift unlocks, n in the order of RiftStuff[1], as its sign stands there once it is reached: frame n + 1 of one
 * animation, whose first frame is the lock (game 146, checked 2026-12-24).
 */
const riftBonusPicture = (n) => (/^\d{1,2}$/.test(n) ? spritePicture("Scenery2", "RiftBonus", Number(n) + 1) : null);

/**
 * What the Sushi Station shows from elsewhere: a fire by its colour (Sushi[3][column], "Fire0" to "Fire4": the game shows
 * one of the ten frames from 10 * colour), or one of its signs.
 */
const sushiPicture = (name) => {
    const [, colour] = name.match(/^Fire([0-4])$/) ?? [];
    if (colour) return spritePicture("Scenery3", "Charfire", 10 * Number(colour) + 3);
    if (!Object.prototype.hasOwnProperty.call(SUSHI_SIGNS, name)) return null;
    const [font, letter] = SUSHI_SIGNS[name];
    return letterPicture(gameContext["com.stencyl.Data"].get().resources.get(font), letter);
};

const letterOf = (font, letter) => letterPicture(gameContext["com.stencyl.Data"].get().resources.get(font), letter);

/** What Gaming's screens show ("DNA"), or the crown the King Rat lost ("Crown"). */
const gamingPicture = (name) => {
    if (name === "Crown") return filePicture("assets/data/GamingRatCrown.png");
    return Object.prototype.hasOwnProperty.call(GAMING_SIGNS, name) ? letterOf(...GAMING_SIGNS[name]) : null;
};

/** What the Hole's screens write as letters: a harp string by its note, or a measurement. */
const holePicture = (name) => {
    const [, what, n] = name.match(/^(String|Measure)(\d{1,2})$/) ?? [];
    if (!what) return null;
    if (what === "String") return HARP_NOTES[n] ? letterOf(HARP_FONT, HARP_NOTES[n]) : null;
    const letter = cList.HolesInfo[51]?.[n];
    return letter ? letterOf(MEASURE_FONT, letter) : null;
};

/** A clicker's upgrade ("Orion0") or what it makes ("Feathers"). */
const clickerPicture = (name) => {
    const own = (list) => (Object.prototype.hasOwnProperty.call(list, name) ? list[name] : null);
    const [, clicker, n] = name.match(/^(Orion|Poppy|TarPit|Bubba|Attribute)(\d{1,2})$/) ?? [];
    if (clicker) {
        const { font, letters, widths } = CLICKER_UPGRADES[clicker];
        const letter = letters[n] ? letterOf(font, letters[n]) : null;
        return letter && { ...letter, width: Math.min(letter.width, widths?.[n] ?? letter.width) };
    }
    if (own(CLICKER_SIGNS)) return letterOf(...CLICKER_SIGNS[name]);
    if (own(CLICKER_SQUARES)) {
        const [file, x, y, size] = CLICKER_SQUARES[name];
        const whole = filePicture(`assets/data/${file}.png`);
        return whole && { ...whole, x, y, width: size, height: size };
    }
    if (name !== "ResetPoints") return null;
    const button = letterOf(RESET_POINTS.font, RESET_POINTS.letter);
    return button && { ...button, width: RESET_POINTS.width };
};

/** A file of one of FILES' kinds, without the words some have on them. */
const kindPicture = (kind, name) => {
    const file = `${FILES[kind]}${name}`;
    const image = filePicture(`assets/data/${file}.png`);
    const cut = image && WORDLESS.find(({ start }) => file.startsWith(start));
    if (!cut) return image;
    const [width, height] = [image.width, image.height];
    const y = cut.top ?? 0;
    return {
        ...image,
        y,
        width: Math.min(width, cut.width ?? width),
        height: Math.min(height, cut.height ?? height) - y,
    };
};

/**
 * A world's background or map as the game's own file (20 to 210 KB). Drawing it like the others would hold the game up
 * for 30 to 60 ms, and make a PNG of 0.7 to 1.3 MB of a background.
 */
const backgroundFile = (name) => {
    if (!BACKGROUNDS.includes(name)) return null;
    const path = `assets/data/${name}.png`;
    const picture = filePicture(path);
    const file = picture && gameContext["lime.utils.Assets"].getLibrary("default").getBytes(path);
    if (!file) return null;
    let text = "";
    for (let at = 0; at < file.b.length; at += 8192) text += String.fromCharCode(...file.b.subarray(at, at + 8192));
    return {
        png: `data:image/png;base64,${btoa(text)}`,
        pictures: [{ x: 0, width: picture.width, height: picture.height }],
    };
};

/** A letter of one of the game's fonts: its place on the font's sheet. */
const letterPicture = (resource, letter) => {
    const font = resource?.font;
    const glyph = font?._glyphs.h[letter.charCodeAt(0)];
    const place = glyph && font._tileset.__data[glyph.tileID];
    return place
        ? {
              source: sourceOf(font._tileset.__bitmapData.image),
              x: place.x,
              y: place.y,
              width: place.width,
              height: place.height,
          }
        : null;
};

/** A Death Note skull, "0" to "7", and the Celestial Skull, "8". */
const skullPicture = (name) =>
    /^[0-8]$/.test(name) ? letterPicture(gameContext["com.stencyl.Data"].get().resources.get(SKULL_FONT), name) : null;

/** What Equinox's screen shows: an upgrade ("Upg0") or a dream's cloud ("Cloud", "Cloud2"). */
const dreamPicture = (name) => {
    if (Object.prototype.hasOwnProperty.call(DREAM_CLOUDS, name))
        return filePicture(`assets/data/${DREAM_CLOUDS[name]}.png`);
    const [, n] = name.match(/^Upg(\d|1[0-2])$/) ?? [];
    if (!n) return null;
    const letter = String.fromCharCode("a".charCodeAt(0) + Number(n));
    return letterPicture(gameContext["com.stencyl.Data"].get().resources.get(DREAM_FONT), letter);
};

/** One of the world map's place dots. The game has their font loaded from the start; asking for it here never loads it. */
const dotPicture = (name) =>
    Object.prototype.hasOwnProperty.call(DOTS, name)
        ? letterPicture(gameContext["com.stencyl.Data"].get().resources.map.h[DOT_FONT], DOTS[name])
        : null;

/**
 * Takes a painted-in tile out of a picture in the strip: in each row, whatever has about the colour of the row's left end
 * (the web game's pictures are off by a few in every colour, seen in v146).
 */
const clearTile = (pen, { x, width, height }) => {
    const pixels = pen.getImageData(x, 0, width, height);
    const { data } = pixels;
    const row = width * 4;
    for (let start = 0; start < data.length; start += row) {
        const tile = [...data.slice(start, start + 8)];
        for (let at = start; at < start + row; at += 4)
            if ([0, 4].some((t) => tile[t + 3] && [0, 1, 2].every((c) => Math.abs(data[at + c] - tile[t + c]) <= 8)))
                data[at + 3] = 0;
    }
    pen.putImageData(pixels, x, 0);
};

/** Takes a tile's shade off a clicker's picture in the strip: whatever has about the shade's colour. */
const clearShade = (pen, { x, width, height }, shade) => {
    const pixels = pen.getImageData(x, 0, width, height);
    const { data } = pixels;
    for (let at = 0; at < data.length; at += 4)
        if (shade.every((colour, c) => Math.abs(data[at + c] - colour) <= 8)) data[at + 3] = 0;
    pen.putImageData(pixels, x, 0);
};

/** Takes the ground and the shade off a white picture in the strip: whatever isn't bright. */
const clearGround = (pen, { x, width, height }) => {
    const pixels = pen.getImageData(x, 0, width, height);
    const { data } = pixels;
    for (let at = 0; at < data.length; at += 4)
        if (Math.max(data[at], data[at + 1], data[at + 2]) < 128) data[at + 3] = 0;
    pen.putImageData(pixels, x, 0);
};

/**
 * Takes the rank's bar off a star in the strip: from the right edge inwards, whatever has about its row's colour there and
 * touches bar already taken off. The star's own greens are close to the bar's, so what it holds in stays.
 */
const clearBar = (pen, { x, width, height }) => {
    const pixels = pen.getImageData(x, 0, width, height);
    const { data } = pixels;
    const at = (column, row) => (row * width + column) * 4;
    const isBar = (column, row) => {
        const [here, edge] = [at(column, row), at(width - 1, row)];
        return [0, 1, 2].reduce((sum, c) => sum + Math.abs(data[here + c] - data[edge + c]), 0) < 48;
    };
    const bar = new Set();
    const next = Array.from({ length: height }, (_, row) => [width - 1, row]);
    while (next.length) {
        const [column, row] = next.pop();
        // The star's left half never touches the bar.
        if (column < 8 || column >= width || row < 0 || row >= height) continue;
        if (bar.has(at(column, row)) || !isBar(column, row)) continue;
        bar.add(at(column, row));
        next.push([column - 1, row], [column + 1, row], [column, row - 1], [column, row + 1]);
    }
    bar.forEach((pixel) => (data[pixel + 3] = 0));
    pen.putImageData(pixels, x, 0);
};

/** Takes the ground off a picture with a black line all around it: each row from both ends up to its first black pixel. */
const clearAround = (pen, { x, width, height }) => {
    const pixels = pen.getImageData(x, 0, width, height);
    const { data } = pixels;
    const isBlack = (at) => data[at] + data[at + 1] + data[at + 2] < 24;
    for (let row = 0; row < height; row++) {
        const [from, to] = [row * width * 4, (row + 1) * width * 4 - 4];
        for (let at = from; at <= to && !isBlack(at); at += 4) data[at + 3] = 0;
        for (let at = to; at >= from && !isBlack(at); at -= 4) data[at + 3] = 0;
    }
    pen.putImageData(pixels, x, 0);
};

// The kinds that aren't just a file of theirs or a piece of one. A new one needs its line here and in routes/game.js.
const DRAWN = new Map([
    ["mob", getMonsterStill],
    ["skull", skullPicture],
    ["dream", dreamPicture],
    ["dot", dotPicture],
    ["town", townPicture],
    ["royal-statue", royalStatuePicture],
    ["captain", captainPicture],
    ["boat", boatPicture],
    ["rift-bonus", riftBonusPicture],
    ["clicker", clickerPicture],
    ["gaming", gamingPicture],
    ["hole", (name) => kindPicture("hole", name) ?? holePicture(name)],
    ["sushi", (name) => kindPicture("sushi", name) ?? sushiPicture(name)],
    ["page", (name) => (PAGE_FILES.includes(name) ? filePicture(`assets/data/${name}.png`) : null)],
]);

/** What some kinds have taken off their pictures once they are on the strip, by kind. */
const TOUCH_UPS = {
    "ninja-upgrade": (pen, place, name) => Number(name) >= FIRST_TILED_UPGRADE && clearTile(pen, place),
    clicker: (pen, place, name) => {
        const { shade } = CLICKER_UPGRADES[name.replace(/\d+$/, "")] ?? {};
        if (shade) clearShade(pen, place, shade);
        if (name === "ShinyFeathers") clearShade(pen, place, SHINY_FEATHERS_GROUND);
        if (name === "ShinyBar")
            SHINY_BAR.widths.forEach((width, row) => pen.clearRect(place.x, SHINY_BAR.from + row, width, 1));
    },
    garden: (pen, place, name) => {
        clearGround(pen, place);
        // The end of a word stands in the corner over the branch.
        if (name === "evolve") pen.clearRect(place.x, 0, 3, 11);
    },
    "rank-star": clearBar,
    trophy: clearAround,
};

/**
 * Pictures of one kind side by side on one canvas, read from the game's loaded pictures (checked 2026-12-21 at character
 * select), with each name's place on it (null for a name the game has no picture of). Only a known kind,
 * and names its own files or font have: never a free path.
 * Null when the kind is unknown or no name has a picture.
 *
 * An item is only an id the game's item list has, and a page's picture, a town's or a background only one of the names
 * above, so those kinds are no way to any other file. A mob is a monster by its key (frogG), standing still.
 *
 * @param {string} kind - a key of FILES, PARTS or DRAWN, or "background"
 * @param {string[]} names - at most MOST_PICTURES; one for a background, which comes as its own file
 * @returns {{ strip?: HTMLCanvasElement, png?: string, pictures: Array<{ x: number, width: number, height: number } | null> } | null}
 */
export function drawGamePictures(kind, names) {
    try {
        const laid = layOut(kind, names);
        return laid?.draw ? { strip: stripOf(kind, names, laid), pictures: laid.pictures } : laid;
    } catch {
        return null; // see getGamePictures
    }
}

/** Where each picture goes on the strip, and `draw`, which puts them there; or a background's file, or null for none. */
function layOut(kind, names) {
    const has = (list) => Object.prototype.hasOwnProperty.call(list, kind);
    const known = kind === "background" || DRAWN.has(kind) || has(PARTS) || has(FILES);
    if (!known || !Array.isArray(names) || names.length > MOST_PICTURES) return null;
    if (kind === "background") return names.length === 1 ? backgroundFile(names[0]) : null;
    const images = names.map((name) => {
        if (typeof name !== "string" || !NAME.test(name)) return null;
        if (kind === "item" && !Object.prototype.hasOwnProperty.call(itemDefs, name)) return null;
        if (DRAWN.has(kind)) return DRAWN.get(kind)(name);
        if (kind in PARTS) return partPicture(kind, name);
        return kindPicture(kind, name);
    });
    if (!images.some(Boolean)) return null;
    let across = 0;
    const pictures = images.map((image) => {
        if (!image) return null;
        const { width, height } = image;
        across += width;
        return { x: across - width, width, height };
    });
    const height = Math.max(...images.map((image) => image?.height ?? 0));
    const draw = (pen) =>
        images.forEach((image, i) => {
            if (!image) return;
            const { source, x, y, width, height } = image;
            pen.drawImage(source, x, y, width, height, pictures[i].x, 0, width, height);
        });
    return { across, height, draw, pictures };
}

function stripOf(kind, names, { across, height, draw, pictures }) {
    const strip = drawToRead(across, height, draw);
    const pen = strip.getContext("2d");
    if (kind in TOUCH_UPS) pictures.forEach((place, i) => place && TOUCH_UPS[kind](pen, place, names[i]));
    return strip;
}

/**
 * The same as a PNG, for the menu's rows: `{ png, pictures }`, with `again` "monsters" when some of them can come once the
 * game has loaded its monsters, and only that when all can. Fails only when the graphics card didn't hand the strip over,
 * which the server asks for once more.
 */
export async function getGamePictures(kind, names) {
    try {
        const laid = layOut(kind, names);
        const late = kind === "mob" && names.some(isMonsterLate) ? MONSTERS_LATE : null;
        if (!laid?.draw) return laid ?? late; // none, or a background, which is a file
        const { across, height, draw, pictures } = laid;
        const png =
            kind in TOUCH_UPS
                ? stripOf(kind, names, laid).toDataURL("image/png")
                : await drawToPng(across, height, draw);
        return { png, pictures, ...late };
    } catch (error) {
        // A disposed image, a font not loaded the way it was, or a tainted canvas (Steam's file:// page, if it ever
        // taints one): no pictures.
        return noPicture(error);
    }
}
