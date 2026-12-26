// Automation › Advice Fish (#766): "automation advicefish" buys the switched-on Advice Fish upgrades with the current
// character's coins by the shared rule ("Save for it", saving %), each up to its stop-at, only once every character's
// levels together unlock it, at the game's own price, and has the game count its cached bonuses again.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

const BASE = [10, 100, 1000];
let counted; // how often the game counted the bonuses again

const setGame = ({ money = 100, levels = [0, 0, 0], unlocked = [1, 1, 1] } = {}) => {
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    gga.CustomLists.h.MapName = Object.assign(Array(10).fill("Other"), { 3: "Town" });
    gga.CustomLists.h.Spelunky = Object.assign(Array(20).fill([]), {
        18: BASE.map((_, i) => `Advice_on_Thing_${i},Do_it._@_${i === 1 ? "}x_EXP" : "+{%_Gain"},20,3,filler`),
    });
    const spelunk = Array.from({ length: 20 }, () => []);
    spelunk[11] = [...levels];
    Object.assign(gga, {
        CurrentMap: 3,
        Money: money,
        MoneyBANK: 1e9,
        Spelunk: spelunk,
        KillsLeft2Advance: Array.from({ length: 300 }, () => [0]),
    });
    counted = 0;
    context["scripts.ActorEvents_579"]._customBlock_Spelunk = (kind, i) => {
        const level = Number(gga.Spelunk[11][i]) || 0;
        if (kind === "BigFishCost") return BASE[i] * 2 ** level;
        if (kind === "isBigFishUpgUnlocked") return unlocked[i];
        if (kind === "BigFishUpgLVREQ") return 4000 + 300 * i;
        if (kind === "BigFishBonuses") return i === -1 ? counted++ : (20 * level) / (100 + level);
        return 0;
    };
};
const setItems = (items, saving = 10) =>
    state.updateCheatConfig({ automation: { advicefish: items, advicefishSaving: saving } });
const fish = () => getAutomations().find(({ id }) => id === "w7.automation.advicefish");
const tick = () => mock.timers.tick(1000);
const turnOn = async () => {
    if (!fish().on) assert.equal((await cheat("automation advicefish")).ok, true);
};

test("it buys what is switched on with the character's coins, up to the stop-at, and refreshes the bonuses", async () => {
    setGame({ money: 100 });
    setItems([
        { id: "0", on: true, stopAt: 2 },
        { id: "1", on: false },
    ]);
    await turnOn();
    tick();
    assert.deepEqual(gga.Spelunk[11], [2, 0, 0], "10 + 20, then its stop-at");
    assert.equal(gga.Money, 70);
    assert.equal(gga.MoneyBANK, 1e9, "the chest's coins stay");
    assert.equal(counted, 2, "once a buy");
    assert.deepEqual(didOf("w7.automation.advicefish"), ["Bought Advice on Thing 0 to 2"]);
    assert.deepEqual(standsOf("w7.automation.advicefish").picks, [{ what: "upgrade", on: 1, total: 3 }]);
});

test("a locked one waits, and nothing buys that the coins don't pay for", async () => {
    setGame({ money: 999, unlocked: [1, 0, 1] });
    setItems([
        { id: "1", on: true },
        { id: "2", on: true },
    ]);
    await turnOn();
    tick();
    assert.deepEqual(gga.Spelunk[11], [0, 0, 0]);
    assert.equal(gga.Money, 999);
});

test("while it saves for one, the others buy only what costs little beside it", async () => {
    setGame({ money: 990 });
    setItems(
        [
            { id: "0", on: true },
            { id: "2", on: true, save: true },
        ],
        2 // up to 20 coins
    );
    await turnOn();
    tick();
    assert.deepEqual(gga.Spelunk[11], [2, 0, 0], "10 and 20; 40 is over 2% of 1000");
    assert.match(fish().status, /^Saving for Advice on Thing 2, 1K coins/);
    gga.Money = 1000;
    tick();
    assert.equal(gga.Spelunk[11][2], 1);
});

test("its status says why nothing buys", async () => {
    setGame();
    setItems([]);
    await turnOn();
    assert.equal(fish().status, "No upgrade is switched on");
    setItems([{ id: "0", on: true }]);
    context["com.stencyl.Engine"].engine.scene = { name: "Select" };
    assert.equal(fish().status, "Waiting for a character to be in game");
    tick();
    assert.equal(gga.Spelunk[11][0], 0);
});

test("a character who hasn't reached World 7 buys nothing, though the game never locks the first one", async () => {
    setGame({ money: 1e6 });
    gga.KillsLeft2Advance[250][0] = 40;
    setItems([{ id: "0", on: true }]);
    await turnOn();
    tick();
    assert.deepEqual(gga.Spelunk[11], [0, 0, 0]);
    assert.equal(fish().status, "Waiting for a character who has reached World 7");
    gga.KillsLeft2Advance[250][0] = 0;
    tick();
    assert.ok(gga.Spelunk[11][0] > 0);
});

test("the page's read has the coins and every upgrade with its bonus, price and lock", () => {
    setGame({ money: 123, levels: [100, 100, 0], unlocked: [1, 1, 0] });
    const { currencies, upgrades } = readComputed("automation", "advicefish").value;
    assert.equal(currencies[0].owned, 123);
    assert.deepEqual(
        upgrades.map(({ name, level, max, open, unlockAt, bonus }) => [name, level, max, open, unlockAt, bonus]),
        [
            ["Advice_on_Thing_0", 100, null, true, 4000, "+10% Gain"],
            ["Advice_on_Thing_1", 100, null, true, 4300, "1.1x EXP"],
            ["Advice_on_Thing_2", 0, null, false, 4600, "+0% Gain"],
        ]
    );
});
