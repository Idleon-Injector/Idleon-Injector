/**
 * The buying rule every automation shares.
 *
 * A system hands in the items that may be bought right now (switched on, unlocked, below their stop-at), each as
 * { cost, save, buy }; `save` is the item's "Save for it" switch. A saved-for item that can't be bought yet may come
 * with `waits`: it is saved for, not bought. Buys pay whatever the game charges.
 */

import { inWords } from "../../core/automations.js";
import { bEngine, cList, gga } from "../../core/globals.js";

/**
 * The game's number style, as the page's formatNumber writes it (game code can't import page code): 3 digits with K, M,
 * B, T, Q, QQ, QQQ, then 1.23E27.
 */
const SUFFIXES = ["", "K", "M", "B", "T", "Q", "QQ", "QQQ"];
export const notate = (n) => {
    const tier = n < 1000 ? 0 : Math.floor(Math.log10(n) / 3);
    if (tier === 0) return String(Math.ceil(n));
    if (tier >= SUFFIXES.length) return n.toExponential(2).toUpperCase().replace("E+", "E");
    return parseFloat((n / 1000 ** tier).toPrecision(3)) + SUFFIXES[tier];
};

/** The game's CommaNotation: thousands parted by commas, at most two decimals. */
export const comma = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

const cheapest = (items) => items.reduce((best, item) => (!best || item.cost < best.cost ? item : best), null);

/**
 * The next level stays within the stop-at (none: no limit). It checks the level a buy would reach, so a stop-at with
 * a fraction (2.5, typed into the config file) stops at 2, not 3.
 */
export const belowStopAt = (level, stopAt) => level + 1 <= (stopAt ?? Infinity);

/** A character is in its map; character select has no player, so nothing buys there. */
export const inMap = () => bEngine.scene.name === cList.MapName[gga.CurrentMap];

/** How many of a list's switches are on: `ids` is what it can hold, `entries` its saved { id, on }. */
export function countOn(what, ids, entries) {
    const on = new Map(entries.map((entry) => [String(entry.id), entry.on]));
    return { what, on: ids.filter((id) => on.get(String(id))).length, total: ids.length };
}

/** What the system is saving for: the cheapest item with "Save for it" on. */
export const nextGoal = (items) => cheapest(items.filter((item) => item.save));

/**
 * What a buying automation does now, for its line in the menu: what it saves for, each { name (as the game
 * writes it), cost ("7.23E46 feathers") }, else cheapest first.
 */
export function buyingLine(goals = []) {
    if (goals.length > 2) return `Saving for ${goals.length} upgrades`;
    if (!goals.length) return "Buying cheapest first";
    return `Saving for ${goals.map(({ name, cost }) => `${inWords(name)}, ${cost}`).join(" and ")}`;
}

/**
 * What to buy next, affordable or not. While saving for the goal (the cheapest saved-for item), the other items whose
 * price is at most `saving`% of the goal's go first, cheapest first; the rest wait, and the goal comes once none is
 * left (Lumi's rule 2026-12-05: saving for 100B at 25%, everything up to 25B is bought first). Without a goal it is
 * plain cheapest-first.
 */
function nextPurchase(items, saving) {
    const goal = nextGoal(items);
    const limit = goal ? (goal.cost * saving) / 100 : Infinity;
    return cheapest(items.filter((item) => !item.save && item.cost <= limit)) ?? goal;
}

/** The item to buy now, or null while the next one costs more than the money held or has to wait (item.waits). */
export function choosePurchase(items, money, saving) {
    const next = nextPurchase(items, saving);
    return next && !next.waits && next.cost <= money ? next : null;
}

/** The least money at which choosePurchase picks one of these items; Infinity when there is none. */
export const moneyToBuy = (items, saving) => nextPurchase(items, saving)?.cost ?? Infinity;

/**
 * Buy until nothing qualifies, re-reading after every buy because one can change everything (resets).
 * @returns {number} how many buys it made
 */
export function buyCheapestFirst(readItems, readMoney, saving = 0) {
    // ponytail: cap per tick so a buy the game ignores can't spin forever; leftovers wait for the next tick.
    for (let i = 0; i < 100; i++) {
        const pick = choosePurchase(readItems(), readMoney(), saving);
        if (!pick) return i;
        pick.buy();
    }
    return 100;
}
