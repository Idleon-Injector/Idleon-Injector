/**
 * What the masterclass automations share (Grimoire, Compass, Tesseract, Royal Armory), and the Fountain's: switched-on
 * upgrades are bought with the class's currencies (bones, dust, tachyons, royal resources, the Fountain's coins), each
 * currency saving and buying on its own by the shared rule, up to each stop-at and max level. The saving % is one per
 * class, or one per currency when [key + "Saving"] is a list (the Fountain's).
 *
 * A class hands in its game:
 *   key          its settings: cheatConfig.automation[key], one { id, on, stopAt, save } per upgrade, and [key + "Saving"]
 *   currencies   the currency names, in the game's order
 *   upgrades()   the upgrade ids, the game's placeholders left out
 *   name(i), level(i), max(i), cost(i), currency(i), bonus(i)
 *   open()       which upgrades the menu would let be clicked now (unlocked, shown): the check for one upgrade, its reads
 *                done once for a whole scan
 *   buy(i)       the menu click on an upgrade that is open: it checks the price and the max again, then pays; returns true
 *                when it bought a level
 *   owned(c)     what is held of currency c
 *   paused()     why it waits, if it does (a menu that must be closed)
 *   extra(i)     more of an upgrade for the page (what unlocks it)
 */

import { logDone } from "../../core/automations.js";
import { cheatConfig } from "../../core/state.js";
import { belowStopAt, buyCheapestFirst, buyingLine, comma, countOn, inMap, nextGoal, notate } from "./engine.js";

const NO_MAX = 999999;

/**
 * A line of the game's ("+{%_Total_Damage", "}x_Drop_Rate") with its bonus filled in as the menus do: { the value,
 * } the multiplier it makes.
 */
export function fillLine(line, value) {
    const small = value < 1e9;
    let multiplier = notate(1 + value / 100);
    if (small)
        multiplier =
            value < 1e3 ? String(parseFloat((1 + value / 100).toFixed(2))) : comma(Math.floor(1 + value / 100));
    return String(line)
        .split("{")
        .join(small ? comma(value) : notate(value))
        .split("}")
        .join(multiplier)
        .replace(/_/g, " ");
}

/** The part of a game line ("…_@_+{%_Tempest_Damage") that holds its number, filled in; "" when none does. */
export const bonusPart = (line, value) => {
    const part = String(line)
        .split("_@_")
        .find((piece) => /[{}]/.test(piece));
    return part ? fillLine(part, value) : "";
};

export function masterclass(game) {
    const { key, currencies, upgrades, level, max, cost, currency, open, buy, owned } = game;
    const paused = game.paused ?? (() => null);
    let bought = 0; // levels bought since the automation turned on

    const settings = () => new Map(cheatConfig.automation[key].map((entry) => [String(entry.id), entry]));

    const buyOne = (i) => {
        const before = level(i);
        if (!buy(i)) return;
        bought++;
        // The Armory buys through the game's own event: only a level that went up is one.
        if (level(i) > before) logDone("Bought", game.name(i), { to: level(i), many: "upgrades" });
    };

    /** The switched-on upgrades by the currency they pay with (the Armory has 70), each { i, stopAt, save }. */
    const switchedOn = () => {
        const picks = settings();
        const byCurrency = new Map();
        for (const i of upgrades()) {
            const entry = picks.get(String(i));
            if (!entry?.on) continue;
            const c = currency(i);
            if (!byCurrency.has(c)) byCurrency.set(c, []);
            byCurrency.get(c).push({ i, stopAt: entry.stopAt, save: Boolean(entry.save) });
        }
        return byCurrency;
    };

    /** Those of one currency's that may buy a level now. */
    const buyable = (entries, isOpen) =>
        entries.flatMap(({ i, stopAt, save }) => {
            if (!isOpen(i) || level(i) >= max(i) || !belowStopAt(level(i), stopAt)) return [];
            return [{ id: i, cost: cost(i), save, buy: () => buyOne(i) }];
        });

    /** Why nothing buys, or null. */
    const waiting = (what = "upgrade") => {
        if (!cheatConfig.automation[key].some((entry) => entry.on)) return `No ${what} is switched on`;
        return inMap() ? paused() : "Waiting for a character to be in game";
    };

    return {
        waiting: () => waiting(),
        picks: () => [countOn("upgrade", upgrades(), cheatConfig.automation[key])],
        start: () => {
            bought = 0;
        },
        /** One tick: each currency buys on its own, with the class's saving % or its own. */
        run: () => {
            if (!inMap() || paused()) return;
            const saving = cheatConfig.automation[`${key}Saving`];
            // What is open changes only with a buy, of any currency, so it is asked again after each.
            let isOpen = open();
            let askedAt = bought;
            for (const [c, entries] of switchedOn())
                buyCheapestFirst(
                    () => {
                        if (askedAt !== bought) isOpen = open();
                        askedAt = bought;
                        return buyable(entries, isOpen);
                    },
                    () => owned(c),
                    Array.isArray(saving) ? saving[c] : saving
                );
        },
        /** Why nothing buys, else what it saves for: only the saved-for ones' prices are asked for. */
        status: () => {
            const reason = waiting();
            if (reason) return reason;
            const saved = [...switchedOn()].map(([c, entries]) => [c, entries.filter(({ save }) => save)]);
            const isOpen = saved.some(([, entries]) => entries.length) ? open() : null;
            const goals = saved.flatMap(([c, entries]) => {
                const goal = entries.length ? nextGoal(buyable(entries, isOpen)) : null;
                return goal ? [{ name: game.name(goal.id), cost: `${notate(goal.cost)} ${currencies[c]}` }] : [];
            });
            return buyingLine(goals);
        },
        /** The currencies (held, and what each saves for) and every upgrade, for the Masterclasses page. */
        read: () => {
            const isOpen = open();
            const on = switchedOn();
            return {
                // The currencies some upgrade pays with, in the game's order.
                currencies: [...new Set(upgrades().map(currency))]
                    .sort((a, b) => a - b)
                    .map((c) => {
                        const goal = nextGoal(buyable(on.get(c) ?? [], isOpen));
                        return { name: currencies[c], owned: owned(c), goal: goal && { id: goal.id, cost: goal.cost } };
                    }),
                upgrades: upgrades().map((i) => ({
                    id: i,
                    name: game.name(i),
                    currency: currencies[currency(i)],
                    level: level(i),
                    max: max(i) >= NO_MAX ? null : max(i),
                    cost: cost(i),
                    open: Boolean(isOpen(i)),
                    bonus: game.bonus(i),
                    ...game.extra?.(i),
                })),
            };
        },
    };
}
