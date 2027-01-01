/**
 * Save copies (#32), the game side: turn the save into JSON and keep the newest one until the server takes it.
 *
 * The hook on the game's cloud save (hooks/firebase.js) calls captureSaveCopy() right after each save. The page
 * makes no network calls, so the copy waits here; the injector's server pulls it over CDP with takeSaveCopy() and
 * writes it to disk (src/modules/saveCopies.js). readSave() gives the server the save as it is now, for a compare.
 */

import { behavior, cList, events, gameContext, gga, itemDefs, monsterDefs } from "./globals.js";
import { cheatConfig } from "./state.js";
import { buildPath } from "../utils/traverse.js";
import { getPlayerExpRequired } from "../helpers/player.js";
import { checkMagnifiers } from "../helpers/magnifiers.js";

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
// is save data. The closures are functions, which JSON leaves out, so that object is always empty here. Both are cut from
// the finished text: a JSON.stringify filter runs once per value of the save, 3 times as slow, in the middle of play. Text
// in the save can't match, its quotes are escaped. Each match is one whole field with one comma beside it, so the text
// stays valid JSON. Infinity and NaN become null, as they do in the game's own JSON saves.
const HAXE_FIELD = '"(?:__id__":\\d+(?=[,}])|hx__closures__":\\{\\})';
const HAXE_FIELDS = new RegExp(`${HAXE_FIELD},|,?${HAXE_FIELD}`, "g");

/**
 * The save as it is now, as JSON: `{ character, players, save }`, `character` being the one in play.
 * @returns {string}
 */
export function readSave() {
    const save = {};
    for (const key of SAVE_KEYS) if (key in gga) save[key] = gga[key];
    return JSON.stringify({ character: gga.UserInfo[0], players: gga.GetPlayersUsernames, save }).replace(
        HAXE_FIELDS,
        ""
    );
}

// Item amounts are whole numbers from 0; anything else breaks the item (#411), and a worn or held item with a broken one
// stops the game's bottom bar. Each list of amounts, with the list of what its slots hold.
const ORDER_OF = new Map([
    ["ItemQuantity", "InventoryOrder"],
    ["ChestQuantity", "ChestOrder"],
    ["EquipmentQuantity", "EquipmentOrder"],
]);
// What a slot without an item holds.
const NO_ITEM = new Set(["Blank", "LockedInvSpace"]);
// Lists the game keeps gaps in: Holes[9] holds slots 10 to 29 empty until their features open (the test account, game
// version 144), and the game reads them as 0.
// ponytail: grown from what real saves show; add a key here when its gaps turn out to be the game's own.
const GAPS_BY_DESIGN = new Set(["Holes"]);
// Lists longer than what the game keeps in them: CauldronInfo[6] holds the 4 liquids, and nothing after them counts (the
// game stops at 4 and reads an empty place as 0). By path, the length that counts.
const USED_LENGTH = new Map([["CauldronInfo[6]", 4]]);
// A check lists this many problems; the rest are only counted.
const PROBLEMS_SHOWN = 60;
// The scenes the game treats as having no player (helpers/wardrobe/perfect.js has the same two).
const NO_PLAYER_SCENES = new Set(["PlayerSelect", "PlayerSwap"]);
// Worn, these mark the account (the game's check at play start, game version 145).
const DEV_ITEMS = ["EquipmentCape1", "EquipmentWeapons2", "Trophy4", "TestObj5", "TestObj16"];

// The kind of slot an amount sits in, by the list it's in.
const SLOTS = { ItemQuantity: "inventory", ChestQuantity: "chest", ChestOrder: "chest" };
const EQUIPMENT_ROWS = ["equipment", "tool", "food"];
const STAMP_LETTERS = "ABC";

const isMissing = (value) => value === null || value === undefined;

/**
 * A row of RoyalMaps that stopped halfway: it is [kills] until an outpost is built and 13 values from then on, but the
 * game gives units 5 and up their rank EXP without checking that their outpost is built (N.js: _customEvent_CollectAll):
 * [kills, null, null, x, y, z]. It takes such a row for built, so kills there stop counting and nothing can be built.
 * Building writes a row whole, so a shorter one was never built. With 12 values only one without both levels ([1], [2])
 * counts, so an outpost that merely lost a value is never taken for one of these.
 */
const isHalfBuilt = (row) =>
    row?.length > 1 && (row.length < 12 || (row.length === 12 && isMissing(row[1]) && isMissing(row[2])));

/**
 * What puts a half built outpost right, or a row that isn't there: back to its kills, never a free outpost. Units based
 * there would break it again the next time the game's map opens, so they move to the first built outpost of the same
 * world, as the game moved the units off the maps it cleared itself (its DoOnceREAL 412 step). Without one a half built
 * outpost has no fix yet; a missing row still gets its own, as the game's play start stops on it.
 */
const outpostFix = (rows, map) => {
    const row = rows[map];
    const world = Math.floor(map / 50);
    const built = rows.findIndex(
        (other, m) => Math.floor(m / 50) === world && other?.length > 11 && !isHalfBuilt(other)
    );
    const units = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((w) =>
        Array.from(gga.RoyalG?.[7 + 2 * w] ?? []).flatMap((home, i) =>
            Number(home) === map && Number(gga.RoyalG[6 + 2 * w]?.[i]) > 4
                ? [{ path: `gga.RoyalG[${7 + 2 * w}][${i}]`, value: built, expect: home, together: true }]
                : []
        )
    );
    const moves = built < 0 ? [] : units;
    const write = (value, expect) => [{ path: `gga.RoyalMaps[${map}]`, value, expect, together: true }, ...moves];
    if (isMissing(row)) {
        // Where an outpost can be, kills count from [0] only.
        const canBuild = Number(events(579)._customBlock_RoyalG("HasOutpost", map, 0)) === 1;
        return { limit: moves.length ? "Fix moves its units" : "", fix: write(canBuild ? [0] : [], null) };
    }
    if (units.length && built < 0) return { limit: `Build another outpost in World ${world + 1} first`, fix: null };
    const kills = Number(row[0]);
    return {
        limit: `Fix keeps its kills${moves.length ? " and moves its units" : ""}`,
        fix: write(
            [Number.isFinite(kills) && kills > 0 ? kills : 0],
            Array.from(row, (value) => value ?? null)
        ),
    };
};

/**
 * Where a problem is, as the Support page says it (#411): the slot, vial, stamp or account option, with the game's own
 * name for it (raw, as the game writes it); null where there is no such place (the page names the system). A run
 * ("ItemQuantity[1…3]") is the places `n` to `to`, without a name. Another character's value says whose.
 * @returns {{ kind: string, n: number, to?: number, name?: string, tab?: number, owner?: string } | null}
 */
const placeOf = (path) => {
    const [, owner, rest] = /^(?:PlayerDATABASE\.h\.(\w+)\.h\.)?(.*)$/.exec(path);
    const from = owner ? gga.PlayerDATABASE.h[owner]?.h : gga;
    const at = (pattern) => pattern.exec(rest)?.slice(1);
    const run = (first, last) => ({ n: Number(first) + 1, ...(last && { to: Number(last) + 1 }) });
    const item = (code, last) => (!last && code && !NO_ITEM.has(code) ? { name: itemDefs[code]?.h.displayName } : {});
    let place = null;
    let found;
    if ((found = at(/^(ItemQuantity|ChestQuantity|ChestOrder)\[(\d+)(?:…(\d+))?\]$/))) {
        const code = from?.[ORDER_OF.get(found[0]) ?? found[0]]?.[found[1]];
        place = { kind: SLOTS[found[0]], ...run(found[1], found[2]), ...item(code, found[2]) };
    } else if ((found = at(/^EquipmentQuantity\[(\d)\]\[(\d+)(?:…(\d+))?\]$/)) && EQUIPMENT_ROWS[found[0]]) {
        const code = from?.EquipmentOrder?.[found[0]]?.[found[1]];
        place = { kind: EQUIPMENT_ROWS[found[0]], ...run(found[1], found[2]), ...item(code, found[2]) };
    } else if ((found = at(/^CauldronInfo\[4\]\[(\d+)(?:…(\d+))?\]$/))) {
        const name = !found[1] && cList.AlchemyDescription[4]?.[found[0]]?.[0];
        place = { kind: "vial", ...run(found[0], found[1]), ...(name && { name }) };
    } else if ((found = at(/^StampLevel\[([012])\]\[(\d+)(?:…(\d+))?\]$/))) {
        const code = `Stamp${STAMP_LETTERS[found[0]]}${Number(found[1]) + 1}`;
        place = { kind: "stamp", tab: Number(found[0]), ...run(found[1], found[2]), ...item(code, found[2]) };
    } else if ((found = at(/^RoyalMaps\[(\d+)\](?:\[|$)/)))
        place = { kind: "outpost", n: Number(found[0]) + 1, name: cList.MapDispName[found[0]] };
    else if ((found = at(/^OptionsListAccount\[(\d+)\]$/))) place = { kind: "option", n: Number(found[0]) };
    else if ((found = at(/^GetPlayersUsernames\[(\d+)(?:…(\d+))?\]$/)))
        place = { kind: "character", ...run(...found), ...(!found[1] && { name: gga.GetPlayersUsernames[found[0]] }) };
    return place && { ...place, ...(owner && { owner }) };
};

const HIDES = "Makes the game's windows disappear";
const CHEST_TAB = 24;
const PLAYERS_PAGE = 6;

/**
 * What makes the game's Codex, Players, Menu and Storage windows disappear, without the injector too. One script draws
 * them all, and its start on each map (N.js: ActorEvents_116's init, game version 146) ends without a word at the first
 * picture or monster that isn't there: nothing of it listens then. Each value is read here the way the init reads it, and
 * only what is sure to end it is listed. An item in another storage tab, or a character on another Players page, ends it
 * once that tab or page was opened, so those count too.
 * The amounts in storage end it as well when they aren't whole: checkAmount lists those.
 * @param {(path: string, what: string, limit?: string, fix?: object | object[] | null) => void} add - checkSave's
 * @param {boolean} playing - Whether a character is in play: before that its own values aren't there yet
 */
const checkWindows = (add, playing) => {
    const files = gameContext["lime.utils.Assets"];
    const known = new Map();
    // The game's own list of its files: nothing is loaded. What isn't there reads as "null", as the game writes it.
    const drawn = (name) =>
        known.get(name) ?? known.set(name, files.exists(`assets/data/${name ?? null}.png`)).get(name);
    const number = (value) => Number(value) || 0;
    const only = (path, value, expect) => ({ path: `gga.${path}`, value, expect: expect ?? null, together: true });

    (gga.ChestOrder ?? []).forEach((item, i) => {
        if (drawn(item)) return;
        const stats = gga.ChestMap?.[i];
        add(
            `ChestOrder[${i}]`,
            itemDefs[item] ? "holds an item without a picture" : "holds an item that doesn't exist",
            `${HIDES}. Fix empties the slot`,
            // As the game empties a slot.
            [
                only(`ChestOrder[${i}]`, "Blank", item),
                only(`ChestQuantity[${i}]`, 0, gga.ChestQuantity?.[i]),
                ...(Object.keys(stats?.h ?? {}).length ? [only(`ChestMap[${i}]`, { h: {} }, stats)] : []),
            ]
        );
    });

    const inPlay = gga.UserInfo[0];
    const options = gga.OptionsList ?? [];
    const page = PLAYERS_PAGE * number(options[14]);
    // An AFK target the init can draw: its kind's icon and its face.
    const canFight = (target) => {
        const monster = monsterDefs[target]?.h;
        if (target === "Nothing") return true;
        const face = monster?.MonsterFace;
        return (
            Boolean(monster) &&
            drawn(gga.CustomMaps.h.AFKicons.h[monster.AFKtype]) &&
            drawn(Number(face) === 0 ? `${target}_x1` : `Mface${face ?? null}`)
        );
    };
    gga.GetPlayersUsernames.forEach((name, i) => {
        if (name === inPlay) return;
        const record = gga.PlayerDATABASE.h[name]?.h;
        if (!record) {
            if (playing && i >= page && i < page + PLAYERS_PAGE)
                add(`GetPlayersUsernames[${i}]`, "has nothing saved", HIDES);
            return;
        }
        const at = (key) => buildPath(["PlayerDATABASE", "h", name, "h", key]);
        if (!drawn(`ClassIcons${Math.round(number(record.CharacterClass))}`))
            add(at("CharacterClass"), "is no class", HIDES);
        // The game itself puts mushG where none is saved ("_"), so that is the right one here too. The save hook sends
        // it to the cloud (otherCharacters.js).
        const target = record.AFKtarget ?? "_";
        if (target !== "_" && !canFight(target))
            add(at("AFKtarget"), "is no monster", `${HIDES}. Fix sets it to Green Mushrooms`, [
                only(at("AFKtarget"), "mushG", target),
            ]);
    });
    if (!playing) return;

    const account = gga.OptionsListAccount;
    const family = gga.FamilyValuesMap?.h ?? {};
    const set = (path, value, expect) => [only(path, value, expect)];
    const slots = gga.ChestQuantity?.length ?? 0;
    const first = Math.trunc(CHEST_TAB * number(options[3]));
    if (first < 0 || first + CHEST_TAB > slots)
        add(
            "OptionsList[3]",
            "is no storage tab",
            HIDES,
            slots < CHEST_TAB ? null : set("OptionsList[3]", 0, options[3])
        );
    if (page < 0) add("OptionsList[14]", "is no players page", HIDES, set("OptionsList[14]", 0, options[14]));

    // Only what isn't a monster at all: in a fight the game itself sets this to bosses it has no AFK picture for.
    if (gga.AFKtarget !== "Nothing" && !monsterDefs[gga.AFKtarget]) {
        const record = gga.PlayerDATABASE.h[inPlay]?.h;
        const own = buildPath(["PlayerDATABASE", "h", inPlay, "h", "AFKtarget"]);
        add("AFKtarget", "is no monster", `${HIDES}. Fix clears it`, [
            only("AFKtarget", "Nothing", gga.AFKtarget),
            ...(record && !canFight(record.AFKtarget) ? [only(own, "Nothing", record.AFKtarget)] : []),
        ]);
    }
    if (!drawn(`ClassIcons${Math.round(number(gga.CharacterClass))}`)) add("CharacterClass", "is no class", HIDES);
    const canAttack = (row) => [0, 1, 2, 3, 4, 5].every((i) => row && drawn(`UISkillIcon${row[i] ?? null}`));
    if (!canAttack(gga.AttackLoadout?.[Math.max(0, Math.trunc(number(options[1])))]))
        add(
            "OptionsList[1]",
            "is no attack page",
            HIDES,
            canAttack(gga.AttackLoadout?.[0]) ? set("OptionsList[1]", 0, options[1]) : null
        );

    // The score is drawn sign by sign. What is no number at all is a problem of its own already.
    const score = family.MinigameHiscores?.[0];
    if (
        (Number.isFinite(score) || typeof score === "string") &&
        ![...String(score)].every((sign) => drawn(`${sign}_s`))
    ) {
        const path = "FamilyValuesMap.h.MinigameHiscores[0]";
        const whole = Math.floor(number(score));
        add(path, "is no whole number", HIDES, set(path, /^\d+$/.test(whole) ? whole : 0, score));
    }
    // 160 servers a page of tabs. The one picked for the next start is saved as its number plus 1.
    const hasServer = (server) => drawn(`menuservertab${8 + 8 * Math.floor(number(server) / 160)}`);
    if (!hasServer(family.WorldSelected))
        add("FamilyValuesMap.h.WorldSelected", "is no server", HIDES, [
            only("FamilyValuesMap.h.WorldSelected", 1, family.WorldSelected),
            ...(account[61] && !hasServer(account[61] - 1) ? [only("OptionsListAccount[61]", 0, account[61])] : []),
        ]);
    const language = number(account[153]);
    if (language >= 3 && !drawn(`uiqT${gga.Number2Letter[Math.round(language - 3)] ?? null}1`))
        add("OptionsListAccount[153]", "is no language", HIDES, set("OptionsListAccount[153]", 0, account[153]));
    for (const [index, button] of [
        [1, 1],
        [18, 6],
    ])
        if (!drawn(`ChestB${Math.round(number(account[index]) + button)}`))
            add(
                `OptionsListAccount[${index}]`,
                "is no storage button",
                HIDES,
                set(`OptionsListAccount[${index}]`, 0, account[index])
            );
};

/**
 * The shadowban (#411): null when the flag is clear, or the game's reasons that still hold (it sets the flag again
 * for them). The flag is OptionsListAccount[26], 0 when clear. The unban cheat makes it read 0 and the cloud save
 * writes that 0, so with unban on there is no shadowban to show.
 */
const shadowban = () => {
    if (cheatConfig.unban || !gga.OptionsListAccount[26]) return null;
    const stats = gga.PersonalValuesMap?.h?.StatList ?? [];
    const worn = gga.EquipmentOrder?.[0] ?? [];
    const why = [
        gga.Lv0?.[0] > 2999 && "Level over 2999",
        gga.GemsOwned > 1e6 && "Over 1,000,000 gems",
        [0, 1, 2, 3].some((i) => stats[i] > 1e9) && "A stat over 1,000,000,000",
        DEV_ITEMS.some((item) => worn.includes(item)) && "A dev item worn",
    ].filter(Boolean);
    return { why };
};

// Far more EXP than a character gets, and still a number after the game's own sums with it.
const UNREACHED_EXP = 1e300;
/**
 * The fix of a broken "EXP to the next level": skill i's (0 is the class), of the character in play or, by its record,
 * of another one (otherCharacters.js saves those). Never 0: the game would raise the level at once and work out the same
 * broken need again. From class level 16,057 on that need is Infinity in the game itself, so it becomes one that is
 * never reached: the character keeps its level.
 */
const expNeedFix = (keys, expect) => {
    const i = Number(keys[keys.length - 1]);
    const levels = keys.length === 2 ? gga.Lv0 : gga.PlayerDATABASE.h[keys[2]].h.Lv0;
    const fix = (value) => [{ path: `gga.${buildPath(keys)}`, value, expect }];
    // A skill not started yet (0 or -1), or a broken level, needs what the first level does, so it can still level.
    const level = Number(levels?.[i]);
    try {
        return ["", fix(getPlayerExpRequired(i, level > 1 ? level : 1))];
    } catch {
        return [`The ${i ? "skill" : "class"} level is too high for the game to count`, fix(UNREACHED_EXP)];
    }
};

/**
 * The account check (#411), for the Support page and the help report: broken values in the saved keys only, read live
 * (a save copy turns NaN and Infinity into null). Values the game works out again each frame are left out: players
 * zeroed those, and they came back. Paths only, never values, besides the one number a hand rule names. The server
 * swaps the names for "Character N" in the report. A run of neighbours with the same problem (every vial at 20, a row of
 * NaNs) is one problem: "CauldronInfo[4][0…86]", with its `count`.
 * A problem the page can fix by itself carries `fix`: the writes for writeGamePaths, each guarded by the broken value
 * (`expect`). Mostly single values of the character in play or the account: NaN and Infinity become 0 (the EXP a level
 * needs what expNeedFix says), a vial over 13
 * becomes 13, an outpost's link to nothing is taken off, a half built one goes back to its kills. An item amount's fraction is rounded down, and one that is no number (text, empty), or below 0, becomes 0;
 * any item amount becomes 1 at least while its slot still holds an item. What hides the game's windows is checkWindows'. Another
 * character's values (in PlayerDATABASE) are only saved while that character plays, so they get no fix here, but for the
 * AFK target and the EXP a level needs, which the save hook sends.
 * @returns {{ gameVersion: any, character: string, players: string[], guild: any, inPlay: boolean, shadowban: { why: string[] } | null, problems: Array<{ path: string, what: string, limit: string, count: number, fix?: Array<{ path: string, value: any, expect: any, together?: boolean }> }>, total: number }}
 */
export function checkSave() {
    const problems = [];
    let total = 0;
    const add = (path, what, limit = "", fix = null) => {
        total++;
        // A plain path (words and indexes) outside PlayerDATABASE is one the game's path writer reaches and saves.
        const plain = !path.startsWith("PlayerDATABASE") && /^\w+(\.\w+|\[\d+\])*$/.test(path);
        const entry = Array.isArray(fix) ? fix : fix && plain && [{ path: `gga.${path}`, ...fix }];
        // Two whole outposts are two places, never a run, and a run of stored items ends with its tab.
        const [, list, index] = /^(?!RoyalMaps\[\d+\]$)(.*)\[(\d+)\]$/.exec(path) ?? [];
        const last = problems[problems.length - 1];
        if (
            list &&
            last?.list === list &&
            last.what === what &&
            last.limit === limit &&
            last.to === index - 1 &&
            !(list === "ChestOrder" && index % CHEST_TAB === 0) &&
            !last.fix === !entry
        ) {
            last.to++;
            last.count++;
            last.path = `${list}[${last.from}…${last.to}]`;
            if (entry) last.fix.push(...entry);
        } else if (problems.length < PROBLEMS_SHOWN)
            problems.push({
                path,
                what,
                limit,
                count: 1,
                ...(entry && { fix: entry }),
                // Another character's value with a fix: the fix shows while that character plays.
                ...(fix && !entry && path.startsWith("PlayerDATABASE.h.") && { switchTo: path.split(".")[2] }),
                ...(list && { list, from: Number(index), to: Number(index) }),
            });
    };
    // The character in play's own entry in PlayerDATABASE holds its live keys, which are checked as they are: walking
    // it too would name every problem twice.
    const inPlay = gga.UserInfo[0];
    const playing = gga.GetPlayersUsernames.includes(inPlay) && !NO_PLAYER_SCENES.has(behavior.getCurrentSceneName());
    checkWindows(add, playing);
    const visited = new Set();
    /** An item amount: whole and 0 or more is healthy, also as text, which the game reads as the number. */
    const checkAmount = (node, keys) => {
        const text = typeof node === "string";
        const number = text ? (node.trim() ? Number(node) : NaN) : node;
        if (Number.isInteger(number) && number >= 0) return;
        const what =
            (node ?? null) === null
                ? "is empty"
                : text && !Number.isFinite(number)
                  ? "is not a number"
                  : !Number.isFinite(number)
                    ? `is ${number}`
                    : number < 0
                      ? "is below 0"
                      : "has a fraction";
        const held = keys.reduce((at, key) => at?.[ORDER_OF.get(key) ?? key], gga);
        const least = held && !NO_ITEM.has(held) ? 1 : 0;
        add(buildPath(keys), what, what === "has a fraction" ? "Item amounts are whole" : "", {
            value: Number.isFinite(number) ? Math.max(least, Math.floor(number)) : least,
            expect: node ?? null,
        });
    };
    const walk = (node, keys, amount, gaps) => {
        if (amount && (typeof node === "number" || typeof node === "string")) return checkAmount(node, keys);
        if (typeof node === "number") {
            // An outpost's link (below) of 0 is a node: none is -1.
            const value = keys[0] === "RoyalMaps" && (keys[2] === "8" || keys[2] === "9") ? -1 : 0;
            if (Number.isFinite(node)) return;
            const isNeed = keys[keys.length - 2] === "ExpReq0";
            add(buildPath(keys), `is ${node}`, ...(isNeed ? expNeedFix(keys, node) : ["", { value, expect: node }]));
            return;
        }
        if (!node || typeof node !== "object" || visited.has(node)) return;
        visited.add(node);
        if (Array.isArray(node)) {
            // An empty slot in a list of numbers, or an empty row in a list of rows (Research's rows 14 to 18).
            const filled = node.filter((value) => value !== null && value !== undefined);
            const numbers = filled.every((value) => typeof value === "number");
            const amounts = amount && !filled.some(Array.isArray);
            if (
                !amounts &&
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
                const used = USED_LENGTH.get(buildPath(keys)) ?? node.length;
                for (let i = 0; i < used; i++)
                    if (node[i] === null || node[i] === undefined)
                        add(buildPath([...keys, String(i)]), "is empty", like);
            }
            for (let i = 0; i < node.length; i++)
                if (amounts && filled.length && (node[i] ?? null) === null) checkAmount(node[i], [...keys, String(i)]);
                else walk(node[i], [...keys, String(i)], amount, gaps);
            return;
        }
        for (const key of Object.keys(node))
            if (
                key !== "__id__" &&
                key !== "hx__closures__" &&
                !(keys.length === 2 && keys[0] === "PlayerDATABASE" && key === inPlay)
            )
                walk(node[key], [...keys, key], amount || ORDER_OF.has(key), gaps);
    };
    for (const key of SAVE_KEYS) {
        if (!(key in gga)) continue;
        const value = gga[key];
        const outposts = key === "RoyalMaps" && Array.isArray(value) ? value : null;
        // The entire row was checked, including the 80 we keep. Don't count each gap again.
        if (key === "Research" && Array.isArray(value) && checkMagnifiers(value, add)) visited.add(value[5]);
        // An outpost's row that is broken as a whole is one problem, named below, not one per value.
        walk(
            outposts ? Array.from(outposts, (row) => (isMissing(row) || isHalfBuilt(row) ? [] : row)) : value,
            [key],
            ORDER_OF.has(key),
            GAPS_BY_DESIGN.has(key)
        );
        // Hand rules for shapes that broke saves. The game has no single right shape: these are the known breaks.
        if (key === "FarmPlot" && Array.isArray(value) && value.length > 36)
            add(key, `has ${value.length} rows`, "At most 36");
        if (key === "FarmCrop" && Array.isArray(value)) add(key, "is a list", "Should be a map");
        // The game crowns a vial at 13 and stops its upgrades there (N.js: 13 <= CauldronInfo[4][i]).
        if (key === "CauldronInfo" && Array.isArray(value?.[4]))
            value[4].forEach(
                (level, i) =>
                    Number.isFinite(level) &&
                    level > 13 &&
                    add(`${key}[4][${i}]`, `is ${level}`, "Vials go up to 13", { value: 13, expect: level })
            );
        // Array.from: a gap counts as a row that isn't there too.
        Array.from(outposts ?? []).forEach((row, map) => {
            if (!isMissing(row) && !isHalfBuilt(row)) return;
            const { limit, fix } = outpostFix(outposts, map);
            add(`${key}[${map}]`, isMissing(row) ? "has nothing saved" : "is half built", limit, fix);
        });
        // An outpost's two links ([8], [9], -1 for none): a depot or a savage ([10] is 0 or 2) links to a resource node, a
        // support camp (1) to an outpost, as 1000 + its map. A depot left on 1015 stops the game's collecting from then on.
        if (outposts)
            outposts.forEach((row, map) => {
                if (!(row?.length > 2) || isHalfBuilt(row)) return;
                const camp = row[10] === 1;
                for (const i of [8, 9])
                    if (
                        row[i] >= 0 &&
                        Number.isFinite(row[i]) &&
                        !(camp ? cList.MapDetails[row[i] - 1000] : cList.RoyalResources[row[i]]?.[3] >= 0)
                    )
                        add(
                            `${key}[${map}][${i}]`,
                            `links to something that isn't ${camp ? "an outpost" : "a node"}`,
                            "",
                            {
                                value: -1,
                                expect: row[i],
                            }
                        );
            });
    }
    return {
        gameVersion: gga.OptionsListAccount[241],
        character: gga.UserInfo[0],
        players: [...gga.GetPlayersUsernames],
        guild: gga.OptionsListAccount[37],
        inPlay: playing,
        shadowban: shadowban(),
        problems: problems.map(({ path, what, limit, count, fix, switchTo }) => ({
            path,
            place: placeOf(path),
            what,
            limit,
            count,
            ...(fix && { fix }),
            ...(switchTo && { switchTo }),
        })),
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
