/**
 * Clickers: Orion the owl (W1), and Poppy the kangaroo with her Tar Pit (W2). Switched-on upgrades are bought through
 * the owl menu's own buy event, which checks the price and takes it, so every level is paid for in feathers or fish.
 *
 * Settings: cheatConfig.automation[list], one { id, on, stopAt, save } per upgrade row (stopAt is a level), and
 * cheatConfig.automation[`${list}Saving`], how much of what it saves for the other upgrades may cost, in %. The list is
 * the shop's key: orion, poppy, and poppyTarpit for the Tar Pit.
 */

import { logDone } from "../../core/automations.js";
import { cList, events, gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { belowStopAt, buyCheapestFirst, comma, countOn, inMap, nextGoal, notate } from "./engine.js";

const ola = () => gga.OptionsListAccount;
const summoning = (...args) => events(579)._customBlock_Summoning(...args);
// Orion and Poppy share the owl menu's behavior; its buy event reads "a<i>" (Orion), "b<i>" (Poppy) or "h<i>" (Tar Pit).
// It works with the menu closed, but skips the unlock check, so only unlocked rows are handed to it.
const owl = () => gga.PixelHelperActor[25].behaviors.getBehavior("ActorEvents_670");
const buyWith = (letter) => (i) => {
    const menu = owl();
    menu._TRIGGEREDtext = `${letter}${i}`;
    menu._customEvent_OwlStuffz();
};
// The game lands Poppy's catches only while her menu is open; closed, they pile up in her timers until it opens.
const poppyOpen = () => gga.MenuType2 === 65;

/**
 * Lands Poppy's catches with her menu closed, the way her open menu does: whole catches come off each timer (OLA 288
 * fish, 305 tartar fish) and the rest stays. Open, the menu does it itself.
 */
function landCatches() {
    if (poppyOpen()) return;
    const o = ola();
    const need = summoning("RooCatchREQ", 0, 0);
    if (o[288] >= need) {
        const catches = Math.floor(o[288] / need);
        const fish = catches * summoning("RooCatchFishQTY", 0, 0);
        o[288] -= catches * need;
        o[267] += fish;
        o[280] += fish;
    }
    const needTar = summoning("RooCatchREQ_T", 0, 0);
    if (o[305] >= needTar) {
        const catches = Math.floor(o[305] / needTar);
        o[305] -= catches * needTar;
        o[296] += catches;
    }
}

/**
 * A shiny catch's fish, as the menu lands them one by one: a multiplier (tier -1) multiplies every fish already
 * caught and every fish still to come. Returns [tier, amount] pairs.
 */
export function shinyFish(tiers, sizes) {
    const amounts = [...sizes];
    const caught = [];
    tiers.forEach((tier, i) => {
        if (tier !== -1) return void caught.push([tier, amounts[i]]);
        for (const fish of caught) fish[1] *= amounts[i];
        for (let next = i + 1; next < tiers.length; next++) if (tiers[next] !== -1) amounts[next] *= amounts[i];
    });
    return caught;
}

// The catch on its way in: { lands (ms), fish }. It lives only here, so a page reload loses it (its bar was paid);
// ponytail: keeping it in the save would need a save key of our own, add one if lost catches get reported.
let shinyCatch = null;
let shinyCatches = 0; // shiny catches played since Poppy's automation started

/** Puts the catch on its way into the shiny fish (OLA 281 + tier); the game then adds up its shiny total again. */
function landShinyCatch() {
    const { fish } = shinyCatch;
    shinyCatch = null; // first, so a throw below can't pay the same fish again every second
    shinyCatches++;
    const o = ola();
    for (const [tier, amount] of fish) o[281 + tier] += amount;
    summoning("RooShinyMulti", -99, 0);
    logDone("Played", "the shiny catch");
}

/**
 * Poppy's shiny catch (the TAP HERE bar), played with her menu closed and at the menu's pace. The game's own roll
 * ("e") picks the fish; the bar empties as the game's start does; the fish land when the menu's show of them would
 * end, and the next catch starts after that. Open, the player has the bar, and a catch still on its way lands at
 * once, before she can buy a reset in the menu (the menu's resets only check its own catch, _GenINFO[22]).
 */
function playShinyCatch() {
    if (shinyCatch) {
        if (poppyOpen() || Date.now() >= shinyCatch.lands) landShinyCatch();
        return;
    }
    const menu = owl();
    const info = menu._GenINFO;
    const o = ola();
    if (poppyOpen() || !(o[270] > 0) || info[22] !== 0 || info[26] !== 0 || info[28] !== 0) return;
    const need = summoning("RooCatchREQ_S", 0, 0);
    if (!(o[289] >= need)) return;
    // The roll also makes the fish pictures; it gets a spare list, so the menu's own pictures stay as they are.
    const pictures = menu._UIinventory15[17];
    menu._UIinventory15[17] = [];
    try {
        menu._TRIGGEREDtext = "e";
        menu._customEvent_OwlStuffz();
    } finally {
        menu._UIinventory15[17] = pictures;
    }
    o[289] = o[289] > 1e6 ? 0 : o[289] - Math.floor(o[289] / need) * need;
    const tiers = [...info[23]];
    shinyCatch = { lands: Date.now() + 1000 * (0.5 * (tiers.length + 3) + 2.6), fish: shinyFish(tiers, info[24]) };
}

let runStart = null; // when the automation saw this Orion run begin (OLA 263 dropping), in ms
let lastProduced = 0;
let megaHeld = null; // what The Great Mega Reset costs while it holds back the restart, for the status

/**
 * With Feather Restart (row 4) and The Great Mega Reset (row 8) both switched on, only the one that brings the next
 * megafeather sooner may buy. A restart starts the run over (OLA 253 to 5 feathers; 254, 256, 257, 259, 260, 261
 * and 263 to 0), so feather making drops to 0 and the Mega Reset locks again until the new run has made Owlz[8][3]
 * feathers. Upgrade prices don't depend on the restart count, so the new run plays this run again, only faster by
 * the restart's boost (3 + 2 × megafeather 6). Restart first then takes: the restart's wait, plus (this run's time
 * so far + the Mega Reset's wait) / boost. This run's time is the time since the automation saw it begin, and at
 * least feathers made / today's rate, since the rate only grows within a run.
 * ponytail: an estimate. Today's rate for both waits leans towards the restart; shiny feathers (OLA 264), which a
 * restart keeps, make the new run quicker still. A full replay of the buys is the upgrade if it picks wrong.
 *
 * Today's rate is the dearest thing Orion asks the game. While `buying`, it isn't asked when the answer can't matter:
 * neither reset is saved for and another upgrade is cheaper than both.
 */
function orionResets(items, settings, price, buying) {
    watchOrionRun();
    megaHeld = null;
    const restart = items.find((item) => item.id === 4);
    const megaEntry = settings.get("8");
    const o = ola();
    if (!restart || !megaEntry?.on || !belowStopAt(o[262], megaEntry.stopAt)) return items;
    const megaCost = price(8);
    // The picked reset is saved for when either one is, or the other upgrades would spend what it waits for.
    const save = restart.save || Boolean(megaEntry.save);
    const others = items.filter((item) => item !== restart && item.id !== 8);
    const cheaper = (item) => !item.save && item.cost < Math.min(restart.cost, megaCost);
    if (buying && !save && others.some(cheaper)) return others;
    const rate = summoning("OwlFeatherRate", 0, 0);
    if (!(rate > 0)) return items;
    // A locked Mega Reset counts too: it waits for the feathers it unlocks at, as well as its price.
    const megaWait = Math.max(0, megaCost - o[253], Number(cList.Owlz[8][3]) - o[263]) / rate;
    const runTime = Math.max(o[263] / rate, runStart === null ? 0 : (Date.now() - runStart) / 1000);
    const boost = 3 + 2 * summoning("OwlMegafeather", 6, 0);
    const restartFirst = Math.max(0, restart.cost - o[253]) / rate + (runTime + megaWait) / boost;
    if (restartFirst < megaWait) return [...others, { ...restart, save }];
    megaHeld = megaCost;
    const mega = items.find((item) => item.id === 8);
    if (mega) return [...others, { ...mega, save }];
    // Still locked, it can't be bought (waits), but its feathers stay saved.
    return save ? [...others, { id: 8, row: cList.Owlz[8], cost: megaCost, save, waits: true }] : others;
}

/** Notes when an Orion run begins: a restart or Mega Reset, bought by anyone, drops feathers made (OLA 263). */
function watchOrionRun() {
    const produced = ola()[263];
    if (produced < lastProduced) runStart = Date.now();
    lastProduced = produced;
}

const CLICKERS = {
    // OLA 253 feathers, 254 + i levels, 263 feathers produced this run. Owlz rows 0-8; 4 = Feather Restart, 8 = Mega Reset.
    orion: {
        rows: () => cList.Owlz.slice(0, 9),
        money: () => ola()[253],
        rate: () => summoning("OwlFeatherRate", 0, 0),
        level: (i) => ola()[254 + i],
        cost: (i) => summoning("OwlCost", i, 0),
        unlockAt: (i, row) => (i === 0 ? 0 : Number(row[3])),
        progress: () => ola()[263],
        // The shop's line for the upgrade, as the owl menu fills it in.
        bonus: (i, row) => {
            const level = ola()[254 + i];
            const restart = Math.round(3 + 2 * summoning("OwlMegafeather", 6, 0)) ** (ola()[258] + 1);
            const cheaper = (percent) => String(Math.floor(1e4 * (1 - 1 / (1 + percent / 100))) / 100);
            let text = fill(row[5], {
                "{": notate(restart),
                "}": notate(ORION_PER_LEVEL[i] * level),
                "@": cheaper(10 * level),
            });
            const megafeather = summoning("OwlMegafeather", 2, 0);
            if (i === 0 && megafeather === 1) text += `, and lowers all costs by ${cheaper(megafeather * level)}%`;
            return text;
        },
        buy: buyWith("a"),
        choose: orionResets,
        start: () => {
            runStart = null;
            lastProduced = ola()[263];
        },
        held: () => megaHeld !== null && `Feather Restart waits for The Great Mega Reset (${notate(megaHeld)})`,
    },
    // OLA 267 fish, 268 + i levels, 280 fish caught this run. Owlz rows 9-20; 6 = Fisheroo Reset, 11 = Greatest Catch.
    poppy: {
        rows: () => cList.Owlz.slice(9, 21),
        money: () => ola()[267],
        level: (i) => ola()[268 + i],
        cost: (i) => summoning("RooCost", i, 0),
        unlockAt: (i, row) => (i === 0 ? 0 : Number(row[3])),
        progress: () => ola()[280],
        // The game refuses both resets mid shiny catch (_GenINFO[22], the menu's own); so do we mid ours, or the old
        // run's fish would land in the new run.
        canBuy: (i) => (i !== 6 && i !== 11) || (owl()._GenINFO[22] === 0 && !shinyCatch),
        bonus: (i, row) => rooBonus(row, ola()[268 + i]),
        buy: buyWith("b"),
        before: () => {
            landCatches();
            playShinyCatch();
        },
        start: () => {
            shinyCatches = 0;
        },
        // A catch on its way in still lands.
        stop: () => shinyCatch && landShinyCatch(),
        note: () => (shinyCatches === 1 ? "1 shiny catch" : shinyCatches ? `${shinyCatches} shiny catches` : ""),
    },
    // Poppy's second shop. OLA 296 tartar fish, 297 + i levels. Owlz rows 21-28; RooTarOwned of them are open (it grows with megafish).
    tarpit: {
        list: "poppyTarpit",
        rows: () => cList.Owlz.slice(21, 29),
        money: () => ola()[296],
        level: (i) => ola()[297 + i],
        cost: (i) => summoning("RooCost_T", i, 0),
        unlockAt: () => null,
        isUnlocked: (i) => i < summoning("RooTarOwned", 0, 0),
        bonus: (i, row) => rooBonus(row, ola()[297 + i]),
        buy: buyWith("h"),
    },
};

// The shops each automation buys from. Each has its own currency, so they buy and save apart.
const SHOPS = { orion: ["orion"], poppy: ["poppy", "tarpit"] };
const bought = { orion: 0, poppy: 0 }; // levels bought since each automation turned on

const picksOf = (key) => cheatConfig.automation[CLICKERS[key].list ?? key];
const savingOf = (key) => cheatConfig.automation[`${CLICKERS[key].list ?? key}Saving`];

const unlocked = (clicker, i, row) =>
    clicker.isUnlocked ? clicker.isUnlocked(i) : clicker.progress() >= clicker.unlockAt(i, row);
// The game writes spaces as "_" and line breaks as "|", and "fishy|discount" in lower case.
const label = (row) =>
    String(row[0])
        .replace(/[_|]/g, " ")
        .replace(/^./, (first) => first.toUpperCase());
// What each Orion level adds to its line's "}" (Owlz rows 0-8), as the owl menu has it.
const ORION_PER_LEVEL = [1, 0, 5, 10, 0, 5, 1, 20, 0];
// The game's text with each placeholder replaced everywhere, as its StringTools.replace does, and spaces for "_".
const fill = (text, values) =>
    Object.entries(values)
        .reduce((out, [mark, value]) => out.split(mark).join(value), String(text))
        .replace(/_/g, " ");
// Small amounts as the game's "Small" notation writes them: at most two decimals.
const small = (n) => (n < 1000 ? String(Math.round(100 * n) / 100) : notate(n));
// Poppy's and the Tar Pit's lines: Owlz[row][6] is what a level adds (the fish menu's own formulas).
const rooBonus = (row, level) => {
    const amount = level * Number(row[6]);
    return fill(row[5], {
        "{": comma(amount),
        "]": String(Math.round(100 + amount) / 100),
        "~": small(100 * (1 - 1 / (1 + amount / 100))),
        "?": small(Number(row[6]) * (level / (40 + level))),
    });
};

/**
 * The upgrades that may be bought now: switched on, unlocked, below their stop-at, and allowed by the game (and, for
 * Orion, the reset that brings the next megafeather sooner).
 *
 * One tick hands the same `kept` prices to all its scans, as { level, cost } by row: a row is priced again once its
 * level changed. The discounts lower every row's price, so one row that is still at its level tells whether the rest
 * still holds.
 */
function buyable(key, kept = new Map(), buying = false) {
    const clicker = CLICKERS[key];
    const [sure, was] =
        [...kept].find(([i, { level, cost }]) => cost > 0 && cost < Infinity && clicker.level(i) === level) ?? [];
    if (!was || clicker.cost(sure) !== was.cost) kept.clear();
    const price = (i) => {
        const level = clicker.level(i);
        if (kept.get(i)?.level !== level) kept.set(i, { level, cost: clicker.cost(i) });
        return kept.get(i).cost;
    };
    const settings = new Map(picksOf(key).map((entry) => [String(entry.id), entry]));
    // The game can refuse a buy: only a level that went up is one.
    const buy = (i, row) => {
        const before = clicker.level(i);
        clicker.buy(i);
        if (clicker.level(i) > before) logDone("Bought", label(row), { to: clicker.level(i), many: "upgrades" });
    };
    const items = clicker.rows().flatMap((row, i) => {
        const entry = settings.get(String(i));
        if (!entry?.on || !unlocked(clicker, i, row) || !belowStopAt(clicker.level(i), entry.stopAt)) return [];
        const save = Boolean(entry.save);
        // One the game refuses for now is left out, unless it is saved for: then what was saved must stay unspent.
        const waits = clicker.canBuy?.(i) === false;
        if (waits && !save) return [];
        return [{ id: i, row, cost: price(i), save, waits, buy: () => buy(i, row) }];
    });
    return clicker.choose ? clicker.choose(items, settings, price, buying) : items;
}

/** One shop's currency and upgrades, for its Automation tab. */
export function getAutomationClicker(key) {
    const clicker = CLICKERS[key];
    return {
        money: clicker.money(),
        rate: clicker.rate?.() ?? null,
        upgrades: clicker.rows().map((row, i) => ({
            id: i,
            name: row[0],
            level: clicker.level(i),
            cost: clicker.cost(i),
            unlockAt: clicker.unlockAt(i, row),
            unlocked: unlocked(clicker, i, row),
            bonus: clicker.bonus(i, row),
        })),
    };
}

export const startClicker = (key) => () => {
    bought[key] = 0;
    CLICKERS[key].start?.();
};

export const stopClicker = (key) => () => {
    CLICKERS[key].stop?.();
};

/**
 * One tick: land Poppy's catches, then buy what qualifies in each shop, saving for its cheapest saved-for upgrade (see
 * engine.js). A shop that throws doesn't keep the others from buying; the first failure is thrown once all were tried.
 */
export const runClicker = (key) => () => {
    if (!inMap()) return;
    let failure = null;
    for (const shop of SHOPS[key]) {
        try {
            CLICKERS[shop].before?.();
            const kept = new Map();
            bought[key] += buyCheapestFirst(() => buyable(shop, kept, true), CLICKERS[shop].money, savingOf(shop));
        } catch (error) {
            failure ??= error;
        }
    }
    if (failure) throw failure;
};

const anyOnIn = (key) => SHOPS[key].some((shop) => picksOf(shop).some((entry) => entry.on));

export const clickerWaiting = (key) => () => {
    // Poppy still lands her catches with no upgrade switched on.
    if (!anyOnIn(key) && !CLICKERS[key].before) return "No upgrade is switched on";
    return inMap() ? null : "Waiting for a character to be in game";
};

export const clickerPicks = (key) => () => {
    const lists = SHOPS[key].map((shop) => countOn("upgrade", [...CLICKERS[shop].rows().keys()], picksOf(shop)));
    const sum = (part) => lists.reduce((all, list) => all + list[part], 0);
    return [{ what: "upgrade", on: sum("on"), total: sum("total") }];
};

export const clickerStatus = (key) => () => {
    const wait = clickerWaiting(key)();
    if (wait) return wait;
    const anyOn = anyOnIn(key);
    const goals = SHOPS[key].map((shop) => nextGoal(buyable(shop))).filter(Boolean);
    const saving = goals.map(({ row, cost }) => `${label(row)} (${notate(cost)})`).join(" and ");
    let doing = saving ? `Saving for ${saving}` : "Buying cheapest first";
    doing = CLICKERS[key].held?.() || doing;
    if (!anyOn) doing = "Landing catches; no upgrade is switched on";
    const levels = bought[key] === 1 ? "1 level" : `${bought[key]} levels`;
    const done = [bought[key] && `${levels} bought`, CLICKERS[key].note?.()].filter(Boolean).join(" and ");
    return done ? `${doing}; ${done} since it started` : doing;
};
