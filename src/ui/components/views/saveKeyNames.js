/**
 * The save's own keys in a player's words: a backup's line, what it compares, a value of History that has no name of its
 * own. As the menu names their systems; a key the game adds later is split into its words ("AchieveReg" → "Achieve reg").
 */

const KEY_NAMES = {
    AFKtarget: "What characters fight",
    AnvilCraftStatus: "Anvil crafts",
    AnvilPA: "Anvil",
    AnvilPAstats: "Anvil points",
    ArcadeUpg: "Arcade Shop",
    Arcane: "Tesseract upgrades",
    Atoms: "Atom Collider",
    BribeStatus: "Bribes",
    BundlesReceived: "Bundles",
    Captains: "Captains",
    CardPreset: "Card presets",
    CauldronBubbles: "Bubbles",
    CauldronInfo: "Cauldrons",
    CauldronP2W: "Cauldron upgrades",
    ChestMap: "Stats of stored items",
    ChestOrder: "Storage items",
    ChestQuantity: "Storage amounts",
    CloudsaveTimer: "Save timer",
    CogMap: "Cog stats",
    CogOrder: "Cogs",
    Compass: "Compass",
    CookMaster: "Cooking mastery",
    CurrenciesOwned: "Currencies",
    CurrentMap: "Where characters are",
    DailyGiftPlush: "Daily gift plushies",
    DailyGifts: "Daily Gifts",
    DoOnceREAL: "One-time steps",
    Dream: "Equinox",
    EquipmentMap: "Stats of worn gear",
    EquipmentOrder: "Worn gear",
    EquipmentQuantity: "Worn amounts",
    Exp0: "EXP",
    ExpReq0: "EXP to the next level",
    FarmCrop: "Crops",
    FarmPlot: "Farming plots",
    FarmRank: "Farming ranks",
    FarmUpg: "Farming upgrades",
    FlagsPlaced: "Flags",
    FlagUnlock: "Unlocked flags",
    ForgeIntervalProgress: "Forge progress",
    ForgeItemQuantity: "Forge",
    GamingSprout: "Garden",
    GemItemsPurchased: "Gem shop",
    GemsOwned: "Gems",
    GemsPacksPurchased: "Gem packs",
    Grimoire: "Grimoire",
    GuildTasks: "Guild tasks",
    Holes: "Hole",
    InvBagsUsed: "Inventory bags",
    InventoryOrder: "Inventory items",
    InvStorageUsed: "Storage chests",
    ItemMap: "Stats of carried items",
    ItemQuantity: "Inventory amounts",
    Jars: "Jars",
    KillsLeft2Advance: "Kills to open the next map",
    KRbest: "Killroy",
    Lab: "Laboratory",
    Lv0: "Levels",
    MapBon: "Masterclass kills",
    Money: "Coins",
    MoneyBANK: "Coins in storage",
    Ninja: "Sneaking",
    ObolEquippedMap: "Obol stats",
    ObolEquippedOrder: "Obols",
    OptionsList: "Settings of the character",
    OptionsListAccount: "Other account values",
    PersonalValuesMap: "Other character values",
    Pets: "Mobs",
    PetsStored: "Stored mobs",
    PlacedTraps: "Traps",
    PlayerDATABASE: "Other characters",
    PlayerStuff: "Charge and buffs",
    PostOfficeInfo: "Post Office",
    PrayersActive: "Prayers in use",
    PrayersUnlocked: "Prayers",
    Printer: "3D Printer",
    QuestComplete: "Quests",
    ResFund: "Resource Fund",
    Ribbon: "Meal ribbons",
    RoyalG: "Armory",
    RoyalMaps: "Royal outposts",
    SaltLick: "Salt Lick",
    ServerGemsReceived: "Gems received",
    ShopStock: "Shop stock",
    ShrineInfo: "Shrines",
    SkillLevels: "Talents",
    SkillLevelsMAX: "Talent max levels",
    Spelunk: "Spelunking",
    StampLevel: "Stamps",
    StampLevelMAX: "Stamp max levels",
    StarSignProg: "Star sign progress",
    StarSignsUnlocked: "Star Signs",
    StatueG: "Statue tiers",
    StatueLevels: "Statues",
    SteamAchieve: "Steam achievements",
    Summon: "Summoning",
    Sushi: "Sushi Station",
    Tasks: "Tasks and merits",
    Territory: "Mob territory",
    Tess: "Tesseract",
    TimeAway: "Time away",
    TotemInfo: "Worship",
    TowerInfo: "Construction",
    UpgVault: "Upgrade Vault",
    WeeklyBoss: "Weekly Bosses",
};

/** What moves in nearly every save or says nothing to a player: a backup's line leaves these out where it has others. */
const SMALL = new Set([
    "CurrentMap",
    "DoOnceREAL",
    "ExpReq0",
    "OptionsList",
    "OptionsListAccount",
    "PersonalValuesMap",
    "PlayerDATABASE",
    "PlayerStuff",
    "ShopStock",
    "SteamAchieve",
]);

export const keyName = (key) =>
    KEY_NAMES[key] ??
    key
        .replace(/([a-z])([A-Z\d])|(\d)([A-Za-z])/g, "$1$3 $2$4")
        .replace(/ (\w)/g, (_, letter) => ` ${letter.toLowerCase()}`);

/** What a value no page has a name for is called: its key's name and its number there ("Vials 12"). */
export const placeName = (path) => {
    const inside = path.replace(/^PlayerDATABASE\.h\[[^\]]+\]\.h\./, "");
    const n = /\[(\d+)\][^[]*$/.exec(inside)?.[1];
    return `${keyName(/^[^.[]*/.exec(inside)[0])}${n === undefined ? "" : ` ${Number(n) + 1}`}`;
};

/** The names of the changed `keys` as a line says them: "Cards, Stamps and 3 more". */
export const keysText = (keys) => {
    const told = keys.filter((key) => !SMALL.has(key));
    const names = [...new Set(told.map(keyName))];
    if (!names.length) return "Small changes";
    const [last, ...first] = [...names].reverse();
    if (names.length <= 3) return first.length ? `${first.reverse().join(", ")} and ${last}` : last;
    return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
};
