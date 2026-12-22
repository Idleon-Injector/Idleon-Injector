// Automation (#443): "automation fountain" claims the W5 Hole Fountain's full coin stacks and buys its switched-on
// upgrades with coins, the way the Fountain's stack click and buy button do: each coin saving and buying on its own
// ("Save for it" and its own saving %, like Summoning), up to each stop-at, only upgrades the Fountain lets a click buy,
// only while a character is in game and the Fountain's menu is closed (Lumi's pick 2026-12-07).
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

const BRONZE = 30;
const SILVER = 31;
const GOLD = 32;

// HoleFountUPG rows as the game splits them: [name, parent, x,y, coin, base cost, growth, bonus per level, line].
const row = (name, parent, coin, base, line = "+{%_bonus") => [name, parent, "0,0", coin, base, 2, 1, line];
const water = (w) => Array.from({ length: 20 }, (_, n) => row(`Filler_${w}_${n}`, 9, w === 0 ? 0 : 3 + w, 1_000_000));
let lists;
let caverns; // CavernsOwned: the Fountain is cavern 15
let stackBonus; // B_UPG 95: % more per coin in the stack
let luckyChance;
let values; // Fount_CurrencyTotValue per coin, where it isn't 10 * (coin + 1)
const recounts = [];
const cavernEvents = []; // the cavern menu events the automation ran ("e3", "d")
const rolls = []; // the next randomFloat() results; 0.99 once they run out (no luck)

const setFountain = () => {
    context["com.stencyl.Engine"].engine.scene = { name: "Hole" };
    lists = [water(0), water(1), water(2)];
    lists[0][0] = row("Yellow_Water", 6, 2, 1000, "Unlock_Yellow_Water._Tap_the_button._Also,_}x_Currency_Value");
    lists[0][1] = row("Currency_Booster_I", -1, 2, 15);
    lists[0][2] = row(
        "Penny_Lane",
        9,
        0,
        10,
        "Increases_the_value_of_Bronze_Coins._@_All_bronze_coins_you_find_have_a_base_value_of_$_@___@_Your_total_Currency_multi:_@_^_@_(Affects_value_of_all_Fountain_money)"
    );
    lists[0][3] = row("Nickel_and_Diming", 9, 1, 20);
    lists[0][9] = row(
        "Fountain_Filling",
        -1,
        0,
        5,
        "Every_time_the_fountain_fills_up,_it_creates_a_new_coin._@_This_will_happen_in_$_@___@_From_empty,_it_takes:_@_#_to_fill"
    );
    lists[0][10] = row(
        "Extra_Space",
        2,
        0,
        50,
        "Coins_can_appear_in_$_different_areas_on_the_ground._@_This_means_your_current_max_coin_capacity_is_#_coins"
    );
    lists[0][12] = row(
        "Water_Bender",
        9,
        0,
        40,
        "The_fountain_fills_up_$x_faster_while_you_are_actively_standing_in_this_cavern_specifically._@_"
    );
    lists[1][1] = row("Currency_Booster_II", -1, 5, 1);
    Object.assign(gga.CustomLists.h, {
        HoleFountUPG: lists,
        MapName: Object.assign(Array(300).fill("Other"), { 216: "Hole" }),
    });
    Object.assign(gga, {
        CurrentMap: 216,
        MenuType2: 0,
        UserInfo: ["Me"],
        GetPlayersUsernames: ["Other", "Me"],
        DNSM: { h: {} },
    });
    gga.Holes = Array.from({ length: 35 }, () => []);
    gga.Holes[0] = [15, 3]; // the other character stands in the Fountain, this one in cavern 3
    gga.Holes[9] = Array(40).fill(0);
    gga.Holes[29] = Array.from({ length: 16 }, () => []);
    gga.Holes[30] = Array(9).fill(0);
    gga.Holes[31] = [Array(20).fill(0), Array(20).fill(0), Array(20).fill(0)];
    gga.Holes[34] = Array(16).fill(0);
    caverns = 16;
    stackBonus = 0;
    luckyChance = 0;
    values = {};
    recounts.length = 0;
    rolls.length = 0;
    cavernEvents.length = 0;
    // The cavern menus' behavior: its stack click "e<s>" claims as the copied steps do (here: just empties the stack).
    const menu = {
        _TRIGGEREDtext: "",
        _customEvent_CavernStuffz3() {
            cavernEvents.push(this._TRIGGEREDtext);
            const s = /^e(\d+)$/.exec(this._TRIGGEREDtext)?.[1];
            if (s !== undefined) gga.Holes[29][s] = [];
        },
    };
    gga.PixelHelperActor[25] = { behaviors: { getBehavior: (name) => name === "ActorEvents_670" && menu } };
    // The game's number styles, close enough to tell apart.
    context["scripts.ActorEvents_189"]._customBlock_CommaNotation = (n) => n.toLocaleString("en-US");
    context["scripts.ActorEvents_124"]._customBlock_NotateNumber = (n, style) =>
        style === "MultiplierInfo" ? `${Math.round(100 * n) / 100}#` : `${n}!`;
    context["scripts.ActorEvents_124"]._customBlock_getLOG = Math.log10;
    context["scripts.ActorEvents_266"]._customBlock_TimerDisplay = (seconds) => `${Math.round(seconds)}s`;
    context["com.stencyl.behavior.Script"].randomFloat = () => rolls.shift() ?? 0.99;
    const events = context["scripts.ActorEvents_579"];
    events._customBlock_Holes = (kind, a) => {
        if (kind === "CavernsOwned") return caverns;
        if (kind === "B_UPG" && a === 95) return stackBonus;
        return 0;
    };
    // The game's Fountain functions, as N.js has them, over the fake lists.
    events._customBlock_Holes2 = (kind, a, b) => {
        const levels = gga.Holes[31];
        if (kind === "Cost_FountainUPG") return lists[a][b][4] * 2 ** levels[a][b];
        if (kind === "Fountain_WatersOwned") return Math.min(2, levels.filter((list) => list[0] >= 1).length);
        if (kind === "Fountain_UpgUnlocked") {
            const parent = lists[a][b][1];
            if (parent === -1 || levels[a][parent] >= 10) return 1;
            return a === 0 && (b === 14 || b === 2) && levels[a][parent] >= 1 ? 1 : 0;
        }
        if (kind === "Fountain_BonTOT") {
            if (a === -1) recounts.push(levels.map((list) => list.join()).join("|"));
            return a === -1 ? 0 : levels[a][b] * lists[a][b][6];
        }
        if (kind === "SpacesOwned") return 4;
        if (kind === "MaxStackSize") return 3;
        if (kind === "MaxCoinz") return 12;
        if (kind === "Fount_CurrencyBaseValue") return 5 * (a + 1);
        if (kind === "Fount_CurrencyALLmulti") return 1.5;
        if (kind === "FountainBar_REQ") return 100;
        if (kind === "FountainBar_Speed") return 2;
        if (kind === "FountainBar_ActiveSpdMulti") return 1.25;
        if (kind === "Fount_CurrencyTotValue") return values[a] ?? 10 * (a + 1);
        if (kind === "Fount_RoyalMulti") return 5;
        if (kind === "Fount_LuckyCoinChance") return luckyChance;
        return 0;
    };
};

// The saving %: one for every coin, or the list of 9.
const setPicks = (items, saving = 10) =>
    state.updateCheatConfig({
        automation: { fountain: items, fountainSaving: Array.isArray(saving) ? saving : Array(9).fill(saving) },
    });
const fountain = () => getAutomations().find(({ id }) => id === "w5.automation.fountain");
const run = async (items, saving) => {
    setPicks(items, saving);
    await cheat("automation fountain", true);
    mock.timers.tick(1000);
    await cheat("automation fountain", false);
};
const id = (w, n) => 20 * w + n;

test("the Fountain tab reads the coins, what each saves for, the stacks and every upgrade with its lock", () => {
    setFountain();
    gga.Holes[9][BRONZE] = 100;
    gga.Holes[29][0] = [0, 0, 0];
    gga.Holes[29][1] = [0];
    gga.Holes[29][5] = [0, 0, 0]; // past SpacesOwned: not one of the Fountain's stacks
    setPicks([{ id: id(0, 9), on: true, save: true }]);
    const data = readComputed("automation", "fountain").value;
    assert.equal(data.waiting, null);
    assert.deepEqual(data.stacks, { full: 1, spaces: 4, size: 3 });
    assert.deepEqual(data.currencies.slice(0, 3), [
        { name: "bronze", owned: 100, goal: { id: id(0, 9), cost: 5 } },
        { name: "silver", owned: 0, goal: null },
        { name: "gold", owned: 0, goal: null },
    ]);
    assert.equal(data.upgrades.length, 60);
    const pick = (w, n) => data.upgrades.find((upgrade) => upgrade.id === id(w, n));
    assert.deepEqual(
        ["name", "currency", "level", "max", "cost", "open", "water", "lock"].map((key) => pick(0, 9)[key]),
        ["Fountain_Filling", "bronze", 0, null, 5, true, 0, undefined],
        "no max level: the Fountain sets none"
    );
    assert.deepEqual(pick(0, 3).lock, { name: "Fountain_Filling", level: 10 });
    assert.deepEqual(pick(0, 2).lock, { name: "Fountain_Filling", level: 1 }, "Penny Lane opens at its parent's 1st");
    assert.deepEqual(pick(1, 1).lock, { name: "Yellow_Water", level: 1 }, "Yellow Water opens the second water");
    // The lines as the Fountain's menu fills them in, its parts made one line.
    assert.equal(pick(0, 0).bonus, "Unlock Yellow Water. Tap the button. Also, 1x Currency Value");
    assert.equal(pick(0, 1).bonus, "+0% bonus");
    assert.equal(
        pick(0, 2).bonus,
        "Increases the value of Bronze Coins. All bronze coins you find have a base value of 5. Your total Currency multi: 1.5x",
        "the part without a number is left out"
    );
    assert.equal(
        pick(0, 9).bonus,
        "Every time the fountain fills up, it creates a new coin. This will happen in 40s. From empty, it takes: 50s to fill"
    );
    assert.equal(
        pick(0, 10).bonus,
        "Coins can appear in 4 different areas on the ground. This means your current max coin capacity is 12 coins"
    );
    assert.equal(
        pick(0, 12).bonus,
        "The fountain fills up 1.25x faster while you are actively standing in this cavern specifically. While you're active here, the fountain fills every 40s"
    );
    lists[2][2] = row(
        "Moolahleluja",
        12,
        6,
        1,
        "You_can_now_find_Moolah_Stacks._@_All_moolah_stacks_you_find_have_a_base_value_of_$,_but_only_get_鉢(Total_Currency_Multi)_which_is:_@_^"
    );
    assert.equal(
        readComputed("automation", "fountain").value.upgrades[42].bonus,
        "You can now find Moolah Stacks. All moolah stacks you find have a base value of 35, but only get √(Total Currency Multi) which is: 1.224744871391589!x",
        "Green Water's coins: the root of the multi, drawn as the game's font does"
    );
    lists[0][5] = row("Stackin'_Silver", 9, 2, 1, "A_number_this_version_doesn't_know:_$");
    assert.equal(
        readComputed("automation", "fountain").value.upgrades[5].bonus,
        "",
        "a part with a number it can't fill is left out"
    );

    caverns = 15;
    assert.deepEqual(readComputed("automation", "fountain").value.upgrades[9].lock, { cavern: true });
    assert.equal(readComputed("automation", "fountain").value.waiting, "The Fountain isn't unlocked yet");
});

test("it buys switched-on upgrades cheapest first with their own coin, as the buy button does", async () => {
    setFountain();
    gga.Holes[9][BRONZE] = 100;
    gga.Holes[9][GOLD] = 50;
    gga.Holes[31][0][9] = 10; // Fountain Filling opens Penny Lane and Nickel and Diming
    setPicks([
        { id: id(0, 2), on: true },
        { id: id(0, 1), on: true },
        { id: id(0, 12), on: false },
        { id: id(0, 9), on: false },
    ]);
    await cheat("automation fountain", true);
    assert.equal(fountain().label, "Fountain");
    mock.timers.tick(1000);
    // Bronze 100: Penny Lane 10, 20, 40 = 70, then 80 is more than the 30 left. Gold 50: Booster 15, 30 = 45.
    assert.equal(gga.Holes[31][0][2], 3);
    assert.equal(gga.Holes[31][0][1], 2);
    assert.equal(gga.Holes[9][BRONZE], 30);
    assert.equal(gga.Holes[9][GOLD], 5);
    assert.equal(gga.Holes[31][0][12], 0, "switched off: untouched though Bronze pays for it");
    assert.equal(gga.Holes[31][0][9], 10, "switched off: untouched");
    assert.equal(recounts.length, 5, "each buy recounts the cached bonuses, as the button does");
    assert.equal(fountain().status, "Buying 2 upgrades; 5 levels bought since it started");
    assert.deepEqual(didOf("w5.automation.fountain"), ["Bought Penny Lane to 3", "Bought Currency Booster I to 2"]);
    assert.deepEqual(standsOf("w5.automation.fountain").picks, [{ what: "upgrade", on: 2, total: 60 }]);

    mock.timers.tick(1000);
    assert.equal(gga.Holes[31][0][2], 3, "nothing more is affordable");
    await cheat("automation fountain", false);
});

test("stop-at: at it nothing buys, below it buys up to it, empty buys while the coins last", async () => {
    setFountain();
    gga.Holes[9][BRONZE] = 1e9;
    gga.Holes[31][0][9] = 10;
    gga.Holes[31][0][2] = 4;
    await run([{ id: id(0, 2), on: true, stopAt: 4 }]);
    assert.equal(gga.Holes[31][0][2], 4, "at the stop-at");
    await run([{ id: id(0, 2), on: true, stopAt: 2 }]);
    assert.equal(gga.Holes[31][0][2], 4, "above the stop-at: never lowered, never bought");
    await run([{ id: id(0, 2), on: true, stopAt: 7.5 }]);
    assert.equal(gga.Holes[31][0][2], 7, "below: up to it (a fraction stops below)");
    gga.Holes[9][BRONZE] = 10 * (2 ** 7 + 2 ** 8 + 2 ** 9);
    await run([{ id: id(0, 2), on: true }]);
    assert.equal(gga.Holes[31][0][2], 10, "empty: no limit but the coins");
    assert.equal(gga.Holes[9][BRONZE], 0);
});

test("not enough coins buys nothing and spends nothing", async () => {
    setFountain();
    gga.Holes[9][BRONZE] = 4;
    await run([{ id: id(0, 9), on: true }]);
    assert.equal(gga.Holes[31][0][9], 0);
    assert.equal(gga.Holes[9][BRONZE], 4);
    assert.equal(recounts.length, 0);
});

test("Save for it: the others are bought first only while each costs at most the saving % of the goal", async () => {
    setFountain();
    gga.Holes[9][BRONZE] = 39;
    gga.Holes[31][0][9] = 10;
    // Water Bender (40) is the goal; at 25% Penny Lane (10, then 20) may go first while it costs at most 10.
    await run(
        [
            { id: id(0, 12), on: true, save: true },
            { id: id(0, 2), on: true },
        ],
        25
    );
    assert.deepEqual([gga.Holes[31][0][2], gga.Holes[31][0][12], gga.Holes[9][BRONZE]], [1, 0, 29]);
});

test("each coin saves with its own saving %", async () => {
    setFountain();
    gga.Holes[9][BRONZE] = 39;
    gga.Holes[9][GOLD] = 30;
    gga.Holes[31][0][9] = 10;
    lists[0][19] = row("Mythril_Transience", -1, 2, 40);
    // Bronze at 0% only saves for Water Bender (40); gold at 50% buys Currency Booster I (15) while saving for
    // Mythril Transience (40). One % for both would hold one of them up.
    await run(
        [
            { id: id(0, 12), on: true, save: true },
            { id: id(0, 2), on: true },
            { id: id(0, 19), on: true, save: true },
            { id: id(0, 1), on: true },
        ],
        [0, 10, 50, 10, 10, 10, 10, 10, 10]
    );
    assert.deepEqual([gga.Holes[31][0][2], gga.Holes[9][BRONZE]], [0, 39], "bronze: 0%, Penny Lane (10) waits");
    assert.deepEqual([gga.Holes[31][0][1], gga.Holes[9][GOLD]], [1, 15], "gold: 50%, Booster I bought");
});

test("a locked upgrade switched on waits for its unlock, then buys", async () => {
    setFountain();
    gga.Holes[9][BRONZE] = 1e9;
    gga.Holes[9][SILVER] = 1e9;
    gga.Holes[31][0][9] = 9;
    await run([{ id: id(0, 3), on: true }]);
    assert.equal(gga.Holes[31][0][3], 0, "its parent is at 9 of 10");
    setPicks([
        { id: id(0, 3), on: true, stopAt: 1 },
        { id: id(0, 9), on: true, stopAt: 10 },
    ]);
    await cheat("automation fountain", true);
    mock.timers.tick(2000);
    await cheat("automation fountain", false);
    assert.deepEqual([gga.Holes[31][0][9], gga.Holes[31][0][3]], [10, 1], "the parent's 10th opens it");

    gga.Holes[9][35] = 1e9; // treasury, the second water's coin here
    await run([{ id: id(1, 1), on: true }]);
    assert.equal(gga.Holes[31][1][1], 0, "the second water waits for Yellow Water");
    gga.Holes[31][0][0] = 1;
    await run([{ id: id(1, 1), on: true, stopAt: 1 }]);
    assert.equal(gga.Holes[31][1][1], 1);
});

test("it claims every full stack the way a click does and leaves the rest", async () => {
    setFountain();
    stackBonus = 10; // +10% per coin in the stack
    gga.Holes[29][0] = [0, 1, 0]; // full
    gga.Holes[29][1] = [2, 2]; // partial
    gga.Holes[29][2] = [1, 1, 1, 1]; // fuller than full (a size that was lowered)
    gga.Holes[29][5] = [0, 0, 0]; // past the 4 spaces owned
    gga.Holes[34][2] = 1; // royal
    gga.Holes[34][1] = 1;
    luckyChance = 0.5;
    rolls.push(0.4, 0.6, 0.6); // the first coin of stack 0 is lucky
    await run([]);
    // Stack 0: bronze 10 and 10, silver 20, each x1.3 for 3 coins.
    assert.equal(gga.Holes[9][BRONZE], 26);
    // Stack 2: four silver at 20 x1.4, each again x(5 - 1) for the crown: 4 * 28 * 5.
    assert.equal(gga.Holes[9][SILVER], 26 + 560);
    assert.deepEqual(gga.Holes[30].slice(0, 2), [1, 0], "a lucky bronze coin");
    assert.deepEqual(
        [0, 1, 2, 5].map((s) => gga.Holes[29][s].length),
        [0, 2, 0, 3]
    );
    assert.deepEqual([gga.Holes[34][1], gga.Holes[34][2]], [1, 0], "a claimed stack loses its crown");
    assert.equal(gga.Holes[9][GOLD], 0, "the partial stack stays");
});

test("a full stack with a coin worth less than 0 is left, and the status says which", async () => {
    // Skilluck past +100% with no LUCKY silver coin yet: silver is worth less than 0, and a claim would take silver away.
    setFountain();
    values[1] = -12.5;
    gga.Holes[9][SILVER] = 93;
    gga.Holes[29][0] = [1, 1, 1];
    gga.Holes[29][1] = [0, 1, 0]; // one silver among bronze
    gga.Holes[29][2] = [0, 0, 0];
    setPicks([]);
    await cheat("automation fountain", true);
    mock.timers.tick(1000);
    assert.equal(gga.Holes[9][SILVER], 93, "no silver taken");
    assert.deepEqual(gga.Holes[29][0], [1, 1, 1]);
    assert.deepEqual(gga.Holes[29][1], [0, 1, 0]);
    assert.equal(gga.Holes[9][BRONZE], 30, "the bronze stack is claimed");
    assert.equal(
        fountain().status,
        "No upgrade is switched on; 1 full stack claimed since it started. Full silver stacks are left: worth less than 0 until a LUCKY one"
    );
    // A LUCKY silver coin makes silver worth something again: its stacks are claimed and the note goes.
    values[1] = 7.5;
    mock.timers.tick(1000);
    assert.equal(gga.Holes[9][SILVER], 93 + 3 * 7.5 + 7.5);
    assert.equal(fountain().status, "No upgrade is switched on; 3 full stacks claimed since it started");
    await cheat("automation fountain", false);
});

test("claimed coins pay for buys in the same tick, and the status counts both", async () => {
    setFountain();
    gga.Holes[29][0] = [0, 0, 0];
    setPicks([{ id: id(0, 9), on: true }]);
    await cheat("automation fountain", true);
    assert.equal(fountain().status, "Buying 1 upgrade");
    mock.timers.tick(1000);
    assert.equal(gga.Holes[31][0][9], 2, "30 bronze: 5 and 10");
    assert.equal(fountain().status, "Buying 1 upgrade; 2 levels bought, 1 full stack claimed since it started");
    await cheat("automation fountain", false);
    setPicks([]);
    await cheat("automation fountain", true);
    gga.Holes[29][0] = [0, 0, 0];
    mock.timers.tick(1000);
    assert.equal(fountain().status, "No upgrade is switched on; 1 full stack claimed since it started");
    await cheat("automation fountain", false);
});

test("it waits while the Fountain's menu is open, outside the game, and while it is locked", async () => {
    const untouched = async (status) => {
        gga.Holes[9][BRONZE] = 100;
        gga.Holes[29][0] = [0, 0, 0];
        setPicks([{ id: id(0, 9), on: true }]);
        await cheat("automation fountain", true);
        mock.timers.tick(1000);
        assert.equal(fountain().status, status);
        await cheat("automation fountain", false);
        assert.equal(gga.Holes[31][0][9], 0);
        assert.equal(gga.Holes[29][0].length, 3);
    };
    setFountain();
    gga.Holes[0][1] = 15;
    gga.MenuType2 = 69;
    await untouched("Paused while the Fountain is open");
    assert.equal(readComputed("automation", "fountain").value.waiting, "Paused while the Fountain is open");
    assert.deepEqual(cavernEvents, []);

    setFountain();
    gga.Holes[0][1] = 3;
    gga.MenuType2 = 69; // another cavern's menu
    await run([]);
    assert.equal(gga.Holes[29][0].length, 0, "another cavern's menu doesn't hold the Fountain up");

    setFountain();
    gga.Holes[0][1] = 15;
    gga.CurrentMap = 3; // the last cavern it stood in, but it is elsewhere now
    gga.CustomLists.h.MapName[3] = "Hole";
    await run([{ id: id(0, 9), on: true }]);
    assert.equal(gga.Holes[31][0][9], 0, "no coins yet; nothing to buy");
    gga.Holes[9][BRONZE] = 5;
    await run([{ id: id(0, 9), on: true }]);
    assert.equal(gga.Holes[31][0][9], 1, "away from the Hole it runs");

    setFountain();
    context["com.stencyl.Engine"].engine.scene = { name: "Title" };
    await untouched("Waiting for a character to be in game");

    setFountain();
    caverns = 15;
    await untouched("The Fountain isn't unlocked yet");
});

test("in the Fountain's cavern with its menu closed it claims through the stack click and draws a new stack", async () => {
    setFountain();
    gga.Holes[0][1] = 15;
    gga.Holes[29][0] = [0, 0, 0];
    gga.Holes[29][2] = [0, 0, 0];
    gga.Holes[29][1] = [0];
    gga.Holes[9][BRONZE] = 100;
    gga.Holes[31][0][9] = 10;
    gga.Holes[31][0][2] = 10; // Penny Lane at 10 opens Extra Space (50)
    setPicks([{ id: id(0, 10), on: true, stopAt: 1 }]);
    await cheat("automation fountain", true);
    mock.timers.tick(1000);
    assert.equal(fountain().status, "Buying 1 upgrade; 1 level bought, 2 full stacks claimed since it started");
    await cheat("automation fountain", false);
    assert.deepEqual(
        cavernEvents,
        ["e0", "e2", "d"],
        "the clicks take the coins off the screen; d draws the new stack"
    );
    assert.equal(gga.Holes[29][1].length, 1, "the partial stack stays");
    assert.equal(gga.Holes[31][0][10], 1);

    setFountain();
    gga.CurrentMap = 3;
    gga.CustomLists.h.MapName[3] = "Hole";
    gga.Holes[9][BRONZE] = 100;
    gga.Holes[31][0][2] = 10;
    gga.Holes[29][0] = [0, 0, 0];
    await run([{ id: id(0, 10), on: true, stopAt: 1 }]);
    assert.equal(gga.Holes[31][0][10], 1);
    assert.deepEqual(cavernEvents, [], "away from the Hole: the copied steps, nothing drawn");
});

test("an account whose coin list stops before the Fountain's coins reads them as 0, as the game does", async () => {
    setFountain();
    gga.Holes[9] = Array(30).fill(7);
    setPicks([{ id: id(0, 9), on: true }]);
    assert.deepEqual(
        readComputed("automation", "fountain")
            .value.currencies.slice(0, 2)
            .map(({ owned }) => owned),
        [0, 0]
    );
    gga.Holes[29][0] = [1, 1, 1];
    await run([{ id: id(0, 9), on: true }]);
    assert.equal(gga.Holes[9][SILVER], 60, "the claim adds the coin");
    assert.equal(gga.Holes[31][0][9], 0, "no bronze: nothing bought");
});
