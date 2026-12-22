/**
 * W6 Sneaking, Ninja Knowledge: switched-on upgrades are bought with jade coins by the shared rule ("Save for
 * it", saving %), each up to its stop-at. They have no max level.
 *
 * Jade is Ninja[102][1], levels Ninja[103][i], rows cList.NinjaUpg (row 9 is a placeholder). The game has no callable
 * buy, so a buy repeats the Knowledge panel's click (minus its "i" tree redraw, which draws art on screen).
 * Settings: cheatConfig.automation.sneaking, one { id: "i", on, stopAt, save } per upgrade, and
 * cheatConfig.automation.sneakingSaving, how much of what it saves for the other upgrades may cost, in %.
 *
 * Like a player, it waits for the sneaking tutorial to open Ninja Knowledge: the panel's button takes no click while
 * the tutorial step Ninja[100][0] is below 0.08, the step that asks for the first Knowledge level.
 */

import { logDone } from "../../core/automations.js";
import { cList, events, gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { belowStopAt, buyCheapestFirst, countOn, inMap, nextGoal } from "./engine.js";

const ninja = (...args) => events(579)._customBlock_Ninja(...args);
const notate = (...args) => events(124)._customBlock_NotateNumber(...args);

let bought = 0; // levels bought since the automation turned on

const knowledgeOpen = () => gga.Ninja[100][0] >= 0.08;

// Rows 0-16 need their parent (NinjaUpg[i][9], patched at load by mastery; row 13 has none). Later rows need a level
// of the W7 Coral Reef upgrade Spelunk[13][3].
const isUnlocked = (i) =>
    i < 17 ? i === 13 || gga.Ninja[103][cList.NinjaUpg[i][9]] >= 1 : gga.Spelunk[13][3] > i - 17;

function buy(i) {
    // The engine only picks what the jade pays for, at this same price.
    gga.Ninja[102][1] -= ninja("JadeUpgCost", i, 0);
    gga.Ninja[103][i] = Math.round(gga.Ninja[103][i] + 1);
    // Talent 430 counts Knowledge levels and discounts their cost.
    const talents = gga.DNSM.h.CalcTalentMAP;
    talents.h[430] = (Number(talents.h[430]) || 0) + 1;
    if (i === 16) gga.Ninja[102][8] = ninja("NLbonuses", 16, 0); // Star Sweeping: refresh the daily revives
    if (i === 14 && gga.QuestComplete.h.Lafu_Shi3 === 0) gga.QuestStatus.h.Lafu_Shi3[1] = 1;
    bought++;
    logDone("Bought", cList.NinjaUpg[i][4], { to: gga.Ninja[103][i], many: "upgrades" });
}

function buyable() {
    const settings = new Map(cheatConfig.automation.sneaking.map((entry) => [String(entry.id), entry]));
    return cList.NinjaUpg.flatMap((row, i) => {
        const entry = settings.get(String(i));
        // Row 9, the placeholder, is its own parent, so it never unlocks.
        if (!entry?.on || !isUnlocked(i) || !belowStopAt(gga.Ninja[103][i], entry.stopAt)) return [];
        return [{ id: i, cost: ninja("JadeUpgCost", i, 0), save: Boolean(entry.save), buy: () => buy(i) }];
    });
}

// The Knowledge panel's own text: { is the bonus, } its multiplier, # dropped; Menagerie omni levels count on 0-16.
function bonusText(i, row) {
    const value = (gga.Ninja[103][i] + (i < 17 ? gga.Menagerie[7][i] : 0)) * row[5];
    return String(row[6])
        .split("{")
        .join(notate(value, "Big"))
        .split("}")
        .join(notate(1 + value / 100, "MultiplierInfo"))
        .split("#")
        .join("");
}

/** Jade and every upgrade, for World 6 › Sneaking › Automation (what it saves for is in its status). */
export function getAutomationSneaking() {
    return {
        jade: gga.Ninja[102][1],
        upgrades: cList.NinjaUpg.flatMap((row, i) => {
            if (i === 9) return [];
            const parent = Number(row[9]);
            return [
                {
                    id: i,
                    name: row[4],
                    bonus: bonusText(i, row),
                    level: gga.Ninja[103][i],
                    cost: ninja("JadeUpgCost", i, 0),
                    unlocked: isUnlocked(i),
                    // Row i is its own parent until mastery patches it.
                    unlockAt: i < 17 ? { parent: parent === i ? null : cList.NinjaUpg[parent][4] } : { reef: i - 16 },
                },
            ];
        }),
    };
}

export const startSneaking = () => {
    bought = 0;
};

export function runSneaking() {
    if (inMap() && knowledgeOpen())
        buyCheapestFirst(buyable, () => gga.Ninja[102][1], cheatConfig.automation.sneakingSaving);
}

export function sneakingWaiting() {
    if (!cheatConfig.automation.sneaking.some((entry) => entry.on)) return "No Ninja Knowledge upgrade is switched on";
    if (!inMap()) return "Waiting for a character to be in game";
    return knowledgeOpen() ? null : "Waiting for the sneaking tutorial to open Ninja Knowledge";
}

export const sneakingPicks = () => {
    const ids = [...cList.NinjaUpg.keys()].filter((i) => i !== 9);
    return [countOn("Ninja Knowledge upgrade", ids, cheatConfig.automation.sneaking)];
};

export function sneakingStatus() {
    const wait = sneakingWaiting();
    if (wait) return wait;
    const goal = nextGoal(buyable());
    const doing = goal
        ? `Saving for ${cList.NinjaUpg[goal.id][4].replace(/_/g, " ")} (${notate(goal.cost, "Big")} jade)`
        : "Buying cheapest first";
    if (!bought) return doing;
    return `${doing}; ${bought === 1 ? "1 level" : `${bought} levels`} bought since it started`;
}
