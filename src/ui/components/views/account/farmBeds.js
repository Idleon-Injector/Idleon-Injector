/**
 * One plot of the farm: what the game keeps for it, and the values each change on the Plots tab saves.
 *
 *   gga.FarmPlot[p] = [seed (-1: nothing planted), growth, crop (counted from its seed's first), keeps its crop (0/1),
 *                      crops on the vine, overgrowths, seconds ripe]
 *   gga.Research[10][p] = 1 while plot p's crop is a megacrop (one big one)
 *
 * A plant is ripe once its growth reaches _customBlock_FarmingStuffs("GrowthReq", p): the game itself then sets the
 * crops on the vine (0 until then) and starts rolling overgrowths. A list with fewer than 36 plots: the rest aren't the
 * player's yet. Each change below was tried in the running game (2026-12-22): it draws, harvests, evolves, saves and
 * comes back after a restart as the game's own.
 */
import { toIndexedArray } from "../../../utils/index.js";
import { toNum } from "./accountShared.js";

export const PLOT_COUNT = 36;
/** The last step of a plant's six pictures: ripe. */
export const RIPE = 5;

const [SEED, GROWN, CROP, KEEP, VINE, OVER, TIME] = [0, 1, 2, 3, 4, 5, 6];

// The game stops counting an overgrown plant's crops at a billion, which 30 doublings reach.
export const MOST_TIMES = 1e9;
const MOST_OVER = 30;
/** An overgrowth as the game counts it: every one doubles the crops. */
export const timesOf = (over) => Math.min(MOST_TIMES, 2 ** over);
/** How many overgrowths give (about) `times` the crops. */
export const overOf = (times) => Math.max(0, Math.min(MOST_OVER, Math.round(Math.log2(Math.max(1, times)))));

/** How much a seed's plant has to grow, as "GrowthReq" works it out; the Medal seed's goes by the farm's speed. */
const growthOf = (seed, speed) => (seed === 6 ? 25200 * speed : 14400 * 1.5 ** seed);

/** The plot as the page shows it, from the game's row (null: not the player's yet). */
export const readBed = (raw, { mega, seeds, speed }) => {
    if (!raw) return null;
    const held = toIndexedArray(raw);
    const row = held.map((value) => toNum(value, 0));
    const seed = seeds[row[SEED]] ? row[SEED] : -1;
    if (seed < 0) return { held, seed, crop: null, stage: 0, part: 0, vine: 0, over: 0, keep: false, mega: false };
    const part = Math.min(1, Math.max(0, row[GROWN] / growthOf(seed, speed)));
    const ripe = part >= 1;
    return {
        held,
        seed,
        crop: Math.min(seeds[seed].last, seeds[seed].first + row[CROP]),
        stage: Math.floor(part * RIPE),
        part,
        vine: ripe ? row[VINE] : 0,
        over: ripe ? row[OVER] : 0,
        keep: row[KEEP] === 1,
        mega: ripe && Number(mega) === 1,
    };
};

// ---- What each change makes of a plot: { [field]: value }, and `mega` when the megacrop goes ----------------------

/** Another crop, as far grown as the plant that stands there. */
export const withCrop = (bed, { id, seed }, { seeds, speed }) => ({
    [SEED]: seed,
    [CROP]: id - seeds[seed].first,
    [GROWN]: bed.part >= 1 ? Math.ceil(growthOf(seed, speed)) : bed.part * growthOf(seed, speed),
});

/** The plant at one of its six pictures. `vine`: how many crops the game hangs on it; `over`: its overgrowths. */
export const withStage = (bed, stage, { speed, vine = 0, over = 0 }) => {
    const whole = growthOf(bed.seed, speed);
    if (stage === RIPE) return { [GROWN]: Math.ceil(whole), [VINE]: vine, [OVER]: over };
    // A second past the picture's start, so rounding can't show the one before.
    return { [GROWN]: stage && (stage / RIPE) * whole + 1, [VINE]: 0, [OVER]: 0, [TIME]: 0, mega: 0 };
};

export const withOver = (over) => ({ [OVER]: over });
export const withKeep = (keep) => ({ [KEEP]: keep ? 1 : 0 });
/** Bare soil. */
export const cleared = () => ({
    [SEED]: -1,
    [GROWN]: 0,
    [CROP]: 0,
    [KEEP]: 0,
    [VINE]: 0,
    [OVER]: 0,
    [TIME]: 0,
    mega: 0,
});

/**
 * The writes that make plot `p` so: only what differs, and only while the game still holds the plant they were worked
 * out from (a harvest in between refuses all of them). The two clocks (growth, seconds ripe) run on meanwhile.
 */
export const writesOf = (p, bed, next) => {
    const at = (field) => `FarmPlot[${p}][${field}]`;
    const now = (field) => bed.held[field] ?? null;
    const { mega, ...fields } = next;
    const writes = Object.entries(fields)
        .filter(([field, value]) => now(field) !== value)
        .map(([field, value]) => ({
            path: at(field),
            value,
            together: true,
            ...(Number(field) !== GROWN && Number(field) !== TIME && { expect: now(field) }),
        }));
    if (mega === 0 && bed.mega) writes.push({ path: `Research[10][${p}]`, value: 0, expect: 1, together: true });
    if (!writes.length) return writes;
    for (const field of [SEED, VINE])
        if (!writes.some(({ path }) => path === at(field)))
            writes.push({ path: at(field), value: now(field), expect: now(field), together: true });
    return writes;
};
