/**
 * World 3: construction (buildings, cogs), printer, refinery, salt lick, atom collider, hat rack, armor smithy,
 * worship, prayers, death note, library, equinox. Traps live on the characters (shared.mjs).
 */
import { h, level, list } from "./helpers.mjs";
import { ITEMS, MONSTERS, PLAYERS } from "./shared.mjs";
import {
    ATOMS,
    DREAM_CHALLENGES,
    DREAM_UPGRADES,
    NOT_LIBRARY_BOOKS,
    PREMIUM_HATS,
    PRAYERS,
    SALT_LICKS,
    SET_BONUSES,
    SET_KEYS,
    TALENT_TEXTS,
    TOWERS,
    TALENT_NAMES,
    TALENT_ORDER,
} from "./world-3-game.mjs";

const BUILDINGS = TOWERS.length;
const COG_SLOTS = 252;
const TALENTS = TALENT_NAMES.length;
const CLOUDS = 10;
const atomMax = (i) => 20 + (i % 3) * 10;
const ITEM_IDS = Object.keys(ITEMS).filter((id) => id.startsWith("item"));
const HATS = PREMIUM_HATS.map(([id]) => id);
const SETS = SET_KEYS;
const towerMax = (i) => Number(TOWERS[i][8]);

/** A cog name, as the game makes them: tiny cogs "CogSm<type><tier>", the rest "Cog<kind><reach or shape>". */
const BOARD_COGS = [
    "Cog0A00",
    "Cog1ad",
    "Cog2B3",
    "Cog3cr",
    "Cog2ro",
    "CogCry2",
    "Cog1A1",
    "Cog3up",
    "CogY",
    "Cog0di",
    "Cog1B2",
];
const REACHES = { ad: "adjacent", di: "diagonal", ro: "row", cr: "corners", up: "up" };
const cog = (slot) => {
    if (slot >= 228) return slot % 3 === 0 ? "Blank" : `CogSm${"_ab"[slot % 3]}${slot % 6}`;
    if (slot >= 96 && slot < 108) return slot % 4 === 0 ? `Player_Lumi_${["Main", "Alt", "Third"][slot % 3]}` : "Blank";
    return slot % 5 === 0 ? "Blank" : BOARD_COGS[slot % BOARD_COGS.length];
};
const cogStats = (slot) => {
    const name = cog(slot);
    if (name === "Blank") return h({});
    if (name.startsWith("Player_")) return h({ a: 1200, b: 340, c: 96 });
    const reach = name === "CogY" ? "around" : (REACHES[name.slice(4)] ?? (name === "CogCry2" ? "row" : null));
    return h({
        a: 10 + (slot % 30),
        ...(slot % 3 ? {} : { d: 25 }),
        ...(reach ? { h: reach, e: 15 + (slot % 20) } : {}),
    });
};
// The game's name for a cog (RunCodeOfType), enough of it for the board above.
const cogName = (id) =>
    ({
        Cog0A00: "Nooby_Cog",
        Cog1ad: "Decent_Adjay_Cog",
        Cog2B3: "Superb_Quad_Cog",
        Cog3cr: "Ulti_Omni_Cog",
        Cog2ro: "Superb_Rowow_Cog",
        CogCry0: "Topaz_Cog",
        CogCry1: "Ruby_Cog",
        CogCry2: "Amethyst_Cog",
        CogCry3: "Garnet_Cog",
        CogCry4: "Emerald_Cog",
        CogCry5: "Bluegem_Cog",
        Cog1A1: "Decent_Average_Cog",
        Cog3up: "Ulti_Uppy_Cog",
        CogY: "Yang_Cog",
        Cog0di: "Nooby_Diggle_Cog",
        Cog1B2: "Decent_Trips_Cog",
    })[id] ?? id;

const talentLevel = (id) => (id % 9 === 4 ? 0 : (id * 7) % 100);
const talentMax = (id) => (id % 13 === 0 ? -1 : 100 + (id % 3) * 50);

// Automation › Talents: what each talent page (four classes of a path and an empty one, then Special) has left at those
// levels; what is spent since comes off.
const POINTS_LEFT = [12, 40, 0, 0, 0, 430];
const talentsOf = (classId) => TALENT_ORDER.slice(15 * (classId - 1), 15 * classId).map(Number);
// The game's own answers for the classes the characters have (shared.mjs).
const CLASS_PATHS = {
    6: [6],
    7: [6, 7],
    10: [6, 7, 8, 10],
    12: [6, 7, 9, 12],
    14: [6, 7, 8, 10, 14],
    16: [6, 7, 9, 12, 16],
    25: [18, 19, 21, 25],
    29: [18, 19, 21, 25, 29],
    34: [30, 31, 32, 34],
    36: [30, 31, 33, 36],
    40: [30, 31, 33, 36, 40],
};
const spentAtFirst = (ids) => ids.reduce((sum, id) => sum + talentLevel(id), 0);
const talentPoints = (spent) => {
    const classes = CLASS_PATHS[spent[4] > 0 ? 14 : 7];
    const first = classes.map((classId) => spentAtFirst(talentsOf(classId)));
    first[5] = spentAtFirst(list(65, (i) => 615 + i));
    return POINTS_LEFT.map((left, i) => left + (first[i] ?? 0) - spent[i]);
};

// Shared by every fakeGameData() call, so two calls compare equal.
const computed = {
    _customBlock_ReturnClasses: CLASS_PATHS,
    _customBlock_TotalTalentPoints: talentPoints,
    _customBlock_WorkbenchStuff: {
        maxBookLv: 150,
        ExtraMaxLvAtom: (baseMax, i) => (i % 4 === 0 ? 10 : 0),
        // Construction › Automation: what a level needs and costs, and the build slots (the first two gilded, x3).
        TowerBuildReq: (b) => 1000 + 250 * b,
        TowerSaltCost: (b) => 40 * (b + 1),
        TowerBuildSlots: 8,
        TotalGildedSlots: 2,
        TotalGildedBoostio: 3,
    },
    // The 8th build slot feeds the Menagerie jelly.
    _customBlock_MenagerieStuff: { SideJellyUnlocked: 1 },
    _customBlock_SkillStats: { WorshipChargeMax: 520 },
    // Cogs only: other pages ask it other things, and get the fake game's 0.
    _customBlock_RunCodeOfType: new Proxy(
        {},
        { get: (_, id) => (/^Cog/.test(String(id)) ? cogName(String(id)) : undefined) }
    ),
    _customBlock_AtomCollider: { AtomMaxLv: atomMax },
    // Refinery: a bar's cap by rank (the game's RANDOlist[18], 1M from rank 22).
    _customBlock_Refinery: {
        PowerCAP: (rank) =>
            Math.max(25, [50, 50, 200, 800, 3000, 8000, 14000, 20000, 30000, 40000, 50000][rank] ?? 1e6),
    },
    _customBlock_Dreamstuff: {
        BarFillReq: 10000,
        BarFillRate: 35,
        UpgUnlocked: DREAM_UPGRADES.length - 2,
        UpgMaxLV: (i) => [5, 10, 25, 50, 100][(i + 3) % 5],
    },
};

// The construction menu's behavior: [3] its tab, [12][0] build rate per hour, [17] no building selected.
const constructionMenu = () => ({ _GenINFO: { 3: 0, 12: [420], 17: -1 } });

export default () => ({
    gga: {
        // [i] building level, [i + 27] the level it builds toward (one ahead: built, waiting for salt), [54..61] the
        // build slots, [62..65] cog crafting, [66 + i] build progress.
        TowerInfo: [
            ...list(BUILDINGS, (i) => (i === 0 ? 3 : level(i, towerMax(i)))),
            ...list(BUILDINGS, (i) => (i === 0 ? 3 : level(i, towerMax(i))) + (i === 6 || i === 12 ? 1 : 0)),
            ...[1, 8, 20, 11, 16, -1, -1, -1],
            0,
            0,
            0,
            0,
            ...list(BUILDINGS, (i) => (i * 370) % 1600),
        ],
        // 0 locked, positive charging, -11 or lower unlocked.
        // The first 60 board slots and a few side slots (96, 100, ...: tiny cogs) unlocked, then some charging.
        FlagUnlock: list(120, (i) => (i < 60 || (i >= 96 && i % 4 === 0) ? -11 : i < 70 ? 1000 * (i - 59) : 0)),
        FlagsPlaced: [61, 64, -1, -1],
        CogOrder: list(COG_SLOTS, cog),
        CogMap: list(COG_SLOTS, cogStats),
        // Per character: samples from [5 + 14c] and prints from [15 + 14c], as item, amount pairs.
        Printer: list(5 + 14 * PLAYERS.length, (i) => (i < 5 ? 0 : i % 2 ? ITEM_IDS[i % ITEM_IDS.length] : 1000 * i)),
        PrinterXtra: list(10 * PLAYERS.length, (i) => (i % 2 ? 500 * i : ITEM_IDS[(i + 3) % ITEM_IDS.length])),
        GemItemsPurchased: list(200, (i) => (i === 114 ? 2 : i % 4)),
        // [0][0] salts unlocked (the first five), [1]/[2] the 8 storage slots, [3..11] salts as [charge, rank]: Explosive
        // full, the rest part of the way (caps by rank: computed._customBlock_Refinery).
        Refinery: [
            [5, 0, 0, 0],
            list(8, () => "Blank"),
            list(8, () => 0),
            [24000.6, 9],
            [20000, 7],
            [1250, 4],
            [610, 3],
            [12, 1],
            ...list(4, () => [0, 1]),
        ],
        SaltLick: SALT_LICKS.map((lick, i) => level(i, Number(lick[4]))),
        Atoms: ATOMS.map((_, i) => level(i, atomMax(i))),
        Spelunk: { 46: HATS.slice(0, 5) },
        Cards: { 1: HATS.slice(5, 8) },
        // Slot 15 is the attire slot (account.mjs, Attire Rack).
        EquipmentOrder: [
            ["SetPiece0", "SetPiece1", "SetPiece2", "SetPiece3", "item1", ...list(10, () => "Blank"), "EquipmentGown3"],
            ["SetPiece4", ...list(7, () => "Blank")],
            // Food (the Wardrobe page).
            ["FoodG2", "FoodHealth1", ...list(14, () => "Blank")],
        ],
        TotemInfo: [[42, 30, 18, 0, 55, 12, 0, 8]],
        PrayersUnlocked: PRAYERS.map((prayer, i) => (i % 6 === 5 ? 0 : Math.min(Number(prayer[9]), 1 + (i % 15)))),
        Ninja: { 105: list(6, (i) => i * 12) },
        SkillLevels: list(TALENTS, talentLevel),
        SkillLevelsMAX: list(TALENTS, talentMax),
        // The last character hasn't been played since the game got talents.
        PlayerDATABASE: h(
            Object.fromEntries(
                PLAYERS.slice(0, -1).map((name, seed) => [
                    name,
                    h({
                        SkillLevels: list(TALENTS, (id) => talentLevel(id + seed)),
                        SkillLevelsMAX: list(TALENTS, talentMax),
                    }),
                ])
            )
        ),
        // [0] bar fill, [2..] upgrade levels (the first also sets how many clouds show: three).
        Dream: [4200, 0, 3, ...DREAM_UPGRADES.slice(1).map((_, i) => level(i + 1, 5))],
        // Cloud progress, part of the way to what each needs; -1 is a cloud not active.
        WeeklyBoss: {
            h: Object.fromEntries(
                list(CLOUDS, (i) => [`d_${i}`, i < 6 ? Math.floor((Number(DREAM_CHALLENGES[i][1]) * i) / 5) : -1])
            ),
        },
        // [34] the game's busy flag, clear.
        // [670] Celestial Skulls and [671] the Crystal Skulls found toward the next (Death Note).
        OptionsListAccount: { 34: 0, 379: "0,COPPER_SET,GOLD_SET", 670: 3, 671: 2 },
        PixelHelperActor: { 8: { behaviors: { getBehavior: constructionMenu } } },
        CustomMaps: {
            h: {
                FishPools: h({}),
                MonsterDrops: h(
                    Object.fromEntries(
                        MONSTERS.map((id, i) => [
                            id,
                            [
                                ["COIN", 1, 1, "N/A"],
                                [ITEM_IDS[i % ITEM_IDS.length], 1, 1, "N/A"],
                            ],
                        ])
                    )
                ),
                // [main parts, extra parts, optional parts, [extra parts needed, needs one optional]]
                EquipmentSets: h(
                    Object.fromEntries(
                        SETS.map((key, i) => [
                            key,
                            [
                                list(3, (p) => `SetPiece${i * 3 + p}`),
                                [`SetPiece${(i + 4) % 12}`],
                                [],
                                [String(i % 2), "0", ...SET_BONUSES[key].slice(2)],
                            ],
                        ])
                    )
                ),
            },
        },
        DNSM: { h: { TalentDL2: [12, 40, 7, 0], PrayNonEq: 0 } },
        CustomLists: {
            h: {
                // [0] name, [1] description, [2] bonus per level, [4] salt, [5] second material, ..., [8] base max level.
                TowerInfo: TOWERS,
                FlagReqs: list(96, (i) => String(100 + i * 20)),
                // The spots each reach covers as [columns, rows] away (the game's own list, version 146).
                CogMatrices: [
                    [
                        [0, 1],
                        [0, -1],
                        [1, 0],
                        [-1, 0],
                    ],
                    [
                        [1, 1],
                        [1, -1],
                        [-1, -1],
                        [-1, 1],
                    ],
                    [
                        [-1, 0],
                        [-2, 0],
                        [-1, 1],
                        [-1, -1],
                        [-2, 1],
                        [-2, -1],
                    ],
                    [
                        [1, 0],
                        [2, 0],
                        [1, 1],
                        [1, -1],
                        [2, 1],
                        [2, -1],
                    ],
                    [
                        [0, -1],
                        [0, -2],
                        [-1, -1],
                        [1, -1],
                        [-1, -2],
                        [1, -2],
                    ],
                    [
                        [0, 1],
                        [0, 2],
                        [1, 1],
                        [-1, 1],
                        [1, 2],
                        [-1, 2],
                    ],
                    [[0, 0]],
                    [[0, 0]],
                    [
                        [2, 2],
                        [2, -2],
                        [-2, 2],
                        [-2, -2],
                    ],
                    [
                        [0, 1],
                        [0, -1],
                        [1, 0],
                        [-1, 0],
                    ],
                    [
                        [0, 1],
                        [0, -1],
                        [1, 0],
                        [-1, 0],
                        [1, 1],
                        [1, -1],
                        [-1, -1],
                        [-1, 1],
                        [0, 2],
                        [0, -2],
                        [2, 0],
                        [-2, 0],
                    ],
                ],
                NonAFKmonsters: [MONSTERS[29]],
                // [salt, bonus, ?, ?, max level]
                SaltLicks: SALT_LICKS,
                // [0..5] ingredients, [6..11] amounts, [12] the salt made.
                RefineryInfo: list(9, (i) => [...list(6, () => "Blank"), ...list(6, () => "0"), `Refinery${i + 1}`]),
                AtomInfo: ATOMS,
                // [name, bonus text, curse text, bonus per level, curse per level, ?, ?, wave, trial, max level]
                PrayerInfo: PRAYERS,
                // [x, y, trial monster]
                WorshipBASEinfos: list(8, (i) => ["0", "0", MONSTERS[i * 3]]),
                NinjaInfo: { 30: MONSTERS.slice(10, 16) },
                RANDOlist: {
                    9: ["1", "20", "40", "60", "80", "100", "125", "150"],
                    16: NOT_LIBRARY_BOOKS,
                    113: [...SETS],
                },
                // 15 talent slots per class page, then the special talents.
                TalentOrder: TALENT_ORDER,
                TalentIconNames: TALENT_NAMES,
                TalentDescriptions: TALENT_TEXTS.map((first) => [[first], ["0"]]),
                DreamUpg: DREAM_UPGRADES,
                // [challenge, progress needed, reward]
                DreamChallenge: DREAM_CHALLENGES,
            },
        },
    },
    computed,
});
