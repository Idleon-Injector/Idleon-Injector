// Jelly auto-play ("automation jelly"): opens the Jelly Operator while no menu is open, buys what the planner picks,
// picks its fever, plays each operation (Steroid at the start, Revival Shots on the strongest cells) and closes the menu
// when none are left. The menu here is a stand-in whose click handler has the game's click areas (ActorEvents_741
// _event_15) and takes the Bloodcells and the operation as the game does.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { SHELF, fillGame, jellyAnswers, stateOf } from "../jelly-dish.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval", "Date"] });
const { gga, context, cheat, state: cheats } = await loadGame();
const { cheatConfig: config } = await importRepo("src/cheats/core/state.js");
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const autoplay = await importRepo("src/cheats/helpers/automation/summoningAutoplay.js");

const status = () => getAutomations().find(({ id }) => id === "w7.automation.jelly").status;
const within = (left, right, top, bottom) => {
    const { x, y } = autoplay.mouse;
    return x > left && x < right && y > top && y < bottom;
};

let G;
let game; // what the stand-in counts, and how its operations end
const operation = { win: false, dead: [] };
const click = () => {
    const { Research } = gga;
    for (let e = 0; e < 3; e++) if (within(875, 960, 10 + 47 * e, 57 + 47 * e) && G[221] !== 1) G[212] = e;
    if (G[221] === 0 && within(868, 960, 229, 255))
        Research[7][13] = autoplay.mouse.x < 915 ? Math.max(0, Research[7][13] - 1) : Math.min(5, Research[7][13] + 1);
    if (G[212] === 1) {
        for (let row = 0; row < 6; row++) {
            const id = SHELF[G[215] + row];
            if (!within(726, 830, 63 + 67 * row, 113 + 67 * row) || Research[7][11] < 100 || game.refuses) continue;
            Research[7][11] -= 100;
            Research[17][id]++;
            game.bought.push(id);
            return;
        }
        return;
    }
    if (G[212] !== 0) return;
    if (G[221] === 1) {
        if (within(881, 948, 341, 370) && G[237] === 0) {
            G[237] = 1;
            game.steroids.push(G[222]);
        }
        const slot = Math.floor((autoplay.mouse.x - 170) / 37) + 18 * Math.floor((autoplay.mouse.y - 61) / 37);
        if (G[239] > 0 && within(172, 832, 63, 427) && G[223][slot] === 1) {
            G[239]--;
            G[223][slot] = 0;
            game.revived.push(slot);
        }
    } else if (within(409, 597, 423, 461) && Research[7][10] > 0) {
        Research[7][10]--;
        Object.assign(G, { 221: 1, 222: 2, 223: Array(180).fill(0), 237: 0, 239: 1 });
        game.started.push({ fever: Research[7][13], levels: [...Research[17]] });
    }
};
// The menu's own frame, 10 a second here.
const frame = () => {
    const open = gga.MenuType2 === 108;
    game.menu._UIinventory17On[87] = open ? 1 : 0;
    if (!open || G[221] !== 1) return;
    G[222] -= 0.1;
    if (G[222] < -0.5) for (const slot of operation.dead) if (!game.revived.includes(slot)) G[223][slot] = 1;
    if (G[222] > -2) return;
    G[221] = 0;
    gga.Research[7][11] += 50;
    if (!operation.win) return;
    gga.Research[7][10]++;
    gga.Research[7][9] = Math.min(gga.Research[7][9] + 1, 71);
};

// Every upgrade on, as turning the automation on from the menu does; `picks` changes some.
const allOn = (picks = {}) => SHELF.map((id) => ({ id: String(id), on: true, ...picks[id] }));

const setGame = (changes = {}) => {
    config.automation.jelly = allOn();
    const state = stateOf(changes);
    // A Gigacyst and a Mitochondria stand among the Amoebas.
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    gga.CustomLists.h.MapName = Object.assign(Array(10).fill("Other"), { 3: "Town" });
    Object.assign(gga, { CurrentMap: 3, MenuType: 6, MenuType2: 0 });
    fillGame(gga, state);
    const answers = jellyAnswers(state);
    context["scripts.ActorEvents_189"]._customBlock_JellyOperation = (name, ...args) =>
        typeof answers[name] === "function" ? answers[name](...args) : (answers[name] ?? 0);
    context["scripts.ActorEvents_579"]._customBlock_GamingStatType = () => 0;
    G = Object.assign([], { 212: 0, 215: 0, 217: SHELF.length - 6, 221: 0, 222: 0, 223: Array(180).fill(0), 239: 1 });
    const menu = { _GenINFO: G, _UIinventory17On: Object.assign([], { 87: 0 }) };
    context["scripts.ActorEvents_741"] = { prototype: { _event_15: click } };
    gga.PixelHelperActor = [];
    gga.PixelHelperActor[27] = { behaviors: { getBehavior: () => menu } };
    game = { menu, bought: [], started: [], steroids: [], revived: [], refuses: false };
    Object.assign(operation, { win: false, dead: [] });
};
// Seconds of play: the menu's frames, the automation's ticks, and the planner's awaits between them.
const seconds = async (n, until = () => false) => {
    for (let i = 0; i < n * 10 && !until(); i++) {
        frame();
        mock.timers.tick(100);
        await new Promise((done) => setImmediate(done));
    }
};
const on = () => cheat("automation jelly", true);
const off = () => cheat("automation jelly", false);

test("it plays every operation by the plan, then closes the menu and says so", async () => {
    setGame({ hp: 1e12, bloodPerDamage: 0.001 });
    await on();
    await seconds(120, () => gga.Research[7][10] === 0 && gga.MenuType2 === 0);
    assert.equal(game.started.length, 3, "one press of Start an operation");
    assert.equal(game.steroids.length, 3, "Steroid once in each");
    assert.ok(
        game.steroids.every((left) => left > 1.7),
        String(game.steroids)
    );
    // Far from a win, so it earns Bloodcells: the 4x fever.
    assert.deepEqual(new Set(game.started.map(({ fever }) => fever)), new Set([2]));
    assert.deepEqual([gga.MenuType, gga.MenuType2], [6, 0], "the attack bar is back");
    assert.match(status(), /^Out of operations until the daily reset; 0 won of 3 played, 150 Bloodcells earned/);
    assert.equal(autoplay.mouse, null, "the real mouse is read again");
    assert.deepEqual(didOf("w7.automation.jelly"), Array(3).fill("Played an operation"));
    assert.deepEqual(standsOf("w7.automation.jelly"), {
        waiting: "Out of operations until the daily reset",
        failed: null,
        picks: [{ what: "upgrade", on: SHELF.length, total: SHELF.length }],
    });
    await off();
});

test("it buys the planner's upgrades before Start, wherever they are on the shelf, and picks its fever", async () => {
    const { planOperations, cellsOf, outcome, FEVERS } = await importRepo("src/cheats/helpers/jellyPlan.js");
    const base = stateOf();
    const hp = Math.max(...FEVERS.slice(1).map((fever) => outcome(base, cellsOf(base), { fever }).damage));
    const [{ buy, fever }] = (await planOperations({ ...base, hp }, cellsOf(base))).steps;
    assert.ok(buy.length > 0);
    setGame({ hp });
    operation.win = true;
    await on();
    await seconds(60, () => game.started.length === 1);
    assert.equal(game.started[0].fever, fever);
    for (const { id, to } of buy) assert.equal(game.started[0].levels[id], to, `upgrade ${id}`);
    assert.equal(
        game.bought.length,
        buy.reduce((n, { from, to }) => n + to - from, 0),
        "and nothing else"
    );
    await seconds(20, () => gga.Research[7][9] === 6);
    await seconds(1);
    assert.match(status(), /1 won of 1 played/);
    await off();
});

test("Op Doubler mode pauses purchases until the player switches back to Bloodcells", async () => {
    const { cellsOf, outcome, FEVERS } = await importRepo("src/cheats/helpers/jellyPlan.js");
    const base = stateOf();
    setGame({ hp: Math.max(...FEVERS.slice(1).map((fever) => outcome(base, cellsOf(base), { fever }).damage)) });
    G[244] = 1;
    await on();
    await seconds(30);
    assert.deepEqual([game.bought, game.started], [[], []]);
    assert.match(status(), /Op Doubler/);
    G[244] = 0;
    await seconds(30, () => game.started.length === 1);
    assert.ok(game.bought.length > 0);
    assert.equal(game.started.length, 1);
    await off();
});

test("an upgrade the game won't sell is passed over, and it plays on", async () => {
    const { cellsOf, outcome, FEVERS } = await importRepo("src/cheats/helpers/jellyPlan.js");
    const base = stateOf();
    setGame({ hp: Math.max(...FEVERS.slice(1).map((fever) => outcome(base, cellsOf(base), { fever }).damage)) });
    game.refuses = true;
    await on();
    await seconds(60, () => game.started.length === 1);
    assert.deepEqual([game.started.length, game.bought.length], [1, 0]);
    await off();
});

test("a Revival Shot goes to the Gigacyst or Mitochondria core, not to an Amoeba", async () => {
    const layout = Array(180).fill(-1);
    layout[0] = 6; // Mitochondria
    layout[90] = 0;
    setGame({ hp: 1e12, layout, operations: 1 });
    operation.dead = [90, 0];
    await on();
    await seconds(60, () => gga.Research[7][10] === 0 && gga.MenuType2 === 0);
    assert.deepEqual(game.revived, [0]);
    await off();
});

test("it leaves the player's menus alone and stays away for a minute once its own is closed", async () => {
    setGame({ hp: 1e12 });
    gga.MenuType2 = 21;
    await on();
    await seconds(30);
    assert.equal(gga.MenuType2, 21);
    assert.equal(status(), "Waiting for your menu to close");
    gga.MenuType2 = 0;
    await seconds(3);
    assert.equal(gga.MenuType2, 0, "not at once");
    await seconds(5);
    assert.equal(gga.MenuType2, 108);

    // Closed in the middle of an operation: it goes on with that one later, for no second one.
    await seconds(60, () => game.started.length === 1);
    gga.MenuType2 = 0;
    await seconds(50);
    assert.equal(gga.MenuType2, 0);
    await seconds(15, () => gga.MenuType2 === 108);
    assert.equal(gga.MenuType2, 108);
    await seconds(1.5);
    assert.equal(game.started.length, 1);
    await off();

    // The player's own visit: hands off. Switched on during one: it plays there.
    setGame({ hp: 1e12 });
    await on();
    gga.MenuType2 = 108;
    await seconds(30);
    assert.deepEqual([game.started.length, status()], [0, "Paused while you have the Jelly Operator open"]);
    await off();
    await on();
    await seconds(30, () => game.started.length === 1);
    assert.equal(game.started.length, 1);
    await off();
});

test("with nothing to play it never opens the menu, and says why", async () => {
    for (const [changes, why] of [
        [{ operations: 0 }, "Out of operations until the daily reset"],
        [{ layout: Array(180).fill(-1) }, "Put cells in the dish first"],
    ]) {
        setGame(changes);
        await on();
        await seconds(20);
        assert.deepEqual([gga.MenuType2, status()], [0, why]);
        await off();
    }
    setGame();
    context["com.stencyl.Engine"].engine.scene = { name: "PlayerSelect" };
    await on();
    await seconds(20);
    assert.deepEqual([gga.MenuType2, status()], [0, "Waiting for a character to be in game"]);
    await off();
});

test("beating the last obstruction once is the end: winning it again costs nothing, so it would never stop", async () => {
    setGame({ boss: 71, hp: 1 });
    operation.win = true;
    await on();
    await seconds(60, () => game.started.length === 1 && gga.MenuType2 === 0);
    await seconds(60);
    assert.deepEqual([game.started.length, gga.MenuType2], [1, 0]);
    assert.match(status(), /^Every obstruction is beaten; 1 won of 1 played/);
    await off();
});

test("switched off while it plans, it does nothing more", async () => {
    setGame({ hp: 1e12 });
    await on();
    await seconds(60, () => status() === "Planning the next operation");
    await off();
    assert.equal(cheats.cheatState.automation.jelly, false);
    await seconds(30);
    assert.deepEqual([game.started.length, game.bought.length], [0, 0]);
});

// The stand-in sells everything for 100 here, so what it buys is the picks' doing.
const boughtWith = async (picks) => {
    setGame({ hp: 1e9, blood: 1e5 });
    config.automation.jelly = picks;
    const before = [...gga.Research[17]];
    await on();
    await seconds(60, () => game.started.length === 1);
    assert.equal(game.started.length, 1, status());
    await off();
    return { before, after: game.started[0].levels, bought: new Set(game.bought) };
};

test("only switched-on upgrades are bought, each up to its stop-at; with none on it plays without buying", async () => {
    const free = await boughtWith(allOn());
    assert.ok(free.bought.size > 1, "it buys more than one with all on");
    const [off1, stopped] = [...free.bought];
    const some = await boughtWith(allOn({ [off1]: { on: false }, [stopped]: { stopAt: free.before[stopped] + 1 } }));
    assert.equal(some.after[off1], some.before[off1], `upgrade ${off1} is off`);
    assert.ok(some.after[stopped] <= some.before[stopped] + 1, `upgrade ${stopped} stops a level up`);
    // Already past its stop-at: never more.
    const past = await boughtWith(allOn({ [stopped]: { stopAt: 1 } }));
    assert.equal(past.after[stopped], past.before[stopped]);

    assert.deepEqual([...(await boughtWith([])).bought], [], "nothing picked, nothing bought");
});

test("the page's read: every upgrade but the joke one, in the shelf's order, and what opens a locked one", async () => {
    setGame();
    const { getAutomationJelly } = await importRepo("src/cheats/helpers/automation/jelly.js");
    const [first, second, joke] = SHELF;
    gga.CustomLists.h.JellyUPG[joke][1] = "0";
    gga.Research[17][first] = gga.Research[17][second] = 0;
    const read = getAutomationJelly();
    assert.deepEqual(
        read.upgrades.map(({ id }) => id),
        SHELF.filter((id) => id !== joke)
    );
    assert.deepEqual([read.status, read.blood, read.operations], ["Off", 1000, 3]);
    assert.equal(read.upgrades[0].unlocked, true);
    assert.deepEqual([read.upgrades[1].unlocked, read.upgrades[1].unlockAt.after], [false, read.upgrades[0].name]);
    gga.Lv0[20] = 0;
    assert.deepEqual(getAutomationJelly().upgrades[0].unlockAt, { research: 1 });
});

test("the daily reset coming during a lost operation isn't a win: it plays on", async () => {
    setGame({ hp: 1e9 });
    await on();
    await seconds(60, () => game.started.length === 1);
    gga.Research[7][10] = 6; // the reset
    await seconds(60, () => game.started.length === 3);
    assert.equal(game.started.length, 3, status());
    assert.match(status(), /0 won of 2 played/);
    await off();
});
