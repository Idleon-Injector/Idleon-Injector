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
 *   one on the shelf gets nothing;
 *   a four-part cog (CogZA00 to 03) boosts the whole board, but only while its parts sit together as a square.
 */

import { behavior, cList, events, gga } from "../core/globals.js";
import { characterInPlay } from "./wardrobe/perfect.js";

const WIDTH = 12;
const BOARD = 96;
const SHELF = 108;
const UNLOCKED = -11; // a board spot's FlagUnlock once it takes cogs
const ROUNDS = 5; // see arrangeCells
const TRIES = 300_000; // swaps tried per round
const STEP = 500; // swaps tried between two chances to stop, a quarter of a millisecond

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

// `square`: the % each part of a complete four-part cog gives every other spot, as the game sets it.
const GOALS = {
    build: { label: "Build rate", value: "a", boost: "e", square: 1.25, rate: () => num(menu()._GenINFO[12][0]) },
    flaggy: { label: "Flaggy rate", value: "c", boost: "g", square: 0, rate: () => num(menu()._GenINFO[12][2]) },
    exp: { label: "Construction EXP", value: "b", boost: "f", square: 20, rate: characterExp },
};

/** The rates by goal, as the game last worked them out and pays them; null until it has. */
export const cogRates = () =>
    gga.PixelHelperActor[8]?.behaviors && menu()?._GenINFO?.[8]?.length
        ? Object.fromEntries(Object.entries(GOALS).map(([goal, { rate }]) => [goal, rate()]))
        : null;

/** A character's own EXP, build or flaggy rate, without the board's boosts, as the game makes it from its build speed. */
export const characterStat = (name, goal) => {
    const character = gga.GetPlayersUsernames.indexOf(name.slice("Player_".length));
    if (goal === "exp") return workbench("PlayerConExp", character, 0);
    const speed = workbench("PlayerBuildSpd", character, 0);
    return goal === "build"
        ? speed * workbench("ExtraBuildSPDmulti", 0, 0)
        : (speed ** 0.85 / 1.5) * workbench("ExtraFlaggyRatemulti", 0, 0);
};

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
    }[pattern];
    return reaches ? [...Array(BOARD).keys()].filter((other) => other !== spot && reaches(other)) : [];
}

// The spots of a four-part cog's parts, from its first one's; that one can't be in the last column or row.
const PARTS = [0, 1, WIDTH, WIDTH + 1];
const isCorner = (cell) => cell < BOARD - WIDTH && cell % WIDTH < WIDTH - 1;

/**
 * The best layout found for one goal. Simulated annealing: swap a cog that counts with a random cell, or put a four-part
 * cog together somewhere; always keep a gain, keep a loss less and less often. It starts hot enough to forget the layout
 * given, a few times over, as one round can end in a corner; the best layout seen wins, so never a worse one than given.
 * Then every swap that still gains is made, and every cog the score doesn't need elsewhere goes home.
 * ponytail: good, not proven best (96 spots can't be searched in full). On 1,200 random boards it ended within 1% of the
 * best known layout but for 7, the worst 2.5% short. More TRIES find a little more and take longer.
 * It takes about half a second, so it stops at every `yield`: the caller goes on at once, or lets the game draw first.
 *
 * @param {{ value: number, boost: number, spread: number, part: number, worth: number, reach: number[][] }[]} cogs - what
 *   sits in each cell; cells 0-95 are the board. `reach[spot]` is the board spots it boosts from there, `spread` its
 *   share in every character, `part` 1-4 for a four-part cog's parts, else 0, `worth` what the board's other rates lose
 *   without it: 0 to 1, -1 for a blank.
 * @param {number[]} open - the board cells to fill
 * @param {number[]} shelf - the shelf's cells
 * @param {{ square: number, fixed: number }} goal - `square` from GOALS, `fixed` the score from outside these cells
 * @returns {Int16Array} layout[cell] = the cell its cog came from
 */
function* arrangeCells(cogs, open, shelf, { square, fixed }) {
    // The numbers that change with every swap, in one object: a plain variable the functions below share gets a new number
    // object each time it changes, which took nearly half the search.
    const state = {
        sum: 0,
        onBoard: 0,
        spreads: 1,
        squares: 0, // complete four-part cogs, and what is on their parts
        inSquares: 0,
        moreSum: 0,
        moreOnBoard: 0,
        moreSpreads: 0,
        current: 0,
        best: 0,
        heat: 0,
    };
    const start = Int16Array.from(cogs.keys());
    const at = start.slice(); // at[cell]: its cog
    const cellOf = start.slice(); // cellOf[cog]: its cell
    const value = Float64Array.from(cogs, (cog) => cog.value);
    const boost = Float64Array.from(cogs, (cog) => cog.boost / 100);
    const spread = Float64Array.from(cogs, (cog) => cog.spread / 100);
    const part = Int8Array.from(cogs, (cog) => cog.part);
    const perPart = square / 100;
    const factor = new Float64Array(BOARD); // what the cogs around make of a cell's value
    const here = new Float64Array(cogs.length); // here[cell]: its cog's value

    // A complete four-part cog reaches every cell but, for each of its parts, that part's own.
    const scoreWith = (newSum, newOnBoard, newSpreads) =>
        (fixed + newSum + perPart * (4 * state.squares * newOnBoard - state.inSquares)) * newSpreads;
    const score = () => scoreWith(state.sum, state.onBoard, state.spreads);

    const firstParts = start.filter((cog) => part[cog] === 1);
    const countSquares = () => {
        state.squares = 0;
        state.inSquares = 0;
        for (let i = 0; i < firstParts.length; i++) {
            const cell = cellOf[firstParts[i]];
            if (!isCorner(cell) || part[at[cell + 1]] !== 2) continue;
            if (part[at[cell + WIDTH]] !== 3 || part[at[cell + WIDTH + 1]] !== 4) continue;
            state.squares++;
            state.inSquares += here[cell] + here[cell + 1] + here[cell + WIDTH] + here[cell + WIDTH + 1];
        }
    };
    const put = (cog, cell) => {
        at[cell] = cog;
        cellOf[cog] = cell;
        here[cell] = value[cog];
    };
    const reached = (cog, cell) => {
        if (cell >= BOARD) return 0;
        const reach = cogs[cog].reach[cell];
        let values = 0;
        for (let i = 0; i < reach.length; i++) values += here[reach[i]];
        return values;
    };
    const boostFrom = (cog, cell, step) => {
        if (cell >= BOARD) return;
        const reach = cogs[cog].reach[cell];
        for (let i = 0; i < reach.length; i++) factor[reach[i]] += step;
    };

    // Most swaps are turned down, so one is weighed first, with the two cogs changed over but not what they boost; then
    // it's made or taken back.
    const weigh = (a, b) => {
        const cogA = at[a];
        const cogB = at[b];
        const more = value[cogB] - value[cogA];
        const moreSpread = spread[cogB] - spread[cogA];
        put(cogB, a);
        put(cogA, b);
        state.moreSum = state.moreOnBoard = state.moreSpreads = 0;
        if (a < BOARD) {
            state.moreSum += more * factor[a];
            state.moreOnBoard += more;
            state.moreSpreads += moreSpread;
        }
        if (b < BOARD) {
            state.moreSum -= more * factor[b];
            state.moreOnBoard -= more;
            state.moreSpreads -= moreSpread;
        }
        if (boost[cogA] !== 0) state.moreSum += boost[cogA] * (reached(cogA, b) - reached(cogA, a));
        if (boost[cogB] !== 0) state.moreSum += boost[cogB] * (reached(cogB, a) - reached(cogB, b));
        if (perPart !== 0 && (part[cogA] || part[cogB])) countSquares();
    };
    const takeBack = (a, b) => {
        const cogA = at[b];
        const cogB = at[a];
        put(cogA, a);
        put(cogB, b);
        if (perPart !== 0 && (part[cogA] || part[cogB])) countSquares();
    };
    const make = (a, b) => {
        const cogA = at[b];
        const cogB = at[a];
        state.sum += state.moreSum;
        state.onBoard += state.moreOnBoard;
        state.spreads += state.moreSpreads;
        if (boost[cogA] !== 0) {
            boostFrom(cogA, a, -boost[cogA]);
            boostFrom(cogA, b, boost[cogA]);
        }
        if (boost[cogB] !== 0) {
            boostFrom(cogB, b, -boost[cogB]);
            boostFrom(cogB, a, boost[cogB]);
        }
    };
    const weighed = () =>
        scoreWith(state.sum + state.moreSum, state.onBoard + state.moreOnBoard, state.spreads + state.moreSpreads);
    const swap = (a, b) => {
        weigh(a, b);
        make(a, b);
    };
    const load = (layout) => {
        layout.forEach(put);
        factor.fill(1);
        for (let cell = 0; cell < BOARD; cell++) if (boost[at[cell]]) boostFrom(at[cell], cell, boost[at[cell]]);
        state.sum = 0;
        state.onBoard = 0;
        state.spreads = 1;
        for (let cell = 0; cell < BOARD; cell++) {
            state.sum += here[cell] * factor[cell];
            state.onBoard += here[cell];
            state.spreads += spread[at[cell]];
        }
        countSquares();
        return score();
    };

    // Puts cogs in cells, [cog, cell] each; returns the swaps that take it back.
    const place = (moves) => {
        const back = [];
        for (const [cog, cell] of moves) {
            const from = cellOf[cog];
            if (from === cell) continue;
            swap(from, cell);
            back.unshift([from, cell]);
        }
        return back;
    };

    const before = load(start);
    const cells = [...open, ...shelf];
    const counting = cells.filter((cog) => value[cog] || boost[cog] || spread[cog] || (perPart && part[cog]));
    if (!open.length || !counting.length) return start;
    const isOpenCell = new Set(open);
    const corners = open.filter((cell) => isCorner(cell) && PARTS.every((away) => isOpenCell.has(cell + away)));
    const parts = PARTS.map((_, i) => cells.filter((cog) => part[cog] === i + 1));
    const canSquare = perPart !== 0 && corners.length > 0 && parts.every((some) => some.length);

    state.current = state.best = before;
    let layout = start;
    // Its own random numbers: the same board always gives the same layout, and cheats on Math.random can't change it.
    // In an array for the same reason as `state`.
    const seed = Uint32Array.of(1);
    const random = () => {
        seed[0] = Math.imul(seed[0], 1664525) + 1013904223;
        return seed[0] / 4294967296;
    };
    const oneOf = (list) => list[(random() * list.length) | 0];
    // Shares of the score a swap may lose, at the start and the end of a round. A tenth of this HOT left one search in a
    // hundred up to 21% short: with few characters, one boost more or less is a big share.
    const HOT = 0.3;
    const COLD = 3e-4;
    const accepts = (next) => next >= state.current || random() < Math.exp((next - state.current) / state.heat);
    const keep = (next) => {
        state.current = next;
        if (state.current <= state.best * (1 + 1e-12)) return;
        state.best = state.current;
        layout = at.slice();
    };
    const trySwap = () => {
        if (canSquare && random() < 0.02) {
            const corner = oneOf(corners);
            const back = place(PARTS.map((away, p) => [oneOf(parts[p]), corner + away]));
            const next = score();
            if (accepts(next)) keep(next);
            else back.forEach(([from, to]) => swap(from, to));
            return;
        }
        const a = cellOf[oneOf(counting)];
        const b = oneOf(a < BOARD ? cells : open);
        if (a === b) return;
        weigh(a, b);
        const next = weighed();
        if (accepts(next)) {
            make(a, b);
            keep(next);
        } else takeBack(a, b);
    };
    for (let i = 0; i < ROUNDS * TRIES; i += STEP) {
        state.heat = state.current * HOT * (COLD / HOT) ** ((i % TRIES) / TRIES);
        for (let n = 0; n < STEP; n++) trySwap();
        yield;
    }

    // Counted afresh: a million swaps leave rounding in the sums.
    state.best = load(layout);
    for (let better = true; better; ) {
        better = false;
        for (const cog of counting) {
            yield;
            for (const b of cells) {
                const a = cellOf[cog];
                if (a === b) continue;
                weigh(a, b);
                if (weighed() > state.best * (1 + 1e-9)) {
                    state.best = weighed();
                    better = true;
                    make(a, b);
                } else takeBack(a, b);
            }
        }
    }
    // Less than a millionth more isn't worth moving cogs.
    if (state.best <= before * (1 + 1e-6)) return start;

    // How badly a cog sits: at home not at all, elsewhere a little, off the board the more the other rates need it.
    const away = (cog, cell) => {
        const { worth } = cogs[cog];
        if (cog === cell) return 0;
        if (worth < 0) return 0.01;
        return cell >= BOARD && cog < BOARD ? 2 + 10 * worth : 1;
    };
    const enough = state.best * (1 - 1e-9);
    // A complete four-part cog goes home whole: one part at a time would break it.
    for (const corner of corners) {
        if (!PARTS.every((away, i) => part[corner + away] === i + 1)) continue;
        const back = place(PARTS.map((away) => [corner + away, corner + away]));
        if (score() < enough) back.forEach(([from, to]) => swap(from, to));
    }
    for (let settled = false; !settled; ) {
        settled = true;
        for (const a of cells) {
            yield;
            for (const b of cells) {
                if (away(at[b], a) + away(at[a], b) >= away(at[a], a) + away(at[b], b)) continue;
                weigh(a, b);
                if (weighed() >= enough) {
                    settled = false;
                    make(a, b);
                } else takeBack(a, b);
            }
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
    if (deletesCogs()) throw new Error("Switch deleting cogs off first.");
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
 * The stats the game sets again by itself, from the account's highest construction level: an "around" cog's boosts each
 * time the construction menu opens, a four-part cog's values (l: 1) on every map change, and its boosts as it's complete.
 */
const gameMade = (stats) => (stats.h === "around" ? "efg" : "") + (num(stats.l) === 1 ? "acdefh" : "");

/**
 * What sits in every spot, with its stats: cogs share names. The stats are compared, not the objects, as the game loads
 * new ones with every character. A character's own stats change all the time, its name says it all.
 *
 * @param {boolean} [cogsOnly] - leaves out the stats the game sets by itself, so only another cog is a change
 */
export const boardNow = (cogsOnly = false) =>
    gga.CogOrder.map((name, spot) => {
        if (name === "Blank" || isCharacter(name)) return name;
        const stats = gga.CogMap[spot].h;
        const skip = cogsOnly ? gameMade(stats) : "";
        const keys = Object.keys(stats).filter((key) => !skip.includes(key));
        return [name, ...keys.sort().map((key) => `${key}:${stats[key]}`)].join();
    });

// The last arrangement, for Undo: what it moved, and what sat in every spot after it.
let last = null;

/** The whole board as text: what sits in every spot with its stats, and the spots that take cogs. */
export const boardText = () => [...boardNow(), openSpots()].join(";");

/**
 * Searches the best layout for a goal and moves nothing. It stops often (see arrangeCells); the game may go on meanwhile.
 *
 * @param {string} goal - `build`, `flaggy` or `exp`
 * @returns {Generator<undefined, number[][] | null>} the moves to make (see moveCogs), or null when the board changed
 *   during the search
 */
export function* searchCogs(goal) {
    characterInPlay();
    needsFreeHand();
    const { value, boost, square } = GOALS[goal];
    recalculate(); // the characters' stats with their levels of now
    const board = boardText();

    const { CogOrder: order, CogMap: map } = gga;
    const shelfSize = workbench("CogSlots", 0, 0);
    const spots = [
        ...Array(BOARD).keys(),
        ...Array.from({ length: shelfSize }, (_, i) => SHELF + i).filter(
            (spot) => !String(order[spot]).startsWith("CogSm")
        ),
    ];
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
        const part = /^CogZA0[0-3]$/.test(name) ? Number(name.slice(-1)) + 1 : 0;
        return {
            value: Math.max(0, isExp ? (isCharacter(name) ? expOf(name) : 0) : num(stats[value])),
            // A part's own boosts are the complete cog's, or left over from when it was.
            boost: part ? 0 : Math.max(0, num(stats[boost])),
            part,
            spread: isExp ? Math.max(0, num(stats.d)) : 0,
            worth: name === "Blank" ? -1 : Math.max(...Object.keys(top).map((key) => num(stats[key]) / top[key])),
            reach: reach(stats.h),
        };
    });
    const makers = isExp ? order.slice(BOARD, SHELF).filter(isCharacter) : [];
    const makersExp = makers.reduce((sum, name) => sum + expOf(name), 0);
    const open = openSpots();
    const shelf = [...spots.keys()].slice(BOARD);
    const layout = yield* arrangeCells(cogs, open, shelf, { square, fixed: makersExp });
    if (boardText() !== board) return null;
    return [...layout.entries()].filter(([to, from]) => to !== from).map(([to, from]) => [spots[to], spots[from]]);
}

/**
 * Makes a search's moves, and takes them back when the game pays no more for them.
 *
 * @param {string} goal
 * @param {number[][]} moves - from searchCogs
 * @param {boolean} undo - false for the automation's: they leave nothing to undo, as it would put back a board from
 *   long ago, and end what there was
 * @returns {{ label: string, before: number, after: number }} the game's own rate, before and after
 */
export function placeCogs(goal, moves, undo) {
    const { label, rate } = GOALS[goal];
    recalculate(); // the characters may have levelled during the search
    const before = rate();
    if (moves.length) {
        moveCogs(moves);
        // The game rounds each character's EXP down, so a little gain can come out as none, or a loss.
        if (rate() <= before) moveCogs(reverse(moves));
        else last = undo ? { moves, board: boardNow(true) } : null;
    }
    return { label, before, after: rate() };
}

/** Arranges the cog board for a goal at once, with an Undo: the player waits for the answer. */
export function arrangeCogs(goal) {
    const search = searchCogs(goal);
    let step;
    do step = search.next();
    while (!step.done);
    return placeCogs(goal, step.value, true);
}

function changedSince() {
    const now = boardNow(true);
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
