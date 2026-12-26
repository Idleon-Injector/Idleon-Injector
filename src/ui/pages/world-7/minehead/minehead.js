/**
 * World 7 - Minehead
 *
 * The Depth Charge upgrades (MineheadUPG[n]: [0] name, [1] max, [3] what a level gives, [5] the game's text), each with
 * its level (Research[8][n]) and, for the ones the game allows (Research[59]), whether it is doubled (Spelunk[51]). Over
 * them what the game keeps besides: Research[7][8] tries left, [5] the currency and [4] the opponents beaten.
 */
import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useUpgradeDoublers } from "../../../components/views/account/UpgradeDoublers.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, cleanName, linesOf, realMax, toInt } from "../../../components/views/account/accountShared.js";

// Two texts the game puts together as it shows them ("$" is all its list has).
const OWN_WORDS = {
    Grid_Expansion: "A bigger grid to find tiles in",
    Miney_Damagey_Synergy: "+{%_Mine_Currency_for_each_POW_10_of_your_best_hit",
};
const textOf = (upgrade) => OWN_WORDS[upgrade[0]] ?? upgrade[5];

const MineheadPage = () => {
    const doublers = useUpgradeDoublers(
        { path: "Spelunk[51]", ownedMethod: "MineheadDoublersOwned", eligiblePath: "Research[59]" },
        van.state(false)
    );
    const doubled = (index) => doublers.selected.val.includes(index);

    const read = async () => {
        const [definitions, rawStats, rawLevels] = await Promise.all([
            readCList("MineheadUPG"),
            gga("Research[7]"),
            gga("Research[8]"),
            doublers.load(),
        ]);
        const stats = toIndexedArray(rawStats ?? []);
        const levels = toIndexedArray(rawLevels ?? []);
        const stat = (index, name, picture, field = {}) => ({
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
        const upgrades = toIndexedArray(definitions ?? [])
            .map((upgrade) => toIndexedArray(upgrade ?? []))
            .map((upgrade, index) => ({
                id: String(index),
                name: cleanName(upgrade[0]),
                picture: `minehead:${index}`,
                words: upgradeWords(textOf(upgrade), (level) => level * Number(upgrade[3]) * (doubled(index) ? 2 : 1)),
                mark: () => (doubled(index) ? "×2" : ""),
                // The Rift Guy's is a joke: the game never gives it a level.
                ...(Number(upgrade[1]) > 0 && {
                    fields: [
                        {
                            path: `Research[8][${index}]`,
                            value: toInt(levels[index], { min: 0 }),
                            max: realMax(upgrade[1]),
                        },
                    ],
                    switches: doublers.switchesOf(index),
                }),
            }))
            .filter(({ name }) => name);
        return [
            {
                id: "has",
                small: true,
                things: [
                    stat(8, "Tries left", "page:MineH30"),
                    stat(5, "Mine Currency", "minehead:5", { running: true }),
                    stat(4, "Opponents beaten", "skull:0"),
                ],
            },
            {
                id: "upgrades",
                label: "Upgrades",
                note: () =>
                    doublers.capacity.val ? `${doublers.selected.val.length} of ${doublers.capacity.val} doubled` : "",
                things: upgrades,
            },
        ];
    };
    return UpgradesPage({
        title: "Minehead",
        description: "Minehead's stats, its upgrade levels and which upgrades are doubled.",
        word: (n) => (n === 1 ? "upgrade" : "upgrades"),
        read,
        empty: "No upgrades found",
    });
};

// Its lines, for the menu's search.
const lines = async () => [
    ["Tries left"],
    ["Mine Currency", "Minehead currency"],
    ["Opponents beaten"],
    ...linesOf(await readCList("MineheadUPG"), (upgrade) => [cleanName(upgrade[0]), bonusText(textOf(upgrade))]),
];

export default definePage({
    id: "w7.minehead",
    world: 7,
    system: "Minehead",
    description: "Minehead stats and upgrade levels, and which upgrades are doubled.",
    keywords: ["Mine Head"],
    lines,
    component: MineheadPage,
});
