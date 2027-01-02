// Automation › Farming: "automation farming" grows every crop up to the top GMO goal bought (SUPER GMO 100K, VALUE
// 10K, ...), without the farm menu. A ready plot is harvested as its click does (crops, "j" + plot, the reset, "a" +
// plot), then locked while its crop is still below the goal, unlocked to go on to a target ahead in its seed, or
// planted with the seed that has targets and the fewest plots on it. "h" counts the GMO crops again after a harvest.
// Medal crops grow on one column, up to the first with an evolution chance of 0.1% or less, with Instagrows when
// farmingInstagrow is on (one for the column with talent 205). With nothing left to grow, every plot climbs to
// farmingFinalCrop and stays there, locked. It leaves the plots in farmingSkipPlots, leaves other seeds' crops not found yet
// out, and unlocks the plots it locked for a target when it stops.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { farmingStatus } = await importRepo("src/cheats/helpers/automation/farming.js");

// [name, row, first crop, last crop, farming level, base chance, chance kept a step]: seed 0 grows crops 0-3, seed 1
// crops 4-6, seeds 2-4 (level 999) can't be planted, seed 5 grows 22-24 and the Medal seed 9-14, its chance × 0.1 a
// step: 5, 0.5, 0.05, 0.005, then 0.0005 at crop 13, where its column stops.
const SEEDS = [
    ["BASIC", "0", "0", "3", "1"],
    ["EARTHY", "1", "4", "6", "10"],
    ["BULBO", "2", "7", "8", "999"],
    ["SUSHI", "3", "20", "20", "999"],
    ["MUSHIE", "4", "21", "21", "999"],
    ["GLASSY", "5", "22", "24", "1"],
    ["MEDAL", "6", "9", "14", "1", "5", "0.1"],
];
const REQ = 100; // GrowthReq of every plot
const VALUE = 10; // CropsBonusValue
const VINE = 3; // crops on the vine once grown

let triggers;
let actor;
const plot = (seed, step = 0, { growth = 0, locked = 0, vine = 0, og = 0 } = {}) => [
    seed,
    growth,
    step,
    locked,
    vine,
    og,
    0,
];
const grown = (seed, step, more = {}) => plot(seed, step, { growth: REQ, vine: VINE, ...more });
const upgrades = (...bought) => Object.assign(Array(30).fill(0), Object.fromEntries(bought.map((i) => [i, 1])));

const setGame = ({
    plots = [grown(0, 0)],
    crops = {},
    bought = [17],
    level = 50,
    medal = 0,
    value = VALUE,
    instagrows = 0,
    talent = 1,
    map = 250, // the World 6 town
    others = [], // the other characters' farming levels
} = {}) => {
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    gga.CustomLists.h.MapName = Object.assign(Array(10).fill("Other"), { [map]: "Town" });
    gga.CustomLists.h.SeedInfo = SEEDS;
    triggers = [];
    actor = {
        _TRIGGEREDtext: "zz",
        _GenINFO: Object.assign([], { 69: 0 }),
        _customEvent_FarmingStuff() {
            const text = this._TRIGGEREDtext;
            const i = Number(text.slice(1));
            // A rank-up draws the rank badges, not made yet, unless option 306 hides them.
            if (text[0] === "j" && gga.OptionsListAccount[306] === 0)
                throw new TypeError("Cannot read property 'set_scaleY' of undefined");
            if (text === "g") {
                // The game's growth for the seconds waiting: a plot that reached its growth is grown.
                triggers.push(`g ${this._GenINFO[69]}`);
                this._GenINFO[69] = 0;
                gga.FarmPlot.forEach((p) => p[0] >= 0 && p[1] >= REQ && p[4] === 0 && ripen(p));
            } else triggers.push(text[0] === "h" ? "h" : `${text[0]}${i} ${gga.FarmPlot[i].join(",")}`);
        },
    };
    Object.assign(gga, {
        CurrentMap: map,
        OptionsListAccount: Array(700).fill(0),
        Lv0: Object.assign(Array(20).fill(0), { 16: level }),
        PlayerDATABASE: {
            h: Object.fromEntries([level, ...others].map((lv, i) => [`Hero${i}`, { h: { Lv0: { 16: lv } } }])),
        },
        FarmPlot: plots,
        FarmCrop: { h: { ...crops } },
        FarmRank: [Array(36).fill(0)],
        FarmUpg: Object.assign(upgrades(...bought), { 19: instagrows }),
        Research: Array.from({ length: 12 }, () => Array(36).fill(1)),
        PixelHelperActor: Object.assign([], { 24: { behaviors: { getBehavior: () => actor } } }),
    });
    const first = (seed) => Number(SEEDS[seed][2]);
    context["scripts.ActorEvents_579"]._customBlock_FarmingStuffs = (what, i) => {
        const p = gga.FarmPlot[i];
        if (what === "CropType") return first(p[0]) + p[2];
        if (what === "GrowthReq") return REQ;
        if (what === "OGmulti") return Math.min(1e9, 2 ** p[5]);
        if (what === "NextOGchance") return 0.4 ** (p[5] + 1) * 3793;
        if (what === "CropsBonusValue") return value;
        if (what === "MedalSeedsAvailable") return medal;
        // The plot's own land rank counts, as in the game.
        if (what === "NextCropChance")
            return Number(SEEDS[p[0]][5]) * Number(SEEDS[p[0]][6]) ** p[2] * (1 + (gga.FarmRank[0][i] ?? 0));
        if (what === "NextCropChanceDENOM") return i;
        throw new Error(`FarmingStuffs ${what}`);
    };
    context["scripts.ActorEvents_345"]._customBlock_getbonus2 = (row, talentId, all) =>
        row === 1 && talentId === 205 && all === -1 ? talent : 0;
};

// A plot that reached its growth gets its crops, and unless locked its crop goes up one step.
const ripen = (p) => {
    p[4] = VINE;
    if (!p[3] && Number(SEEDS[p[0]][2]) + p[2] < Number(SEEDS[p[0]][3])) p[2]++;
};

// The game's growth, as its 1 s farming tick does once a plot's time is up.
const grow = () =>
    gga.FarmPlot.forEach((p) => {
        if (p[0] < 0 || p[1] >= REQ) return;
        p[1] = REQ;
        ripen(p);
    });

const farming = () => getAutomations().find(({ id }) => id === "w6.automation.farming");
const tick = () => mock.timers.tick(1000);
const turnOn = async () => {
    if (!farming().on) assert.equal((await cheat("automation farming")).ok, true);
};
const turnOff = async () => {
    if (farming().on) await cheat("automation farming");
};

test("a ready plot is harvested as its click does, then the GMO crops are counted again", async () => {
    // Crop 0 has 99,000: one more harvest of 3 × 2^2 × 10 = 120 brings it to 99,120, still below 100K.
    setGame({ plots: [grown(0, 0, { og: 2 })], crops: { 0: 99000, 1: 5 } });
    await turnOn();
    tick();
    assert.equal(gga.FarmCrop.h[0], 99120);
    assert.deepEqual(triggers, ["j0 0,100,0,0,3,2,0", "a0 0,0,0,0,0,0,0", "h"], "exp first, then the reset plot");
    assert.equal(gga.Research[10][0], 0);
    assert.equal(farming().error, null, "a rank-up doesn't draw the rank badges");
    assert.equal(gga.OptionsListAccount[306], 0, "the badges' switch is put back");
    assert.equal(gga.FarmPlot[0][3], 1, "still below 100K: locked so the next growth is crop 0 again");
    assert.equal(actor._TRIGGEREDtext, "zz", "the farm's own text is put back");
    assert.equal(farming().status, "Growing 2 crops to 100K each");
    await turnOff();
});

test("it climbs a seed to its targets, locks on one until it has the goal, and goes on", async () => {
    // The goal is 10K (VALUE GMO). Crops 0 and 2 have it, 1 needs a lot: the plot grows into crop 1 and stays on it.
    setGame({ plots: [plot(0, 0)], crops: { 0: 1e6, 1: 0, 2: 1e6, 3: 9990 }, bought: [16] });
    await turnOn();
    tick();
    assert.equal(gga.FarmPlot[0][3], 0, "growing crop 0, not a target: unlocked");
    for (let n = 0; n < 3; n++) {
        grow();
        tick();
    }
    assert.equal(gga.FarmCrop.h[1], 90, "three harvests of crop 1");
    assert.deepEqual([gga.FarmPlot[0][2], gga.FarmPlot[0][3]], [1, 1], "locked on crop 1 while below 10K");
    await turnOff();

    // Crops 1 and 3 are 30 short: one harvest each, crop 2 on the way.
    setGame({ plots: [plot(0, 1)], crops: { 0: 1e6, 1: 9990, 2: 1e6, 3: 9990 }, bought: [16] });
    await turnOn();
    tick();
    const steps = [];
    for (let n = 0; n < 3; n++) {
        grow();
        tick();
        steps.push(gga.FarmPlot[0][2]);
    }
    assert.deepEqual(steps, [1, 2, 3], "it stayed on crop 1 for its harvest, then went on to 2 and 3");
    assert.deepEqual([gga.FarmCrop.h[1], gga.FarmCrop.h[3]], [10020, 10020]);
    tick();
    assert.equal(farming().status, "Every crop has 10K");
    assert.equal(gga.FarmPlot[0][3], 0, "with nothing left to grow it unlocks what it locked");
    await turnOff();
});

test("with no target ahead in its seed, a harvested plot gets the seed with targets and the fewest plots", async () => {
    // Seed 0 has nothing below 100K; seed 1 has crops 5 and 6. Crop 7 (seed 2) can't be planted: level 999.
    setGame({
        plots: [grown(0, 3), grown(0, 2), grown(1, 0), plot(-1)],
        crops: { 0: 2e5, 1: 2e5, 2: 2e5, 3: 2e5, 4: 2e5, 5: 0, 6: 0, 7: 0 },
    });
    await turnOn();
    tick();
    assert.deepEqual(
        gga.FarmPlot.map((p) => p.slice(0, 3)),
        [
            [1, 0, 0],
            [1, 0, 0],
            [1, 0, 0],
            [1, 0, 0],
        ],
        "every plot heads for crops 5 and 6, the empty one too"
    );
    assert.equal(farming().status, "Growing 2 crops to 100K each");
    assert.deepEqual(didOf("w6.automation.farming").slice(0, 2), ["Planted 3 plots", "Harvested 3 plots"]);
    await turnOff();
});

test("a growing plot is locked on a target and unlocked otherwise; plots in farmingSkipPlots are left as they are", async () => {
    setGame({
        plots: [plot(0, 1, { growth: 50 }), plot(0, 0, { growth: 50, locked: 1 }), grown(0, 0), grown(0, 1)],
        crops: { 0: 2e5, 1: 0, 2: 0, 3: 2e5 },
    });
    state.updateCheatConfig({ automation: { farmingSkipPlots: [3, 4] } });
    await turnOn();
    tick();
    assert.equal(gga.FarmPlot[0][3], 1, "growing crop 1, a target: locked");
    assert.equal(gga.FarmPlot[1][3], 0, "growing crop 0, not a target: unlocked to go on to crop 1");
    assert.deepEqual(gga.FarmPlot[2], grown(0, 0), "plot 3 is in farmingSkipPlots");
    assert.deepEqual(gga.FarmPlot[3], grown(0, 1));
    assert.deepEqual(triggers, [], "nothing ready in its plots, so nothing harvested");
    await turnOff();
    assert.equal(gga.FarmPlot[0][3], 0, "stopping unlocks the plot it locked");
    state.updateCheatConfig({ automation: { farmingSkipPlots: [] } });
});

test("crops not found yet are no target, and it waits without a GMO upgrade or a character", async () => {
    setGame({ plots: [grown(0, 0)], crops: { 0: 2e5 } });
    await turnOn();
    tick();
    assert.deepEqual(gga.FarmPlot[0], grown(0, 0), "crops 1-6 aren't found: nothing to grow");
    assert.equal(farming().status, "Every crop has 100K");
    await turnOff();

    for (const [change, status] of [
        [() => (gga.FarmUpg = upgrades()), "Waiting for a GMO upgrade in the Market"],
        [
            () => (context["com.stencyl.Engine"].engine.scene = { name: "PlayerSelect" }),
            "Waiting for a character to be in game",
        ],
        [() => (gga.Lv0[16] = 0), "Waiting for Farming"],
    ]) {
        setGame({ plots: [grown(0, 0)], crops: { 0: 0 } });
        change();
        await turnOn();
        tick();
        assert.deepEqual(triggers, [], status);
        assert.equal(farming().status, status);
        assert.deepEqual(standsOf("w6.automation.farming"), { waiting: status, failed: null, picks: [] });
        await turnOff();
    }
});

test("the goal is the top GMO threshold bought", async () => {
    for (const [bought, status] of [
        [[11], "Growing 1 crop to 200"],
        [[11, 12, 14], "Growing 1 crop to 2.5K"],
        [[11, 17], "Growing 1 crop to 100K"],
    ]) {
        setGame({ plots: [plot(0, 0, { growth: 50 })], crops: { 0: 150 }, bought });
        await turnOn();
        assert.equal(farming().status, status);
        await turnOff();
    }
});

const column = (count) => Array.from({ length: count }, () => plot(0, 0, { growth: 50 }));
const settings = (automation) => state.updateCheatConfig({ automation });

test("Medal crops grow on one column, with an Instagrow for the column each second, up to the 0.1% crop", async () => {
    // 10 plots: the last is plot 10, in column 1, so the column is plots 1 and 10 (0 and 9). Basic's crops are done.
    // Crop 9 is found and empty; 10-13 aren't found yet, but the column climbs to 13 (chance 0.001); 14 is too rare.
    setGame({
        plots: column(10),
        crops: { 0: 2e5, 1: 2e5, 2: 2e5, 3: 2e5, 9: 0 },
        medal: 1,
        value: 1e6,
        instagrows: 10,
        talent: 27,
    });
    settings({ farmingInstagrow: true });
    await turnOn();
    tick();
    assert.deepEqual(
        gga.FarmPlot.map((p) => p.slice(0, 4).join(",")),
        ["6,110,0,1", ...Array(8).fill("0,50,0,0"), "6,110,0,1"],
        "the column is planted with Medal seeds, locked on crop 9, and one Instagrow grows both; the rest wait"
    );
    assert.equal(gga.FarmUpg[19], 9);
    assert.deepEqual(gga.FarmPlot[0].slice(5), [0, 110], "the clicked plot is watered twice, as the game does");
    assert.ok(triggers.includes("g 1"), "the farm grows a second, as the click does");
    assert.equal(farming().status, "Growing 5 crops to 100K each");
    for (let n = 0; n < 6; n++) tick();
    assert.deepEqual(
        [9, 10, 11, 12, 13, 14].map((crop) => gga.FarmCrop.h[crop]),
        [6e6, 6e6, 6e6, 6e6, 6e6, undefined],
        "each crop up to 13 harvested once a plot; 14 has too small a chance"
    );
    assert.equal(gga.FarmUpg[19], 5, "an Instagrow a step: 9, 10, 11, 12 and 13");
    assert.equal(
        farming().status,
        "Every crop has 100K",
        "no crop for after in this game (229 isn't one): the plots stay"
    );
    assert.deepEqual(
        gga.FarmPlot.slice(1, 9).map((p) => p.join(",")),
        Array(8).fill("0,50,0,0,0,0,0"),
        "the other plots never grew Medal crops"
    );
    await turnOff();
    settings({ farmingInstagrow: false });
});

test("without the column talent an Instagrow goes on each growing plot; off or with none left, none is spent", async () => {
    for (const [change, used, why] of [
        [{}, 2, "one a plot"],
        [{ instagrows: 1 }, 1, "only the one left"],
        [{ off: true }, 0, "farmingInstagrow off"],
        [{ instagrows: 0 }, 0, "none left"],
    ]) {
        setGame({
            plots: column(10),
            crops: { 0: 2e5, 1: 2e5, 2: 2e5, 3: 2e5, 9: 0 },
            medal: 1,
            instagrows: 5,
            ...change,
        });
        settings({ farmingInstagrow: !change.off });
        const before = gga.FarmUpg[19];
        await turnOn();
        tick();
        assert.equal(before - gga.FarmUpg[19], used, why);
        assert.equal([gga.FarmPlot[0], gga.FarmPlot[9]].filter((p) => p[1] >= REQ).length, used, why);
        await turnOff();
    }
    settings({ farmingInstagrow: false });
});

test("with every crop at the goal, every plot climbs to the crop for after and stays on it, locked", async () => {
    settings({ farmingFinalCrop: 24 });
    // Plot 1 is ready on Basic, plot 2 already grows crop 24 (Glassy step 2), plot 3 is empty.
    setGame({
        plots: [grown(0, 1), plot(5, 2, { growth: REQ, vine: VINE }), plot(-1)],
        crops: { 0: 2e5, 1: 2e5, 2: 2e5, 3: 2e5, 4: 2e5, 5: 2e5, 6: 2e5, 22: 2e5, 23: 2e5, 24: 2e5 },
    });
    await turnOn();
    tick();
    assert.deepEqual(
        gga.FarmPlot.map((p) => p.slice(0, 4).join(",")),
        ["5,0,0,0", "5,100,2,1", "5,0,0,0"],
        "Basic harvested and Glassy planted; the plot on crop 24 is locked and left to overgrow"
    );
    for (let n = 0; n < 3; n++) {
        grow();
        tick();
    }
    assert.deepEqual(
        gga.FarmPlot.map((p) => p.slice(0, 5).join(",")),
        ["5,100,2,1,3", "5,100,2,1,3", "5,100,2,1,3"],
        "each climbed to crop 24 and stays there grown, unharvested"
    );
    assert.equal(farming().status, "Every crop has 100K. 3 of 3 plots on the picked crop");
    await turnOff();
    assert.deepEqual(
        gga.FarmPlot.map((p) => p[3]),
        [1, 1, 1],
        "stopping leaves them locked on it"
    );

    settings({ farmingFinalCrop: -1 });
    setGame({ plots: [grown(0, 1)], crops: { 0: 2e5, 1: 2e5, 2: 2e5, 3: 2e5 } });
    await turnOn();
    tick();
    assert.deepEqual(gga.FarmPlot[0], grown(0, 1), "a negative crop leaves the plots as they are");
    await turnOff();
    settings({ farmingFinalCrop: 229 });
});

test("a plot on the crop for after is harvested at the overgrowth that grows the most crops, for beans", async () => {
    settings({ farmingFinalCrop: 24 });
    const done = { 0: 2e5, 1: 2e5, 2: 2e5, 3: 2e5, 4: 2e5, 5: 2e5, 6: 2e5, 22: 2e5, 23: 2e5, 24: 2e5 };
    // With the overgrowth bonus 3793 (NextOGchance 0.4^(overgrowths + 1) × 3793), overgrowths 0-7 take a growth each,
    // then 1, 2.5, 6.3 and 15.7 growths: 34.5 since the harvest at 12, where the 13th would take 39.2, so 12 is the
    // most crops a growth. At 11 the 12th takes 15.7 of 18.8 so far: it waits. 30 is the cap (2^30 is over 1e9).
    const plots = () => [
        grown(5, 2, { locked: 1, og: 12 }),
        grown(5, 2, { locked: 1, og: 11 }),
        grown(5, 2, { locked: 1, og: 30 }),
    ];
    setGame({ plots: plots(), crops: done });
    await turnOn();
    tick();
    assert.equal(gga.FarmCrop.h[24], 2e5 + VINE * (2 ** 12 + 1e9) * VALUE, "overgrowth 12 and the capped plot");
    assert.deepEqual(gga.FarmPlot[0].slice(0, 6), [5, 0, 2, 1, 0, 0], "it stays locked on crop 24 and grows again");
    assert.deepEqual(gga.FarmPlot[1], grown(5, 2, { locked: 1, og: 11 }), "overgrowth 11 keeps overgrowing");
    assert.equal(gga.FarmPlot[2][5], 0);
    assert.ok(triggers.includes("h"));
    await turnOff();

    settings({ farmingBeanHarvest: false });
    setGame({ plots: plots(), crops: done });
    await turnOn();
    tick();
    assert.deepEqual(gga.FarmPlot, plots(), "switched off, they are left to overgrow");
    await turnOff();
    settings({ farmingBeanHarvest: true, farmingFinalCrop: 229 });
});

test("skipped plots needn't be the last ones: the Medal column is the one with the most plots left", async () => {
    setGame({ plots: column(10), crops: { 0: 2e5, 1: 2e5, 2: 2e5, 3: 2e5, 9: 0 }, medal: 1 });
    settings({ farmingSkipPlots: [1] });
    await turnOn();
    tick();
    assert.deepEqual(
        gga.FarmPlot.map((p) => p[0]),
        [0, 0, 0, 0, 0, 0, 0, 0, 6, 0],
        "every column has one plot left at most, so the rightmost: plot 9; plot 1 is left alone"
    );
    await turnOff();

    setGame({ plots: [grown(0, 0)], crops: { 0: 0 } });
    await turnOn();
    tick();
    assert.deepEqual(triggers, []);
    assert.equal(farming().status, "Every plot is left out");
    await turnOff();
    settings({ farmingSkipPlots: [] });
});

test("outside the World 6 town it harvests and plants without drawing the plots over the map", async () => {
    // Plot 1 is harvested and stays on crop 0; plot 2 is empty and gets planted.
    setGame({ plots: [grown(0, 0), plot(-1)], crops: { 0: 0 }, map: 3 });
    await turnOn();
    tick();
    assert.equal(gga.FarmCrop.h[0], VINE * VALUE);
    assert.equal(gga.FarmPlot[1][0], 0, "planted");
    assert.deepEqual(
        triggers.map((text) => text[0]),
        ["j", "h"],
        "the exp and the GMO count, and no picture"
    );
    await turnOff();
});

test("a harvest whose exp throws still resets the plot, so its crops aren't paid twice", async () => {
    setGame({ plots: [grown(0, 0)], crops: { 0: 0 } });
    const event = actor._customEvent_FarmingStuff;
    let throws = 1;
    actor._customEvent_FarmingStuff = function () {
        if (this._TRIGGEREDtext[0] === "j" && throws-- > 0) throw new Error("no exp");
        event.call(this);
    };
    const { error } = console;
    console.error = () => {}; // the core reports the failed tick
    try {
        await turnOn();
        tick();
        tick();
    } finally {
        console.error = error;
    }
    assert.equal(farming().error, "no exp");
    assert.equal(gga.FarmCrop.h[0], VINE * VALUE, "paid once");
    assert.deepEqual(gga.FarmPlot[0].slice(0, 6), [0, 0, 0, 1, 0, 0], "reset, and growing crop 0 again");
    assert.equal(gga.OptionsListAccount[306], 0, "the badges' switch is put back");
    await turnOff();
});

test("after a bean trade the Medal column starts over, and a plot whose crops the trade left on the vine grows again", async () => {
    // The trade emptied every crop. The first plot is ripe at Medal 5 (crop 13), which reaches the goal at once.
    const medal = grown(6, 4);
    setGame({ plots: [medal], crops: { 9: 0, 10: 0, 11: 0, 12: 0, 13: 0 }, medal: 1, value: 1e6 });
    await turnOn();
    tick();
    assert.equal(gga.FarmCrop.h[13], 3e6);
    tick();
    assert.deepEqual(gga.FarmPlot[0].slice(0, 4), [6, 0, 0, 1], "planted again at Medal 1, locked on it");
    gga.FarmPlot[0] = plot(6, 0, { vine: VINE }); // as the trade leaves a ripe one: growth 0, crops on the vine
    tick();
    assert.equal(gga.FarmPlot[0][4], 0, "the vine is empty, so the game grows it");
    await turnOff();
});

test("the Medal column's top counts its plots' own land rank", async () => {
    setGame({ plots: [plot(6, 0)], crops: { 9: 0 }, medal: 1 });
    await turnOn();
    assert.match(farming().status, /^Growing 5 crops/);
    gga.FarmRank[0][0] = 19; // 20 × the chance: 0.01 at Medal 5
    assert.match(farming().status, /^Growing 6 crops/);
    assert.deepEqual(gga.FarmPlot, [plot(6, 0)], "the plot read is put back");
    await turnOff();
});

test("the player's own locks stay: with no crop for after, and when it stops", async () => {
    settings({ farmingFinalCrop: -1 });
    setGame({ plots: [plot(0, 1, { locked: 1 })], crops: { 0: 2e5, 1: 2e5, 2: 2e5, 3: 2e5 } });
    await turnOn();
    tick();
    assert.equal(gga.FarmPlot[0][3], 1, "nothing to grow: left locked");
    await turnOff();

    setGame({ plots: [plot(0, 1, { locked: 1 })], crops: { 0: 2e5, 1: 0 } });
    await turnOn();
    tick();
    await turnOff();
    assert.equal(gga.FarmPlot[0][3], 1, "locked on a target by the player: still locked");
    settings({ farmingFinalCrop: 229 });
});

test("the GMO crops are counted before an Instagrow, which the count can make too small", async () => {
    setGame({ plots: [grown(6, 0)], crops: { 9: 0 }, medal: 1, instagrows: 5 });
    settings({ farmingInstagrow: true });
    await turnOn();
    tick();
    assert.ok(triggers.indexOf("h") >= 0 && triggers.indexOf("h") < triggers.indexOf("g 1"));
    await turnOff();
    settings({ farmingInstagrow: false });
});

test("another character than the farmer never replants the Medal column or a seed its own level is too low for", async () => {
    // Medal 3 has the goal and is climbing on, though this character's chance ends the climb at Medal 1.
    const crops = { 0: 2e5, 1: 2e5, 2: 2e5, 3: 2e5, 4: 0, 9: 2e5, 10: 2e5, 11: 2e5 };
    const climbing = { plots: [grown(1, 0, { locked: 1 }), grown(6, 2)], crops, medal: 1 };
    const chance = SEEDS[6][5];
    SEEDS[6][5] = "0.0001";
    try {
        setGame({ ...climbing, level: 5, others: [50] });
        await turnOn();
        tick();
        assert.equal(gga.FarmCrop.h[4], VINE * VALUE, "seed 1 asks for level 10: the farmer has it");
        assert.deepEqual(gga.FarmPlot[0].slice(0, 4), [1, 0, 0, 1], "still on crop 4");
        assert.equal(gga.FarmCrop.h[11], 2e5 + VINE * VALUE, "harvested");
        assert.deepEqual(gga.FarmPlot[1].slice(0, 4), [6, 0, 2, 0], "and climbs on");
        gga.FarmPlot[1] = grown(6, 3);
        tick();
        assert.deepEqual(gga.FarmPlot[1].slice(0, 4), [6, 0, 3, 1], "locked on Medal 4, below the goal");
        gga.FarmPlot[1] = grown(6, 2, { locked: 1, og: 3 });
        tick();
        assert.deepEqual(gga.FarmPlot[1], grown(6, 2, { locked: 1, og: 3 }), "one at the goal waits for the farmer");
        await turnOff();

        setGame({ ...climbing, plots: [grown(1, 0, { locked: 1 }), grown(6, 2)], level: 50, others: [5] });
        await turnOn();
        tick();
        assert.equal(gga.FarmPlot[1][0], 1, "the farmer's own chance does end it");
        await turnOff();
    } finally {
        SEEDS[6][5] = chance;
    }
});

test("an amount the game can't give takes nothing, and a ripe plot without its crops yet waits for them", async () => {
    const { error } = console;
    console.error = () => {}; // the core reports the failed tick
    try {
        setGame({ plots: [grown(0, 0)], crops: { 0: 50 }, value: NaN });
        await turnOn();
        tick();
    } finally {
        console.error = error;
    }
    assert.equal(farming().failed, "The game gave no amount for plot 1's crops");
    assert.equal(gga.FarmCrop.h[0], 50);
    assert.deepEqual(gga.FarmPlot[0], grown(0, 0));

    setGame({ plots: [plot(0, 0, { growth: REQ })], crops: { 0: 50 } });
    tick();
    assert.equal(gga.FarmPlot[0][1], REQ, "not harvested for nothing");
    assert.deepEqual(triggers, []);
    await turnOff();
});

test("a plot left out while it runs gets its lock back at once, not later", async () => {
    setGame({ plots: [plot(0, 0), plot(0, 0)], crops: { 0: 0 } });
    await turnOn();
    tick();
    assert.deepEqual(
        gga.FarmPlot.map((p) => p[3]),
        [1, 1]
    );
    settings({ farmingSkipPlots: [2] });
    tick();
    assert.deepEqual(
        gga.FarmPlot.map((p) => p[3]),
        [1, 0]
    );
    gga.FarmPlot[1][3] = 1; // the player's own lock since
    await turnOff();
    assert.deepEqual(
        gga.FarmPlot.map((p) => p[3]),
        [0, 1]
    );
    settings({ farmingSkipPlots: [] });
});

test("it says why it can't grow the picked crop", async () => {
    settings({ farmingFinalCrop: 20 }); // seed 3 asks for level 999
    setGame({ plots: [grown(0, 0)], crops: { 0: 2e5 } });
    await turnOn();
    tick();
    assert.equal(farming().status, "Every crop has 100K. The picked crop needs Farming level 999");
    assert.deepEqual(gga.FarmPlot[0], grown(0, 0), "and leaves the plots");
    await turnOff();
    settings({ farmingFinalCrop: 229 });
});

test("the page reads each plot's crop and growth, and what the account can grow", async () => {
    const { getAutomationFarming } = await importRepo("src/cheats/helpers/automation/farming.js");
    setGame({ plots: [plot(1, 1, { growth: 40 }), grown(0, 0), plot(-1)], level: 5, others: [50], instagrows: 7 });
    assert.deepEqual(getAutomationFarming(), {
        instagrows: 7,
        level: 50,
        medalSeeds: false,
        exotic: null,
        plots: [
            { seed: 1, crop: 5, grown: 0.4 },
            { seed: 0, crop: 0, grown: 1 },
            { seed: -1, crop: null, grown: 0 },
        ],
    });
});

test("leaving out a plot of the Medal column doesn't move its climb to another column", async () => {
    // Plots 9 and 18 climb in the last column; without plot 9, column 1 has more plots than it.
    const plots = Array.from({ length: 18 }, (_, i) => (i % 9 === 8 ? plot(6, 2) : plot(0, 0)));
    setGame({ plots, crops: { 0: 0, 9: 2e5, 10: 2e5, 11: 0 }, medal: 1 });
    settings({ farmingSkipPlots: [9] });
    await turnOn();
    tick();
    assert.deepEqual(gga.FarmPlot[17].slice(0, 4), [6, 0, 2, 1], "it climbs on");
    assert.deepEqual([gga.FarmPlot[0][0], gga.FarmPlot[9][0]], [0, 0]);
    await turnOff();
    settings({ farmingSkipPlots: [] });
});

test("a ripe plot whose crops aren't on the vine yet isn't planted over: they are harvested first", async () => {
    const ripeOnly = (seed, step) => plot(seed, step, { growth: REQ });
    const paid = async (id) => {
        await turnOn();
        tick();
        assert.deepEqual([gga.FarmPlot[0][1], gga.Research[10][0]], [REQ, 1], "it waits, its growth and megacrop kept");
        const seed = gga.FarmPlot[0][0];
        gga.FarmPlot[0][4] = VINE;
        tick();
        assert.ok(gga.FarmCrop.h[id] > 100000, "its crops are paid");
        assert.notEqual(gga.FarmPlot[0][0], seed, "then the new seed");
        assert.ok(triggers.includes("h"), "and the GMO crops are counted again");
        await turnOff();
    };
    const all = { 0: 100000, 1: 100000, 2: 100000, 3: 100000, 22: 100000, 23: 100000, 24: 100000 };
    // Another seed has the targets.
    setGame({ plots: [ripeOnly(0, 3)], crops: { ...all, 22: 5 } });
    await paid(3);
    // The Medal column.
    setGame({ plots: [ripeOnly(0, 3)], crops: { ...all }, medal: 1 });
    await paid(3);
    // The crop for after.
    state.cheatConfig.automation.farmingFinalCrop = 22;
    setGame({ plots: [ripeOnly(0, 3)], crops: { ...all, 4: 100000, 5: 100000, 6: 100000 } });
    await paid(3);
    state.cheatConfig.automation.farmingFinalCrop = -1;
});

test("any negative crop for after leaves the plots, one that rounds to 0 too", async () => {
    const all = Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 22, 23, 24].map((id) => [id, 100000]));
    setGame({ plots: [plot(5, 1)], crops: all });
    state.cheatConfig.automation.farmingFinalCrop = -0.25;
    await turnOn();
    tick();
    assert.deepEqual(gga.FarmPlot[0], plot(5, 1));
    await turnOff();
    state.cheatConfig.automation.farmingFinalCrop = -1;
});

test("leaving out every plot gives its locks back, and another account's locks are never touched", async () => {
    setGame({ plots: [plot(0, 0)], crops: { 0: 5 } });
    gga.GetPlayersUsernames = ["Hero"];
    await turnOn();
    tick();
    assert.equal(gga.FarmPlot[0][3], 1);
    state.cheatConfig.automation.farmingSkipPlots = [1];
    tick();
    assert.equal(gga.FarmPlot[0][3], 0, "the only plot is left out");
    state.cheatConfig.automation.farmingSkipPlots = [];
    tick();
    assert.equal(gga.FarmPlot[0][3], 1);
    gga.GetPlayersUsernames = ["Other"];
    gga.FarmPlot = [plot(0, 0, { locked: 1 })];
    await turnOff();
    assert.equal(gga.FarmPlot[0][3], 1, "stopped right after the other account opened: that lock is the player's");
});

// ---- The Exotic Market ----
// Rows of MarketExoticInfo: [name, text, crop, ...]. The fake Rand rolls the row its seed asks for in `rolls`.
const WEEK = 604800;
const market = ({
    picks = [],
    crops = {},
    levels = {},
    used = 0,
    week = 10,
    at = 1000,
    open = 1,
    plots = [plot(0, 0)],
} = {}) => {
    setGame({ plots, crops });
    gga.CustomLists.h.MarketExoticInfo = Array.from({ length: 61 }, (_, i) =>
        i === 60 ? ["NAME_MAGNI", "x", "99"] : [`UPGRADE_${i}`, "+{%_and_}x_and_$", String(i % 25), "5", "1", "2"]
    );
    gga.FarmUpg = [...gga.FarmUpg.slice(0, 20), ...Array(80).fill(0)];
    for (const [row, level] of Object.entries(levels)) gga.FarmUpg[20 + Number(row)] = level;
    gga.TimeAway = { h: { GlobalTime: week * WEEK + at } };
    Object.assign(gga.OptionsListAccount, { 416: used, 481: week });
    // Slot s rolls row s + 1, but slot 1 first repeats slot 0's.
    context.Rand = function (seed) {
        const slot = seed % 100;
        this.rand = () =>
            ((slot === 1 && seed % 1000 < 100 + slot && Math.floor((seed - week * 100) / 1000) === 0 ? 0 : slot) +
                1.5) /
            60;
    };
    const farmStuff = context["scripts.ActorEvents_579"]._customBlock_FarmingStuffs;
    context["scripts.ActorEvents_579"]._customBlock_FarmingStuffs = (what, a, b) => {
        if (what === "ExoticPurchasesAllowed") return 10;
        if (what === "PCTofExoticPurchasesFREE") return 50;
        if (what === "ExoticLVQTY") return a > 1 ? 100 + b : 0;
        if (what === "ExoticBonusQTY") return a === 39 ? 0 : 12.345;
        return farmStuff(what, a, b);
    };
    context["scripts.ActorEvents_579"]._customBlock_Spelunk = () => open;
    settings({ farmingExotic: picks, farmingFinalCrop: -1 });
};
const mark = (id, stopAt, on = true) => ({ id: String(id), on, stopAt });
const levels = (...rows) => rows.map((row) => gga.FarmUpg[20 + row]);
const lots = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [i, 1e6]));

// In the week's last hour the buys left are made at once, one a tick, with the crops there are.
const LAST_HOUR = WEEK - 3000;

test("exotic: a free buy skips a crop worth no levels in the last hour", async () => {
    for (const empty of [0, 1]) {
        market({ picks: [mark(2, 500), mark(3)], crops: { ...lots, 2: empty }, at: LAST_HOUR });
        await turnOn();
        tick();
        assert.deepEqual(levels(2, 3), [0, 103]);
        assert.equal(farming().error, null);
        await turnOff();
    }
});

test("exotic: ignore undiscovered crops and select the target before touching a plot", async () => {
    const crops = { ...lots };
    delete crops[2];
    market({ picks: [mark(2, 500), mark(3)], crops, plots: [plot(0, 3, { growth: 45 })] });
    settings({ farmingFinalCrop: 5 });
    await turnOn();
    tick();
    assert.deepEqual(gga.FarmPlot[0].slice(0, 4), [0, 45, 3, 1]);
    await turnOff();
});

test("exotic: marked upgrades on offer rise together, each up to its goal, and nothing else is bought", async () => {
    // 3's goal is twice 2's; 5 isn't marked, 40 isn't on offer.
    market({ picks: [mark(2, 300), mark(3, 600), mark(5, 900, false), mark(40, 900)], crops: lots, at: LAST_HOUR });
    await turnOn();
    for (let i = 0; i < 20; i++) {
        tick();
        Object.assign(gga.FarmCrop.h, lots); // grown back
    }
    assert.deepEqual(levels(2, 3, 5, 40), [306, 618, 0, 0], "stopped once at the goal");
    assert.equal(gga.OptionsListAccount[416], 9);
    await turnOff();
});

test("exotic: the free buys leave the crop, the ones after take it, and an empty one buys nothing", async () => {
    market({ picks: [mark(2)], crops: lots, used: 4, at: LAST_HOUR });
    await turnOn();
    tick();
    assert.deepEqual([levels(2), gga.FarmCrop.h[2]], [[102], 1e6], "the last free one");
    tick();
    assert.deepEqual([levels(2), gga.FarmCrop.h[2]], [[204], 0]);
    tick();
    assert.deepEqual(levels(2), [204]);
    gga.FarmCrop.h[2] = 50;
    tick();
    assert.deepEqual(levels(2), [306]);
    await turnOff();
});

test("exotic: before the last hour it doesn't buy at once: every plot grows the crop, then goes back", async () => {
    market({ picks: [mark(2)], crops: lots, plots: [grown(1, 1), grown(1, 1)] });
    await turnOn();
    tick();
    tick();
    assert.deepEqual([levels(2), gga.OptionsListAccount[416]], [[0], 0]);
    for (let i = 0; i < 4; i++) {
        grow();
        tick();
    }
    assert.deepEqual(
        gga.FarmPlot.map(([seed, , step, locked]) => [seed, step, locked]),
        [
            [0, 2, 1],
            [0, 2, 1],
        ],
        "locked on crop 2"
    );
    assert.equal(farmingStatus(), "Growing a crop for the next Exotic Market buy");
    settings({ farmingExotic: [mark(2, null, false)], farmingFinalCrop: 5 });
    tick();
    tick();
    assert.deepEqual([gga.FarmPlot[0][0], levels(2)], [1, [0]], "back on the crop for after");
    await turnOff();
});

test("exotic: a crop it emptied for a buy is no GMO target while it buys", async () => {
    market({ picks: [mark(2), mark(3)], crops: { ...lots, 3: 0 }, plots: [plot(0, 0)] });
    await turnOn();
    tick();
    tick();
    assert.equal(farmingStatus(), "Growing a crop for the next Exotic Market buy");
    await turnOff();
});

test("exotic: it stops at the week's limit, and starts the new week outside the town, as the game does in it", async () => {
    market({ picks: [mark(2)], crops: lots, used: 10, at: LAST_HOUR });
    await turnOn();
    tick();
    assert.deepEqual(levels(2), [0]);
    gga.OptionsListAccount[481] = 9; // the count is last week's
    tick();
    assert.deepEqual([levels(2), gga.OptionsListAccount[416], gga.OptionsListAccount[481]], [[102], 1, 10]);
    assert.deepEqual(actor._GenINFO[181], [1, 2, 3, 4, 5, 6, 7, 8]);
    await turnOff();
});

test("exotic: one without a goal waits for those with one, and a closed market sells nothing", async () => {
    market({ picks: [mark(2), mark(3, 100)], crops: lots, levels: { 3: 50 }, at: LAST_HOUR });
    await turnOn();
    tick();
    assert.deepEqual(levels(2, 3), [0, 153]);
    tick();
    assert.deepEqual(levels(2, 3), [102, 153]);
    market({ picks: [mark(2)], crops: lots, open: 0, at: LAST_HOUR });
    tick();
    assert.deepEqual(levels(2), [0]);
    await turnOff();
});

test("exotic: with the week's buys spent it grows for the marked upgrades of next week, and buys none of them", async () => {
    const { exoticCrop, exoticCrops } = await importRepo("src/cheats/helpers/automation/exotic.js");
    const setup = (used, picks) => {
        market({ picks, crops: lots, used });
        const { Rand } = context;
        context.Rand = function (seed) {
            const its = new Rand(seed);
            this.rand = () => (Math.floor(seed / 100) === 11 ? (20.5 + (seed % 100)) / 60 : its.rand()); // rows 20 to 27
        };
    };
    setup(10, [mark(2), mark(23), mark(30)]);
    await turnOn();
    tick();
    assert.deepEqual([exoticCrop(), exoticCrops()], [23, []], "its crop; this week's emptied ones are targets again");
    tick();
    assert.deepEqual([levels(2, 23), gga.FarmCrop.h[23]], [[0, 0], 1e6]);
    // Buys left, but the one marked is at its goal.
    setup(3, [mark(2, 50), mark(23)]);
    gga.FarmUpg[22] = 50;
    tick();
    assert.deepEqual([exoticCrop(), gga.OptionsListAccount[416]], [23, 3]);
    setup(9, [mark(2), mark(23)]);
    tick();
    assert.equal(exoticCrop(), 2, "a buy left this week comes first");
    await turnOff();
});

// A farm that grows SPEED of the asked crop a second once the plots have climbed to it, over what is left of a week.
const SPEED = 1e10;
const CLIMB = 300;
const LEVELS = (crops) => (crops >= 1 ? 35 * Math.log10(crops) : 0); // the live formula, about
async function playWeek({ from, used, step = 30, online = () => true, reachable = () => true, ...given }) {
    const { buyExotic, exoticCrop, exoticGrew, forgetExotic } = await importRepo("src/cheats/helpers/automation/exotic.js"); // prettier-ignore
    market({ ...given, used, at: from });
    const stuffs = context["scripts.ActorEvents_579"]._customBlock_FarmingStuffs;
    context["scripts.ActorEvents_579"]._customBlock_FarmingStuffs = (what, a, b) =>
        what === "ExoticLVQTY" ? LEVELS(a) : what === "ExoticPurchasesAllowed" ? 21 : what === "PCTofExoticPurchasesFREE" ? 55 : stuffs(what, a, b); // prettier-ignore
    forgetExotic();
    let on = null;
    let climb = 0;
    const times = [];
    for (let at = from; at < WEEK; at += step) {
        if (!online(at)) continue;
        gga.TimeAway.h.GlobalTime = 10 * WEEK + at;
        const crop = exoticCrop();
        if (crop !== on) [on, climb] = [crop, CLIMB];
        else if (crop !== null && reachable(crop) && (climb -= step) < 0) {
            gga.FarmCrop.h[crop] += SPEED * step;
            exoticGrew(crop, SPEED * step);
        }
        const before = gga.OptionsListAccount[416];
        buyExotic({ canGrow: () => true, on: (crop) => crop === on && climb <= 0, plots: () => 1, gather() {} });
        if (gga.OptionsListAccount[416] > before) times.push(at);
    }
    return { total: gga.FarmUpg.slice(20).reduce((sum, level) => sum + level, 0), times };
}

test("exotic: the paid buys share a short time left, close to the most levels there are", async () => {
    const hours = 9 * 3600;
    const picks = [1, 2, 3, 4, 5].map((id) => mark(id, 10000));
    const { total, times } = await playWeek({ from: WEEK - hours, used: 12, picks, crops: lots });
    assert.equal(times.length, 9, "none is lost");
    const most = 9 * LEVELS(((hours - 3600) / 9 - CLIMB) * SPEED);
    assert.ok(total > 0.985 * most && total <= most * 1.01, `${total} of ${most}`);
    assert.ok(total > 2 * (5 * LEVELS(1e6) + 4 * LEVELS(1e5)) * 0.9, "far more than buying at once");
});

test("exotic: four hours a day with no final day still spends the week's buys", async () => {
    const { total, times } = await playWeek({
        from: 0,
        used: 0,
        picks: [mark(1), mark(2)],
        crops: lots,
        online: (at) => at < 6 * 86400 && at % 86400 < 4 * 3600,
    });
    assert.equal(times.length, 21);
    assert.ok(times[11] - times[0] < 86400, "the 12 free ones by the next session, each once its own crop is there");
    assert.ok(times[0] < 4 * 3600, "free buys in the first session");
    assert.ok(total >= 0.99 * 21 * LEVELS(3600 * SPEED), "still grows an hour's worth for each buy");
});

test("exotic: a crop held on its plots for its overgrowth isn't given up, or bought with what little there is", async () => {
    const { buyExotic, exoticCrop, exoticGrew, forgetExotic } = await importRepo(
        "src/cheats/helpers/automation/exotic.js"
    );
    market({ picks: [mark(1), mark(2)], crops: { ...lots, 1: 6, 2: 6 }, used: 5, at: 0 });
    forgetExotic();
    const farmer = { canGrow: () => true, on: (crop) => crop === exoticCrop(), plots: () => 1, gather() {} };
    const start = gga.TimeAway.h.GlobalTime;
    const minutes = (from, to) => {
        for (let at = from * 60; at < to * 60; at += 10) {
            gga.TimeAway.h.GlobalTime = start + at;
            buyExotic(farmer);
        }
    };
    minutes(0, 40);
    const crop = exoticCrop();
    assert.ok(crop !== null, "it still grows one");
    assert.equal(gga.OptionsListAccount[416], 5, "no buy on 6 crops");
    exoticGrew(crop, 1e6);
    gga.FarmCrop.h[crop] += 1e6;
    minutes(40, 90);
    assert.ok(gga.OptionsListAccount[416] > 5, "bought once its crop is there");
    forgetExotic();
});

test("exotic: a crop the plots never reach doesn't hold up other buys", async () => {
    const { times } = await playWeek({
        from: 0,
        used: 0,
        picks: [mark(1), mark(2)],
        crops: { ...lots, 1: 0 },
        reachable: (crop) => crop !== 1,
        online: (at) => at < 86400,
    });
    assert.equal(times.length, 21);
});

test("exotic: a small goal caps the wait too, and marking a crop with plenty buys soon", async () => {
    const few = await playWeek({ from: WEEK - 26 * 3600, used: 12, picks: [mark(1, 900)], crops: lots });
    assert.equal(few.times.length, 2, "two buys do it");
    assert.ok(few.times[0] < WEEK - 24 * 3600);
    const plenty = { ...lots, 1: 1e16 };
    const rich = await playWeek({ from: WEEK - 26 * 3600, used: 12, picks: [mark(1), mark(2)], crops: plenty });
    assert.ok(rich.times[0] < WEEK - 24.5 * 3600, "no longer than measuring takes");
});

test("exotic: the page reads each upgrade, what is on offer and the buys used", async () => {
    const { getAutomationFarming } = await importRepo("src/cheats/helpers/automation/farming.js");
    market({ crops: lots, levels: { 2: 70 }, used: 3 });
    const { used, allowed, upgrades: list } = getAutomationFarming().exotic;
    assert.deepEqual([used, allowed, list.length], [3, 10, 60]);
    assert.deepEqual(list[2], { id: 2, name: "UPGRADE_2", bonus: "+12.35%_and_1.12x_and_13", crop: 2, crops: 1e6, level: 70, offered: true, weeks: 1 }); // prettier-ignore
    assert.deepEqual([list[40].offered, list[40].weeks], [false, null], "never rolled here");
    // Three weeks on, slot 7 rolls row 40.
    const { Rand } = context;
    context.Rand = function (seed) {
        const its = new Rand(seed);
        this.rand = () => (seed === 1407 ? 40.5 / 60 : its.rand());
    };
    gga.TimeAway.h.GlobalTime += WEEK;
    const next = getAutomationFarming().exotic;
    assert.deepEqual([next.upgrades[40].weeks, next.weekStart], [3, 11 * WEEK * 1000]);
});
