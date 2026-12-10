/**
 * ActorEvents_577 hooks: in-game buttons on the W5 Gaming garden
 *
 * - Under the right-hand panel, a Gaming Loop switch: turns "automation gamingloop" on or off, as its toggle does.
 * - Under each of the squirrel's acorn upgrades (its panel, open while _GenINFO[51] is 1), a MAX button: buys as many
 *   levels as the acorns pay for, each as the upgrade's own + button does (Gaming[9] less AcornShopCost, never below
 *   0.1; GamingSprout[27][2 + i], or OptionsListAccount[415] for the third).
 *
 * Early hooks: the station binds these methods to its listeners when it is created. _event_2 draws the garden each
 * frame; _event_press and _event_release2 are its mouse press and release.
 */

import { behavior, events, gga } from "../core/globals.js";
import { cheatState } from "../core/state.js";
import { defineHook } from "../core/hooks.js";
import { runCheat } from "../core/registration.js";
import { buttonBitmap, buttonImage, hovered } from "../helpers/gameButton.js";

const CLASS = "scripts.ActorEvents_577";
const LOOP = { x: 744, y: 450, width: 176, height: 20 };
const MAX = { dx: 106, dy: 62, width: 52, height: 18 };

const gaming = (name, index = 0) => events(579)._customBlock_GamingStatType(name, index, 0);
const buttons = new WeakMap(); // station -> { loopOn, loopOff, max: [], armed }

/** The garden, open and taking clicks: no Pong over it. */
const gardenOpen = (station) =>
    gga !== null &&
    station.wrapper.enabled &&
    gga.MenuType2 === 45 &&
    station._UIinventory13On[37] === 1 &&
    station._GenINFO[57] === -1;

/** Where each MAX button goes: under its upgrade's + button, wherever the squirrel's panel is (as the game places it). */
function maxSpots(station, panelOpen = station._GenINFO[51] === 1) {
    if (!gardenOpen(station) || !panelOpen) return [];
    const extra = gaming("SuperBitType", 37); // 1 once Palette Luck is the panel's third upgrade
    const [x, y] = [Number(gga.GamingSprout[27][4]), Number(gga.GamingSprout[27][5])];
    const left = Math.min(394 - 166 * extra, Math.max(40, Math.round(x - 144 - 83 * extra)));
    const top = y < 225 ? Math.round(y + 56) : Math.round(y - 89);
    return Array.from({ length: 2 + extra }, (_, i) => ({ x: left + MAX.dx + 166 * i, y: top + MAX.dy }));
}

const overLoop = () => hovered(LOOP.x, LOOP.y, LOOP.width, LOOP.height);
const overMax = (spots) => spots.findIndex(({ x, y }) => hovered(x, y, MAX.width, MAX.height));

/** Buy upgrade `i` of the squirrel's acorn shop until the acorns run short; returns the levels bought. */
function buyMaxAcorns(i) {
    let bought = 0;
    // Costs rise by a few acorns a level, so this stops long before the cap.
    while (bought < 100000) {
        const cost = gaming("AcornShopCost", i);
        if (Number(gga.Gaming[9]) < cost) break;
        gga.Gaming[9] = Math.max(0.1, Number(gga.Gaming[9]) - cost);
        if (i === 2) gga.OptionsListAccount[415] = Math.round(Number(gga.OptionsListAccount[415]) + 1);
        else gga.GamingSprout[27][2 + i] = Number(gga.GamingSprout[27][2 + i]) + 1;
        bought++;
    }
    return bought;
}

function create(station) {
    const button = {
        loopOn: buttonImage("GAMING LOOP: ON", LOOP),
        loopOff: buttonImage("GAMING LOOP: OFF", LOOP),
        // Drawn by the garden's draw event, not attached: attached images sit under the plants.
        max: buttonBitmap("MAX", MAX),
        armed: null,
    };
    behavior.attachImageToActor(button.loopOn, station.actor, LOOP.x, LOOP.y, 1);
    behavior.attachImageToActor(button.loopOff, station.actor, LOOP.x, LOOP.y, 1);
    buttons.set(station, button);
    return button;
}

defineHook({ id: "w5.gamingbuttons", early: CLASS, method: "_event_2" }, function (base, g) {
    let button = buttons.get(this);
    const open = gardenOpen(this);
    if (!button && !open) return base;
    button ??= create(this);
    const on = cheatState.automation.gamingloop === true;
    const alpha = (over, armed) => (over ? (armed ? 0.55 : 0.9) : 1);
    button.loopOn.set_visible(open && on);
    button.loopOff.set_visible(open && !on);
    (on ? button.loopOn : button.loopOff).set_alpha(alpha(open && overLoop(), button.armed === "loop"));
    const spots = maxSpots(this);
    const over = overMax(spots);
    const before = g.alpha;
    spots.forEach(({ x, y }, i) => {
        g.alpha = alpha(over === i, button.armed === i);
        g.drawImage(button.max, x, y);
    });
    g.alpha = before;
    return base;
});

defineHook({ id: "w5.gamingbuttons", early: CLASS, method: "_event_press" }, function (base) {
    const button = buttons.get(this);
    if (!button) return base;
    const over = overMax(maxSpots(this));
    button.armed = over >= 0 ? over : gardenOpen(this) && overLoop() ? "loop" : null;
    return base;
});

defineHook({ id: "w5.gamingbuttons", early: CLASS, method: "_event_release2" }, function (base) {
    const button = buttons.get(this);
    if (!button || button.armed === null) return base;
    const armed = button.armed;
    button.armed = null;
    if (!gardenOpen(this)) return base;
    if (armed === "loop") {
        if (!overLoop()) return base;
        const result = runCheat("automation gamingloop", this);
        console.log("Gaming Loop:", result.message);
        return base;
    }
    // The panel was open at the press; the game's release closed it, as any click outside it does.
    if (overMax(maxSpots(this, true)) !== armed) return base;
    this._GenINFO[51] = 1; // kept open for the next MAX
    const bought = buyMaxAcorns(armed);
    if (bought > 0) {
        // The number near the mouse, as the + button shows "1".
        const previous = this._TRIGGEREDtext;
        try {
            this._TRIGGEREDtext = `z${bought}`;
            this._customEvent_W5stuffzz();
        } finally {
            this._TRIGGEREDtext = previous;
        }
    }
    return base;
});
