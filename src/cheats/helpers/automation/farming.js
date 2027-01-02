/**
 * Farming: grows every crop up to the top GMO goal bought, so each GMO upgrade counts every crop, then grows the crop
 * picked for after on every plot. It also buys the Exotic Market upgrades marked for it (exotic.js): while one waits for
 * its crop, that crop takes the place of the one picked for after, and is harvested for the most crops.
 *
 * The Market's GMO upgrades each count the crops you have at least so many of: EVOLUTION 200, SPEED 1,000, EXP 2,500,
 * VALUE 10,000 and SUPER 100,000 (MarketInfo; the count is ActorEvents_623's "h", FarmUpg[11|12|14|16|17] > 0 is
 * bought). Trading crops for beans empties every crop, so they all need growing again. The goal is the top threshold
 * of the GMO upgrades bought; a crop below it is a target.
 *
 * A plot (FarmPlot[i]: seed, growth, step, locked, crops on the vine, overgrowth, overgrowth growth) grows crop
 * SeedInfo[seed][2] + step. Each time it is grown its step goes up by one at the evolution chance (NextCropChance)
 * unless it is locked, so a seed's crops come one after another. The chance shrinks with each step (× SeedInfo[seed][6]
 * per step), and a Medal plot takes 7 hours to grow whatever speeds it, so:
 * - Medal crops grow on one column of plots only (the farm is 9 plots wide; medalColumn says which), and
 *   only up to the first Medal crop whose evolution chance is at most 0.1% (MEDAL_STOP), or the last one. Those are
 *   its targets, the ones not found yet too. With cheatConfig.automation.farmingInstagrow on, it spends an Instagrow
 *   (FarmUpg[19]) on the column each second while it climbs: as the Instagrow tool's click does, one waters the whole
 *   column when talent 205 says so (getbonus2(1, 205, -1) > 1.01, as the game checks), or else one plot.
 * - Other seeds: targets are the crops found and below the goal (no GMO counts a crop not found).
 * Per plot, outside the Medal column:
 * - with a target at or ahead of its crop in its seed: a ready plot is harvested as its click does, then locked while
 *   its crop is still below the goal, so the next growth is the same crop, or unlocked to go on. A growing plot is
 *   locked on a target and unlocked otherwise.
 * - otherwise: planted with the seed with targets and the fewest plots on it.
 * - with no seed left to grow: it grows cheatConfig.automation.farmingFinalCrop (the last Glassy crop by default),
 *   climbing to it and locking it there. With cheatConfig.automation.farmingBeanHarvest on (the default) it harvests
 *   such a plot at the overgrowth that grows the most crops a second (beanHarvestDue), for the bean trade, which
 *   weighs a crop by its seed and step: harvests of a top crop are worth far more beans than one of every other crop.
 *   None (null) or a negative crop leaves the plots.
 * Planting or harvesting starts the plot's overgrowth again, so it leaves the plots in cheatConfig.automation.
 * farmingSkipPlots (by plot number, from 1) as they are.
 *
 * The farm is the account's, but the evolution chance and the seeds a player may pick go by the character in play. So
 * that switching to another character doesn't replant what the farmer grew: seeds go by the account's best farming level
 * (the seed picked stays picked for every character in the game, too), and only the characters with that level end a
 * Medal climb. The others go on with it (growMedal).
 *
 * Harvest and plant are what the plot's click does (ActorEvents_623 _event_5), without the menu: the crops, then "j"
 * + plot (its farming exp and land rank), the plot reset, "a" + plot (its picture, only in the World 6 town, where the
 * game shows the farm: anywhere else it would lie over the map) and Research[10][plot] = 0. Its "c"
 * is only falling leaves, left out. "h" counts the GMO crops again after a harvest. An Instagrow is the same click with
 * the Instagrow tool: growth (or overgrowth, on a grown plot) + 10 + GrowthReq, then "g" grows the farm for a second.
 */

import { logDone } from "../../core/automations.js";
import { events, gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { comma, inMap, notate } from "./engine.js";
import { buyExotic, exoticCrop, exoticCrops, exoticGrew, forgetExotic, readExotic } from "./exotic.js";

/** The GMO upgrades: FarmUpg index (2 + MarketInfo row) and the crops it asks for. */
const GMO = [
    { name: "EVOLUTION", upgrade: 11, need: 200 },
    { name: "SPEED", upgrade: 12, need: 1000 },
    { name: "EXP", upgrade: 14, need: 2500 },
    { name: "VALUE", upgrade: 16, need: 10000 },
    { name: "SUPER", upgrade: 17, need: 100000 },
];

const MEDAL = 6; // SeedInfo row of the Medal seed, only planted with MedalSeedsAvailable
const MEDAL_STOP = 0.001; // the Medal column climbs up to the first crop with at most this evolution chance
const FARMING = 16; // Lv0 index of the farming level
const HIDE_RANKS = 306; // OptionsListAccount index: 1 hides the land rank badges, the Land Rank menu's own switch
const TOWN = 250; // the World 6 town (vSpiritaTown), the one map whose scene shows the farm
const WIDTH = 9; // plots in a farm row: plot i is in column i % 9
const INSTAGROWS = 19; // FarmUpg index of the Instagrows left
const OG_CAP = 1e9; // the most overgrowth multiplies a plot's crops (OGmulti: min(1e9, 2^overgrowths))
const OG_ODDS = 0.4; // each overgrowth's chance a growth: 0.4^(overgrowths + 1) × the bonuses (NextOGchance)

let harvests = 0;
let plants = 0;
let instagrows = 0;
// The plots this automation locked to grow a target, unlocked again when it stops. A plot locked on the crop for after
// stays locked: that's where it is meant to stay.
const locked = new Set();
let account = ""; // whose plots `locked` is about: the automation stays on when the player opens another account

const farm = (what, a = 0, b = 0) => events(579)._customBlock_FarmingStuffs(what, a, b);
const menu = () => gga.PixelHelperActor[24].behaviors.getBehavior("ActorEvents_623");
const seeds = () => gga.CustomLists.h.SeedInfo;
const crops = () => gga.FarmCrop.h;
const instagrowOn = () => cheatConfig.automation.farmingInstagrow === true;
const beanHarvest = () => cheatConfig.automation.farmingBeanHarvest !== false;
/** The crop for after, or -1 to leave the plots (none, or a negative number); first the one an Exotic Market buy needs. */
const finalCrop = () => {
    if (exoticCrop() !== null) return exoticCrop();
    const crop = cheatConfig.automation.farmingFinalCrop;
    return crop === null || crop === undefined || crop === "" || Number(crop) < 0 ? -1 : Math.round(Number(crop));
};

/** The top GMO threshold bought, or 0 with no GMO upgrade. */
const goal = (upgrades = gga.FarmUpg) =>
    GMO.reduce((top, gmo) => (Number(upgrades[gmo.upgrade]) > 0 ? Math.max(top, gmo.need) : top), 0);

const first = (seed) => Number(seeds()[seed][2]);
const last = (seed) => Number(seeds()[seed][3]);
const seedOf = (crop) => seeds().findIndex((_, seed) => first(seed) <= crop && crop <= last(seed));
const has = (crop) => crops()[crop] !== undefined && crops()[crop] !== null;

/** The account's best farming level. The character in play has its own live in Lv0, not in its PlayerDATABASE. */
const farmingLevel = () =>
    Math.max(
        Number(gga.Lv0[FARMING]),
        ...Object.values(gga.PlayerDATABASE.h).map((player) => Number(player.h.Lv0?.[FARMING]) || 0)
    );
/** Whether the character in play is the account's farmer (or as good), whose evolution chance the Medal column goes by. */
const isFarmer = () => Number(gga.Lv0[FARMING]) >= farmingLevel();

/** Seeds the account can grow: by farming level, and the Medal seed once it is available. */
const plantable = (seed) =>
    seed === MEDAL ? farm("MedalSeedsAvailable") >= 1 : farmingLevel() >= Number(seeds()[seed][4]);

/**
 * The top Medal crop the column climbs to: the first whose evolution chance is at most MEDAL_STOP, or the last. The
 * game's chance for a plot at step s is its chance at step 0 × NextCropChanceDENOM(SeedInfo[6][6])^s, so one reading
 * a plot gives them all. It counts the plot's own land rank, so each plot of the column is read, as a Medal plot at step
 * 0 for the length of the call, and the best one counts.
 */
function medalTop() {
    const list = gga.FarmPlot;
    let chance = 0;
    for (const i of medalColumn()) {
        const plot = list[i];
        list[i] = [MEDAL, 0, 0, 0, 0, 0, 0];
        try {
            chance = Math.max(chance, Number(farm("NextCropChance", i)));
        } finally {
            list[i] = plot;
        }
    }
    const shrink = Number(farm("NextCropChanceDENOM", Number(seeds()[MEDAL][6])));
    for (let crop = first(MEDAL); crop < last(MEDAL); crop++, chance *= shrink) if (chance <= MEDAL_STOP) return crop;
    return last(MEDAL);
}

/** The crops to grow, by seed: seed → sorted crop ids. `medal` is medalTop(), once a tick: it is slow to work out. */
function targets(need = goal(), medal = plantable(MEDAL) ? medalTop() : -1) {
    const bySeed = new Map();
    if (!need) return bySeed;
    const later = exoticCrop() === null ? [] : exoticCrops();
    seeds().forEach((_, seed) => {
        if (!plantable(seed)) return;
        const top = seed === MEDAL ? medal : last(seed);
        const ids = [];
        for (let id = first(seed); id <= top; id++) {
            if (later.includes(id)) continue;
            if (has(id) ? Number(crops()[id]) < need : seed === MEDAL) ids.push(id);
        }
        if (ids.length) bySeed.set(seed, ids);
    });
    return bySeed;
}

/** The plots it uses, by index: all but the ones in farmingSkipPlots (plot numbers, from 1). */
const usedPlots = () => {
    const skipped = new Set([cheatConfig.automation.farmingSkipPlots ?? []].flat().map(Number));
    return gga.FarmPlot.map((_, i) => i).filter((i) => !skipped.has(i + 1));
};
const cropOf = (i) => first(gga.FarmPlot[i][0]) + Number(gga.FarmPlot[i][2]);
const ripe = (i) => Number(gga.FarmPlot[i][1]) >= farm("GrowthReq", i);
/** Ripe with its crops on the vine: the game puts them there the next time the farm grows, every 15 seconds. */
const ready = (i) => Number(gga.FarmPlot[i][4]) > 0 && ripe(i);
const ahead = (wanted, seed, crop) => (wanted.get(seed) ?? []).some((id) => id > crop);
const isTarget = (wanted, seed, crop) => (wanted.get(seed) ?? []).includes(crop);
const working = (wanted, i) => {
    const seed = Number(gga.FarmPlot[i][0]);
    if (seed < 0) return false;
    const crop = cropOf(i);
    return isTarget(wanted, seed, crop) || ahead(wanted, seed, crop);
};

/**
 * The Medal column: the plots it uses in the column where the most already grow Medal crops, so leaving a plot out
 * doesn't move a climb, then with the most plots, the rightmost on a tie.
 */
const medalColumn = () => {
    const used = usedPlots();
    const worth = (plots) => plots.filter((i) => Number(gga.FarmPlot[i][0]) === MEDAL).length * WIDTH + plots.length;
    let best = [];
    for (let column = 0; column < WIDTH; column++) {
        const here = used.filter((i) => i % WIDTH === column);
        if (worth(here) >= worth(best)) best = here;
    }
    return best;
};

function trigger(text) {
    const actor = menu();
    const before = actor._TRIGGEREDtext;
    try {
        actor._TRIGGEREDtext = text;
        actor._customEvent_FarmingStuff();
    } finally {
        actor._TRIGGEREDtext = before;
    }
}

/** Draws a plot again after its crop changed. The town draws the whole farm itself when a character enters it. */
function redraw(i) {
    if (gga.CurrentMap === TOWN) trigger(`a${i}`);
}

/**
 * The harvest's farming exp and land rank. A plot that ranks up also draws every rank badge ("st"), over whatever map is
 * open, and fails when the Land Rank menu hasn't made them yet, which left the plot unharvested with its crops taken. So
 * the badges are off for the call; that menu draws them each time it opens.
 */
function gainExp(i) {
    const options = gga.OptionsListAccount;
    const before = options[HIDE_RANKS];
    options[HIDE_RANKS] = 1;
    try {
        trigger(`j${i}`);
    } finally {
        options[HIDE_RANKS] = before;
    }
}

/** Forgets the plots of another account: the locks there are the player's. */
function ownLocks() {
    const now = String(gga.GetPlayersUsernames);
    if (now !== account) locked.clear();
    account = now;
}

function lock(i, on) {
    const plot = gga.FarmPlot[i];
    if (!on) locked.delete(i);
    else if (Number(plot[3]) !== 1) locked.add(i); // one the player locked stays locked when it stops
    plot[3] = on ? 1 : 0;
}

function harvest(i) {
    const plot = gga.FarmPlot[i];
    const crop = farm("CropType", i);
    const map = crops();
    const total = Number(map[crop] ?? 0) + Number(plot[4]) * farm("OGmulti", i) * farm("CropsBonusValue", i);
    if (!Number.isFinite(total)) throw new Error(`The game gave no amount for plot ${i + 1}'s crops`);
    exoticGrew(crop, total - Number(map[crop] ?? 0));
    map[crop] = total;
    // The crops are in: the plot is reset even if the exp throws, or the next tick would harvest them again.
    try {
        gainExp(i);
    } finally {
        plot[1] = 0;
        plot[4] = 0;
        plot[5] = 0;
        plot[6] = 0;
        gga.Research[10][i] = 0;
        harvests++;
    }
    redraw(i);
}

/** Plants a seed, after harvesting what is there. A ripe plot whose crops aren't on the vine yet waits for them. */
function plant(i, seed) {
    if (ready(i)) harvest(i);
    const plot = gga.FarmPlot[i];
    if (Number(plot[0]) >= 0 && ripe(i)) return;
    plot[0] = seed;
    plot[1] = 0;
    plot[2] = 0;
    plot[4] = 0;
    plot[5] = 0;
    plot[6] = 0;
    lock(i, false);
    gga.Research[10][i] = 0;
    plants++;
    redraw(i);
}

/** The seed with targets and the fewest plots still heading for one (the cheapest seed on a tie), or null. */
function pickSeed(wanted, skip) {
    let best = null;
    let fewest = Infinity;
    for (const seed of [...wanted.keys()].sort((a, b) => a - b)) {
        const count = usedPlots().filter(
            (i) => i !== skip && Number(gga.FarmPlot[i][0]) === seed && working(wanted, i)
        ).length;
        if (count < fewest) [best, fewest] = [seed, count];
    }
    return best;
}

/** A plot growing toward a target: harvested when ready, locked on a target while it is below the goal. */
function grow(i, wanted, medal) {
    if (ready(i)) {
        harvest(i);
        wanted = targets(goal(), medal);
    }
    lock(i, isTarget(wanted, Number(gga.FarmPlot[i][0]), cropOf(i)));
}

/**
 * A Medal plot while another character than the farmer plays: harvested as it ripens and locked on a crop below the goal,
 * but never planted with something else. Once its crop has the goal it waits, locked, or climbs on if it was climbing.
 */
function growMedal(i) {
    const crop = cropOf(i);
    const below = () => Number(crops()[crop] ?? 0) < goal();
    if (ready(i) && (below() || Number(gga.FarmPlot[i][3]) !== 1)) harvest(i);
    if (below()) lock(i, true);
}

/**
 * A plot with nothing left to grow: it climbs to the crop for after and stays there, locked. With farmingBeanHarvest
 * on it is harvested when beanHarvestDue says, for beans: the bean trade weighs each crop by its seed and step
 * (BeanTradeQTY), so harvests of a top crop outweigh a harvest of every other crop by far.
 */
function growFinal(i) {
    const crop = finalCrop();
    const seed = crop < 0 ? -1 : seedOf(crop);
    if (seed < 0 || !plantable(seed)) {
        if (locked.has(i)) lock(i, false); // a lock of the player's stays
        return;
    }
    const step = crop - first(seed);
    const plot = gga.FarmPlot[i];
    if (Number(plot[0]) !== seed || Number(plot[2]) > step) plant(i, seed);
    if (Number(plot[0]) !== seed) return;
    if (Number(plot[2]) === step) {
        plot[3] = 1;
        locked.delete(i);
        if ((beanHarvest() || crop === exoticCrop()) && ready(i) && beanHarvestDue(i)) harvest(i);
        return;
    }
    lock(i, false);
    if (ready(i)) harvest(i);
}

/**
 * Whether a grown plot gives the most crops a second if harvested now. Each overgrowth doubles its crops, but the
 * next one comes at 0.4 × the chance a growth of the last, so waiting pays only while the growths the next one is
 * expected to take (1 / its chance) are fewer than the growths since the harvest (one to grow, then the expected
 * growths of each overgrowth so far): past that, harvesting and growing again grows more. It harvests at the cap, too.
 */
function beanHarvestDue(i) {
    if (farm("OGmulti", i) >= OG_CAP) return true;
    const overgrowths = Number(gga.FarmPlot[i][5]);
    const bonus = farm("NextOGchance", i) / OG_ODDS ** (overgrowths + 1);
    const growths = (level) => 1 / Math.min(1, OG_ODDS ** (level + 1) * bonus);
    let since = 1;
    for (let level = 0; level < overgrowths; level++) since += growths(level);
    return growths(overgrowths) > since;
}

/** Instagrows on the Medal column's growing plots: one for the column with talent 205, or else one a plot. */
function instagrow(column, wanted) {
    const growing = column.filter((i) => Number(gga.FarmPlot[i][0]) === MEDAL && !ripe(i) && working(wanted, i));
    if (!growing.length) return;
    const wholeColumn = events(345)._customBlock_getbonus2(1, 205, -1) > 1.01;
    const water = (i) => {
        const plot = gga.FarmPlot[i];
        const req = farm("GrowthReq", i);
        if (Number(plot[1]) >= req) plot[6] = Number(plot[6]) + (10 + req);
        else plot[1] = Number(plot[1]) + (10 + req);
    };
    const actor = menu();
    for (const i of wholeColumn ? growing.slice(0, 1) : growing) {
        if (Number(gga.FarmUpg[INSTAGROWS]) < 1) break;
        gga.FarmUpg[INSTAGROWS] = Math.round(Number(gga.FarmUpg[INSTAGROWS]) - 1);
        water(i);
        if (wholeColumn)
            gga.FarmPlot.forEach((plot, f) => Number(plot[0]) !== -1 && f % WIDTH === i % WIDTH && water(f));
        instagrows++;
        // A second of growth for the farm, as the click's "g" does (it keeps the seconds already waiting).
        actor._GenINFO[69] = Math.max(1, Number(actor._GenINFO[69]) || 0);
        trigger("g");
    }
}

/** Why it can't farm now, or null. */
export function blocker() {
    if (!(Number(gga.Lv0?.[FARMING]) > 0) || !gga.FarmPlot?.length) return "Waiting for Farming";
    if (!inMap()) return "Waiting for a character to be in game";
    if (!goal()) return "Waiting for a GMO upgrade in the Market";
    if (!usedPlots().length) return "Every plot is left out";
    return null;
}

/** What the Exotic Market's buying asks of the farm (exotic.js). */
const farmer = {
    canGrow(crop) {
        const seed = seedOf(crop);
        return has(crop) && seed >= 0 && seed !== MEDAL && plantable(seed) && !blocker();
    },
    on(crop) {
        const used = usedPlots();
        return used.filter((i) => Number(gga.FarmPlot[i][0]) >= 0 && cropOf(i) === crop).length * 2 > used.length;
    },
    plots: () => usedPlots().length,
    gather: (crop) =>
        usedPlots().forEach((i) => Number(gga.FarmPlot[i][0]) >= 0 && cropOf(i) === crop && ready(i) && harvest(i)),
};

export function runFarming() {
    // Select the market crop before the first plot can be replanted for the normal final crop.
    try {
        buyExotic(farmer);
    } finally {
        farmAll();
    }
}

function farmAll() {
    ownLocks();
    // A plot left out since gets its lock back as it was, as all do when it stops.
    if (locked.size) {
        const used = usedPlots();
        for (const i of [...locked]) if (!used.includes(i)) lock(i, false);
    }
    if (blocker()) return;
    const before = { harvests, plants, instagrows };
    try {
        farmPlots();
    } finally {
        // What the game took, even when a later plot throws.
        if (harvests > before.harvests) logDone("Harvested", plural(harvests - before.harvests, "plot"));
        if (plants > before.plants) logDone("Planted", plural(plants - before.plants, "plot"));
        if (instagrows > before.instagrows) logDone("Used", plural(instagrows - before.instagrows, "Instagrow"));
    }
}

function farmPlots() {
    const medal = plantable(MEDAL) ? medalTop() : -1;
    const best = isFarmer();
    let wanted = targets(goal(), medal);
    const before = harvests;
    const column = wanted.has(MEDAL) ? medalColumn() : [];
    const others = () => new Map([...wanted].filter(([seed]) => seed !== MEDAL));
    const work = (i) => {
        // A bean trade sets a Medal plot's growth to 0 but leaves its crops on the vine, and the game grows only a plot
        // with none: it would never be ready again.
        const plot = gga.FarmPlot[i];
        if (Number(plot[4]) > 0 && !ripe(i)) plot[4] = 0;
        if (!best && Number(plot[0]) === MEDAL) growMedal(i);
        else if (column.includes(i)) {
            // Planted again, too, once it is past every Medal target: a bean trade empties the crops below it.
            const past = wanted.has(MEDAL) && !working(wanted, i);
            if (Number(gga.FarmPlot[i][0]) !== MEDAL || past) plant(i, MEDAL);
            grow(i, wanted, medal);
        } else if (working(others(), i)) grow(i, others(), medal);
        else {
            const pick = pickSeed(others(), i);
            if (pick === null) growFinal(i);
            else plant(i, pick);
        }
        wanted = targets(goal(), medal);
    };
    try {
        usedPlots().forEach(work);
    } finally {
        // The GMO count first: it raises the growth speed, and with it what a Medal plot needs to grow.
        if (harvests > before) trigger("h");
    }
    if (column.length && instagrowOn()) instagrow(column, wanted);
}

export const startFarming = () => {
    harvests = 0;
    plants = 0;
    instagrows = 0;
    locked.clear();
};

export const stopFarming = () => {
    forgetExotic();
    ownLocks();
    for (const i of locked) if (gga.FarmPlot?.[i]) gga.FarmPlot[i][3] = 0;
    locked.clear();
};

const plural = (n, one) => `${comma(n)} ${one}${n === 1 ? "" : "s"}`;

export function farmingStatus() {
    const reason = blocker();
    if (reason) return reason;
    const need = notate(goal());
    const below = [...targets().values()].reduce((sum, ids) => sum + ids.length, 0);
    const market = exoticCrop();
    if (market !== null && (!below || farmer.on(market))) return "Growing a crop for the next Exotic Market buy";
    if (below) return `Growing ${plural(below, "crop")} to ${need}${below === 1 ? "" : " each"}`;
    const done = `Every crop has ${need}`;
    const crop = finalCrop();
    const seed = crop < 0 ? -1 : seedOf(crop);
    if (seed < 0) return done;
    if (!plantable(seed))
        return `${done}. The picked crop needs ${seed === MEDAL ? "Medal seeds" : `Farming level ${seeds()[seed][4]}`}`;
    const used = usedPlots();
    const there = used.filter((i) => Number(gga.FarmPlot[i][0]) >= 0 && cropOf(i) === crop).length;
    return `${done}. ${there} of ${plural(used.length, "plot")} on the picked crop`;
}

/** What Automation › Farming shows: each plot with its crop and how far it has grown (0 to 1), and the Instagrows left. */
export const getAutomationFarming = () => ({
    instagrows: Number(gga.FarmUpg[INSTAGROWS]) || 0,
    level: farmingLevel(),
    medalSeeds: plantable(MEDAL),
    exotic: readExotic(farmer),
    plots: gga.FarmPlot.map((plot, i) => {
        const seed = Number(plot[0]);
        if (seed < 0) return { seed, crop: null, grown: 0 };
        return { seed, crop: cropOf(i), grown: Math.min(1, Number(plot[1]) / farm("GrowthReq", i)) };
    }),
});
