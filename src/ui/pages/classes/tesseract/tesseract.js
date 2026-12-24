/**
 * Classes - Tesseract (Arcane Cultist)
 *
 * The Tesseract's upgrades as pictures with the tachyons that buy them as small tiles over them, and Map Bonuses: each
 * map by its monster, with the kills on its Arcane Crystals (UpgradesPage).
 *
 * Data sources:
 *   gga.Arcane[n]                   - Tesseract upgrade n's level (cList.ArcaneUpg: [0] name, [4] max level, 999999 for
 *                                     none, [9] its line; "Boundless Energy" rows are pages still to come)
 *   ArcaneType("ArcaneUpgBonus")    - what an upgrade gives now
 *   gga.OptionsListAccount[388-394] - tachyons: Purple (Singulon), Brown (Doubulon), Green (Verdon), Red (Bludon),
 *                                     Silver (Massivon), Gold (Aurion), collected in all
 *   gga.MapBon[m][0-2]              - map m's crystal kills: purple (drop rate), yellow (EXP), blue (AFK)
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { amountText, UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import {
    givesNow,
    readUpgrades,
    spentThings,
    upgradeThings,
} from "../../../components/views/account/masterclassParts.js";
import { cleanName, toInt } from "../../../components/views/account/accountShared.js";

const LEVELS = "Arcane";
const upgradesNow = () => readUpgrades({ definitions: "ArcaneUpg" });

const TACHYONS = [
    { name: "Singulon", full: "Singulon (Purple Tachyons)", option: 388, picture: "tachyon:0_x1" },
    { name: "Doubulon", full: "Doubulon (Brown Tachyons)", option: 389, picture: "tachyon:1_x1" },
    { name: "Verdon", full: "Verdon (Green Tachyons)", option: 390, picture: "tachyon:2_x1" },
    { name: "Bludon", full: "Bludon (Red Tachyons)", option: 391, picture: "tachyon:3_x1" },
    { name: "Massivon", full: "Massivon (Silver Tachyons)", option: 392, picture: "tachyon:4_x1" },
    { name: "Aurion", full: "Aurion (Gold Tachyons)", option: 393, picture: "tachyon:5_x1" },
    { name: "Collected", full: "Tachyons collected", option: 394, picture: "class:40" },
];

// ---- Map Bonuses -------------------------------------------------------------------------------------------------

const CRYSTALS = [
    { key: "purple", label: "Drop Rate" },
    { key: "yellow", label: "EXP" },
    { key: "blue", label: "AFK" },
];
// Each world's portal, for a map nothing is fought on (a town).
const PORTALS = ["green", "orange", "blue", "purple", "red", "w6", "w7"].map((name) => `town:${name}`);
const WORLDS = PORTALS.length;
// The game's own names for maps nobody can stand on: only the map one is on counts.
const NO_MAP = ["PlayerSelect", "Unused", "Z"];

// The world a map is in: the world whose Death Note lists the map's monster, else its number's fifty.
const worldOf = (mapIndex, target, deathNoteMobs) => {
    const listed = deathNoteMobs.findIndex((mobs) => target && mobs.includes(target));
    if (listed >= 0) return listed + 1;
    if (mapIndex === 37) return 2;
    if (mapIndex === 166) return 4;
    return Math.min(WORLDS, Math.floor(mapIndex / 50) + 1);
};

// The maps with crystals, by the name the game shows.
const readMaps = async () => {
    const [rawMapBon, rawNames] = await Promise.all([gga("MapBon"), gga("CustomLists.h.MapDispName")]);
    const names = toIndexedArray(rawNames ?? []);
    return toIndexedArray(rawMapBon ?? [])
        .map((raw, m) => ({ m, values: toIndexedArray(raw ?? []), name: cleanName(names[m]) }))
        .filter(({ values, name }) => values.length >= 3 && name && !NO_MAP.includes(name));
};

const mapGroups = async (held) => {
    const killsOf = (id) => CRYSTALS.reduce((sum, { key }) => sum + Number(held(id, key)), 0);
    const [maps, rawTargets, rawDeathNote] = await Promise.all([
        readMaps(),
        gga("CustomLists.h.MapAFKtarget"),
        gga("CustomLists.h.DeathNoteMobs"),
    ]);
    const targets = toIndexedArray(rawTargets ?? []);
    const deathNoteMobs = toIndexedArray(rawDeathNote ?? []).map((mobs) => toIndexedArray(mobs ?? []));
    return Array.from({ length: WORLDS }, (_, w) => ({
        id: `maps-${w + 1}`,
        tab: "maps",
        label: `World ${w + 1}`,
        job: { id: "maps", label: "All", each: true },
        sets: [{ field: "*", label: "Kills", word: (n) => (n === 1 ? "map" : "maps") }],
        word: (n) => (n === 1 ? "map" : "maps"),
        things: maps
            .filter(({ m }) => worldOf(m, targets[m], deathNoteMobs) === w + 1)
            .map(({ m, values, name }) => ({
                id: `map-${m}`,
                name,
                picture: `mob:${targets[m]}`,
                instead: PORTALS[w],
                lines: ["Kills on its Arcane Crystals"],
                // Of all three.
                note: () => amountText(killsOf(`map-${m}`)),
                bare: () => !killsOf(`map-${m}`),
                fields: CRYSTALS.map(({ key, label }, c) => ({
                    key,
                    label,
                    path: `MapBon[${m}][${c}]`,
                    value: toInt(values[c], { min: 0 }),
                })),
            })),
    }));
};

// ---- The page ----------------------------------------------------------------------------------------------------

const TABS = [
    {
        id: "upgrades",
        label: "Upgrades",
        keywords: ["Arcanist", "Tesseract upgrades", "Singulon", "Aurion", "Tachyon", "Tachyons"],
    },
    {
        id: "maps",
        label: "Map Bonuses",
        keywords: ["Map Crystals", "Arcane Crystals", "Maps", "MapBon", "Crystal kills"],
    },
];

const read = async ({ held }) => {
    const [upgrades, levels, tachyons, maps] = await Promise.all([
        upgradesNow(),
        gga(LEVELS),
        spentThings(TACHYONS),
        mapGroups(held),
    ]);
    return [
        {
            id: "tachyons",
            tab: "upgrades",
            small: true,
            pick: "Tachyons",
            word: () => "kinds of tachyons",
            sets: [{ field: null, label: "Amount" }],
            things: tachyons,
        },
        {
            id: "upgrades",
            tab: "upgrades",
            pick: "Upgrades",
            things: upgradeThings({ upgrades, levels, levelsPath: LEVELS, pictureOf: (n) => `tesseract:${n}` }),
        },
        ...maps,
    ];
};

// Its lines, for the menu's search, each with its tab: a hit opens there.
const lines = async () => [
    ...TACHYONS.map(({ name, full }) => [name, /\((.+)\)/.exec(full)?.[1] ?? "", "upgrades"]),
    ...(await upgradesNow()).map(({ name, bonus }) => [name, bonus, "upgrades"]),
    ...(await readMaps()).map(({ name }) => [name, "", "maps"]),
];

export default definePage({
    id: "classes.tesseract",
    world: "classes",
    system: "Tesseract",
    description: "The Arcane Cultist's Tesseract upgrades, tachyons and map bonuses.",
    keywords: ["Arcane Cultist", "Arcanist", "Masterclass"],
    tabs: TABS,
    lines,
    component: () =>
        UpgradesPage({
            title: "Tesseract",
            page: "classes.tesseract",
            description: "The Arcane Cultist's Tesseract upgrades, tachyons and map bonuses.",
            tabs: TABS.map(({ id, label }) => ({ id, label })),
            word: (n) => (n === 1 ? "upgrade" : "upgrades"),
            read,
            gives: async () =>
                givesNow({
                    upgrades: await upgradesNow(),
                    levelsPath: LEVELS,
                    namespace: "arcane",
                    name: "ArcaneUpgBonus",
                }),
            automation: { page: "automation.masterclasses", tab: "tesseract" },
        }),
});
