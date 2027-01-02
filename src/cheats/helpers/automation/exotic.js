/**
 * The Exotic Market's part of the Farming automation: buys the marked upgrades (cheatConfig.automation.farmingExotic,
 * { id: MarketExoticInfo row, on, stopAt }), each up to its level goal.
 *
 * The market offers 8 of its upgrades a week, rolled from the week's number, and allows ExoticPurchasesAllowed buys a
 * week (OptionsListAccount[416] counts them, [481] is the week they are of). A buy adds ExoticLVQTY(crops, row) levels to
 * FarmUpg[20 + row], more with more of the upgrade's own crop (by its logarithm). The first PCTofExoticPurchasesFREE% of
 * the week's buys leave the crop; each one after takes all of it. FREEXOTIC (bonus 39, 50% at most) is the chance that a
 * buy isn't counted.
 *
 * - Of the marked upgrades on offer, the one with the smallest share of its goal goes first, so they rise together. One
 *   without a goal comes after all with one, the lowest level first.
 * - Ten times the crop adds the same levels to a buy whatever there was, so the week's time is shared out evenly over
 *   the buys left (plan): the farmer grows one marked upgrade's crop at a time on every plot, how fast is measured, and
 *   the buy comes once its crop holds its share of the time's growth. The free buys use one crop many times over:
 *   each upgrade's come once its crop is there. Cap each stockpile at an hour of
 *   production so short sessions make progress without counting on the player being online near reset.
 * - An hour before the week ends everything left is bought: buys left over are lost.
 * - With the week's buys spent (or nothing marked left to buy) it grows the crops of the marked upgrades that next week
 *   offers, by the same plan, so that week starts with them.
 * - One buy a tick, as its button's click does (ActorEvents_623 _event_5), but on any map. The game starts the market's
 *   new week only in the World 6 town, so it is started here the same way when it is due.
 */

import { logDone } from "../../core/automations.js";
import { cList, events, gameContext, gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { inMap } from "./engine.js";

const WEEK = 604800;
const LAST = 3600; // s before the week's end when the buys left are made with what is there
const MEASURED = 120; // s a crop has to be grown before its speed counts
const STOCK = 3600; // seconds of production per stockpile, including a crop shared by free buys
// A crop counts as out of reach once the plots have tried for STALLED seconds online and MISSES harvests each (a slow farm
// takes long for one), or for GIVEN_UP seconds. Plots that are on it aren't trying: they may hold it for its overgrowth.
const STALLED = 900;
const MISSES = 20;
const GIVEN_UP = 21600;
const SLOTS = 8;
const UPGRADES = 60; // rows of MarketExoticInfo the game rolls from
const FIRST = 20; // FarmUpg index of row 0
const BUYS = 416; // OptionsListAccount index: this week's buys
const BUYS_WEEK = 481; // OptionsListAccount index: the week they are of
const SAVE_BUY = 39; // MarketExoticInfo row of FREEXOTIC

const farm = (what, a = 0, b = 0) => Number(events(579)._customBlock_FarmingStuffs(what, a, b));
const menu = () => gga.PixelHelperActor[24].behaviors.getBehavior("ActorEvents_623");
const now = () => Number(gga.TimeAway.h.GlobalTime);
const thisWeek = () => Math.floor(now() / WEEK);

const isOpen = () => Number(events(579)._customBlock_Spelunk("DoWeHaveLoreN1", 3, 0)) !== 0;
export const levelOf = (row) => Number(gga.FarmUpg[FIRST + row]) || 0;
const cropOf = (row) => cList.MarketExoticInfo[row][2];
const cropsOf = (row) => Number(gga.FarmCrop.h[cropOf(row)]) || 0;
const nameOf = (row) => cList.MarketExoticInfo[row][0];
const isReal = (row) => nameOf(row) !== "NAME_MAGNI"; // the game's placeholder for upgrades to come

/** An upgrade's saved pick, { id, on, stopAt }, or undefined. */
export const pickOf = (row) => cheatConfig.automation.farmingExotic.find(({ id }) => Number(id) === row);

/** The rows on offer in a week, as the game rolls them: a slot that repeats one rolls again, 1000 on. */
export function offersOf(week) {
    const rows = [];
    for (let slot = 0; slot < SLOTS; slot++) {
        let row;
        let more = 0;
        do {
            const roll = new gameContext.Rand(Math.round(100 * week + slot + more)).rand();
            row = Math.floor(Math.max(0, Math.min(UPGRADES - 1, UPGRADES * roll)));
            more += 1000;
        } while (rows.includes(row));
        rows.push(row);
    }
    return rows;
}

const MOST_WEEKS = 520; // looked ahead at most; the longest wait seen was 61
let ahead = { week: -1, weeks: new Map() }; // the week it was worked out in, and each row's weeks until it is back

/** In how many weeks an upgrade is next on offer, not counting this one; null when not within MOST_WEEKS. */
export function weeksUntil(row) {
    const week = thisWeek();
    if (ahead.week !== week) {
        const weeks = new Map();
        for (let i = 1; i <= MOST_WEEKS && weeks.size < UPGRADES; i++)
            for (const next of offersOf(week + i)) if (!weeks.has(next)) weeks.set(next, i);
        ahead = { week, weeks };
    }
    return ahead.weeks.get(row) ?? null;
}

const buysUsed = () => (Number(gga.OptionsListAccount[BUYS_WEEK]) === thisWeek() ? gga.OptionsListAccount[BUYS] : 0);

/** The market's new week, as the game starts it in the World 6 town. */
function startWeek() {
    if (Number(gga.OptionsListAccount[BUYS_WEEK]) === thisWeek()) return;
    gga.OptionsListAccount[BUYS_WEEK] = thisWeek();
    gga.OptionsListAccount[BUYS] = 0;
    menu()._GenINFO[181] = offersOf(thisWeek());
}

const goalOf = (row) => pickOf(row).stopAt ?? Infinity;
const retryAt = new Map();
const canGrow = (row, farmer) => !(retryAt.get(row) > now()) && farmer.canGrow(Number(cropOf(row)));
const payable = (row) => cropsOf(row) > 1 && farm("ExoticLVQTY", cropsOf(row), row) > 0;
/** The marked upgrades a week offers below their goal, with a crop to buy them with. */
const wanted = (farmer, week) =>
    offersOf(week).filter(
        (row) => isReal(row) && pickOf(row)?.on && levelOf(row) < goalOf(row) && (payable(row) || canGrow(row, farmer))
    );

/** The next upgrade to buy at these levels: the smallest share of its goal, then the lowest without one. */
function nextOf(rows, levels) {
    const share = (row) => (goalOf(row) === Infinity ? Infinity : levels.get(row) / goalOf(row));
    return rows
        .filter((row) => levels.get(row) < goalOf(row))
        .sort((a, b) => (share(a) === share(b) ? levels.get(a) - levels.get(b) : share(a) - share(b)))[0];
}

let focus = null; // the row whose crop the farmer grows now
let forNextWeek = false; // whether that is for next week
const grown = new Map(); // each crop's { seconds, amount } grown on the farmer's plots, for its speed
let last = 0; // when the last tick was
let idle = 0; // seconds the plots have tried to reach it
let missed = 0; // harvests of other crops since then

/** The crop the farmer grows on every plot for the next buy, or null. */
export const exoticCrop = () => (focus === null ? null : Number(cropOf(focus)));
/**
 * The crops of the marked upgrades on offer: a buy that took one isn't made up for by the GMO goal while more buys
 * wait. Once it grows for next week, it is.
 */
export const exoticCrops = () =>
    (forNextWeek ? [] : offersOf(thisWeek())).flatMap((row) =>
        pickOf(row)?.on && levelOf(row) < goalOf(row) ? [Number(cropOf(row))] : []
    );
export function forgetExotic() {
    focus = null;
    last = idle = missed = 0;
    grown.clear();
    retryAt.clear();
}
/** The farmer harvested so many of a crop. */
export function exoticGrew(crop, amount) {
    if (crop !== exoticCrop()) missed++;
    else if (amount > 0) idle = missed = 0;
    const its = grown.get(crop);
    if (its) its.amount += amount;
}

const speedOf = (row) => {
    const its = grown.get(Number(cropOf(row)));
    return its && its.seconds >= MEASURED && its.amount > 0 ? its.amount / its.seconds : 0;
};
/** How many seconds of growing an upgrade's crop is worth. */
const worthOf = (row) => (speedOf(row) ? cropsOf(row) / speedOf(row) : 0);

/**
 * The buys left this week as they are likely to go: `needs` lists each upgrade with a crop to grow
 * now: how many buys that crop is for and the seconds of growing it should be worth by then. A crop that is worth more
 * already leaves its time to the others.
 */
function plan(farmer, next = false) {
    const rows = wanted(farmer, thisWeek() + next);
    const allowed = farm("ExoticPurchasesAllowed");
    const used = next ? 0 : Number(buysUsed());
    const free = Math.max(0, Math.ceil((allowed * farm("PCTofExoticPurchasesFREE")) / 100 - 1e-9) - used);
    const likely = (buys) => Math.round(buys / (1 - saveChance())); // some aren't counted
    const levels = new Map(rows.map((row) => [row, levelOf(row)]));
    const order = [];
    while (order.length < likely(allowed - used)) {
        const row = nextOf(rows, levels);
        if (row === undefined) break;
        order.push(row);
        levels.set(row, levels.get(row) + farm("ExoticLVQTY", Math.max(1e6, cropsOf(row)), row));
    }
    const firsts = order.slice(0, likely(Math.min(free, allowed - used)));
    const paid = order.slice(firsts.length);
    const isFree = firsts.length > 0;
    const needs = [...new Set(isFree ? firsts : paid)].map((row) => ({
        row,
        // The first buy that takes the crop has what the free ones left.
        buys: isFree ? firsts.filter((one) => one === row).length + (paid.includes(row) ? 1 : 0) : 1,
    }));
    const later = paid.length - needs.filter(({ row }) => paid.includes(row)).length;
    const time = Math.max(0, WEEK - (now() % WEEK) - LAST + (next ? WEEK : 0));
    let short = needs;
    let each = 0; // seconds of growing for each buy
    for (;;) {
        const buys = later + short.reduce((sum, need) => sum + need.buys, 0);
        each = buys ? (time + short.reduce((sum, { row }) => sum + worthOf(row), 0)) / buys : 0;
        const still = short.filter((need) => worthOf(need.row) < need.buys * each);
        if (still.length === short.length) break;
        short = still;
    }
    for (const need of needs) {
        need.wait = Math.max(0, Math.min(STOCK, need.buys * each) - worthOf(need.row));
        // What can't be grown at all is bought with what there is; what only takes too long waits for its next try.
        need.ready =
            !farmer.canGrow(Number(cropOf(need.row))) ||
            (speedOf(need.row) > 0 && need.wait === 0 && payable(need.row));
    }
    return { isFree, needs };
}

/** The upgrade to buy now, if any; else `focus` is the one to grow for. */
function choose(farmer) {
    const rows = wanted(farmer, thisWeek());
    forNextWeek = buysUsed() >= farm("ExoticPurchasesAllowed") || !rows.length;
    // At reset rank only upgrades that pay out, even if the preferred crop is still growing.
    if (!forNextWeek && WEEK - (now() % WEEK) <= LAST) {
        const row = nextOf(rows.filter(payable), new Map(rows.map((id) => [id, levelOf(id)])));
        if (row !== undefined) {
            focus = null;
            idle = missed = 0;
            return row;
        }
    }
    const { needs } = plan(farmer, forNextWeek);
    const growing = needs.filter((need) => !need.ready && canGrow(need.row, farmer));
    // It stays on a crop until that is ready: the plots take minutes to climb to another.
    if (!growing.some(({ row }) => row === focus)) {
        focus = growing[0]?.row ?? null;
        idle = missed = 0;
    }
    if (forNextWeek) return undefined;
    return needs.find(({ ready, row }) => ready && payable(row))?.row;
}

const saveChance = () => Math.min(0.5, farm("ExoticBonusQTY", SAVE_BUY) / 100);

function buy(row, farmer) {
    farmer.gather(Number(cropOf(row))); // what is on its plots counts too
    const allowed = farm("ExoticPurchasesAllowed");
    const levels = farm("ExoticLVQTY", cropsOf(row), row);
    if (!(levels > 0) || !Number.isFinite(levels)) throw new Error(`The game gave no levels for ${nameOf(row)}`);
    const options = gga.OptionsListAccount;
    gga.FarmUpg[FIRST + row] = levelOf(row) + levels;
    if (options[BUYS] / allowed >= farm("PCTofExoticPurchasesFREE") / 100) gga.FarmCrop.h[cropOf(row)] = 0;
    if (Math.random() >= saveChance()) options[BUYS] = Math.round(Number(options[BUYS]) + 1);
    farm("ExoticBonusQTY", -1); // the game works its exotic bonuses out again
    logDone("Bought", nameOf(row), { to: levelOf(row), many: "Exotic Market upgrades" });
}

/** Whether an upgrade is marked and the market open; it starts the week when due. */
function isOn() {
    if (!cheatConfig.automation.farmingExotic.some(({ on }) => on)) return false;
    if (!inMap() || !(now() > 0) || !isOpen()) return false;
    startWeek();
    return true;
}

/**
 * Buys the next marked upgrade once its crop is worth it. The farmer says what it canGrow(crop), whether most of its
 * plots are on(crop), and can gather(crop): harvest it from the plots that are ready.
 */
export function buyExotic(farmer) {
    const passed = Math.max(0, Math.min(60, now() - last)); // not the time the game was away
    last = now();
    if (!isOn()) return forgetExotic();
    const crop = exoticCrop();
    if (crop !== null) {
        if (farmer.on(crop)) {
            idle = missed = 0;
            if (!grown.has(crop)) grown.set(crop, { seconds: 0, amount: 0 });
            else grown.get(crop).seconds += passed;
        } else idle += passed;
        // The next try comes after four times as long.
        if ((idle >= STALLED && missed >= MISSES * farmer.plots()) || idle >= GIVEN_UP)
            retryAt.set(focus, now() + 4 * idle);
    }
    const row = choose(farmer);
    if (row === undefined) return;
    buy(row, farmer);
    choose(farmer); // what to grow next
}

/** The buy it grows a crop for: { id, crops, levels it would give now, wait: s until it is due }, or null. */
function readNext(farmer) {
    if (focus === null || !isOn()) return null;
    const need = plan(farmer, forNextWeek).needs.find(({ row }) => row === focus);
    if (!need) return null;
    const { row, wait } = need;
    return {
        id: row,
        nextWeek: forNextWeek,
        crop: exoticCrop(),
        levels: farm("ExoticLVQTY", Math.max(1, cropsOf(row)), row),
        wait: speedOf(row) ? wait : null,
    };
}

/** The bonus as the market writes it: { is the bonus, } its multiplier, $ rounded up. */
function bonusText(row) {
    const bonus = farm("ExoticBonusQTY", row);
    return String(cList.MarketExoticInfo[row][1])
        .replace("{", Math.round(100 * bonus) / 100)
        .replace("}", Math.round(100 * (1 + bonus / 100)) / 100)
        .replace("$", Math.ceil(bonus));
}

/** What Automation › Farming's Exotic Market tab shows, or null before the market opens. */
export function readExotic(farmer) {
    if (!(now() > 0) || !isOpen()) return null;
    const offers = offersOf(thisWeek());
    return {
        used: Number(buysUsed()),
        allowed: farm("ExoticPurchasesAllowed"),
        next: readNext(farmer),
        weekStart: thisWeek() * WEEK * 1000,
        upgrades: cList.MarketExoticInfo.flatMap((_, row) =>
            row < UPGRADES && isReal(row)
                ? [
                      {
                          id: row,
                          name: nameOf(row),
                          bonus: bonusText(row),
                          crop: Number(cropOf(row)),
                          crops: cropsOf(row),
                          level: levelOf(row),
                          offered: offers.includes(row),
                          weeks: weeksUntil(row),
                      },
                  ]
                : []
        ),
    };
}
