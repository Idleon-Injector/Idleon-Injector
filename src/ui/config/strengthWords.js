/**
 * What a cheat's strength reads as. A value like "(t) => t / 5" is said as what it does ("5× faster"), 1 is the game's
 * own ("Normal"), a price of 0 is "Free". A value that is real code can't be said as one number: it is "Boosted", with
 * a switch between it and the game's own; its code is only in Advanced › Raw settings.
 *
 * A row works with one plain number (`raw`): how many times stronger, or for a price 0 for free.
 *
 * A new cheat with settings adds them here, under its command (scripts/strength-words.test.mjs asks for it), or says in
 * LEFT_OUT why a setting has no row.
 */
import { FUNCTION_TYPES, generateFunctionString, isFunction, parseFunction } from "../utils/functionParser.js";
import { noCommas } from "../utils/numberFormat.js";

const { MULTIPLY, DIVIDE, FIXED, PASSTHROUGH, MAX } = FUNCTION_TYPES;
export const NORMAL = "(t) => t";

/*
 * The word list. The same thing is said the same way at every cheat.
 *
 *   What it reads as                      Meaning
 *   Normal                                the game's own, in every row
 *   Free / 4× cheaper                     "price"
 *   4× faster                             "speed" (the value is a rate), "faster" (the value is a time)
 *   4× shorter                            "shorter": a wait or a way
 *   4× lower                              "lower": what you need, what an enemy has
 *   4× slower                             "slower": an enemy's speed
 *   4×                                    "times": more of it. "odds": more often, for a 1 in N
 *   At least 200%                         "least", "least%", "least×": the game's own when that is more. "leastChance": the
 *                                         value is a part of 1, said in percent. 0 is the game's own.
 *   Boosted / Custom                      a value that is code; the line under it says "At least 22, or 2 more."
 *   a switch                              a value that is on or off, named for what on does
 *
 *   Names: "... prices" alone, the thing itself under "Prices"; "... odds" for any chance; "... needed" for what a level
 *   asks; "... a day"; XP, HP, Crit chance, Upgrades.
 */

/** Rows under one path: `[key, name, note?, meaning or value when on]`, where nothing means "times". */
const at = (base, groups) =>
    groups.map(([title, rows]) => [
        title,
        rows.map(([key, name, note = "", as = "times"]) => [
            `cheatConfig.${base}.${key}`,
            name,
            note,
            ...(typeof as === "string" ? [undefined, as] : [as]),
        ]),
    ]);

const G = "cheatConfig.w5.gaming.";
/** Groups and plain names, cheat by cheat, in the order a player reads them: `[key, name, note?, value when on?, meaning?]`. */
export const STRENGTH_WORDS = {
    "w5 gaming": [
        [
            "Garden",
            [
                [`${G}SproutCapacity`, "Sprout slots", "At least 22, or 2 more."],
                [`${G}SproutGrowthTime`, "Growing"],
                [`${G}SproutGrowthCHANCEperMUT`, "Growth per mutation"],
                [`${G}NewMutantChanceDEC`, "New mutant every time", "", 1],
                [`${G}SaveSprinkler`, "Water saved"],
            ],
        ],
        [
            "Gains",
            [
                [`${G}LogBookBitBonus`, "Log Book bits", "At least 20, or double."],
                [`${G}GamingExpPCT`, "Gaming XP"],
                [`${G}PaletteLuck`, "Palette luck"],
                [`${G}PaletteBonus`, "Palette bonuses"],
            ],
        ],
        [
            "Prices",
            [
                [`${G}FertilizerUpgCosts`, "Fertilizer"],
                [`${G}MutateUpgCosts`, "Mutations"],
                [`${G}ImportItemCOST`, "Imports"],
                [`${G}AcornShopCost`, "Acorn Shop"],
                [`${G}BoxCost`, "Boxes"],
            ],
        ],
        [
            "Snail",
            [
                [`${G}SnailStuff`, "Snail upgrades", "Always work, never reset."],
                [`${G}SnailMail`, "Snail Mail"],
            ],
        ],
        [
            "Rat King",
            [
                [`${G}RatBitMulti`, "Bits from crowns"],
                [`${G}RatCrownOdds`, "Crown odds"],
                [`${G}RatCurrencyGain`, "Rat money"],
                [`${G}RatShopBonuses`, "Rat Shop bonuses"],
                [`${G}RatShopCost`, "Rat Shop prices"],
            ],
        ],
    ],
    "w5 betternuggets": [["", [["cheatConfig.w5.betternuggets", "Nugget size", "1 is the game's own, 20 the most."]]]],
    "w1 forge": [
        [
            "",
            [
                ["cheatConfig.w1.forge.speed", "Bars"],
                ["cheatConfig.w1.forge.capacity", "Room for ore"],
            ],
        ],
    ],
    "w1 stampcost": [["", [["cheatConfig.w1.stampcost", "Upgrade prices"]]]],

    // Cheats area
    unban: [["", [["cheatConfig.unban", "Ban protection", "Can't stop every kind."]]]],
    ingameui: [["", [["cheatConfig.ingameUI", "Menu in the game"]]]],
    steamachieve: [["", [["cheatConfig.steamachieve", "Steam achievements"]]]],
    fpslimit: [["", [["cheatConfig.fpsLimit", "60 fps limit"]]]],
    chng: [["", [["cheatConfig.chng_enabled", "Allow this command", "Can break your save."]]]],
    "godlike respawn": at("godlike", [["", [["respawn", "Respawn", "1 second at most."]]]]),
    "minigame fishing": at("minigame.fishing", [["", [["skipWhale", "Skip the whale", "Off to farm the megalodon."]]]]),
    "minigame scratch": at("minigame.scratch", [
        ["", [["speed", "Card speed", "1 is the game's own, 20 the most.", "number"]]],
    ]),
    "wide autoloot": at("wide.autoloot", [
        [
            "",
            [
                ["itemstochest", "Items to the chest"],
                ["moneytochest", "Money to the chest"],
                ["materialfarm", "Leave monster materials", "They drop as in the game."],
                ["zenithfarm", "Leave Zenith drops", "They drop as in the game."],
                ["hidenotifications", "Hide loot messages"],
            ],
        ],
    ]),
    "wide plunderous": at("wide.plunderous", [["", [["allcharacters", "On every character"]]]]),
    "wide dungeonx20": at("wide.dungeonx20", [["", [["free", "No passes needed", "Off, a run costs 20."]]]]),
    "wide arcade": at("wide.arcade", [["", [["ArcadeCost", "Upgrade prices", "", "price"]]]]),
    "wide dartshop": at("wide.dartshop", [["", [["DartsUpgCost", "Upgrade prices", "", "price"]]]]),
    "wide hoopshop": at("wide.hoopshop", [["", [["HoopsUpgCost", "Upgrade prices", "", "price"]]]]),

    // World 1
    "w1 anvil": at("w1.anvil", [["", [["productionspeed", "Production", "", "speed"]]]]),
    "w1 companion": at("w1.companion", [["", [["showInGame", "Show in pet menus", "On, no free pet pulls."]]]]),
    "w1 owl": at("w1.owl", [
        [
            "",
            [
                ["OwlFeatherRate", "Feathers"],
                ["OwlBonuses", "Owl bonuses"],
                ["OwlCost", "Upgrade prices", "", "price"],
            ],
        ],
    ]),

    // World 2
    "w2 roo": at("w2.roo", [
        [
            "Fish",
            [
                ["RooCatchRate", "Catching", "", "speed"],
                ["RooCatchREQ", "Needed per catch", "", "lower"],
                ["RooCatchFishQTY", "Fish per catch"],
                ["RooCost", "Upgrade prices", "", "price"],
            ],
        ],
        [
            "Shiny fish",
            [
                ["RooCatchRate_S", "Shiny catching", "", "speed"],
                ["RooCatchREQ_S", "Needed per shiny", "", "lower"],
                ["RooShinyMulti", "Shiny bonuses", "Applies once to the combined bonus."],
            ],
        ],
        [
            "Tar Pit",
            [
                ["RooCatchRate_T", "Tar Pit catching", "", "speed"],
                ["RooCatchREQ_T", "Needed per tar catch", "", "lower"],
            ],
        ],
    ]),
    "w2 alchemy": at("w2.alchemy", [
        [
            "Bubbles",
            [
                ["ResearchSpeed", "Brewing", "", "speed"],
                ["PctChanceNewBubble", "New bubble odds"],
                ["BubbleBonus", "Bubble bonuses"],
                ["CauldronCosts", "Bubble prices", "", "price"],
                ["CauldronLvsBrewREQ", "Cauldron XP needed", "", "lower"],
            ],
        ],
        [
            "Vials",
            [
                ["VialBonus", "Vial bonuses"],
                ["VialCosts", "Vial prices", "", "price"],
            ],
        ],
        [
            "Liquids",
            [
                ["LiquidHRrate", "Liquid refill", "", "speed"],
                ["LiquidCap", "Liquid cap"],
            ],
        ],
    ]),
    "w2 sigilspeed": at("w2", [["", [["sigilspeed", "Sigils", "", "speed"]]]]),
    "w2 arcadespeed": at("w2", [["", [["arcadespeed", "Ball speed", "1 is the game's own, 20 the most.", "number"]]]]),

    // World 3
    "w3 buildspd": at("w3", [["", [["buildspd", "Building", "", "speed"]]]]),
    "w3 worshipspeed": at("w3", [["", [["WorshipSpeed", "Charge", "", "speed"]]]]),
    "w3 towerdamage": at("w3", [["", [["towerdamage", "Tower damage"]]]]),
    "w3 refineryspeed": at("w3", [["", [["refineryspeed", "Refinery cycles", "10× faster, 1 second at least."]]]]),
    "w3 trapping": at("w3", [["", [["trapping", "Traps", "", "speed"]]]]),
    "w3 collider": at("w3.collider", [
        [
            "",
            [
                ["AtomBonuses", "Atom bonuses"],
                ["AtomCost", "Atom prices", "", "price"],
                ["AtomBubbleUpgCost", "Bubble prices", "", "price"],
            ],
        ],
    ]),

    // World 4
    "w4 fasteggs": at("w4", [["", [["fasteggs", "Eggs", "", "faster"]]]]),
    "w4 petchance": at("w4", [["", [["petchance", "New mob odds"]]]]),
    "w4 petupgrades": at("w4", [["", [["petupgrades", "Upgrade prices", "", "price"]]]]),
    "w4 mealspeed": at("w4", [["", [["mealspeed", "Meals", "", "faster"]]]]),
    "w4 recipespeed": at("w4", [["", [["recipespeed", "Recipes", "", "faster"]]]]),
    "w4 kitchensdiscount": at("w4", [
        ["", [["kitchensdiscount", "Kitchen prices", "New kitchens and their upgrades.", "price"]]],
    ]),
    "w4 platesdiscount": at("w4", [["", [["platesdiscount", "Meal level prices", "", "price"]]]]),
    "w4 fastforaging": at("w4", [["", [["fastforaging", "Foraging", "", "speed"]]]]),
    "w4 luckychef": at("w4", [["", [["luckychef", "Kitchen luck"]]]]),
    "w4 superpets": at("w4.superpets", [
        [
            "",
            [
                ["TotalDMG", "Mob damage"],
                ["BlockChance", "Block odds"],
            ],
        ],
    ]),
    "w4 mainframe": at("w4.mainframe", [
        [
            "Fighting",
            [
                [0, "Animal Farm", "More damage.", "least%"],
                [101, "Purple Navette", "More damage per kind of mob.", "least%"],
                [110, "Pyrite Pyramite", "More damage.", "least%"],
                [11, "Banking Fury", "Damage from green stacks."],
                [117, "Black Diamond Ulthurite", "More damage per green stack.", "least%"],
                [104, "Sapphire Navette", "More of all stats.", "least%"],
                [4, "Killer's Brightside", "Portal and Death Note kills.", "least×"],
                [108, "Pyrite Navette", "Food lasts longer.", "least×"],
            ],
        ],
        [
            "Skills, cash and stamps",
            [
                [112, "Emerald Navette", "More efficiency.", "least"],
                [9, "Fungi Finger Pocketer", "Cash from mushroom kills."],
                [113, "Emerald Rhombol", "More cash per million mushroom kills.", "least%"],
                [7, "Certified Stamp Book", "Stamps 2×, except Misc.", 2],
            ],
        ],
        [
            "Lab",
            [
                [102, "Purple Rhombol", "More Lab XP.", "least%"],
                [8, "Spelunker Obol", "Stronger jewels.", "least×"],
                [13, "Viral Connection", "Longer range.", "least%"],
                [109, "Pyrite Rhombol", "Longer range.", "least%"],
            ],
        ],
        [
            "Cooking and Breeding",
            [
                [100, "Amethyst Rhinestone", "Faster meals.", "least×"],
                [114, "Emerald Pyramite", "Meal speed per 25 kitchen levels."],
                [116, "Black Diamond Rhinestone", "Bigger meal bonuses.", "least%"],
                [106, "Sapphire Pyramite", "Kitchen levels a day.", "least"],
                [111, "Emerald Rhinestone", "Faster eggs.", "least%"],
                [115, "Emerald Ulthurite", "Faster shiny mobs.", "least%"],
                [105, "Sapphire Rhombol", "More Breeding XP.", "least%"],
            ],
        ],
        [
            "Alchemy",
            [
                [3, "No Bubble Left Behind", "Bubble levels a day.", "least"],
                [107, "Pyrite Rhinestone", "Extra bubble levels a day.", "least"],
                [6, "Viaduct of the Gods", "Higher liquid cap.", "least×"],
                [10, "My 1st Chemistry Set", "Stronger vials.", "least×"],
                [12, "Sigils of Olden Alchemy", "Sigils can level up.", 1],
            ],
        ],
        [
            "Buildings",
            [
                [1, "Wired In", "More from printing.", "least×"],
                [2, "Gilded Cyclical Tubing", "Faster refinery.", "least×"],
                [103, "Sapphire Rhinestone", "Trims all 8 building slots."],
                [5, "Shrine World Tour", "Shrines in town reach the whole world.", 1],
            ],
        ],
    ]),
    "w4 chipbonuses": at("w4.chipbonuses", [
        [
            "Fighting",
            [
                ["dmg", "Galvanic Software", "More damage.", "least%"],
                ["weppow", "Poker Chip", "More weapon power.", "least%"],
                ["acc", "Grounded Software", "More accuracy.", "least%"],
                ["def", "Grounded Nanochip", "More defence.", "least%"],
                ["atkspd", "Potato Chip", "Faster attacks.", "least%"],
                ["mkill", "Wood Chip", "More multikill per tier.", "least%"],
                ["resp", "Galvanic Nanochip", "Mobs respawn faster.", "least%"],
                ["crys", "Chocolatey Chip", "More crystal mobs.", "least%"],
                ["fafk", "Conductive Software", "More fighting AFK gains.", "least%"],
            ],
        ],
        [
            "Skills",
            [
                ["toteff", "Galvanic Motherboard", "More efficiency.", "least%"],
                ["eff", "Galvanic Processor", "More base efficiency.", "least"],
                ["safk", "Conductive Processor", "More skill AFK gains.", "least%"],
            ],
        ],
        [
            "Lab",
            [
                ["labexp", "Conductive Nanochip", "More Lab XP.", "least%"],
                ["linewidth", "Conductive Motherboard", "Longer lab lines.", "least%"],
            ],
        ],
        [
            "Drops and speed",
            [
                ["dr", "Grounded Processor", "More drop rate.", "least%"],
                ["move", "Grounded Motherboard", "Move faster.", "least%"],
            ],
        ],
        [
            "Gear, cards and star signs",
            [
                ["troph", "Silkrode Motherboard", "Trophy 2×.", 1],
                ["pend", "Silkrode Processor", "Pendant 2×.", 1],
                ["key1", "Silkrode Software", "First keychain 2×.", 1],
                ["card1", "Omega Nanochip", "Top left card 2×.", 1],
                ["card2", "Omega Motherboard", "Bottom right card 2×.", 1],
                ["star", "Silkrode Nanochip", "Star signs 2×.", 1],
            ],
        ],
    ]),
    "w4 meals": at("w4.meals", [
        [
            "Cooking",
            [
                ["Mcook", "Meal speed"],
                ["Rcook", "Recipe speed"],
                ["KitchenEff", "Speed per 10 levels"],
                ["KitchC", "Kitchen discount"],
                ["CookExp", "Cooking XP"],
            ],
        ],
        [
            "Mobs",
            [
                ["Npet", "New mob odds"],
                ["Breed", "Breedability"],
                ["TimeEgg", "Egg speed"],
                ["PetDmg", "Mob damage"],
                ["BrExp", "Breeding XP"],
            ],
        ],
        [
            "Fighting",
            [
                ["TotDmg", "Total damage"],
                ["TotAcc", "Accuracy"],
                ["Def", "Base defence"],
                ["AtkSpd", "Attack speed"],
                ["Crit", "Crit chance"],
                ["Cash", "Cash from monsters"],
            ],
        ],
        [
            "Skills",
            [
                ["Seff", "Skill efficiency"],
                ["Sprow", "Skilling prowess"],
                ["Critter", "Critters from traps"],
                ["TDpts", "Tower defence points"],
            ],
        ],
        [
            "Library and talents",
            [
                ["Lib", "Library speed"],
                ["VIP", "Library points"],
                ["TPpete", "Toilet Paper Postage", "The talent's highest level."],
            ],
        ],
        [
            "Lab and Alchemy",
            [
                ["PxLine", "Line width"],
                ["LinePct", "Line width %"],
                ["Lexp", "Lab XP"],
                ["Liquid12", "Liquids 1 and 2"],
                ["Liquid34", "Liquids 3 and 4"],
            ],
        ],
        [
            "World 5",
            [
                ["Sailing", "Sailing speed"],
                ["GamingBits", "Bits"],
                ["GamingExp", "Gaming XP"],
                ["DivExp", "Divinity XP"],
            ],
        ],
    ]),

    // World 5
    "w5 sailing": at("w5.sailing", [
        [
            "Trips",
            [
                ["BoatSpeed", "Boats", "", "speed"],
                ["IslandDistance", "Way to an island", "", "shorter"],
                ["Minimumtraveltime", "Minimum travel time", "", "shorter"],
                ["CloudDiscoverBonus", "Finding new islands", "", "speed"],
            ],
        ],
        [
            "Loot",
            [
                ["BoatValue", "Loot value"],
                ["RareTreasureChance", "Rare treasure odds"],
                ["MaxChests", "Room for chests", "Too many can break cloud saves."],
            ],
        ],
        [
            "Artifacts",
            [
                ["ArtifactRarity", "Artifact odds", "", "odds"],
                ["AncientChances", "Ancient odds", "", "odds"],
                ["EldritchChances", "Eldritch odds", "", "odds"],
                ["SovereignChances", "Sovereign odds", "", "odds"],
                ["OmnipotentChances", "Omnipotent odds", "", "odds"],
                ["TranscendentChances", "Transcendent odds", "", "odds"],
                ["ArtifactBonus", "Artifact bonuses"],
            ],
        ],
        [
            "Prices",
            [
                ["BoatUpgCostQty", "Boat upgrades", "", "price"],
                ["NewCaptBoatSlot", "Boat and captain slots", "", "price"],
                ["BuyCaptainCost", "Captains", "", "price"],
            ],
        ],
    ]),
    "w5 divinity": at("w5.divinity", [
        [
            "Gains",
            [
                ["DivPerHr", "Divinity points"],
                ["DivPerHr_EXP", "Divinity XP"],
            ],
        ],
        [
            "Gods",
            [
                ["BlesssBonus", "Blessings"],
                ["Bonus_Minor", "Minor bonuses"],
                ["Bonus_MAJOR", "All major bonuses", "", 1],
                ["unlinks", "Unlink any time"],
            ],
        ],
        [
            "Offerings and styles",
            [
                ["OfferingOdds", "Offerings always work", "", 1],
                ["OfferingCost", "Offering prices", "", "price"],
                ["StyleLvReq", "No level for styles", "", 0],
            ],
        ],
    ]),
    "w5 holes": at("w5.holes", [
        [
            "Village",
            [
                ["VillagerExpPerHour", "Villager XP"],
                ["BuildCost", "Building prices", "", "price"],
                ["MeasurementBaseBonus", "Measurement bonuses"],
                ["MeasurementCost", "Measurement prices", "", "price"],
                ["BolaiaStudyRate", "Studies", "", "speed"],
            ],
        ],
        [
            "Caves",
            [
                ["BucketFillRate", "Well buckets", "", "speed"],
                ["AmpMulti", "Dawg Den amplifiers"],
                ["MotherlodeEffBase", "Efficiency needed", "Motherlode, Hive, Evertree and Trench.", "lower"],
                ["MushKillsLeft", "No Grotto kills", "The boss is ready at once.", 0],
                ["TempleTorchCost", "Temple torch prices", "", "price"],
            ],
        ],
        [
            "Monuments",
            [
                ["MonumentRewardMulti", "Rewards"],
                ["MonumentROGbonuses", "Bonuses on the right"],
            ],
        ],
        [
            "Bravery Monument",
            [
                ["Bravery_MinDMG", "Lowest damage"],
                ["Bravery_MaxDMG", "Highest damage"],
                ["Bravery_MonsterHP", "Monster HP", "", "lower"],
                ["Bravery_SwordsOwned", "All 9 swords", "", 9],
                ["MaxRerolls", "Rerolls", "", "least"],
                ["MaxRevisions", "Revisions", "", "least"],
                ["Bravery_BlueChestChanceDEC", "Blue chest odds"],
            ],
        ],
        [
            "Justice Monument",
            [
                ["J_StartHealth", "Starting health"],
                ["J_StartCoins", "Starting coins"],
                ["J_Happiness", "Starting happiness"],
                ["J_Dismissals", "Starting dismissals"],
                ["Justice_BlueChestChanceDEC", "Every second chest blue", "Wisdom Monument too.", 0.5],
            ],
        ],
        [
            "Bell",
            [
                ["BellExpPerHR", "Bell XP"],
                ["BellEXPreq", "Bell XP needed", "", "lower"],
                ["BellBonuss", "Bell bonuses"],
                ["BellCosts", "Bell prices", "", "price"],
            ],
        ],
        [
            "Harp",
            [
                ["HarpPOWperHR", "Harp power"],
                ["HarpNoteProduced", "Notes"],
                ["HarpNewNote_Cost", "New note prices", "", "price"],
            ],
        ],
        [
            "Lamp",
            [
                ["LampWishPerDay", "Wishes a day"],
                ["LampWishCost", "Wish prices", "", "price"],
            ],
        ],
        [
            "Jars",
            [
                ["JarProductionPerHR", "Jar making", "", "speed"],
                ["JarNewCollectibleChance", "New collectible odds"],
                ["JarEnchantChance", "Enchant odds"],
                ["JarCollectibleBonus", "Collectible bonuses"],
            ],
        ],
        [
            "Fountain",
            [
                ["FountainBar_Speed", "All three waters", "", "speed"],
                ["Fount_RoyalChance", "Royal coin odds"],
                ["Fount_RoyalMulti", "Royal coin value"],
                ["Fount_MarblePerFill", "Marble per fill"],
                ["Fount_MarbleizeCost", "Marbleizing prices", "", "price"],
                ["Cost_FountainUPG", "Upgrade prices", "", "price"],
            ],
        ],
    ]),

    // World 6
    "w6 farming": at("w6.farming", [
        [
            "Garden",
            [
                ["GrowthReq", "Growing", "", "faster"],
                ["GrowthRate", "Growth rate", "", "speed"],
                ["PlotOwned", "Plots", "2 more, 36 at most."],
            ],
        ],
        [
            "Crops",
            [
                ["NextCropChance", "New crop odds"],
                ["CropsOnVine", "Crops per plant"],
                ["CropsBonusValue", "Crop value"],
            ],
        ],
        [
            "Overgrowth",
            [
                ["OGunlocked", "Overgrowth unlocked", "", 1],
                ["NextOGchance", "Overgrowth odds"],
                ["OGmulti", "Overgrowth crops", "2×, 1 billion at most."],
            ],
        ],
        [
            "Stickers",
            [
                ["AttemptMegacropGrowth", "Megacrop every time", "", 1],
                ["StickerOdds", "Megacrop odds"],
                ["StickerBonus", "Sticker bonuses"],
                ["StickerDMGmulti", "Sticker damage"],
            ],
        ],
        [
            "Market",
            [
                ["MarketCostQTY", "Upgrade prices", "5× cheaper, free under 5."],
                ["ExoticPurchasesAllowed", "Exotic buys a week", "", "least"],
                ["ExoticLVQTY", "Exotic levels per buy"],
            ],
        ],
    ]),
    "w6 ninja": at("w6.ninja", [
        [
            "Sneaking",
            [
                ["ActionSpd", "Actions", "", "speed"],
                ["Stealth", "Stealth"],
                ["DetectionDEC", "Detection", "", "lower"],
                ["KOtime", "Knockouts", "", "shorter"],
                ["DoorMaxHP", "Door HP", "", "lower"],
            ],
        ],
        [
            "Items",
            [
                ["ItemFindOdds", "Item odds"],
                ["ItemStat", "Item stats"],
                ["PristineBon", "Pristine Charm bonuses"],
            ],
        ],
        [
            "Prices",
            [
                ["EmporiumCost", "Jade Emporium", "", "price"],
                ["JadeUpgCost", "Ninja Knowledge", "", "price"],
            ],
        ],
    ]),
    "w6 bettersneaking": [
        ["", [["cheatConfig.w6.bettersneaking", "Level roll boost (%)", "0 keeps normal rolls. 100 gives the max."]]],
    ],
    "w6 sneaksymbol": at("w6.sneaksymbol", [["", [["SneakSymbolChanceBase", "Symbols always work", "", 1]]]]),
    "w6 summoning": at("w6.summoning", [
        [
            "Your units",
            [
                ["UnitHP", "Unit HP"],
                ["UnitDMG", "Unit damage"],
                ["UnitSpd", "Unit speed", "", "speed"],
                ["UnitDODGE", "Dodge chance", "2×, 100% at most."],
                ["UnitCost", "Unit prices", "2× cheaper, 1 at least."],
            ],
        ],
        [
            "Mana",
            [
                ["ManaStart", "Starting mana"],
                ["ManaRegen", "Mana refill", "", "speed"],
            ],
        ],
        [
            "Enemies",
            [
                ["EnemyHP", "Enemy HP", "", "lower"],
                ["EnemyDMG", "Enemy damage", "", "lower"],
                ["EnemySpd", "Enemy speed", "", "slower"],
            ],
        ],
        [
            "Gains",
            [
                ["SummEXPgain", "Summoning XP"],
                ["SummRockEssGen", "Essence"],
                ["SummUpgBonus", "Upgrade bonuses"],
                ["EndlessUnlocked", "Endless unlocked", "", 1],
            ],
        ],
        [
            "Prices",
            [
                ["UpgCost", "Upgrades", "", "price"],
                ["RerollCost", "Rerolls", "", "price"],
            ],
        ],
    ]),
    "w6 grimoire": at("w6.grimoire", [
        [
            "Grimoire",
            [
                ["GrimoireBoneQTYbase", "Bones"],
                ["GrimoireUpgCost", "Upgrade prices", "", "price"],
            ],
        ],
        [
            "Wraith Form",
            [
                ["Grimoire_HP", "HP"],
                ["Grimoire_DMG", "Damage"],
                ["Grimoire_ACC", "Accuracy"],
                ["Grimoire_DEF", "Defence"],
                ["Grimoire_CRITPCT", "Crit chance"],
                ["Grimoire_CRITDMG", "Crit damage"],
            ],
        ],
    ]),
    "w6 windwalker": at("w6.windwalker", [
        [
            "Compass",
            [
                ["CompassDustQTYbase", "Dust"],
                ["CompassUpgCost", "Upgrade prices", "", "price"],
                ["PortalCostQTY", "Portals cost 1 dust", "", 1],
            ],
        ],
        [
            "Tempest Form",
            [
                ["Compass_HP", "HP"],
                ["Compass_DMG", "Damage"],
                ["Compass_ACC", "Accuracy"],
                ["Compass_DEF", "Defence"],
                ["Compass_CRITPCT", "Crit chance"],
                ["Compass_CRITDMG", "Crit damage"],
                ["TempestMultishotPCT", "Multishot odds"],
                ["Compass_MoveSpeed", "Move speed", "", "least%"],
            ],
        ],
        [
            "Drops",
            [
                ["TempestWepDropChance", "Weapon odds", "", "leastChance"],
                ["TempestRingDropChance", "Ring odds", "", "leastChance"],
                ["TempestStoneDropChance", "Stone odds", "", "leastChance"],
                ["TempestMedallionDropChance", "Guaranteed medallions", "After unlocking drops. No duplicates.", 1],
            ],
        ],
    ]),
    "w6 arcane": at("w6.arcane", [
        [
            "Tesseract",
            [
                ["ArcaneTachyonQTYbase", "Tachyons"],
                ["ExtraTachyon", "Extra tachyons"],
                ["ExtraTachyonMulti", "Extra tachyon bonus", "All three multiply: 2× each is 8×."],
                ["ArcaneUpgCost", "Upgrade prices", "", "price"],
            ],
        ],
        [
            "Arcanist Form",
            [
                ["Arcane_DMG", "Damage"],
                ["Arcane_ACC", "Accuracy"],
                ["Arcane_DEF", "Defence"],
                ["Arcane_CRITPCT", "Crit chance"],
                ["Arcane_CRITDMG", "Crit damage"],
                ["Arcane_AttackSpdPCT", "Attack speed"],
                ["TenteyeclePCT", "Tenteyecle", "How often it works.", "least%"],
            ],
        ],
        [
            "Arcane mobs",
            [
                ["CrystalChargeReq", "Kills per crystal", "", "lower"],
                ["ArcaneMobSpawnQTY", "Mobs per crystal"],
                ["TimeLeft", "Time to beat them"],
            ],
        ],
        [
            "Drops",
            [
                ["WepDropChance", "Weapon odds"],
                ["RingDropChance", "Ring odds"],
                ["PrismaBubDropChance", "Prisma Bubble odds"],
                ["DoubleItemDropz", "Double drops", "For statues and golden food.", "least%"],
            ],
        ],
    ]),
    "w6 royal": at("w6.royal", [
        [
            "Royal Guardian",
            [
                ["RatDMG", "Damage to rats"],
                ["ParchmentDrop", "Parchment drops"],
                ["MarbleDrop", "Marble drops"],
                ["ArmoryUpgCost", "Armory prices", "", "price"],
            ],
        ],
        [
            "Statues",
            [
                ["StatueUpgOdds", "Statue odds"],
                ["StatueBon", "Statue bonuses"],
                ["Statue_CanAfford", "Roll when short", "Rolls can still use materials.", 1],
            ],
        ],
        [
            "Kingdom",
            [
                ["OutpostKillsReq", "Kills for an outpost", "", "lower"],
                ["OutpostRange", "Outpost range"],
                ["OutpostResourceRate", "Resources"],
                ["SupportEXP", "Support unit XP"],
            ],
        ],
    ]),

    // World 7
    "w7 spelunk": at("w7.spelunk", [
        [
            "Rocks",
            [
                ["POW", "POW"],
                ["SpelunkingEfficiency", "Efficiency"],
                ["SpelunkingSpeed", "Digging", "", "faster"],
                ["ShadowStrikeChance", "Shadow Strike odds"],
                ["RockPOWreq", "POW needed", "", "lower"],
                ["RockHP", "Rock HP", "", "lower"],
            ],
        ],
        [
            "Stamina",
            [
                ["StaminaMax", "Max stamina"],
                ["StaminaRegenRate", "Stamina refill", "", "speed"],
                ["OverstimFillRate", "Overstim Meter", "", "speed"],
            ],
        ],
        [
            "Amber",
            [
                ["AmberGain", "Amber found"],
                ["AmberDropChance", "Amber odds"],
                ["AmberDropChance2nd", "Second amber odds"],
            ],
        ],
        [
            "Finds",
            [
                ["GrandDiscoveries_FindChance", "Grand Discovery odds"],
                ["ExaltDropChance", "Exalted fragment odds"],
                ["PrismaDropChance", "Prisma Bubble odds"],
                ["w7itemDropChance", "World 7 item odds"],
                ["MiscDropChance", "Random junk odds", "Snail Mail, lanterns, syrup, offerings."],
                ["GoldPieceDropChance", "Gold piece odds"],
                ["blingbagDropChance", "Blingbag odds"],
            ],
        ],
        [
            "Leaving",
            [
                ["EscapeRopeChance", "Escape Rope", "How often it works.", "leastChance"],
                ["TollExitTax", "Toll exit takes nothing", "", 1],
            ],
        ],
        [
            "Pages",
            [
                ["MaxDailyPageReads", "Pages a day"],
                ["PageReadingLVgains", "Levels per page"],
            ],
        ],
    ]),
    "w7 spelunkmana": at("w7.spelunkmana", [["", [["StaminaCostMulti", "Stamina costs", "", "price"]]]]),
    "w7 gallery": at("w7.gallery", [
        [
            "",
            [
                ["GalleryBonusMulti", "Gallery bonuses"],
                ["HatrackBonusMulti", "Hat Rack bonuses"],
                ["PodiumsOwned_Lv4", "19 level 4 podiums", "", 19],
            ],
        ],
    ]),
    "w7 sushi": at("w7.sushi", [
        [
            "Sushi Station",
            [
                ["CurrencyperHR", "Bucks an hour"],
                ["UpgCost", "Upgrade prices", "", "price"],
                ["UpgLvREQ", "Levels needed", "", "lower"],
            ],
        ],
        [
            "Fuel",
            [
                ["FuelGen", "Fuel refill", "", "speed"],
                ["FuelCap", "Fuel cap"],
                ["FuelCost", "Fuel per sushi", "", "lower"],
            ],
        ],
        [
            "Knowledge",
            [
                ["KnowledgeXP_multi", "Knowledge XP"],
                ["KnowledgeXP_req", "Knowledge XP needed", "", "lower"],
            ],
        ],
    ]),
    "w7 sushitools": at("w7.sushitools", [
        [
            "",
            [
                ["ingameButtons", "Buttons in the game", "Start, Stop and Sort on the board."],
                ["tier", "Tier to buy", "1 is the lowest.", "number"],
                ["targetTier", "Tier to keep", "From here on nothing merges.", "number"],
                ["targetCount", "Stop at", "How many of the tier to keep.", "number"],
                ["reserveSlots", "Slots left empty", "119 at most.", "number"],
            ],
        ],
        [
            "East Wind",
            [
                ["extendChain", "Chains past 25"],
                ["higherTier", "Higher tiers", "One below the game's highest."],
            ],
        ],
    ]),
    "w7 reef": at("w7.reef", [["", [["ReefCost", "Upgrade prices", "", "price"]]]]),
    "w7 clam": at("w7.clam", [
        [
            "",
            [
                ["ClamPearlValue", "Pearl value"],
                ["Clam_BlackPearlValue", "Black pearl value"],
                ["ClamBonuses", "Clam bonuses"],
                ["ClamPromochance", "Promotion odds"],
                ["Clam_Mobs", "Clams on the map"],
                ["Clam_Cost", "Upgrade prices", "", "price"],
                ["Clam_PearlUpgReq", "Pearls needed", "", "lower"],
            ],
        ],
    ]),
    "w7 coralkid": at("w7.coralkid", [["", [["CoralKidUpgCost", "Upgrade prices", "Singularity too.", "price"]]]]),
    "w7 bigfish": at("w7.bigfish", [["", [["BigFishCost", "Upgrade prices", "", "price"]]]]),
    "w7 bubba": at("w7.bubba", [
        [
            "Meat and upgrades",
            [
                ["MeatsliceRate", "Meat Slices"],
                ["SmokeMeat_Multi", "Smoked Meat"],
                ["SpareCoins_Multi", "Spare Coins"],
                ["UpgCost", "Upgrade prices", "", "price"],
                ["DoubleLVchancePCT", "Double level odds"],
            ],
        ],
        [
            "Happiness",
            [
                ["DailyPetting", "Pets a day"],
                ["DailyPet_HappinessQTY", "Happiness per pet"],
                ["DailyPet_HappinessFromUpg", "Happiness from upgrades"],
                ["HappinessLoss", "Happiness lost", "", "lower"],
            ],
        ],
        [
            "Charisma",
            [
                ["CharismaTraitSPD", "Charisma XP"],
                ["CharismaTraitREQ", "Charisma XP needed", "", "lower"],
                ["CharismaBonus", "Charisma bonuses"],
            ],
        ],
        [
            "Gifts and dice",
            [
                ["GiftPassiveBonus", "Gift bonuses"],
                ["Dice_Result", "Dice rolls"],
            ],
        ],
    ]),
    "w7 zenith": at("w7.zenith", [
        [
            "",
            [
                ["ZenithMarketBonus", "Market bonuses"],
                ["ZenithMarketCost", "Market prices", "", "price"],
            ],
        ],
    ]),
    "w7 minehead": at("w7.minehead", [
        [
            "Fight",
            [
                ["DailyTries", "Tries a day"],
                ["MaxHP_You", "Your HP"],
                ["BaseDMG", "Base damage"],
                ["CurrentOutgoingDMG", "Total damage"],
            ],
        ],
        [
            "Tiles",
            [
                ["InstaRevealsTotal", "Instant reveals"],
                ["BluecrownOdds", "Blue Crown odds"],
                ["JackpotOdds", "Jackpot odds"],
                ["JackpotTiles", "Jackpot tiles"],
            ],
        ],
        [
            "Rewards and prices",
            [
                ["CurrencyGain", "Currency"],
                ["Button_BonusMULTI", "The Button bonuses"],
                ["UpgCost", "Upgrade prices", "", "price"],
            ],
        ],
    ]),
    "w7 glimbo": at("w7.glimbo", [
        [
            "",
            [
                ["GlimboDRmulti", "Drop rate"],
                ["Glimbo_Cost", "Trade prices", "", "price"],
            ],
        ],
    ]),
    "w7 research": at("w7.research", [
        [
            "XP",
            [
                ["ResearchEXPrateObj", "Research XP"],
                ["ObservationInsightExpRate", "Insight XP"],
                ["AFKgainsRatePCT", "AFK gains", "100% at most."],
                ["MSA_BonusRewards", "Worship XP and souls"],
            ],
        ],
        [
            "Dice",
            [
                ["RollsPerDay", "Rolls a day"],
                ["MaxRoll", "Highest roll"],
            ],
        ],
        [
            "Tools",
            [
                ["MagnifiersOwned", "Magnifiers", "80 at most."],
                ["OpticalMonocleOwned", "Optical Monocles"],
                ["KaleidoscopeOwned", "Kaleidoscopes"],
                ["Kalei_MultiBase", "Kaleidoscope bonus"],
            ],
        ],
        [
            "Tiny Cogs",
            [
                ["TinyCogsPerDay", "Tiny Cogs a day"],
                ["SmallCogBonus", "Each Tiny Cog's bonus"],
                ["SmallCogBonusTOTAL", "Tiny Cog bonuses", "On top of each cog's own."],
            ],
        ],
    ]),
    "w7 jelly": at("w7.jelly", [
        [
            "Operations",
            [
                ["DailyTries", "Tries a day"],
                ["BloodcellDaily", "Bloodcells a day"],
                ["UpgCost", "Upgrade prices", "", "price"],
                ["UpgLvREQ", "No level needed", "For any upgrade.", 0],
            ],
        ],
        [
            "Cells",
            [
                ["CellDMG", "Cell damage"],
                ["CellSPD", "Cell attacks", "", "speed"],
                ["EXPMulti", "Cell XP"],
                ["CellExpREQ", "Cell XP needed", "", "lower"],
            ],
        ],
    ]),
    "w7 menagerie": at("w7.menagerie", [
        [
            "Jellyfish",
            [
                ["LumiGainRate", "Lumi an hour"],
                ["PinkJellyCosts", "Pink Jellyfish prices", "", "price"],
                ["SilverJellyCosts", "Silver Jellyfish prices", "", "price"],
            ],
        ],
        [
            "Scurge",
            [
                ["ScurgeEXPgain", "Scurge XP"],
                ["ScurgeEXP_Req", "Scurge XP needed", "", "lower"],
            ],
        ],
    ]),
};

/**
 * Settings that are words or a list, so they have no row at their cheat, and why. With `page` that page keeps it; with
 * `cheat` that cheat's strength ends in a way to Raw settings.
 */
export const LEFT_OUT = {
    "cheatConfig.smallSave": { why: "Always on; only off for a test." },
    "cheatConfig.freezeGuard": { why: "Always on; only off for a test." },
    "cheatConfig.restMinimized": { why: "Always on; only off for a test." },
    "cheatConfig.fastQuestList": { why: "Always on; only off for a test." },
    "cheatConfig.unlock.islands": { why: "Text: which islands.", cheat: "unlock islands" },
    "cheatConfig.fastActors": { why: "Always on; only off for a test." },
    "cheatConfig.sharedTints": { why: "Always on; only off for a test." },
    "cheatConfig.fewerDrops": { why: "Always on; only off for a test." },
    "cheatConfig.fastHpText": { why: "Always on; only off for a test." },
    "cheatConfig.barPlace": { why: "Words: on the Settings page." },
    "cheatConfig.barPins": { why: "Empty or a number: on the Settings page." },
    "cheatConfig.barColor": { why: "Words: on the Settings page." },
    "cheatConfig.wide.perfectobols.preferredstat": { why: "Text: which stat.", cheat: "wide perfectobols" },
    "cheatConfig.quickStart": { why: "Always on; only off for a test." },
    "cheatConfig.wide.votebonus": { why: "A list: which bonuses.", page: "account.votebonus" },
    "cheatConfig.wide.attire.outfits": { why: "Text: which outfits.", page: "account.attire-rack" },
    "cheatConfig.wide.wardrobe.loadouts": { why: "A list: saved loadouts.", page: "account.wardrobe" },
    "cheatConfig.wide.wardrobe.goldenfood": { why: "Kept for each character.", page: "account.wardrobe" },
    "cheatConfig.wide.wardrobe.parts": { why: "Kept for each part.", page: "account.wardrobe" },
    "cheatConfig.w1.companion.companions": { why: "Text: which pets.", page: "w1.pets" },
    "cheatConfig.w1.companion.current": { why: "Text: which pet.", page: "w1.pets" },
};

/** From this many values on a cheat's list is a calm one (Strength.js), and each of its groups needs a heading. */
const CALM_FROM = 10;
const rowsOf = (command) => (STRENGTH_WORDS[command] ?? []).flatMap(([, rows]) => rows);
export const isCalm = (command) => rowsOf(command).length >= CALM_FROM;
/** The lists whose names are the game's own ("Animal Farm"), which say nothing: what the value does stands first there. */
const GAME_NAMES = ["w4 mainframe", "w4 chipbonuses"];
export const hasGameNames = (command) => GAME_NAMES.includes(command);
/** A list where most numbers are a floor: that is said once over it, so its fields say only the number. */
export const isFloors = (command) => {
    const numbers = rowsOf(command).filter(([, , , onValue]) => onValue === undefined);
    return numbers.filter(([, , , , meaning]) => meaning?.startsWith("least")).length > numbers.length / 2;
};

const ROWS = new Map(
    Object.entries(STRENGTH_WORDS).flatMap(([command, groups]) =>
        groups.flatMap(([title, rows]) =>
            rows.map(([key, name, , , meaning]) => [key, { command, title, name, meaning }])
        )
    )
);
/** A setting's row: `{ command, title, name, meaning }` (its cheat, its group, its plain name), or undefined. */
export const strengthRow = (key) => ROWS.get(key);
/** A calm list's settings nobody gave words yet (a test asks for them), so a new one still shows. */
export const wordless = (command, keys) => {
    const base = rowsOf(command)[0][0].replace(/[^.]+$/, "");
    return keys.filter((key) => key.startsWith(base) && !ROWS.has(key) && !LEFT_OUT[key]);
};
/** The settings of a cheat that are only in Raw settings. */
export const rawOnly = (command) => Object.keys(LEFT_OUT).filter((key) => LEFT_OUT[key].cheat === command);
/** Whether a cheat has a strength to set. */
export const hasStrength = (command) => command in STRENGTH_WORDS || rawOnly(command).length > 0;

/** What a setting's number means, one of SAYS or "number" (a plain one). Without a word of its own it is guessed. */
export const meaningOf = (key, description, value) => {
    const said = ROWS.get(key)?.meaning;
    if (said) return said;
    if (typeof value === "number") return "number";
    const lower = /lower is better/i.test(description);
    if (/cost|price/i.test(key.split(".").pop()) || (lower && /cost|price/i.test(description))) return "price";
    if (lower && /time|cooldown|speed/i.test(`${key} ${description}`)) return "faster";
    if (!lower && /speed/i.test(key.split(".").pop())) return "speed";
    return lower ? "lower" : "times";
};

/** The row's number for a stored value, or null when the value is code its words can't say. */
const UP = ["times", "speed"];
export const isLeast = (meaning) => meaning.startsWith("least");
const PART_OF = { leastChance: 100 }; // what 1 of the stored value reads as; else 1
const round = (n) => Number(n.toPrecision(12)); // 0.07 * 100 is 7.000000000000001
/** The row's number that means the game's own. */
export const normalOf = (meaning) => (isLeast(meaning) ? 0 : 1);
export const rawOf = (meaning, value) => {
    if (meaning === "number") return typeof value === "number" ? value : null;
    if (!isFunction(value)) return null;
    const { type, value: n } = parseFunction(value);
    if (type === PASSTHROUGH) return normalOf(meaning);
    if (isLeast(meaning)) return type === MAX && n > 0 ? round(n * (PART_OF[meaning] ?? 1)) : null;
    if (meaning === "price" && type === FIXED && n === 0) return 0;
    const up = UP.includes(meaning);
    if (up && type === MULTIPLY) return n;
    if (!up && type === DIVIDE) return n;
    return null;
};

/** What to store for the row's number. */
export const storedOf = (meaning, raw) => {
    if (meaning === "number") return raw;
    if (raw === normalOf(meaning)) return NORMAL;
    if (isLeast(meaning)) return generateFunctionString(MAX, round(raw / (PART_OF[meaning] ?? 1)));
    if (meaning === "price" && raw === 0) return generateFunctionString(FIXED, 0);
    return generateFunctionString(UP.includes(meaning) ? MULTIPLY : DIVIDE, raw);
};

const amount = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 10 });
// All divide, but "times" and "speed". "odds" is a 1 in N the game keeps as N, so a smaller N is better odds.
/** The unit, what stands before and after the number. */
const SAYS = {
    price: ["", "× cheaper"],
    faster: ["", "× faster"],
    speed: ["", "× faster"],
    lower: ["", "× lower"],
    shorter: ["", "× shorter"],
    slower: ["", "× slower"],
    odds: ["", "×"],
    times: ["", "×"],
    number: ["", ""],
    least: ["At least ", ""],
    "least%": ["At least ", "%"],
    "least×": ["At least ", "×"],
    leastChance: ["At least ", "%"],
};
export const unitOf = (meaning) => SAYS[meaning];
/** The number alone, as its field holds it ("1,500"); what is no number as it was typed. */
export const sayNumber = (meaning, raw) => {
    const text = readRaw(meaning, String(raw ?? ""));
    return text === null ? String(raw ?? "") : amount(Number(text));
};
/** The word that stands for a number nobody is editing: "Normal", "Free", or "" for none. */
export const wordOf = (meaning, raw) => {
    const text = readRaw(meaning, String(raw ?? ""));
    if (text === null || meaning === "number") return "";
    return Number(text) === normalOf(meaning) ? "Normal" : meaning === "price" && Number(text) === 0 ? "Free" : "";
};
/**
 * What was typed ("8", "8×", "8× faster", "10,000", "free", "normal") as the row's number in text; null for anything
 * else, so "0,5" or "1e6" is refused, not read as another number.
 */
export const readRaw = (meaning, text) => {
    const words = noCommas(text).trim().toLowerCase();
    if (words === "free" && meaning === "price") return "0";
    if (words === "normal" && meaning !== "number") return String(normalOf(meaning));
    if (isLeast(meaning)) return words.match(/^(?:at least\s+)?(\d*\.?\d+)\s*[%×x]?$/)?.[1] ?? null;
    return words.match(/^(\d*\.?\d+)(\s*[×x](\s*(cheaper|faster|lower|shorter|slower))?)?$/)?.[1] ?? null;
};

/** One press of − or +: halves while small, then ones, then fives. Below the game's own there is nothing to step to. */
export const stepRaw = (meaning, raw, up) => {
    const n = Number(raw);
    if (meaning === "number") return Math.max(0, n + up);
    if (isLeast(meaning)) {
        const step = n < 20 || (n === 20 && up < 0) ? 1 : n < 200 || (n === 200 && up < 0) ? 5 : 50;
        return Math.max(0, up > 0 ? Math.floor(n / step) * step + step : Math.ceil(n / step) * step - step);
    }
    // Free is as cheap as it gets; down from it are the prices that still cost something.
    if (meaning === "price" && n === 0) return up > 0 ? 0 : 10;
    const by = n < 3 || (n === 3 && up < 0) ? 0.5 : n < 20 || (n === 20 && up < 0) ? 1 : 5;
    const next = up > 0 ? Math.floor(n / by) * by + by : Math.ceil(n / by) * by - by;
    return Math.max(Math.min(1, n), Number(next.toFixed(2)));
};

/** "Boosted" for the injector's own code, "Custom" for any other value the words can't say, "" for the game's own. */
export const codeState = (value, fallback) => {
    if (isFunction(value) && parseFunction(value).type === PASSTHROUGH) return "";
    return JSON.stringify(value) === JSON.stringify(fallback) ? "Boosted" : "Custom";
};
