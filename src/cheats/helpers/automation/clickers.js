/**
 * Clickers: Orion the owl (W1), and Poppy the kangaroo with her Tar Pit (W2). Switched-on upgrades are bought through
 * the owl menu's own buy event, which checks the price and takes it, so every level is paid for in feathers or fish.
 *
 * Settings: cheatConfig.automation[key], one { id, on, stopAt, save } per upgrade row (stopAt is a level), and
 * cheatConfig.automation[`${key}Saving`], how much of what it saves for the other upgrades may cost, in %.
 */

import { cList, events, gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { belowStopAt, buyCheapestFirst, comma, inMap, nextGoal, notate } from "./engine.js";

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

let shinyCatch = null; // the catch on its way in: { lands (ms), fish }
let shinyCatches = 0; // shiny catches played since Poppy's automation started

/** Puts the catch on its way into the shiny fish (OLA 281 + tier); the game then adds up its shiny total again. */
function landShinyCatch() {
    const o = ola();
    for (const [tier, amount] of shinyCatch.fish) o[281 + tier] += amount;
    summoning("RooShinyMulti", -99, 0);
    shinyCatch = null;
    shinyCatches++;
}

/**
 * Poppy's shiny catch (the TAP HERE bar), played with her menu closed and at the menu's pace. The game's own roll
 * ("e") picks the fish; the bar empties as the game's start does; the fish land when the menu's show of them would
 * end, and the next catch starts after that. Open, the player has the bar.
 */
function playShinyCatch() {
    if (shinyCatch) {
        if (Date.now() >= shinyCatch.lands) landShinyCatch();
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
    menu._TRIGGEREDtext = "e";
    menu._customEvent_OwlStuffz();
    menu._UIinventory15[17] = pictures;
    o[289] = o[289] > 1e6 ? 0 : o[289] - Math.floor(o[289] / need) * need;
    const tiers = [...info[23]];
    shinyCatch = { lands: Date.now() + 1000 * (0.5 * (tiers.length + 3) + 2.6), fish: shinyFish(tiers, info[24]) };
}

/**
 * Feather Restart (row 4) multiplies feather making by 3 + 2 × megafeather 6, and The Great Mega Reset (row 8) wipes
 * the restarts for a megafeather. With both switched on, it goes for whichever brings the next megafeather sooner:
 * the Mega Reset now, or one more restart first (the restart's wait, then the Mega Reset at the higher rate from 5
 * feathers). The other one waits.
 */
function orionResets(items) {
    const restart = items.find((item) => item.id === 4);
    const mega = items.find((item) => item.id === 8);
    const rate = summoning("OwlFeatherRate", 0, 0);
    if (!restart || !mega || !(rate > 0)) return items;
    const wait = (cost) => Math.max(0, cost - ola()[253]) / rate;
    const boost = 3 + 2 * summoning("OwlMegafeather", 6, 0);
    const megaFirst = wait(mega.cost) <= wait(restart.cost) + mega.cost / (boost * rate);
    return items.filter((item) => item !== (megaFirst ? restart : mega));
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
    },
    // OLA 267 fish, 268 + i levels, 280 fish caught this run. Owlz rows 9-20; 6 = Fisheroo Reset, 11 = Greatest Catch.
    poppy: {
        rows: () => cList.Owlz.slice(9, 21),
        money: () => ola()[267],
        level: (i) => ola()[268 + i],
        cost: (i) => summoning("RooCost", i, 0),
        unlockAt: (i, row) => (i === 0 ? 0 : Number(row[3])),
        progress: () => ola()[280],
        // The game refuses both resets mid shiny catch.
        canBuy: (i) => (i !== 6 && i !== 11) || owl()._GenINFO[22] === 0,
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
    // OLA 296 tartar fish, 297 + i levels. Owlz rows 21-28; RooTarOwned of them are open (it grows with megafish).
    tarpit: {
        rows: () => cList.Owlz.slice(21, 29),
        money: () => ola()[296],
        level: (i) => ola()[297 + i],
        cost: (i) => summoning("RooCost_T", i, 0),
        unlockAt: () => null,
        isUnlocked: (i) => i < summoning("RooTarOwned", 0, 0),
        bonus: (i, row) => rooBonus(row, ola()[297 + i]),
        buy: buyWith("h"),
        before: landCatches,
    },
};

export const CLICKER_KEYS = Object.keys(CLICKERS);

const bought = Object.fromEntries(CLICKER_KEYS.map((key) => [key, 0])); // levels bought since each turned on

const unlocked = (clicker, i, row) =>
    clicker.isUnlocked ? clicker.isUnlocked(i) : clicker.progress() >= clicker.unlockAt(i, row);
// The game writes spaces as "_" and line breaks as "|".
const label = (row) => String(row[0]).replace(/[_|]/g, " ");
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
 */
function buyable(key) {
    const clicker = CLICKERS[key];
    const settings = new Map(cheatConfig.automation[key].map((entry) => [String(entry.id), entry]));
    const items = clicker.rows().flatMap((row, i) => {
        const entry = settings.get(String(i));
        if (!entry?.on || !unlocked(clicker, i, row) || !belowStopAt(clicker.level(i), entry.stopAt)) return [];
        if (clicker.canBuy?.(i) === false) return [];
        return [
            { id: i, name: label(row), cost: clicker.cost(i), save: Boolean(entry.save), buy: () => clicker.buy(i) },
        ];
    });
    return clicker.choose ? clicker.choose(items) : items;
}

/** One clicker's currency and upgrades, for its Automation tab. */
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

/** One tick: land Poppy's catches, then buy what qualifies, saving for the cheapest saved-for upgrade (see engine.js). */
export const runClicker = (key) => () => {
    if (!inMap()) return;
    CLICKERS[key].before?.();
    bought[key] += buyCheapestFirst(
        () => buyable(key),
        () => CLICKERS[key].money(),
        cheatConfig.automation[`${key}Saving`]
    );
};

export const clickerStatus = (key) => () => {
    const anyOn = cheatConfig.automation[key].some((entry) => entry.on);
    // Poppy and the Tar Pit still land their catches with no upgrade switched on.
    if (!anyOn && !CLICKERS[key].before) return "No upgrade is switched on";
    if (!inMap()) return "Waiting for a character to be in game";
    const goal = anyOn && nextGoal(buyable(key));
    let doing = goal ? `Saving for ${goal.name} (${notate(goal.cost)})` : "Buying cheapest first";
    if (!anyOn) doing = "Landing catches; no upgrade is switched on";
    const levels = bought[key] === 1 ? "1 level" : `${bought[key]} levels`;
    const done = [bought[key] && `${levels} bought`, CLICKERS[key].note?.()].filter(Boolean).join(" and ");
    return done ? `${doing}; ${done} since it started` : doing;
};
