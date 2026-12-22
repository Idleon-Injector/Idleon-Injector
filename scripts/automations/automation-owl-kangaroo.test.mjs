// Automation (#92): Orion the owl, and Poppy the kangaroo with her Tar Pit. "automation orion" and "automation poppy"
// buy their switched-on upgrades every second through the owl menu's own buy event: cheapest
// first, "Save for it" with the saving %, up to each stop-at level, only unlocked rows (decided with Lumi on 2026-11-10
// and 2026-11-11). With both Orion resets on, the one that brings the next megafeather sooner goes. With Poppy's menu
// closed, her catches land as the open menu lands them, and her shiny catch plays at the menu's pace (2026-12-20).
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval", "Date"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

// Owlz rows: 0-8 Orion, 9-20 Poppy, 21-28 the Tar Pit; [0] is the name ("_" and "|" for spaces), [3] what unlocks it,
// [5] the menu's line with its marks and [6] what a level adds there (Poppy and the Tar Pit).
const ORION = ["Feather_Generation", "Bonuses_of_Orion", "Feather_Multiplier", "Feather_Cheapener"];
const ORION_ROWS = [...ORION, "Feather|Restart", "Super_Feathers", "Shiny_Feathers", "Super_Cheapener"];
const owlz = [
    ...[...ORION_ROWS, "The_Great_Mega_Reset"].map((name, i) => [
        name,
        "0",
        "0",
        String(i * 100),
        "Nah",
        "Boosts_feather_generation_by_+}%,_cheaper_by_@%",
        "0",
    ]),
    ...Array.from({ length: 12 }, (_, i) => [`Poppy_${i}`, "0", "0", String(i * 10), "Nah", "Catch_+{_more_fish", "3"]),
    ...Array.from({ length: 8 }, (_, i) => [`Tar_${i}`, "0", "0", "0", "Nah", "Catch_]x_faster", "50"]),
];
// Each row's base price; a level costs base × (level + 1).
const BASE = { a: [10, 30, 20, 50, 400, 60, 70, 80, 2000], b: [5, 7, 9, 11, 13, 15, 100, 17, 19, 21, 23, 200] };
BASE.h = [3, 4, 6, 8, 10, 12, 14, 16];
const MONEY = { a: 253, b: 267, h: 296 };
const LEVELS = { a: 254, b: 268, h: 297 };
const cost = (letter, i) => BASE[letter][i] * (gga.OptionsListAccount[LEVELS[letter] + i] + 1);
const events = []; // every buy event the automation sent, "a3" and so on
let shinyTotals = 0; // how often the shiny total was added up again
let shinyThrows = false; // the shiny total breaks once

// The owl menu's buy event, as the game has it: it checks the price, takes it and adds a level; a restart or the
// mega reset sets feathers to 5 and zeroes the run (as v146's code does), the mega reset its restarts too; Poppy's
// resets are refused mid shiny catch.
const owlMenu = {
    _GenINFO: { 22: 0 },
    _UIinventory15: {},
    roll: { tiers: [], sizes: [] }, // what the next shiny roll ("e") lines up
    rollThrows: false,
    _customEvent_OwlStuffz() {
        events.push(this._TRIGGEREDtext);
        if (this._TRIGGEREDtext === "e") {
            if (this.rollThrows) throw new Error("the roll broke");
            this._UIinventory15[17].push("fish picture");
            Object.assign(this._GenINFO, { 23: [...this.roll.tiers], 24: [...this.roll.sizes], 27: [] });
            return;
        }
        const letter = this._TRIGGEREDtext[0];
        const i = Number(this._TRIGGEREDtext.slice(1));
        const ola = gga.OptionsListAccount;
        if (ola[MONEY[letter]] < cost(letter, i)) return;
        if (letter === "b" && (i === 6 || i === 11) && this._GenINFO[22] !== 0) return;
        ola[MONEY[letter]] -= cost(letter, i);
        ola[LEVELS[letter] + i]++;
        if (letter === "a" && (i === 4 || i === 8)) {
            ola[253] = 5;
            for (const at of [254, 256, 257, 259, 260, 261, 263]) ola[at] = 0;
            if (i === 8) ola[258] = ola[264] = 0;
        }
    },
};

const setGame = () => {
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    gga.CurrentMap = 3;
    gga.MenuType2 = 0;
    Object.assign(gga.CustomLists.h, { Owlz: owlz, MapName: Object.assign(Array(10).fill("Other"), { 3: "Town" }) });
    gga.OptionsListAccount = Array(320).fill(0);
    gga.PixelHelperActor[25] = { behaviors: { getBehavior: (name) => name === "ActorEvents_670" && owlMenu } };
    Object.assign(owlMenu._GenINFO, { 22: 0, 26: 0, 28: 0 });
    owlMenu.rollThrows = shinyThrows = false;
    owlMenu._UIinventory15[17] = ["menu picture"];
    const formulas = {
        OwlCost: (i) => cost("a", i),
        RooCost: (i) => cost("b", i),
        RooCost_T: (i) => cost("h", i),
        OwlFeatherRate: () => 42,
        OwlMegafeather: () => 0,
        RooTarOwned: () => 3,
        // A catch every 2 in fish timer 288 brings 10 fish; 4 in tartar timer 305 bring one; 100 fill the shiny bar.
        RooCatchREQ: () => 2,
        RooCatchFishQTY: () => 10,
        RooCatchREQ_T: () => 4,
        RooCatchREQ_S: () => 100,
        RooShinyMulti: () => {
            if (shinyThrows) throw new Error("the shiny total broke");
            shinyTotals += 1;
        },
    };
    context["scripts.ActorEvents_579"]._customBlock_Summoning = (name, i) => formulas[name](i);
    events.length = 0;
};
const configure = (settings) =>
    state.updateCheatConfig({
        automation: {
            orion: [],
            poppy: [],
            poppyTarpit: [],
            orionSaving: 10,
            poppySaving: 10,
            poppyTarpitSaving: 10,
            ...settings,
        },
    });
const entry = (key) => getAutomations().find(({ cheat: name }) => name === `automation ${key}`);
const levels = (letter, count) => gga.OptionsListAccount.slice(LEVELS[letter], LEVELS[letter] + count);
const on = (id, extra = {}) => ({ id: String(id), on: true, ...extra });

test("the overview lists Orion and Poppy beside Shops, the Tar Pit as part of Poppy", () => {
    const listed = readComputed("automation", "list").value.map(({ cheat: name, label }) => [name, label]);
    for (const pair of [
        ["automation orion", "Orion"],
        ["automation poppy", "Poppy"],
    ])
        assert.deepEqual(
            listed.find(([name]) => name === pair[0]),
            pair
        );
    assert.ok(!listed.some(([name, label]) => /tar ?pit/i.test(name + label)));
});

test("Orion's preset saves for The Great Mega Reset and Feather Restart, both switched off", () => {
    const { cheatConfig } = state;
    const defaults = (key) => cheatConfig.automation?.[key];
    // loadGame starts from config.js, before any test changes it.
    assert.deepEqual(defaults("orion"), [
        { id: "8", on: false, save: true },
        { id: "4", on: false, save: true },
    ]);
    assert.equal(defaults("orionSaving"), 10);
});

test("each tab reads its currency and every upgrade, locked ones with what unlocks them", () => {
    setGame();
    Object.assign(gga.OptionsListAccount, { 253: 1234, 263: 150, 255: 2 });
    const orion = readComputed("automation", "orion").value;
    assert.equal(orion.money, 1234);
    assert.equal(orion.rate, 42);
    assert.equal(orion.upgrades.length, 9);
    assert.deepEqual(orion.upgrades[1], {
        id: 1,
        name: "Bonuses_of_Orion",
        level: 2,
        cost: 90,
        unlockAt: 100,
        unlocked: true,
        bonus: "Boosts feather generation by +0%, cheaper by 16.66%",
    });
    // The menu's own line, filled in as the owl menu does: Feather Multiplier adds 5 a level, and "@" is 1 − 1/(1 + 10% × level).
    gga.OptionsListAccount[256] = 4;
    assert.equal(
        readComputed("automation", "orion").value.upgrades[2].bonus,
        "Boosts feather generation by +20%, cheaper by 28.57%"
    );
    assert.equal(orion.upgrades[2].unlocked, false, "200 feathers produced unlock it; 150 so far");
    assert.equal(orion.upgrades[0].unlockAt, 0, "the first upgrade is always open");

    const poppy = readComputed("automation", "poppy").value;
    assert.equal(poppy.upgrades.length, 12);
    assert.equal(poppy.rate, null);
    const tarpit = readComputed("automation", "tarpit").value;
    assert.deepEqual(
        tarpit.upgrades.map(({ unlocked }) => unlocked),
        [true, true, true, false, false, false, false, false],
        "RooTarOwned (3) rows are open"
    );
});

test("Orion buys switched-on upgrades cheapest first each second, never past the stop-at", async () => {
    setGame();
    gga.OptionsListAccount[253] = 200;
    gga.OptionsListAccount[263] = 1000;
    configure({ orion: [on(0, { stopAt: 3 }), on(2), { id: "3", on: false }] });
    assert.equal((await cheat("automation orion")).ok, true);
    assert.equal(entry("orion").on, true);

    mock.timers.tick(1000);
    // Row 0 costs 10, 20, 30 (it stops at level 3); row 2 costs 20, 40, 60, 80. Cheapest first (a tie goes to the
    // first row): 10, 20, 20, 30, 40, 60, and the 80 waits with 20 feathers left.
    assert.deepEqual(events, ["a0", "a0", "a2", "a0", "a2", "a2"]);
    assert.deepEqual(levels("a", 4), [3, 0, 3, 0]);
    assert.equal(gga.OptionsListAccount[253], 20);
    assert.equal(entry("orion").status, "Buying cheapest first; 6 levels bought since it started");
    assert.deepEqual(didOf("w1.automation.orion"), [
        "Bought Feather Multiplier to 3",
        "Bought Feather Generation to 3",
    ]);
    assert.deepEqual(standsOf("w1.automation.orion").picks, [{ what: "upgrade", on: 2, total: 9 }]);

    gga.OptionsListAccount[253] = 1000;
    mock.timers.tick(1000);
    assert.equal(levels("a", 1)[0], 3, "row 0 stays at its stop-at");
    assert.equal(levels("a", 4)[3], 0, "row 3 is switched off");
    await cheat("automation orion", false);
});

test("it never sends a buy the feathers can't pay for", async () => {
    setGame();
    gga.OptionsListAccount[253] = 9;
    configure({ orion: [on(0)] });
    await cheat("automation orion", true);
    mock.timers.tick(1000);
    assert.deepEqual(events, []);
    gga.OptionsListAccount[253] = 10;
    mock.timers.tick(1000);
    assert.deepEqual(events, ["a0"]);
    await cheat("automation orion", false);
});

test("a locked upgrade switched on ahead waits until the run has produced enough", async () => {
    setGame();
    gga.OptionsListAccount[253] = 500;
    gga.OptionsListAccount[263] = 199;
    configure({ orion: [on(2, { stopAt: 1 })] });
    await cheat("automation orion", true);
    mock.timers.tick(1000);
    assert.deepEqual(events, [], "the buy event skips the unlock check, so the automation must");
    gga.OptionsListAccount[263] = 200;
    mock.timers.tick(1000);
    assert.deepEqual(events, ["a2"]);
    await cheat("automation orion", false);
});

test("saved-for upgrades are saved for cheapest first; meanwhile the others go first up to saving% of the goal's price", async () => {
    setGame();
    // 1000 feathers made: a young run, so one more restart beats the Mega Reset (see the resets test below).
    gga.OptionsListAccount[263] = 1000;
    gga.OptionsListAccount[253] = 395;
    // Feather Restart (400) and Mega Reset (2000) are saved for; Feather Generation (10, 20, ...) is not.
    configure({ orion: [on(4, { save: true }), on(8, { save: true }), on(0)], orionSaving: 10 });
    await cheat("automation orion", true);
    mock.timers.tick(1000);
    // Saving at 10% of the 400 restart: the cap is 40, so 10, 20, 30 and 40 buy and 50 waits.
    assert.deepEqual(events, ["a0", "a0", "a0", "a0"]);
    assert.equal(gga.OptionsListAccount[253], 295);
    assert.equal(entry("orion").status, "Saving for Feather Restart (400); 4 levels bought since it started");

    gga.OptionsListAccount[253] = 400;
    mock.timers.tick(1000);
    assert.equal(events.at(-1), "a4", "the goal buys once affordable");
    assert.equal(gga.OptionsListAccount[258], 1);

    events.length = 0;
    gga.OptionsListAccount[263] = 1000; // the restart zeroed it, which locked both resets
    gga.OptionsListAccount[253] = 5000;
    mock.timers.tick(1000);
    assert.equal(events[0], "a0", "others within the cap go first, even with the goal affordable");
    assert.ok(events.includes("a8"), "then the goal buys: the Mega Reset, affordable now, beats another restart");
    assert.ok(!events.includes("a4"));

    // The goal's cost reads the way the game writes numbers.
    gga.OptionsListAccount[253] = 0;
    gga.OptionsListAccount[263] = 1000;
    gga.OptionsListAccount[258] = 12344; // Feather Restart costs 400 × 12345
    gga.OptionsListAccount[262] = 1e6;
    assert.match(entry("orion").status, /^Saving for Feather Restart \(4\.94M\);/);
    await cheat("automation orion", false);
});

test("with saving 0 the others wait for the whole goal", async () => {
    setGame();
    gga.OptionsListAccount[263] = 1e6;
    gga.OptionsListAccount[253] = 300;
    configure({ orion: [on(4, { save: true }), on(0)], orionSaving: 0 });
    await cheat("automation orion", true);
    mock.timers.tick(1000);
    assert.deepEqual(events, []);
    await cheat("automation orion", false);
});

test("nothing buys outside a character's map", async () => {
    setGame();
    gga.OptionsListAccount[253] = 100;
    configure({ orion: [on(0)] });
    await cheat("automation orion", true);
    context["com.stencyl.Engine"].engine.scene = { name: "CharSelect" };
    mock.timers.tick(1000);
    assert.deepEqual(events, []);
    assert.equal(entry("orion").status, "Waiting for a character to be in game");
    configure({ orion: [] });
    assert.equal(entry("orion").status, "No upgrade is switched on");
    await cheat("automation orion", false);
    gga.OptionsListAccount[253] = 100;
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    configure({ orion: [on(0)] });
    mock.timers.tick(1000);
    assert.deepEqual(events, [], "switched off, it buys nothing");
});

test("Poppy buys her own and the Tar Pit's upgrades with her menu closed too, and switched off it buys neither", async () => {
    setGame();
    Object.assign(gga.OptionsListAccount, { 267: 100, 280: 1000, 296: 100 });
    configure({ poppy: [on(0, { stopAt: 2 })], poppyTarpit: [on(1, { stopAt: 1 }), on(4)] });
    await cheat("automation poppy", true);
    mock.timers.tick(1000);
    // Tar Pit row 4 is past RooTarOwned (3), so only row 1 buys there.
    assert.deepEqual(events, ["b0", "b0", "h1"]);
    assert.deepEqual(levels("b", 1), [2]);
    assert.deepEqual(levels("h", 5), [0, 1, 0, 0, 0]);
    assert.equal(entry("poppy").status, "Buying cheapest first; 3 levels bought since it started");
    assert.deepEqual(didOf("w2.automation.poppy"), ["Bought Tar 1 to 1", "Bought Poppy 0 to 2"]);
    assert.deepEqual(standsOf("w2.automation.poppy").picks, [{ what: "upgrade", on: 3, total: 20 }]);

    await cheat("automation poppy", false);
    configure({ poppy: [on(0)], poppyTarpit: [on(1)] });
    events.length = 0;
    mock.timers.tick(5000);
    assert.deepEqual(events, [], "switched off, it buys neither");
});

test("fish and tartar fish are saved apart: one goal never holds back the other shop", async () => {
    setGame();
    // Poppy saves for a reset she can't pay; the Tar Pit has no goal. Then the other way round.
    Object.assign(gga.OptionsListAccount, { 267: cost("b", 6) - 1, 280: 1e6, 296: 1000 });
    configure({ poppy: [on(0), on(6, { save: true })], poppyTarpit: [on(0, { stopAt: 1 })], poppySaving: 0 });
    await cheat("automation poppy", true);
    mock.timers.tick(1000);
    assert.deepEqual(events, ["h0"], "the fish stay saved, the tartar fish are spent");
    assert.match(entry("poppy").status, /^Saving for Poppy 6 \([^)]+\); 1 level bought/);

    Object.assign(gga.OptionsListAccount, { 267: cost("b", 0), 296: cost("h", 2) - 1 });
    configure({
        poppy: [on(0, { stopAt: 1 })],
        poppyTarpit: [on(1), on(2, { save: true })],
        poppySaving: 100,
        poppyTarpitSaving: 0,
    });
    events.length = 0;
    mock.timers.tick(1000);
    assert.deepEqual(events, ["b0"], "the tartar fish stay saved, the fish are spent");

    configure({ poppy: [on(6, { save: true })], poppyTarpit: [on(2, { save: true })] });
    assert.match(entry("poppy").status, /^Saving for Poppy 6 \([^)]+\) and Tar 2 \([^)]+\); /, "both goals are said");
    await cheat("automation poppy", false);
});

test("a price the game can't give in one shop doesn't keep the other from buying, and is said", async () => {
    const summoning = context["scripts.ActorEvents_579"];
    for (const [broken, bought] of [
        ["RooCost", ["h0"]],
        ["RooCost_T", ["b0"]],
    ]) {
        setGame();
        const working = summoning._customBlock_Summoning;
        summoning._customBlock_Summoning = (name, ...rest) => {
            if (name === broken) throw new Error("no price");
            return working(name, ...rest);
        };
        Object.assign(gga.OptionsListAccount, { 267: 100, 280: 1000, 296: 100 });
        configure({ poppy: [on(0, { stopAt: 1 })], poppyTarpit: [on(0, { stopAt: 1 })] });
        await cheat("automation poppy", true);
        mock.timers.tick(1000);
        assert.deepEqual(events, bought);
        assert.equal(entry("poppy").failed, "no price");
        await cheat("automation poppy", false);
    }
});

test("the Tar Pit's old command is another name for Poppy", async () => {
    setGame();
    configure({});
    assert.ok((await cheat("automation tarpit", true)).ok);
    assert.equal(entry("poppy").on, true);
    await cheat("automation tarpit", false);
    assert.equal(entry("poppy").on, false);
});

test("with her menu closed, Poppy's catches land as her open menu lands them", async () => {
    setGame();
    // Timer 288 holds 7 (3 catches of 2, at 10 fish each); tartar timer 305 holds 9 (2 catches of 4).
    Object.assign(gga.OptionsListAccount, { 267: 5, 280: 50, 288: 7, 296: 1, 305: 9 });
    configure({ poppy: [] });
    await cheat("automation poppy", true);
    assert.equal(entry("poppy").status, "Landing catches; no upgrade is switched on");
    mock.timers.tick(1000);
    const o = gga.OptionsListAccount;
    assert.deepEqual([o[288], o[267], o[280]], [1, 35, 80], "whole catches land, the rest stays in the timer");
    assert.deepEqual([o[305], o[296]], [1, 3]);

    gga.MenuType2 = 65; // open, the menu lands them itself
    o[288] = 7;
    mock.timers.tick(1000);
    assert.equal(o[288], 7);
    await cheat("automation poppy", false);
});

test("a shiny catch: multipliers multiply the fish before and after them", async () => {
    const { shinyFish } = await importRepo("src/cheats/helpers/automation/clickers.js");
    // A tier 0 fish of 2, a ×3, a tier 4 fish of 5, a ×2, a tier 1 fish of 1.
    assert.deepEqual(shinyFish([0, -1, 4, -1, 1], [2, 3, 5, 2, 1]), [
        [0, 12],
        [4, 30],
        [1, 6],
    ]);
});

test("Poppy plays her shiny catch with her menu closed, at the menu's pace", async () => {
    setGame();
    const o = gga.OptionsListAccount;
    Object.assign(o, { 270: 1, 289: 250 }); // Shiny Lure is up; the bar holds 2.5 catches
    owlMenu.roll = { tiers: [2, -1, 0], sizes: [4, 3, 5] };
    shinyTotals = 0;
    configure({ poppy: [] });
    await cheat("automation poppy", true);
    mock.timers.tick(1000);
    assert.deepEqual(events, ["e"], "the game's own roll picks the fish");
    assert.deepEqual(owlMenu._UIinventory15[17], ["menu picture"], "the menu's pictures stay as they were");
    assert.equal(o[289], 50, "whole catches come off the bar, as the game's start takes them");
    assert.equal(o[283], 0, "the fish land when the menu's show of them would end");

    // Three fish: the show takes 0.5 × (3 + 3) + 2.6 = 5.6 seconds.
    mock.timers.tick(5000);
    assert.equal(o[283], 0);
    mock.timers.tick(1000);
    assert.deepEqual([o[283], o[281]], [12, 15], "the ×3 multiplies the 4 before it and the 5 after it");
    assert.equal(shinyTotals, 1, "the shiny total is added up again");
    assert.match(entry("poppy").status, /; 1 shiny catch since it started$/);
    assert.equal(didOf("w2.automation.poppy")[0], "Played the shiny catch");

    // Open, the player has the bar; a catch the game runs (_GenINFO[22]) is left alone too.
    events.length = 0;
    o[289] = 500;
    gga.MenuType2 = 65;
    mock.timers.tick(1000);
    gga.MenuType2 = 0;
    owlMenu._GenINFO[22] = 1;
    mock.timers.tick(1000);
    assert.deepEqual(events, []);

    // Over a million, the game's start empties the bar; a catch on its way in still lands when it stops.
    owlMenu._GenINFO[22] = 0;
    o[289] = 2e6;
    mock.timers.tick(1000);
    assert.equal(o[289], 0);
    await cheat("automation poppy", false);
    assert.equal(o[283], 24);
});

test("with both Orion resets on, the one that brings the next megafeather sooner goes", async () => {
    // 42 feathers a second; a restart makes feathers 3× faster (megafeather 6 is 0) but starts the run over: the new run
    // plays this one again 3× faster. Restart 400 (unlocks at 400 made), Mega Reset 2000 (unlocks at 800 made).
    configure({ orion: [on(4, { save: true }), on(8, { save: true })] });
    let status;
    const decide = async ({ feathers, made }) => {
        setGame();
        Object.assign(gga.OptionsListAccount, { 253: feathers, 263: made });
        await cheat("automation orion", true);
        mock.timers.tick(1000);
        status = entry("orion").status;
        await cheat("automation orion", false);
        return [...events];
    };
    // 60% of the Mega Reset: 800 to go is 19 s; the run so far took at least 1300 / 42 = 31 s, so restart first takes
    // (31 + 19) / 3 = 17 s.
    assert.deepEqual(await decide({ feathers: 1200, made: 1300 }), ["a4"]);
    // 90%: 200 to go is 5 s; restart first would take (45 + 5) / 3 = 17 s, so the restart waits.
    assert.deepEqual(await decide({ feathers: 1800, made: 1900 }), []);
    assert.equal(status, "Feather Restart waits for The Great Mega Reset (2K)");
    // 101%: the Mega Reset is affordable now.
    assert.deepEqual(await decide({ feathers: 2020, made: 2100 }), ["a8"]);
    // A Mega Reset still locked counts too: 10 made short of unlocking it, the restart waits.
    assert.deepEqual(await decide({ feathers: 1950, made: 790 }), []);
    assert.deepEqual(await decide({ feathers: 700, made: 700 }), ["a4"], "far from unlocking, the restart goes");
});

test("the Orion reset that was picked is saved for when either reset is", async () => {
    const run = async ({ orion, feathers, made, generation }) => {
        setGame();
        configure({ orion: [...orion, on(0)] });
        // Feather Generation costs 10 a level more each time: 189 levels make the next one 1900.
        Object.assign(gga.OptionsListAccount, { 253: feathers, 254: generation, 263: made });
        await cheat("automation orion", true);
        mock.timers.tick(1000);
        await cheat("automation orion", false);
        return [...events];
    };
    const save = { save: true };
    // The Mega Reset (2000) is 10 made short of unlocking, so the restart waits for it.
    const locked = { feathers: 1950, made: 790, generation: 189 };
    assert.deepEqual(await run({ ...locked, orion: [on(4, save), on(8, save)] }), [], "1900 is over 10% of 2000");
    assert.deepEqual(await run({ ...locked, orion: [on(4, save), on(8)] }), []);
    assert.deepEqual(await run({ ...locked, orion: [on(4), on(8, save)] }), []);
    assert.deepEqual(await run({ ...locked, orion: [on(4), on(8)] }), ["a0"], "nothing is saved for");
    assert.deepEqual(
        await run({ orion: [on(4, save), on(8, save)], feathers: 2500, made: 790, generation: 189 }),
        [],
        "affordable but still locked, it isn't bought"
    );
    assert.deepEqual(
        await run({ orion: [on(4, save), on(8, save)], feathers: 1950, made: 790, generation: 19 }),
        ["a0"],
        "one at 10% of its price (200) still goes first, the next (210) waits"
    );
    // Unlocked and 200 short: with only the restart saved for, the Mega Reset it waits for is the goal.
    const near = { feathers: 1900, made: 1900, generation: 189 };
    assert.deepEqual(await run({ ...near, orion: [on(4, save), on(8)] }), []);
    // Young run: the restart (400) goes first, and is saved for though only the Mega Reset has the switch.
    const young = { feathers: 390, made: 1000, generation: 29 };
    assert.deepEqual(await run({ ...young, orion: [on(4), on(8, save)] }), [], "300 is over 10% of 400");
});

test("Orion times the run from the reset it saw, so an old run's restart waits", async () => {
    setGame();
    const o = gga.OptionsListAccount;
    configure({ orion: [on(4, { save: true }), on(8, { save: true })] });
    Object.assign(o, { 253: 0, 263: 500 });
    await cheat("automation orion", true);
    o[263] = 0; // a reset: the run begins
    mock.timers.tick(1000);
    mock.timers.tick(60000);
    // 60% as above, but the run took 61 s: restart first is (61 + 19) / 3 = 27 s, more than the 19 s wait.
    Object.assign(o, { 253: 1200, 263: 1300 });
    mock.timers.tick(1000);
    assert.deepEqual(events, []);
    assert.match(entry("orion").status, /^Feather Restart waits for The Great Mega Reset/);
    await cheat("automation orion", false);
});

test("Poppy's resets wait while her shiny catch is on its way in, then go once it landed", async () => {
    setGame();
    const o = gga.OptionsListAccount;
    Object.assign(o, { 267: 1000, 280: 1000, 270: 1, 289: 150 });
    owlMenu.roll = { tiers: [0], sizes: [7] };
    configure({ poppy: [on(6, { stopAt: 1 }), on(11, { stopAt: 1 })] });
    await cheat("automation poppy", true);
    mock.timers.tick(1000);
    assert.deepEqual(events, ["e"], "the catch started, so both resets wait");
    mock.timers.tick(3000);
    assert.deepEqual(events, ["e"]);
    // One fish: the show takes 0.5 × 4 + 2.6 = 4.6 s, so it lands on the next tick, which then buys the resets.
    mock.timers.tick(2000);
    assert.deepEqual(events, ["e", "b6", "b11"]);
    assert.equal(o[281], 7, "the fish landed before the reset");
    await cheat("automation poppy", false);
});

test("fish saved for a reset stay saved while a shiny catch holds it back", async () => {
    setGame();
    const o = gga.OptionsListAccount;
    // Poppy's row 0 costs less than the fish held, but the reset is saved for and nothing else may cost anything.
    Object.assign(o, { 267: cost("b", 6), 280: 1000, 270: 1, 289: 100 });
    owlMenu.roll = { tiers: [0], sizes: [7] };
    configure({ poppy: [on(6, { save: true, stopAt: 1 }), on(0)], poppySaving: 0 });
    await cheat("automation poppy", true);
    mock.timers.tick(1000);
    assert.deepEqual(events, ["e"], "the reset waits for the catch, and its fish aren't spent on the other upgrade");
    assert.match(entry("poppy").status, /^Saving for /);
    mock.timers.tick(5000);
    assert.deepEqual(events.slice(0, 2), ["e", "b6"], "it goes once the catch landed");
    await cheat("automation poppy", false);
});

test("opening Poppy's menu lands a catch on its way in at once", async () => {
    setGame();
    const o = gga.OptionsListAccount;
    Object.assign(o, { 270: 1, 289: 100 });
    owlMenu.roll = { tiers: [1], sizes: [4] };
    configure({ poppy: [] });
    await cheat("automation poppy", true);
    mock.timers.tick(1000);
    assert.deepEqual([events, o[282]], [["e"], 0]);
    gga.MenuType2 = 65;
    mock.timers.tick(1000);
    assert.equal(o[282], 4, "landed before she can buy a reset in the menu");
    await cheat("automation poppy", false);
});

test("a shiny catch that breaks pays once and leaves the menu's pictures", async () => {
    setGame();
    const o = gga.OptionsListAccount;
    Object.assign(o, { 270: 1, 289: 100 });
    owlMenu.roll = { tiers: [0], sizes: [3] };
    configure({ poppy: [] });
    await cheat("automation poppy", true);
    owlMenu.rollThrows = true;
    mock.timers.tick(1000);
    assert.deepEqual(owlMenu._UIinventory15[17], ["menu picture"], "a roll that throws puts the pictures back");
    owlMenu.rollThrows = false;
    mock.timers.tick(1000);
    shinyThrows = true;
    mock.timers.tick(5000);
    shinyThrows = false;
    mock.timers.tick(3000);
    assert.equal(o[281], 3, "the shiny total broke after the fish landed; they aren't paid again");
    await cheat("automation poppy", false);
});

test("Poppy's resets wait while a shiny catch runs", async () => {
    setGame();
    gga.MenuType2 = 65;
    Object.assign(gga.OptionsListAccount, { 267: 1000, 280: 1000 });
    owlMenu._GenINFO[22] = 1;
    configure({ poppy: [on(6, { stopAt: 1 }), on(11, { stopAt: 1 })] });
    await cheat("automation poppy", true);
    mock.timers.tick(1000);
    assert.deepEqual(events, [], "the game would refuse both");
    owlMenu._GenINFO[22] = 0;
    mock.timers.tick(1000);
    assert.deepEqual(events, ["b6", "b11"]);
    await cheat("automation poppy", false);
});
