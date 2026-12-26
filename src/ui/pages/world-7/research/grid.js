/**
 * World 7 - Research: Grid
 *
 * The game's research board: its own squares where the game puts them, each drawn at its level, with the shape that lies
 * on it. The pictures are the game's ResSq<max>_<level> and ResSqH<shape> (kind `research-square`).
 *
 * Data sources:
 *   gga.Research[0][n]             - square n's level
 *   gga.Research[1][n]             - the shape that lies on square n, -1 for none
 *   cList.ResGridSquares[n]        - [0] name, [1] max level (-1 for a square not in use), [5] bonus
 */
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { bonusText, cleanName, toInt } from "../../../components/views/account/accountShared.js";

const GRID_WIDTH = 20;
const GRID_SQUARES = GRID_WIDTH * 12;

// What a square does: its first line, then its "Also" bonus when it has one, without the numbers the game works out
// from its level and shape. "(i.e._Clothing)" isn't a sentence's end; a first line of marks only ("<") is left out.
const squareBonuses = (raw) => {
    const [first, ...rest] = String(raw ?? "")
        .replace(/\(i\.e\._/g, "(")
        .split(/(?<=[.!?])_|_@_/);
    const also = rest.map((part) => part.replace(/^@_/, "")).find((part) => /^Also[,_]/.test(part));
    return [/[a-z]/i.test(first) && bonusText(first), also && bonusText(also.replace(/^Also,?_/, ""))].filter(Boolean);
};

/** The squares in use: one the game hasn't named or has no max for isn't on its board either. */
const readSquares = async () =>
    toIndexedArray((await readCList("ResGridSquares")) ?? [])
        .slice(0, GRID_SQUARES)
        .map((raw, index) => {
            const square = toIndexedArray(raw ?? []);
            return {
                index,
                name: cleanName(square[0]),
                max: Math.round(Number(square[1] ?? -1)),
                bonuses: squareBonuses(square[5]),
            };
        })
        .filter(({ name, max }) => name && name.toLowerCase() !== "name" && max >= 0);

const read = async ({ held }) => {
    const [squares, rawLevels, rawShapes] = await Promise.all([
        readSquares(),
        gga("Research[0]"),
        // Only a picture: the board without its shapes still works.
        gga("Research[1]").catch(() => []),
    ]);
    const levels = toIndexedArray(rawLevels ?? []);
    const shapes = toIndexedArray(rawShapes ?? []);
    const shapeOn = ({ index }) => (Number(shapes[index] ?? -1) >= 0 ? `research-square:H${shapes[index]}` : null);
    const columnOf = ({ index }) => index % GRID_WIDTH;
    const rowOf = ({ index }) => Math.floor(index / GRID_WIDTH);
    const from = (of) => Math.min(...squares.map(of)) - 1;
    const [left, top] = [from(columnOf), from(rowOf)];
    const things = squares.map((square) => ({
        id: String(square.index),
        name: square.name,
        place: [columnOf(square) - left, rowOf(square) - top],
        picture: () => `research-square:${square.max}_${held(String(square.index), `Research[0][${square.index}]`)}`,
        over: shapeOn(square),
        // Each level it can get, so a new one shows at once.
        looks: [
            shapeOn(square),
            ...Array.from({ length: square.max + 1 }, (_, level) => `research-square:${square.max}_${level}`),
        ].filter(Boolean),
        // A square without words of its own says its name again.
        lines: square.bonuses.filter((bonus) => bonus !== square.name),
        search: square.bonuses.join(" "),
        fields: [
            {
                path: `Research[0][${square.index}]`,
                value: toInt(levels[square.index], { min: 0 }),
                max: square.max,
            },
        ],
    }));
    // On the right the research page's own picture stands for all of them.
    return [{ id: "squares", picture: "page:ClassIcons61", board: Math.max(...squares.map(columnOf)) - left, things }];
};

export default definePage({
    id: "w7.research.grid",
    world: 7,
    system: "Research",
    tab: "Grid",
    description: "The research board: press a square to see it and set its level.",
    keywords: ["Research Grid", "Squares"],
    // Its lines, for the menu's search.
    lines: async () => (await readSquares()).map(({ name, bonuses }) => [name, bonuses[0] ?? ""]),
    component: () =>
        UpgradesPage({
            title: "Grid",
            description: "The research board, each square with its level.",
            what: "Square",
            word: (n) => (n === 1 ? "square" : "squares"),
            read,
            empty: "No squares in use yet",
        }),
});
