/**
 * World 7 - Jelly Operator
 *
 * Upgrades: the game's own order (Research[44]) of JellyUPG[n]: [0] name, [1] max, [2] what its price grows by, [3] what a
 * level gives, [4] what its price starts from, [5] the game's text; each with its level (Research[17][n]) and, for the
 * ones the game allows (Research[61]), whether it is doubled (Spelunk[53]). Over them the Bloodcells (Research[7][11]) and
 * the operations left ([10]). Cells: each one's level (Research[16][c]); a typed one starts its XP (Research[15][c]) anew.
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { deleteGga, gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { CELL_NAMES as CELLS, JellyPlanner } from "../../../components/views/account/JellyPlanner.js";
import { useUpgradeDoublers } from "../../../components/views/account/UpgradeDoublers.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import {
    bonusText,
    cleanName,
    linesOf,
    realMax,
    toInt,
    writeManyVerified,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const TABS = [
    { id: "upgrades", label: "Upgrades", keywords: ["Jelly Upgrades", "Bloodcells", "Operations", "Doublers"] },
    { id: "cells", label: "Cells", keywords: ["Jelly Cells"] },
    { id: "planner", label: "Planner", keywords: ["Jelly layout", "Best layout", "Obstruction", "Upgrade path"] },
];
// The first eight upgrades unlock one cell each, in the order of CELLS.
// The highest level whose needed XP is a number the game can still hold.
const CELL_LEVEL_LIMIT = Math.floor(Math.log(Number.MAX_VALUE / 20) / Math.log(1.3)) - 1;
// These two change how many slots there are; the game counts them again once its own count is gone.
const SLOT_UPGRADES = [8, 9];
// The names too long for two lines under a picture; the right side and the search have them in full.
const SHORT_NAMES = [
    [/ Cell Cultivation$/, " Cell"],
    [/^Cells of Three, Better They Be!$/, "Cells of Three"],
];
const shortOf = (name) => SHORT_NAMES.reduce((short, [long, own]) => short.replace(long, own), name);

/** The highest level whose price is a number the game can still hold, for an upgrade without a max. */
const priceLimit = (upgrade, place) => {
    const growth = Number(upgrade[2]);
    if (!(growth > 1)) return Number.MAX_SAFE_INTEGER;
    const start =
        Math.max(0.1, Number(upgrade[4]) || 1) *
        (1 + place / 7) *
        (6 + 5 * place + place ** 2) *
        (1.4 + Math.max(0, place - 3) / 30) ** Math.max(0, place - 4) *
        1.3 ** Math.max(0, place - 20);
    return Math.max(0, Math.floor((Math.log(Number.MAX_VALUE) - Math.log(start)) / Math.log(growth)) - 2);
};
/** The Research level the game opens an upgrade at, by its place. */
const opensAt = (place) => 15 + 2 * place + Math.floor(place / 15) - Math.floor(place / 11);

const writeUpgrade = (id) => async (next) => {
    await writeVerified(`Research[17][${id}]`, next);
    await deleteGga("DNSM.h.JellySlotz");
    return next;
};
const writeCell = (id) => async (next) => {
    let failed = null;
    let uncounted = null;
    await writeManyVerified([
        { path: `Research[16][${id}]`, value: next },
        { path: `Research[15][${id}]`, value: 0, says: { beside: true } },
    ]).catch((error) => (failed = error));
    // The game's own total of the levels, which it works out again once it is gone.
    await deleteGga("DNSM.h.CellLV_tot").catch((error) => (uncounted = error));
    if (failed) throw new Error("Couldn't save all of it. Refresh.");
    if (uncounted) throw new Error("Saved. Totals may be off. Refresh.");
    return next;
};

const JellyPage = () => {
    const doublers = useUpgradeDoublers(
        { path: "Spelunk[53]", ownedMethod: "JellyOpDoublersOwned", eligiblePath: "Research[61]" },
        van.state(false)
    );
    const doubled = (id) => doublers.selected.val.includes(id);

    const read = async ({ held }) => {
        const [rawDefinitions, rawOrder, rawResearch, rawLevel] = await Promise.all([
            readCList("JellyUPG"),
            readCList("Research[44]"),
            gga("Research"),
            gga("Lv0[20]"),
            doublers.load(),
        ]);
        const definitions = toIndexedArray(rawDefinitions ?? []);
        const research = toIndexedArray(rawResearch ?? []);
        const [stats, cellLevels, levels] = [7, 16, 17].map((index) => toIndexedArray(research[index] ?? []));
        const researchLevel = Number(rawLevel) || 0;

        const upgrades = toIndexedArray(rawOrder ?? [])
            .map((raw, place) => ({ id: Number(raw), place, upgrade: toIndexedArray(definitions[Number(raw)] ?? []) }))
            .filter(({ id, upgrade }) => Number.isInteger(id) && String(upgrade[0] ?? "").trim())
            .map(({ id, place, upgrade }) => {
                const name = cleanName(upgrade[0]);
                const locked = researchLevel < opensAt(place);
                const max = realMax(upgrade[1]);
                return {
                    id: `upgrade-${id}`,
                    name: shortOf(name),
                    full: name,
                    picture: `jelly:Upg${id}`,
                    words: upgradeWords(upgrade[5], (level) => level * Number(upgrade[3]) * (doubled(id) ? 2 : 1)),
                    lines: locked ? [`Locked: the game opens it at Research LV ${opensAt(place)}.`] : [],
                    mark: () => (doubled(id) ? "×2" : ""),
                    // A locked one without a level says so in its level's place.
                    ...(locked && {
                        note: (level) =>
                            level ? `Lv ${level.toLocaleString("en-US")}${doubled(id) ? " ×2" : ""}` : "Locked",
                    }),
                    // The Rift Guy's is a joke: the game never gives it a level.
                    ...(max !== 0 && {
                        fields: [
                            {
                                path: `Research[17][${id}]`,
                                value: Math.max(0, Number(levels[id]) || 0),
                                max,
                                limit: max ?? priceLimit(upgrade, place),
                                ...(SLOT_UPGRADES.includes(id) && { write: writeUpgrade(id) }),
                            },
                        ],
                        switches: doublers.switchesOf(id),
                    }),
                };
            });
        const opened = () =>
            CELLS.reduce((sum, _, id) => sum + Number(held(`upgrade-${id}`, `Research[17][${id}]`)), 0);
        const cells = CELLS.map((name, id) => ({
            id: `cell-${id}`,
            name,
            full: `${name} Cell`,
            picture: `jelly:Unit${id}`,
            lines: [
                "A new level starts its XP at 0.",
                () => (opened() > id ? "" : "Locked: the upgrades open the cells one after another."),
            ],
            note: (level) => (opened() > id || level ? `Lv ${level.toLocaleString("en-US")}` : "Locked"),
            fields: [
                {
                    path: `Research[16][${id}]`,
                    value: toInt(cellLevels[id], { min: 0 }),
                    limit: CELL_LEVEL_LIMIT,
                    write: writeCell(id),
                },
            ],
        }));
        const stat = (index, name, picture, field) => ({
            id: `stat-${index}`,
            name,
            picture,
            fields: [
                {
                    label: "Amount",
                    path: `Research[7][${index}]`,
                    value: Math.max(0, Number(stats[index]) || 0),
                    ...field,
                },
            ],
        });
        return [
            {
                id: "has",
                tab: "upgrades",
                small: true,
                things: [
                    stat(11, "Bloodcells", "jelly:Upg23", { running: true }),
                    stat(10, "Operations left", "town:JellyCube", {}),
                ],
            },
            {
                id: "upgrades",
                tab: "upgrades",
                label: "Upgrades",
                note: () =>
                    doublers.capacity.val ? `${doublers.selected.val.length} of ${doublers.capacity.val} doubled` : "",
                things: upgrades,
            },
            {
                id: "cells",
                tab: "cells",
                large: true,
                columns: [8, 4],
                word: (n) => (n === 1 ? "cell" : "cells"),
                things: cells,
            },
        ];
    };
    return UpgradesPage({
        title: "Jelly Operator",
        description: "Bloodcells, upgrades, cells and a planner.",
        page: "w7.jellyoperator",
        // The planner reads the game when it is pressed, not with the page.
        tabs: TABS.map((tab) =>
            tab.id === "planner" ? { ...tab, part: { content: JellyPlanner(), load: async () => {} } } : tab
        ),
        word: (n) => (n === 1 ? "upgrade" : "upgrades"),
        read,
    });
};

// Its lines, for the menu's search.
const lines = async () => [
    ["Bloodcells", "", "upgrades"],
    ["Operations left", "", "upgrades"],
    ...linesOf(await readCList("JellyUPG"), (upgrade) => [cleanName(upgrade[0]), bonusText(upgrade[5]), "upgrades"]),
    ...CELLS.map((name) => [`${name} Cell`, "", "cells"]),
];

export default definePage({
    id: "w7.jellyoperator",
    world: 7,
    system: "Jelly Operator",
    description:
        "Bloodcells, operations left, upgrade and cell levels, doubled upgrades, and the best layout and upgrade path.",
    keywords: ["Jelly", "Bloodcells", "Upgrades", "Cells"],
    tabs: TABS,
    lines,
    component: JellyPage,
});
