/**
 * World 7 - Zenith Market
 *
 * The market's upgrades (ZenithMarket[n]: [0] name, [3] max, [4] what a level gives, [6] the game's text), each with its
 * level (Spelunk[45][n]), and over them the Zenith Clusters they cost.
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, linesOf, normalCase, toInt } from "../../../components/views/account/accountShared.js";

// The market has no pictures of its own: each upgrade shows the thing it is about, found by the game's own name for it,
// so one a game update brings shows the market itself.
const PICTURES = {
    TRUE_ZEN: "statue:Z1",
    KRUK_BUBBLES: "bubble:O0",
    LAMP_BOOST: "hole:LampUpg0",
    DOUBLE_CLUSTER: "statue:Z4",
    BUBBLE_BOOST: "bubble:P0",
    SUPER_DUPERS: "talent:10",
    MOST_GRANDIOSE: "cave:Rocka0",
    GIGA_SYMBOLS: "charm:0",
    WOOZLE_WUZZLE: "observation:0",
    CLASSY_GOGO: "page:ClassSwap",
    KINGDOMERCIAL: "royal:0",
    LUMILICIOUS: "page:LumiJel",
};
const MARKET = "town:Zenelith";

const read = async () => {
    const [definitions, levels, clusters] = await Promise.all([
        readCList("ZenithMarket"),
        gga("Spelunk[45]"),
        gga("OptionsListAccount[486]"),
    ]);
    const held = toIndexedArray(levels ?? []);
    const things = toIndexedArray(definitions ?? [])
        .map((upgrade) => toIndexedArray(upgrade ?? []))
        .map(([name, , , max, each, , text], index) => ({
            id: String(index),
            name: normalCase(name ?? ""),
            picture: PICTURES[name] ?? MARKET,
            words: upgradeWords(text, (level) => Math.floor(Number(each) * level)),
            fields: [
                {
                    path: `Spelunk[45][${index}]`,
                    value: toInt(held[index], { min: 0 }),
                    max: toInt(max, { min: 0 }),
                },
            ],
        }))
        .filter(({ name }) => name);
    const clustersField = { label: "Clusters", path: "OptionsListAccount[486]", value: toInt(clusters, { min: 0 }) };
    return [
        {
            id: "has",
            small: true,
            things: [
                {
                    id: "clusters",
                    name: "Zenith Clusters",
                    picture: MARKET,
                    lines: ["What the upgrades cost."],
                    fields: [clustersField],
                },
            ],
        },
        { id: "upgrades", label: "Upgrades", things },
    ];
};

// Its lines, for the menu's search.
const lines = async () => [
    ["Zenith Clusters"],
    ...linesOf(await readCList("ZenithMarket"), (upgrade) => [normalCase(upgrade[0] ?? ""), bonusText(upgrade[6])]),
];

export default definePage({
    id: "w7.zenithmarket",
    world: 7,
    system: "Zenith Market",
    description: "Zenith Market upgrade levels.",
    keywords: ["Zenith"],
    lines,
    component: () =>
        UpgradesPage({
            title: "Zenith Market",
            description: "Zenith Clusters and the market's upgrade levels.",
            word: (n) => (n === 1 ? "upgrade" : "upgrades"),
            read,
            empty: "No upgrades found",
        }),
});
