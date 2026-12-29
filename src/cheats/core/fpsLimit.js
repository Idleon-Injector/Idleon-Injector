/**
 * 60 fps limit: the game's picture is drawn 60 times a second at most.
 *
 * Only the drawing is left out. The game does one round of everything at each screen refresh: its steps (always 100 a
 * second), the text and overlays, then the picture. Some of its counters go by those rounds, so every round still runs
 * and only its last part, placing and drawing the pictures, is skipped.
 *
 * A minimized game draws one picture a second, with or without the limit, and at once when it comes back. Not none: the
 * game lets go of removed pictures only while it draws.
 */
import { cheatConfig } from "./state.js";
import { gameContext } from "./globals.js";
import { defineHook } from "./hooks.js";

const FRAME_MS = 1000 / 60;
// A refresh this close to its time counts as on time, so a 60 Hz screen never misses one, and the rhythm stays even.
const NEAR_MS = 2;

const RESTING_MS = 1000;

let due = 0;
let drawn = -Infinity; // when the last picture was drawn

/** Whether the refresh at `now` draws. On a screen faster than 60 Hz it's every second one or so, 60 a second in all. */
function draws(now) {
    if (now < due - NEAR_MS) return false;
    const late = now - due;
    due = late <= NEAR_MS || late >= FRAME_MS ? now + FRAME_MS : due + FRAME_MS;
    return true;
}

// Windows leaves a minimized window only the height of its title bar, while the page in it keeps its size; a visible one
// is never smaller than its page. The page isn't told in any other way, because the game asks the browser to keep going
// in the background.
export const minimized = () =>
    window.outerHeight > 0 && window.outerHeight < 60 && window.innerHeight > window.outerHeight;

// The Steam game's own title bar fades a little brighter and darker without end, and each step of that redraws the whole
// window, skipped pictures or not. Paused, not taken off: without the fade's see-through look its layer is solid white.
let barStill = null; // the style that holds it, while the limit is on

function holdBar(on) {
    if (on === !!barStill) return;
    if (on) {
        barStill = document.createElement("style");
        barStill.textContent = ".menuTopper { animation-play-state: paused !important; }";
        document.head.append(barStill);
    } else {
        barStill.remove();
        barStill = null;
    }
}

let skipping = false;
let kept = null; // the stage and its renderer, set aside for a refresh that doesn't draw

// Around: whether this refresh draws is decided before the game's round, and the renderer is put back after it.
defineHook(
    {
        id: "fpsLimit",
        target: () => gameContext["lime._internal.backend.html5.HTML5Application"].prototype,
        method: "handleApplicationEvent",
        around: true,
    },
    // `time` is the browser's own time of the refresh, the same distance apart each time however late the game gets it.
    (callOriginal, time = performance.now()) => {
        holdBar(!!cheatConfig.fpsLimit);
        const resting = cheatConfig.restMinimized && minimized();
        skipping = resting ? time - drawn < RESTING_MS : cheatConfig.fpsLimit && !draws(time);
        if (!skipping) drawn = time;
        try {
            return callOriginal();
        } finally {
            skipping = false;
            if (kept) kept.stage.__renderer = kept.renderer;
            kept = null;
        }
    }
);

// Around: a refresh that doesn't draw skips the game's work here. The stage places its pictures last before it draws
// them, and draws nothing without a renderer; everything stays marked as changed, for the next refresh that draws.
defineHook(
    {
        id: "fpsLimit",
        target: () => gameContext["openfl.display.Stage"].prototype,
        method: "__update",
        around: true,
    },
    function (callOriginal, transformOnly) {
        if (!skipping || transformOnly || kept) return callOriginal();
        kept = { stage: this, renderer: this.__renderer };
        this.__renderer = null;
    }
);
