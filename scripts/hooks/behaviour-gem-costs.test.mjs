// Each file runs in its own process, so each scenario gets a fresh copy of the cheat code.
// wide mtx beyond the gem shop: Killroy's Airhorn and the event's extra plays cost no gems, and their price shows 0.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadHookGame } from "./game-double.mjs";

const { game, actor, set, setup, gga, context } = await loadHookGame();

gga.OptionsListAccount = Array(600).fill(0);
gga.GemsOwned = 1000;
// The game's drawString, recording what it was asked to draw.
const drawn = [];
context["com.stencyl.Engine"].engine.g.drawString = (text, x, y) => drawn.push([text, x, y]);

// The game's own spends, as N.js writes them: the check and the take happen inside the click handler.
const seen = [];
game.returns._event_Click2 = () => {
    const ola = gga.OptionsListAccount;
    seen.push(gga.GemsOwned);
    if (ola[115] === 0 && 399.9 < gga.GemsOwned) {
        gga.GemsOwned = Math.round(gga.GemsOwned - 400);
        ola[113] = 0;
        ola[115] = 1;
    }
};
const tiers = [
    [600, 2],
    [1200, 5],
    [1800, 10],
    [3500, 20],
];
let tier = 0;
game.returns._event_OwlEvent = () => {
    const ola = gga.OptionsListAccount;
    seen.push(gga.GemsOwned);
    const [cost, plays] = tiers[tier];
    if (ola[325] === 0 && ola[326] === 0 && cost <= gga.GemsOwned) {
        ola[325] = Math.round(ola[325] + plays);
        gga.GemsOwned = Math.round(gga.GemsOwned - cost);
        ola[326] = 1;
    }
};

const { hookFailures, error } = await setup();
const killroy = actor(122);
const owl = actor(670);

const reset = (gems) => {
    gga.GemsOwned = gems;
    gga.OptionsListAccount.fill(0);
    seen.length = 0;
};

test("every hook these tests use installs", () => {
    assert.deepEqual([hookFailures, error], [[], undefined]);
});

test("Killroy Airhorn: off, it takes 400 gems; on, the fights reset and the gems stay", () => {
    reset(1000);
    killroy._event_Click2();
    assert.deepEqual([gga.GemsOwned, gga.OptionsListAccount[115]], [600, 1]);

    set("wide.mtx");
    for (const gems of [1000, 400, 50, 0]) {
        reset(gems);
        killroy._event_Click2();
        assert.equal(gga.GemsOwned, gems, `with ${gems} gems`);
        assert.equal(gga.OptionsListAccount[115], 1, `with ${gems} gems the Airhorn is used`);
        assert.ok(seen[0] >= 400, `with ${gems} gems the game sees enough to buy`);
    }
    set("wide.mtx", false);
});

test("Killroy Airhorn: once used this week, clicks run with the real gems and nothing changes", () => {
    set("wide.mtx");
    reset(50);
    gga.OptionsListAccount[115] = 1;
    killroy._event_Click2();
    assert.deepEqual([seen, gga.GemsOwned], [[50], 50]);
    set("wide.mtx", false);
});

test("extra event plays: every tier is free with mtx on, and costs its gems with it off", () => {
    tiers.forEach(([cost, plays], index) => {
        tier = index;
        set("wide.mtx", false);
        reset(5000);
        owl._event_OwlEvent();
        assert.deepEqual([gga.GemsOwned, gga.OptionsListAccount[325]], [5000 - cost, plays], `off, tier ${cost}`);

        set("wide.mtx");
        for (const gems of [5000, 0]) {
            reset(gems);
            owl._event_OwlEvent();
            assert.deepEqual(
                [gga.GemsOwned, gga.OptionsListAccount[325], gga.OptionsListAccount[326]],
                [gems, plays, 1],
                `on, tier ${cost}, ${gems} gems`
            );
        }
    });
    set("wide.mtx", false);
});

test("extra event plays: with plays left or already bought today, clicks run with the real gems", () => {
    set("wide.mtx");
    for (const [slot, value] of [
        [325, 3],
        [326, 1],
    ]) {
        reset(100);
        gga.OptionsListAccount[slot] = value;
        owl._event_OwlEvent();
        assert.deepEqual([seen, gga.GemsOwned], [[100], 100], `OptionsListAccount[${slot}] = ${value}`);
    }
    set("wide.mtx", false);
});

test("the gems come back even when the game's click handler throws", () => {
    set("wide.mtx");
    reset(20);
    const before = game.returns._event_Click2;
    game.returns._event_Click2 = () => {
        throw new Error("game broke");
    };
    assert.throws(() => killroy._event_Click2(), /game broke/);
    assert.equal(gga.GemsOwned, 20);
    game.returns._event_Click2 = before;
    set("wide.mtx", false);
});

test("extra plays price: shows 0 gems with mtx on; other text and mtx off draw as the game asks", () => {
    const g = context["com.stencyl.Engine"].engine.g;
    drawn.length = 0;
    g.drawString("Cost:_1800虔", 25, 243);
    set("wide.mtx");
    g.drawString("Cost:_3500虔", 25, 243);
    g.drawString("Cost:_3500虔", 26, 243);
    g.drawString("Select_Amount", 25, 243);
    set("wide.mtx", false);
    assert.deepEqual(drawn, [
        ["Cost:_1800虔", 25, 243],
        ["Cost:_0虔", 25, 243],
        ["Cost:_3500虔", 26, 243],
        ["Select_Amount", 25, 243],
    ]);
});
