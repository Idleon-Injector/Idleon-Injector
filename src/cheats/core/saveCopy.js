/**
 * Save copies (#32), the game side: turn the save into JSON and keep the newest one until the server takes it.
 *
 * The hook on the game's cloud save (hooks/firebase.js) calls captureSaveCopy() right after each save. The page
 * makes no network calls, so the copy waits here; the injector's server pulls it over CDP with takeSaveCopy() and
 * writes it to disk (src/modules/saveCopies.js). readSave() gives the server the save as it is now, for a compare.
 */

import { gga } from "./globals.js";
import { buildPath } from "../utils/traverse.js";

// What the game's cloud save (_customBlock_CloudSAVE) reads with getGameAttribute, minus its scratch values (DNSM,
// DummyList, DummyList2, DummyMap, DummyNumber, DummyText, DummyText3) and the two that go in the copy's header
// (UserInfo, GetPlayersUsernames). Other characters are in PlayerDATABASE.
// ponytail: a fixed list from game version 145 (2026-12); a key a game update adds is missing from the copies until
// it is added here, and one it removes is skipped (the Game update watch reports it).
// game names: gga
// prettier-ignore
const SAVE_KEYS = [
    "AFKtarget", "AchieveReg", "AnvilCraftStatus", "AnvilPA", "AnvilPAselect", "AnvilPAstats", "ArcUnclaim",
    "ArcadeUpg", "Arcane", "Atoms", "AttackCooldowns", "AttackLoadout", "BGselected", "BGunlocked", "Boats",
    "BossInfo", "Breeding", "BribeStatus", "Bubba", "BuffsActive", "BugInfo", "BundlesReceived", "Captains",
    "CardPreset", "Cards", "CauldronBubbles", "CauldronInfo", "CauldronJobs", "CauldronP2W", "CharacterClass",
    "ChestMap", "ChestOrder", "ChestQuantity", "CloudsaveTimer", "CogMap", "CogOrder", "Compass", "CookMaster",
    "Cooking", "CurrenciesOwned", "CurrentMap", "DailyGiftPlush", "DailyGifts", "Divinity", "DoOnceREAL", "Dream",
    "DungUpg", "EquipmentMap",
    "EquipmentOrder", "EquipmentQuantity", "Exp0", "ExpReq0", "FamilyValuesMap", "FarmCrop", "FarmPlot", "FarmRank",
    "FarmUpg", "FlagUnlock", "FlagsPlaced", "FoodCooldowns", "FoodSlotsOwned", "ForgeIntervalProgress",
    "ForgeItemOrder", "ForgeItemQuantity", "FurnaceLevels", "Gaming", "GamingSprout", "GemItemsPurchased", "GemsOwned",
    "GemsPacksPurchased", "GreenStacks", "Grimoire", "GuildTasks", "HintStatus", "Holes", "InvBagsUsed",
    "InvStorageUsed", "InventoryOrder", "ItemMap", "ItemQuantity", "Jars", "KRbest", "KillsLeft2Advance", "Lab",
    "LockedSlots", "Lv0", "MapBon", "MaxCarryCap", "Meals", "Menagerie", "Money", "MoneyBANK", "NPCdialogue", "Ninja",
    "ObolEquippedMap", "ObolEquippedOrder", "ObolInventoryMap", "ObolInventoryOrder", "ObolInventorySlotsOwned",
    "OptionsList", "OptionsListAccount", "PersonalValuesMap", "Pets", "PetsStored", "PlacedTraps", "PlayerDATABASE",
    "PlayerStuff", "PostOfficeInfo", "PrayersActive", "PrayersUnlocked", "Printer", "PrinterXtra", "QuestComplete",
    "QuestHelperMenu", "QuestStatus", "Refinery", "ResFund", "Research", "RespawnTime", "Ribbon", "Rift", "RoyalG",
    "RoyalMaps", "SailChests", "Sailing", "SaltLick", "ServerGemsReceived", "ShopStock", "ShrineInfo", "SkillLevels",
    "SkillLevelsMAX", "Spelunk", "StampLevel", "StampLevelMAX", "StarSignProg", "StarSignsUnlocked", "StatueG",
    "StatueLevels", "SteamAchieve", "Summon", "Sushi", "TalPresetATTACKS", "TalPresetLISTS", "Tasks", "Territory",
    "Tess", "TimeAway", "TotemInfo", "TowerInfo", "UpgVault", "WeeklyBoss",
];

// Haxe numbers each map it hands to a closure (__id__) and keeps bound closures on objects (hx__closures__): neither
// is save data. Infinity and NaN become null, as they do in the game's own JSON saves.
const dropHaxeFields = (key, value) => (key === "__id__" || key === "hx__closures__" ? undefined : value);

/**
 * The save as it is now, as JSON: `{ character, players, save }`, `character` being the one in play.
 * @returns {string}
 */
export function readSave() {
    const save = {};
    for (const key of SAVE_KEYS) if (key in gga) save[key] = gga[key];
    return JSON.stringify({ character: gga.UserInfo[0], players: gga.GetPlayersUsernames, save }, dropHaxeFields);
}

// Item amounts are whole numbers; a fraction in one breaks the item (#411).
const AMOUNT_KEYS = new Set(["ItemQuantity", "ChestQuantity", "EquipmentQuantity"]);
// Lists the game keeps gaps in: Holes[9] holds slots 10 to 29 empty until their features open (the test account, game
// version 144), and the game reads them as 0.
// ponytail: grown from what real saves show; add a key here when its gaps turn out to be the game's own.
const GAPS_BY_DESIGN = new Set(["Holes"]);
// A check lists this many problems; the rest are only counted.
const PROBLEMS_SHOWN = 60;

/**
 * The help report's check (#411): broken values in the saved keys only, read live (a save copy turns NaN and Infinity
 * into null). Values the game works out again each frame are left out: players zeroed those, and they came back.
 * Paths only, never values, besides the one number a hand rule names. The server swaps the names for "Character N".
 * A run of neighbours with the same problem (every vial at 20, a row of NaNs) is one problem: "CauldronInfo[4][0…86]",
 * with its `count`.
 * @returns {{ gameVersion: any, character: string, players: string[], guild: any, problems: Array<{ path: string, what: string, limit: string, count: number }>, total: number }}
 */
export function checkSave() {
    const problems = [];
    let total = 0;
    const add = (path, what, limit = "") => {
        total++;
        const [, list, index] = /^(.*)\[(\d+)\]$/.exec(path) ?? [];
        const last = problems[problems.length - 1];
        if (list && last?.list === list && last.what === what && last.limit === limit && last.to === index - 1) {
            last.to++;
            last.count++;
            last.path = `${list}[${last.from}…${last.to}]`;
        } else if (problems.length < PROBLEMS_SHOWN)
            problems.push({
                path,
                what,
                limit,
                count: 1,
                ...(list && { list, from: Number(index), to: Number(index) }),
            });
    };
    // The character in play's own entry in PlayerDATABASE holds its live keys, which are checked as they are: walking
    // it too would name every problem twice.
    const inPlay = gga.UserInfo[0];
    const visited = new Set();
    const walk = (node, keys, amount, gaps) => {
        if (typeof node === "number") {
            if (Number.isNaN(node)) add(buildPath(keys), "is NaN");
            else if (!Number.isFinite(node)) add(buildPath(keys), `is ${node}`);
            else if (amount && !Number.isInteger(node))
                add(buildPath(keys), "has a fraction", "Item amounts are whole");
            return;
        }
        if (!node || typeof node !== "object" || visited.has(node)) return;
        visited.add(node);
        if (Array.isArray(node)) {
            // An empty slot in a list of numbers, or an empty row in a list of rows (Research's rows 14 to 18).
            const filled = node.filter((value) => value !== null && value !== undefined);
            const numbers = filled.every((value) => typeof value === "number");
            if (
                filled.length < node.length &&
                filled.length &&
                (Array.isArray(filled[0]) || !gaps) &&
                (numbers || filled.every(Array.isArray))
            ) {
                // An empty row says the shape a filled one has, every value 0 (no values leave the save), so the
                // report shows what fills it: CauldronInfo[8][0] went null and the game threw on it.
                // ponytail: rows of numbers only, and only when that shape is short; a deeper or longer one isn't said.
                const shape =
                    Array.isArray(filled[0]) && JSON.stringify(filled[0], (k, v) => (typeof v === "number" ? 0 : v));
                const like = shape && /^[[\]0,]+$/.test(shape) && shape.length <= 80 ? `A filled one: ${shape}` : "";
                for (let i = 0; i < node.length; i++)
                    if (node[i] === null || node[i] === undefined)
                        add(buildPath([...keys, String(i)]), "is empty", like);
            }
            for (let i = 0; i < node.length; i++) walk(node[i], [...keys, String(i)], amount, gaps);
            return;
        }
        for (const key of Object.keys(node))
            if (
                key !== "__id__" &&
                key !== "hx__closures__" &&
                !(keys.length === 2 && keys[0] === "PlayerDATABASE" && key === inPlay)
            )
                walk(node[key], [...keys, key], amount || AMOUNT_KEYS.has(key), gaps);
    };
    for (const key of SAVE_KEYS) {
        if (!(key in gga)) continue;
        const value = gga[key];
        walk(value, [key], AMOUNT_KEYS.has(key), GAPS_BY_DESIGN.has(key));
        // Hand rules for shapes that broke saves. The game has no single right shape: these are the known breaks.
        if (key === "FarmPlot" && Array.isArray(value) && value.length > 36)
            add(key, `has ${value.length} rows`, "At most 36");
        if (key === "FarmCrop" && Array.isArray(value)) add(key, "is a list", "Should be a map");
        // The game crowns a vial at 13 and stops its upgrades there (N.js: 13 <= CauldronInfo[4][i]).
        if (key === "CauldronInfo" && Array.isArray(value?.[4]))
            value[4].forEach((level, i) => level > 13 && add(`${key}[4][${i}]`, `is ${level}`, "Vials go up to 13"));
    }
    return {
        gameVersion: gga.OptionsListAccount[241],
        character: gga.UserInfo[0],
        players: [...gga.GetPlayersUsernames],
        guild: gga.OptionsListAccount[37],
        problems: problems.map(({ path, what, limit, count }) => ({ path, what, limit, count })),
        total,
    };
}

let pending = null;

/** Keep the save the game just sent to the cloud until the server takes it; a newer one replaces it. */
export function captureSaveCopy() {
    try {
        pending = { time: Date.now(), json: readSave() };
    } catch (error) {
        // The copy must never break the game's save: the server reports this as a warning.
        pending = { time: Date.now(), error: String(error?.message ?? error) };
    }
}

/**
 * The newest copy the server hasn't taken yet, or null. Taking it clears it.
 * @returns {{ time: number, json?: string, error?: string } | null}
 */
export function takeSaveCopy() {
    const copy = pending;
    pending = null;
    return copy;
}
