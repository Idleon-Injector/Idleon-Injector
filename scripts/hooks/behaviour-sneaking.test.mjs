// The game calls GenerateItem once per find, including all of a ninja's finds on opening Sneaking.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { loadHookGame } from "./game-double.mjs";

const { game, gga, events, cheat, set, setup, state } = await loadHookGame();
gga.DNSM = { h: {} };
gga.OptionsListAccount = Array(600).fill(0);
const ninja = (key, b = 0, c = 0) => events(579)._customBlock_Ninja(key, b, c);
let drops, twice, capacity;
game.returns.randomFloat = 0.5;
game.returns._customBlock_Ninja = (key, index) => {
    if (key === "InvSpace") return capacity;
    if (key === "NLbonuses" && index === 22) return twice;
    if (key !== "GenerateItem") return 10;
    for (let i = 60; i < 60 + capacity; i++) {
        if (gga.Ninja[i][0] !== "Blank") continue;
        const [item, level, roll] = drops.shift();
        if (item === "fail") throw new Error("couldn't generate the item");
        gga.Ninja[i][0] = item;
        if (roll === undefined) gga.Ninja[i][1] = level;
        else {
            // GenerateItem reads the roll for the level, then again for Auto Trash (here at Lv0[17] = 0).
            gga.DNSM.h.NjaDN2 = roll;
            const gem = item.startsWith("NjGem");
            gga.Ninja[i][1] = Math.ceil(gga.DNSM.h.NjaDN2 ** (gem ? 3 : 2) * level);
            if (gga.Ninja[102][5] === 1 && gga.DNSM.h.NjaDN2 < 0.8 && !gem) {
                gga.Ninja[i][0] = "Blank";
                gga.Ninja[i][1] = 0;
            }
        }
        gga.Ninja[106].push(item);
        break;
    }
    return 1; // Even a full inventory returns 1.
};
const { hookFailures, error } = await setup();
beforeEach(() => {
    set("w6.bettersneaking", false);
    gga.Ninja = Array.from({ length: 107 }, () => ["NjGl1", 10]);
    gga.Ninja[98] = ["Blank", 0];
    gga.Ninja[106] = [];
    gga.OptionsListAccount.fill(0, 233, 241);
    twice = 0;
    capacity = 39;
    drops = [];
});

test("one free slot takes two gemstones and a gold charm in the same claim", async () => {
    assert.deepEqual([hookFailures, error], [[], undefined]);
    assert.equal((await cheat("w6 bettersneaking", true)).ok, true);
    drops = [
        ["NjGem0", 13],
        ["NjGem7", 4],
        ["NjTr9", 25],
    ];
    for (let i = 0; i < 3; i++) assert.equal(ninja("GenerateItem"), 1);
    assert.deepEqual(gga.Ninja[106], ["NjGem0", "NjGem7", "NjTr9"]);
    assert.deepEqual(gga.OptionsListAccount.slice(233, 241), [14, 0, 0, 0, 0, 0, 0, 5]);
    assert.deepEqual(gga.Ninja[98], ["NjTr9", 25]);
});

test("a full bag spends just one stored gem before rolling, including its Double Gemstones chance", () => {
    set("w6.bettersneaking");
    gga.Ninja[59] = ["NjGem0", 99]; // equipped
    gga.Ninja[60] = ["NjSym3", 0];
    gga.Ninja[61] = ["NjTrP8", 0];
    gga.Ninja[62] = ["NjGem4", 9];
    gga.Ninja[98] = ["NjGem6", 27];
    const expected = structuredClone(gga.Ninja);
    expected[62] = ["NjTr23", 53];
    expected[106].push("NjTr23");
    gga.OptionsListAccount[237] = 200;
    twice = 65;
    drops = [["NjTr23", 53]];
    ninja("GenerateItem");
    assert.deepEqual(gga.Ninja, expected);
    assert.deepEqual(gga.OptionsListAccount.slice(233, 241), [0, 0, 0, 0, 220, 0, 0, 0]);
});

test("the same level roll goes from 25 to 99 with Better Sneaking, with room for a perfect roll", () => {
    gga.Ninja[61] = ["Blank", 0];
    gga.Ninja[79] = ["Blank", 0];
    drops = [
        ["NjTr9", 100, 0.5],
        ["NjTr9", 100, 0.5],
        ["NjWep1", 100, 0.99],
    ];
    ninja("GenerateItem");
    set("w6.bettersneaking");
    ninja("GenerateItem");
    ninja("GenerateItem");
    assert.deepEqual(gga.Ninja[61], ["NjTr9", 25]);
    assert.deepEqual(gga.Ninja[79], ["NjTr9", 99]);
    assert.deepEqual(gga.Ninja[98], ["NjWep1", 100]);
    assert.equal(state.cheatState.w6.ninja, false);
    gga.DNSM.h.NjaDN2 = 0.2; // The game's detection calculation reuses the same temporary.
    assert.equal(gga.DNSM.h.NjaDN2, 0.2);
});

test("Auto Trash sees the original roll and frees the last slot for a better find", () => {
    set("w6.bettersneaking");
    gga.Ninja[102][5] = 1;
    drops = [
        ["NjGl1", 100, 0.5],
        ["NjTr23", 100, 0.8],
    ];
    ninja("GenerateItem");
    assert.deepEqual(gga.Ninja[98], ["Blank", 0]);
    ninja("GenerateItem");
    assert.deepEqual(gga.Ninja[98], ["NjTr23", 100]);
    assert.equal(gga.DNSM.h.NjaDN2, 0.8);
});

test("gemstones use the original level roll for both normal and doubled payouts", () => {
    set("w6.bettersneaking");
    drops = [
        ["NjGem0", 100, 0.5],
        ["NjGem7", 100, 0.5],
    ];
    ninja("GenerateItem");
    twice = 100;
    ninja("GenerateItem");
    assert.equal(gga.OptionsListAccount[233], 14);
    assert.equal(gga.OptionsListAccount[240], 28);
    assert.deepEqual(gga.Ninja[98], ["Blank", 0]);
});

test("if an update changes the inventory bounds, keep every slot and let the game handle the drop", () => {
    set("w6.bettersneaking");
    capacity = 40;
    gga.Ninja[98] = ["NjTr9", 80];
    gga.Ninja[99] = ["NjGem2", 12];
    drops = [["NjTr1", 45]];
    ninja("GenerateItem");
    assert.deepEqual(gga.Ninja[99], ["NjGem2", 12]);
    assert.equal(gga.OptionsListAccount[235], 0);
});

test("all eight gems credit their own collections and a gem already in the bag stays while there is space", () => {
    set("w6.bettersneaking");
    gga.Ninja[60] = ["NjGem3", 81];
    gga.Ninja[83] = ["Blank", 0];
    gga.Ninja[99] = ["NjGem4", 9];
    twice = 25; // the game's 0.5 roll misses
    for (let i = 0; i < 8; i++) {
        drops.push([`NjGem${i}`, i]);
        ninja("GenerateItem");
        assert.deepEqual(gga.Ninja[83], ["Blank", 0]);
    }
    assert.deepEqual(gga.OptionsListAccount.slice(233, 241), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(gga.Ninja[60], ["NjGem3", 81]);
    assert.deepEqual(gga.Ninja[99], ["NjGem4", 9]);
});

test("a full bag without a usable gem never spends a symbol, an unknown item or a broken gem", () => {
    set("w6.bettersneaking");
    gga.Ninja[60] = ["NjGem0", -1];
    gga.Ninja[61] = ["NjGem1", 50];
    gga.OptionsListAccount[234] = NaN;
    gga.Ninja[62] = ["NjGem8", 5];
    gga.Ninja[63] = ["NjGem02", 2];
    gga.Ninja[64] = ["NjGem3", Infinity];
    gga.Ninja[65] = 0;
    gga.Ninja[66] = ["NjGem5", Number.MAX_VALUE];
    twice = 100;
    gga.Ninja[98] = ["NjSym0", 0];
    const before = structuredClone(gga.Ninja);
    drops = [["NjTr1", 45]];
    assert.equal(ninja("GenerateItem"), 1);
    assert.deepEqual(gga.Ninja, before);
    assert.deepEqual(gga.OptionsListAccount.slice(233, 242), [0, NaN, 0, 0, 0, 0, 0, 0, 0]);
});

test("normal rolls keep collecting, stronger rolls stay capped, and a forced roll wins", (t) => {
    set("w6.bettersneaking");
    const config = state.cheatConfig.w6;
    const original = config.bettersneaking;
    t.after(() => {
        config.bettersneaking = original;
        state.cheatState.rngF = false;
    });
    for (const [boost, expected] of [
        [0, 25],
        [50, 57],
        [100, 100],
        [150, 100],
        [-10, 25],
        [NaN, 25],
    ]) {
        config.bettersneaking = boost;
        gga.Ninja[98] = ["Blank", 0];
        drops = [["NjTr9", 100, 0.5]];
        ninja("GenerateItem");
        assert.deepEqual(gga.Ninja[98], ["NjTr9", expected]);
    }
    config.bettersneaking = 0;
    gga.Ninja[98] = ["Blank", 0];
    drops = [
        ["NjGem0", 2],
        ["NjWep1", 100, 0.5],
    ];
    ninja("GenerateItem");
    assert.equal(gga.OptionsListAccount[233], 3);
    config.bettersneaking = 100;
    state.cheatState.rngF = 0.5;
    ninja("GenerateItem");
    assert.deepEqual(gga.Ninja[98], ["NjWep1", 25]);
});

test("failures release the boost, Sneaking boosts work independently, and switching off keeps future gems", async () => {
    set("w6.bettersneaking");
    set("w6.ninja");
    drops = [["fail"], ["NjGem0", 9]];
    assert.throws(() => ninja("GenerateItem"), /couldn't generate/);
    gga.DNSM.h.NjaDN2 = 0.5;
    assert.equal(gga.DNSM.h.NjaDN2, 0.5);
    assert.equal(ninja("ItemFindOdds"), 20);
    await cheat("w6 bettersneaking", false);
    assert.equal(ninja("ItemFindOdds"), 20);
    ninja("GenerateItem");
    assert.deepEqual(gga.Ninja[98], ["NjGem0", 9]);
    assert.equal(gga.OptionsListAccount[233], 0);
    set("w6.ninja", false);
});
