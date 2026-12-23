/**
 * 60 fps limit: the game's picture is drawn 60 times a second at most.
 *
 * Only the drawing is left out. The game does one round of everything at each screen refresh: its steps (always 100 a
 * second), the text and overlays, then the picture. Some of its counters go by those rounds, so every round still runs
 * and only its last part, placing and drawing the pictures, is skipped.
 */
import { cheatConfig } from "./state.js";
import { gameContext } from "./globals.js";
import { defineHook } from "./hooks.js";

const FRAME_MS = 1000 / 60;
// A refresh this close to its time counts as on time, so a 60 Hz screen never misses one, and the rhythm stays even.
const NEAR_MS = 2;

let due = 0;

/** Whether the refresh at `now` draws. On a screen faster than 60 Hz it's every second one or so, 60 a second in all. */
function draws(now) {
    if (now < due - NEAR_MS) return false;
    const late = now - due;
    due = late <= NEAR_MS || late >= FRAME_MS ? now + FRAME_MS : due + FRAME_MS;
    return true;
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
        skipping = cheatConfig.fpsLimit && !draws(time);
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
