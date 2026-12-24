/**
 * W6 - Farming
 *
 * One page, the game's farming screens as its tabs: Plots (the field with Land Rank beside it, FarmField.js), and Crop
 * Depot, Market, Exotic Market and Stickers as pictures.
 *
 * Data sources:
 *   gga.FarmPlot[p]              - what grows on plot p (farmBeds.js)
 *   gga.FarmRank[0][p], [1][p]   - plot p's rank and rank EXP (36 plots, the farm's rows bottom-left first)
 *   gga.FarmRank[2][n]           - Land Rank Database upgrade n's level (cList.NinjaInfo[34] names, [35] bonuses); its
 *                                  5th column is capped at _customBlock_FarmingStuffs("LandRank5thColumnMaxLV")
 *   gga.FarmCrop.h[c]            - how many of crop c the depot holds; cList.SeedInfo: [name, ?, first crop, last crop]
 *   gga.FarmUpg[2..9], [10..17]  - the Day Market's and Night Market's levels (cList.MarketInfo 0-7, 8-15), capped at
 *                                  _customBlock_FarmingStuffs("MarketMaxLV", day 0 / night 1, n)
 *   gga.FarmUpg[20 + n]          - Exotic Market upgrade n's level (cList.MarketExoticInfo; NAME_MAGNI rows are the
 *                                  game's placeholders)
 *   gga.Spelunk[50]              - the Exotic Market upgrades with an Organic Label, by n
 *   gga.Research[9][s]           - how many of sticker s (cList.Research[23]; "Nonexistent_Sticker" is a placeholder)
 *
 * Pictures: FarmCrop<c>, FarmStickerB<s>, the field's (FarmField.js); a market upgrade shows the crop it costs, as its card in the game
 * does: the Day Market's from _customBlock_FarmingStuffs("MarketCostType", 0, n), the Night Market's the Magic Bean, the
 * Exotic Market's MarketExoticInfo[n][2].
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed, readComputedMany } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { tabPictures } from "../../../components/views/account/components/GamePicture.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import {
    bonusText,
    linesOf,
    normalCase,
    oneAtATime,
    toInt,
    toNum,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { FarmField, UPGRADE_COUNT } from "../../../components/views/account/FarmField.js";
import { CROP_NAMES, cropsOf, readSeeds } from "../../../components/views/account/farmCrops.js";

const MARKET_SIZE = 8;
const MARKETS = [
    { id: "day", label: "Day Market", mode: 0, first: 2 },
    { id: "night", label: "Night Market", mode: 1, first: 10 },
];
// The crop every Night Market upgrade costs (FarmCropBean).
const MAGIC_BEAN = "Bean";
const EXOTIC_FIRST = 20;
const LABELS_PATH = "Spelunk[50]";

const listOf = async (asked) => toIndexedArray((await asked) ?? []);
const word = (one, many) => (n) => (n === 1 ? one : many);
// The game's capitals in normal case, keeping its short words (EVOLUTION_GMO: "Evolution GMO", OG_FERTILIZER).
const farmName = (raw) =>
    normalCase(raw)
        .replace(/\bGmo\b/g, "GMO")
        .replace(/\bOg\b/g, "OG");

const TABS = [
    {
        id: "plots",
        label: "Plots",
        keywords: [
            "Plot",
            "Land Plots",
            "Field",
            "Overgrowth",
            "Grow all",
            "Keep this crop",
            "Rank",
            "Rank EXP",
            "Land Rank",
            "Land Rank Database",
        ],
    },
    { id: "depot", label: "Crop Depot", all: "All", keywords: ["Depo", "Crops", "Seeds"] },
    {
        id: "market",
        label: "Market",
        all: "Both markets",
        keywords: ["Markets", "Day Market", "Night Market", "Market Upgrades"],
    },
    { id: "exotic", label: "Exotic Market", keywords: ["Exotic", "Organic Labels", "Organic"] },
    { id: "stickers", label: "Stickers", keywords: ["Sticker"] },
];

// ---- What each tab has -------------------------------------------------------------------------------------------

const readDepot = async () => {
    const [rawCrops, seeds] = await Promise.all([gga("FarmCrop.h"), readSeeds()]);
    const held = rawCrops ?? {};
    const crops = cropsOf(seeds);
    return seeds.map((seed, s) => ({
        id: `seed-${s}`,
        tab: "depot",
        label: seed.name,
        word: word("crop", "crops"),
        things: crops
            .filter((crop) => crop.seed === s)
            .map(({ id, name, place }) => ({
                id: `crop-${id}`,
                name,
                picture: `crop:${id}`,
                lines: name === place ? [] : [place],
                search: place,
                fields: [
                    {
                        label: "Amount",
                        path: `FarmCrop.h[${id}]`,
                        value: Math.max(0, toNum(held[id], 0)),
                        running: true,
                    },
                ],
            })),
    }));
};

const readMarkets = async () => {
    const each = Array.from({ length: MARKET_SIZE }, (_, n) => n);
    const [levels, info, costs, ...maxes] = await Promise.all([
        listOf(gga("FarmUpg")),
        listOf(readCList("MarketInfo")),
        readComputedMany(
            "farming",
            "MarketCostType",
            each.map((n) => [0, n])
        ),
        ...MARKETS.map(({ mode }) =>
            readComputedMany(
                "farming",
                "MarketMaxLV",
                each.map((n) => [mode, n])
            )
        ),
    ]);
    return MARKETS.map(({ id, label, mode, first }, m) => ({
        id,
        tab: "market",
        label,
        things: each.map((n) => {
            const max = maxes[m][n];
            if (!max?.ok) throw new Error(max?.error || `Couldn't read the ${label}'s max levels`);
            const def = toIndexedArray(info[mode * MARKET_SIZE + n] ?? []);
            // The Day Market's crops; Land Plots' changes with its level, so a Refresh reads it again.
            const crop = mode ? MAGIC_BEAN : costs[n]?.ok ? costs[n].value : "";
            return {
                id: `${id}-${n}`,
                name: farmName(def[0] ?? `Upgrade ${n + 1}`),
                picture: `crop:${crop}`,
                words: upgradeWords(def[1]),
                fields: [
                    {
                        path: `FarmUpg[${first + n}]`,
                        value: toInt(levels[first + n], { min: 0 }),
                        max: toInt(max.value, { min: 0 }),
                    },
                ],
            };
        }),
    }));
};

const readStickers = async () => {
    const [amounts, names] = await Promise.all([listOf(gga("Research[9]")), listOf(readCList("Research[23]"))]);
    return {
        id: "stickers",
        tab: "stickers",
        large: true,
        columns: [4],
        word: word("sticker", "stickers"),
        things: names
            .map((raw, n) => ({ n, raw: String(raw ?? "") }))
            // The game's placeholders for stickers still to come.
            .filter(({ raw }) => raw && raw !== "Nonexistent_Sticker")
            .map(({ n, raw }) => ({
                id: `sticker-${n}`,
                name: normalCase(raw),
                picture: `sticker:${n}`,
                fields: [{ label: "Amount", path: `Research[9][${n}]`, value: toInt(amounts[n], { min: 0 }) }],
            })),
    };
};

// ---- The page ----------------------------------------------------------------------------------------------------

const FarmingPage = () => {
    // The Organic Labels are one list in the game: a flip saves after the one before it, from the list it holds now.
    const labelled = van.state([]);
    const owned = van.state(0);
    const inTurn = oneAtATime();
    const labels = new Map(); // upgrade -> its switch's save
    const readLabels = async () => {
        const [indices, count] = await Promise.all([
            gga(LABELS_PATH),
            readComputed("menagerie", "OrganicLabelOwned", [0, 0]),
        ]);
        if (!Array.isArray(indices) || indices.some((n) => !Number.isSafeInteger(n) || n < 0))
            throw new Error("Couldn't read the Organic Labels");
        labelled.val = indices;
        owned.val = toInt(count, { min: 0 });
    };
    // The game counts the labels you own; here a label can go on any upgrade.
    const organicSwitch = (n) => {
        if (!labels.has(n)) labels.set(n, useWriteStatus());
        const save = labels.get(n);
        return {
            label: "Organic",
            note: () => `${labelled.val.length} of ${owned.val} Organic Labels used`,
            checked: () => labelled.val.includes(n),
            onFlip: (on) =>
                save.run(() =>
                    inTurn(async () => {
                        await readLabels();
                        if (labelled.val.includes(n) === on) return;
                        const next = on ? [...labelled.val, n] : labelled.val.filter((each) => each !== n);
                        await writeVerified(LABELS_PATH, next);
                        labelled.val = next;
                        // The game works its exotic bonuses out again from the labels.
                        await readComputed("farming", "ExoticBonusQTY", [-1, 0]).catch(() => {});
                    })
                ),
        };
    };
    const readExotic = async () => {
        const [levels, info] = await Promise.all([
            listOf(gga("FarmUpg")),
            listOf(readCList("MarketExoticInfo")),
            readLabels(),
        ]);
        return {
            id: "exotic",
            tab: "exotic",
            things: info
                .map((raw, n) => ({ n, def: toIndexedArray(raw ?? []) }))
                // The game's placeholders for upgrades still to come.
                .filter(({ def }) => def[0] && def[0] !== "NAME_MAGNI")
                .map(({ n, def }) => ({
                    id: `exotic-${n}`,
                    name: farmName(def[0]),
                    picture: `crop:${def[2]}`,
                    words: upgradeWords(def[1]),
                    mark: () => (labelled.val.includes(n) ? "· Organic" : ""),
                    fields: [
                        { path: `FarmUpg[${EXOTIC_FIRST + n}]`, value: toInt(levels[EXOTIC_FIRST + n], { min: 0 }) },
                    ],
                    switches: [organicSwitch(n)],
                })),
        };
    };

    const activeId = van.state(TABS[0].id);
    const picturesOf = tabPictures(activeId);
    const field = FarmField({ pictures: (opts) => picturesOf("plots", opts) });
    // What Set all sets on the Plots tab: the plots' ranks, or Land Rank's levels.
    const column = van.state("rank");
    const isField = (tab) => tab === "plots";
    return UpgradesPage({
        title: "Farming",
        description: "The field, Land Rank, crops, the markets and stickers.",
        page: "w6.farming",
        rootClass: "farming-tab",
        activeId,
        tabs: TABS.map((tab) =>
            isField(tab.id) ? { ...tab, part: { ...field, busy: () => field.busy() || inTurn.busy() } } : tab
        ),
        word: word("upgrade", "upgrades"),
        read: async () => {
            const [depot, markets, exotic, stickers] = await Promise.all([
                readDepot(),
                readMarkets(),
                readExotic(),
                readStickers(),
            ]);
            return [...depot, ...markets, exotic, stickers];
        },
        tabbed: {
            // Five tabs: on a phone they take two rows instead of running off the side.
            wrap: true,
            tools: field.tools,
            toolsOn: isField,
            setAll: {
                column,
                columns: (tab) =>
                    isField(tab)
                        ? [
                              { value: "rank", label: "Rank" },
                              { value: "level", label: "Land Rank" },
                          ]
                        : null,
                word: (n, tab, picked) => {
                    const each = picked === "rank" ? "plot" : "upgrade";
                    return n === 1 ? each : `${each}s`;
                },
                placeholder: "Value",
            },
        },
    });
};

// Market upgrades that only unlock what the Plots tab shows: a search for it finds that.
const UNLOCKS = new Set(["Land Rank", "Overgrowth"]);
// Its lines, for the menu's search.
const lines = async () => {
    const [markets, exotic, ranks, rankBonuses, stickers] = await Promise.all([
        readCList("MarketInfo"),
        readCList("MarketExoticInfo"),
        readCList("NinjaInfo[34]"),
        readCList("NinjaInfo[35]"),
        readCList("Research[23]"),
    ]);
    const bonuses = toIndexedArray(rankBonuses ?? []);
    return [
        ...CROP_NAMES.filter(Boolean).map((name) => [name, "", "depot"]),
        ...linesOf(
            markets,
            (upgrade, i) =>
                i < MARKETS.length * MARKET_SIZE &&
                !UNLOCKS.has(farmName(upgrade[0])) && [farmName(upgrade[0]), bonusText(upgrade[1]), "market"]
        ),
        ...linesOf(
            exotic,
            (upgrade) => upgrade[0] !== "NAME_MAGNI" && [farmName(upgrade[0] ?? ""), bonusText(upgrade[1]), "exotic"]
        ),
        ...linesOf(ranks, (_, i, name) => i < UPGRADE_COUNT && [normalCase(name), bonusText(bonuses[i]), "plots"]),
        ...linesOf(stickers, (_, i, name) => name !== "Nonexistent_Sticker" && [normalCase(name), "", "stickers"]),
    ];
};

export default definePage({
    id: "w6.farming",
    world: 6,
    system: "Farming",
    description: "The field, Land Rank, crops, the markets and stickers.",
    // Each tab is found by its own name and words (tabs), and opens there.
    tabs: TABS,
    lines,
    component: FarmingPage,
});
