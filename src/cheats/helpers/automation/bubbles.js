/**
 * W2 alchemy bubbles: switched-on bubbles are raised with the alchemy menu's own upgrade (ActorEvents_232
 * BubbleHoldDown), paying its materials, or particles on a Particles row. A row's stop-at wins: the bubble goes to that
 * level, past the target % too. Without one, bubbles with a max (the decay formulas) rise to the target % of it,
 * L / (L + x2), and the others ("linear") to the page's linear level; with that empty they aren't raised. Each buy goes
 * to the switched-on, affordable bubble furthest from its goal.
 *
 * Settings: cheatConfig.automation.bubbles, one { id: "cauldron:bubble", on, stopAt, pay } per bubble, pay being
 * "particles" or left out for materials; cheatConfig.automation.bubblesTarget, the page-wide target %; and
 * cheatConfig.automation.bubblesLinearLevel, the page-wide level for bubbles without a max (null: none).
 */

import { logDone } from "../../core/automations.js";
import { cList, events, gga, itemDefs } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { buyCheapestFirst, countOn, inMap } from "./engine.js";

const stats = (...args) => events(189)._customBlock_CauldronStats(...args);

// The cauldron titles the alchemy menu draws (POWER_CAULDRON, ...).
const CAULDRONS = ["POWER CAULDRON", "QUICC CAULDRON", "HIGH-IQ CAULDRON", "KAZAM CAULDRON"];
// Formulas of the form x1 * L / (L + x2), plus 1 for decayMulti.
const DECAY = ["decay", "decayMulti"];

// Cost slots that are currencies rather than items have no real item name.
// ponytail: plain labels where the game draws only an icon; W6item1-5 are FarmCrop entries 4, 30, 46, 72, 99.
const LIQUIDS = ["Water Droplets", "Liquid Nitrogen", "Trench Seawater", "Toxic Mercury"];
const ESSENCES = ["White", "Green", "Yellow", "Blue", "Purple"];
const W6_CROPS = [4, 30, 46, 72, 99];
const currencyName = (item) => {
    const [, kind, n] = /^(Liquid|W6item|W7item|SailTr|Spice|Meal)(\d+)$/.exec(item) ?? [];
    if (kind === "Liquid") return LIQUIDS[n - 1];
    if (kind === "W6item")
        return n === "0" ? "Jade Coins" : n > 5 ? `${ESSENCES[n - 6]} Essence` : `Crop ${W6_CROPS[n - 1]}`;
    if (kind === "W7item") return `Spelunking item ${n}`;
    if (kind === "SailTr") return `Sailing treasure ${n}`;
    if (kind === "Spice") return `Spice ${n}`;
    if (kind === "Meal") return cList.MealINFO[n][0];
    // Bits (Gaming) is a currency the menu counts like an item; it may have no item definition.
    return itemDefs[item]?.h.displayName ?? item;
};

let bought = 0; // levels raised since the automation turned on
let buying = false; // while the game's buy event runs

/** The alchemy menu's behavior: its buy event, its owned-items cache and the selection fields the buy reads. */
function alchemy() {
    // 0 until the game creates its UI actors (character select, loading).
    const actor = gga.PixelHelperActor[5];
    if (!actor) throw new Error("The alchemy menu isn't loaded yet; bubbles can be read once a character is in game");
    return actor.behaviors.getBehavior("ActorEvents_232");
}

/**
 * Run fn with the menu set to its Bubbles tab, then put the menu's fields back.
 * _GenINFO[17] keeps the menu's last tab after it closes, and at 1 (liquid shop) CauldronCosts returns
 * liquid-shop prices, also inside the buy event. _GenINFO[39], _TRIGGERtext2 and _ParticleAfford are
 * the menu's selected bubble, buy mode and particle flag, which a buy overwrites.
 */
function onBubblesTab(fn) {
    const menu = alchemy();
    const saved = [menu._GenINFO[17], menu._GenINFO[39], menu._TRIGGERtext2, menu._ParticleAfford];
    menu._GenINFO[17] = 0;
    try {
        return fn(menu);
    } finally {
        [menu._GenINFO[17], menu._GenINFO[39], menu._TRIGGERtext2, menu._ParticleAfford] = saved;
    }
}

// The menu's own owned-items map (inventory + chest, liquids, salts, Bits, W6/W7 currencies), rebuilt the way a buy does.
const ownedItems = (menu) => {
    menu._TRIGGERtext = "z";
    menu._customEvent_PostOfficeIMG();
    return menu._ItemsAndStorageOWNED.h;
};

/** The bubble panel's description at the current level, with the panel's rounding and per-bubble totals ($). */
function bonusText(menu, cauldron, bubble, row) {
    const value = stats("BubbleBonus", cauldron, bubble, 0);
    const decay = DECAY.includes(row[3]);
    let shown = Math.round(value);
    if (value < 10 && decay) shown = Math.round(100 * value) / 100;
    else if (value < 1 || (row[3] === "add" && Number(row[2]) < 1 && value < 100) || (value < 25 && decay))
        shown = Math.round(10 * value) / 10;
    const text = String(row[9]);
    const total = (scale) =>
        text
            .split("$")
            .join(
                events(266)._customBlock_FormatBonuses(shown * scale, String(row[3]), Number(row[1]), Number(row[2]))
            );
    const tools = (kinds) => text.split("{").join(String(shown)).split("$").join(kinds);
    const ae12 = events(12);
    const ae124 = events(124);
    const key = `${cauldron}:${bubble}`;
    if (key === "0:5") return total(ae124._customBlock_getLOG(Math.max(ae12._customBlock_PlayerHPmax() - 250, 1)));
    if (key === "1:5")
        return total(ae124._customBlock_Log2(Math.max(ae12._customBlock_PlayerSpeedBonus() - 0.1, 0)) / 0.25);
    if (key === "2:5") return total(ae124._customBlock_getLOG(Math.max(ae12._customBlock_PlayerMPmax() - 150, 1)));
    if (key === "3:7") return total(Math.max(Math.pow(menu._GenINFO[87] / 25, 0.3), 0));
    if (key === "0:7") return tools("Pickaxes_and_Fishing_Rods.");
    if (key === "1:6") return tools("Catching_Nets_and_Traps.");
    if (key === "2:6") return tools("Hatchets_and_Worship_Skulls.");
    const y6 = key === "3:25" ? ae124._customBlock_NotateNumber(Number(gga.DNSM.h.AlchBubbles.h.Y6), "Big") + "%" : "$";
    return text.split("$").join(y6).split("{").join(String(shown));
}

/** A bubble's % of its max at this level; null for bubbles without a max. */
const percentOf = (row, level) => (DECAY.includes(row[3]) ? (100 * level) / (level + Number(row[2])) : null);

/**
 * One bubble's level, % of max, next cost per slot and particle option. The menu offers a particle buy when
 * the atom collider is on, the first cost slot is 1e8 or more and not Bits or a W6 currency; it pays only the
 * liquid slots, plus particles and one charge.
 */
function readBubble(owned, cauldron, bubble) {
    const row = cList.AlchemyDescription[cauldron][bubble];
    const level = Number(gga.CauldronInfo[cauldron][bubble]);
    const costs = [5, 6, 7, 8].flatMap((field, slot) => {
        const item = String(row[field]);
        if (item === "Blank") return [];
        return [{ item, cost: stats("CauldronCosts", cauldron, bubble, slot), owned: Number(owned[item]) || 0 }];
    });
    const liquids = costs.filter(({ item }) => item.startsWith("Liquid"));
    const first = String(row[5]);
    const firstCost = stats("CauldronCosts", cauldron, bubble, 0);
    let particle;
    if (!(gga.Atoms[4] > 0.5)) particle = { waiting: "Particles wait for the Atom Collider" };
    else if (first === "Bits" || first.startsWith("W6item")) particle = { waiting: "This bubble can't use particles" };
    else if (!(firstCost >= 1e8)) particle = { waiting: "Particles open once the first cost reaches 100M" };
    else {
        const cost = events(579)._customBlock_AtomCollider("AtomBubbleUpgCost", bubble, firstCost);
        let waiting = null;
        if (!(gga.OptionsListAccount[135] > 0)) waiting = "Particles wait for an upgrade charge";
        else if (!(gga.Divinity[39] >= cost)) waiting = "Not enough particles";
        else if (liquids.some((slot) => slot.owned < slot.cost)) waiting = "Not enough liquid for a particle buy";
        particle = { cost, liquids, waiting };
    }
    return {
        id: `${cauldron}:${bubble}`,
        name: String(row[0]),
        level,
        percent: percentOf(row, level),
        costs,
        particle,
    };
}

// Placeholder rows are named "BUBBLE" and never get a level.
const bubbleRows = (cauldron) =>
    cList.AlchemyDescription[cauldron].flatMap((row, bubble) => (row[0] === "BUBBLE" ? [] : [bubble]));

/** Why buying waits right now; null when it may buy. */
function waiting() {
    if (!inMap()) return "Waiting for a character to be in game";
    if (gga.MenuType2 === 21) return "Paused while the alchemy menu is open";
    // Any bubble buy uses up every Bargain Tag, so they are left for a bubble you pick.
    if (gga.OptionsListAccount[62] > 0) return "Paused while you hold Bargain Tags";
    return null;
}

// The page-wide target: one decimal from 0 to 99.9 (a decay bubble never reaches 100%); anything else raises nothing.
const targetOf = (target) => Math.min(Number(target), 99.9);
// The page-wide level for bubbles without a max; null (empty) or anything that isn't a level (Infinity, -1, "x") raises
// none of them.
const linearOf = (level) => {
    const n = level === null || level === "" ? NaN : Number(level);
    return Number.isFinite(n) && n >= 0 ? n : null;
};

/** Bubbles per cauldron with their bonus text, level, % of max, costs and particle option, for the Automation tab. */
export function getAutomationBubbles() {
    return onBubblesTab((menu) => {
        const owned = ownedItems(menu);
        return {
            waiting: waiting(),
            atoms: gga.Atoms[4] > 0.5,
            particles: gga.Divinity[39],
            charges: gga.OptionsListAccount[135],
            cauldrons: CAULDRONS.map((name, cauldron) => ({
                name,
                bubbles: bubbleRows(cauldron).map((bubble) => {
                    const data = readBubble(owned, cauldron, bubble);
                    return {
                        ...data,
                        bonus: bonusText(menu, cauldron, bubble, cList.AlchemyDescription[cauldron][bubble]),
                        costs: data.costs.map(({ item, cost, owned: have }) => ({
                            name: currencyName(item),
                            cost,
                            short: have < cost,
                            liquid: item.startsWith("Liquid"),
                        })),
                        particle: { cost: data.particle.cost ?? null, waiting: data.particle.waiting },
                    };
                }),
            })),
        };
    });
}

/**
 * How far a switched-on bubble is towards its goal, 1 meaning done. The row's stop-at wins, for either kind: level
 * over stop-at. Without one, % of max over the target for decay bubbles, and level over the linear level for the
 * others. null when a bubble without a max has neither.
 */
function progress(percent, level, stopAt, target, linear) {
    const goal = stopAt ?? (percent === null ? linear : null);
    if (goal !== null) return goal > 0 ? level / goal : 1;
    if (percent === null) return null;
    // A target of 0, or one that isn't a number, has every decay bubble done.
    return target > 0 ? percent / target : Infinity;
}

/** Whether the game's buy event runs for the automation now: the hooks leave out what only its open menu needs. */
export const buyingBubble = () => buying;

/**
 * What a bubble's next level takes, as [item, amount] pairs, or null while it can't be paid. The menu's buy event skips
 * its affordability check with the menu closed (that check only covers cost icons on screen) and would take currencies
 * below 0, so every slot is checked here; a Particles row only buys with particles, once the particle buy is open and
 * affordable.
 */
function priceOf(owned, { cauldron, bubble, particles }) {
    if (particles) {
        const { liquids, waiting: short } = readBubble(owned, cauldron, bubble).particle;
        return liquids && !short ? liquids.map(({ item, cost }) => [item, cost]) : null;
    }
    const row = cList.AlchemyDescription[cauldron][bubble];
    const price = [];
    for (let slot = 0; slot < 4; slot++) {
        const item = String(row[5 + slot]);
        if (item === "Blank") continue;
        const cost = stats("CauldronCosts", cauldron, bubble, slot);
        if (!((Number(owned[item]) || 0) >= cost)) return null;
        price.push([item, cost]);
    }
    return price;
}

/** A switched-on bubble that isn't at its goal yet, as [{ cauldron, bubble, done, particles }]; [] for any other. */
function behind(settings, target, linear, cauldron, bubble) {
    const entry = settings.get(`${cauldron}:${bubble}`);
    const level = Number(gga.CauldronInfo[cauldron][bubble]);
    // Level 0 is undiscovered: the menu doesn't let it be picked, so neither does this.
    if (!entry?.on || !(level > 0)) return [];
    const percent = percentOf(cList.AlchemyDescription[cauldron][bubble], level);
    const done = progress(percent, level, entry.stopAt, target, linear);
    if (done === null || done >= 1) return [];
    return [{ cauldron, bubble, done, particles: entry.pay === "particles" }];
}

const furthestBehind = (a, b) => a.done - b.done || a.cauldron - b.cauldron || a.bubble - b.bubble;

/** Raises a bubble with the game's buy event. Returns whether the game took it. */
function buy(menu, { cauldron, bubble, particles }) {
    const before = gga.CauldronInfo[cauldron][bubble];
    menu._GenINFO[39] = [cauldron, bubble];
    menu._TRIGGERtext2 = particles ? "bubbleParticle" : "bubbleNormal";
    // The event wants the particle flag the open panel computes; priceOf() stands in for it.
    menu._ParticleAfford = 1;
    buying = true;
    try {
        menu._customEvent_BubbleHoldDown();
    } finally {
        buying = false;
    }
    const now = Number(gga.CauldronInfo[cauldron][bubble]);
    bought += now - before;
    const name = String(cList.AlchemyDescription[cauldron][bubble][0]);
    if (now > before) logDone("Raised", name, { to: now, many: "bubbles" });
    return now > before;
}

export const startBubbles = () => {
    bought = 0;
};

/**
 * One tick: raise what qualifies, the bubble furthest behind first. A buy changes that bubble's level and takes its
 * price, nothing else, so only those are brought up to date after it. A bubble that can't be paid is out for this tick:
 * what is owned only goes down, and no other bubble's price falls, but for the achievement that makes all of them
 * cheaper (AchieveReg 108, for a level of one bubble). The engine gets the first bubble that can be paid, its progress
 * as the cost.
 */
export function runBubbles() {
    const { bubbles: items, bubblesTarget, bubblesLinearLevel } = cheatConfig.automation;
    if (!items.some((entry) => entry.on) || waiting()) return;
    const goals = [
        new Map(items.map((entry) => [String(entry.id), entry])),
        targetOf(bubblesTarget),
        linearOf(bubblesLinearLevel),
    ];
    const allBehind = () =>
        [0, 1, 2, 3]
            .flatMap((cauldron) => bubbleRows(cauldron).flatMap((bubble) => behind(...goals, cauldron, bubble)))
            .sort(furthestBehind);
    let queue = allBehind();
    if (!queue.length) return;
    onBubblesTab((menu) => {
        const owned = ownedItems(menu);
        let discount = gga.AchieveReg[108];
        const raise = (one, price) => {
            if (!buy(menu, one)) return;
            for (const [item, cost] of price) owned[item] -= cost;
            queue = [...queue.slice(1), ...behind(...goals, one.cauldron, one.bubble)].sort(furthestBehind);
        };
        const raised = buyCheapestFirst(
            () => {
                if (gga.AchieveReg[108] !== discount) {
                    discount = gga.AchieveReg[108];
                    queue = allBehind();
                }
                while (queue.length) {
                    const [one] = queue;
                    const price = priceOf(owned, one);
                    if (price) return [{ cost: one.done, buy: () => raise(one, price) }];
                    queue.shift();
                }
                return [];
            },
            () => Infinity
        );
        // The recount the game does after a buy, once for all of them (the hook in hooks/events232.js leaves it out).
        if (raised) ownedItems(menu);
    });
}

export const bubblesWaiting = () =>
    cheatConfig.automation.bubbles.some((entry) => entry.on) ? waiting() : "No bubble is switched on";

export const bubblesPicks = () => {
    const ids = [0, 1, 2, 3].flatMap((cauldron) => bubbleRows(cauldron).map((bubble) => `${cauldron}:${bubble}`));
    return [countOn("bubble", ids, cheatConfig.automation.bubbles)];
};

export function bubblesStatus() {
    const wait = bubblesWaiting();
    if (wait) return wait;
    const { bubbles: items, bubblesTarget: target, bubblesLinearLevel: linear } = cheatConfig.automation;
    const on = items.filter((entry) => entry.on).length;
    const level = linearOf(linear);
    const goals = `${targetOf(target)}%${level === null ? "" : ` or level ${level}`}`;
    const raising = `Raising ${on === 1 ? "1 bubble" : `${on} bubbles`} to ${goals}`;
    return bought ? `${raising}; ${bought === 1 ? "1 level" : `${bought} levels`} since it started` : raising;
}
