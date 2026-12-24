/**
 * W3 - Atom Collider Tab
 *
 * Data sources:
 *   gga.Atoms[b]          - current level of atom b
 *   cList.AtomInfo[b][0]  - "Hydrogen_-_Stamp_Decreaser": the atom, then its bonus
 *   cList.AtomInfo[b][4]  - what one level adds; [5] what it does, in the game's words
 *   Atom<b>               - its picture
 *
 * Max level is computed via:
 *   readComputedMany("atomCollider", "AtomMaxLv", [[b, 0], ...])
 *
 * One grid in the game's order. A pressed atom shows on the right with its bonus and its level; with none pressed the
 * same place maxes or resets the ones the top bar's search shows (components/PressLevels.js).
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga, readComputedMany, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { usePressLevels } from "../../../components/views/account/components/PressLevels.js";
import {
    bonusText,
    cleanName,
    linesOf,
    readLevelDefinitions,
    toNum,
    useWriteStatus,
} from "../../../components/views/account/accountShared.js";

// "Hydrogen_-_Stamp_Decreaser": the atom's name, then what it does.
const atomTitles = (raw, index) => {
    const [name, bonus] = cleanName(raw, `Atom ${index + 1}`).split(/\s+-\s+/);
    return { name, bonus: bonus ?? "" };
};

const AtomColliderTab = () => {
    const bulk = useWriteStatus();
    const { loading, error, run } = useAccountLoad({
        label: "Atom Collider",
        busy: () => bulk.status.val === "loading",
    });
    const load = () =>
        run(async () => {
            const atoms = await readLevelDefinitions({
                levelsPath: "Atoms",
                definitionsPath: "AtomInfo",
                mapEntry: ({ definition, rawLevel, index }) => {
                    const { name, bonus } = atomTitles(definition[0], index);
                    const gives = { text: definition[5], each: toNum(definition[4]) };
                    const lines = [bonus, bonusText(definition[5])].filter(Boolean);
                    return { index, name, bonus, gives, lines, level: toNum(rawLevel) };
                },
            });
            const maxes = await readComputedMany(
                "atomCollider",
                "AtomMaxLv",
                atoms.map(({ index }) => [index, 0])
            );
            const things = atoms.map((atom, i) => {
                if (!maxes?.[i]?.ok)
                    throw new Error(maxes?.[i]?.error || `Failed to read AtomMaxLv for atom index ${atom.index}`);
                return { ...atom, picture: `atom:${atom.index}`, max: toNum(maxes[i].value) };
            });
            await atomLevels.show([{ things }]);
        });
    const atomLevels = usePressLevels({
        one: "Atom",
        word: (n) => `atom${n === 1 ? "" : "s"}`,
        path: ({ index }) => `Atoms[${index}]`,
        fresh: async () => toIndexedArray(await gga("Atoms")),
        across: [6, 5, 4, 3],
        state: { loading, error },
        reload: () => load(),
        // The number the Collider itself writes there: so much with every level.
        linesAt: ({ bonus, gives: { text, each } }, level) =>
            [bonus, bonusText(text, Math.round(level * each))].filter(Boolean),
        bulk,
    });
    load();

    return atomLevels.page({
        title: "Atom Collider",
        description: "Atom levels, each up to its max.",
        reads: "the atom collider",
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    linesOf(await readCList("AtomInfo"), ([raw], i) => {
        const { name, bonus } = atomTitles(raw, i);
        return [name, bonus];
    });

export default definePage({
    id: "w3.atomcollider",
    world: 3,
    system: "Atom Collider",
    description: "Atom levels in the Atom Collider.",
    keywords: ["Atoms", "Collider"],
    lines,
    component: AtomColliderTab,
});
