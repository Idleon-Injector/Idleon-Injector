/**
 * Classes - Royal Armory (Royal Guardian)
 *
 * The Royal Guardian's screens as tabs of pictures (UpgradesPage): the Armory's upgrades, each world's royal resources
 * with the nodes that give them, the Royal Statues, the outposts (royalOutposts.js), and the Lil' Orblet Shop.
 *
 * Data sources:
 *   gga.RoyalG[2][n]       - Armory upgrade n's level (cList.ArmoryUpg: [0] name, [4] max level, 999999 for none, [9]
 *                            its line), shown in the order cList.Research[43] lists (the shelf)
 *   RoyalG("ArmoryUpgBonus") - what an upgrade gives now
 *   gga.RoyalG[1][r]       - royal resource r (ten per world; only the kinds the nodes give are real)
 *   gga.RoyalG[4][i], [5]  - node i's collected amount (-1 when Empty) and its grade (cList.RoyalResources: [x, y,
 *                            base amount, resource], 20 a world, resource -1 for none)
 *   gga.RoyalG[0][s]       - Royal Statue s's level, 0 while locked (cList.Research[40]: its bonus; "4" to "7" are
 *                            statues still to come)
 *   gga.RoyalMaps[m]       - map m: a built outpost (13 values: [0-2] Barracks, Logistics, Education, [3-7] rank EXP,
 *                            [8] and [9] links, -1 for none, [10] type, [11] slots, one digit each, [12] glorified), or
 *                            [kills toward building one]
 *   gga.RoyalG[6-13]       - the map units of W1 to W4, a type list and a map list each
 *   gga.RoyalG[23][n]      - Lil' Orblet Shop upgrade n's level (cList.OrbletMarket: [0] name, [3] max level, [6] line)
 *   Thingies("OrbletMarketBonus") - what one gives now
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { normalCase, toInt, toNum, writeVerified } from "../../../components/views/account/accountShared.js";
import { fullText } from "../../../components/views/account/components/PressParts.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import {
    givesNow,
    RESET_ALL,
    readUpgrades,
    upgradeThings,
} from "../../../components/views/account/masterclassParts.js";
import {
    resetRoyalGuardUnitsToVanilla,
    UNIT_REBUILD_DISPLAY_SHELVES,
} from "../../../components/views/account/royalGuardDomain.js";
import { useOutposts } from "../../../components/views/account/royalOutposts.js";

const armoryNow = () => readUpgrades({ definitions: "ArmoryUpg", orderPath: "Research[43]" });
const orbletsNow = () => readUpgrades({ definitions: "OrbletMarket", maxAt: 3 });

// ---- Upgrades ----------------------------------------------------------------------------------------------------

// Some shelves add or remove map units (militia, Kingdom Sovereignty): the units are built again from the levels.
const writeUnitShelf = (path) => async (level) => {
    const before = await gga(path).catch(() => undefined);
    try {
        await writeVerified(path, level);
    } catch (error) {
        // It may have landed: then the units follow it too, and the save's own failure is the one said.
        const now = await gga(path).catch(() => undefined);
        if (now === undefined || Number(now) !== Number(before)) await resetRoyalGuardUnitsToVanilla().catch(() => {});
        throw error;
    }
    try {
        await resetRoyalGuardUnitsToVanilla();
    } catch {
        throw new Error("Level saved, map units not. Outposts › Reset to the game's.");
    }
    return level;
};
const armoryThings = async () => {
    const [upgrades, levels] = await Promise.all([armoryNow(), gga("RoyalG[2]")]);
    return upgradeThings({ upgrades, levels, levelsPath: "RoyalG[2]", pictureOf: (n) => `armory:${n}` }).map((thing) =>
        UNIT_REBUILD_DISPLAY_SHELVES.has(thing.upgrade.shelf)
            ? { ...thing, fields: thing.fields.map((field) => ({ ...field, write: writeUnitShelf(field.path) })) }
            : thing
    );
};

// ---- Resources and the nodes that give them ----------------------------------------------------------------------

const EMPTY = -1;
// What was collected from a node as the game holds it: -1 when Empty, 0 when full.
const collectedOf = (raw) => toInt(raw, { min: EMPTY, mode: "floor" });

// The game's nodes that give something: [{ i, kind }], kind the resource's number.
const nodesOf = (rawNodes) =>
    toIndexedArray(rawNodes ?? [])
        .map((raw, i) => ({ i, kind: toInt(toIndexedArray(raw ?? [])[3], { min: -1, fallback: -1 }) }))
        .filter(({ kind }) => kind >= 0);
const kindsOf = (nodes) => [...new Set(nodes.map(({ kind }) => kind))].sort((a, b) => a - b);

// A resource has no name in the game, only its picture: it goes by the name Automation's Armory gives it.
const resourceNames = async () => {
    const [rawNodes, names] = await Promise.all([readCList("RoyalResources"), readComputed("royal", "resourceNames")]);
    return kindsOf(nodesOf(rawNodes)).map((kind) => names[kind]);
};
const resourceGroups = async ({ held }) => {
    const [rawNodes, names, rawOwned, rawCollected, rawGrades] = await Promise.all([
        readCList("RoyalResources"),
        readComputed("royal", "resourceNames"),
        gga("RoyalG[1]"),
        gga("RoyalG[4]"),
        gga("RoyalG[5]"),
    ]);
    const [owned, collected, grades] = [rawOwned, rawCollected, rawGrades].map((raw) => toIndexedArray(raw ?? []));
    const nodes = nodesOf(rawNodes);
    const kinds = kindsOf(nodes);
    return [...new Set(kinds.map((kind) => Math.floor(kind / 10)))].flatMap((w) => [
        {
            id: `resources-${w + 1}`,
            tab: "resources",
            label: `World ${w + 1}`,
            small: true,
            job: { id: "resources", label: "Resources" },
            sets: [{ field: null, label: "Amount" }],
            word: (n) => (n === 1 ? "resource" : "resources"),
            things: kinds
                .filter((kind) => Math.floor(kind / 10) === w)
                .map((kind) => ({
                    id: `resource-${kind}`,
                    name: names[kind],
                    picture: `royal:${kind}`,
                    fields: [
                        {
                            label: "Amount",
                            path: `RoyalG[1][${kind}]`,
                            value: Math.max(0, toNum(owned[kind], 0)),
                            running: true,
                        },
                    ],
                })),
        },
        {
            id: `nodes-${w + 1}`,
            tab: "resources",
            job: { id: "nodes", label: "Nodes" },
            sets: [
                { field: "grade", label: "Grade" },
                {
                    field: "collected",
                    label: "Collected",
                    to: [
                        { label: "Refill all", value: 0 },
                        { label: "Empty all", verb: "Empty", value: EMPTY },
                    ],
                },
            ],
            word: (n) => (n === 1 ? "node" : "nodes"),
            things: nodes
                .filter(({ i }) => Math.floor(i / 20) === w)
                .map(({ i, kind }) => {
                    const isEmpty = () => held(`node-${i}`, "collected") === EMPTY;
                    return {
                        id: `node-${i}`,
                        name: names[kind],
                        full: `${names[kind]} node`,
                        picture: `royal:${kind}`,
                        search: `Node ${(i % 20) + 1}`,
                        lines: [`World ${w + 1}, node ${(i % 20) + 1}`],
                        note: (grade) => (isEmpty() ? "Empty" : `Grade ${grade}`),
                        bare: isEmpty,
                        fields: [
                            {
                                key: "grade",
                                label: "Grade",
                                path: `RoyalG[5][${i}]`,
                                value: toInt(grades[i], { min: 0 }),
                            },
                            {
                                key: "collected",
                                label: "Collected",
                                path: `RoyalG[4][${i}]`,
                                value: collectedOf(collected[i]),
                                running: true,
                                min: EMPTY,
                                says: (value) => (Number(value) === EMPTY ? "Empty" : fullText(value)),
                            },
                        ],
                    };
                }),
        },
    ]);
};

// ---- Royal Statues -----------------------------------------------------------------------------------------------

const statueName = (raw) => normalCase(String(raw ?? "").replace(/^.*千/, ""));
// "4" to "7".
const isStatueToCome = (raw) => /^\d+$/.test(String(raw ?? ""));
const statueThings = async () => {
    const [rawBonuses, rawLevels] = await Promise.all([readCList("Research[40]"), gga("RoyalG[0]")]);
    const levels = toIndexedArray(rawLevels ?? []);
    return toIndexedArray(rawBonuses ?? []).flatMap((raw, s) =>
        isStatueToCome(raw) || s >= levels.length
            ? []
            : [
                  {
                      id: `statue-${s}`,
                      name: statueName(raw),
                      picture: `royal-statue:${s}`,
                      note: (level) => (level > 0 ? `Lv ${level.toLocaleString("en-US")}` : "Locked"),
                      fields: [{ path: `RoyalG[0][${s}]`, value: toInt(levels[s], { min: 0 }) }],
                  },
              ]
    );
};

// ---- The page ----------------------------------------------------------------------------------------------------

const TABS = [
    { id: "upgrades", label: "Upgrades", keywords: ["Armory", "Kingdom Expansion", "Shelves"] },
    {
        id: "resources",
        label: "Resources",
        keywords: ["Royal resources", "RGres", "Nodes", "Resource nodes", "Grade", "Deplete", "Empty"],
    },
    { id: "statues", label: "Royal Statues", keywords: ["Statues"] },
    {
        id: "outposts",
        label: "Outposts",
        keywords: ["Units", "Kingdom", "Barracks", "Slots", "Glorified", "Militia", "Populate"],
    },
    { id: "orblets", label: "Lil' Orblet Shop", keywords: ["Orblet Market", "Lil Orblet Shop", "Orblets"] },
];

const gives = async (things) => {
    const of = (path) => things.filter(({ id }) => id.startsWith(path));
    const said = await Promise.all([
        givesNow("royalGuard", "ArmoryUpgBonus")(of("RoyalG[2]")),
        givesNow("thingies", "OrbletMarketBonus")(of("RoyalG[23]")),
    ]);
    return said.flat();
};

// Its lines, for the menu's search, each with its tab: a hit opens there.
const lines = async () => [
    ...(await armoryNow()).map(({ name, bonus }) => [name, bonus, "upgrades"]),
    ...(await resourceNames()).map((name) => [name, "", "resources"]),
    ...toIndexedArray((await readCList("Research[40]")) ?? [])
        .filter((name) => !isStatueToCome(name))
        .map((name) => [statueName(name), "", "statues"]),
    ...(await orbletsNow()).map(({ name, bonus }) => [name, bonus, "orblets"]),
];

export default definePage({
    id: "classes.royalarmory",
    world: "classes",
    system: "Royal Armory",
    description: "The Royal Guardian's armory, resources, statues and outposts.",
    keywords: ["Royal Guardian", "Royal Guard", "Masterclass"],
    tabs: TABS,
    lines,
    component: () => {
        const outposts = useOutposts();
        return UpgradesPage({
            title: "Royal Armory",
            page: "classes.royalarmory",
            description: "The Royal Guardian's armory, resources, statues and outposts.",
            tabs: TABS.map(({ id, label }) => ({ id, label })),
            word: (n) => (n === 1 ? "upgrade" : "upgrades"),
            read: async (ctx) => {
                const [armory, resources, statues, maps, shop, levels] = await Promise.all([
                    armoryThings(),
                    resourceGroups(ctx),
                    statueThings(),
                    outposts(ctx, "outposts"),
                    orbletsNow(),
                    gga("RoyalG[23]"),
                ]);
                return [
                    { id: "armory", tab: "upgrades", reset: RESET_ALL, things: armory },
                    ...resources,
                    {
                        id: "statues",
                        tab: "statues",
                        large: true,
                        word: (n) => (n === 1 ? "statue" : "statues"),
                        things: statues,
                    },
                    ...maps,
                    {
                        id: "orblets",
                        tab: "orblets",
                        reset: RESET_ALL,
                        words: true,
                        picture: "item:Orblet",
                        things: upgradeThings({
                            upgrades: shop,
                            levels,
                            levelsPath: "RoyalG[23]",
                            pictureOf: () => undefined,
                        }),
                    },
                ];
            },
            gives,
            automation: { page: "automation.masterclasses", tab: "armory" },
        });
    },
});
