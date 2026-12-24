/**
 * World 7 - Legend Talents
 *
 * Whallamus's talents as the game's own grid shows them: Spelunky[26] is their order, ten to each of the five colours.
 * LegendTalents[n]: [0] name, [2] what a level gives, [4] the bonus in short, [5] in full; Spelunk[18][n] is its level,
 * and LegendTalent_MaxLV its max with every bonus that raises it.
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputedMany } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, cleanName, linesOf, toInt } from "../../../components/views/account/accountShared.js";

const PER_COLOUR = 10;
const COLOURS = ["Yellow", "Red", "Brown", "Green", "White"];
const orderOf = (raw) =>
    toIndexedArray(raw ?? [])
        .slice(0, COLOURS.length * PER_COLOUR)
        .map(Number);
/** A place the game keeps for later has no bonus ("filler"). */
const isTalent = (talent) => Boolean(talent[0]) && talent[2] !== "filler";
// Two talents come with a Menagerie unlock ("Adds 2 new White Legend Talents"). The game writes their names into its list
// only once that is owned and its talent menu opens; until then they are "filler" there.
const LATER = { 40: "Minehead My Beloved", 41: "Two Time Jelly Operation" };
const readHasLater = async () => Number(await gga("Menagerie[2][14]")) >= 1;
const nameOf = (talent, index, hasLater) =>
    talent[0] === "filler" ? (hasLater ? (LATER[index] ?? "") : "") : cleanName(talent[0]);

const read = async () => {
    const [rawTalents, rawOrder, rawLevels, hasLater] = await Promise.all([
        readCList("LegendTalents"),
        readCList("Spelunky[26]"),
        gga("Spelunk[18]"),
        readHasLater(),
    ]);
    const talents = toIndexedArray(rawTalents ?? []).map((talent) => toIndexedArray(talent ?? []));
    const levels = toIndexedArray(rawLevels ?? []);
    const order = orderOf(rawOrder);
    const maxes = await readComputedMany(
        "thingies",
        "LegendTalent_MaxLV",
        order.map((index) => [index, 0])
    );
    const thingOf = (index, place) => {
        const talent = talents[index] ?? [];
        const name = nameOf(talent, index, hasLater);
        if (!isTalent(talent) || !name) return null;
        if (!maxes[place]?.ok) throw new Error("The game didn't give a talent's max level.");
        return {
            id: String(index),
            name,
            // Its picture goes by its place in the game's order, not its own number.
            picture: `legend-talent:${place}`,
            words: upgradeWords(talent[5], (level) => Math.round(level * Number(talent[2]))),
            fields: [
                {
                    path: `Spelunk[18][${index}]`,
                    value: toInt(levels[index], { min: 0 }),
                    max: toInt(maxes[place].value, { min: 0 }),
                },
            ],
        };
    };
    return COLOURS.map((label, colour) => ({
        id: label.toLowerCase(),
        label,
        columns: [PER_COLOUR, PER_COLOUR / 2],
        word: (n) => `${label.toLowerCase()} talent${n === 1 ? "" : "s"}`,
        things: order.map(thingOf).filter((thing, place) => thing && Math.floor(place / PER_COLOUR) === colour),
    }));
};

// Its lines, for the menu's search.
const lines = async () => {
    const [rawTalents, rawOrder, hasLater] = await Promise.all([
        readCList("LegendTalents"),
        readCList("Spelunky[26]"),
        readHasLater(),
    ]);
    const shown = new Set(orderOf(rawOrder));
    return linesOf(rawTalents, (talent, i) => {
        const name = shown.has(i) && isTalent(talent) && nameOf(talent, i, hasLater);
        return name && [name, bonusText(talent[5])];
    });
};

export default definePage({
    id: "w7.legendtalents",
    world: 7,
    system: "Legend Talents",
    description: "Legend Talent levels, in their five colour sections.",
    keywords: ["Legend Talent"],
    lines,
    component: () =>
        UpgradesPage({
            title: "Legend Talents",
            description: "Legend Talent levels, in the game's five colours.",
            what: "Legend Talent",
            word: (n) => (n === 1 ? "talent" : "talents"),
            read,
            empty: "No legend talents found",
        }),
});
