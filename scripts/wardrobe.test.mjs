// Wardrobe and Perfect Equipped, game side (#101, ported from VoidKitten's #2): a loadout's plan is path writes the
// page saves through writeManyVerified; `wide wardrobestats` works the stats out again; `wide perfectequipped` still
// rebuilds the gear at once. On the fake game of the hook tests, with a level 500 mage (scripts/wardrobe-fixture.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { loadHookGame } from "./hooks/game-double.mjs";
import { savedLoadout, wardrobeGame } from "./wardrobe-fixture.mjs";

const { game, setup, gga, cheat, set } = await loadHookGame();
// The path resolver falls back to `window` for paths that don't start with gga.
globalThis.window ??= {};
const fixture = wardrobeGame();
Object.assign(gga, fixture.gga);
Object.assign(gga.ItemDefinitionsGET.h, fixture.definitions);
Object.assign(gga.CustomLists.h, fixture.lists);
for (const [method, answers] of Object.entries(fixture.computed)) game.returns[method] = (key) => answers[key];
const { hookFailures, error } = await setup();

const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");
const { writePaths, readPath } = await importRepo("src/cheats/utils/pathResolver.js");
const { captureWardrobe, validateSavedWardrobe } = await importRepo("src/cheats/helpers/wardrobe/index.js");
const { bestWardrobeTool, foodStackLimits, keychainRoll, planWardrobe } = await importRepo(
    "src/cheats/helpers/wardrobe/planner.js"
);
const { planPerfectEquipment } = await importRepo("src/cheats/helpers/wardrobe/perfect.js");
const { arcaneRoll, tempestRoll } = await importRepo("src/cheats/helpers/wardrobe/special.js");
const { wardrobeGroup, wardrobePresets } = await importRepo("src/cheats/helpers/wardrobe/presets.js");

const read = (name, args = {}) => {
    const result = readComputed("wardrobe", name, [args]);
    if (result.error) throw new Error(result.error);
    return result.value;
};
// What the page does with a plan: one batch through the path resolver, each value read back as it landed.
const save = (writes) => {
    const result = writePaths(
        writes.map(({ path, value }) => ({ path: `gga.${path}`, value: JSON.parse(JSON.stringify(value)) }))
    );
    assert.ok(result.ok, JSON.stringify(result.results.filter((entry) => !entry.ok)));
    for (const [index, entry] of result.results.entries())
        assert.deepEqual(entry.value, writes[index].value, `${entry.path} reads back as written`);
};
const snapshot = () => JSON.parse(JSON.stringify(fixture.gga));
const reset = () => Object.assign(gga, wardrobeGame().gga);

test("every hook installs with the wardrobe's cheats loaded", () => {
    assert.deepEqual([hookFailures, error], [[], undefined]);
});

test("status: who is in play, the loadouts a mage can take, and the food stack sizes", () => {
    reset();
    const status = read("status", { goldenFood: { Lumi: 30000, Lumi_Alt: 99 } });
    assert.equal(status.character, "Lumi");
    assert.equal(status.baseClass, "Mage");
    assert.equal(status.world, 5);
    assert.ok(status.presets.some((preset) => preset.id === "rare-drops"));
    assert.ok(status.presets.every((preset) => preset.id && preset.name));
    // Golden food keeps the largest stack recorded for this character; other food gets the carry capacity.
    assert.deepEqual(status.foodLimits, { golden: 30000, regular: 1500 });
    assert.deepEqual(read("status").foodLimits, { golden: 25000, regular: 1500 }, "the golden stack worn now");
});

test("no character in play: the Wardrobe says so", () => {
    reset();
    gga.UserInfo = [0];
    assert.throws(() => read("status"), /^Error: No character in play\.$/);
    reset();
});

// At character select UserInfo[0] already names the character clicked, but its values are placeholders until PLAY.
test("at character select, with a character clicked, the Wardrobe and Perfect Equipped say no character is in play", async () => {
    reset();
    for (const scene of ["PlayerSelect", "PlayerSwap"]) {
        game.returns.getCurrentSceneName = scene;
        try {
            assert.throws(() => read("status"), /^Error: No character in play\.$/, scene);
            assert.throws(() => read("capture"), /^Error: No character in play\.$/, scene);
            const before = JSON.stringify(gga.EquipmentMap);
            assert.deepEqual(await cheat("wide perfectequipped"), { ok: false, message: "No character in play." });
            assert.equal(JSON.stringify(gga.EquipmentMap), before, `${scene}: the gear is as it was`);
        } finally {
            delete game.returns.getCurrentSceneName;
        }
    }
    assert.equal(read("status").character, "Lumi", "in a map the character is in play again");
    reset();
});

test("a saved loadout's plan is unique path writes that land as written and change only what it lists", () => {
    reset();
    const before = snapshot();
    const plan = read("preview", { loadout: savedLoadout() });
    const paths = plan.writes.map(({ path }) => path);
    assert.equal(new Set(paths).size, paths.length, "no path twice in one batch");
    assert.deepEqual(gga.EquipmentOrder, before.EquipmentOrder, "the preview changes nothing");
    save(plan.writes);
    assert.deepEqual(gga.EquipmentOrder[0].slice(0, 6), [
        "EquipmentHats1",
        "EquipmentWands9",
        "EquipmentShirts36",
        "Blank",
        "EquipmentPants27",
        "EquipmentRings35",
    ]);
    // Cosmetic slots (premium hat, trophy, cape, nametag) are never touched.
    for (const slot of [8, 10, 12, 14]) assert.equal(gga.EquipmentOrder[0][slot], before.EquipmentOrder[0][slot]);
    assert.ok(!paths.includes("EquipmentOrder[0][12]"));
    // Prayers on the live copy and the saved one; cards in play, in the preset and in the saved copy.
    assert.deepEqual(gga.PrayersActive.slice(0, 3), [0, 3, -1]);
    assert.deepEqual(gga.PlayerDATABASE.h.Lumi.h.Prayers, gga.PrayersActive);
    assert.deepEqual(gga.Cards[2], ["w7b7", "wolfB", "B", "B", "B", "B", "B", "B"]);
    assert.deepEqual(gga.CardPreset[0], gga.Cards[2]);
    assert.deepEqual(gga.PlayerDATABASE.h.Lumi.h.CardEquip, gga.Cards[2]);
    assert.deepEqual(gga.Cards[3].h, { "{%_Fight_AFK_Gain_Rate": 30 }, "set 7 at card level 5, x6");
    assert.deepEqual(gga.PlayerDATABASE.h.Lumi.h.CSetEq.h, gga.Cards[3].h);
    assert.deepEqual(gga.Lab[1].slice(0, 3), [3, 4, -1]);
    // Obols: "Keep" keeps, "Blank" empties, a locked slot stays locked.
    assert.deepEqual(gga.ObolEquippedOrder, [
        ["ObolHyper0", "ObolHyperB0", "Blank", "ObolKruk"],
        ["Blank", "Blank", "ObolLocked3", "ObolLocked4"],
    ]);
    assert.equal(gga.ObolEquippedMap[0][0].h.UQ1txt, "%_DROP_CHANCE");
    reset();
});

test("a loadout that names its parts changes only those: the Arcane Cultist set swaps its gear alone", () => {
    reset();
    gga.CharacterClass = 40;
    const masterclass = (displayName, typeGen) => ({
        h: { displayName, typeGen, Class: "MAGE", lvReqToEquip: 1, Upgrade_Slots_Left: 0, Weapon_Power: 0 },
    });
    Object.assign(gga.ItemDefinitionsGET.h, {
        EquipmentWandsArc0: masterclass("Arcanist_Staff", "aWeapon"),
        EquipmentRingsArc0: masterclass("Cultist_Ring", "aRing"),
    });
    const preset = wardrobePresets.find((entry) => entry.id === "masterclass-arcane");
    assert.deepEqual([preset.parts, preset.classIds], [["gear"], [40]]);
    assert.ok(
        read("status").presets.some((entry) => entry.id === "masterclass-arcane"),
        "offered to Arcane Cultists"
    );
    const plan = read("preview", { loadout: "masterclass-arcane" });
    for (const part of ["tools", "food", "prayers", "chips", "cards", "obols"]) {
        assert.equal(plan.parts[part], false, `${part} is not the set's`);
        assert.equal(plan.sections.find((entry) => entry.part === part).kept, true);
    }
    const slots = [
        ...new Set(plan.writes.map(({ path }) => path.match(/^Equipment(?:Order|Map|Quantity)\[0\]\[(\d+)\]/)?.[1])),
    ];
    assert.deepEqual(slots.sort(), ["1", "5", "7"], plan.writes.map(({ path }) => path).join(" "));
    assert.equal(
        plan.writes.find(({ path }) => path === "EquipmentOrder[0][1]").value,
        "EquipmentWandsArc0",
        "the staff goes on"
    );
    assert.deepEqual(read("preview", { loadout: "masterclass-arcane", parts: { gear: false } }).writes, []);
    // Worn already with a low roll: the set still raises it to the best one the account drops.
    for (const slot of [1, 5, 7])
        gga.EquipmentOrder[0][slot] = plan.writes.find(({ path }) => path === `EquipmentOrder[0][${slot}]`).value;
    for (const slot of [1, 5, 7]) gga.EquipmentQuantity[0][slot] = 1;
    gga.EquipmentMap[0][1] = { h: { Weapon_Power: 1, UQ1val: 1 } };
    for (const slot of [5, 7])
        gga.EquipmentMap[0][slot] = { h: plan.writes.find(({ path }) => path === `EquipmentMap[0][${slot}].h`).value };
    const worn = read("preview", { loadout: "masterclass-arcane" });
    assert.equal(worn.changes, 1, "only the staff's roll is below the best");
    assert.deepEqual(
        worn.writes.map(({ path }) => path),
        ["EquipmentMap[0][1].h"]
    );
    assert.equal(worn.writes[0].value.Weapon_Power, arcaneRoll("EquipmentWandsArc0", 10).Weapon_Power);
    // Once at the best roll, the set matches what's worn: nothing to write, whatever order the stats are listed in.
    gga.EquipmentMap[0][1] = { h: { ...arcaneRoll("EquipmentWandsArc0", 10) } };
    assert.equal(read("preview", { loadout: "masterclass-arcane" }).changes, 0);
    reset();
});

// The Arcane Cultist's set on a fixture mage made an Arcane Cultist, its items defined.
const arcaneCultist = () => {
    reset();
    gga.CharacterClass = 40;
    const masterclass = (displayName, typeGen) => ({
        h: { displayName, typeGen, Class: "MAGE", lvReqToEquip: 1, Upgrade_Slots_Left: 0, Weapon_Power: 0 },
    });
    Object.assign(gga.ItemDefinitionsGET.h, {
        EquipmentWandsArc0: masterclass("Arcanist_Staff", "aWeapon"),
        EquipmentRingsArc0: masterclass("Cultist_Ring", "aRing"),
    });
};

test("a masterclass swap counts each slot once: three items, three slots", () => {
    arcaneCultist();
    const plan = read("preview", { loadout: "masterclass-arcane" });
    assert.ok(plan.writes.some(({ path }) => path === "EquipmentMap[0][1].h"));
    assert.equal(plan.changes, 3);
    reset();
});

test("a masterclass item worn at a higher roll than the best drop is left alone, never lowered", () => {
    arcaneCultist();
    const best = arcaneRoll("EquipmentWandsArc0", 10);
    const plan = read("preview", { loadout: "masterclass-arcane" });
    for (const slot of [1, 5, 7]) {
        gga.EquipmentOrder[0][slot] = plan.writes.find(({ path }) => path === `EquipmentOrder[0][${slot}]`).value;
        gga.EquipmentQuantity[0][slot] = 1;
        gga.EquipmentMap[0][slot] = { h: plan.writes.find(({ path }) => path === `EquipmentMap[0][${slot}].h`).value };
    }
    // UQ1val 999, as an edited staff can have: higher than any drop.
    gga.EquipmentMap[0][1] = { h: { ...best, UQ1val: 999 } };
    let worn = read("preview", { loadout: "masterclass-arcane" });
    assert.deepEqual([worn.changes, worn.writes], [0, []], "the higher roll stays");
    // One stat higher and one lower: rebuilding would lower the higher one, so it stays too.
    gga.EquipmentMap[0][1] = { h: { ...best, UQ1val: 999, Weapon_Power: 1 } };
    worn = read("preview", { loadout: "masterclass-arcane" });
    assert.deepEqual([worn.changes, worn.writes], [0, []], "a mixed roll stays");
    // Something the best roll doesn't have at all would be lost: it stays too.
    gga.EquipmentMap[0][1] = { h: { ...best, UQ2val: 1, Premiumified: 1 } };
    assert.equal(read("preview", { loadout: "masterclass-arcane" }).changes, 0);
    // Every stat at or below the best, one lower: rebuilt to the best.
    gga.EquipmentMap[0][1] = { h: { ...best, UQ2val: best.UQ2val - 1 } };
    worn = read("preview", { loadout: "masterclass-arcane" });
    assert.equal(worn.changes, 1);
    assert.deepEqual(
        worn.writes.map(({ path }) => path),
        ["EquipmentMap[0][1].h"]
    );
    reset();
});

test("a Tempest bow is compared with its stones on: a low roll with stones is still rebuilt, a finished one isn't", () => {
    reset();
    gga.CharacterClass = 29;
    const bow = "EquipmentBowsTempest0";
    const definitions = {
        ...gga.ItemDefinitionsGET.h,
        [bow]: {
            h: { displayName: "Bow", typeGen: "aWeapon", Class: "ARCHER", lvReqToEquip: 1, Upgrade_Slots_Left: 3 },
        },
        StoneTempestB2: { h: { Trigger: 1, Effect: "Weapon_Power,10" } },
    };
    const dust = wardrobePresets.find(({ id }) => id === "masterclass-windwalker-dust");
    const loadout = { ...dust, equipment: dust.equipment.map((id) => (id === "Weapon" ? id : "Keep")) };
    const rolls = { [bow]: { stats: tempestRoll(bow, 0), stone: "StoneTempestB2" } };
    const plan = (worn) => {
        gga.EquipmentOrder[0][1] = bow;
        gga.EquipmentQuantity[0][1] = 1;
        gga.EquipmentMap[0][1] = { h: worn };
        const bonuses = { extraSlot: false, statBonus: 0 };
        return planWardrobe(gga, definitions, gga.CustomLists.h, loadout, bonuses, () => 0, rolls, false, {
            gear: true,
        });
    };
    // Best: 25 rolled and three stones of 10. Worn: 5 rolled with the same stones, above the bare best roll.
    const low = plan({ Speed: 6, Weapon_Power: 35, UQ1val: 30, Upgrade_Slots_Left: -3 });
    assert.equal(low.changes, 1);
    assert.equal(low.writes[0].value.Weapon_Power, 55);
    // The best roll without its stones: slots still open aren't a higher stat.
    assert.equal(plan({ Speed: 6, Weapon_Power: 25, UQ1val: 30, Upgrade_Slots_Left: 0 }).changes, 1);
    assert.equal(plan(low.writes[0].value).changes, 0);
    reset();
});

test("no built-in loadout names a once-per-character chip twice", async () => {
    const { wardrobePresets } = await importRepo("src/cheats/helpers/wardrobe/presets.js");
    const once = [4, 7, 8, 9, 15, 16, 17, 18, 19, 20, 21]; // ChipDesc[id][9] is 1, game 146
    for (const { name, chips } of wardrobePresets)
        for (const id of once) assert.ok(chips.filter((chip) => chip === id).length <= 1, `${name}: chip ${id}`);
});

test("lab chips: never more copies worn across the account than owned, one-per-character chips once", () => {
    reset();
    const chips = (list) => read("preview", { loadout: savedLoadout({ chips: list }), parts: { chips: true } });
    const planned = (plan) => {
        const row = gga.Lab[1].slice();
        for (const { path, value } of plan.writes) {
            const slot = path.match(/^Lab\[1\]\[(\d)\]$/)?.[1];
            if (slot !== undefined) row[Number(slot)] = value;
        }
        return row;
    };
    // Chip 11 may go on a character more than once (ChipDesc[11][9] is 0); the account owns 3, another character
    // wears 1: two more fit.
    gga.Lab[15][11] = 3;
    gga.Lab[2] = [11, -1, -1, -1, -1, -1, -1];
    let plan = chips([11, 11, 11, 11, 11, -1, -1]);
    assert.deepEqual(planned(plan), [11, 11, -1, -1, -1, -1, -1]);
    assert.match(plan.notes.join("\n"), /Chip Omega 11: every copy is worn; kept current chip\./);
    // Chip 21 is once per character (ChipDesc[21][9] is 1), however many are owned.
    gga.CustomLists.h.ChipDesc[21] = ["Chip_Omega_21", ...Array(8).fill(""), "1"];
    gga.Lab[15][21] = 5;
    plan = chips([21, 21, -1, -1, -1, -1, -1]);
    assert.deepEqual(planned(plan).slice(0, 2), [21, -1]);
    assert.match(plan.notes.join("\n"), /Chip Omega 21: one per character/);
    // A chip moving to another slot frees its copy first: the only one owned moves.
    gga.Lab[15][21] = 1;
    gga.Lab[1] = [21, -1, -1, -1, -1, -1, -1];
    assert.deepEqual(planned(chips([5, 21, -1, -1, -1, -1, -1])).slice(0, 2), [5, 21]);
    // Already on twice (3.0.7 and older did that) and saved so: the second comes off, wherever they are.
    gga.Lab[15][21] = 5;
    gga.Lab[1] = [21, 11, -1, 21, -1, -1, -1];
    assert.deepEqual(planned(chips([21, 11, -1, 21, -1, -1, -1])), [21, 11, -1, -1, -1, -1, -1]);
    assert.deepEqual(planned(chips([5, 11, -1, 21, -1, -1, -1])), [5, 11, -1, 21, -1, -1, -1], "one is left on");
    reset();
    gga.CustomLists.h.ChipDesc[21] = ["Chip_Omega_21"];
});

test("a loadout never puts on an item the game hasn't released: a tool falls back to the best released one", () => {
    reset();
    const { ItemToCraftNAME: names, ItemToCraftEXP: levels } = gga.CustomLists.h;
    const copy = (id, from, fields) => {
        gga.ItemDefinitionsGET.h[id] = structuredClone(gga.ItemDefinitionsGET.h[from]);
        Object.assign(gga.ItemDefinitionsGET.h[id].h, { displayName: id, ...fields });
    };
    // In the anvil's list with no crafting level: v145's Brimstone gear.
    copy("EquipmentTools17", "EquipmentTools15", { lvReqToEquip: 130 });
    copy("EquipmentShirts99", "EquipmentShirts36", {});
    names.push(["EquipmentTools17", "EquipmentShirts99"]);
    levels.push([]);
    try {
        const equipment = savedLoadout().equipment.slice();
        equipment[2] = "EquipmentShirts99";
        const plan = read("preview", {
            loadout: savedLoadout({ equipment, tools: ["EquipmentTools17", ...Array(6).fill("Blank")] }),
        });
        const value = (path) => plan.writes.find((write) => write.path === path)?.value;
        assert.equal(value("EquipmentOrder[1][0]") ?? gga.EquipmentOrder[1][0], "EquipmentTools15");
        assert.equal(value("EquipmentOrder[0][2]"), undefined, "the shirt worn stays");
        const notes = plan.notes.join("\n");
        assert.match(notes, /EquipmentTools17: not in the game yet\. Equipping .* instead\./);
        assert.match(notes, /EquipmentShirts99: not in the game yet\. Kept current item\./);
    } finally {
        names.pop();
        levels.pop();
        delete gga.ItemDefinitionsGET.h.EquipmentTools17;
        delete gga.ItemDefinitionsGET.h.EquipmentShirts99;
        reset();
    }
});

test("every compared stat is in a group the picker has, so a loadout's own stats come first", () => {
    reset();
    const { stats } = read("compare", { loadout: "rare-drops" });
    const groups = new Set(wardrobePresets.map(wardrobeGroup));
    assert.deepEqual([...new Set(stats.map(({ group }) => group))], ["Skilling", "Combat & farming"]);
    assert.ok(stats.every(({ group }) => groups.has(group)));
});

test("compare reads the stats as worn and with the loadout on, and leaves the game as it was", () => {
    reset();
    const before = snapshot();
    // Damage follows the weapon in hand: the reading with the loadout on sees its weapon.
    game.returns._customBlock_DamageDealed = () => (gga.EquipmentOrder[0][1] === "EquipmentSword5" ? 100 : 250);
    try {
        const result = read("compare", { loadout: "rare-drops" });
        const damage = result.stats.find((stat) => stat.label === "Damage");
        assert.deepEqual([damage.group, damage.before, damage.after], ["Combat & farming", 100, 250]);
        assert.ok(
            result.stats.every((stat) => !["Arcane damage", "Dust"].includes(stat.label)),
            "a mage's own"
        );
        assert.equal(result.character, "Lumi");
        assert.ok(result.changes > 0);
    } finally {
        delete game.returns._customBlock_DamageDealed;
    }
    assert.deepEqual(snapshot(), before, "every value is put back");
});

test("gain is the one stat a goal is for, the same as compare's, and reads no other", () => {
    reset();
    const before = snapshot();
    const asked = [];
    game.returns._customBlock_TotalStats = (key) =>
        key === "Drop_Rarity" && (gga.EquipmentOrder[0][1] === "EquipmentSword5" ? 100 : 250);
    game.returns._customBlock_ExpMulti = () => asked.push("Class EXP") && 1;
    try {
        const gain = read("gain", { loadout: "rare-drops", character: "Lumi" });
        assert.deepEqual([gain.character, gain.label, gain.before, gain.after], ["Lumi", "Drop rate", 100, 250]);
        assert.deepEqual(asked, [], "one stat only: the game waits for nothing else");
        const compared = read("compare", { loadout: "rare-drops", character: "Lumi" });
        const rate = compared.stats.find(({ label }) => label === "Drop rate");
        assert.deepEqual([compared.changes, rate.before, rate.after], [gain.changes, gain.before, gain.after]);
        // Its gear left out: the weapon in hand stays, and so does the rate.
        assert.equal(read("gain", { loadout: "rare-drops", parts: { gear: false } }).after, 100);
    } finally {
        delete game.returns._customBlock_TotalStats;
        delete game.returns._customBlock_ExpMulti;
    }
    assert.deepEqual(snapshot(), before, "every value is put back");
});

test("gain and compare read nothing for another character than the one the page shows", () => {
    reset();
    for (const name of ["preview", "gain", "compare", "capture"])
        assert.throws(
            () => read(name, { loadout: "rare-drops", character: "Lumi_Alt" }),
            /^Error: Character changed\. Refresh\.$/
        );
    assert.throws(() => read("gain", { loadout: "gone" }), /Unknown wardrobe loadout/);
});

test("a saved loadout is for no one stat: gain says only how much it changes", () => {
    reset();
    const gain = read("gain", { loadout: savedLoadout() });
    assert.deepEqual(Object.keys(gain), ["character", "changes", "worn"]);
    assert.ok(gain.changes > 0);
    save(read("preview", { loadout: savedLoadout() }).writes);
    const on = read("gain", { loadout: savedLoadout() });
    assert.deepEqual([on.changes, on.worn], [0, true]);
    assert.equal(read("preview", { loadout: savedLoadout() }).worn, true);
    // Nothing left to change isn't worn.
    const parts = Object.fromEntries(
        ["gear", "tools", "food", "prayers", "chips", "cards", "obols"].map((p) => [p, false])
    );
    assert.deepEqual(read("gain", { loadout: "rare-drops", parts }).worn, false);
    reset();
});

test("every predefined loadout names the stat it is for, one its classes have, in plain words", async () => {
    const { readComparedStats } = await importRepo("src/cheats/helpers/wardrobe/compare.js");
    const names = (characterClass) => {
        reset();
        gga.CharacterClass = characterClass;
        return readComparedStats().stats.map(({ label }) => label);
    };
    const first = { Beginner: 1, Warrior: 7, Archer: 19, Mage: 31 };
    for (const { id, name, description, main, classes, classIds } of wardrobePresets) {
        for (const characterClass of classIds ?? classes.map((one) => first[one]))
            assert.ok(names(characterClass).includes(main), `${id}: ${main} for class ${characterClass}`);
        assert.doesNotMatch(name + description, /[()]|Predefined|v1\d\d/, id);
        assert.match(description, /^([A-Z].*\.)?$/, id);
    }
    reset();
});

// The game keeps the count of the armor sets worn (DNSM.SetBonusTOTz) and, with their unlock bought, unlocks a set it
// counts for good (OptionsListAccount[379]), as _customBlock_GetSetBonus does in v146.
test("looking at a loadout never unlocks its armor set, and its reading counts the sets with it on", () => {
    reset();
    const options = gga.OptionsListAccount;
    const was = options[379];
    options[379] = "0,COPPER_SET";
    const worn = { h: { MAGE_SET: 0 } };
    game.returns._customBlock_TotalStats = (key) => {
        if (key !== "Drop_Rarity") return 0;
        if (!Object.hasOwn(gga.DNSM.h, "SetBonusTOTz")) {
            const on = gga.EquipmentOrder[0][1] !== "EquipmentSword5";
            gga.DNSM.h.SetBonusTOTz = { h: { MAGE_SET: on ? 50 : 0 } };
            if (on) options[379] += ",MAGE_SET";
        }
        return 100 + gga.DNSM.h.SetBonusTOTz.h.MAGE_SET;
    };
    try {
        for (const cached of [worn, undefined]) {
            if (cached) gga.DNSM.h.SetBonusTOTz = cached;
            else delete gga.DNSM.h.SetBonusTOTz;
            for (const name of ["gain", "compare", "preview"]) {
                const result = read(name, { loadout: "rare-drops" });
                if (name === "gain") assert.deepEqual([result.before, result.after], [100, 150]);
                assert.equal(options[379], "0,COPPER_SET", name);
                if (cached) assert.equal(gga.DNSM.h.SetBonusTOTz, worn, `${name}: the count the game had`);
                else assert.ok(!gga.DNSM.h.SetBonusTOTz?.h.MAGE_SET, `${name}: no count of what isn't worn`);
            }
        }
    } finally {
        delete game.returns._customBlock_TotalStats;
        options[379] = was;
    }
    reset();
});

// The game adds the equipped obols up only as a map loads (SchiKrom1's Boss DPS: +39 promised and given, +71% after the
// next map change), so the injector adds them up itself, in the game's own list.
const inventory = () => gga.PixelHelperActor[0].behaviors.getBehavior("ActorEvents_29")._ScrollCircleINFO;
const obolTotal = (stat) => inventory()[43].find((row) => row[0] === stat) ?? [stat, 0, 0, 0];

test("obols count in the gain and at once after Equip and Undo, and a reading leaves the game's total alone", async () => {
    reset();
    game.returns._customBlock_TotalStats = (key) => (key === "Drop_Rarity" ? 100 + obolTotal("%_DROP_CHANCE")[3] : 0);
    const before = inventory()[43];
    const parts = Object.fromEntries(["cards", "chips", "prayers", "gear", "food", "tools"].map((id) => [id, false]));
    try {
        const { before: worn, after } = read("gain", { loadout: "rare-drops", parts });
        assert.equal(worn, 100);
        assert.ok(after > 100, "the obols are in the promise");
        const { writes } = read("preview", { loadout: "rare-drops", parts });
        read("compare", { loadout: "rare-drops", parts });
        assert.equal(inventory()[43], before, "the game's own total is back");

        const old = writes.map(({ path }) => ({ path, value: structuredClone(readPath(`gga.${path}`).value) }));
        save(writes);
        await cheat("wide wardrobestats");
        assert.equal(100 + obolTotal("%_DROP_CHANCE")[3], after, "as promised, without a map change");
        save(old);
        await cheat("wide wardrobestats");
        assert.equal(obolTotal("%_DROP_CHANCE")[3], 0, "after an Undo");
    } finally {
        delete game.returns._customBlock_TotalStats;
    }
    reset();
});

test("the obols add up as the game does it: per stat, personal and family, skill power to its skill", async () => {
    reset();
    const none = { Weapon_Power: 0, STR: 0, AGI: 0, WIS: 0, LUK: 0, Reach: 0, Defence: 0 };
    const obol = (stats) => ({ h: { ...none, UQ1txt: "0", UQ1val: 0, UQ2txt: "0", UQ2val: 0, ...stats } });
    Object.assign(gga.ItemDefinitionsGET.h, {
        ObolTestA: obol({ Weapon_Power: 2, STR: 3, UQ1txt: "%_BOSS_DAMAGE", UQ1val: 4 }),
        ObolTestMining: obol({ Weapon_Power: 5 }),
    });
    gga.ObolEquippedOrder = [
        ["ObolTestA", "ObolTestMining", "Blank", "ObolLocked3"],
        ["ObolTestA", "Blank", "ObolLocked3", "ObolLocked4"],
    ];
    gga.ObolEquippedMap[0][0].h = { STR: 7, UQ1val: 1, LUK: 0 };
    try {
        await cheat("wide wardrobestats");
        assert.deepEqual(inventory()[43], [
            ["Weapon_Power", 2, 2, 4],
            ["STR", 10, 3, 13],
            ["%_BOSS_DAMAGE", 5, 4, 9],
            ["Mining_Power", 5, 0, 5],
        ]);
    } finally {
        delete gga.ItemDefinitionsGET.h.ObolTestA;
        delete gga.ItemDefinitionsGET.h.ObolTestMining;
    }
    reset();
});

test("a count of armor sets older than the last change of gear is no gain of the loadout", () => {
    reset();
    game.returns._customBlock_TotalStats = (key) => {
        if (key !== "Drop_Rarity") return 0;
        // Neither what is worn nor the loadout has the set; the game still has the count of the gear worn before.
        if (!Object.hasOwn(gga.DNSM.h, "SetBonusTOTz")) gga.DNSM.h.SetBonusTOTz = { h: { MAGE_SET: 0 } };
        return 100 + gga.DNSM.h.SetBonusTOTz.h.MAGE_SET;
    };
    const old = { h: { MAGE_SET: 50 } };
    try {
        gga.DNSM.h.SetBonusTOTz = old;
        const { before, after } = read("gain", { loadout: "rare-drops" });
        assert.deepEqual([before, after], [100, 100]);
        assert.equal(gga.DNSM.h.SetBonusTOTz, old, "the game's own count is back");
    } finally {
        delete game.returns._customBlock_TotalStats;
        delete gga.DNSM.h.SetBonusTOTz;
    }
    reset();
});

test("a loadout of which nothing can go on isn't worn, whichever part it is", () => {
    const only = (part) =>
        Object.fromEntries(
            ["gear", "tools", "food", "prayers", "chips", "cards", "obols"].map((name) => [name, name === part])
        );
    const plan = (part, fields) => {
        const { changes, worn } = read("preview", { loadout: savedLoadout(fields), parts: only(part) });
        return [changes, worn];
    };
    const none = (n, id) => Array(n).fill(id);
    reset();
    gga.PrayersUnlocked.fill(0);
    gga.PrayersActive.fill(-1);
    assert.deepEqual(plan("prayers"), [0, false], "no prayer unlocked");
    assert.deepEqual(plan("prayers", { prayers: none(12, -1) }), [0, true], "it asks for none, and none is on");
    reset();
    gga.Lab[15].fill(0);
    assert.deepEqual(plan("chips"), [0, false], "no chip owned");
    reset();
    for (const id of Object.keys(gga.Cards[0].h)) gga.Cards[0].h[id] = 0;
    gga.Cards[2].fill("B");
    gga.CardPreset[0].fill("B");
    const level = game.returns._customBlock_RunCodeOfTypeXforThingY;
    game.returns._customBlock_RunCodeOfTypeXforThingY = () => 0;
    try {
        assert.deepEqual(plan("cards"), [0, false], "no card owned");
    } finally {
        game.returns._customBlock_RunCodeOfTypeXforThingY = level;
    }
    reset();
    gga.ObolEquippedOrder = gga.ObolEquippedOrder.map((row) => row.map(() => "ObolLocked1"));
    assert.deepEqual(plan("obols"), [0, false], "every obol slot locked");
    reset();
    for (const part of ["prayers", "chips", "cards", "obols"]) {
        save(read("preview", { loadout: savedLoadout(), parts: only(part) }).writes);
        assert.deepEqual(plan(part), [0, true], `${part} on`);
    }
    reset();
});

test("the loadouts for being away count the game's AFK rate, which their cards raise", () => {
    reset();
    game.returns._customBlock_AFKgainrates = (kind) =>
        kind === "Fighting" ? (gga.Cards[2].includes("wolfB") ? 1.5 : 1) : 0;
    game.returns._customBlock_ExpMulti = () => 200;
    gga.Cards[2].fill("B");
    const parts = { gear: false, tools: false, food: false, chips: false, obols: false, prayers: false };
    try {
        for (const loadout of ["afkexp", "afkfightgmushdb"]) {
            const { before, after, label } = read("gain", { loadout, parts });
            assert.ok(before > 0, label);
            assert.equal(after / before, 1.5, label);
        }
        assert.equal(read("gain", { loadout: "afkexp", parts }).before, 200);
    } finally {
        delete game.returns._customBlock_AFKgainrates;
        delete game.returns._customBlock_ExpMulti;
    }
    reset();
});

test("the game saving the character between a preview and Equip is no other plan", () => {
    reset();
    // The live copy moved on and the game hasn't saved yet: after an Undo, or a card put on by hand.
    const saved = gga.PlayerDATABASE.h[gga.UserInfo[0]].h;
    saved.CardEquip[0] = "w7b7";
    saved.Prayers[0] = 0;
    const shown = read("preview", { loadout: savedLoadout() }).fingerprint;
    saved.CardEquip = gga.Cards[2].slice();
    saved.Prayers = gga.PrayersActive.slice();
    assert.equal(read("preview", { loadout: savedLoadout() }).fingerprint, shown);
    gga.Cards[2][1] = "wolfB";
    assert.notEqual(read("preview", { loadout: savedLoadout() }).fingerprint, shown, "a card put on meanwhile is");
    reset();
});

test("a Watch on what a reading puts on for a moment reports nothing of it, and the next real change", async () => {
    const { monitor } = await importRepo("src/cheats/core/valueMonitor.js");
    reset();
    const { ws } = monitor;
    const { WebSocket: Socket } = globalThis;
    globalThis.WebSocket = { OPEN: 1 };
    const sent = [];
    monitor.ws = { readyState: 1, send: (message) => sent.push(JSON.parse(message).value) };
    try {
        assert.ok(monitor.wrap("weapon", "gga.EquipmentOrder[0][1]").success);
        const worn = gga.EquipmentOrder[0][1];
        for (const name of ["gain", "compare", "preview"]) read(name, { loadout: "rare-drops" });
        assert.equal(gga.EquipmentOrder[0][1], worn);
        assert.deepEqual(sent, []);
        gga.EquipmentOrder[0][1] = "EquipmentWands9";
        assert.deepEqual(sent, ["EquipmentWands9"]);
    } finally {
        monitor.unwrap("weapon");
        monitor.ws = ws;
        globalThis.WebSocket = Socket;
    }
    reset();
});

test("a reading that fails halfway puts every value back", () => {
    reset();
    const before = snapshot();
    let calls = 0;
    game.returns._customBlock_MaxCapacity = () => {
        if (++calls === 1) throw new Error("game says no");
        return 1500;
    };
    try {
        assert.throws(() => read("gain", { loadout: "rare-drops" }), /game says no/);
    } finally {
        game.returns._customBlock_MaxCapacity = (key) => fixture.computed._customBlock_MaxCapacity[key];
    }
    assert.deepEqual(snapshot(), before);
});

test("compare reads the loadout's food at the stacks Equip fills, not at the 1 the plan puts on", () => {
    reset();
    const before = snapshot();
    const skillStats = game.returns._customBlock_SkillStats;
    game.returns._customBlock_SkillStats = (key) =>
        key === "MiningEfficiency" ? gga.EquipmentQuantity[2][0] : skillStats(key);
    const efficiency = (args) =>
        read("compare", { loadout: savedLoadout(), ...args }).stats.find(({ label }) => label === "Mining efficiency");
    try {
        // Golden Kebabs (25000) make room for Golden Nomwich, which gets the same stack.
        assert.deepEqual([efficiency().before, efficiency().after], [25000, 25000]);
        assert.equal(efficiency({ goldenFood: { Lumi: 40000 } }).after, 40000, "the largest stack recorded");
        assert.equal(efficiency({ parts: { food: false } }).after, 25000, "food kept as worn keeps its stack");
    } finally {
        game.returns._customBlock_SkillStats = skillStats;
    }
    assert.deepEqual(snapshot(), before, "every value is put back");
    reset();
});

test("the crystal mob chance stops at the game's cap, as the game rolls it", () => {
    reset();
    const chance = (raw) => {
        game.returns._customBlock_ArbitraryCode = (key) => ({ CrystalSpawnCAP: 0.1, CrystalSpawn: raw })[key];
        try {
            const { stats } = read("compare", { loadout: "rare-drops" });
            const { before, unit } = stats.find(({ label }) => label === "Crystal mob chance");
            return before + unit;
        } finally {
            delete game.returns._customBlock_ArbitraryCode;
        }
    };
    assert.deepEqual([chance(0.002), chance(0.14)], ["0.2%", "10%"]);
});

test("an hour of AFK: the game's kills or resources and EXP, as worn and with the loadout on", async () => {
    const { compareReadings } = await importRepo("src/cheats/helpers/wardrobe/compare.js");
    const reading = (items, exp) => ({
        stats: [{ group: "Skilling", label: "Mining EXP", value: exp }],
        hour: { items, exp },
    });
    const result = compareReadings(reading(10, 5), reading(15, 5), {
        kind: "Mining",
        unit: "ore",
        target: "Vampirium",
    });
    assert.deepEqual(result.hour, {
        activity: "Mining Vampirium",
        rows: [
            { label: "Ore an hour", before: 10, after: 15 },
            { label: "Mining EXP an hour", before: 5, after: 5 },
        ],
    });
    assert.deepEqual(result.stats, [{ group: "Skilling", label: "Mining EXP", before: 5, after: 5 }]);
    assert.equal(compareReadings(reading(1, 1), reading(2, 2), null).hour, null, "no AFK activity, no hour");
});

test("a part switched off is kept as worn: no writes for it, and its section says so", () => {
    reset();
    const all = read("preview", { loadout: savedLoadout() });
    const prefixes = {
        gear: /^EquipmentOrder\[0\]|^EquipmentMap\[0\]|^EquipmentQuantity\[0\]/,
        food: /^Equipment(Order|Map|Quantity)\[2\]/,
        prayers: /^PrayersActive|\.Prayers\[/,
        chips: /^Lab\[/,
        cards: /^Cards\[|CardEquip|CardPreset|CSetEq/,
        obols: /^ObolEquipped/,
    };
    for (const [part, pattern] of Object.entries(prefixes)) {
        assert.ok(
            all.writes.some(({ path }) => pattern.test(path)),
            `the whole loadout changes ${part}`
        );
        const plan = read("preview", { loadout: savedLoadout(), parts: { [part]: false } });
        assert.deepEqual(
            plan.writes.filter(({ path }) => pattern.test(path)),
            [],
            `${part} switched off writes nothing to it`
        );
        assert.ok(plan.writes.length > 0, "the other parts still change");
        const section = plan.sections.find((entry) => entry.part === part);
        assert.deepEqual([section.kept, section.items], [true, []]);
        assert.equal(plan.parts[part], false);
        assert.notEqual(plan.fingerprint, all.fingerprint);
    }
    // Every part off: nothing to write.
    const none = read("preview", {
        loadout: savedLoadout(),
        parts: { gear: false, tools: false, food: false, prayers: false, chips: false, cards: false, obols: false },
    });
    assert.deepEqual([none.writes, none.changes], [[], 0]);
    reset();
});

test("rebuilt gear: town stones of the world reached, the crafting bonus, and the extra crafted slot", () => {
    reset();
    const plan = read("preview", { loadout: savedLoadout() });
    const stats = (path) => plan.writes.find((write) => write.path === path).value;
    // A crafted shirt: 9 slots + 1, Armor Stone V (Defence 10, main stat 6), +8 WIS from crafting.
    assert.equal(stats("EquipmentMap[0][2].h").Defence, 100);
    assert.equal(stats("EquipmentMap[0][2].h").WIS, 68);
    assert.equal(stats("EquipmentMap[0][2].h").Upgrade_Slots_Left, -9);
    // A wand: 5 slots, Weapon Stone V; not crafted.
    assert.equal(stats("EquipmentMap[0][1].h").Weapon_Power, 25);
    assert.equal(stats("EquipmentMap[0][1].h").WIS, 25);
    // The chat ring takes the premium stone of the class's main stat.
    assert.equal(stats("EquipmentMap[0][13].h").WIS, 3);
    // A keychain gets its preferred rolls, or what the saved loadout kept: none, as the worn one, so no write.
    assert.ok(!plan.writes.some((write) => write.path === "EquipmentMap[0][9].h"));
    assert.ok(plan.writes.some((write) => write.path === "EquipmentOrder[0][9]"));
    assert.deepEqual(keychainRoll("EquipmentKeychain22", "WIS"), {
        UQ1txt: "%_MOB_RESPAWN",
        UQ1val: 6,
        UQ2txt: "%_MOB_RESPAWN",
        UQ2val: 6,
    });
});

test("the preview says which picks aren't available, and keeps the current item for them", () => {
    reset();
    set("w3.prayer", false);
    const plan = read("preview", { loadout: "rare-drops" });
    const notes = plan.notes.join("\n");
    assert.match(
        notes,
        /Prehistoric Battlehair requires Character level 650; current level is 500\. Kept current item/
    );
    assert.match(
        notes,
        /Prehistoric Traps requires Trapping level 100; current level is 50\. Equipping Cardboard Traps/
    );
    assert.match(notes, /Golden Bread: food slot 6 is locked/);
    assert.match(notes, /Mini Kruk: card or card slot not unlocked/);
    assert.match(notes, /Chip Gold 10: chip not owned; kept current chip\./);
    const equipment = plan.sections.find((section) => section.title === "Equipment & specials");
    assert.equal(equipment.items[0], "Keep current item");
    assert.equal(equipment.items[1], "Diabolical Wand", "the mage's weapon");
    // Each section names its items' pictures, slot by slot: none for one kept or empty.
    assert.equal(equipment.pictures[0], "");
    assert.equal(
        gga.ItemDefinitionsGET.h[equipment.pictures[1]].h.displayName.replace(/[_|]/g, " "),
        "Diabolical Wand"
    );
    for (const { kept, items, pictures, title } of plan.sections)
        if (!kept) assert.equal(pictures.length, items.length, title);
    assert.equal(
        plan.sections.find((section) => section.title === "Tools").items[6],
        "No eligible tool at your current skill level"
    );
    // Golden food gets the largest golden stack, other food the capacity; a locked slot shows no stack.
    assert.deepEqual(plan.sections.find((section) => section.title === "Food").quantities, [
        25000,
        25000,
        25000,
        25000,
        25000,
        null,
    ]);
    assert.ok(plan.sections.some((section) => section.title === "Prayers"));
});

test("with the prayer cheat on, the loadout takes its longer prayer list up to the open slots", () => {
    reset();
    set("w3.prayer", true);
    const plan = read("preview", { loadout: "rare-drops" });
    const prayers = plan.sections.find((section) => section.title === "Prayers · prayer cheat on");
    assert.equal(prayers.items.filter((name) => name !== "Empty").length, 7, "6 wizard slots + 1 bought");
    assert.equal(plan.notes.filter((note) => /prayer or prayer slot not unlocked/.test(note)).length, 5);
    set("w3.prayer", false);
});

test("the fingerprint ignores food eaten since the preview and sees anything else", () => {
    reset();
    const first = read("preview", { loadout: "rare-drops" });
    gga.EquipmentQuantity[2][0] -= 3;
    assert.equal(read("preview", { loadout: "rare-drops" }).fingerprint, first.fingerprint);
    gga.Lv0[0] = 700;
    assert.notEqual(read("preview", { loadout: "rare-drops" }).fingerprint, first.fingerprint, "the helmet fits now");
    reset();
});

// #336: the preview showed the other food stacks at the carry capacity of the gear worn now (1,475); after Equip they
// were the new gear's (2,270). The game works it out from what is worn, so the preview puts the plan on for a moment.
test("the preview's food stacks get the new gear's carry capacity, and the game is left as it was", () => {
    reset();
    const capacity = game.returns._customBlock_MaxCapacity;
    // The fake game's capacity follows the weapon worn, as the real one follows the gear, prayers and chips.
    game.returns._customBlock_MaxCapacity = () => (gga.EquipmentOrder[0][1] === "EquipmentWands9" ? 2270 : 1500);
    const worn = () => JSON.stringify(Object.keys(fixture.gga).map((key) => (key === "DNSM" ? null : gga[key])));
    const before = worn();
    const calls = game.calls.length;
    try {
        const plan = read("preview", { loadout: savedLoadout() });
        assert.ok(
            plan.writes.some(({ path, value }) => path === "EquipmentOrder[0][1]" && value === "EquipmentWands9")
        );
        assert.deepEqual(plan.foodLimits, { golden: 25000, regular: 2270 });
        // Golden food, then other food, then empty slots.
        const food = plan.sections.find((section) => section.title === "Food");
        assert.deepEqual(food.quantities, [25000, 2270, null, null, null, null]);
        assert.equal(worn(), before, "every value the plan put on is back");
        // The stats are worked out with the plan on, then again with the gear worn.
        assert.equal(game.calls.slice(calls).filter((name) => name === "_customBlock_TotalStats").length, 2);
        assert.equal(read("status").foodLimits.regular, 1500, "the gear worn keeps its own");
    } finally {
        game.returns._customBlock_MaxCapacity = capacity;
        reset();
    }
});

test("refusals: another class's loadout, a broken saved one, an unknown one, a name the paths can't hold", () => {
    reset();
    assert.throws(
        () => read("preview", { loadout: savedLoadout({ classes: ["Warrior"] }) }),
        /not valid for the active class/
    );
    assert.throws(() => read("preview", { loadout: savedLoadout({ equipment: ["Blank"] }) }), /Invalid saved loadout/);
    assert.throws(() => read("preview", { loadout: savedLoadout({ id: "rare-drops" }) }), /Invalid saved loadout/);
    assert.throws(() => read("preview", { loadout: "no-such-loadout" }), /Unknown wardrobe loadout/);
    gga.UserInfo = ["Lumi.Two"];
    gga.GetPlayersUsernames = ["Lumi.Two"];
    assert.throws(() => read("preview", { loadout: savedLoadout() }), /can't be changed from the Wardrobe/);
    reset();
    gga.PixelHelperActor[6] = { behaviors: { getBehavior: () => ({ _GenINFO: [] }) } };
    assert.throws(() => read("preview", { loadout: savedLoadout() }), /Open Cards once/);
    reset();
});

test("save current: the loadout worn now comes back as a valid saved loadout that plans the same gear", () => {
    reset();
    const captured = read("capture");
    assert.match(captured.id, /^saved-[a-z0-9]+$/);
    assert.deepEqual(captured.classes, ["Mage"]);
    for (const slot of [8, 10, 12, 14]) assert.equal(captured.equipment[slot], "Keep");
    assert.deepEqual(captured.food, ["FoodG2", "FoodHealth1", "Blank", "Blank", "Blank", "Blank"]);
    assert.deepEqual(captured.obolSlots[1], ["Blank", "Blank", "Keep", "Keep"], "locked obol slots are kept");
    assert.deepEqual(validateSavedWardrobe({ ...captured, name: "  Mine  " }).name, "Mine");
    assert.deepEqual(captureWardrobe(gga, gga.CustomLists.h).equipment, captured.equipment);
    const plan = read("preview", { loadout: { ...captured, name: "Mine" } });
    assert.ok(!plan.writes.some((write) => write.path === "EquipmentOrder[0][1]"), "the worn sword is kept");
    assert.deepEqual(plan.notes, [], "worn when it was saved, whatever class it is for");
});

// Game v145 put a card set in at place 10 (#491): sets go by bonus key, so a set the game inserts can't shift them.
test("card sets: saved and predefined loadouts keep their set when the game inserts one before it", () => {
    reset();
    gga.Cards[3].h = { "{%_Fight_AFK_Gain_Rate": 12 };
    const captured = read("capture");
    assert.equal(captured.version, 2);
    assert.equal(captured.cardSet, "{%_Fight_AFK_Gain_Rate", "the set's bonus key, not its place");
    gga.Cards[3].h = { "{%_Not_A_Set": 1 };
    assert.throws(() => read("capture"), /Current card set is unknown/);
    reset();

    const lists = gga.CustomLists.h;
    const [stuff, sets] = [lists.CardStuff, lists.CardSets];
    lists.CardStuff = [[["Blank", "0", "0"]], ...stuff];
    lists.CardSets = [["{%_New_Set", "9"], ...sets];
    try {
        save(read("preview", { loadout: savedLoadout() }).writes);
        assert.deepEqual(gga.Cards[3].h, { "{%_Fight_AFK_Gain_Rate": 30 }, "the same set, now at place 8");
        reset();
        const plan = read("preview", { loadout: savedLoadout({ cardSet: "{%_Gone_Set" }) });
        assert.match(plan.notes.join("\n"), /Card set not found in this game version; kept current set\./);
    } finally {
        [lists.CardStuff, lists.CardSets] = [stuff, sets];
        reset();
    }

    // Version 1 kept the place: from 10 on, a place saved before v145 (its id dates it) is the set one further on.
    const bossDps = wardrobePresets.find((preset) => preset.cardSetName === "Bosses n Nightmares").cardSet;
    const old = (cardSet, id = "saved-mxi00000abc") => validateSavedWardrobe(savedLoadout({ version: 1, cardSet, id }));
    assert.equal(bossDps, "{%_Dmg,_Drop,_and_EXP");
    assert.equal(old(11).cardSet, bossDps, "Bosses n Nightmares, saved before v145");
    assert.equal(old(11, "saved-" + Date.UTC(2026, 11, 14).toString(36) + "x").cardSet, "{%_more_Dungeon_Credits");
    assert.equal(old(10).cardSet, "{%_more_Dungeon_Credits");
    assert.equal(old(12).cardSet, "{%_Drop_Rate");
    assert.equal(old(7).cardSet, "{%_Fight_AFK_Gain_Rate", "places below 10 didn't move");
    assert.equal(old(-1).cardSet, -1);
    assert.equal(old(11).version, 2);
    assert.throws(() => old(14), /Invalid saved loadout/, "the empty place after the last set");
    assert.throws(() => old("11"), /Invalid saved loadout/);
    assert.throws(() => validateSavedWardrobe(savedLoadout({ cardSet: 7 })), /Invalid saved loadout/);
});

test("after a loadout lands: wide wardrobestats works the stats out again, then each food stack gets its size", async () => {
    reset();
    const plan = read("preview", { loadout: savedLoadout(), goldenFood: { Lumi: 40000 } });
    save(plan.writes);
    gga.DNSM.h.TotStatMAP.h = { STR: 5 };
    const calls = game.calls.length;
    assert.deepEqual(await cheat("wide wardrobestats"), {
        ok: true,
        message: "Worked out the stats of the character in play again",
    });
    assert.deepEqual(game.calls.slice(calls), [
        "_customBlock_ActionBlock",
        "_customBlock_TalentCalc",
        "_customBlock_TotalStats",
    ]);
    assert.deepEqual(gga.DNSM.h.TotStatMAP.h, {});
    assert.equal(gga.DNSM.h.PrayNonEq, undefined);
    const food = read("food", { goldenMaximum: plan.foodLimits.golden, character: "Lumi" });
    assert.deepEqual(food.writes, [
        { path: "EquipmentQuantity[2][0]", value: 40000 },
        { path: "EquipmentQuantity[2][1]", value: 1500 },
    ]);
    save(food.writes);
    assert.equal(readPath("gga.EquipmentQuantity[2][0]").value, 40000);
    reset();
});

test("an item that doesn't fit its slot is refused, so a hand-edited saved loadout can't put a shirt in the weapon slot", () => {
    reset();
    const equipment = savedLoadout().equipment.slice();
    equipment[1] = "EquipmentShirts36";
    assert.throws(
        () => read("preview", { loadout: savedLoadout({ equipment }) }),
        /Serrated Chest of the Divine doesn't go in Equipment & specials slot 2\. Nothing changed/
    );
    const food = savedLoadout().food.slice();
    food[0] = "EquipmentHats1";
    assert.throws(() => read("preview", { loadout: savedLoadout({ food }) }), /doesn't go in Food slot 1/);
    const tools = savedLoadout().tools.slice();
    tools[1] = "EquipmentTools15";
    assert.throws(() => read("preview", { loadout: savedLoadout({ tools }) }), /doesn't go in Tools slot 2/);
    // What the character wears always fits: a captured loadout plans.
    assert.ok(read("preview", { loadout: { ...read("capture"), name: "Mine" } }).sections.length);
});

test("a loadout saved from what's worn changes nothing; only a piece that differs since is rebuilt", () => {
    reset();
    // Worn rolls a rebuild would replace.
    gga.EquipmentMap[0][0].h = { Defence: 3, STR: 1 };
    gga.ObolEquippedMap[0][0].h = { STR: 1 };
    const captured = { ...read("capture"), name: "Mine" };
    const same = read("preview", { loadout: captured });
    assert.deepEqual([same.writes, same.changes], [[], 0]);
    // The helmet taken off since: Equip puts it back with its rolls, and leaves the rest as worn.
    gga.EquipmentOrder[0][0] = "Blank";
    gga.EquipmentMap[0][0].h = {};
    const back = read("preview", { loadout: captured });
    assert.equal(back.changes, 1);
    assert.deepEqual(back.writes, [
        { path: "EquipmentOrder[0][0]", value: "EquipmentHats1" },
        { path: "EquipmentMap[0][0].h", value: { Defence: 3, STR: 1 } },
    ]);
    // A set saved before the rolls were kept: built new, as then.
    const { rolls, amounts, ...old } = captured;
    assert.ok(rolls && amounts);
    const plan = read("preview", { loadout: old });
    assert.equal(plan.changes, 1);
    assert.deepEqual(
        plan.writes.map(({ path }) => path),
        ["EquipmentOrder[0][0]", "EquipmentMap[0][0].h"]
    );
    assert.equal(plan.writes[1].value.Defence, 10, "Farmer Brim: one slot of Armor Stone V");
    reset();
});

test("an own set comes back exactly as saved: every roll, the obols' extras, and food at the amount the player has", () => {
    reset();
    // Better than what the Wardrobe builds, and with extras it never gives.
    gga.EquipmentMap[0][1].h = { Weapon_Power: 40, UQ1val: 7 };
    gga.EquipmentMap[0][9].h = { UQ1txt: "%_ALL_STATS", UQ1val: 10, UQ2txt: "%_DAMAGE", UQ2val: 10 };
    gga.ObolEquippedMap[0][0].h = { WIS: 6 };
    gga.EquipmentQuantity[2][1] = 777;
    const worn = structuredClone([gga.EquipmentOrder, gga.EquipmentMap, gga.ObolEquippedOrder, gga.ObolEquippedMap]);
    const now = () =>
        structuredClone([gga.EquipmentOrder, gga.EquipmentMap, gga.ObolEquippedOrder, gga.ObolEquippedMap]);
    const mine = { ...read("capture"), name: "Mine" };

    save(read("preview", { loadout: "rare-drops" }).writes);
    assert.notDeepEqual(now(), worn, "the goal is on");
    const kept = gga.EquipmentOrder[2].indexOf("FoodHealth1");
    const plan = read("preview", { loadout: mine });
    assert.equal(plan.ownFood, true);
    save(plan.writes);
    assert.deepEqual(now(), worn);
    if (kept < 0) assert.equal(gga.EquipmentQuantity[2][1], 777, "food the goal took off: as it was saved");
    assert.deepEqual([read("preview", { loadout: mine }).worn, read("gain", { loadout: mine }).changes], [true, 0]);

    // Eaten since, and the same item with other rolls: the food stays as it is, the rolls come back.
    gga.EquipmentQuantity[2][1] = 12;
    gga.EquipmentMap[0][9].h.UQ1val = 6;
    gga.ObolEquippedMap[0][0].h = {};
    const again = read("preview", { loadout: mine });
    assert.deepEqual([again.changes, again.worn], [2, false]);
    assert.deepEqual(
        again.writes.map(({ path }) => path),
        ["EquipmentMap[0][9].h", "ObolEquippedMap[0][0].h"]
    );
    assert.equal(again.sections.find(({ part }) => part === "food").quantities[1], 12);
    reset();
});

test("a broken own set is refused: rolls that aren't rolls, or not one for each item", () => {
    reset();
    const mine = { ...read("capture"), name: "Mine" };
    for (const change of [
        (set) => delete set.amounts,
        (set) => (set.rolls = null),
        (set) => set.rolls.equipment.pop(),
        (set) => (set.rolls.equipment[0] = null),
        (set) => (set.rolls.tools[0] = { STR: [1] }),
        (set) => (set.rolls.obols[0][0] = { STR: null }),
        (set) => (set.rolls.obols[1][0] = { STR: 1 }),
        (set) => (set.amounts[0] = -1),
    ]) {
        const set = structuredClone(mine);
        change(set);
        assert.throws(() => validateSavedWardrobe(set), /Invalid saved loadout/, String(change));
    }
    assert.ok(validateSavedWardrobe(mine).rolls);
    assert.equal(validateSavedWardrobe(savedLoadout()).rolls, undefined, "a set saved before stays valid");
});

test("Max Damage puts on Boss DPS's picks where those bring this account more", () => {
    reset();
    const [boss, most] = ["bossdps", "combat-damage"].map((id) => wardrobePresets.find((preset) => preset.id === id));
    assert.notDeepEqual(boss.chips, most.chips);
    const parts = Object.fromEntries(["gear", "tools", "food", "prayers", "cards", "obols"].map((id) => [id, false]));
    const chips = () => gga.Lab[1].filter((id) => id === 12).length;
    try {
        for (const [each, changed] of [
            [10, true],
            [-10, false],
        ]) {
            game.returns._customBlock_DamageDealed = () => 100 + each * chips();
            const plan = read("preview", { loadout: "combat-damage", parts });
            assert.equal(plan.name, "Max Damage");
            assert.equal(
                plan.writes.some(({ value }) => value === 12),
                changed
            );
            const { before, after } = read("gain", { loadout: "combat-damage", parts });
            assert.ok(after >= before);
        }
    } finally {
        delete game.returns._customBlock_DamageDealed;
    }
    reset();
});

test("the food and Perfect Equipped steps refuse a character other than the one they were planned for", () => {
    reset();
    const before = snapshot();
    for (const name of ["food", "perfect", "perfectFood"])
        assert.throws(() => read(name, { character: "Lumi_Alt" }), { message: "Character changed. Refresh." }, name);
    assert.deepEqual(read("perfectFood", { character: "Lumi" }), [{ path: "EquipmentQuantity[2][1]", value: 1500 }]);
    assert.deepEqual(gga.EquipmentQuantity, before.EquipmentQuantity, "nothing written");
});

test("Perfect Equipped from the page: the gear's upgrades as writes, then the food below capacity raised", () => {
    reset();
    gga.EquipmentOrder[0][2] = "EquipmentShirts36";
    gga.EquipmentMap[0][2].h = { STR: 3, Defence: 2 };
    const perfect = read("perfect");
    assert.deepEqual(perfect.items, ["EquipmentHats1", "EquipmentSword5", "EquipmentShirts36"]);
    assert.deepEqual(perfect.skipped, ["EquipmentCape3"], "a cape has no upgrade slots");
    const shirt = perfect.writes.find((write) => write.path === "EquipmentMap[0][2].h").value;
    assert.deepEqual([shirt.Defence, shirt.WIS, shirt.STR], [100, 68, 0], "old rolls replaced");
    save(perfect.writes);
    assert.deepEqual(read("perfectFood"), [{ path: "EquipmentQuantity[2][1]", value: 1500 }], "golden 25000 stays");
    // What is perfect already isn't rebuilt or counted again.
    gga.EquipmentMap[0][1].h.STR = 1;
    assert.deepEqual(read("perfect").items, ["EquipmentSword5"]);
    reset();
});

test("wide perfectequipped refuses with no character in play and changes nothing", async () => {
    reset();
    gga.UserInfo = [0];
    const before = JSON.stringify(gga.EquipmentMap);
    assert.deepEqual(await cheat("wide perfectequipped"), {
        ok: false,
        message: "No character in play.",
    });
    assert.equal(JSON.stringify(gga.EquipmentMap), before);
    reset();
});

test("wide perfectequipped still rebuilds the gear and raises the food at once", async () => {
    reset();
    const result = await cheat("wide perfectequipped");
    assert.equal(result.ok, true);
    assert.match(result.message, /Perfect Equipped: rebuilt 2 items for WIS; increased 1 food stacks/);
    assert.equal(gga.EquipmentQuantity[2][1], 1500);
    assert.equal(gga.EquipmentMap[0][0].h.Defence, 10, "Farmer Brim: one slot of Armor Stone V");
    reset();
});

test("perfect equipment leaves premium, keychain and protected items alone", () => {
    const a = wardrobeGame().gga;
    a.EquipmentMap[0][0].h = { Premiumified: 1 };
    const plan = planPerfectEquipment(
        a,
        wardrobeGame().definitions,
        wardrobeGame().lists,
        { extraSlot: false, statBonus: 0 },
        0,
        {},
        5
    );
    assert.deepEqual(plan.skipped, ["EquipmentHats1", "EquipmentCape3"]);
    assert.deepEqual(
        plan.equipment.map(({ item }) => item),
        ["EquipmentSword5"]
    );
});

test("food stacks: golden keeps the largest stack seen, other food the capacity", () => {
    const { gga: a, definitions } = wardrobeGame();
    assert.deepEqual(foodStackLimits(a, definitions, 1500, 0), { golden: 25000, regular: 1500 });
    assert.deepEqual(foodStackLimits(a, definitions, 1500, 90000), { golden: 90000, regular: 1500 });
    assert.throws(() => foodStackLimits(a, definitions, -1, 0), /Invalid food capacity/);
});

test("Golden Peanuts are golden food too: Equip never shrinks their stack to the carry capacity", () => {
    reset();
    gga.ItemDefinitionsGET.h.PeanutG = { h: { displayName: "Golden_Peanut", typeGen: "cFood", Type: "GOLDEN_FOOD" } };
    gga.EquipmentOrder[2][0] = "PeanutG";
    try {
        const food = savedLoadout().food.slice();
        food[0] = "PeanutG";
        const plan = read("preview", { loadout: savedLoadout({ food }) });
        assert.deepEqual(plan.sections.find(({ part }) => part === "food").quantities.slice(0, 2), [25000, 1500]);
        assert.deepEqual(plan.foodLimits, { golden: 25000, regular: 1500 });
        save(plan.writes);
        const { writes } = read("food", { goldenMaximum: plan.foodLimits.golden, character: "Lumi" });
        assert.equal(writes.find(({ path }) => path === "EquipmentQuantity[2][0]").value, 25000);
    } finally {
        delete gga.ItemDefinitionsGET.h.PeanutG;
        reset();
    }
});

test("special gear rolls: arcane by drop quality, tempest by the world it drops in", () => {
    assert.deepEqual(arcaneRoll("EquipmentRingsArc0", 300), { UQ1val: 60, UQ2val: 60, AwesomeStats: 1 });
    assert.throws(() => arcaneRoll("EquipmentWandsArc0", 0), /quality is unavailable/);
    assert.deepEqual(tempestRoll("EquipmentBowsTempest2", 3), {
        Speed: 6,
        Weapon_Power: 46,
        UQ1val: 30,
        AwesomeStats: 1,
    });
    assert.throws(() => tempestRoll("EquipmentBowsTempest2", -1), /No unlocked world/);
});

test("the best tool skips one the game hasn't released: a recipe without a crafting level", () => {
    const { ItemToCraftNAME: names, ItemToCraftEXP: levels } = gga.CustomLists.h;
    const pickaxe = (id, lv) => {
        gga.ItemDefinitionsGET.h[id] = structuredClone(gga.ItemDefinitionsGET.h.EquipmentTools15);
        Object.assign(gga.ItemDefinitionsGET.h[id].h, { displayName: id, lvReqToEquip: lv });
    };
    const best = () =>
        bestWardrobeTool({ ...gga, Lv0: Array(20).fill(500) }, { ...gga.ItemDefinitionsGET.h }, gga.CustomLists.h, 0);
    // v145's Brimstone Pickaxe: in the anvil's list, with a cost and no level.
    pickaxe("EquipmentTools17", 130);
    names.push(["EquipmentTools16", "EquipmentTools17"]);
    levels.push([["85", "1000"]]);
    try {
        assert.equal(best(), "EquipmentTools15");
        levels[1].push(["90", "1000"]); // the update that releases it
        assert.equal(best(), "EquipmentTools17");
        // A tool that isn't crafted (a drop, a shop's) has no recipe at all and stays a pick.
        pickaxe("EquipmentTools99", 140);
        assert.equal(best(), "EquipmentTools99");
    } finally {
        names.pop();
        levels.pop();
        delete gga.ItemDefinitionsGET.h.EquipmentTools17;
        delete gga.ItemDefinitionsGET.h.EquipmentTools99;
    }
});
