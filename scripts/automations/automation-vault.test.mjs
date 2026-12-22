// Automation › Upgrade Vault (Lumi's picks, 2026-12-04): "automation vault" buys switched-on vault upgrades a level at
// a time, cheapest first, with the current character's coins (gga.Money, never the chest's MoneyBANK), as the vault
// menu's buy button does; each up to its stop-at, or its max when it has none. Locked upgrades can be switched on ahead
// and buy once unlocked. The vault menu open (MenuType2 72) pauses it.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

// Per row: base cost (a level costs base * (level + 1)), max level, the vault total that unlocks it. The unlock totals
// are out of order on purpose (the game's rows 5 and 6 are too: 80, then 75).
const COST = [10, 40, 25, 5, 1000];
const MAX = [5, 3, 10, 2, 1];
const UNLOCK = [0, 0, 0, 6, 4];
let totalReads; // VaultUpgTotal reads that found no cached total

const setVault = ({ money = 100, bank = 5000, levels = [0, 0, 0, 0, 0] } = {}) => {
    context["com.stencyl.Engine"].engine.scene = { name: "W1_Town" };
    Object.assign(gga.CustomLists.h, {
        MapName: Object.assign(Array(10).fill("Other"), { 2: "W1_Town" }),
        // [name, base cost, cost scale, account option, base max, ?, unlock total, ?, ?, bonus line, second line]
        UpgradeVault: COST.map((cost, i) => [
            i === 2 ? "Mining_Payday$_製" : `Upgrade_${i}`,
            String(cost),
            "1.1",
            String(i === 2 ? 1 : 0),
            String(MAX[i]),
            "1",
            String(UNLOCK[i]),
            "0",
            "0",
            ["+{%_Damage_and_}x_more", "+{%_Damage_and_}x_more", "Boosts_Coins_(Total:+^%)", "+{_Damage_for_"][i] ??
                "+{%_Damage",
            ["_", "_", "Go_mining!", "every_player._Total:+$%_DMG"][i] ?? "_",
        ]),
    });
    Object.assign(gga, {
        CurrentMap: 2,
        MenuType2: 0,
        Money: money,
        MoneyBANK: bank,
        UpgVault: [...levels],
        OptionsListAccount: Object.assign(Array(400).fill(0), { 331: 0.5, 340: 1000 }),
        DNSM: { h: {} },
        QuestComplete: { h: { Scripticus8: 0 } },
        QuestStatus: { h: { Scripticus8: [0, 0, 0] } },
    });
    totalReads = 0;
    // The game's blocks, simplified: the total is cached in DNSM until a buy deletes it, as the real one is.
    context["scripts.ActorEvents_579"]._customBlock_Summoning = (kind, i) => {
        if (kind === "VaultUpgCost") return COST[i] * (gga.UpgVault[i] + 1);
        if (kind === "VaultUpgMaxLV") return MAX[i];
        if (kind === "VaultUpgBonus") return 2 * gga.UpgVault[i];
        if (kind === "VaultUpgTotal") {
            if (!("VaultTotLV" in gga.DNSM.h)) {
                totalReads++;
                gga.DNSM.h.VaultTotLV = gga.UpgVault.reduce((sum, level) => sum + level, 0);
            }
            return gga.DNSM.h.VaultTotLV;
        }
        if (kind === "VaultUpgUNLOCKED") {
            const total = context["scripts.ActorEvents_579"]._customBlock_Summoning("VaultUpgTotal", 0, 0);
            return UNLOCK.filter((at) => total >= at).length;
        }
        return 0;
    };
    context["scripts.ActorEvents_124"]._customBlock_NotateNumber = (n, kind) =>
        kind === "Big" ? String(Math.round(n)) : `${n.toFixed(2)}#`;
    context["scripts.ActorEvents_124"]._customBlock_getLOG = (n) => Math.log10(n);
};
const setPicks = (items) => state.updateCheatConfig({ automation: { vault: items } });
const vault = () => getAutomations().find(({ id }) => id === "account.automation.vault");
const read = () => readComputed("automation", "vault").value;
const tick = () => mock.timers.tick(1000);
const turnOn = async () => {
    if (!vault().on) assert.equal((await cheat("automation vault")).ok, true);
};
const turnOff = async () => {
    if (vault().on) await cheat("automation vault");
};

test("off: nothing is bought, and the page reads every upgrade with its bonus, max, cost and lock", () => {
    setVault({ levels: [1, 0, 2, 0, 0] });
    setPicks([{ id: "0", on: true }]);
    tick();
    assert.deepEqual(gga.UpgVault, [1, 0, 2, 0, 0]);
    const value = read();
    assert.equal(value.status, "Off");
    assert.equal(value.coins, 100);
    assert.equal(value.total, 3);
    assert.deepEqual(
        value.upgrades.map(({ id, name, level, max, cost, unlocked, unlockAt }) => [
            id,
            name,
            level,
            max,
            cost,
            unlocked,
            unlockAt,
        ]),
        [
            [0, "Upgrade 0", 1, 5, 20, true, 0],
            [1, "Upgrade 1", 0, 3, 40, true, 0],
            [2, "Mining Payday", 2, 10, 75, true, 0],
            [3, "Upgrade 3", 0, 2, 5, false, 4],
            [4, "Upgrade 4", 0, 1, 1000, false, 6],
        ],
        "a row unlocks at the (i + 1)th smallest unlock total: the game counts the totals at or below the vault's"
    );
    assert.equal(value.upgrades[0].bonus, "+2% Damage and 1.02x more", "the menu's line, its # dropped");
    assert.equal(value.upgrades[2].bonus, "Boosts Coins (Total:+12%)", "^ is the bonus per power of ten ores");
    assert.equal(
        value.upgrades[3].bonus,
        "+0 Damage for every player.",
        "a line the menu breaks in two is joined, up to a sentence needing another number"
    );
});

test("buys the cheapest switched-on upgrade first, a level at a time, from the character's coins only", async () => {
    setVault({ money: 100 });
    setPicks([
        { id: "0", on: true },
        { id: "1", on: true },
        { id: "2", on: true },
    ]);
    await turnOn();
    assert.equal(vault().status, "Next: Upgrade 0 for 10 coins.");
    tick();
    // 10 (row 0 lv1), 20 (row 0 lv2), 25 (row 2 lv1): 55 spent; then 30 (row 0) leaves 15; 40 and 50 don't fit.
    assert.deepEqual(gga.UpgVault, [3, 0, 1, 0, 0]);
    assert.equal(gga.Money, 100 - 10 - 20 - 25 - 30);
    assert.equal(gga.MoneyBANK, 5000, "chest coins are never touched");
    assert.equal(gga.OptionsListAccount[330], 0.1, "the buy marks the row's account option, as the button does");
    assert.equal(gga.OptionsListAccount[331], 0.5, "an option already at .1 or more stays (Mining Payday's)");
    assert.equal(gga.QuestStatus.h.Scripticus8[2], 4, "Scripticus's vault quest counts the new total");
    assert.equal(vault().status, "Bought Upgrade 0 to 3, 0m ago (4 levels since it started).");
    assert.deepEqual(didOf("account.automation.vault"), ["Bought Upgrade 0 to 3", "Bought Mining Payday to 1"]);
    assert.deepEqual(standsOf("account.automation.vault").picks, [{ what: "upgrade", on: 3, total: 5 }]);
    await turnOff();
});

test("stops at the stop-at, or at the max when it has none", async () => {
    setVault({ money: 10000 });
    setPicks([
        { id: "0", on: true, stopAt: 2 },
        { id: "1", on: true },
    ]);
    await turnOn();
    tick();
    assert.deepEqual(gga.UpgVault, [2, 3, 0, 0, 0], "row 0 at its stop-at 2, row 1 at its max 3");
    const after = gga.Money;
    tick();
    assert.equal(gga.Money, after, "nothing more to buy");
    assert.equal(vault().status, "Bought Upgrade 1 to 3, 0m ago (5 levels since it started).");
    await turnOff();
    setPicks([{ id: "0", on: true, stopAt: 2 }]);
    await turnOn();
    assert.equal(vault().status, "Switched-on upgrades are at their stop-at, maxed or locked.");
    await turnOff();
});

test("a locked upgrade switched on ahead waits, then buys once the vault total unlocks it", async () => {
    setVault({ money: 10000 });
    setPicks([{ id: "3", on: true }]);
    await turnOn();
    tick();
    assert.deepEqual(gga.UpgVault, [0, 0, 0, 0, 0], "rows 3 and 4 are locked at total 0");
    assert.equal(vault().status, "Switched-on upgrades are at their stop-at, maxed or locked.");

    // Levels of row 2 raise the total: at 4 the game counts four unlock totals (0, 0, 0, 4), so row 3 opens.
    setPicks([
        { id: "3", on: true },
        { id: "2", on: true, stopAt: 6 },
    ]);
    tick();
    assert.deepEqual(
        gga.UpgVault,
        [0, 0, 6, 2, 0],
        "each buy deletes the cached total, so row 3 opens mid-tick, cheapest first"
    );
    assert.ok(totalReads > 1, "the total was recounted after buys");
    await turnOff();
});

test("the vault menu open pauses it; outside a map nothing is bought", async () => {
    setVault({ money: 1000 });
    setPicks([{ id: "0", on: true }]);
    await turnOn();
    gga.MenuType2 = 72;
    tick();
    assert.deepEqual(gga.UpgVault, [0, 0, 0, 0, 0]);
    assert.equal(vault().status, "Waiting for the vault to close.");
    gga.MenuType2 = 0;
    context["com.stencyl.Engine"].engine.scene = { name: "PlayerSelect" };
    tick();
    assert.deepEqual(gga.UpgVault, [0, 0, 0, 0, 0]);
    assert.equal(vault().status, "Waiting for a character to be in game.");
    context["com.stencyl.Engine"].engine.scene = { name: "W1_Town" };
    tick();
    assert.equal(gga.UpgVault[0], 5);
    await turnOff();
});

test("nothing switched on says so", async () => {
    setVault();
    setPicks([{ id: "0", on: false }]);
    await turnOn();
    tick();
    assert.deepEqual(gga.UpgVault, [0, 0, 0, 0, 0]);
    assert.equal(vault().status, "No vault upgrade is switched on.");
    await turnOff();
});
