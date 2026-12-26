// Automation (#92): "automation summoning" buys the switched-on W6 summoning board upgrades with essence, the way a
// click on the board does, each essence colour saving and buying on its own ("Save for it" and saving %,
// decided with Lumi on 2026-11-10 and 2026-11-17), up to the stop-at and the max level, paused while the board is open.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadCommonJs, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval", "Date"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

const WHITE = 0;
const GREEN = 1;

// SummonUPG rows as the game splits them: [x, y, colour, name, base cost, cost multi, bonus, 0, max, parent, doubler, text].
const row = (colour, name, base, max, parent, text = "+{%_bonus") => [
    0,
    0,
    colour,
    name,
    base,
    2,
    1,
    0,
    max,
    parent,
    0,
    text,
];
const filler = (i) => row(WHITE, `Filler_${i}`, 1, 9999, 70); // behind an upgrade that stays at 0
const rolls = []; // the next randomFloat() results; 0.99 once they run out (no luck)
let board;
const setBoard = () => {
    context["com.stencyl.Engine"].engine.scene = { name: "Spirit_Town" };
    const list = Array.from({ length: 82 }, (_, i) => filler(i));
    list[0] = row(WHITE, "Rooted_Soul", 10, 9999, -1, "+{%_damage_per_win@}_total");
    list[1] = row(WHITE, "Cheap_Seed", 1, 9999, 0);
    list[2] = row(WHITE, "Familiar", 100, 25, 0, "Summon_a_familiar,_resets_in_|");
    list[3] = row(WHITE, "Short_Road", 5, 2, 0);
    list[4] = row(WHITE, "Green_Summoning", 50, 1, 0);
    list[9] = row(GREEN, "Green_Thumb", 4, 9999, 4);
    list[10] = row(GREEN, "Green_Leaf", 3, 9999, 4);
    list[71] = row(7, "Muddah_Call", 1, 9999, 71);
    Object.assign(gga.CustomLists.h, {
        SummonUPG: list,
        MapName: Object.assign(Array(400).fill("Other"), { 330: "Spirit_Town" }),
    });
    Object.assign(gga, {
        CurrentMap: 330,
        MenuType2: 0,
        // levels, (unused), essence by colour, (shop timers), familiars by tier
        Summon: [Array(82).fill(0), [], [1000, 1000, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0], Array(8).fill(0)],
        QuestComplete: { h: { Lafu_Shi6: 0, Sussy_Gene3: 0 } },
        QuestStatus: { h: { Lafu_Shi6: [0], Sussy_Gene3: [0] } },
        DNSM: { h: { CalcTalentMAP: { h: {} } } },
        Lv0: Object.assign(Array(20).fill(0), { 18: 50 }),
        OptionsListAccount: Array(400).fill(0),
        TimeAway: { h: { ShopRestock: 100 } },
    });
    gga.Summon[0][0] = 1; // the root has a level, so its children show
    board = { _GenINFO: Array(200).fill(0) };
    gga.PixelHelperActor[24] = { behaviors: { getBehavior: (name) => (name === "ActorEvents_623" ? board : null) } };
    const bonus = { 39: 0, 6: 0 };
    const summon = context["scripts.ActorEvents_579"];
    summon._customBlock_Summoning = (kind, i) => {
        if (kind === "UpgCost") return gga.CustomLists.h.SummonUPG[i][4] * 2 ** gga.Summon[0][i];
        if (kind === "SummUpgBonus") return bonus[i] ?? gga.Summon[0][i];
        if (kind === "SummVictories") return 3;
        return 0;
    };
    summon._customBlock_Spelunk = () => 0;
    summon._customBlock_Thingies = () => 0; // no free familiars
    context["scripts.ActorEvents_345"]._customBlock_getbonus2 = () => 0; // no double familiars
    context["scripts.ActorEvents_189"]._customBlock_CommaNotation = (x) => String(x);
    context["scripts.ActorEvents_266"]._customBlock_timeDisp2 = (s) => `${s}s`;
    context["com.stencyl.behavior.Script"].randomFloat = () => rolls.shift() ?? 0.99;
    rolls.length = 0;
    return { bonus, summon };
};
const setPicks = (entries, saving = {}) =>
    state.updateCheatConfig({
        automation: {
            summoning: entries,
            summoningSaving: ["white", "green", "yellow", "blue", "purple", "red", "cyan", "teal"].map(
                (colour) => saving[colour] ?? 10
            ),
        },
    });
const automation = () => getAutomations().find(({ id }) => id === "w6.automation.summoning");
const levels = () => gga.Summon[0].slice(0, 11);
const second = () => mock.timers.tick(1000);

test("the tab reads each colour's essence and every upgrade, with its lock, bonus and max", () => {
    setBoard();
    gga.Summon[4][0] = 4;
    gga.Summon[4][2] = 1;
    setPicks([{ id: "1", on: true, save: true }]);
    const { waiting, essences, upgrades } = readComputed("automation", "summoning").value;
    assert.equal(waiting, null);
    assert.equal(essences.length, 8);
    assert.deepEqual(essences[0], { name: "white", owned: 1000, goal: { id: 1, cost: 1 } });
    assert.deepEqual(essences[1], { name: "green", owned: 1000, goal: null });
    assert.deepEqual(upgrades[0], {
        id: 0,
        name: "Rooted_Soul",
        colour: 0,
        bonus: "+1%_damage_per_win3_total",
        note: null,
        level: 1,
        max: null,
        cost: 20,
        unlocked: true,
        lockedBy: { parent: null },
    });
    assert.equal(upgrades[2].note, "Familiars: 4 Slime, 1 Bloomy");
    assert.equal(upgrades[2].bonus, "Summon_a_familiar,_resets_in_100s");
    assert.equal(upgrades[2].max, 25);
    assert.deepEqual([upgrades[9].unlocked, upgrades[9].lockedBy], [false, { parent: "Green_Summoning" }]);
    assert.deepEqual([upgrades[71].unlocked, upgrades[71].lockedBy], [false, { lore: true }]);
});

test("each colour buys its switched-on upgrades cheapest first with its own essence, up to the stop-at", async () => {
    setBoard();
    gga.Summon[0][4] = 1; // green is open
    gga.Summon[2][GREEN] = 20;
    setPicks([
        { id: "1", on: true, stopAt: 3 },
        { id: "3", on: true },
        { id: "9", on: true },
        { id: "10", on: true },
    ]);
    assert.equal((await cheat("automation summoning")).ok, true);
    assert.equal(automation().on, true);
    second();
    // White: Cheap_Seed 1, 2, 4 (stop-at 3), Short_Road 5, 10 (max 2). Green: Leaf 3, Thumb 4, Leaf 6, then 7 left.
    assert.deepEqual(levels(), [1, 3, 0, 2, 1, 0, 0, 0, 0, 1, 2]);
    assert.equal(gga.Summon[2][WHITE], 1000 - 7 - 15);
    assert.equal(gga.Summon[2][GREEN], 20 - 3 - 4 - 6);
    assert.equal(automation().status, "Buying cheapest first");
    assert.deepEqual(didOf("w6.automation.summoning"), ["Bought 4 upgrades"]);
    assert.deepEqual(standsOf("w6.automation.summoning").picks, [{ what: "upgrade", on: 4, total: 82 }]);

    // Nothing qualifies any more until essence arrives; no level passes its stop-at or max.
    second();
    assert.deepEqual(levels(), [1, 3, 0, 2, 1, 0, 0, 0, 0, 1, 2]);
    gga.Summon[2][GREEN] = 8;
    second();
    assert.deepEqual(levels().slice(9), [2, 2], "Thumb 8 buys, Leaf 12 waits");
    assert.equal(gga.Summon[2][GREEN], 0);
    await cheat("automation summoning", false);
});

test("a stop-at with a fraction (typed into the config file) stops below it", async () => {
    setBoard();
    setPicks([{ id: "1", on: true, stopAt: 2.5 }]);
    gga.Summon[0][5] = 299;
    await cheat("automation summoning", true);
    second();
    second();
    assert.equal(gga.Summon[0][1], 2, "level 3 would pass 2.5");
    await cheat("automation summoning", false);
});

test("the buy keeps the board's books: quest steps and the cached total level", async () => {
    setBoard();
    setPicks([{ id: "1", on: true, stopAt: 2 }]);
    gga.Summon[0][5] = 299;
    await cheat("automation summoning", true);
    second();
    assert.equal(gga.Summon[0][1], 2);
    assert.equal(gga.QuestStatus.h.Lafu_Shi6[0], 2, "one quest step per level");
    assert.equal(gga.DNSM.h.CalcTalentMAP.h[595], 302);
    assert.equal(board._GenINFO[170], 3);

    gga.QuestComplete.h.Lafu_Shi6 = 1;
    setPicks([{ id: "1", on: true, stopAt: 3 }]);
    second();
    assert.equal(gga.QuestStatus.h.Lafu_Shi6[0], 2, "a finished quest counts no more");
    await cheat("automation summoning", false);
});

test("an affordable saved-for upgrade goes first; a goal makes the others save, per colour's saving %", async () => {
    setBoard();
    gga.Summon[2][WHITE] = 60;
    // Familiar (100) is the goal; saving 70% keeps 30 of it, so 30 of the 60 may go to the others meanwhile.
    setPicks(
        [
            { id: "2", on: true, save: true },
            { id: "1", on: true, stopAt: 4 },
            { id: "3", on: true },
        ],
        { white: 70 }
    );
    await cheat("automation summoning", true);
    second();
    assert.match(automation().status, /^Saving for \w[\w ]*, 100 white essence$/);
    // Cheap_Seed 1, 2, 4, 8 (stop-at 4) and Short_Road 5 and 10: 30 in all, and the kept 30 stays.
    assert.deepEqual(levels().slice(0, 4), [1, 4, 0, 2]);
    assert.equal(gga.Summon[2][WHITE], 60 - 15 - 15);
    assert.deepEqual(readComputed("automation", "summoning").value.essences[0].goal, { id: 2, cost: 100 });

    // At 0% saving the others wait for the goal entirely.
    setBoard();
    gga.Summon[2][WHITE] = 60;
    setPicks(
        [
            { id: "2", on: true, save: true },
            { id: "1", on: true },
        ],
        { white: 0 }
    );
    second();
    assert.equal(gga.Summon[0][1], 0);
    assert.equal(gga.Summon[2][WHITE], 60);

    // Another colour's saving % is its own: green at 100% spends while white saves.
    gga.Summon[0][4] = 1;
    gga.Summon[2][GREEN] = 3;
    setPicks(
        [
            { id: "9", on: true, save: true },
            { id: "10", on: true },
            { id: "2", on: true, save: true },
            { id: "1", on: true },
        ],
        { white: 0, green: 100 }
    );
    second();
    assert.deepEqual([gga.Summon[0][1], gga.Summon[0][10]], [0, 1]);

    // A saved-for upgrade buys before a cheaper one once affordable.
    setBoard();
    gga.Summon[2][WHITE] = 6;
    setPicks(
        [
            { id: "3", on: true, save: true },
            { id: "1", on: true },
        ],
        { white: 0 }
    );
    second();
    assert.deepEqual([gga.Summon[0][3], gga.Summon[0][1]], [1, 0]);
    assert.equal(gga.Summon[2][WHITE], 1);
    await cheat("automation summoning", false);
});

test("it never buys what it can't afford, locked upgrades, or past the max", async () => {
    setBoard();
    gga.Summon[2][WHITE] = 4;
    gga.Summon[2][7] = 100;
    gga.Summon[0][3] = 2; // at its max of 2
    setPicks([
        { id: "4", on: true }, // 50, more than the 4 owned
        { id: "9", on: true }, // green: locked until Green_Summoning has a level
        { id: "71", on: true }, // teal: locked until Spelunking's lore flag
        { id: "3", on: true },
    ]);
    await cheat("automation summoning", true);
    second();
    assert.deepEqual(levels(), [1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0]);
    assert.equal(gga.Summon[0][71], 0);
    assert.equal(gga.Summon[2][WHITE], 4);

    // The lore flag opens Muddah's row.
    context["scripts.ActorEvents_579"]._customBlock_Spelunk = (kind, n) =>
        kind === "DoWeHaveLoreN1" && n === 4 ? 1 : 0;
    second();
    // 1 + 2 + 4 + 8 + 16 + 32 of the 100 teal essence; the next level's 64 waits.
    assert.equal(gga.Summon[0][71], 6);
    assert.equal(gga.Summon[2][7], 37);

    // A maxed upgrade, though cheapest (Short_Road's 20), doesn't hold up the 50 one; nothing passes a max of 1.
    gga.Summon[2][WHITE] = 160;
    second();
    assert.deepEqual([gga.Summon[0][3], gga.Summon[0][4]], [2, 1]);
    assert.equal(gga.Summon[2][WHITE], 110);
    await cheat("automation summoning", false);
});

test("it pauses while the board is open and outside a character's map", async () => {
    setBoard();
    setPicks([{ id: "1", on: true }]);
    await cheat("automation summoning", true);

    gga.MenuType2 = 60;
    second();
    assert.equal(gga.Summon[0][1], 0);
    assert.equal(automation().status, "Paused while the summoning board is open");
    assert.equal(readComputed("automation", "summoning").value.waiting, "Paused while the summoning board is open");
    assert.equal(readComputed("automation", "summoning").value.essences[0].goal, null);

    gga.MenuType2 = 0;
    context["com.stencyl.Engine"].engine.scene = { name: "CharSelect" };
    second();
    assert.equal(gga.Summon[0][1], 0);
    assert.equal(automation().status, "Waiting for a character to be in game");

    context["com.stencyl.Engine"].engine.scene = { name: "Spirit_Town" };
    second();
    assert.equal(gga.Summon[0][1] > 0, true);

    setPicks([]);
    assert.equal(automation().status, "No summoning upgrade is switched on");
    await cheat("automation summoning", false);
});

test("without the board actor nothing is spent", async () => {
    setBoard();
    gga.PixelHelperActor[24] = 0; // the game's "not created yet"
    setPicks([{ id: "1", on: true }]);
    await cheat("automation summoning", true);
    second();
    assert.equal(gga.Summon[0][1], 0);
    assert.equal(gga.Summon[2][WHITE], 1000);
    assert.match(automation().error, /getBehavior/);
    await cheat("automation summoning", false);

    // At character select the board isn't made either: the page says why (stateAccessors.js).
    const players = gga.UserInfo;
    gga.UserInfo = [0];
    assert.deepEqual(readComputed("automation", "summoning"), { error: "No character in play." });
    gga.UserInfo = players;
});

test("the Familiar rolls its tier, double and merge exactly as the board does", async () => {
    const { bonus, summon } = setBoard();
    gga.Summon[2][WHITE] = 100;
    setPicks([{ id: "2", on: true, stopAt: 1 }]);
    await cheat("automation summoning", true);
    second();
    assert.equal(gga.Summon[0][2], 1);
    assert.deepEqual(gga.Summon[4].slice(0, 3), [1, 0, 0], "no skipping bonus: always a tier 0 familiar");
    assert.equal(gga.Summon[2][WHITE], 0);

    // Skipping (bonus 39) above 0.5: the first roll under 12.5% x (1 + b/100) makes it tier 1.
    bonus[39] = 100;
    gga.Summon[2][WHITE] = 200;
    setPicks([{ id: "2", on: true, stopAt: 2 }]);
    rolls.push(0.99, 0.2); // no free familiar, then 0.2 < 0.25: tier 1
    second();
    assert.deepEqual(gga.Summon[4].slice(0, 3), [1, 1, 0]);

    // The second tier roll (2% x 2) gives tier 2; the double roll adds another of that tier.
    context["scripts.ActorEvents_345"]._customBlock_getbonus2 = (a, b, c) =>
        a === 2 && b === 596 && c === -1 ? 50 : 0;
    gga.Summon[2][WHITE] = 400;
    setPicks([{ id: "2", on: true, stopAt: 3 }]);
    rolls.push(0.99, 0.9, 0.03, 0.4); // no free, not tier 1, tier 2, double (0.4 < 50%)
    second();
    assert.deepEqual(gga.Summon[4].slice(0, 3), [1, 1, 2]);

    // Merging (bonus 6): 3 + t of tier t become one of tier t + 1, in one pass up the tiers.
    bonus[6] = 1;
    context["scripts.ActorEvents_345"]._customBlock_getbonus2 = () => 0;
    gga.Summon[4] = [2, 3, 4, 5, 0, 0, 0, 0];
    gga.Summon[2][WHITE] = 800;
    setPicks([{ id: "2", on: true, stopAt: 4 }]);
    second();
    // Tier 0 reaches 3 and merges into tier 1 (now 4), which merges into tier 2 (5), into tier 3 (6), into tier 4.
    assert.deepEqual(gga.Summon[4], [0, 0, 0, 0, 1, 0, 0, 0]);
    assert.equal(gga.QuestStatus.h.Sussy_Gene3[0], 1, "a tier-4 familiar flags the Regalis quest step");

    // A free familiar refunds the level but keeps the essence spent.
    summon._customBlock_Thingies = (kind, n) => (kind === "LegendPTS_bonus" && n === 4 ? 50 : 0);
    gga.Summon[2][WHITE] = 3200;
    setPicks([{ id: "2", on: true, stopAt: 5 }]);
    rolls.push(0.1); // free familiar; then 0.99s: the next buy isn't free
    second();
    // Two buys of 1600 for one level: the free one gave its level back, and level 4 was bought again.
    assert.equal(gga.Summon[0][2], 5);
    assert.equal(gga.Summon[2][WHITE], 0);
    await cheat("automation summoning", false);
});

test("a config file's picks, a plain list like Shops', load through the injector's merge and buy", async () => {
    setBoard();
    const { deepMerge } = loadCommonJs("src/modules/utils/objectUtils.js");
    const { validateConfig } = loadCommonJs("src/modules/utils/helpers.js");
    const defaults = loadCommonJs("config.js").cheatConfig;
    const custom = { automation: { summoning: [{ id: 1, on: true, stopAt: 2 }] } };
    validateConfig(defaults, custom, "");
    state.updateCheatConfig({ automation: deepMerge(defaults, custom).automation });
    await cheat("automation summoning", true);
    second();
    assert.equal(gga.Summon[0][1], 2, "Cheap_Seed buys up to its stop-at");
    assert.equal(automation().status, "Buying cheapest first");
    await cheat("automation summoning", false);
});

// A tick asks the game's cost function only for colours that can buy (#3.0.1 measurement: 7.7 ms a tick otherwise).
const countCosts = (summon) => {
    const real = summon._customBlock_Summoning;
    const asked = Array(8).fill(0);
    summon._customBlock_Summoning = (kind, i, ...rest) => {
        if (kind === "UpgCost") asked[gga.CustomLists.h.SummonUPG[i][2]]++;
        return real(kind, i, ...rest);
    };
    return () => asked.splice(0, 8, ...Array(8).fill(0));
};

test("a colour that can't afford anything costs no cost calls until it can, then buys at once", async () => {
    const { summon } = setBoard();
    const asked = countCosts(summon);
    gga.Summon[0][4] = 1; // green is open
    gga.Summon[2][WHITE] = 0;
    gga.Summon[2][GREEN] = 2;
    setPicks([
        { id: "1", on: true },
        { id: "9", on: true },
        { id: "10", on: true },
    ]);
    await cheat("automation summoning", true);
    second();
    assert.deepEqual(asked().slice(0, 2), [1, 2], "the first tick scans each colour once");
    for (let i = 0; i < 5; i++) second();
    assert.deepEqual(asked(), Array(8).fill(0), "Cheap_Seed (1) and Green_Leaf (3) are out of reach: no cost calls");

    gga.Summon[2][GREEN] = 3; // exactly Green_Leaf's cost
    second();
    assert.equal(gga.Summon[0][10], 1, "buys on the first tick it can");
    assert.equal(asked()[WHITE], 0, "white stays skipped");
    gga.Summon[2][WHITE] = 1;
    second();
    assert.equal(gga.Summon[0][1], 1);
    await cheat("automation summoning", false);
});

test("a goal's saving % sets when a colour may buy again", async () => {
    const { summon } = setBoard();
    const asked = countCosts(summon);
    gga.Summon[2][WHITE] = 29;
    const picks = [
        { id: "2", on: true, save: true },
        { id: "1", on: true },
    ];
    // Familiar (100) is the goal; 0% saving gives the others nothing, so white needs the whole 100.
    setPicks(picks, { white: 0 });
    await cheat("automation summoning", true);
    second();
    asked();
    gga.Summon[2][WHITE] = 99;
    second();
    assert.equal(asked()[WHITE], 0, "99 can't buy anything");
    assert.equal(gga.Summon[0][1], 0);
    // At 70% the others may spend 70 of it first: Cheap_Seed's 1, 2, 4, 8, 16 and 32 buy (63), and its 64 waits.
    setPicks(picks, { white: 70 });
    second();
    assert.equal(gga.Summon[0][1], 6, "the others buy first");
    assert.equal(gga.Summon[2][WHITE], 36);
    await cheat("automation summoning", false);
});

test("a settings save, the player's own level or a lower cost from elsewhere opens a skipped colour", async () => {
    const { summon } = setBoard();
    const asked = countCosts(summon);
    gga.Summon[2][WHITE] = 4;
    setPicks([{ id: "4", on: true }]); // Green_Summoning, 50
    await cheat("automation summoning", true);
    second();
    second();
    assert.equal(asked()[WHITE], 1);

    setPicks([
        { id: "4", on: true },
        { id: "1", on: true },
    ]); // Cheap_Seed, 1
    second();
    assert.equal(gga.Summon[0][1], 2, "a new pick buys on the next tick (1, then 2)");
    assert.equal(gga.Summon[2][WHITE], 1);

    gga.Summon[0][1] = 0; // the player's own change to a level, here back to 0
    second();
    assert.equal(gga.Summon[0][1], 1, "seen on the next tick");

    // Another system halves every cost: no level, pick or saving changed, so the scan every 30 s finds it.
    asked();
    const real = summon._customBlock_Summoning;
    summon._customBlock_Summoning = (kind, i, ...rest) =>
        kind === "UpgCost" ? real(kind, i, ...rest) / 2 : real(kind, i, ...rest);
    gga.Summon[2][WHITE] = 1; // level 2 cost 2, now 1
    for (let i = 0; i < 28; i++) second();
    assert.equal(gga.Summon[0][1], 1, "still waiting");
    second();
    second();
    assert.equal(gga.Summon[0][1], 2, "Cheap_Seed's level 2 at half price (1)");
    await cheat("automation summoning", false);
});

test("only one skipped colour a tick is scanned again for lower costs", async () => {
    const { summon } = setBoard();
    const asked = countCosts(summon);
    gga.Summon[0][4] = 1;
    gga.Summon[2] = [0, 0, 0, 0, 0, 0, 0, 0];
    setPicks([
        { id: "1", on: true },
        { id: "9", on: true },
        { id: "10", on: true },
    ]);
    await cheat("automation summoning", true);
    second();
    asked();
    for (let i = 0; i < 29; i++) second();
    assert.deepEqual(asked().slice(0, 2), [0, 0]);
    second();
    assert.deepEqual(asked().slice(0, 2), [1, 0], "white first");
    second();
    assert.deepEqual(asked().slice(0, 2), [0, 2], "then green");
    await cheat("automation summoning", false);
});

test("catch-up still buys up to 100 levels a tick", async () => {
    const { summon } = setBoard();
    const real = summon._customBlock_Summoning;
    summon._customBlock_Summoning = (kind, i, ...rest) => (kind === "UpgCost" && i === 1 ? 1 : real(kind, i, ...rest));
    gga.Summon[2][WHITE] = 250;
    setPicks([{ id: "1", on: true }]);
    await cheat("automation summoning", true);
    second();
    assert.equal(gga.Summon[0][1], 100);
    second();
    assert.equal(gga.Summon[0][1], 200);
    second();
    assert.equal(gga.Summon[0][1], 250);
    assert.equal(gga.Summon[2][WHITE], 0);
    await cheat("automation summoning", false);
});

test("a saved goal finished by the 100th buy of a tick doesn't hold up the next tick", async () => {
    const { summon } = setBoard();
    const real = summon._customBlock_Summoning;
    summon._customBlock_Summoning = (kind, i, ...rest) =>
        kind === "UpgCost" && (i === 1 || i === 5) ? (i === 5 ? 100 : 20) : real(kind, i, ...rest);
    gga.Summon[0][70] = 1; // opens Filler_5
    gga.Summon[2][WHITE] = 10020;
    setPicks([
        { id: "5", on: true, save: true, stopAt: 100 }, // the goal, 100 each, bought 100 times
        { id: "1", on: true }, // 20, over the 10% cap of 10, waits behind the goal
    ]);
    await cheat("automation summoning", true);
    second();
    assert.deepEqual([gga.Summon[0][5], gga.Summon[0][1], gga.Summon[2][WHITE]], [100, 0, 20]);
    second();
    assert.equal(gga.Summon[0][1], 1, "the 20 left buys Cheap_Seed on the next tick");
    await cheat("automation summoning", false);
});

test("Muddah's lore flag is only asked for while Muddah is switched on", async () => {
    const { summon } = setBoard();
    let asked = 0;
    summon._customBlock_Spelunk = () => (asked++, 0);
    setPicks([{ id: "1", on: true }]);
    await cheat("automation summoning", true);
    for (let i = 0; i < 3; i++) second();
    assert.equal(asked, 0);
    setPicks([
        { id: "1", on: true },
        { id: "71", on: true },
    ]);
    second();
    assert.ok(asked > 0);
    await cheat("automation summoning", false);
});
