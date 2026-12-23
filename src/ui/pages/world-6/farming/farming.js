/**
 * W6 - Farming
 *
 * One page, the game's farming screens as its tabs: Plots (the field with Land Rank beside it, FarmField.js), Crop Depot,
 * Market, Exotic Market, Stickers. One read of the game fills every tab.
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
import { ClampedLevelRow } from "../../../components/views/account/ClampedLevelRow.js";
import { SimpleNumberRow } from "../../../components/views/account/SimpleNumberRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { tabPictures } from "../../../components/views/account/components/GamePicture.js";
import { NumberList } from "../../../components/views/account/components/NumberList.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { openTabFirst } from "../../../components/views/account/openTabFirst.js";
import { TabbedList, loadParts, toolsPerTab } from "../../../components/views/account/tabShared.js";
import {
    bonusText,
    createIndexedStateGetter,
    createStaticRowReconciler,
    normalCase,
    oneAtATime,
    toInt,
    toNum,
    useWriteStatus,
    writeVerified,
    linesOf,
} from "../../../components/views/account/accountShared.js";
import { saveFailureReason } from "../../../components/views/account/autoSave.js";
import { FarmField, UPGRADE_COUNT } from "../../../components/views/account/FarmField.js";
import { CROP_NAMES, cropsOf, readSeeds } from "../../../components/views/account/farmCrops.js";

const { div, span } = van.tags;

// The game's capitals in normal case, keeping its short words (EVOLUTION_GMO: "Evolution GMO", OG_FERTILIZER).
const farmName = (raw) =>
    normalCase(raw)
        .replace(/\bGmo\b/g, "GMO")
        .replace(/\bOg\b/g, "OG");

// ---- Crop Depot --------------------------------------------------------------------------------------------------

const CropDepotPart = ({ pictures: picturesOf, showIn }) => {
    const pictures = picturesOf({ kind: "crop" });
    // A list per seed: hundreds of crops, made a seed at a time while the tab is closed.
    const shows = new Map();
    const node = div({ class: "crop-depot" });
    const showSeed = (seed, rows) => {
        if (!shows.has(seed)) {
            const list = NumberList({ pictures });
            node.append(list.node);
            shows.set(seed, showIn(list.show));
        }
        shows.get(seed)(rows);
    };
    return {
        content: node,
        load: async () => {
            const [rawCrops, seeds] = await Promise.all([gga("FarmCrop.h"), readSeeds()]);
            const held = rawCrops ?? {};
            const rows = cropsOf(seeds).map(({ id, seed, name, place }) => ({
                key: String(id),
                picture: String(id),
                name,
                subLabel: name === place ? undefined : place,
                path: `FarmCrop.h[${id}]`,
                value: toNum(held[id], 0),
                float: true,
                section: seeds[seed].name,
            }));
            await pictures.load(rows.map((row) => row.key));
            for (const seed of new Set(rows.map((row) => row.section)))
                showSeed(
                    seed,
                    rows.filter((row) => row.section === seed)
                );
        },
    };
};

// ---- Market ------------------------------------------------------------------------------------------------------

const MARKET_SIZE = 8;
const MARKETS = [
    { name: "Day Market", mode: 0, first: 2 },
    { name: "Night Market", mode: 1, first: 10 },
];

// The crop every Night Market upgrade costs (FarmCropBean).
const MAGIC_BEAN = "Bean";

const MarketPart = ({ pictures: picturesOf }) => {
    const pictures = picturesOf({ kind: "crop" });
    const getLevelState = createIndexedStateGetter(0);
    const nodes = MARKETS.map(() => div());
    const reconcilers = nodes.map(createStaticRowReconciler);

    const UpgradeRow = (upgrade) =>
        ClampedLevelRow({
            valueState: getLevelState(upgrade.path),
            writePath: `FarmUpg[${upgrade.path}]`,
            max: upgrade.max,
            integerMode: "round",
            name: upgrade.name,
            renderInfo: () => [pictures.of(upgrade.crop), RowTitles({ bonus: upgrade.bonus, name: upgrade.name })],
            rowClass: pictures.rowClass,
            maxAction: true,
        });

    return {
        content: div(
            { class: "field-columns" },
            ...MARKETS.map((market, m) => AccountSection({ title: market.name, body: nodes[m] }))
        ),
        load: async () => {
            const [rawLevels, rawInfo, costs, ...maxes] = await Promise.all([
                gga("FarmUpg"),
                readCList("MarketInfo"),
                readComputedMany(
                    "farming",
                    "MarketCostType",
                    Array.from({ length: MARKET_SIZE }, (_, n) => [0, n])
                ),
                ...MARKETS.map((market) =>
                    readComputedMany(
                        "farming",
                        "MarketMaxLV",
                        Array.from({ length: MARKET_SIZE }, (_, n) => [market.mode, n])
                    )
                ),
            ]);
            const levels = toIndexedArray(rawLevels ?? []);
            const info = toIndexedArray(rawInfo ?? []);
            // The Day Market's crops; Land Plots' changes with its level, so a Refresh reads it again.
            const dayCrops = costs.map((cost) => (cost?.ok ? String(cost.value) : ""));
            await pictures.load([...dayCrops, MAGIC_BEAN]);
            MARKETS.forEach((market, m) => {
                const upgrades = Array.from({ length: MARKET_SIZE }, (_, n) => {
                    const result = maxes[m][n];
                    if (!result?.ok) throw new Error(result?.error || `Couldn't read the ${market.name}'s max levels`);
                    const def = toIndexedArray(info[market.mode * MARKET_SIZE + n] ?? []);
                    return {
                        path: market.first + n,
                        name: farmName(def[0] ?? `Upgrade ${n + 1}`),
                        bonus: bonusText(def[1]),
                        max: toInt(result.value, { min: 0 }),
                        crop: market.mode ? MAGIC_BEAN : dayCrops[n],
                    };
                });
                reconcilers[m](
                    upgrades.map((upgrade) => `${upgrade.name}:${upgrade.max}:${upgrade.crop}`).join("|"),
                    () => upgrades.map(UpgradeRow)
                );
                upgrades.forEach(
                    (upgrade) => (getLevelState(upgrade.path).val = toInt(levels[upgrade.path], { min: 0 }))
                );
            });
        },
    };
};

// ---- Exotic Market -----------------------------------------------------------------------------------------------

const EXOTIC_FIRST = 20;
const LABELS_PATH = "Spelunk[50]";

const ExoticPart = ({ pictures: picturesOf }) => {
    const pictures = picturesOf({ kind: "crop" });
    const getLevelState = createIndexedStateGetter(0);
    const labelled = van.state([]);
    const owned = van.state(0);
    const listNode = div();
    const reconcileRows = createStaticRowReconciler(listNode);
    // The labels are one list in the game: a press saves after the one before it, from the list the game holds now.
    const inTurn = oneAtATime();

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

    // An Organic Label: on or off with one press, saved at once. The game counts the labels you own; here a label
    // can go on any upgrade.
    const OrganicButton = (upgrade) => {
        const { status, run } = useWriteStatus();
        const failure = van.state("");
        const isOn = () => labelled.val.includes(upgrade.n);
        return span(
            { class: "row-toggle" },
            span({ class: "row-toggle__failure", role: "status" }, () => failure.val),
            ActionButton({
                label: "Organic",
                status,
                className: "row-toggle__button",
                keepEnabled: true,
                buttonProps: { "aria-pressed": () => String(isOn()), "aria-label": `${upgrade.name} organic` },
                onClick: () => {
                    const on = !isOn();
                    failure.val = "";
                    return run(
                        () =>
                            inTurn(async () => {
                                await readLabels();
                                if (labelled.val.includes(upgrade.n) === on) return { cancelled: true };
                                const next = on
                                    ? [...labelled.val, upgrade.n]
                                    : labelled.val.filter((n) => n !== upgrade.n);
                                await writeVerified(LABELS_PATH, next);
                                labelled.val = next;
                                // The game works its exotic bonuses out again from the labels.
                                await readComputed("farming", "ExoticBonusQTY", [-1, 0]).catch(() => {});
                            }),
                        { onError: (error) => (failure.val = saveFailureReason(error)) }
                    );
                },
            })
        );
    };

    const UpgradeRow = (upgrade) =>
        SimpleNumberRow({
            entry: {
                name: upgrade.name,
                path: `FarmUpg[${EXOTIC_FIRST + upgrade.n}]`,
                formatted: false,
                info: [pictures.of(upgrade.crop), RowTitles({ bonus: upgrade.bonus, name: upgrade.name })],
                rowClass: () => `account-row--wide-controls ${pictures.rowClass()}`,
            },
            valueState: getLevelState(upgrade.n),
            renderExtraActions: () => OrganicButton(upgrade),
        });

    return {
        content: div(
            { class: "field-columns" },
            AccountSection({
                title: "Upgrades",
                meta: span(() =>
                    owned.val || labelled.val.length ? `${labelled.val.length} of ${owned.val} Organic Labels used` : ""
                ),
                body: listNode,
            })
        ),
        // A reload waits for the Organic Label presses queued or running (#470).
        busy: inTurn.busy,
        load: async () => {
            const [rawLevels, rawInfo] = await Promise.all([gga("FarmUpg"), readCList("MarketExoticInfo")]);
            await readLabels();
            const levels = toIndexedArray(rawLevels ?? []);
            const upgrades = toIndexedArray(rawInfo ?? [])
                .map((raw, n) => {
                    const def = toIndexedArray(raw ?? []);
                    return {
                        n,
                        raw: String(def[0] ?? ""),
                        name: farmName(def[0] ?? ""),
                        bonus: bonusText(def[1]),
                        crop: String(def[2] ?? ""),
                    };
                })
                // The game's placeholders for upgrades still to come.
                .filter((upgrade) => upgrade.raw && upgrade.raw !== "NAME_MAGNI");
            await pictures.load(upgrades.map((upgrade) => upgrade.crop));
            reconcileRows(upgrades.map((upgrade) => upgrade.raw).join("|"), () => upgrades.map(UpgradeRow));
            upgrades.forEach(
                (upgrade) => (getLevelState(upgrade.n).val = toInt(levels[EXOTIC_FIRST + upgrade.n], { min: 0 }))
            );
        },
    };
};

// ---- Stickers ----------------------------------------------------------------------------------------------------

const StickersPart = ({ pictures: picturesOf }) => {
    const pictures = picturesOf({ kind: "sticker" });
    const list = NumberList({ pictures });
    return {
        content: list.node,
        load: async () => {
            const [rawAmounts, rawNames] = await Promise.all([gga("Research[9]"), readCList("Research[23]")]);
            const amounts = toIndexedArray(rawAmounts ?? []);
            const rows = toIndexedArray(rawNames ?? [])
                .map((raw, n) => ({ n, raw: String(raw ?? "") }))
                // The game's placeholders for stickers still to come.
                .filter((sticker) => sticker.raw && sticker.raw !== "Nonexistent_Sticker")
                .map((sticker) => ({
                    key: String(sticker.n),
                    picture: String(sticker.n),
                    name: normalCase(sticker.raw),
                    path: `Research[9][${sticker.n}]`,
                    value: toInt(amounts[sticker.n], { min: 0 }),
                    formatted: false,
                }));
            await pictures.load(rows.map((row) => row.key));
            list.show(rows);
        },
    };
};

// ---- The page ----------------------------------------------------------------------------------------------------

const TABS = [
    {
        id: "plots",
        label: "Plots",
        part: FarmField,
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
    { id: "depot", label: "Crop Depot", part: CropDepotPart, keywords: ["Depo", "Crops", "Seeds"] },
    {
        id: "market",
        label: "Market",
        part: MarketPart,
        keywords: ["Markets", "Day Market", "Night Market", "Market Upgrades"],
    },
    { id: "exotic", label: "Exotic Market", part: ExoticPart, keywords: ["Exotic", "Organic Labels", "Organic"] },
    { id: "stickers", label: "Stickers", part: StickersPart, keywords: ["Sticker"] },
];

const FarmingTab = () => {
    const parts = new Map();
    const busy = () => [...parts.values()].some((part) => part.busy?.());
    const { loading, error, run } = useAccountLoad({ label: "Farming", busy });
    const activeId = van.state(TABS[0].id);
    const picturesOf = tabPictures(activeId);
    const showIn = openTabFirst(activeId);
    const load = () => run(() => loadParts(parts));
    // What Set all sets on the Plots tab: the plots' ranks, or Land Rank's levels.
    const column = van.state("rank");
    for (const tab of TABS)
        parts.set(
            tab.id,
            tab.part({ pictures: (opts) => picturesOf(tab.id, opts), showIn: (show) => showIn(tab.id, show) })
        );

    load();

    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container farming-tab",
        title: "Farming",
        description: "The field, Land Rank, crops, the markets and stickers.",
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val || busy() }),
        state: { loading, error },
        loadingText: "Reading farming",
        errorTitle: "Couldn't read farming",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed", "data-open-tab": () => activeId.val },
            TabbedList({
                name: "Farming",
                activeId,
                page: "w6.farming",
                // Five tabs: on a phone they take two rows instead of running off the side.
                wrap: true,
                tabs: TABS.map((tab) => ({ id: tab.id, label: tab.label, content: parts.get(tab.id).content })),
                tools: toolsPerTab({ plots: parts.get("plots").tools }),
                toolsOn: (id) => id === "plots",
                // A tab whose numbers include one without a max has Set all.
                setAll: {
                    column,
                    columns: (tab) =>
                        tab === "plots"
                            ? [
                                  { value: "rank", label: "Rank" },
                                  { value: "level", label: "Land Rank" },
                              ]
                            : null,
                    word: (n, tab, picked) => {
                        const word = tab !== "plots" ? "line" : picked === "rank" ? "plot" : "upgrade";
                        return n === 1 ? word : `${word}s`;
                    },
                    placeholder: "Value",
                },
            })
        ),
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
    tabs: TABS.map(({ id, label, keywords }) => ({ id, label, keywords })),
    lines,
    component: FarmingTab,
});
