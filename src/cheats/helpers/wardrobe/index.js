/**
 * Wardrobe (VoidKitten's #2, #101): what the Wardrobe page reads through readComputed("wardrobe", name, args).
 * Nothing here changes the game (the preview puts its plan on only while it reads the food capacity, see
 * foodCapacityWith): the page saves a plan's writes through writeManyVerified (so the change log can undo them), then
 * runs `wide wardrobestats`, which works the stats out again (recalculateEquipped).
 */
import { cList, events, gga, itemDefs } from "../../core/globals.js";
import { cheatState } from "../../core/state.js";
import { monitor } from "../../core/valueMonitor.js";
import { parsePath } from "../../utils/pathResolver.js";
import { characterInPlay, craftingBonuses, perfectEquippedWrites, perfectFoodWrites } from "./perfect.js";
import { countObols, readObolTotals, setObolTotals } from "./obols.js";
import { equippedSpecialRolls } from "./special.js";
import { equipmentWorld } from "./stones.js";
import {
    planWardrobe,
    keychainRoll,
    foodStackLimits,
    foodStackWrites,
    isGoldenFood,
    WARDROBE_PARTS,
} from "./planner.js";
import { wardrobeClass, wardrobeGroup, wardrobePresets, primaryStats } from "./presets.js";
import { comparedUnit, compareReadings, readComparedStat, readComparedStats, wardrobeActivity } from "./compare.js";

const foodCapacity = () => Math.floor(events(12)._customBlock_MaxCapacity("cFood"));

/**
 * What `run(putOn)` reads with other gear on: `putOn(writes)` puts a plan on and works the stats out, as Equip does, and
 * at the end every value goes back and the stats are worked out again. It is one synchronous call: no game frame, save,
 * map change or other cheat runs meanwhile.
 *
 * The game counts the armor sets worn once and keeps the count, and where the player bought their unlock, counting a set
 * unlocks it for good (OptionsListAccount[379]). `putOn` counts them anew, for the gear that is on (with no writes: for
 * what is worn), and the count and the unlocked sets go back too, so looking at a loadout never unlocks its set. The
 * totals of the obols (obols.js) are counted and go back the same way.
 */
function tryOn(run) {
    const taken = [];
    const { SetBonusTOTz: sets } = gga.DNSM.h;
    const unlocked = gga.OptionsListAccount[379];
    const obols = readObolTotals();
    const putOn = (writes) => {
        for (const { path, value } of writes) {
            const keys = parsePath(path);
            const parent = keys.slice(0, -1).reduce((node, key) => node[key], gga);
            const key = keys[keys.length - 1];
            taken.push([parent, key, parent[key]]);
            // As the page sends it: a copy the game can't share with the plan.
            parent[key] = JSON.parse(JSON.stringify(value));
        }
        recalculateEquipped();
    };
    // A Watch on one of these values (Search) would log gear that was never worn.
    return monitor.quietly(() => {
        try {
            return run(putOn);
        } finally {
            for (const [parent, key, old] of taken.reverse()) parent[key] = old;
            if (sets) gga.DNSM.h.SetBonusTOTz = sets;
            else delete gga.DNSM.h.SetBonusTOTz;
            gga.OptionsListAccount[379] = unlocked;
            setObolTotals(obols);
            recalculateStats();
        }
    });
}

/** The food capacity the character will have once `writes` land (#336): the game works it out from what is worn. */
const foodCapacityWith = (writes) =>
    writes.length
        ? tryOn((putOn) => {
              putOn(writes);
              return foodCapacity();
          })
        : foodCapacity();

/** The largest golden food stack recorded for the character in play, from the page's saved `goldenFood` map. */
const recorded = (goldenFood, character) => {
    const value = Number(goldenFood?.[character]) || 0;
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
};

/** The parts a loadout changes: every one unless switched off (false) on the Wardrobe page. */
export const wardrobeParts = (parts) =>
    Object.fromEntries(WARDROBE_PARTS.map((part) => [part, parts?.[part] !== false]));

/** The parts a loadout changes: those switched on, and of a loadout that names its own parts, only those. */
export const loadoutParts = (preset, parts) => {
    const on = wardrobeParts(parts);
    if (!preset.parts) return on;
    return Object.fromEntries(WARDROBE_PARTS.map((part) => [part, on[part] && preset.parts.includes(part)]));
};

function createPlan(loadout, parts) {
    const preset =
        typeof loadout === "string" ? wardrobePresets.find((p) => p.id === loadout) : validateSavedWardrobe(loadout);
    if (!preset) throw new Error("Unknown wardrobe loadout.");
    const plan = planOf(preset, parts);
    if (!preset.or) return plan;
    // Two sets for one goal: the one that brings this account more, with the goal's own name.
    const other = planOf(
        wardrobePresets.find((p) => p.id === preset.or),
        parts
    );
    const brings = ({ writes }) =>
        tryOn((putOn) => {
            putOn(writes);
            return readComparedStat(preset.main);
        });
    return brings(other) > brings(plan) ? { ...other, name: plan.name, presetId: plan.presetId } : plan;
}

function planOf(preset, parts) {
    return planWardrobe(
        gga,
        itemDefs,
        cList,
        preset,
        craftingBonuses(),
        (id) => events(12)._customBlock_RunCodeOfTypeXforThingY("CardLv", id),
        equippedSpecialRolls(
            preset.equipment.map((item) =>
                item === "Weapon" ? preset.weapons[wardrobeClass(Number(gga.CharacterClass))] : item
            ),
            true
        ),
        Boolean(cheatState.w3.prayer),
        loadoutParts(preset, parts)
    );
}

/** Who is in play, the loadouts their class can take, and the food stack sizes a loadout's food gets. */
export function wardrobeStatus({ goldenFood = {} } = {}) {
    const character = characterInPlay();
    const characterClass = Number(gga.CharacterClass);
    const baseClass = wardrobeClass(characterClass);
    return {
        character,
        characterClass,
        baseClass,
        world: equipmentWorld(gga),
        prayerCheat: Boolean(cheatState.w3.prayer),
        foodLimits: foodStackLimits(gga, itemDefs, foodCapacity(), recorded(goldenFood, character)),
        presets: wardrobePresets
            .filter((p) => p.classes.includes(baseClass) && (!p.classIds || p.classIds.includes(characterClass)))
            .map((p) => ({
                id: p.id,
                name: p.name,
                description: p.description,
                // The stat it is for, as Before and after names it: what wardrobeGain reads.
                main: p.main,
                group: wardrobeGroup(p),
                // The parts a loadout changes at most (a masterclass set: its gear); all when absent.
                ...(p.parts ? { parts: p.parts } : {}),
            })),
    };
}

/**
 * What applying `loadout` (a predefined loadout's id, or a saved loadout) would change, with only the `parts` switched
 * on (all by default). `fingerprint` changes when anything the plan depends on does, food eaten meanwhile aside: the
 * page applies only a plan whose fingerprint is the one it showed.
 */
export function wardrobePreview({ loadout, goldenFood = {}, parts, character } = {}) {
    characterInPlay(character);
    const plan = createPlan(loadout, parts);
    if (!gga.DNSM.h.TotStatMAP?.h || !gga.PixelHelperActor[6].behaviors.getBehavior("ActorEvents_312")._GenINFO[45]?.h)
        throw new Error("Game stat caches are not ready. Open Cards once, close it, and try again.");
    const foodLimits = foodStackLimits(
        gga,
        itemDefs,
        foodCapacityWith(plan.writes),
        recorded(goldenFood, plan.character)
    );
    const food = plan.sections.find((section) => section.title === "Food");
    food.quantities = food.items.map((_, slot) => {
        if (food.kept) return null;
        if (slot >= Number(gga.FoodSlotsOwned)) return null;
        if (plan.ownFood) {
            const path = `EquipmentQuantity[2][${slot}]`;
            return plan.writes.find((write) => write.path === path)?.value ?? Number(gga.EquipmentQuantity[2][slot]);
        }
        const id =
            plan.writes.find((write) => write.path === `EquipmentOrder[2][${slot}]`)?.value ||
            gga.EquipmentOrder[2][slot];
        return id === "Blank" ? null : isGoldenFood(itemDefs, id) ? foodLimits.golden : foodLimits.regular;
    });
    return {
        character: plan.character,
        name: plan.name,
        baseClass: plan.baseClass,
        world: plan.world,
        sections: plan.sections,
        notes: plan.notes,
        foodLimits,
        ownFood: plan.ownFood,
        writes: plan.writes,
        changes: plan.changes,
        worn: plan.worn,
        parts: plan.parts,
        fingerprint: JSON.stringify([
            plan.character,
            plan.parts,
            Number(gga.CharacterClass),
            plan.world,
            Boolean(cheatState.w3.prayer),
            // Not the saved copy of what the live one has: the game's own save brings it up to date at any moment.
            plan.writes.filter(({ path }) => !/^(EquipmentQuantity\[2\]|PlayerDATABASE\.)/.test(path)),
        ]),
    };
}

/** `read()` as worn, then with `loadout` and the food stacks Equip fills put on for the reading only. */
function readBothWays({ loadout, goldenFood = {}, parts, character: asked }, read) {
    const character = characterInPlay(asked);
    const plan = createPlan(loadout, parts);
    // The golden stack of what is worn now: the plan puts new food on at 1.
    const { golden } = foodStackLimits(gga, itemDefs, 0, recorded(goldenFood, character));
    return tryOn((putOn) => {
        // Worked out anew for what is worn too: the game's own counts may be older than the last change of gear.
        putOn([]);
        const before = read();
        let after = before;
        if (plan.changes) {
            putOn(plan.writes);
            if (plan.parts.food && !plan.ownFood) {
                const limits = foodStackLimits(gga, itemDefs, foodCapacity(), golden);
                putOn(foodStackWrites(gga, itemDefs, limits));
            }
            after = read();
        }
        return { character, changes: plan.changes, worn: plan.worn, before, after };
    });
}

/**
 * What `loadout` (with only the `parts` switched on) does to the stats of the character in play, against what it wears.
 * `character`: the one the page shows; another one in play is an error.
 */
export function wardrobeCompare(args = {}) {
    const { before, after, ...plan } = readBothWays(args, readComparedStats);
    return { ...plan, ...compareReadings(before, after, wardrobeActivity()) };
}

/**
 * The same for the one stat a predefined loadout is for (its `main`), and nothing else, so it is short: the page asks for
 * its goals one at a time, and the game runs on between two of them. A saved loadout is for no one stat: only how much it
 * changes, and whether it is on.
 */
export function wardrobeGain(args = {}) {
    const main = wardrobePresets.find(({ id }) => id === args.loadout)?.main;
    if (!main) {
        const character = characterInPlay(args.character);
        const plan = createPlan(args.loadout, args.parts);
        return { character, changes: plan.changes, worn: plan.worn };
    }
    const unit = comparedUnit(main);
    return { ...readBothWays(args, () => readComparedStat(main)), label: main, ...(unit ? { unit } : {}) };
}

/**
 * After a loadout landed and `wide wardrobestats` ran: each equipped food stack set to its limit. `character` is the
 * one the loadout was planned for; another one in play gets nothing.
 */
export function wardrobeFood({ goldenMaximum = 0, character } = {}) {
    characterInPlay(character);
    const limits = foodStackLimits(gga, itemDefs, foodCapacity(), goldenMaximum);
    return { limits, writes: foodStackWrites(gga, itemDefs, limits) };
}

/** Work out every stat again from what the game has counted of the gear. */
function recalculateStats() {
    delete gga.DNSM.h.PrayNonEq;
    events(345)._customBlock_ActionBlock("RecalcChipBonuses", "0", 0, 0);
    events(124)._customBlock_TalentCalc(-4);
    gga.DNSM.h.TotStatMAP.h = {};
    if (gga.DNSM.h.TotStatSkMAP) gga.DNSM.h.TotStatSkMAP.h = {};
    events(12)._customBlock_TotalStats("calcEtcBonuses");
}

/**
 * Work out the stats of the character in play again once other gear is on: a loadout, Perfect Equipped or an Undo of
 * them. The game counts the armor sets and the obols worn only at times, so both are counted anew first: the stats are
 * right at once, without a map change.
 */
export function recalculateEquipped() {
    delete gga.DNSM.h.SetBonusTOTz;
    countObols();
    recalculateStats();
}

/** The page's Perfect Equipped: its gear writes, then (after the stat update) its food writes. */
// `character`: the one the page asked about; another one in play gets nothing.
export function wardrobePerfect({ character } = {}) {
    characterInPlay(character);
    return perfectEquippedWrites();
}
export function wardrobePerfectFood({ character } = {}) {
    characterInPlay(character);
    return perfectFoodWrites();
}

/**
 * The loadout the character in play wears, as a saved loadout. It keeps no rolls: applying it keeps an item still
 * worn as it is (a masterclass one below the best roll is raised to it) and builds any other one new. The set keeps the
 * rolls of every item and the amount of its food; one saved before it did is built new like a ready-made one.
 */
export function captureWardrobe(a = gga, lists = cList) {
    const player = a.GetPlayersUsernames.indexOf(a.UserInfo[0]);
    if (player < 0) throw new Error("No character in play.");
    const equipment = a.EquipmentOrder[0].slice(0, 16);
    for (const slot of [8, 10, 12, 14]) equipment[slot] = "Keep";
    const setKeys = Object.keys(a.Cards[3].h);
    const cardSet = setKeys.length ? setKeys[0] : -1;
    if (setKeys.length && !lists.CardSets.some((row) => row[0] === cardSet))
        throw new Error("Current card set is unknown; nothing saved.");
    const baseClass = wardrobeClass(Number(a.CharacterClass));
    const keychainStats = {};
    for (const slot of [9, 11]) {
        if (equipment[slot] === "Blank") continue;
        try {
            keychainStats[slot] = keychainRoll(equipment[slot], primaryStats[baseClass]);
        } catch {
            keychainStats[slot] = { ...a.EquipmentMap[0][slot].h };
        }
    }
    // Each item with its rolls as they are now, so the set comes back exactly as it was saved.
    const rollsOf = (ids, maps) => ids.map((id, slot) => (/^(Blank|Keep)$/.test(id) ? null : { ...maps[slot].h }));
    const tools = a.EquipmentOrder[1].slice(0, 7);
    const obolSlots = a.ObolEquippedOrder.slice(0, 2).map((row) => row.map((id) => (/Locked/.test(id) ? "Keep" : id)));
    return validateSavedWardrobe({
        version: 2,
        id: "saved-" + Date.now().toString(36) + Math.random().toString(36).slice(2),
        name: "My loadout",
        description: "Saved from " + a.UserInfo[0],
        classes: [baseClass],
        ...(equipment.some((id) => /Arc0$|Tempest[0-8]$/.test(id)) ? { characterClass: Number(a.CharacterClass) } : {}),
        equipment,
        tools,
        food: a.EquipmentOrder[2].slice(0, 6).map((id, slot) => (slot < Number(a.FoodSlotsOwned) ? id : "Blank")),
        chips: a.Lab[player + 1].slice(),
        cards: a.Cards[2].slice(0, 8),
        cardSet,
        prayers: a.PrayersActive.slice(),
        obolSlots,
        keychainStats,
        rolls: {
            equipment: rollsOf(equipment, a.EquipmentMap[0]),
            tools: rollsOf(tools, a.EquipmentMap[1]),
            obols: obolSlots.map((row, group) => rollsOf(row, a.ObolEquippedMap[group])),
        },
        amounts: a.EquipmentQuantity[2].slice(0, 6).map((amount) => Math.max(0, Math.floor(Number(amount)) || 0)),
    });
}

// The card sets' bonus keys in game v145. v145 (web code of 2026-12-13 21:05 UTC) put Skill Exp (Multi) in at place 10.
const V145_CARD_SETS = [
    "{%_EXP_if_below_Lv_50",
    "{%_All_Food_Effect",
    "{%_Skill_Efficiency",
    "{%_Skill_EXP_Gain",
    "{%_DEF_and_ACC",
    "{%_Skill_AFK_Gain_Rate",
    "{%_Crit_Chance",
    "{%_Fight_AFK_Gain_Rate",
    "{%_Multikill_Per_Tier",
    "{%_Class_Exp_(Multi)",
    "{%_Skill_Exp_(Multi)",
    "{%_more_Dungeon_Credits",
    "{%_Dmg,_Drop,_and_EXP",
    "{%_Drop_Rate",
];
const V145_AT = Date.UTC(2026, 11, 13, 21, 5, 31);
// A version 1 loadout's set: its place in the game's list when it was saved, which its id dates ("saved-" and
// Date.now() in base 36). A place from 10 on, saved before v145, is the set one further on now. -1: no set.
const cardSetOfPlace = (place, id) => {
    if (place === -1) return -1;
    const savedAt = parseInt(id.slice(6, 14), 36);
    return Number.isInteger(place) && place >= 0
        ? V145_CARD_SETS[place < 10 || savedAt >= V145_AT ? place : place + 1]
        : undefined;
};

/** A saved loadout as the planner takes it, or an Error when it isn't one (a hand-edited config, say). */
export function validateSavedWardrobe(value) {
    const fail = () => {
        throw new Error("Invalid saved loadout. Save the current loadout again.");
    };
    if (
        !value ||
        ![1, 2].includes(value.version) ||
        typeof value.id !== "string" ||
        !/^saved-[a-z0-9-]{1,80}$/.test(value.id) ||
        typeof value.name !== "string" ||
        !value.name.trim() ||
        value.name.length > 80
    )
        fail();
    const ids = (row, length) =>
        Array.isArray(row) &&
        row.length === length &&
        row.every((id) => typeof id === "string" && /^[A-Za-z0-9_]+$/.test(id));
    const nums = (row, length) =>
        Array.isArray(row) &&
        row.length === length &&
        row.every((id) => Number.isInteger(id) && id >= -1 && id < 10000);
    if (
        !ids(value.equipment, 16) ||
        !ids(value.tools, 7) ||
        !ids(value.food, 6) ||
        !ids(value.cards, 8) ||
        !nums(value.chips, 7) ||
        !nums(value.prayers, 12)
    )
        fail();
    // Version 2 keeps the set's bonus key (or -1); version 1 kept its place in cList.CardSets.
    const cardSet = value.version === 2 ? value.cardSet : cardSetOfPlace(value.cardSet, value.id);
    if (cardSet !== -1 && (typeof cardSet !== "string" || !cardSet || cardSet.length > 100)) fail();
    if (![8, 10, 14].every((slot) => value.equipment[slot] === "Keep")) fail();
    if (
        !Array.isArray(value.classes) ||
        value.classes.length !== 1 ||
        !Object.keys(primaryStats).includes(value.classes[0])
    )
        fail();
    if (
        value.characterClass !== undefined &&
        (!Number.isInteger(value.characterClass) || wardrobeClass(value.characterClass) !== value.classes[0])
    )
        fail();
    if (
        !Array.isArray(value.obolSlots) ||
        value.obolSlots.length !== 2 ||
        value.obolSlots.some((row) => !Array.isArray(row) || row.length > 100 || !ids(row, row.length))
    )
        fail();
    const keychainStats = {};
    for (const slot of [9, 11]) {
        const stats = value.keychainStats?.[slot] || {};
        if (!stats || typeof stats !== "object" || Array.isArray(stats)) fail();
        keychainStats[slot] = {};
        for (const [key, val] of Object.entries(stats)) {
            if (["UQ1txt", "UQ2txt"].includes(key)) {
                if (typeof val !== "string" || val.length > 100) fail();
            } else if (
                ![
                    "UQ1val",
                    "UQ2val",
                    "Weapon_Power",
                    "Defence",
                    "STR",
                    "AGI",
                    "WIS",
                    "LUK",
                    "Upgrade_Slots_Left",
                    "AwesomeStats",
                ].includes(key) ||
                typeof val !== "number" ||
                !Number.isFinite(val)
            )
                fail();
            keychainStats[slot][key] = val;
        }
    }
    // The items' rolls and the food's amounts (since 3.1; a set saved before has neither and its items are built new).
    if ((value.rolls === undefined) !== (value.amounts === undefined)) fail();
    if (value.rolls !== undefined) {
        const { equipment, tools, obols } = value.rolls ?? {};
        const isRoll = (roll) =>
            roll &&
            typeof roll === "object" &&
            !Array.isArray(roll) &&
            Object.entries(roll).every(
                ([key, val]) =>
                    /^[A-Za-z]\w{0,40}$/.test(key) &&
                    (typeof val === "number" ? Number.isFinite(val) : typeof val === "string" && val.length <= 100)
            );
        // One for each item of the set, and none where it has no item.
        const fits = (rolls, items) =>
            Array.isArray(rolls) &&
            rolls.length === items.length &&
            rolls.every((roll, slot) => (/^(Blank|Keep)$/.test(items[slot]) ? roll === null : isRoll(roll)));
        if (
            !fits(equipment, value.equipment) ||
            !fits(tools, value.tools) ||
            !Array.isArray(obols) ||
            obols.length !== 2 ||
            !obols.every((row, group) => fits(row, value.obolSlots[group])) ||
            !Array.isArray(value.amounts) ||
            value.amounts.length !== 6 ||
            !value.amounts.every((amount) => Number.isSafeInteger(amount) && amount >= 0)
        )
            fail();
    }
    return JSON.parse(
        JSON.stringify({
            version: 2,
            id: value.id,
            name: value.name.trim(),
            description: "Player-made loadout",
            classes: value.classes,
            ...(value.characterClass === undefined ? {} : { characterClass: value.characterClass }),
            equipment: value.equipment,
            tools: value.tools,
            food: value.food,
            chips: value.chips,
            cards: value.cards,
            cardSet,
            prayers: value.prayers,
            obolSlots: value.obolSlots,
            keychainStats,
            ...(value.rolls === undefined ? {} : { rolls: value.rolls, amounts: value.amounts }),
        })
    );
}
