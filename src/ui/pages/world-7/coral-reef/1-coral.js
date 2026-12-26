/**
 * World 7 - Coral Reef: Coral
 *
 * The reef's five corals (CoralReef[n]: [0] the game's text, [1] max), each with its level (Spelunk[13][n]).
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, toInt } from "../../../components/views/account/accountShared.js";

// The game letters its pictures of the corals Number2Letter[26 + index], from "z", and ends a grown one's in 1.
const CORALS = [
    { name: "Brain Coral", picture: "z1" },
    { name: "Carnation Coral", picture: "A1" },
    { name: "Anemone Coral", picture: "B1" },
    { name: "Pillar Coral", picture: "C1" },
    { name: "Paragorgia Coral", picture: "D1" },
];
const PILLAR = 3;

const read = async () => {
    const [rawCorals, pillarRaised, rawLevels] = await Promise.all([
        readCList("CoralReef"),
        readComputed("menagerie", "UnlockOwned", [9, 0]),
        gga("Spelunk[13]"),
    ]);
    const corals = toIndexedArray(rawCorals ?? []);
    const levels = toIndexedArray(rawLevels ?? []);
    const things = CORALS.map(({ name, picture }, index) => {
        const coral = toIndexedArray(corals[index] ?? []);
        const max = toInt(coral[1], { min: 0 });
        return {
            id: String(index),
            name,
            picture: `reef:${picture}`,
            words: upgradeWords(coral[0]),
            fields: [
                {
                    path: `Spelunk[13][${index}]`,
                    value: toInt(levels[index], { min: 0 }),
                    // The game raises this max only when its coral menu opens.
                    max: index === PILLAR && Number(pillarRaised) === 1 && max === 12 ? 15 : max,
                },
            ],
        };
    });
    return [{ id: "corals", large: true, columns: [5, 3], things }];
};

// Its lines, for the menu's search.
const lines = async () => {
    const corals = toIndexedArray((await readCList("CoralReef")) ?? []);
    return CORALS.map(({ name }, index) => [name, bonusText(toIndexedArray(corals[index] ?? [])[0])]);
};

export default definePage({
    id: "w7.coralreef.coral",
    world: 7,
    system: "Coral Reef",
    tab: "Coral",
    description: "Coral Reef levels, with max levels that include Menagerie upgrades.",
    keywords: ["Coral", "Reef"],
    lines,
    component: () =>
        UpgradesPage({
            title: "Coral",
            description: "Coral levels. Menagerie upgrades raise their max.",
            what: "Coral",
            word: (n) => (n === 1 ? "coral" : "corals"),
            read,
        }),
});
