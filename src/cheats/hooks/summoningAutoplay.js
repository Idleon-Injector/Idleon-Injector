/**
 * ActorEvents_623 hook: Summoning autoplay's held mouse.
 *
 * While "automation summonplay" is on and a summoning fight is running, the battle screen's per-frame update
 * (_event_11) reads the mouse as held down at the spot autoplay picks (helpers/automation/summoningAutoplay.js
 * holdSpot), so the game's own hold-to-place check places a unit every 8 frames while a card is ready, exactly as a
 * held mouse does. The real mouse is untouched, and read as usual whenever autoplay isn't holding: the mouse hooks on
 * the game's behavior script answer with autoplay's only while its withMouse runs.
 *
 * Also an AUTOPLAY switch on the battle screen, under Start (clear of Start, the X and the field): turns "automation
 * summonplay" on or off, as its toggle does. Drawn by the screen's header draw event (_event_13), armed by its press
 * (_event_Pressed) and fired by its release (_event_12, which handles the screen's other clicks).
 *
 * Early hooks: the screen's actor exists before setup.
 */

import { behavior, gga } from "../core/globals.js";
import { cheatState } from "../core/state.js";
import { defineHook } from "../core/hooks.js";
import { runCheat } from "../core/registration.js";
import { holdSpot, mouse, onBattleMap, withMouse } from "../helpers/automation/summoningAutoplay.js";
import { buttonBitmap, hovered } from "../helpers/gameButton.js";

const SWITCH = { x: 352, y: 52, width: 150, height: 18 };
const button = { on: null, off: null, armed: false };

const battleOpen = (screen) =>
    gga !== null &&
    screen.wrapper.enabled &&
    onBattleMap() &&
    gga.MenuType2 === 59 &&
    screen._UIinventory14On[63] === 1;
const overSwitch = () => hovered(SWITCH.x, SWITCH.y, SWITCH.width, SWITCH.height);

defineHook({ id: "w6.summonplay", target: () => behavior, method: "getMouseX" }, (base) => (mouse ? mouse.x : base));
defineHook({ id: "w6.summonplay", target: () => behavior, method: "getMouseY" }, (base) => (mouse ? mouse.y : base));
defineHook({ id: "w6.summonplay", target: () => behavior, method: "isMouseDown" }, (base) => mouse?.down ?? base);

// Around: the mouse has to read as held while the game's update runs, so it is set before and put back after.
defineHook(
    { id: "w6.summonplay", early: "scripts.ActorEvents_623", method: "_event_11", around: true },
    function (callOriginal) {
        let spot = null;
        try {
            spot = holdSpot(this);
        } catch (error) {
            console.error("Summoning autoplay:", error); // never stop the game's update over a bad read
        }
        if (!spot) return callOriginal();
        return withMouse(spot[0], spot[1], () => callOriginal(), true);
    }
);

defineHook({ id: "w6.summonplay", early: "scripts.ActorEvents_623", method: "_event_13" }, function (base, g) {
    if (!battleOpen(this)) return base;
    button.on ??= buttonBitmap("AUTOPLAY: ON", SWITCH);
    button.off ??= buttonBitmap("AUTOPLAY: OFF", SWITCH);
    const before = g.alpha;
    g.alpha = overSwitch() ? (button.armed ? 0.55 : 0.9) : 1;
    g.drawImage(cheatState.automation.summonplay === true ? button.on : button.off, SWITCH.x, SWITCH.y);
    g.alpha = before;
    return base;
});

defineHook({ id: "w6.summonplay", early: "scripts.ActorEvents_623", method: "_event_Pressed" }, function (base) {
    button.armed = battleOpen(this) && overSwitch();
    return base;
});

defineHook({ id: "w6.summonplay", early: "scripts.ActorEvents_623", method: "_event_12" }, function (base) {
    if (mouse) return base; // autoplay's own click: the player may still be holding the switch
    const armed = button.armed;
    button.armed = false;
    if (!armed || !battleOpen(this) || !overSwitch()) return base;
    const result = runCheat("automation summonplay", this);
    console.log("Summoning Autoplay:", result.message);
    return base;
});
