/**
 * World 7 - Spelunking: Shop
 *
 * The shop's upgrades (SpelunkUpg[n]: [0] name, [3] max, [4] what a level gives, [12] the game's text), each with its
 * level (Spelunk[5][n], -1 for one the shop doesn't show yet).
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, cleanName, linesOf, realMax, toInt } from "../../../components/views/account/accountShared.js";

// The names too long for two lines under a picture; the right side and the search have them in full.
const SHORT_NAMES = {
    Unexplainable_daily_Amber_Gains_to_satiate_the_playerbase: "Daily Amber",
    The_Unaffiliated_Warhammer: "The Warhammer",
    Uncanny_Ability_to_Find_Narrow_Passages: "Narrow Passages",
    Blue_Amber_Exclusivity_Agreement: "Blue Amber",
    A_Truly_Exalted_Find: "Exalted Find",
    A_Scintillatingly_Prismatic_Find: "Prismatic Find",
    "A_Bunch-of-Random-Junk-ly_Find": "Random Junk Find",
    Partaking_in_Skull_Fluid: "Skull Fluid",
    Nova_X_Elixir_Crossover_Events: "Elixir Novas",
    "Min-Maxed_Nova_Blasts": "Min-Maxed Novas",
    The_Green_Amber_Clause_of_the_Contract: "Green Amber",
    The_Red_Amber_Fine_Print_of_the_Contract: "Red Amber",
    "The_Pink_Amber_Purposefully-Misleading-Part_of_the_Contract": "Pink Amber",
};
/** The game writes one name in signs its font has no letters for. */
const nameOf = (raw, index) => (/[a-z]/i.test(raw ?? "") ? cleanName(raw) : `Upgrade ${index + 1}`);

const read = async () => {
    const [definitions, rawLevels] = await Promise.all([readCList("SpelunkUpg"), gga("Spelunk[5]")]);
    const levels = toIndexedArray(rawLevels ?? []);
    const things = toIndexedArray(definitions ?? [])
        .map((upgrade, index) => ({ upgrade: toIndexedArray(upgrade ?? []), index }))
        .filter(({ upgrade }) =>
            String(upgrade[0] ?? "")
                .replace(/_/g, "")
                .trim()
        )
        .map(({ upgrade, index }) => {
            const name = nameOf(upgrade[0], index);
            return {
                id: String(index),
                name: SHORT_NAMES[upgrade[0]] ?? name,
                full: name,
                picture: `cave:ShopUpg${index}`,
                words: upgradeWords(upgrade[12], (level) => level * Number(upgrade[4])),
                fields: [
                    {
                        path: `Spelunk[5][${index}]`,
                        value: toInt(levels[index], { min: 0 }),
                        max: realMax(upgrade[3]),
                    },
                ],
            };
        });
    return [{ id: "upgrades", things }];
};

export default definePage({
    id: "w7.spelunking.shop",
    world: 7,
    system: "Spelunking",
    tab: "Shop",
    description: "Spelunking shop upgrade levels.",
    keywords: ["Spelunk", "Spelunking Upgrades"],
    // Its lines, for the menu's search.
    lines: async () =>
        linesOf(
            await readCList("SpelunkUpg"),
            (upgrade, i) =>
                String(upgrade[0] ?? "").replace(/_/g, "") && [nameOf(upgrade[0], i), bonusText(upgrade[12])]
        ),
    component: () =>
        UpgradesPage({
            title: "Shop",
            description: "Spelunking shop upgrade levels.",
            word: (n) => (n === 1 ? "upgrade" : "upgrades"),
            read,
            empty: "No upgrades found",
        }),
});
