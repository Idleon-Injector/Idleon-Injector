/**
 * Wardrobe planner (VoidKitten's #2, #101): what applying a loadout would change, worked out without changing
 * anything. Each change is a write of a game path (`EquipmentOrder[0][3]`, `PlayerDATABASE.h[name].h.Prayers[2]`),
 * so the Wardrobe page saves the plan through writeManyVerified and the change log can undo it.
 */
import { parsePath } from "../../utils/pathResolver.js";
import { perfectObolStats } from "../obolRolling.js";
import { planPerfectEquipment, planFoodStacks } from "./perfect.js";
import { equipmentWorld } from "./stones.js";
import { wardrobeClass, primaryStats } from "./presets.js";

const clean = (name) => String(name).replace(/[_|]/g, " ");
// The path resolver splits names at dots and brackets, so such a character's saved copy can't be addressed.
const ADDRESSABLE = /^[^.[\]]+$/;
// The item kind (typeGen) each slot takes, as the game's item definitions have them; null: a slot loadouts keep.
const TOOL_TYPES = ["aPick", "aHatchet", "aFishingRod", "aBugNet", "aTrap", "aSkull", "aDNAgun"];
const SLOT_TYPES = [
    // Helmet, weapon, shirt, pendant, pants, ring, shoes, ring, premium hat, keychain, trophy, keychain, cape,
    // chat ring, nametag, outfit.
    [
        "aHelmet",
        "aWeapon",
        "aShirt",
        "aPendant",
        "aPants",
        "aRing",
        "aShoes",
        "aRing",
        null,
        "aKeychain",
        null,
        "aKeychain",
        null,
        "aChatRingMTX",
        null,
        "aGown",
    ],
    TOOL_TYPES,
    Array(16).fill("cFood"),
];

/**
 * The parts of a loadout, in the preview's order. Each can be switched off on the Wardrobe page: Equip then leaves it
 * as it is worn.
 */
export const WARDROBE_PARTS = ["gear", "tools", "food", "prayers", "chips", "cards", "obols"];
const ALL_PARTS = Object.fromEntries(WARDROBE_PARTS.map((part) => [part, true]));

/** Explicit Wardrobe preferences, stored as modifiers. Fixed Spiritlord stats stay in definitions. */
export function keychainRoll(item, primaryStat) {
    const roll = (text, first, second = first) => ({ UQ1txt: text, UQ1val: first, UQ2txt: text, UQ2val: second });
    if (item === "EquipmentKeychain11") return roll("%_DROP_CHANCE", 15, 10);
    if (item === "EquipmentKeychain22") return roll("%_MOB_RESPAWN", 6);
    if (item === "EquipmentKeychain19") return roll("%_ALL_AFK_GAIN", 5);
    if (item === "EquipmentKeychain16") return roll("%_MULTIKILL", 12);
    if (item === "EquipmentKeychain18" && ["STR", "AGI"].includes(primaryStat)) return roll("%_" + primaryStat, 6);
    if (item === "EquipmentKeychain29") return {};
    throw new Error("No preferred keychain rolls are configured for this class and item.");
}

/**
 * The plan for one loadout on the character in play: `writes` ({ path, value } in the order the page saves them),
 * the preview's `sections` (each item's name, and in `pictures` what its picture goes by: an item id, a prayer or chip
 * number, a card's; "" for none), and `notes` on the picks that aren't available. `parts` says which parts it changes (see
 * WARDROBE_PARTS; one left out or false is kept as worn, and its section says so with `kept`).
 */
export function planWardrobe(
    a,
    definitions,
    lists,
    preset,
    craftingBonus,
    cardLevel,
    specialRolls = {},
    prayerCheat = false,
    parts = ALL_PARTS
) {
    const changing = (part) => parts?.[part] === true;
    const baseClass = wardrobeClass(Number(a.CharacterClass));
    if (preset.classIds && !preset.classIds.includes(Number(a.CharacterClass)))
        throw new Error("This loadout is not valid for this subclass.");
    if (!preset.classes.includes(baseClass)) throw new Error("This loadout is not valid for the active class.");
    if (preset.characterClass !== undefined && Number(a.CharacterClass) !== preset.characterClass)
        throw new Error("This saved loadout requires its original character class.");
    const character = a.UserInfo[0];
    if (!ADDRESSABLE.test(character)) throw new Error("This character's name can't be changed from the Wardrobe.");
    const savedPath = `PlayerDATABASE.h[${character}].h.`;
    const world = equipmentWorld(a),
        primaryStat = primaryStats[baseClass];
    const writes = [],
        sections = [],
        notes = [];
    // The loadout's picks in the parts it changes: in place (on already or going on), not possible, or asking for nothing.
    const picks = { on: 0, refused: 0, empty: 0 };
    const count = (id, on) => picks[[-1, "B", "Blank"].includes(id) ? "empty" : on ? "on" : "refused"]++;
    const put = (path, value) => {
        const keys = parsePath(path);
        const parent = keys.slice(0, -1).reduce((node, key) => node?.[key], a);
        if (!parent || typeof parent !== "object" || !(keys[keys.length - 1] in parent))
            throw new Error("Loadout destination is unavailable. Nothing changed.");
        writes.push({ path, value });
    };
    const definition = (id) => {
        const d = definitions[id]?.h;
        if (!d) throw new Error("Unknown loadout item: " + id + ". Nothing changed.");
        return d;
    };
    // Items the game lists before their update is out never go on, whatever the loadout names (#526).
    const unreleased = unreleasedItems(lists);
    const generated = {
        ...a,
        EquipmentOrder: a.EquipmentOrder.map((r) => r.map(() => "Blank")),
        EquipmentMap: a.EquipmentMap.map((r) => r.map(() => ({ h: {} }))),
    };
    const names = ["Equipment & specials", "Tools", "Food"];
    const groupParts = ["gear", "tools", "food"];
    // An own set's item in a slot with the rolls it was saved with (food has none); nothing for a set saved before those
    // were kept, and for a ready-made one: their items are built new.
    const savedItem = (group, slot) =>
        preset.rolls && [preset.rolls.equipment, preset.rolls.tools, preset.amounts.map(() => ({}))][group][slot];
    /** What the player has of a food: worn in any slot, else the amount it was saved with. */
    const foodAmount = (id, slot) => {
        const worn = [slot, ...a.EquipmentOrder[2].keys()].find((at) => a.EquipmentOrder[2][at] === id);
        return worn === undefined ? preset.amounts[slot] : Number(a.EquipmentQuantity[2][worn]);
    };
    const requested = [
        preset.equipment.map((id, slot) =>
            slot === 12
                ? "Keep"
                : id === "Weapon"
                  ? preset.weapons[baseClass]
                  : id === "PortalRing"
                    ? portalRing(a)
                    : id
        ),
        preset.tools.map((id, slot) =>
            id === "BestTool" ? bestWardrobeTool(a, definitions, lists, slot, unreleased) : id
        ),
        preset.food,
    ];
    if (!Number.isInteger(Number(a.FoodSlotsOwned))) throw new Error("Food slot data is unavailable.");
    // The upgrades of each slot that gets an item, filled in from the rebuilt gear below.
    const upgrades = new Map();
    requested.forEach((items, group) => {
        if (!changing(groupParts[group])) {
            sections.push({ title: names[group], part: groupParts[group], kept: true, items: [] });
            return;
        }
        const rows = [];
        const pictures = items.map(() => "");
        items.forEach((id, slot) => {
            if (group === 0 && [8, 10, 12, 14].includes(slot) && id !== "Keep")
                throw new Error("Protected cosmetic slot in loadout.");
            if (id === "Keep") {
                rows.push("Keep current item");
                return;
            }
            // Empty template food beyond the player's unlocked slots does not unlock or clear them.
            if (group === 2 && slot >= Number(a.FoodSlotsOwned)) {
                count(id, false);
                if (id !== "Blank")
                    notes.push(clean(definition(id).displayName) + ": food slot " + (slot + 1) + " is locked.");
                rows.push("Locked - unchanged");
                return;
            }
            if (id !== "Blank" && unreleased.has(id)) {
                const name = clean(definition(id).displayName);
                const fallback = group === 1 ? bestWardrobeTool(a, definitions, lists, slot, unreleased) : "Blank";
                if (fallback === "Blank") {
                    count(id, false);
                    notes.push(name + ": not in the game yet. Kept current item.");
                    rows.push("Keep current item");
                    return;
                }
                id = fallback;
                notes.push(
                    name + ": not in the game yet. Equipping " + clean(definition(id).displayName) + " instead."
                );
            }
            if (id !== "Blank") {
                const d = definition(id);
                // A hand-edited saved loadout could put a shirt in the weapon slot; the game never would.
                if (d.typeGen !== SLOT_TYPES[group][slot])
                    throw new Error(
                        `${clean(d.displayName)} doesn't go in ${names[group]} slot ${slot + 1}. Nothing changed.`
                    );
                if (group < 2) {
                    // An own set's item was worn by this class when it was saved.
                    if (
                        (!preset.rolls && d.Class && d.Class !== "ALL" && d.Class !== baseClass.toUpperCase()) ||
                        (/Arc0$|Tempest[0-8]$/.test(id) && !specialRolls[id])
                    ) {
                        notes.push(
                            clean(d.displayName) +
                                ": class or special-equipment requirement not met; kept current item."
                        );
                        count(id, false);
                        rows.push("Keep current item");
                        return;
                    }
                    // Native equipment eligibility uses the tool's skill, otherwise character level.
                    const skills = {
                        aPick: [1, "Mining"],
                        aHatchet: [3, "Chopping"],
                        aFishingRod: [4, "Fishing"],
                        aBugNet: [6, "Catching"],
                        aTrap: [7, "Trapping"],
                        aSkull: [9, "Worship"],
                    };
                    const [index, label] = skills[d.typeGen] || [0, "Character"];
                    const required = Number(d.lvReqToEquip),
                        current = Number(a.Lv0[index]);
                    if (!Number.isFinite(required) || required < 0 || !Number.isFinite(current))
                        throw new Error(
                            "Equipment level requirement is unavailable for " +
                                clean(d.displayName) +
                                ". Nothing changed."
                        );
                    if (current < required) {
                        const reason =
                            clean(d.displayName) +
                            " requires " +
                            label +
                            " level " +
                            required +
                            "; current level is " +
                            current;
                        const fallback =
                            group === 1 ? bestWardrobeTool(a, definitions, lists, slot, unreleased) : "Blank";
                        if (fallback === "Blank") {
                            count(id, false);
                            notes.push(reason + ". Kept current item.");
                            rows.push("Keep current item");
                            return;
                        }
                        id = fallback;
                        notes.push(reason + ". Equipping " + clean(definition(id).displayName) + " instead.");
                    }
                }
            }
            const row =
                id === "Blank"
                    ? group === 1 && preset.tools[slot] === "BestTool"
                        ? "No eligible tool at your current skill level"
                        : "Empty"
                    : clean(definition(id).displayName);
            if (id !== "Blank") pictures[slot] = id;
            count(group === 1 && preset.tools[slot] === "BestTool" && id === "Blank" ? "BestTool" : id, id !== "Blank");
            // An own set puts an item on as it was saved, whatever rolls the one worn has.
            const asSaved = id !== "Blank" && id === requested[group][slot] && savedItem(group, slot);
            if (asSaved) {
                put(`EquipmentOrder[${group}][${slot}]`, id);
                put(`EquipmentMap[${group}][${slot}].h`, asSaved);
                put(`EquipmentQuantity[${group}][${slot}]`, group === 2 ? foodAmount(id, slot) : 1);
                rows.push(row);
                return;
            }
            // An item already in its slot stays as it is, rolls and all: only a different one is rebuilt. A masterclass
            // item is rebuilt too, to the best roll the account drops; it is written only if its roll is below that.
            if (a.EquipmentOrder[group][slot] === id && !(group === 0 && specialRolls[id])) {
                rows.push(row);
                return;
            }
            generated.EquipmentOrder[group][slot] = id;
            put(`EquipmentOrder[${group}][${slot}]`, id);
            put(`EquipmentMap[${group}][${slot}].h`, {});
            upgrades.set(`${group}.${slot}`, writes[writes.length - 1]);
            const quantity =
                id === "Blank"
                    ? 0
                    : group === 2 && a.EquipmentOrder[group][slot] === id
                      ? Number(a.EquipmentQuantity[group][slot])
                      : 1;
            if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error("Invalid equipped quantity.");
            put(`EquipmentQuantity[${group}][${slot}]`, quantity);
            rows.push(row);
        });
        sections.push({ title: names[group], part: groupParts[group], items: rows, pictures });
    });
    const gear = planPerfectEquipment(generated, definitions, lists, craftingBonus, 0, specialRolls, world);
    for (const { group, slot, stats } of gear.equipment) {
        const write = upgrades.get(`${group}.${slot}`);
        if (write) write.value = stats;
    }
    for (const slot of [9, 11]) {
        const id = requested[0][slot];
        if (id === "Keep" || id === "Blank") continue;
        const write = upgrades.get(`0.${slot}`);
        if (write)
            write.value = preset.keychainStats?.[slot] || keychainRoll(id, preset.keychainPrimaryStat || primaryStat);
    }
    const playerIndex = a.GetPlayersUsernames.indexOf(character);
    const saved = a.PlayerDATABASE.h[character]?.h;
    if (playerIndex < 0 || !saved) throw new Error("Active character record is unavailable.");
    const wizardLevel = Math.max(
        0,
        ...a.GetPlayersUsernames.map((name) => {
            const player = name === character ? a : a.PlayerDATABASE.h[name]?.h;
            return player && [32, 34, 35].includes(Number(player.CharacterClass)) ? Number(player.Lv0[0]) : 0;
        })
    );
    const prayerSlots = Math.min(
        12,
        lists.RANDOlist[9].slice(0, 8).filter((t) => wizardLevel >= Number(t)).length + Number(a.GemItemsPurchased[114])
    );
    const availablePrayers = (requested, report) => {
        const result = [];
        for (const id of requested) {
            if (id < 0) continue;
            if (!(Number(a.PrayersUnlocked[id]) > 0) || result.length >= prayerSlots) {
                if (report) {
                    count(id, false);
                    notes.push(
                        clean(lists.PrayerInfo[id]?.[0] || "Prayer " + id) + ": prayer or prayer slot not unlocked."
                    );
                }
            } else result.push(id);
        }
        return result.concat(Array(12 - result.length).fill(-1));
    };
    const withCheat = prayerCheat && preset.prayersWithCheat;
    if (!changing("prayers")) sections.push({ title: "Prayers", part: "prayers", kept: true, items: [] });
    else {
        const activePrayers = availablePrayers(withCheat ? preset.prayersWithCheat : preset.prayers, true);
        if (a.PrayersActive.length !== 12 || saved.Prayers.length !== 12)
            throw new Error("Prayer layout is unavailable.");
        // Those not unlocked are counted above; a loadout that has none asks for no prayer.
        for (const id of activePrayers) if (id >= 0) count(id, true);
        if (activePrayers.every((id) => id < 0)) count(-1);
        activePrayers.forEach((id, slot) => {
            put(`PrayersActive[${slot}]`, id);
            put(`${savedPath}Prayers[${slot}]`, id);
        });
        sections.push({
            title: withCheat ? "Prayers · prayer cheat on" : "Prayers",
            part: "prayers",
            items: activePrayers.map((id) => (id < 0 ? "Empty" : clean(lists.PrayerInfo[id][0]))),
            pictures: activePrayers.map((id) => (id < 0 ? "" : String(id))),
        });
    }
    const chipThresholds = [5, 10, 15, 25, 35, 50, 75];
    if (!a.Lab[playerIndex + 1] || a.Lab[playerIndex + 1].length !== 7)
        throw new Error("Lab chip slots are unavailable.");
    const worn = a.Lab[playerIndex + 1];
    const chips = worn.slice();
    const chipName = (id) => clean(lists.ChipDesc[id]?.[0] || "Chip " + id);
    // The game's lab rules: a chip goes on while the account owns more copies (Lab[15]) than all its characters wear,
    // and one marked once per character (ChipDesc[9] 1) goes on a character once.
    const wornByOthers = (id) =>
        a.Lab.slice(1, a.GetPlayersUsernames.length + 1).reduce(
            (total, row, player) => (player === playerIndex ? total : total + row.filter((c) => c === id).length),
            0
        );
    const oncePerCharacter = (id) => Number(lists.ChipDesc[id]?.[9]) === 1;
    // Why `id` can't go on now, or null when it can.
    const refusal = (id) => {
        if (id === -1) return null;
        const owned = Number(a.Lab[15][id]) || 0;
        if (!(owned > 0)) return "chip not owned";
        if (oncePerCharacter(id) && chips.includes(id)) return "one per character";
        return owned > wornByOthers(id) + chips.filter((c) => c === id).length ? null : "every copy is worn";
    };
    // Slots that change are emptied first, so a chip moving to another slot frees its copy. A slot that already holds
    // what it should still changes when it's the second of a once-per-character chip: 3.0.7 and older could put on two.
    const chipSlots = (changing("chips") ? preset.chips : [])
        .map((id, slot) => ({ id, slot }))
        .filter(({ id, slot }) => {
            if (Number(a.Lv0[12]) >= chipThresholds[slot])
                return id !== worn[slot] || (oncePerCharacter(id) && worn.indexOf(id) !== slot);
            if (id !== -1) notes.push(chipName(id) + ": lab slot not unlocked; kept current chip.");
            return false;
        });
    for (const { slot } of chipSlots) chips[slot] = -1;
    for (const { id, slot } of chipSlots) {
        const reason = refusal(id);
        if (!reason) chips[slot] = id;
        else {
            const keep = !refusal(worn[slot]);
            if (keep) chips[slot] = worn[slot];
            notes.push(`${chipName(id)}: ${reason}; ${keep ? "kept current chip" : "slot left empty"}.`);
        }
        put(`Lab[${playerIndex + 1}][${slot}]`, chips[slot]);
    }
    if (changing("chips")) preset.chips.forEach((id, slot) => count(id, chips[slot] === id));
    sections.push(
        changing("chips")
            ? {
                  title: "Lab chips",
                  part: "chips",
                  items: chips.map((id) => (id === -1 ? "Empty" : clean(lists.ChipDesc[id][0]))),
                  pictures: chips.map((id) => (id === -1 ? "" : String(id))),
              }
            : { title: "Lab chips", part: "chips", kept: true, items: [] }
    );
    if (!changing("cards")) sections.push({ title: "Cards", part: "cards", kept: true, items: [] });
    else {
        const knownCards = new Map(lists.CardStuff.flat().map((row) => [row[0], row[1]]));
        const cards = a.Cards[2].slice(),
            retained = [];
        const cardSlots = Math.min(8, 4 + Number(a.GemItemsPurchased[63]));
        for (let slot = 0; slot < 8; slot++) {
            const id = preset.cards[slot] || "B";
            if (slot >= cardSlots || (id !== "B" && (!knownCards.has(id) || !(Number(a.Cards[0].h[id]) > 0)))) {
                if (id !== "B")
                    notes.push(
                        clean(a.MonsterDefinitionsGET.h[id]?.h.Name || id) + ": card or card slot not unlocked."
                    );
                retained.push(slot);
                cards[slot] = "B";
            } else cards[slot] = id;
        }
        for (const slot of retained) if (!cards.includes(a.Cards[2][slot])) cards[slot] = a.Cards[2][slot];
        for (let slot = 0; slot < 8; slot++) count(preset.cards[slot] || "B", cards[slot] === preset.cards[slot]);
        if (cards.length < 8) throw new Error("Equipped card layout is unavailable.");
        // Slot by slot on both copies, as the prayers: the game saves CardEquip from Cards[2], so Undo puts both back
        // through the same slots.
        cards.forEach((id, slot) => {
            put(`Cards[2][${slot}]`, id);
            put(`${savedPath}CardEquip[${slot}]`, id);
        });
        const presetIndex = Number(a.PlayerStuff[2]);
        put(`CardPreset[${presetIndex}]`, cards.slice());
        put(`${savedPath}CardPreset[${presetIndex}]`, cards.slice());
        let setMap = {};
        // The set by its bonus key; set i's cards are the game's card region i.
        const setIndex = preset.cardSet === -1 ? -1 : lists.CardSets.findIndex((row) => row[0] === preset.cardSet);
        if (preset.cardSet !== -1 && setIndex < 0) {
            notes.push("Card set not found in this game version; kept current set.");
            setMap = { ...a.Cards[3].h };
        } else if (setIndex !== -1) {
            const setCards = lists.CardStuff[setIndex].filter((row) => row[0] !== "Blank");
            const levels = setCards.map((row) => Number(cardLevel(row[0])));
            if (!levels.length || levels.some((l) => !Number.isFinite(l) || l < 0))
                throw new Error("Card set level is unavailable.");
            const set = lists.CardSets[setIndex];
            const value = Math.round(Math.floor(levels.reduce((s, v) => s + v, 0) / levels.length) * Number(set[1]));
            if (!(value > 0)) {
                notes.push("Card set bonus is not unlocked; kept current set.");
                setMap = { ...a.Cards[3].h };
            } else setMap = { [set[0]]: value };
        }
        count(preset.cardSet, preset.cardSet in setMap);
        put("Cards[3].h", setMap);
        put(`${savedPath}CSetEq.h`, { ...setMap });
        sections.push({
            title: "Cards",
            part: "cards",
            set: preset.cardSetName || (preset.cardSet === -1 ? "None" : "Saved set"),
            items: cards.slice(0, 8).map((id) => (id === "B" ? "Empty" : clean(a.MonsterDefinitionsGET.h[id].h.Name))),
            pictures: cards.slice(0, 8).map((id) => (id === "B" ? "" : String(knownCards.get(id) ?? ""))),
        });
    }
    if (!changing("obols"))
        sections.push({ title: "Personal & family obols · unlocked slots", part: "obols", kept: true, items: [] });
    else {
        const obols = preset.obolSlots ? preset.obolSlots.flat() : Object.values(preset.obols);
        for (let group = 0; group < 2; group++) {
            if (preset.obolSlots && preset.obolSlots[group].length !== a.ObolEquippedOrder[group].length)
                throw new Error("Saved obol layout does not match this character.");
            a.ObolEquippedOrder[group].forEach((current, slot) => {
                const shape = lists.ObolShapes[Number(lists.ObolXYcoords[group]?.[slot]?.[2])];
                const id = preset.obolSlots ? preset.obolSlots[group][slot] : preset.obols[shape];
                if (id === "Keep") return;
                count(id, !/Locked/.test(current) && !(id !== current && unreleased.has(id)));
                if (/Locked/.test(current) || (id === current && !(preset.rolls && id !== "Blank"))) return;
                if (id === "Blank") {
                    put(`ObolEquippedOrder[${group}][${slot}]`, id);
                    put(`ObolEquippedMap[${group}][${slot}].h`, {});
                    return;
                }
                const d = definition(id);
                if (unreleased.has(id)) return void notes.push(clean(d.displayName) + ": not in the game yet.");
                if (d.typeGen !== "aObol" + shape) throw new Error("Obol shape does not match its destination.");
                put(`ObolEquippedOrder[${group}][${slot}]`, id);
                put(
                    `ObolEquippedMap[${group}][${slot}].h`,
                    preset.rolls?.obols[group][slot] ?? perfectObolStats(d, primaryStat)
                );
            });
        }
        sections.push({
            title: "Personal & family obols · unlocked slots",
            part: "obols",
            labels: preset.obolSlots
                ? preset.obolSlots.flatMap((row, group) =>
                      row.map(
                          (_, slot) =>
                              (group === 0 ? "Personal " : "Family ") +
                              lists.ObolShapes[Number(lists.ObolXYcoords[group]?.[slot]?.[2])] +
                              " obol"
                      )
                  )
                : Object.keys(preset.obols).map((shape) => shape + " obol"),
            items: obols.map((id) =>
                id === "Keep" ? "Keep" : id === "Blank" ? "Empty" : clean(definition(id).displayName)
            ),
            pictures: obols.map((id) => (id === "Keep" || id === "Blank" ? "" : id)),
        });
    }
    // Only what differs from the game is written: a loadout that matches what's worn writes nothing.
    const now = (path) => parsePath(path).reduce((node, key) => node?.[key], a);
    // A masterclass item already worn is rebuilt only when it is below the best one (its roll plus its stones): no stat
    // higher, one at least lower (one left out is 0). A higher one, from any source, is never lowered.
    const wornSpecial = (path) => {
        const slot = path.match(/^EquipmentMap\[0\]\[(1|5|7)\]\.h$/)?.[1];
        const id = slot === undefined ? null : requested[0][Number(slot)];
        return Boolean(specialRolls[id]) && a.EquipmentOrder[0][slot] === id;
    };
    const belowBest = (worn, best) => {
        // Not stats: the drop's star, and the stone slots left (fewer is more finished).
        const keys = Object.keys({ ...worn, ...best }).filter(
            (key) => key !== "AwesomeStats" && key !== "Upgrade_Slots_Left"
        );
        const stat = (from, key) => Number(from?.[key]) || 0;
        return (
            keys.some((key) => stat(worn, key) < stat(best, key)) &&
            keys.every((key) => stat(worn, key) <= stat(best, key))
        );
    };
    const changed = writes.filter(({ path, value }) =>
        !preset.rolls && wornSpecial(path)
            ? belowBest(now(path), value)
            : JSON.stringify(now(path)) !== JSON.stringify(value)
    );
    // The slots that change: an item, prayer, chip or card, or the card set; an item that only gets other rolls counts
    // as its slot, once. Their copies (the saved character, the card preset) aren't slots, and the game's own
    // save brings them up to date when no slot changes.
    const changes = new Set(
        changed
            .map(({ path }) => path.replace(/^(Equipment|ObolEquipped)Map(\[.*)\.h$/, "$1Order$2"))
            .filter((path) =>
                /^(EquipmentOrder|PrayersActive|Lab|Cards\[2\]|ObolEquippedOrder)\[|^Cards\[3\]/.test(path)
            )
    ).size;
    return {
        writes: changes ? changed : [],
        changes,
        // Nothing to change because the loadout is on: not when none of it can go on, or every part is left out.
        worn: !changes && (picks.on > 0 || (picks.empty > 0 && !picks.refused)),
        sections,
        world,
        baseClass,
        primaryStat,
        // One line per reason: a chip named for five slots says it once.
        notes: [...new Set(notes)],
        // An own set saved with its food: Equip leaves the stacks as this plan has them.
        ownFood: Boolean(preset.rolls),
        presetId: preset.id,
        name: preset.name,
        character,
        parts: Object.fromEntries(WARDROBE_PARTS.map((part) => [part, changing(part)])),
    };
}

/** Golden food by the game's own type: the FoodG ones, and Golden Peanut (PeanutG) and Butter Bar too. */
export const isGoldenFood = (definitions, id) => definitions[id]?.h.Type === "GOLDEN_FOOD";

/** The stack sizes a loadout's food gets: golden food keeps the largest golden stack seen, other food the capacity. */
export function foodStackLimits(attributes, definitions, capacity, goldenMaximum = 0) {
    planFoodStacks(attributes, 0);
    if (!Number.isSafeInteger(capacity) || capacity < 0 || !Number.isSafeInteger(goldenMaximum) || goldenMaximum < 0)
        throw new Error("Invalid food capacity.");
    let golden = Math.max(capacity, goldenMaximum);
    for (let slot = 0; slot < Number(attributes.FoodSlotsOwned); slot++) {
        if (isGoldenFood(definitions, attributes.EquipmentOrder[2][slot]))
            golden = Math.max(golden, Number(attributes.EquipmentQuantity[2][slot]));
    }
    return { golden, regular: capacity };
}

/** After a loadout landed and the stats were worked out again: each equipped food stack set to its limit. */
export function foodStackWrites(attributes, definitions, limits) {
    const writes = [];
    for (let slot = 0; slot < Number(attributes.FoodSlotsOwned); slot++) {
        const id = attributes.EquipmentOrder[2][slot];
        if (id !== "Blank")
            writes.push({
                path: `EquipmentQuantity[2][${slot}]`,
                value: isGoldenFood(definitions, id) ? limits.golden : limits.regular,
            });
    }
    return writes;
}

// The game lists items before their update is out (v145's Brimstone gear): the anvil has their recipe and its cost, but no
// crafting level yet.
export function unreleasedItems({ ItemToCraftNAME: names, ItemToCraftEXP: levels }) {
    const inAnvil = (released) =>
        names.flatMap((tab, i) => tab.filter((_, recipe) => Boolean(levels[i][recipe]) === released));
    const released = new Set(inAnvil(true));
    return new Set(inAnvil(false).filter((id) => !released.has(id)));
}

// The tools among the game's thousands of items, by type. Its list stays the same for as long as it runs, and going
// through all of it for each tool slot of each loadout was half the time the Wardrobe took to open.
const toolsOf = new WeakMap();
function toolIds(definitions) {
    let types = toolsOf.get(definitions);
    if (!types) {
        toolsOf.set(definitions, (types = Object.fromEntries(TOOL_TYPES.map((type) => [type, []]))));
        for (const id of Object.keys(definitions)) types[definitions[id]?.h?.typeGen]?.push(id);
    }
    return types;
}

// `unreleased`: for a caller that has the list already.
export function bestWardrobeTool(a, definitions, lists, slot, unreleased = unreleasedItems(lists)) {
    const skill = [1, 3, 4, 6, 7, 9, 0][slot];
    const level = Number(a.Lv0[skill]);
    if (!Number.isFinite(level)) throw new Error("Tool skill level is unavailable.");
    const candidates = (toolIds(definitions)[TOOL_TYPES[slot]] ?? []).filter((id) => {
        const d = definitions[id].h;
        return (
            !unreleased.has(id) &&
            Number.isFinite(Number(d.lvReqToEquip)) &&
            Number(d.lvReqToEquip) <= level &&
            (d.Class === "ALL" || d.Class === wardrobeClass(Number(a.CharacterClass)).toUpperCase())
        );
    });
    const stat = (id, key) => Number(definitions[id].h[key]);
    candidates.sort(
        (x, y) => stat(y, "lvReqToEquip") - stat(x, "lvReqToEquip") || stat(y, "Weapon_Power") - stat(x, "Weapon_Power")
    );
    return candidates[0] || "Blank";
}

function portalRing(a) {
    const map = Number(a.CurrentMap);
    if (!Number.isInteger(map) || map < 0) throw new Error("Current world is unavailable for portal rings.");
    return (
        {
            1: "EquipmentRings33",
            2: "EquipmentRings31",
            3: "EquipmentRings32",
            4: "EquipmentRings34",
            5: "EquipmentRings37",
        }[Math.floor(map / 50)] || "Keep"
    );
}
