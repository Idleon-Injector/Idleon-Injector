// The Gaming garden's in-game buttons (hooks/gamingButtons.js): the squirrel's MAX buttons buy what the acorns pay for,
// keep the acorn shop open, and grey out while not one level is affordable; the Gaming Loop switch turns the loop on.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadHookGame } from "./game-double.mjs";

const { context, gga, game, setup, state } = await loadHookGame();

context["scripts.ActorEvents_577"] = function ActorEvents577() {};
context["scripts.ActorEvents_577"].prototype = {
    _event_Gaming() {},
    _event_2() {},
    _event_press() {},
    // As the game's: a click outside the acorn shop closes it.
    _event_release2() {
        this._GenINFO[51] = 0;
    },
    _customEvent_W5stuffzz() {},
};
let mouse = null; // [x, y] of the box the mouse is over
const cost = (i) => 10 + i + levels(i);
const levels = (i) => (i === 2 ? gga.OptionsListAccount[415] : gga.GamingSprout[27][2 + i]);
const image = () => ({ set_visible() {}, set_alpha() {}, get_scaleX: () => 1, get_scaleY: () => 1, set_scaleX() {}, set_scaleY() {} }); // prettier-ignore
Object.assign(game.returns, {
    newImage: (width) => ({ width, dispose() {} }),
    getExternalImage: () => ({ width: 30, height: 30 }),
    getSubImage: () => ({ width: 1, height: 1, dispose() {} }),
    resizeImage: () => ({ dispose() {} }),
    getFont: () => ({ getTextWidth: () => 8 }),
    _customBlock_imginstACTOR: image,
    _customBlock_IsXYmouseWithinBounds: (x1, x2, y1) => (mouse && mouse[0] === x1 && mouse[1] === y1 ? 1 : 0),
    _customBlock_GamingStatType: (name, i) => ({ SuperBitType: 1, AcornShopCost: cost(i) })[name] ?? 0,
});
const { hookFailures, error } = await setup();

const garden = ({ acorns }) => {
    Object.assign(gga, {
        MenuType2: 45,
        OptionsListAccount: Array(700).fill(0),
        Gaming: Object.assign(Array(10).fill(0), { 9: acorns }),
        GamingSprout: Array.from({ length: 36 }, () => [0, 0, 0, 0, 300, 100]),
    });
    return Object.assign(new context["scripts.ActorEvents_577"](), {
        wrapper: { enabled: true },
        actor: {},
        _UIinventory13On: Object.assign([], { 37: 1 }),
        _GenINFO: Object.assign([], { 51: 1, 57: -1, 70: 0 }),
    });
};
/** Draws a frame; returns each MAX button's place and alpha. */
const draw = (station) => {
    const drawn = [];
    const g = { alpha: 1, drawImage: (_, x, y) => drawn.push({ at: [x, y], alpha: g.alpha }) };
    station._event_2(g);
    assert.equal(g.alpha, 1, "the game's own alpha is put back");
    return drawn;
};
const click = (station, at) => {
    mouse = at;
    station._event_press();
    station._event_release2();
    mouse = null;
};

test("its hooks install", () => assert.deepEqual([hookFailures, error], [[], undefined]));

test("MAX buys levels until the acorns run short and keeps the acorn shop open", () => {
    for (const i of [0, 1, 2]) {
        const station = garden({ acorns: 1000 });
        let [left, bought] = [1000, 0];
        while (left >= 10 + i + bought) left -= 10 + i + bought++;
        click(station, draw(station)[i].at);
        assert.deepEqual([levels(i), gga.Gaming[9], station._GenINFO[51]], [bought, Math.max(0.1, left), 1]);
    }
});

test("MAX greys out per upgrade while not one level is affordable, and buys nothing then", () => {
    const station = garden({ acorns: 11 }); // the first costs 10, the second 11, the third 12
    const drawn = draw(station);
    assert.deepEqual(
        drawn.map(({ alpha }) => alpha),
        [1, 1, 0.35]
    );
    click(station, drawn[2].at);
    assert.deepEqual([levels(2), gga.Gaming[9]], [0, 11]);
});

test("no MAX is drawn while the acorn shop is closed", () => {
    const station = garden({ acorns: 1000 });
    station._GenINFO[51] = 0;
    assert.equal(draw(station).length, 0);
});

test("no MAX is drawn or clickable over the Log Book, which leaves the acorn shop open under it", () => {
    const station = garden({ acorns: 1000 });
    const { at } = draw(station)[0];
    station._GenINFO[70] = 1;
    assert.equal(draw(station).length, 0);
    click(station, at);
    assert.deepEqual([levels(0), gga.Gaming[9]], [0, 1000]);
});

test("the Gaming Loop switch turns the loop on and off", () => {
    const station = garden({ acorns: 0 });
    draw(station);
    click(station, [744, 450]);
    assert.equal(state.cheatState.automation.gamingloop, true);
    click(station, [744, 450]);
    assert.equal(state.cheatState.automation.gamingloop, false);
});
