/**
 * W5 - Hole › Villagers
 *
 * The village on top of the Hole: the villagers, then each one's own screen as a tab (the Explorer's opals, the
 * Engineer's schematics, the Conjuror's Majiks, the Measurer's measurements, the Librarian's studies). One read of the
 * game fills every tab.
 *
 * Data sources (gga.Holes is one list per system):
 *   Holes[1][v], [2][v], [3][v] - villager v's level, EXP and the opals invested in it; cList.HolesInfo[20][v] names it
 *                                 ("Explorer_@___@_...")
 *   Holes[7][c]                 - opals found in cavern c; cList.HolesInfo[68][c] names the cavern ("BRUH": to come)
 *   Holes[13][n]                - schematic n: 1 once unlocked; cList.HolesBuildings[n] [0] its name, [5] what it does;
 *                                 cList.HolesInfo[40] the order the Engineer lists them in
 *   Holes[4 + g][n]             - Majik n's level in group g (Hole, Village, Idleon); cList.CosmoUpgrades[g][n] [2] its
 *                                 name, [3] what it does, [0] how much of it a level gives (_customBlock_Holes
 *                                 "CosmoBonusQTY"; Beeg Beeg Forge is 3 to the power of its level)
 *   Holes[22][n]                - measurement n's level; cList.HolesInfo[54][n] what it boosts ("访" stands for "&")
 *   Holes[26][c]                - the Librarian's study level for cavern c
 *
 * Pictures (the game's "Hole" files): UIvillager<v>, UIbuildUpg<n> for schematic n, POI<c> for cavern c's way in,
 * UIcosmoUpg<A, B, C> for a Majik group's own shape (0 without a level, 1 with one). Measure<n>: the Measurer's own sign.
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { noteLines, UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, cleanName, normalCase, toNum } from "../../../components/views/account/accountShared.js";

const plural = (word) => (n) => `${word}${n === 1 ? "" : "s"}`;

const MAJIKS = [
    { label: "Hole Majik", shape: "A" },
    { label: "Village Majik", shape: "B" },
    { label: "Idleon Majik", shape: "C" },
];
// A Majik the game hasn't made yet ("Who am I to tell you what bonus I give?").
const UNMADE = "Confused Bonus";

// The caverns, named; the game's "BRUH" marks one still to come.
const caverns = (data) =>
    data.caverns.map((raw, c) => ({ c, name: normalCase(raw) })).filter(({ name }) => name && name !== "Bruh");
// The Jars' way in is drawn in more than one part; the first is the whole of it.
const cavernPicture = (c) => `hole:${c === 10 ? "POI10_0" : `POI${c}`}`;

/** One number per cavern: the opals found there, the Librarian's studies of it. */
const perCavern = (data, tab, group, field) => [
    {
        id: tab,
        tab,
        word: plural("cavern"),
        things: caverns(data).map(({ c, name }) => ({
            id: `${tab}${c}`,
            name,
            picture: cavernPicture(c),
            fields: [{ ...field, path: `Holes[${group}][${c}]`, value: toNum(data.holes[group]?.[c], 0) }],
        })),
    },
];

const TABS = [
    {
        id: "villagers",
        label: "Villagers",
        groups: (data, { held }) => [
            {
                id: "villagers",
                tab: "villagers",
                word: plural("villager"),
                large: true,
                columns: [6, 3],
                // Set all sets each villager's level; its EXP and opals stay its own.
                sets: [{ field: "level", label: "Level" }],
                things: data.villagers
                    .map((raw, v) => ({ v, name: cleanName(String(raw ?? "").split("_@_")[0]) }))
                    // Villagers the game hasn't named yet ("???") stay off.
                    .filter(({ name }) => name && !name.includes("?"))
                    .map(({ v, name }) => {
                        const number = (group) => ({
                            path: `Holes[${group}][${v}]`,
                            value: toNum(data.holes[group]?.[v], 0),
                        });
                        const id = `villager${v}`;
                        return {
                            id,
                            name,
                            picture: `hole:UIvillager${v}`,
                            note: () =>
                                noteLines(
                                    `Lv ${held(id, "level")}`,
                                    `${held(id, "opals")} ${plural("opal")(held(id, "opals"))}`
                                ),
                            fields: [
                                { key: "level", ...number(1) },
                                { key: "exp", label: "EXP", running: true, ...number(2) },
                                { key: "opals", label: "Opals", ...number(3) },
                            ],
                        };
                    }),
            },
        ],
    },
    { id: "opals", label: "Opals", groups: (data) => perCavern(data, "opals", 7, { label: "Opals" }) },
    {
        id: "engineer",
        label: "Engineer",
        groups: (data) => [
            {
                id: "engineer",
                tab: "engineer",
                word: plural("schematic"),
                flip: { on: "Unlock all", did: "unlocked", off: { label: "Lock all", verb: "Lock" } },
                things: schematicsOf(data).map(({ index, name, bonus }) => ({
                    id: `schematic${index}`,
                    name,
                    picture: `hole:UIbuildUpg${index}`,
                    lines: [bonus],
                    search: bonus,
                    on: {
                        label: "Unlocked",
                        off: "Locked",
                        path: `Holes[13][${index}]`,
                        value: toNum(data.holes[13]?.[index], 0) > 0,
                    },
                })),
            },
        ],
    },
    {
        id: "conjuror",
        label: "Conjuror",
        groups: (data, { held }) =>
            MAJIKS.map(({ label, shape }, g) => ({
                id: `majiks${g}`,
                tab: "conjuror",
                label,
                word: plural("Majik"),
                things: toIndexedArray(data.majiks[g] ?? [])
                    .map((raw, n) => {
                        const def = toIndexedArray(raw ?? []);
                        const id = `majik${g}-${n}`;
                        const each = Number(def[0]) || 0;
                        const path = `Holes[${4 + g}][${n}]`;
                        return {
                            id,
                            name: cleanName(def[2], `${label} ${n + 1}`),
                            picture: () => `hole:UIcosmoUpg${shape}${held(id, path) > 0 ? 1 : 0}`,
                            looks: [0, 1].map((has) => `hole:UIcosmoUpg${shape}${has}`),
                            // What it adds up to, or which god it links, is only on the game's own screen.
                            words: upgradeWords(
                                String(def[3] ?? "").replace(/[\s_@]*(Total_Bonus:|@_Y_@_Z).*$/i, ""),
                                (level) => (g === 2 && n === 1 ? Math.max(1, 3 ** level) : Math.floor(each * level))
                            ),
                            fields: [{ path, value: toNum(data.holes[4 + g]?.[n], 0) }],
                        };
                    })
                    .filter(({ name }) => name !== UNMADE),
            })),
    },
    {
        id: "measurer",
        label: "Measurer",
        groups: (data) => [
            {
                id: "measurements",
                tab: "measurer",
                word: plural("measurement"),
                things: data.measurements
                    .map((raw, n) => ({ n, bonus: normalCase(bonusText(String(raw ?? "").replace(/访/g, "&"))) }))
                    .filter(({ bonus }) => bonus)
                    .map(({ n, bonus }) => ({
                        id: `measurement${n}`,
                        name: bonus.replace(/ %$/, ""),
                        // Some boost the same thing: each keeps its number.
                        full: `${bonus.replace(/ %$/, "")} (Measurement ${n + 1})`,
                        picture: `hole:Measure${n}`,
                        search: `Measurement ${n + 1}`,
                        fields: [{ path: `Holes[22][${n}]`, value: toNum(data.holes[22]?.[n], 0) }],
                    })),
            },
        ],
    },
    { id: "librarian", label: "Librarian", groups: (data) => perCavern(data, "librarian", 26, {}) },
];

const readVillage = async () => {
    const [rawHoles, ...lists] = await Promise.all([
        gga("Holes"),
        // game names: clist
        ...["HolesInfo[20]", "HolesInfo[68]", "HolesBuildings", "HolesInfo[40]", "CosmoUpgrades", "HolesInfo[54]"].map(
            (path) => readCList(path)
        ),
    ]);
    const [villagers, cavernNames, buildings, order, majiks, measurements] = lists.map((list) =>
        toIndexedArray(list ?? [])
    );
    return {
        holes: toIndexedArray(rawHoles ?? []).map((part) => toIndexedArray(part ?? [])),
        villagers,
        caverns: cavernNames,
        buildings,
        order,
        majiks,
        measurements,
    };
};

// The Engineer's schematics in the game's order.
const schematicsOf = (data) => {
    const order = new Map(data.order.map((index, place) => [Number(index), place]));
    return data.buildings
        .map((raw, index) => {
            const def = toIndexedArray(raw ?? []);
            const name = cleanName(def[0]);
            // Some lines lead with the number's unit ("/hr Bucket Fill Rate") or are only a multiplier ("X").
            const bonus = bonusText(def[5])
                .replace(/^\/hr\s+/, "")
                .replace(/^X(\s+|$)/, "");
            // The list ends on a row the game hasn't written yet ("NameNameName").
            return name && !/^(Name)+$/.test(name) ? { index, name, bonus } : null;
        })
        .filter(Boolean)
        .sort((a, b) => (order.get(a.index) ?? a.index + 1e4) - (order.get(b.index) ?? b.index + 1e4));
};

const Villagers = () =>
    UpgradesPage({
        title: "Villagers",
        description: "The villagers, and each one's own screen.",
        page: "w5.hole.villagers",
        what: "Villagers",
        word: plural("thing"),
        tabs: TABS.map(({ id, label }) => ({ id, label })),
        // Six tabs: on a phone they take two rows instead of running off the side.
        tabbed: { wrap: true },
        read: async (page) => {
            const data = await readVillage();
            return TABS.flatMap(({ groups }) => groups(data, page));
        },
    });

// Its lines, for the menu's search.
const lines = async () => {
    const data = await readVillage();
    return TABS.flatMap(({ id, groups }) =>
        groups(data, { held: () => 0 })
            .flatMap(({ things }) => things)
            .map(({ name, words, search }) => [name, words?.short ?? search ?? "", id])
    );
};

export default definePage({
    id: "w5.hole.villagers",
    world: 5,
    system: "Hole",
    tab: "Villagers",
    tabs: TABS.map(({ id, label }) => ({ id, label })),
    description: "Villager levels, opals, schematics, Majiks, measurements and studies.",
    keywords: [
        "Explorer",
        "Engineer",
        "Conjuror",
        "Measurer",
        "Librarian",
        "Opals",
        "Schematics",
        "Cosmo",
        "Majiks",
        "Measure",
        "Measurements",
        "Studies",
    ],
    lines,
    component: Villagers,
});
