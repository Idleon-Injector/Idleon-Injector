/**
 * Cog Board Helper
 *
 * Arranges World 3's cog board for one rate, with the cogs and characters on the board and the shelf.
 *
 * CogOrder names what sits in each spot, CogMap holds its stats: board 0-95 (12 wide), characters making cogs 96-107
 * (left there: taking one away stops its cogs), shelf 108-227, small cogs 228-251. The day's small cogs land on the shelf;
 * the game refuses them on the board, so they stay put too.
 * The game's sums over the board (_customEvent_WorkbenchStuff2 with "m", version 145):
 *   a cog adds its % boosts (e, f, g) to every spot its pattern (h) reaches, and the boosts on a spot add up;
 *   build rate = the sum of a × (1 + the spot's e / 100), flaggy rate = the same with c and g;
 *   a character's EXP = b × (1 + its spot's f / 100) × (1 + the board's d / 100). A character making cogs has no f,
 *   one on the shelf gets nothing.
 */

import { behavior, cList, events, gga } from "../core/globals.js";
import { characterInPlay } from "./wardrobe/perfect.js";

const WIDTH = 12;
const BOARD = 96;
const SHELF = 108;
const UNLOCKED = -11; // a board spot's FlagUnlock once it takes cogs
const TRIES = 1_000_000; // swaps tried per run, see arrangeCells

// The game's asNumber: what isn't a number counts as 0.
const num = (value) => Number(value) || 0;
export const isCharacter = (name) => String(name).startsWith("Player_");
const isOpen = (spot) => num(gga.FlagUnlock[spot]) <= UNLOCKED;
/** The board spots that take cogs. */
export const openSpots = () => [...Array(BOARD).keys()].filter(isOpen);

// The construction menu's behavior; the game makes it anew with every map. _GenINFO: [3] its tab, [6] the shelf page,
// [8] each spot's stats with its boosts, [12] the build rate, EXP % and flaggy rate, [20] 1 while a click deletes a cog.
const menu = () => gga.PixelHelperActor[8].behaviors.getBehavior("ActorEvents_481");
const boardShown = () => gga.MenuType2 === 28 && menu()._GenINFO[3] === 1;
const workbench = (...args) => num(events(345)._customBlock_WorkbenchStuff(...args));

/** The EXP the game pays, as it last worked it out: only to characters on the board or making cogs. */
const characterExp = () =>
    gga.CogOrder.slice(0, SHELF).reduce(
        (sum, name, spot) => sum + (isCharacter(name) ? num(menu()._GenINFO[8][spot].h.b) : 0),
        0
    );

const GOALS = {
    build: { label: "Build rate", value: "a", boost: "e", rate: () => num(menu()._GenINFO[12][0]) },
    flaggy: { label: "Flaggy rate", value: "c", boost: "g", rate: () => num(menu()._GenINFO[12][2]) },
    exp: { label: "Construction EXP", value: "b", boost: "f", rate: characterExp },
};

/** The rates by goal, as the game last worked them out and pays them; null until it has. */
export const cogRates = () =>
    gga.PixelHelperActor[8]?.behaviors && menu()?._GenINFO?.[8]?.length
        ? Object.fromEntries(Object.entries(GOALS).map(([goal, { rate }]) => [goal, rate()]))
        : null;

/** A character's own build speed or EXP, without the board's boosts; its flaggy rate follows its build speed. */
export const characterStat = (name, goal) =>
    workbench(
        goal === "exp" ? "PlayerConExp" : "PlayerBuildSpd",
        gga.GetPlayersUsernames.indexOf(name.slice("Player_".length)),
        0
    );

// Each pattern's row in the game's CogMatrices: the [columns, rows] away it reaches.
const MATRIX = { adjacent: 0, diagonal: 1, left: 2, right: 3, up: 4, down: 5, corners: 8, around: 10 };

/** The board spots a cog in `spot` boosts. */
function reachOf(pattern, spot) {
    const column = spot % WIDTH;
    const row = Math.floor(spot / WIDTH);
    if (pattern in MATRIX)
        return cList.CogMatrices[MATRIX[pattern]]
            .map(([columns, rows]) => [column + Number(columns), row + Number(rows)])
            .filter(([x, y]) => x >= 0 && x < WIDTH && y >= 0 && y < BOARD / WIDTH)
            .map(([x, y]) => x + WIDTH * y);
    const reaches = {
        row: (other) => Math.floor(other / WIDTH) === row,
        column: (other) => other % WIDTH === column,
        everything: () => true,
    }[pattern];
    return reaches ? [...Array(BOARD).keys()].filter((other) => other !== spot && reaches(other)) : [];
}

/**
 * The best layout found for one goal. Simulated annealing: swap two cells at random, always keep a gain, keep a loss
 * less and less often. It starts from the layout given and takes the best one seen, so never a worse one. Then every cog
 * the score doesn't need elsewhere goes home.
 * ponytail: good, not proven best (96 spots can't be searched in full). More TRIES find a little more and take longer.
 *
 * @param {{ value: number, boost: number, spread: number, worth: number, reach: number[][] }[]} cogs - what sits in each
 *   cell; cells 0-95 are the board. `reach[spot]` is the board spots it boosts from there, `spread` its share in every
 *   character, `worth` what the board's other rates lose without it: 0 to 1, -1 for a blank.
 * @param {number[]} open - the board cells to fill
 * @param {number[]} shelf - the shelf's cells
 * @param {number} fixed - the score from outside these cells
 * @returns {Int16Array} layout[cell] = the cell its cog came from
 */
function arrangeCells(cogs, open, shelf, fixed) {
    const start = Int16Array.from(cogs.keys());
    const at = start.slice();
    const value = Float64Array.from(cogs, (cog) => cog.value);
    const boost = Float64Array.from(cogs, (cog) => cog.boost / 100);
    const spread = Float64Array.from(cogs, (cog) => cog.spread / 100);
    const factor = new Float64Array(BOARD);
    let sum = 0;
    let spreads = 1;

    // Puts a cog in a cell (sign 1) or takes it out (-1), with its boost on the others. The shelf's cells count nothing.
    const put = (cog, cell, sign) => {
        if (cell >= BOARD) return;
        sum += sign * value[cog] * factor[cell];
        spreads += sign * spread[cog];
        if (boost[cog] === 0) return;
        const step = sign * boost[cog];
        const reach = cogs[cog].reach[cell];
        for (let i = 0; i < reach.length; i++) {
            const other = reach[i];
            factor[other] += step;
            if (at[other] >= 0) sum += step * value[at[other]];
        }
    };
    const swap = (a, b) => {
        const cogA = at[a];
        const cogB = at[b];
        put(cogA, a, -1);
        at[a] = -1;
        put(cogB, b, -1);
        at[b] = cogA;
        put(cogA, b, 1);
        at[a] = cogB;
        put(cogB, a, 1);
    };
    const score = () => (fixed + sum) * spreads;
    const load = (layout) => {
        sum = 0;
        spreads = 1;
        factor.fill(1);
        at.set(layout);
        at.fill(-1, 0, BOARD);
        for (let cell = 0; cell < BOARD; cell++) {
            at[cell] = layout[cell];
            put(layout[cell], cell, 1);
        }
        return score();
    };

    const cells = [...open, ...shelf];
    const before = load(start);
    let current = before;
    let best = before;
    let layout = at.slice();
    const scale = fixed + value.reduce((total, one) => total + one, 0);
    // Its own random numbers: the same board always gives the same layout, and cheats on Math.random can't change it.
    let seed = 1;
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    const HOT = 1e-2;
    const COLD = 1e-7;
    let heat = 0;
    for (let i = 0; i < TRIES && open.length; i++) {
        if (i % 1000 === 0) heat = scale * HOT * (COLD / HOT) ** (i / TRIES);
        const a = open[(random() * open.length) | 0];
        const b = cells[(random() * cells.length) | 0];
        if (a === b) continue;
        swap(a, b);
        const next = score();
        if (next >= current || random() < Math.exp((next - current) / heat)) {
            current = next;
            if (current > best * (1 + 1e-12)) {
                best = current;
                layout = at.slice();
            }
        } else swap(a, b);
    }

    // Counted afresh: a million swaps leave rounding in the sums. Less than a millionth more isn't worth moving cogs.
    best = load(layout);
    if (best <= before * (1 + 1e-6)) return start;

    // How badly a cog sits: at home not at all, elsewhere a little, off the board the more the other rates need it.
    const away = (cog, cell) => {
        const { worth } = cogs[cog];
        if (cog === cell) return 0;
        if (worth < 0) return 0.01;
        return cell >= BOARD && cog < BOARD ? 2 + 10 * worth : 1;
    };
    const enough = best * (1 - 1e-9);
    for (let settled = false; !settled; ) {
        settled = true;
        for (const a of cells)
            for (const b of cells) {
                if (away(at[b], a) + away(at[a], b) >= away(at[a], a) + away(at[b], b)) continue;
                swap(a, b);
                if (score() >= enough) settled = false;
                else swap(a, b);
            }
    }
    return at;
}

/**
 * The player holds a cog. The held cog (an actor of type 131, pixel type 3) puts the name and stats it was picked up with
 * into the spot it's dropped on, so moving cogs under it would double one or lose one.
 */
export const holdsCog = () =>
    behavior
        .getActorsOfType(behavior.getActorType(131))
        .some(
            (actor) =>
                actor &&
                !actor.dead &&
                !actor.recycled &&
                actor.behaviors.getBehavior("ActorEvents_131")._PixelType === 3
        );

/** The next click on the open board deletes a cog for good: nothing should move under it. */
export const deletesCogs = () => boardShown() && menu()._GenINFO[20] === 1;

function needsFreeHand() {
    if (holdsCog()) throw new Error("Put the cog you're holding down first.");
}

/** Works the board out again, as the game does after a cog is moved. */
function recalculate() {
    const bench = menu();
    bench._TRIGGEREDtext = "m";
    bench._customEvent_WorkbenchStuff2();
}

/**
 * Draws the moved cogs again while the board is on screen, as the game's shelf page buttons do: each character's two
 * images are hidden, then "i" + spot draws what sits there now. The shelf shows 15 spots at a time, drawn as 108-122.
 */
function redraw(moves) {
    const bench = menu();
    if (!boardShown()) return;
    const pageStart = SHELF + 15 * bench._GenINFO[6];
    for (const [spot] of moves) {
        const name = String(gga.CogOrder[spot]);
        if (!isCharacter(name)) continue;
        for (const images of [29, 30])
            bench._UIinventory9[images][gga.GetPlayersUsernames.indexOf(name.slice(7))].set_alpha(0);
    }
    for (const [spot] of moves) {
        if (spot >= BOARD && (spot < pageStart || spot >= pageStart + 15)) continue;
        bench._TRIGGEREDtext = `i${spot < BOARD ? spot : spot - pageStart + SHELF}`;
        bench._customEvent_WorkbenchStuff();
    }
}

/** Moves cogs all at once. `moves`: [the spot, the spot its cog comes from]. */
function moveCogs(moves) {
    const names = moves.map(([, from]) => gga.CogOrder[from]);
    const stats = moves.map(([, from]) => gga.CogMap[from]);
    moves.forEach(([to], i) => {
        gga.CogOrder[to] = names[i];
        gga.CogMap[to] = stats[i];
    });
    recalculate();
    redraw(moves);
}

const reverse = (moves) => moves.map(([to, from]) => [from, to]);

/**
 * What sits in every spot, with its stats: cogs share names. The stats are compared, not the objects, as the game loads
 * new ones with every character. A character's own stats change all the time, its name says it all.
 */
export const boardNow = () =>
    gga.CogOrder.map((name, spot) => {
        if (name === "Blank" || isCharacter(name)) return name;
        const stats = gga.CogMap[spot].h;
        return [name, ...Object.keys(stats).sort().map((key) => `${key}:${stats[key]}`)].join(); // prettier-ignore
    });

// The last arrangement, for Undo: what it moved, and what sat in every spot after it.
let last = null;

/**
 * Arranges the cog board for a goal.
 *
 * @param {string} goal - `build`, `flaggy` or `exp`
 * @param {boolean} [undo] - false for the automation's: they leave nothing to undo, as it would put back a board from
 *   long ago, and end what there was
 * @returns {{ label: string, before: number, after: number }} the game's own rate, before and after
 */
export function arrangeCogs(goal, undo = true) {
    characterInPlay();
    needsFreeHand();
    const { label, value, boost, rate } = GOALS[goal];
    recalculate(); // the characters' stats with their levels of now
    const before = rate();

    const { CogOrder: order, CogMap: map } = gga;
    const shelfSize = workbench("CogSlots", 0, 0);
    const spots = [
        ...Array(BOARD).keys(),
        ...Array.from({ length: shelfSize }, (_, i) => SHELF + i).filter(
            (spot) => !String(order[spot]).startsWith("CogSm")
        ),
    ];
    // A four-part cog works only while its parts sit together, and reaches the whole board: a complete one stays.
    const kept = new Set();
    for (let spot = 0; spot < BOARD; spot++)
        if (order[spot] === "CogZA00" && map[spot].h.h === "everything")
            [0, 1, WIDTH, WIDTH + 1].forEach((part) => kept.add(spot + part));

    const isExp = goal === "exp";
    // The game writes a character's boosted EXP over its own, so that one is asked for.
    const expOf = (name) => characterStat(name, "exp");
    const reaches = {};
    const reach = (pattern) =>
        (reaches[pattern] ??= Array.from({ length: BOARD }, (_, spot) => reachOf(pattern, spot)));
    const top = {}; // the best of each stat there is
    for (const key of "abcdefgj") top[key] = Math.max(1, ...spots.map((spot) => num(map[spot].h[key])));
    const cogs = spots.map((spot) => {
        const name = String(order[spot]);
        const stats = map[spot].h;
        // A loose part's boosts are left over from when it was complete: the game drops them.
        const boosts = !name.startsWith("CogZA") || kept.has(spot);
        return {
            value: Math.max(0, isExp ? (isCharacter(name) ? expOf(name) : 0) : num(stats[value])),
            boost: boosts ? Math.max(0, num(stats[boost])) : 0,
            spread: isExp ? Math.max(0, num(stats.d)) : 0,
            worth: name === "Blank" ? -1 : Math.max(...Object.keys(top).map((key) => num(stats[key]) / top[key])),
            reach: reach(stats.h),
        };
    });
    const makers = isExp ? order.slice(BOARD, SHELF).filter(isCharacter) : [];
    const makersExp = makers.reduce((sum, name) => sum + expOf(name), 0);
    const open = spots.filter((spot) => spot < BOARD && isOpen(spot) && !kept.has(spot));
    const shelf = [...spots.keys()].slice(BOARD);
    const layout = arrangeCells(cogs, open, shelf, makersExp);

    const moves = [...layout.entries()]
        .filter(([to, from]) => to !== from)
        .map(([to, from]) => [spots[to], spots[from]]);
    if (moves.length) {
        moveCogs(moves);
        // The game rounds each character's EXP down, so a little gain can come out as a loss.
        if (rate() < before) moveCogs(reverse(moves));
        else last = undo ? { moves, board: boardNow() } : null;
    }
    return { label, before, after: rate() };
}

function changedSince() {
    const now = boardNow();
    return last.board.some((cog, spot) => now[spot] !== cog) || last.moves.some(([to]) => to < BOARD && !isOpen(to));
}

/** An arrangement can be undone: there is one, and the board hasn't changed since. */
export const canUndoCogs = () => last !== null && !changedSince();

/** Puts every cog back where it was before the last arrangement. */
export function undoArrangeCogs() {
    characterInPlay();
    needsFreeHand();
    if (!last) throw new Error("Nothing to undo.");
    if (changedSince()) throw new Error("The board changed since.");
    moveCogs(reverse(last.moves));
    last = null;
}
