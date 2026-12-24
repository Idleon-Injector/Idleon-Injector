/**
 * General pages: tasks, achievements, merit shop, cards, upgrade vault, bubba, event shop, masterclasses, attire rack,
 * wardrobe.
 */
import { importRepo } from "../../known-bugs/index.mjs";
import { everyLoadoutsItems, wardrobeComputed } from "../../wardrobe-fixture.mjs";
import { fakeName, h, level, list, upgradeDefs, upgradeLevels } from "./helpers.mjs";
import { MAPS, MONSTERS, PLAYERS } from "./shared.mjs";
import { PREMIUM_HATS } from "./world-3-game.mjs";
import {
    BAGS,
    BALLOT,
    BUBBA_GIFTS,
    BUBBA_SMOKE,
    BUBBA_TRAITS,
    BUBBA_UPGRADES,
    CHESTS,
    EVENT_SHOP,
    MERITOCRACY,
    UPGRADE_VAULT,
} from "./account-game.mjs";

const { wardrobePresets } = await importRepo("src/cheats/helpers/wardrobe/presets.js");

const WORLDS = 7;
const TASKS = 8;
const MERITS = 6;
const ACHIEVEMENTS = 70;
// The game's 14 card regions, each known by its first card picture's letter (CardsA0 ... CardsY0).
const CARD_REGIONS = "ABCDEFGHIJKXZY";
const VAULT = 30;
const ARMORY = 70;

const vaultMax = (index) => 10 + (index % 5) * 10;
// Automation › Upgrade Vault: the first 24 upgrades unlocked (a vault total of 712 is past row 23's 680), each up to its
// max; a level costs more the further down the vault it is.
const VAULT_UNLOCKED = 24;
const vaultLevels = upgradeLevels(VAULT, 2).map((lv, i) => (i < VAULT_UNLOCKED ? Math.min(lv, vaultMax(i)) : 0));
const vaultBonus = (i) => 2 * vaultLevels[i];
const vaultCost = (i) => Math.round(250 * 1.8 ** i * (1 + vaultLevels[i] / 10));
// Account › Clickers › Automation › Bubba: costs climb by upgrade, the last few unlock with more meat made.
const bubbaCost = (i) => Math.round(40 * 1.6 ** i);
const bubbaUnlock = (i) => (i < 22 ? 0 : 10 ** (i - 16));

// Ballot & Meritocracy: the Ballot menu, whose field 36 is this week's winner.
const BALLOT_MENU = { _GenINFO: Object.assign([], { 36: 2 }) };
const ballotMenu = () => BALLOT_MENU;
// The player actor: its field 58 is the furthest world the character in play reached.
const player = (name) => (name === "ActorEvents_201" ? { _GenINFO: list(59, () => 8) } : null);

// Attire Rack: outfits (EquipmentGown1..), their stats and bonuses, and the attire slot (row 0, slot 15).
const OUTFITS = 9;
const outfit = (i) =>
    h({
        displayName: `${fakeName(i + 50)}_Robe`,
        Type: "PREMIUM_GOWN",
        typeGen: "aGown",
        Class: "ALL",
        lvReqToEquip: 1,
        Upgrade_Slots_Left: 0,
        STR: i % 3 === 0 ? 0 : i + 2,
        AGI: i % 2 ? 3 : 0,
        WIS: i % 4 === 1 ? 5 : 0,
        LUK: 0,
        Weapon_Power: i % 5 === 4 ? 2 : 0,
        Defence: i % 3 === 0 ? 4 : 0,
        UQ1txt: i % 2 ? "%_DROP_RATE" : "%_ALL_STATS",
        UQ1val: i + 1,
        UQ2txt: i % 3 === 2 ? "%_CLASS_EXP" : "0",
        UQ2val: i % 3 === 2 ? 4 : 0,
    });
const attireSlot = (item) => ({
    EquipmentOrder: [
        [...list(15, (i) => (i < 5 ? `SetPiece${i}` : "Blank")), item],
        list(8, () => "Blank"),
        list(16, () => "Blank"),
    ],
    EquipmentQuantity: [
        [...list(15, (i) => (i < 5 ? 1 : 0)), item === "Blank" ? 0 : 1],
        list(8, () => 0),
        list(16, () => 0),
    ],
    EquipmentMap: [list(16, () => h({})), list(8, () => h({})), list(16, () => h({}))],
});
const WORN = ["EquipmentGown3", "Blank", "EquipmentGown0"];

// Wardrobe: the loadout items (scripts/wardrobe-fixture.mjs), the town stones of world 7, the cards worn and the obol
// slots. Food row 2 is in world-3.mjs, beside the rest of EquipmentOrder.
const WORN_CARDS = [MONSTERS[0], MONSTERS[3], "B", "B", "B", "B", "B", "B"];
const stone = (displayName, Effect) => h({ displayName, typeGen: "dStone", Trigger: 1, Effect });
// One function for every build of the data, so two builds compare equal.
const statCaches = () => ({ _GenINFO: { 45: h({}) } });
const obolStats = () => ({ _ScrollCircleINFO: { 43: ["Weapon_Power", "STR"].map((stat) => [stat, 0, 0, 0]) } });
const wardrobePlayer = () => ({ CardEquip: WORN_CARDS.slice(), CardPreset: [WORN_CARDS.slice()], CSetEq: h({}) });

// Storage: the bags each character used (the gem shop's and the anniversary one are everyone's) and the chests, as
// { ID: slots }, and slots with a few items in the first ones.
const usedSlots = (items, count, more = []) =>
    h(Object.fromEntries(items.filter(([, id], i) => i < count || more.includes(id)).map(([, id, , n]) => [id, n])));
const bagsUsed = (seed) => usedSlots(BAGS, [6, 4, 2][seed] ?? 1, [20, 21]);
const slots = (length, open, filled) => [
    list(length, (i) => (i < filled ? `item${i}` : i < open ? "Blank" : "LockedInvSpace")),
    list(length, (i) => (i < filled ? 10 * (i + 1) : 0)),
    list(length, () => h({})),
];
const sizeOf = (base, used) => Object.values(used.h).reduce((sum, n) => sum + n, base);
const inventory = (seed) => {
    const used = bagsUsed(seed);
    const [InventoryOrder, ItemQuantity, ItemMap] = slots(112, sizeOf(16, used), 12);
    return { InvBagsUsed: used, InventoryOrder, ItemQuantity, ItemMap };
};
// The chest as a grown account has it: full stacks in the first slots, the last ones not opened yet.
const FULL_STACK = 1050000000;
const chest = () => {
    const [ChestOrder, , ChestMap] = slots(72, 60, 20);
    const ChestQuantity = ChestOrder.map((item, i) => (i < 10 ? FULL_STACK : item.startsWith("item") ? 10 * i : 0));
    return { ChestOrder, ChestQuantity, ChestMap, ChestSlotsOwned: 60 };
};
const storageItem =
    (type) =>
    ([item, ID, displayName, n]) => [item, h({ displayName, ID, Type: type, lvReqToCraft: String(n) })];

const built = (map, i) => [i + 1, i, 2, 40 * i, 12, 3, 0, 0, -1, -1, i % 3, 222211111, i % 2];

// Automation › Shops: nine town shops (two in W1 and W2, one in each later world) selling the shared items.
const SHOP_MAPS = [1, 2, 51, 52, 101, 151, 201, 251, 301];
const shopItems = (shop) =>
    list(4 + (shop % 3), (i) => (i === 3 ? PREMIUM_HATS[shop][0] : `item${(shop * 3 + i) % 30}`));

// Automation › Gem shop: the shop's list (3 tabs x 6 pages x 8 rows, Blank where nothing sells) with its daily and
// weekly rows as the game has them (MTXinfo, web game of 2026-11): name, tab, page, row, icon, cost, counter, max,
// item qty, cost step.
const GEM_ROWS = [
    ["2_HOUR_LANTERN", 0, 0, 0, "Quest90", 160, 0, 8, 1, 0],
    ["OPAL", 0, 0, 5, "GemP43", 250, 5, 60, 0, 0],
    ["BOTTLED_WIND", 0, 1, 0, "Quest72", 240, 128, 4, 1, 0],
    ["GAMING_FERTILIZER", 0, 1, 1, "Quest73", 290, 132, 2, 1, 0],
    ["SAND_OF_TIME", 0, 1, 2, "GemP30", 110, 138, 6, 1, 0],
    ["COMPOST_BAG", 0, 1, 3, "Quest81", 295, 150, 2, 1, 0],
    ["SUMMONER_STONE", 0, 1, 4, "Quest82", 95, 151, 9, 1, 0],
    ["STAMINA_BATTERY", 0, 1, 5, "Quest108", 595, 13, 1, 1, 0],
    ["JUST_ONE,_PLEASE", 1, 0, 0, "Timecandy1", 40, 47, 4, 1, 0],
    ["BABY'S_FIRST_LOLLY", 1, 0, 1, "Timecandy2", 80, 48, 4, 1, 0],
    ["KID_IN_A_CANDY_STORE", 1, 0, 2, "Timecandy3", 150, 49, 4, 1, 0],
    ["ABSOLUTE_SUGAR_MANIAC", 1, 0, 3, "Timecandy4", 270, 50, 4, 1, 0],
    ["MIRACLE_CHEST", 2, 3, 0, "GemP20", 275, 127, 10, 0, 0],
    ["PRISTINE_CHARM", 2, 4, 1, "GemP28", 790, 136, 2, 0, 0],
    ["LIFE_REFILL", 2, 4, 5, "GemP32", 60, 140, 15, 0, 9],
    ["REGULAR_TALENT_RESET", 1, 2, 2, "ResetCompleted", 200, 73, 10, 1, 0],
    ["STAR_TALENT_RESET", 1, 2, 3, "ResetCompletedS", 300, 74, 3, 1, 0],
    ["PANDORAS_OFFICE_BOX", 1, 2, 5, "ResetBox", 250, 76, 1, 1, 0],
    ["CONSOLE_CHIP", 2, 2, 2, "GemQ12", 385, 121, 7, 0, 0],
    ["MAINFRAME_JEWEL", 2, 2, 3, "GemQ13", 450, 122, 2, 0, 0],
    ["ANCIENT_ARTIFACT", 2, 3, 3, "GemP26", 690, 134, 2, 0, 0],
];
const gemShopList = () => {
    const pages = list(3, () =>
        list(6, () => list(8, () => ["Blank", "NAME_OF_ITEM", "desc", "250", "3", "100000", "1", "0"]))
    );
    for (const [name, tab, page, row, icon, cost, counter, max, qty, step] of GEM_ROWS)
        pages[tab][page][row] = [icon, name, "desc", cost, counter, max, qty, step].map(String);
    return pages;
};

// Grimoire › Automation: each upgrade's next level costs more bones the later it comes.
const grimoireCost = (i) => Math.round(10 * 1.6 ** i);

// The game's own lines for the Grimoire's upgrades (GrimoireUpg[9]), in order.
const GRIMOIRE_TEXTS = [
    "+{_Base_Damage_in_Wraith_Form",
    "+{_Base_Accuracy_in_Wraith_Form",
    "+{_Base_Defence_in_Wraith_Form",
    "+{_Base_HP_in_Wraith_Form",
    "Unlocks_Ribbons_for_Meals,_found_at_Le_Menu_in_W4",
    "Get_+1_Daily_Ribbon,_+{%_chance_for_rare_quality",
    "+{_Base_Damage_in_Wraith_Form",
    "+{%_Accuracy,_Defence,_and_HP_in_Wraith_Form",
    "+{%_Total_Damage_in_Wraith_Form",
    "+{_Max_LV_for_5th_column_Land_Rank_upgrades",
    "+{%_Crit_Chance_in_Wraith_Form",
    "+{_Opals_to_give_to_your_Villagers_in_World_5",
    "+{_Base_Accuracy_in_Wraith_Form",
    "+{%_Wraith_DMG_per_KO!_Target:$",
    "}x_higher_Crop_Evo_chance",
    "+{_Base_Defence_in_Wraith_Form",
    "+{_Base_Damage_in_Wraith_Form",
    "}x_higher_bonuses_from_the_Tome",
    "+{%_Wraith_DMG_per_POW_10_Femurs_owned",
    "+{_Base_HP_in_Wraith_Form",
    "+{%_Crit_DMG_in_Wraith_Form",
    "+{%_Wraith_DMG_per_elim!_Target:$",
    "}x_higher_bonuses_from_the_Crop_Scientist",
    "+{%_Extra_Bones",
    "+{%_Class_EXP_bonus_for_all_characters,_always!",
    "+{_Base_Accuracy_in_Wraith_Form",
    "+{_Max_LV_for_all_Meals._Go_max_them!",
    "+{%_Wraith_DEF_per_POW_10_Ribcages_owned",
    "+{%_Total_Damage_in_Wraith_Form",
    "}x_Villager_EXP_gain_in_World_5",
];

export default () => ({
    gga: {
        ShopStock: SHOP_MAPS.map((_, shop) => shopItems(shop).map((_, i) => (i === 1 ? 0 : (shop + 1) * (i + 2) * 25))),
        // Gem shop (its counts, GemItemsPurchased, are world-3.mjs's): W3 and W4 are reached (tab 0, tab 2 pages 2-3), W5 not.
        GemsOwned: 12450,
        KillsLeft2Advance: { 100: [0, 0], 150: [0, 0] },
        ItemDefinitionsGET: h({
            ...Object.fromEntries([...BAGS.map(storageItem("INVENTORY_")), ...CHESTS.map(storageItem("STORAGE_"))]),
            ...Object.fromEntries(
                Object.entries(everyLoadoutsItems(wardrobePresets)).filter(([id]) => !id.startsWith("EquipmentGown"))
            ),
            ...Object.fromEntries(list(OUTFITS + 1, (i) => [`EquipmentGown${i}`, outfit(i)])),
            ...Object.fromEntries(
                list(9, (i) => [
                    [`StoneW${i + 1}`, stone(`Weapon_Upgrade|Stone_${i + 1}`, "Weapon_Power,9.Main_Stat,9")],
                    [`StoneA${i + 1}`, stone(`Armor_Upgrade|Stone_${i + 1}`, "Defence,16.Main_Stat,9")],
                    [`StoneT${i + 1}`, stone(`Tool_Upgrade|Stone_${i + 1}`, "Weapon_Power,9.Main_Stat,9")],
                ]).flat()
            ),
            ...Object.fromEntries(
                ["STR", "AGI", "WIS", "LUK"].map((stat) => [`StonePrem${stat}`, stone("Premium_Stone", "Main_Stat,3")])
            ),
        }),
        PlayerDATABASE: h(
            Object.fromEntries(
                PLAYERS.map((name, i) => [
                    name,
                    h({ ...attireSlot(WORN[i] ?? "Blank"), ...wardrobePlayer(), ...inventory(i) }),
                ])
            )
        ),
        ...inventory(0),
        InventorySlotsOwned: sizeOf(16, bagsUsed(0)),
        ...chest(),
        InvStorageUsed: usedSlots(CHESTS, 12),
        // The live copy of the character in play (world-3.mjs sets its EquipmentOrder).
        EquipmentQuantity: [...attireSlot(WORN[0]).EquipmentQuantity.slice(0, 2), [25000, 800, ...list(14, () => 0)]],
        EquipmentMap: attireSlot(WORN[0]).EquipmentMap,
        CardPreset: [WORN_CARDS.slice()],
        FoodSlotsOwned: 4,
        // The character in play's coins (the Upgrade Vault's currency).
        Money: 48250000,
        CurrentMap: 0,
        ObolEquippedOrder: [
            ["ObolBronzePop", "Blank", "Blank", "ObolLockedSparkle"],
            ["Blank", "Blank", "ObolLockedHexagon", "ObolLockedSparkle"],
        ],
        ObolEquippedMap: [list(4, () => h({})), list(4, () => h({}))],
        // The game's stat caches, ready once Cards was opened.
        // Ballot & Meritocracy: the Ballot menu (25) holds this week's winner in field 36, the player (3) its worlds.
        PixelHelperActor: Object.assign(
            list(7, (i) => (i % 6 ? {} : { behaviors: { getBehavior: i ? statCaches : obolStats } })),
            { 3: { behaviors: { getBehavior: player } }, 25: { behaviors: { getBehavior: ballotMenu } } }
        ),
        // [0] progress and [1] stages done per world's tasks, [2] merit shop purchases per world.
        Tasks: [
            list(WORLDS, (w) => list(TASKS, (i) => (i + 1) * (w + 2) * 15)),
            list(WORLDS, (w) => list(TASKS, (i) => (i + w) % 4)),
            list(WORLDS, (w) => list(MERITS, (i) => level(i + w, 5))),
        ],
        // -1: complete, otherwise progress.
        AchieveReg: list(WORLDS * ACHIEVEMENTS, (i) => (i % 3 === 0 ? -1 : (i * 7) % 40)),
        Cards: [
            h(Object.fromEntries(MONSTERS.slice(0, 26).map((id, i) => [id, i % 6 === 5 ? 0 : (i + 1) * 37]))),
            [],
            WORN_CARDS.slice(),
            h({}),
        ],
        UpgVault: [...vaultLevels],
        // Bubba: [0] run values, [1] upgrades, [2] free upgrade levels, [3] traits, [4] dice, [5] smoked meats.
        Bubba: [
            list(20, (i) => (i < 2 ? 12500 * (i + 1) : i === 6 || i === 15 ? 2 : i % 4)),
            list(28, (i) => i % 6),
            list(28, (i) => (i % 5 === 0 ? 1 : 0)),
            [30, 12, 0, 45, 7, 120],
            [3, 18, 0, 0, 7, 11, 0, 20],
            [100, 40, 0, 6, 2],
        ],
        // Masterclasses: Grimoire, Tesseract (Arcane), Compass, Royal Guard.
        Grimoire: upgradeLevels(30, 1),
        Arcane: upgradeLevels(30, 3),
        Compass: { 0: upgradeLevels(40, 4) },
        // [0] royal statues, [1] resources, [2] armory, [4] node collected, [5] node grades,
        // [6..13] units (types, maps) per world, [23] Lil Orblet shop.
        RoyalG: {
            0: [3, 1, 0, 7, 2, 0, 5],
            1: list(40, (i) => (i * 1777) % 25000),
            2: upgradeLevels(ARMORY, 1),
            4: list(80, (i) => (i % 4 === 0 ? -1 : (i * 97) % 600)),
            5: list(80, (i) => i % 4),
            6: [4, 4, 5],
            7: [1, 1, 2],
            8: [4, 6],
            9: [51, 52],
            10: [4],
            11: [101],
            12: [],
            13: [],
            23: upgradeLevels(20, 2),
        },
        // Per map: a built outpost (13 values), [kills toward one] or nothing.
        RoyalMaps: list(350, (map) =>
            !MAPS.includes(map) ? [] : map % 50 === 1 || map % 50 === 2 ? built(map, map % 50) : [map * 11]
        ),
        MapBon: list(350, (map) => (MAPS.includes(map) ? [map * 1000, map * 500, map % 3 ? 0 : 10000000] : [])),
        CustomMaps: h({ RG_KillReq: h({ 2: 900 }) }),
        // TotStatMAP: the stat cache the Attire Rack empties after an attire change.
        DNSM: h({ ArcMultBon: [75], TotStatMAP: h({}), TotalStatsETCmap: h({}), BoxRewards: h({ OneSlot: 0.5 }) }),
        // 330-333: Grimoire bones (femur, ribcage, cranium, bovinae).
        // 317: opals bought from the gem shop today.
        // 453: Meritocracy's bonus this week.
        OptionsListAccount: { 311: "_bcf", 317: 1, 330: 48200, 331: 9100, 332: 650, 333: 0, 453: 4 },
        // Daily Gifts: [1][3] days claimed and [1][4] this week, [2] its claimed days, [3] unopened boxes, [6] the gift
        // codes used (the first).
        DailyGifts: [list(8, () => 0), [0, 0, 0, 12, 20436], [1, 1, 0, 0, 0, 0, 0], [], [], [0], [1, 0, 0, 0, 0]],
        CustomLists: {
            h: {
                PlayerCapacities: [BAGS, CHESTS].map((items) => items.map(([item, id]) => [String(id), "1", item])),
                ShopNames: SHOP_MAPS.map((_, shop) => shopItems(shop)),
                MTXinfo: gemShopList(),
                ShopLocations: SHOP_MAPS.map(String),
                // Per world: [name, what it asks ({ the stage's target, } its name), names, ..., stage targets from [5] on].
                TaskDescriptions: list(WORLDS, (w) =>
                    list(TASKS, (i) => [
                        `${fakeName(i + w)}_Task`,
                        i % 4 === 3 ? "Collect_{_}s_while_away." : "Do_the_thing_{_times._Easy_enough!",
                        i % 4 === 3 ? "Leaf|Stick|Rock|Log" : "Blank420q",
                        "5",
                        "1|0|Well_done",
                        // Ten stages, as every task of the game has but one.
                        ..."10,100,1000,5000,10000,20000,50000,100000,200000,500000".split(","),
                    ])
                ),
                // Per world: [description, its second line, ..., [5] max purchases, cost, .., .., turns, picture, per
                // purchase]; the last row is one the game doesn't sell yet.
                TaskShopDesc: list(WORLDS, (w) => [
                    ...list(MERITS, (i) => [
                        `+{%_${fakeName(i + w)}`,
                        "for_all_characters._So_handy!",
                        ..."0,0,0,5,1,bonusGiven,BonusPerLv,Blank420q,TaskSa1,2".split(","),
                    ]),
                    "IDK_YET,Descline2,1,3,6,5,cost,bonusGiven,BonusPerLv,Blank420q,Blank,0".split(","),
                ]),
                // Per world, 70 a world: [name, needed, what it asks, what it gives]. Every fifth takes 50.
                RegAchieves: list(WORLDS * ACHIEVEMENTS, (i) =>
                    i % ACHIEVEMENTS >= 20
                        ? ["FILLERZZZ_ACH", "20", "-", "*STEAM_EXCLUSIVE_&*30_gems"]
                        : [
                              `${fakeName(i)}_Hunter`,
                              i % 5 === 1 ? "50" : "1",
                              i % 7 === 3 ? "SECRET_ACHIEVEMENT_-----_Do_the_thing..." : "Do_the_thing_well.",
                              i % 2 ? "{5%_Mining_EXP_&for_all_characters" : "*STEAM_EXCLUSIVE_&*2_'1hr_time_candy'",
                          ]
                ),
                // The order each world shows them in, ended by a 70 that stands for nothing; World 7 has none yet.
                AchieveOrderingz: list(WORLDS - 1, () => list(ACHIEVEMENTS + 1, (i) => (i < 2 ? 1 - i : i))),
                // Per region: [monster, ?, base cards needed].
                CardStuff: list(CARD_REGIONS.length, (r) =>
                    list(2, (i) => [
                        MONSTERS[r * 2 + i] ?? "Blank",
                        CARD_REGIONS[r] + i,
                        String(5 + r * 3),
                        i ? "+{%_Total_HP" : "+{_Base_WIS",
                        "2",
                    ])
                ),
                // Wardrobe: gear and tool kinds, the crafted items, card set bonuses and obol slot shapes.
                EquiptypeGens: [
                    ["aHelmet", "aShirt", "aPants", "aShoes", "aPendant", "aRing"],
                    ["aPick", "aHatchet", "aFishingRod", "aBugNet", "aTrap", "aSkull"],
                ],
                ItemToCraftNAME: [["EquipmentShirts36", "EquipmentPants27"]],
                ItemToCraftEXP: [[120, 0]],
                CardSets: list(CARD_REGIONS.length, (r) => [`{%_${fakeName(r + 9)}_Set`, "6"]),
                ObolShapes: ["Circle", "Square", "Hexagon", "Sparkle"],
                ObolXYcoords: [list(4, (i) => [0, 0, String(i)]), list(4, (i) => [0, 0, String(i)])],
                // The vault's own upgrades (account-game.mjs): names, maxes and lines.
                UpgradeVault: UPGRADE_VAULT,
                // Bubba's upgrades keep the fake names and maxes its automation's tests know, with the game's own lines.
                BubbaUpg: upgradeDefs(28, 5).map((row, i) => [...row, BUBBA_UPGRADES[i][7]]),
                // Grimoire: each upgrade's bone [3], the total level that unlocks it [6] and the game's line [9].
                GrimoireUpg: upgradeDefs(30, 1).map((row, i) => [
                    ...row.slice(0, 3),
                    String(Math.floor(i / 8)),
                    row[4],
                    row[5],
                    String(i * 40),
                    "0",
                    "0",
                    GRIMOIRE_TEXTS[i],
                ]),
                ArcaneUpg: upgradeDefs(30, 3),
                CompassUpg: upgradeDefs(40, 4),
                ArmoryUpg: upgradeDefs(ARMORY, 1),
                OrbletMarket: upgradeDefs(20, 2, 3),
                // [x, y, base amount, resource type] per node, 20 per world.
                RoyalResources: list(80, (i) => [
                    String(100 + i * 10),
                    String(200 + (i % 7) * 15),
                    String(50 + i),
                    String(i % 10),
                ]),
                // The gift codes the gift menu takes (game version 145): [code, what it gives].
                GiftCodes: [
                    ["DOGGIEFTW", "10_Event_PTS_&_5_Arcade_Cosmic_Balls_&_2_Arcade_Omega_Balls"],
                    ["DIGDUGWOW", "5_Mining_Gifts"],
                    ["IREADGOOD", "5_Mining_Gifts"],
                    ["GRIFFYBIT", "5_Mining_Gifts_&_300_Gems_&_10_Event_PTS"],
                    ["QPZRYUIOG", "Hey_code_digger_lets_keep_these_codes_between_us_aight_homie"],
                ],
                // Event shop: "name@effect", cost, pairs.
                NinjaInfo: { 38: BALLOT, 39: EVENT_SHOP, 41: MERITOCRACY },
                Research: {
                    40: list(7, (i) => `${fakeName(i)}_Statue`),
                    43: list(ARMORY, (i) => i),
                },
                Spelunky: { 34: BUBBA_SMOKE, 36: BUBBA_TRAITS, 39: BUBBA_GIFTS },
            },
        },
    },
    computed: {
        // Daily Gifts: a Wednesday, in the week that started on Sunday, day 20436.
        _customBlock_DailyGifts: { Calendar_CurrentDay: 20439, Calendar_RootDay: 20436 },
        _customBlock_Summoning: {
            VotingBonuszMulti: 1.25,
            MeritocBonuszMulti: 0.25,
            VaultUpgMaxLV: vaultMax,
            VaultUpgCost: vaultCost,
            VaultUpgUNLOCKED: VAULT_UNLOCKED,
            VaultUpgTotal: 712,
            VaultUpgBonus: vaultBonus,
            GrimoireUpgUNLOCKED: 24,
            GrimoireUpgCost: grimoireCost,
        },
        _customBlock_Bubbastuff: {
            BubbaUnlocked: 1,
            DoWeNeedToSelectGift: 0,
            UpgCost: bubbaCost,
            MeatProdREQ: bubbaUnlock,
        },
        // The most of one kind a character carries in a slot.
        _customBlock_MaxCapacity: { MATERIAL: FULL_STACK },
        ...wardrobeComputed(),
    },
    cheatStates: { wide: { attire: true } },
});
