/**
 * Upgrade Vault: switched-on upgrades are bought a level at a time, cheapest first, with the current character's coins
 * (gga.Money), as the vault menu's buy button does; each up to its stop-at, or its max when it has none. Chest coins
 * (MoneyBANK) are never touched. A locked upgrade can be switched on ahead: it buys once the vault's total level
 * unlocks it. It waits while the vault menu is open (MenuType2 72), so it never buys under the player's cursor.
 *
 * Row i: cList.UpgradeVault[i] = [name, ..., [3] its account option (OLA[330 + it]), [4] base max, ..., [6] the vault
 * total that unlocks it, ..., [9] its bonus line]; its level gga.UpgVault[i]. Cost, max, total and how many rows are
 * unlocked come from the game's own Summoning blocks. The buy sits inline in the menu's click handler (ActorEvents_670
 * OwlEvent), so its steps are copied here, minus its sound and art.
 * Settings: cheatConfig.automation.vault, one { id: "i", on, stopAt } per upgrade.
 */

import { logDone } from "../../core/automations.js";
import { cList, events, gga } from "../../core/globals.js";
import { cheatConfig, cheatState } from "../../core/state.js";
import { belowStopAt, buyCheapestFirst, comma, countOn, inMap, notate } from "./engine.js";

const summoning = (name, i = 0) => events(579)._customBlock_Summoning(name, i, 0);
const notateGame = (...args) => events(124)._customBlock_NotateNumber(...args);
const menuOpen = () => gga.MenuType2 === 72;
const upgradeName = (i) => String(cList.UpgradeVault[i][0]).replace(/製.*$/, "").replace(/[$_]/g, " ").trim();

let bought = 0; // levels bought since the automation turned on
let last = null; // the latest buy: { name, level, time }

function buy(i) {
    // The engine only picks what the coins pay for, at this same price.
    gga.Money -= summoning("VaultUpgCost", i);
    gga.UpgVault[i] = Math.round(Number(gga.UpgVault[i]) + 1);
    const option = 330 + (Number(cList.UpgradeVault[i][3]) | 0);
    if (Number(gga.OptionsListAccount[option]) < 0.1) gga.OptionsListAccount[option] = 0.1;
    delete gga.DNSM.h.VaultTotLV; // the cached total, recounted on its next read
    if (gga.QuestComplete.h.Scripticus8 === 0) gga.QuestStatus.h.Scripticus8[2] = summoning("VaultUpgTotal");
    bought++;
    last = { name: upgradeName(i), level: gga.UpgVault[i], time: Date.now() };
    logDone("Bought", last.name, { to: last.level, many: "upgrades" });
}

function buyable() {
    const settings = new Map(cheatConfig.automation.vault.map((entry) => [String(entry.id), entry]));
    const unlocked = summoning("VaultUpgUNLOCKED");
    return cList.UpgradeVault.flatMap((_, i) => {
        const entry = settings.get(String(i));
        const level = Number(gga.UpgVault[i]);
        if (!entry?.on || i >= unlocked || !belowStopAt(level, entry.stopAt)) return [];
        if (level >= summoning("VaultUpgMaxLV", i)) return [];
        return [{ id: i, cost: summoning("VaultUpgCost", i), buy: () => buy(i) }];
    });
}

// The vault's own line for an upgrade: { its bonus, } its multiplier, ^ (Mining Payday) the bonus per power of ten
// ores mined, $ (Major Discount) the discount in %.
function bonusText(i) {
    const value = summoning("VaultUpgBonus", i);
    const discount = Math.round(1e4 * (1 - 1 / (1 + summoning("VaultUpgBonus", 13) / 100))) / 100;
    const ores = events(124)._customBlock_getLOG(Number(gga.OptionsListAccount[340]));
    const [first, second] = [cList.UpgradeVault[i][9], cList.UpgradeVault[i][10]].map(String);
    // The menu breaks a long line in two ("Sword, Heart," / "Target, and Shield Stamps"): a first line that stops
    // mid-sentence takes the second's sentences up to the first that needs another of the menu's numbers.
    let rest = "";
    if (second !== "_" && !/[.!?)]_*$/.test(first)) {
        const sentences = second.split(/(?<=[.!?])_/);
        const cut = sentences.findIndex((sentence) => /[$~&@^{}]/.test(sentence));
        rest = sentences.slice(0, cut < 0 ? sentences.length : cut).join("_");
    }
    return (rest ? `${first}_${rest}` : first)
        .split("^")
        .join(comma(value * ores))
        .split("$")
        .join(String(discount))
        .split("{")
        .join(value < 1e9 ? comma(value) : notateGame(value, "Big"))
        .split("}")
        .join(
            value < 1e9
                ? notateGame(1 + value / 100, "MultiplierInfo")
                      .split("#")
                      .join("")
                : notateGame(1 + value / 100, "Big")
        )
        .replace(/_+/g, " ")
        .trim();
}

// The vault total that unlocks row i: the game unlocks as many rows as there are unlock totals at or below the vault's
// total, so row i opens at the (i + 1)th smallest of them.
const unlockTotals = () => cList.UpgradeVault.map((row) => Number(row[6])).sort((a, b) => a - b);

export const startVault = () => {
    bought = 0;
    last = null;
};

export function runVault() {
    if (inMap() && !menuOpen()) buyCheapestFirst(buyable, () => gga.Money);
}

export function vaultWaiting() {
    if (!cheatConfig.automation.vault.some((entry) => entry.on)) return "No vault upgrade is switched on.";
    if (!inMap()) return "Waiting for a character to be in game.";
    return menuOpen() ? "Waiting for the vault to close." : null;
}

export const vaultPicks = () => [countOn("upgrade", [...cList.UpgradeVault.keys()], cheatConfig.automation.vault)];

export function vaultStatus() {
    const wait = vaultWaiting();
    if (wait) return wait;
    if (last) {
        const minutes = Math.floor((Date.now() - last.time) / 60000);
        const ago = minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
        const levels = bought === 1 ? "1 level" : `${bought} levels`;
        return `Bought ${last.name} to ${last.level}, ${ago} ago (${levels} since it started).`;
    }
    const next = buyable().reduce((best, item) => (!best || item.cost < best.cost ? item : best), null);
    if (!next) return "Switched-on upgrades are at their stop-at, maxed or locked.";
    return `Next: ${upgradeName(next.id)} for ${notate(next.cost)} coins.`;
}

/** For Automation › Upgrade Vault: the status, the character's coins and every upgrade. */
export function getAutomationVault() {
    const unlocked = summoning("VaultUpgUNLOCKED");
    const totals = unlockTotals();
    return {
        status: cheatState.automation.vault ? vaultStatus() : "Off",
        coins: gga.Money,
        total: summoning("VaultUpgTotal"),
        upgrades: cList.UpgradeVault.map((_, i) => ({
            id: i,
            name: upgradeName(i),
            bonus: bonusText(i),
            level: Number(gga.UpgVault[i]),
            max: summoning("VaultUpgMaxLV", i),
            cost: summoning("VaultUpgCost", i),
            unlocked: i < unlocked,
            unlockAt: totals[i],
        })),
    };
}
