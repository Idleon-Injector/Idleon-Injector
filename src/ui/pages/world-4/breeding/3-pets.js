/**
 * W4 - Breeding › Mobs (the game's code, the id and this file still say pets)
 *
 * Data sources:
 *   cList.PetStats[w][p][0]   - the monster id of world w's mob p
 *   gga.Breeding[4 + w][p]    - its DNA level
 *   gga.Breeding[13 + w][p]   - its breedability
 *   gga.Breeding[22 + w][p]   - its shiny days
 *   gga.MonsterDefinitionsGET - the monster's name
 *
 * The game's worlds are tabs, each mob as it stands in the game (alive while it is pointed at) with its DNA level;
 * breedability and shiny days, the progress the game counts toward the next multi and shiny level, stand on the right.
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { MobPicture } from "../../../components/views/account/components/MobPicture.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { readMobs } from "../../../components/views/account/mobs.js";
import { toInt, toNum } from "../../../components/views/account/accountShared.js";

// The breeding screen's four worlds of mobs.
const WORLDS = [1, 2, 3, 4];
const FIELDS = [
    { key: "dna", label: "DNA", base: 4 },
    { key: "breedability", label: "Breedability", base: 13, running: true },
    { key: "shiny", label: "Shiny days", base: 22, running: true },
];
// How big a mob looks in the grid.
const MOB_SIZE = 52;

const readGroups = async () => {
    const [rawBreeding, worlds] = await Promise.all([gga("Breeding"), readMobs()]);
    const breeding = toIndexedArray(rawBreeding ?? []);
    return worlds.map((mobs, w) => ({
        id: `w${w + 1}`,
        tab: `w${w + 1}`,
        // Set all sets each mob's DNA; its breedability and shiny days stay its own.
        sets: [{ field: "dna", label: "DNA" }],
        things: mobs.map(({ index, id, name }) => ({
            id: `${w}:${index}`,
            name,
            picture: `mob:${id}`,
            moving: () => MobPicture(id, MOB_SIZE),
            // Its days in the Fenceyard count without DNA too, so none stands back.
            bare: () => false,
            note: (dna) => `DNA ${dna.toLocaleString("en-US")}`,
            fields: FIELDS.map(({ base, ...field }) => {
                const raw = toIndexedArray(breeding[base + w] ?? [])[index];
                return {
                    ...field,
                    path: `Breeding[${base + w}][${index}]`,
                    value: field.running ? toNum(raw, 0) : toInt(raw, { min: 0 }),
                };
            }),
        })),
    }));
};

const PetsTab = () =>
    UpgradesPage({
        title: "Mobs",
        description: "Each breeding mob's DNA level, breedability and shiny days.",
        what: "Mob",
        word: (n) => `mob${n === 1 ? "" : "s"}`,
        tabs: WORLDS.map((world) => ({ id: `w${world}`, label: `World ${world}` })),
        read: readGroups,
    });

// Its lines, for the menu's search.
const lines = async () => (await readMobs()).flat().map(({ name }) => [name]);

export default definePage({
    id: "w4.breeding.pets",
    world: 4,
    system: "Breeding",
    tab: "Mobs",
    description: "Each mob's DNA level, breedability and shiny days.",
    keywords: ["Shiny mobs", "Breedability", "DNA"],
    lines,
    component: PetsTab,
});
