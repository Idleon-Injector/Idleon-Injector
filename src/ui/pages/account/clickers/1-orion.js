/**
 * W1 - Orion Tab
 *
 * Reads/writes OptionsListAccount 253-264, as Orion's screen in the game shows them: his nine upgrades three to a line,
 * each with the game's picture (its Owlz rows 0-8 are levels 254-262). What he has (his feathers, this run's, his shiny
 * feathers) is no upgrade and stands on a line of its own over them.
 */

import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { ClickerPage } from "../../../components/views/account/components/ClickerPage.js";

const VALUES = [
    { index: 253, label: "Feathers", picture: "clicker:Feathers", live: true, formatted: true },
    // The next upgrade unlocks at its target.
    {
        index: 263,
        label: "Feathers This Run",
        search: "Feathers Made This Run",
        picture: "clicker:FeathersMade",
        live: true,
        formatted: true,
    },
    {
        index: 264,
        label: "Shiny Feathers Owned",
        search: "Shiny Feathers (count)",
        picture: "clicker:ShinyFeathers",
        formatted: true,
    },
];

const UPGRADES = [
    { index: 254, label: "Feather Generation" },
    { index: 255, label: "Bonuses of Orion" },
    { index: 256, label: "Feather Multiplier" },
    { index: 257, label: "Feather Cheapener" },
    { index: 258, label: "Feather Restart" },
    { index: 259, label: "Super Feather Production" },
    { index: 260, label: "Shiny Feathers" },
    { index: 261, label: "Super Feather Cheapener" },
    { index: 262, label: "The Great Mega Reset" },
].map((field, i) => ({ ...field, picture: `clicker:Orion${i}` }));

const OrionTab = () =>
    ClickerPage({
        title: "Orion",
        name: "Owl",
        automation: { page: "automation.clickers", tab: "orion" },
        description: "Orion the owl's feathers and upgrades.",
        tabs: [
            {
                id: "orion",
                label: "Orion",
                values: VALUES,
                parts: [
                    {
                        id: "upgrades",
                        label: "Upgrades",
                        word: (n) => (n === 1 ? "upgrade" : "upgrades"),
                        fields: UPGRADES,
                        amount: "Level",
                        columns: 3,
                        size: [60, 44],
                        wide: 260,
                    },
                ],
            },
        ],
        gives: async () =>
            (await readComputed("automation", "orion")).upgrades.map(({ id, bonus }) => [254 + id, bonus]),
    });

export default definePage({
    id: "account.orion",
    world: "account",
    system: "Clickers",
    tab: "Orion",
    description: "Orion the owl's feathers and upgrades.",
    keywords: ["Owl", "Orion", "Great Horned Owl", "Feathers", "Clicker"],
    component: OrionTab,
});
