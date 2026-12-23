/**
 * Example automation: copy this file to start a new one.
 *
 * An automation is work that repeats while its toggle cheat is on. The build picks up every file in this folder, so
 * adding the file is all it takes; files starting with "_" are skipped, so this one never runs.
 *
 * The core runs `tick` every `interval` milliseconds while the cheat is on, and shows the cheat in the active-cheats
 * list. Never start a setInterval or setTimeout of your own: to wait, count ticks. A tick that throws is reported
 * and the next one runs as usual. Work that would hold up a frame goes in a generator the tick returns (see spec.tick there).
 *
 * What it did shows on Home, so tell the core with logDone() each time the game has taken something, never for a try it
 * refused, and test it with didOf("example.autoheal") from scripts/automations/did.mjs.
 */

import { defineAutomation, logDone } from "../core/automations.js";
import { gga } from "../core/globals.js";

let heals = 0;

defineAutomation({
    id: "example.autoheal",
    // A toggle declared by a defineCheat row (see cheats/_example.js): turning it on starts this, off stops it.
    cheat: "example autoheal",
    interval: 1000,
    tick() {
        if (gga.PlayerHP >= 100) return;
        gga.PlayerHP = 100;
        heals++;
        logDone("Healed", "you", { to: gga.PlayerHP });
    },
    // What the menu shows while it runs.
    status: () => `Healed ${heals} times`,
    // Why it can't go on by itself now, or null. Waiting is normal, not an error.
    waiting: () => (gga.PlayerHP >= 100 ? "Waiting until you are hurt" : null),
    // What is switched on in it, one countOn() (helpers/automation/engine.js) per list; it has none.
    picks: () => [],
    // Optional: runs when it turns on, before the first tick. Throw to refuse to start; the toggle stays off.
    start() {
        heals = 0;
    },
});
