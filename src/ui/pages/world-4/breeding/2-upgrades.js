/**
 * W4 - Breeding › Upgrades
 *
 * Data sources:
 *   gga.Breeding[2][n]                  - breeding upgrade n's level; PetUpgMaxLV(0, n) is its max
 *   gga.Breeding[3][8]                  - dead cells, what the upgrades cost
 *   PetUpgBONUS(n, 0)                   - what it gives now
 *   cList.PetUpgradeINFO[n][0, 9, 10]   - its name, what it does, and its bonus in the game's words
 *
 * The game's Upgrades screen as pictures, the dead cells over them.
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputedMany } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { bonusText, cleanName, linesOf, toInt } from "../../../components/views/account/accountShared.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";

const UPGRADES_PATH = "Breeding[2]";
const DEAD_CELLS_PATH = "Breeding[3][8]";

// "Gene_Splicing_}_Helps_unlock_next_Mob_type": the upgrade's name is what comes before the game's number mark.
const upgradeName = (raw, index) => cleanName(String(raw ?? "").split("}")[0], `Upgrade ${index}`);

// The game marks the bonus' number with "}" ("+}_Egg_Max", "}x_Chance"), where most lists use "{". The first upgrade is
// the game's filler, whose level adds 1% breeding EXP (its own text says so).
const bonusRaw = (raw, index) =>
    index === 0 ? "+{%_Breeding_EXP" : raw === "_" ? "" : String(raw ?? "").replace(/}/g, "{");
// "5x Chance" at its level; in a search and before the game said the number, "Chance".
const upgradeBonus = (raw, index, number = null) =>
    bonusText(number === null ? bonusRaw(raw, index).replace("{x", "}x") : bonusRaw(raw, index), number);
const whatItDoes = (raw, index) => {
    if (index === 0) return "The game's own name for it. Each level gives 1% Breeding EXP.";
    const { short, more } = upgradeWords(raw);
    return [short && !/[.!?]$/.test(short) ? `${short}.` : short, more].filter(Boolean).join(" ");
};

// The first one is the game's own for none picked ("No_Upgrade_Selected", "Filler").
const isUpgrade = (rawName) => !/^\s*(No_Upgrade_Selected\s*)?$/.test(rawName ?? "");
const readDefs = async () =>
    toIndexedArray((await readCList("PetUpgradeINFO")) ?? [])
        .map((raw, index) => ({ index, def: toIndexedArray(raw ?? []) }))
        .filter(({ def }) => isUpgrade(def[0]));

const readUpgrades = async () => {
    const [rawLevels, defs, deadCells] = await Promise.all([gga(UPGRADES_PATH), readDefs(), gga(DEAD_CELLS_PATH)]);
    const levels = toIndexedArray(rawLevels ?? []);
    const maximums = await readComputedMany(
        "breeding",
        "PetUpgMaxLV",
        defs.map(({ index }) => [0, index])
    );
    return [
        {
            id: "cells",
            small: true,
            things: [
                {
                    id: "cells",
                    name: "Dead cells",
                    picture: "page:PetDeadCell",
                    lines: ["What the upgrades cost."],
                    fields: [{ label: "Amount", path: DEAD_CELLS_PATH, value: toInt(deadCells, { min: 0 }) }],
                },
            ],
        },
        {
            id: "upgrades",
            label: "Upgrades",
            reset: { label: "Reset all", verb: "Reset", to: "to 0" },
            columns: [7, 6, 5, 4],
            things: defs.map(({ index, def }, i) => {
                const name = upgradeName(def[0], index);
                if (!maximums[i]?.ok) throw new Error(`Couldn't read the max level of ${name}. Refresh.`);
                const [bonus, does] = [upgradeBonus(def[10], index), whatItDoes(def[9], index)];
                return {
                    id: String(index),
                    name,
                    // The game draws upgrade n with its picture n - 1; its filler has none and shows the skill it gives.
                    picture: index ? `breeding-upgrade:${index - 1}` : "page:ClassIcons52",
                    words: { short: bonus, now: () => bonus, also: () => does, more: does },
                    fields: [
                        {
                            path: `${UPGRADES_PATH}[${index}]`,
                            value: toInt(levels[index], { min: 0 }),
                            max: toInt(maximums[i].value, { min: 0 }),
                        },
                    ],
                };
            }),
        },
    ];
};

// What each gives at its level, as the game works it out.
const readGives = async () => {
    const defs = await readDefs();
    const bonuses = await readComputedMany(
        "breeding",
        "PetUpgBONUS",
        defs.map(({ index }) => [index, 0])
    );
    return defs.flatMap(({ index, def }, i) => {
        const number = Number(bonuses[i]?.value);
        if (!bonuses[i]?.ok || !Number.isFinite(number)) return [];
        return [[String(index), upgradeBonus(def[10], index, Math.round(100 * number) / 100)]];
    });
};

const UpgradesTab = () =>
    UpgradesPage({
        title: "Upgrades",
        description: "Breeding upgrades and the dead cells that buy them.",
        word: (n) => `upgrade${n === 1 ? "" : "s"}`,
        read: readUpgrades,
        gives: readGives,
    });

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(
        await readCList("PetUpgradeINFO"),
        (upgrade, i) => isUpgrade(upgrade[0]) && [upgradeName(upgrade[0], i), upgradeBonus(upgrade[10], i)]
    );

export default definePage({
    id: "w4.breeding.upgrades",
    world: 4,
    system: "Breeding",
    tab: "Upgrades",
    description: "Breeding upgrade levels and dead cells.",
    keywords: ["Mob Upgrades"],
    lines,
    component: UpgradesTab,
});
