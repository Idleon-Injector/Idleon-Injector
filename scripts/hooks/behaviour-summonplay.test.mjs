// "automation summonplay": the Summoning battle screen (ActorEvents_623) reads the mouse as held where autoplay wants
// units placed, for the length of the game's own update only; the battle's Start, chest and reward get their clicks;
// and the AUTOPLAY switch on the screen turns it on and off.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { didOf, standsOf } from "../automations/did.mjs";
import { importRepo } from "../known-bugs/index.mjs";
import { loadHookGame } from "./game-double.mjs";

const { context, gga, game, setup, state } = await loadHookGame();
const { cheatConfig, cheatState } = state;
const behavior = context["com.stencyl.behavior.Script"];

const real = { x: 5, y: 6, down: false };
let held; // the mouse as the game's update read it: [x, y, down]
let clicks;
let redraws = 0; // the Re-Draw upgrade's level
let redrawCost = 0;
context["scripts.ActorEvents_623"] = function ActorEvents623() {};
context["scripts.ActorEvents_623"].prototype = {
    _event_11() {
        held = [behavior.getMouseX(), behavior.getMouseY(), behavior.isMouseDown()];
        if (game.updateThrows) throw new Error("update");
    },
    _event_12() {
        clicks.push(["click", behavior.getMouseX(), behavior.getMouseY()]);
        if (this._GenINFO[114] === -1) this._GenINFO[114] = 0;
    },
    _event_5() {
        clicks.push(["pick", behavior.getMouseX(), behavior.getMouseY()]);
        gga.MenuType2 = 59;
    },
    _event_13() {},
    _event_Pressed() {},
};
Object.assign(game.returns, {
    getMouseX: () => real.x,
    getMouseY: () => real.y,
    isMouseDown: () => real.down,
    newImage: (width) => ({ width, dispose() {} }),
    getExternalImage: () => ({ width: 30, height: 30 }),
    getSubImage: () => ({ width: 1, height: 1, dispose() {} }),
    resizeImage: () => ({ dispose() {} }),
    drawImageOnImage: () => {},
    getFont: () => ({ getTextWidth: (text) => text.length * 8 }),
    drawTextOnImage: (bitmap, label) => (bitmap.label = label),
    _customBlock_IsXYmouseWithinBounds: () => (game.hover ? 1 : 0),
    _customBlock_Summoning: (name, index) =>
        name === "RerollCost" ? redrawCost : name === "SummUpgBonus" ? ({ 24: redraws, 47: 100 }[index] ?? 0) : 0,
});

// An enemy or unit of the fight: [type, hp, damage, speed, image, x, y, size].
const unit = (x, y, { type = 0, hp = 10, damage = 1 } = {}) => [type, hp, damage, 1, 0, x, y, 10];
const many = (count, x, y, step = 0) => Array.from({ length: count }, (_, i) => unit(x + step * i, y));
const GAMBIT = 10;
const [KING, HORSEY, BISHOP] = [0, 1, 2];

const ui = new context["scripts.ActorEvents_623"]();
const gambit = { _GenINFO: Object.assign(Array(200).fill(0), { 188: KING }) };
gga.PixelHelperActor[24] = { behaviors: { getBehavior: () => ui } };
gga.PixelHelperActor[25] = { behaviors: { getBehavior: () => gambit } };
const { hookFailures, error } = await setup();
const autoplay = await importRepo("src/cheats/helpers/automation/summoningAutoplay.js");

const setFight = ({
    state: fight = 0,
    mode = GAMBIT,
    challenge = KING,
    enemies = [],
    mine = [],
    hp = 50,
    mana = 0,
    cardSize = 1,
    cost = 10,
    bleed = false,
    endless = false,
    placement = "smart",
    margins = [0, 0],
    attempts = 3,
    menu = 59,
} = {}) => {
    const map = mode === GAMBIT ? 216 : 250;
    clicks = [];
    held = null;
    game.hover = false;
    game.updateThrows = false;
    context["com.stencyl.Engine"].engine.scene = { name: "Battle" };
    gga.CustomLists.h.MapName = Object.assign(Array(300).fill("Other"), { [map]: "Battle" });
    gga.CustomLists.h.SummonEnemies = Object.assign([], { 11: Array(40).fill(0), 12: ["None", "x", "Glass_Cannon|x"] });
    Object.assign(gga, { CurrentMap: map, MenuType2: menu, Summon: [[], [], [], [attempts]] });
    gambit._GenINFO[188] = challenge;
    Object.assign(ui, {
        wrapper: { enabled: true },
        _UIinventory14On: Object.assign(Array(80).fill(0), { 63: 1, 77: 1 }),
        _GenINFO: Object.assign(Array(200).fill(0), {
            114: fight,
            115: [[0, cardSize, cost, 0, 1, 0, 0]],
            116: 1,
            117: mana,
            120: mine,
            121: enemies,
            123: hp,
            124: 50,
            144: margins,
            146: mode,
        }),
    });
    Object.assign(cheatConfig.automation, {
        summonPlayBleed: bleed,
        summonPlayEndless: endless,
        summonPlayPlacement: placement,
    });
    cheatState.automation.summonplay = true;
    autoplay.startSummoningAutoplay();
};
const update = () => {
    held = null;
    ui._event_11();
    return held;
};
const idle = () => [real.x, real.y, real.down];

test("every hook these tests use installs", () => {
    assert.deepEqual([hookFailures.filter(({ id }) => id === "w6.summonplay"), error], [[], undefined]);
});

test("off, the game reads the real mouse", () => {
    setFight({ enemies: many(3, 700, 100) });
    cheatState.automation.summonplay = false;
    assert.deepEqual(update(), idle());
});

test("a fight holds the mouse on an enemy for the game's update only, and gives it back even when that throws", () => {
    setFight({ enemies: [unit(700, 100)] });
    assert.deepEqual(update(), [700, 100, true]);
    assert.deepEqual([behavior.getMouseX(), behavior.getMouseY(), behavior.isMouseDown()], idle());
    game.updateThrows = true;
    assert.throws(() => ui._event_11(), /update/);
    assert.deepEqual([behavior.getMouseX(), behavior.getMouseY(), behavior.isMouseDown()], idle());
});

test("an enemy near the base comes before a bigger cluster further off", () => {
    setFight({ enemies: [...many(5, 800, 100), unit(200, 250)] });
    assert.deepEqual(update(), [200, 250, true]);
    setFight({ enemies: [...many(5, 800, 100), unit(620, 250)] });
    assert.deepEqual(update(), [800, 100, true]);
    setFight({ challenge: HORSEY, hp: 1, enemies: [...many(5, 800, 100), unit(620, 250)] });
    assert.deepEqual(update(), [620, 250, true], "a 1 HP base always defends the nearest");
});

test("Gambit: beyond a standing army it places only for an unguarded enemy past the middle, or with spare mana", () => {
    const army = many(30, 500, 300);
    setFight({ enemies: [unit(800, 100)], mine: army });
    assert.deepEqual(update(), idle(), "30 attackers are enough for one far enemy");
    setFight({ enemies: [unit(800, 100)], mine: army, mana: 1000 });
    assert.deepEqual(update(), [800, 100, true], "100x the card's cost in mana is spare");
    setFight({ enemies: [unit(550, 100)], mine: army });
    assert.deepEqual(update(), [550, 100, true], "past the middle with nothing ahead of it");
    setFight({ enemies: [unit(550, 100)], mine: [...army, ...many(3, 300, 100)] });
    assert.deepEqual(update(), idle(), "three attackers ahead of it are enough");
    setFight({ enemies: [] });
    assert.deepEqual(update(), idle(), "never into an empty field");
});

test("Bishop: only into an open lane that holds at least the card's units, and never outnumbering the enemies", () => {
    setFight({ challenge: BISHOP, enemies: many(4, 600, 100, 20), cardSize: 4 });
    assert.deepEqual(update(), [600, 100, true]);
    setFight({ challenge: BISHOP, enemies: many(4, 600, 100, 20), cardSize: 5 });
    assert.deepEqual(update(), idle(), "a 5-unit card outnumbers them");
    setFight({ challenge: BISHOP, enemies: many(4, 600, 100, 20), mine: [unit(300, 100)] });
    assert.deepEqual(update(), idle(), "one of yours is ahead of them in that lane");
    setFight({ challenge: BISHOP, enemies: many(4, 600, 100, 20), mine: [unit(300, 100, { type: 6, damage: 0 })] });
    assert.deepEqual(update(), [600, 100, true], "a Guardio isn't an attacker");
    setFight({ challenge: BISHOP, enemies: [unit(200, 100), unit(700, 250)] });
    assert.deepEqual(update(), idle(), "lone enemies walk in");
});

test("Bishop: a card that isn't normal slimes is redrawn while mana pays for the redraw and a card", () => {
    const enemies = many(4, 600, 100, 20);
    const next = (type, options = {}) => {
        setFight({ challenge: BISHOP, enemies, mana: 100, ...options });
        ui._GenINFO[115][0][0] = type;
        const held = update();
        autoplay.runSummoningAutoplay();
        return [held, clicks];
    };
    const redraw = [idle(), [["click", 80, 457]]];
    const plays = [[600, 100, true], []];
    assert.deepEqual(next(3), plays, "no Re-Draw upgrade");
    redraws = 1;
    assert.deepEqual(next(3), redraw);
    assert.deepEqual(next(0), plays, "a normal slime");
    assert.deepEqual(next(3, { challenge: KING, mana: 0 })[1], [], "only in Bishop");
    redrawCost = 90;
    assert.deepEqual(next(3), redraw, "exactly the redraw and a card");
    redrawCost = 91;
    assert.deepEqual(next(3), plays, "not enough mana");
    [redraws, redrawCost] = [0, 0];
});

test("bleeding places along the top edge until half the Gambit base is left, or 60 s pass", (t) => {
    const top = [60, 21, true];
    setFight({ bleed: true, hp: 40, enemies: [unit(700, 250)] });
    assert.deepEqual(update(), top);
    ui._GenINFO[123] = 25;
    assert.deepEqual(update(), [700, 250, true], "half of 50 HP");
    setFight({ bleed: true, hp: 40, enemies: [unit(700, 250)] });
    const start = Date.now();
    t.mock.method(Date, "now", () => start);
    assert.deepEqual(update(), top);
    Date.now.mock.mockImplementation(() => start + 60001);
    assert.deepEqual(update(), [700, 250, true], "no enemy got through in 60 s");
    Date.now.mock.restore();
    setFight({ bleed: true, challenge: BISHOP, enemies: many(4, 600, 250, 20) });
    assert.deepEqual(update(), [600, 250, true], "never in Bishop");
});

test("it presses Start once, and leaves a lost fight for the player to start again", () => {
    setFight({ state: -1, mode: 0 });
    autoplay.runSummoningAutoplay();
    assert.deepEqual(clicks, [["click", 427, 32]]);
    autoplay.runSummoningAutoplay();
    ui._GenINFO[114] = 1;
    autoplay.runSummoningAutoplay();
    ui._GenINFO[114] = -1;
    autoplay.runSummoningAutoplay();
    assert.equal(clicks.length, 1, "no second Start after the loss");
    assert.equal(autoplay.summoningAutoplayStatus(), "Lost: press Start to try again");
});

test("with no attempts left it never presses Start, which would open the gem shop", () => {
    setFight({ state: -1, mode: 0, attempts: 0 });
    autoplay.runSummoningAutoplay();
    assert.deepEqual(clicks, []);
    assert.equal(autoplay.summoningAutoplayStatus(), "Out of attempts for today");
});

test("board placement plays every row in turn, whatever the size of the board and the hand", () => {
    // The battles' boards: 3 rows in the middle up to all 11. The game counts placements from 0 with every new hand.
    for (const [margins, rows] of [
        [[4, 4], 3],
        [[2, 1], 8],
        [[0, 0], 11],
    ]) {
        const [first, last] = [20 + 29 * margins[0], 344 - 29 * margins[1]];
        setFight({ mode: 0, placement: "board", margins, enemies: [unit(700, 170)] });
        const ys = [update()[1]];
        while (ys.length < rows * 2) {
            for (const placed of [1, 2, 3]) {
                ui._GenINFO[164] = placed;
                ys.push(update()[1]);
                assert.equal(update()[1], ys.at(-1), "stays on the row until a unit is placed");
            }
            ui._GenINFO[164] = 0;
            assert.equal(update()[1], ys.at(-1), "a new hand goes on from there");
        }
        assert.equal(new Set(ys.slice(0, rows)).size, rows, `${rows} different rows`);
        assert.deepEqual(ys.slice(rows, rows * 2), ys.slice(0, rows), "then from the first row again");
        assert.ok(
            ys.every((y) => y > first && y < last),
            `${ys} inside ${first} to ${last}`
        );
    }
});

test("top and bottom placement keep to that row, and an empty field still gets units", () => {
    for (const [placement, y] of [
        ["top", 79],
        ["bottom", 314],
    ]) {
        for (const enemies of [[], [unit(700, 170)]]) {
            setFight({ mode: 0, placement, margins: [2, 1], enemies });
            assert.equal(update()[1], y, placement);
        }
    }
});

test("the spike goes to the enemies it reaches from the row", () => {
    const enemies = [...many(5, 800, 60), unit(500, 300)];
    setFight({ mode: 0, placement: "top", enemies });
    assert.deepEqual(update(), [800, 21, true]);
    setFight({ mode: 0, placement: "bottom", enemies });
    assert.deepEqual(update(), [500, 343, true]);
});

test("with the base about to fall, every placement defends the nearest enemy first", () => {
    for (const placement of ["board", "top", "bottom"]) {
        const enemies = [...many(5, 800, 60), unit(200, 170)];
        setFight({ mode: 0, placement, hp: 1, enemies });
        assert.deepEqual(update(), [200, 170, true], placement);
        setFight({ mode: 0, placement, hp: 10, enemies });
        assert.notDeepEqual(update(), [200, 170, true], `${placement} with HP left`);
        setFight({ mode: 0, placement, hp: 10, bleed: true, enemies });
        assert.equal(update()[1], 21, "bleeding first");
        ui._GenINFO[123] = 1;
        assert.deepEqual(update(), [200, 170, true], "and defending once it's down to 1 HP");
    }
});

test("Gambit plays its own way whatever the placement", () => {
    setFight({ placement: "bottom", enemies: [unit(700, 100)] });
    assert.deepEqual(update(), [700, 100, true]);
});

test("after an Endless win it picks Endless again only with Keep playing Endless on", () => {
    for (const endless of [false, true]) {
        setFight({ state: 6, mode: 9, endless });
        autoplay.runSummoningAutoplay();
        assert.deepEqual(clicks, [["click", 480, 200]], "the reward is clicked away");
        gga.MenuType2 = 61;
        autoplay.runSummoningAutoplay();
        assert.deepEqual(clicks.slice(1), endless ? [["pick", 730, 28]] : []);
    }
});

test("a lost Endless wave is played again until no attempts are left, a lost normal battle isn't", () => {
    const lose = (mode, attempts) => {
        setFight({ state: 0, mode, endless: true, attempts });
        autoplay.runSummoningAutoplay();
        ui._GenINFO[114] = 1;
        autoplay.runSummoningAutoplay();
        ui._GenINFO[114] = -1;
        autoplay.runSummoningAutoplay();
        return clicks;
    };
    assert.deepEqual(lose(9, 2), [["click", 427, 32]], "Endless: Start again");
    assert.deepEqual(lose(9, 0), [], "no attempts left");
    assert.deepEqual(lose(0, 2), [], "a normal opponent waits for the player");
});

test("each fight that ends is noted by its opponent, once", async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const { switchAutomation } = await importRepo("src/cheats/core/automations.js");
    const id = "w6.automation.summonplay";
    const end = (to, fight, info) => {
        setFight(fight);
        Object.assign(ui._GenINFO, info);
        gga.CustomLists.h.SummonEnemies[4] = ["Old_Stone"];
        switchAutomation(id, true);
        t.mock.timers.tick(150);
        ui._GenINFO[114] = to;
        t.mock.timers.tick(600);
        switchAutomation(id, false);
    };
    end(2, { mode: 0 }, { 143: [5, 0] });
    end(1, { mode: 9 }, { 174: 213 });
    end(1, { mode: GAMBIT, challenge: KING });
    assert.deepEqual(didOf("w6.automation.summonplay"), ["Played Gambit King", "Lost Endless wave 214", "Won White 6"]);
    end(2, { mode: 11 }, { 132: 0 });
    assert.equal(didOf("w6.automation.summonplay")[0], "Won Old Stone");
    // Switched on once the fight is over already: nothing to note.
    setFight({ state: 2, mode: 0 });
    switchAutomation(id, true);
    t.mock.timers.tick(600);
    assert.equal(didOf("w6.automation.summonplay")[0], "Won Old Stone");
    gga.MenuType2 = 61;
    assert.equal(standsOf("w6.automation.summonplay").waiting, "Pick an opponent to play");
    switchAutomation(id, false);
});

test("out of attempts after an Endless win, the opponent screen isn't opened again", (t) => {
    setFight({ state: 6, mode: 9, endless: true, attempts: 0 });
    autoplay.runSummoningAutoplay();
    gga.MenuType2 = 61;
    autoplay.runSummoningAutoplay();
    gga.MenuType2 = 0;
    const start = Date.now();
    t.mock.method(Date, "now", () => start);
    autoplay.runSummoningAutoplay();
    Date.now.mock.mockImplementation(() => start + 2000);
    autoplay.runSummoningAutoplay();
    assert.equal(gga.MenuType2, 0);
});

test("after an Endless win the opponents open again, unless the player opened the inventory", (t) => {
    for (const menu of [0, 3]) {
        setFight({ state: 6, mode: 9, endless: true });
        autoplay.runSummoningAutoplay();
        gga.MenuType = menu;
        gga.MenuType2 = 0;
        const start = Date.now();
        const now = t.mock.method(Date, "now", () => start);
        autoplay.runSummoningAutoplay();
        now.mock.mockImplementation(() => start + 2000);
        autoplay.runSummoningAutoplay();
        assert.equal(gga.MenuType2, menu === 0 ? 61 : 0);
        now.mock.restore();
    }
    gga.MenuType = 0;
});

test("the AUTOPLAY switch shows the state, and a press and release on it toggles", () => {
    setFight({ state: -1 });
    cheatState.automation.summonplay = false;
    const drawn = [];
    const draw = () => {
        drawn.length = 0;
        ui._event_13({ alpha: 1, drawImage: (bitmap) => drawn.push(bitmap.label) });
        return drawn;
    };
    const timers = mock.method(globalThis, "setInterval", () => 0);
    assert.deepEqual(draw(), ["AUTOPLAY: OFF"]);
    ui._event_Pressed();
    ui._event_12();
    assert.equal(cheatState.automation.summonplay, false, "a click elsewhere does nothing");
    game.hover = true;
    ui._event_Pressed();
    ui._event_12();
    assert.equal(cheatState.automation.summonplay, true);
    assert.deepEqual(draw(), ["AUTOPLAY: ON"]);
    ui._event_Pressed();
    ui._event_12();
    assert.equal(cheatState.automation.summonplay, false);
    ui._event_Pressed();
    autoplay.withMouse(1, 1, () => ui._event_12());
    assert.equal(cheatState.automation.summonplay, false, "autoplay's own click isn't the player's release");
    ui._event_12();
    assert.equal(cheatState.automation.summonplay, true, "the player's release still counts after it");
    ui._event_Pressed();
    ui._event_12();
    gga.MenuType2 = 0;
    assert.deepEqual(draw(), [], "not drawn off the battle screen");
    timers.mock.restore();
});
