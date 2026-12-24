/**
 * W3 - Salt Lick Tab
 *
 * Data sources:
 *   gga.SaltLick[n]        - current level of upgrade n
 *   cList.SaltLicks[n][0]  - the salt it costs, the picture on the game's own row
 *   cList.SaltLicks[n][1]  - the upgrade's bonus in the game's words
 *   cList.SaltLicks[n][4]  - max level for upgrade n
 *
 * Array length is taken from cList.SaltLicks (authoritative game table); gga.SaltLick may hold more entries.
 * One grid in the game's order. A pressed upgrade shows on the right with the game's words and its level; with none
 * pressed the same place maxes or resets the ones the top bar's search shows (components/PressLevels.js).
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { usePressLevels } from "../../../components/views/account/components/PressLevels.js";
import {
    bonusText,
    linesOf,
    readLevelDefinitions,
    toNum,
    useWriteStatus,
} from "../../../components/views/account/accountShared.js";

// The game gives an upgrade a sentence and no name: a short one for each, found by what its sentence is about. One a
// game update brings shows the game's sentence.
const NAMES = [
    [/3D printer/i, "Printer Samples"],
    [/obol storage/i, "Obol Storage"],
    [/refinery speed/i, "Refinery Speed"],
    [/class EXP and skill EXP/i, "Class and Skill EXP"],
    [/talent books/i, "Library Book Levels"],
    [/liquid rate/i, "Alchemy Liquids"],
    [/worship tower defense/i, "Worship Points"],
    [/movement speed/i, "Movement Speed"],
    [/multikill/i, "Multikill Rate"],
    [/total damage/i, "Total Damage"],
    [/cooking mastery/i, "Cooking Mastery"],
];
const nameOf = (says) => NAMES.find(([about]) => about.test(says))?.[1];

const SaltLickTab = () => {
    const bulk = useWriteStatus();
    const { loading, error, run } = useAccountLoad({ label: "Salt Lick", busy: () => bulk.status.val === "loading" });
    const load = () =>
        run(async () => {
            const things = await readLevelDefinitions({
                levelsPath: "SaltLick",
                definitionsPath: "SaltLicks",
                mapEntry: ({ definition, rawLevel, index }) => {
                    const says = bonusText(definition[1]);
                    const name = nameOf(says);
                    return {
                        index,
                        name: name ?? (says || `Salt Lick ${index + 1}`),
                        lines: name ? [says] : [],
                        gives: { text: definition[1], each: Number(definition[3]) },
                        picture: `item:${definition[0] ?? ""}`,
                        // The level the game holds, above the max too (the game counts it all): Max all lowers it.
                        level: Math.max(0, Math.trunc(toNum(rawLevel))),
                        max: Math.max(0, Math.trunc(toNum(definition[4]))),
                    };
                },
            });
            await salts.show([{ things }]);
        });
    const salts = usePressLevels({
        one: "Salt lick upgrade",
        word: (n) => `salt lick upgrade${n === 1 ? "" : "s"}`,
        path: ({ index }) => `SaltLick[${index}]`,
        fresh: async () => toIndexedArray(await gga("SaltLick")),
        across: [6, 5, 4, 3],
        state: { loading, error },
        reload: () => load(),
        // As the game counts it: so much with every level.
        linesAt: ({ gives: { text, each } }, level) => [
            Number.isFinite(each) ? bonusText(text, Number((level * each).toFixed(2))) : bonusText(text),
        ],
        row: { integerMode: "trunc" },
        bulk,
    });
    load();

    return salts.page({
        title: "Salt Lick",
        description: "Salt Lick upgrade levels, each up to its max.",
        reads: "the salt lick",
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(await readCList("SaltLicks"), (upgrade) => {
        const says = bonusText(upgrade[1]);
        return [nameOf(says), says].filter(Boolean);
    });

export default definePage({
    id: "w3.saltlick",
    world: 3,
    system: "Salt Lick",
    description: "Salt Lick upgrade levels.",
    keywords: ["Saltlick", "Upgrades"],
    lines,
    component: SaltLickTab,
});
