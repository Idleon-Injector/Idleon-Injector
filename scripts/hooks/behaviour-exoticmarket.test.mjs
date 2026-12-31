// The Exotic Market's cards (hooks/exoticMarket.js): a box marks an upgrade for the Farming automation, the box beside it
// types its level goal, and each change is said on the console for the injector to write to its file.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { loadHookGame } from "./game-double.mjs";

const { context, gga, game, setup, state } = await loadHookGame();

let onKey = null;
let onRelease = null;
const frame = {
    addEventListener(type, run) {
        if (type === "keydown") onKey = run;
        if (type === "keyup") onRelease = run;
    },
    removeEventListener(type) {
        if (type === "keydown") onKey = null;
        if (type === "keyup") onRelease = null;
    },
};
globalThis.document = { ...globalThis.document, defaultView: frame, querySelectorAll: () => [] };

let clicks = 0;
context["scripts.ActorEvents_623"] = function ActorEvents623() {};
context["scripts.ActorEvents_623"].prototype = {
    _event_7() {},
    _customEvent_FarmingStuff() {},
    _event_5: () => clicks++,
    _event_11() {},
    _event_12() {},
    _event_13() {},
    _event_Pressed() {},
};
let mouse = null;
Object.assign(game.returns, {
    getFont: () => ({}),
    _customBlock_IsXYmouseWithinBounds: (x1, x2, y1, y2) =>
        mouse && mouse[0] >= x1 && mouse[0] <= x2 && mouse[1] >= y1 && mouse[1] <= y2 ? 1 : 0,
});
const { hookFailures, error } = await setup();

// Slot s rolls row s in even weeks, s + 8 in odd ones, and row 14 as slot 6 of those.
context.Rand = function (seed) {
    this.rand = () => ((seed % 100) + (Math.floor(seed / 100) % 2 ? 8 : 0) + 0.5) / 60;
};
const market = (picks = []) => {
    gga.TimeAway = { h: { GlobalTime: 10 * 604800 } };
    Object.assign(gga, { MenuType2: 55, FarmUpg: Array(100).fill(0) });
    gga.FarmUpg[20 + 14] = 10979;
    state.cheatConfig.automation.farmingExotic = picks;
    state.cheatState.automation.farming = true;
    return Object.assign(new context["scripts.ActorEvents_623"](), {
        wrapper: { enabled: true },
        _UIinventory14On: Object.assign([], { 30: 1 }),
        _GenINFO: Object.assign(Array(200).fill(0), { 57: 3, 181: [14, 52, 56, 15, 44, 2, 3, 1], 182: 0 }),
    });
};
/** Draws a frame; returns what it wrote. */
const draw = (screen) => {
    const texts = [];
    screen._event_7({ alpha: 1, fillColor: 0, setFont() {}, fillRect() {}, drawString: (text) => texts.push(text) });
    return texts.filter((text) => text !== "Auto buy" && !/^Next \d+w$/.test(text)); // what every card says
};
const logged = mock.method(console, "log", () => {});
const click = (screen, at) => {
    mouse = at;
    screen._event_5();
    mouse = null;
};
const press = (...keys) => {
    for (const key of keys) onKey({ key, preventDefault() {}, stopImmediatePropagation() {} });
};
const picks = () => state.cheatConfig.automation.farmingExotic;
const [MARK, GOAL] = [[100, 250], [150, 250]]; // prettier-ignore

test("its hooks install", () => assert.deepEqual([hookFailures, error], [[], undefined]));

test("a mark asks for its goal at once, and typing replaces the one it starts with", () => {
    const screen = market();
    assert.deepEqual(draw(screen), []);
    click(screen, MARK);
    assert.deepEqual(picks(), [{ id: "14", on: true, stopAt: 11000 }], "the next full thousand");
    assert.deepEqual(draw(screen), ["11,000_"]);
    let blocked = false;
    onRelease({
        key: "i",
        type: "keyup",
        preventDefault() {},
        stopImmediatePropagation() {
            blocked = true;
        },
    });
    assert.ok(blocked);
    press("2", "5", "x", "0", "0", "9", "Backspace", "0", "Enter");
    assert.equal(onKey, null, "the keys are the game's again");
    assert.equal(onRelease, null);
    assert.deepEqual(picks(), [{ id: "14", on: true, stopAt: 25000 }]);
    assert.deepEqual(draw(screen), ["To 25,000"]);
    assert.deepEqual(logged.mock.calls.at(-1).arguments, [
        "[Cheats] setting",
        "farmingExotic",
        JSON.stringify(picks()),
    ]);
});

test("a press on the goal types a new one: Escape drops it, a press elsewhere keeps it, empty is no limit", () => {
    const screen = market([{ id: "14", on: true, stopAt: 500 }]);
    click(screen, GOAL);
    press("7", "Escape");
    assert.equal(picks()[0].stopAt, 500);
    click(screen, GOAL);
    press("7");
    click(screen, [600, 20]);
    assert.equal(picks()[0].stopAt, 7);
    click(screen, GOAL);
    press("Backspace");
    screen._GenINFO[57] = 0; // another market's tab
    draw(screen);
    assert.deepEqual(picks(), [{ id: "14", on: true }]);
    screen._GenINFO[57] = 3;
    assert.deepEqual(draw(screen), ["No limit"]);
});

test("unmarking keeps the goal for the next time, and other marks stay", () => {
    const screen = market([{ id: "52", on: true, stopAt: 9 }, { id: "14", on: true, stopAt: 500 }]); // prettier-ignore
    click(screen, MARK);
    assert.deepEqual(picks(), [{ id: "52", on: true, stopAt: 9 }, { id: "14", on: false, stopAt: 500 }]); // prettier-ignore
    assert.equal(draw(screen).length, 1);
    click(screen, MARK);
    press("Enter");
    assert.deepEqual(picks()[1], { id: "14", on: true, stopAt: 500 });
});

test("the second line's cards have their own, and nothing shows on the list of every upgrade", () => {
    const screen = market();
    click(screen, [100 + 196, 250 + 155]);
    press("Enter");
    assert.equal(picks()[0].id, "2", "slot 6");
    screen._GenINFO[182] = 1;
    assert.deepEqual(draw(screen), []);
    click(screen, MARK);
    assert.equal(picks().length, 1);
    assert.ok(clicks > 0, "the game had every click too");
});

test("each card says in how many weeks its upgrade is on offer again", () => {
    const screen = market();
    const texts = [];
    screen._event_7({ setFont() {}, fillRect() {}, drawString: (text) => /^Next/.test(text) && texts.push(text) });
    // Rows 14, 15 in odd weeks, 2, 3 and 1 in even ones; 52, 56 and 44 never.
    assert.deepEqual(texts, ["Next 1w", "Next 1w", "Next 2w", "Next 2w", "Next 2w"]);
});
