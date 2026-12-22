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

export const [SEED, GROWN, CROP, KEEP, VINE, OVER, TIME] = [0, 1, 2, 3, 4, 5, 6];

// The game stops counting an overgrown plant's crops at a billion, which 30 doublings reach.
export const MOST_TIMES = 1e9;
const MOST_OVER = 30;
/** An overgrowth as the game counts it: every one doubles the crops. */
export const timesOf = (over) => Math.min(MOST_TIMES, 2 ** over);
/** How many overgrowths give (about) `times` the crops. */
export const overOf = (times) => Math.max(0, Math.min(MOST_OVER, Math.round(Math.log2(Math.max(1, times)))));

/**
 * How much each seed's plant has to grow, by its number, from what the game says for the plots (`reqs`, its "GrowthReq":
 * the farming cheats change that, and the Medal seed's goes by the farm's speed now, `rate`). A seed no plot has goes by
 * the game's own rule, changed as much as a plot's is.
 */
export const needsOf = (plots, reqs, rate) => {
    const rule = (seed) => (seed === 6 ? 25200 * rate : 14400 * 1.5 ** seed);
    const said = plots
        .map((raw, p) => raw && { seed: toNum(toIndexedArray(raw)[SEED], -1), need: reqs[p] })
        .filter((plot) => plot && Number.isFinite(plot.need));
    const changed = said.length ? said[0].need / rule(said[0].seed) : 1;
    return (seed) => said.find((plot) => plot.seed === seed)?.need ?? rule(seed) * changed;
};

/** The plot as the page shows it, from the game's row (null: not the player's yet). */
export const readBed = (raw, { mega, seeds, needOf }) => {
    if (!raw) return null;
    const held = toIndexedArray(raw);
    const row = held.map((value) => toNum(value, 0));
    const base = { held, row, heldMega: mega ?? null };
    const seed = seeds[row[SEED]] ? row[SEED] : -1;
    if (seed < 0)
        return { ...base, seed, crop: null, stage: 0, part: 0, need: 0, vine: 0, over: 0, keep: false, mega: false };
    const need = needOf(seed);
    const part = need > 0 ? Math.min(1, Math.max(0, row[GROWN] / need)) : 1;
    const ripe = part >= 1;
    return {
        ...base,
        seed,
        crop: Math.min(seeds[seed].last, seeds[seed].first + row[CROP]),
        stage: Math.floor(part * RIPE),
        part,
        need,
        vine: ripe ? row[VINE] : 0,
        over: ripe ? row[OVER] : 0,
        keep: row[KEEP] === 1,
        mega: ripe && Number(mega) === 1,
    };
};

// ---- What each change makes of a plot: { [field]: value }, and `mega` where it's about that too -------------------

/** Another crop, as far grown as the plant that stands there; its seconds ripe count for as much with its own seed. */
export const withCrop = (bed, { id, seed }, { seeds, needOf }) => {
    const crop = { [CROP]: id - seeds[seed].first };
    if (seed === bed.seed) return crop;
    const need = needOf(seed);
    return {
        ...crop,
        [SEED]: seed,
        [GROWN]: bed.part >= 1 ? Math.ceil(need) : bed.part * need,
        [TIME]: bed.need > 0 ? (bed.row[TIME] / bed.need) * need : 0,
    };
};

/**
 * The plant at one of its six pictures. Ripe, it gets the `vine` crops the game hangs on it, or keeps the ones it has
 * with their overgrowths (`lost`: what a step back took off: { over, mega }).
 */
export const withStage = (bed, stage, { vine = 0, lost = {} } = {}) => {
    if (stage === RIPE)
        return {
            [GROWN]: Math.max(bed.row[GROWN], Math.ceil(bed.need)),
            [VINE]: bed.row[VINE] || vine,
            [OVER]: lost.over ?? bed.row[OVER],
            [TIME]: bed.row[TIME],
            mega: lost.mega ? 1 : bed.heldMega,
        };
    // A second past the picture's start, so rounding can't show the one before.
    return { [GROWN]: stage && (stage / RIPE) * bed.need + 1, [VINE]: 0, [OVER]: 0, [TIME]: 0, mega: 0 };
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

// The two clocks (growth, seconds ripe) run on by themselves.
const CLOCKS = [GROWN, TIME];

/**
 * The writes that make plot `p` so, only while the game still holds the plant they were worked out from (a harvest in
 * between refuses all of them), and its Undo only while it still holds what they made: what `next` leaves as it is, and
 * the seed and the crops on it, are written as they are to be checked too. Nothing to write when nothing changes.
 */
export const writesOf = (p, bed, next) => {
    const { mega, ...fields } = next;
    const now = (field) => bed.held[field] ?? null;
    const changes = Object.entries(fields).some(([field, value]) => now(field) !== value);
    if (!changes && (mega === undefined || mega === bed.heldMega)) return [];
    const writes = Object.entries({ [SEED]: now(SEED), [VINE]: now(VINE), ...fields }).map(([field, value]) => ({
        path: `FarmPlot[${p}][${field}]`,
        value,
        together: true,
        ...(CLOCKS.includes(Number(field)) ? { runs: true } : { expect: now(field) }),
    }));
    // A game from before megacrops has no list of them.
    if (mega !== undefined && bed.heldMega !== null)
        writes.push({ path: `Research[10][${p}]`, value: mega, expect: bed.heldMega, together: true });
    return writes;
};
