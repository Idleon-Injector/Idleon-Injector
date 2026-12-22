/**
 * W5 Gaming loop: while the Gaming garden is open, presses Harvest All, the shovel, the squirrel and the sprinkler in
 * that order, round and round, with a human-like pause after each press. A press does what the button's click does.
 *
 * The shovel and the squirrel reset the time they saved up on every press, given something or not, so they wait:
 * - Harvest All, clicked 3 times in a row, each as the game's button: with at least 4 plants, harvests each plant
 *   whose type isn't locked on the Mutation tab (OptionsListAccount[583 + max(0, type − 2)]), one plot a tick.
 * - The shovel ("j1") digs floor((hours)^0.44) nuggets, so it waits for an hour.
 * - The squirrel ("j2") gives floor((hours × (1 + bonus%))^0.85) acorns, so it waits for 1.
 * - The sprinkler ("j0") is pressed every time round, charge or not.
 * Each import's own lock (_GenINFO[43][i], 2 to 6 s after a press) is the game's and is waited for too.
 * It waits, as a player would, while something covers the garden: the Log Book (_GenINFO[70]), the Log Minigame
 * (_GenINFO[53], -1 when not playing), an import's panel (_GenINFO[51], 1 for the squirrel's acorn shop) or a
 * right-hand tab such as Fertilizer (_GenINFO[36], -1 when none is open).
 * Settings: cheatConfig.automation.gamingLoopDelayMin and gamingLoopDelayMax, in ms.
 */

import { logDone } from "../../core/automations.js";
import { gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { inMap } from "./engine.js";
import { gaming, harvestPlot, openStation, trigger, unlocked } from "./gaming.js";

export const TICK = 100; // ms between ticks; the pauses count down in these

const plots = () => gga.GamingSprout.slice(0, 25);
const saved = (i) => Number(gga.GamingSprout[25 + i][1]); // seconds import i has saved up
const free = (station, i) => station._GenINFO[43][i] === 0;

/** The Gaming garden, open and taking clicks: no import held, no Pong, no popup over it. */
function openGarden() {
    const station = openStation();
    if (!station || station._GenINFO[42] !== -1 || station._GenINFO[57] !== -1) return null;
    return Number(station._GenINFO[172]) === 0 ? station : null;
}

/** What covers the open garden, so the loop waits like a player would; null when nothing does. */
function covered(station) {
    if (station._GenINFO[70] !== 0) return "the Log Book";
    if (station._GenINFO[53] !== -1) return "the Log Minigame";
    if (station._GenINFO[51] !== 0) return station._GenINFO[51] === 1 ? "the acorn shop" : "an import's panel";
    if (station._GenINFO[36] !== -1) return "a tab";
    return null;
}

// The squirrel's click also opens its acorn shop; the loop's press closes it again, so an open panel is the player's.
// The game locks the import as it takes the press.
function pressImport(station, i, verb, thing) {
    trigger(station, `j${i}`, "_customEvent_W5stuffzz");
    station._GenINFO[51] = 0;
    if (!free(station, i)) logDone(verb, thing);
}

const HARVEST_CLICKS = 3; // Harvest All is clicked this many times in a row, a pause between each

// One Harvest All click, as the game's button: with at least 4 plants, queues every planted plot; with fewer it does
// nothing. Queued, one plot a tick, as the game's button picks one every 80 ms: a plant's harvest effect (a Chemical
// plant's growth bank, a type 4's nearby growth) is spent by the station on its next frame, and a type 4 harvested in
// the same frame as a Chemical one keeps the Chemical bank from charging the tools.
function clickHarvestAll() {
    const planted = plots().flatMap((plot, i) => (Number(plot[1]) > 0 ? [i] : []));
    harvesting = planted.length >= 4 ? planted : [];
}

const STEPS = [
    {
        name: "Harvest All",
        ready: () => plots().filter((plot) => Number(plot[1]) > 0).length >= 4,
        // The first of HARVEST_CLICKS clicks; the rest follow before the next button.
        press: () => {
            clickHarvestAll();
            harvestClicksLeft = HARVEST_CLICKS - 1;
        },
    },
    {
        name: "shovel",
        ready: (station) => unlocked(1) && free(station, 1) && saved(1) >= 3600,
        press: (station) => pressImport(station, 1, "Dug", "with the shovel"),
    },
    {
        name: "squirrel",
        ready: (station) =>
            unlocked(2) &&
            free(station, 2) &&
            Math.pow((saved(2) * (1 + gaming("ImportItemBonus", 2) / 100)) / 3600, 0.85) >= 1,
        press: (station) => pressImport(station, 2, "Collected", "acorns with the squirrel"),
    },
    {
        name: "sprinkler",
        // Pressed every time round, charge or not (the player's choice): each press also adds a second to the garden's
        // growth bank, and the Chemical plants' harvests refill its charge.
        ready: (station) => unlocked(0) && free(station, 0),
        press: (station) => pressImport(station, 0, "Watered", "with the sprinkler"),
    },
];

let harvesting = []; // plots Harvest All still has to pick, one a tick
let picked = 0; // plants picked since it last said so
let harvestClicksLeft = 0; // Harvest All clicks still to come in this round
let step = 0; // the next button in the loop
let wait = 0; // ms left of the pause after the last press
let presses = 0;
let last = null;

/** A human-like pause: mostly between the two settings, leaning to the middle, now and then a longer look away. */
function pause() {
    const min = Math.max(0, Number(cheatConfig.automation.gamingLoopDelayMin) || 0);
    const max = Math.max(min, Number(cheatConfig.automation.gamingLoopDelayMax) || min);
    const base = min + ((Math.random() + Math.random()) / 2) * (max - min);
    return Math.round(base + (Math.random() < 0.04 ? 500 + Math.random() * 1000 : 0));
}

// The plants of one Harvest All are picked over many ticks: one line for them all.
export function noteHarvest() {
    if (picked) logDone("Harvested", picked === 1 ? "1 plant" : `${picked} plants`);
    picked = 0;
}

export const startGamingLoop = () => {
    picked = 0;
    step = wait = presses = harvestClicksLeft = 0;
    harvesting = [];
    last = null;
};

export function runGamingLoop() {
    // Out of the map too: at character select the last harvest is still this account's to note.
    const station = inMap() && openGarden();
    if (!station || covered(station)) {
        noteHarvest();
        harvesting = [];
        harvestClicksLeft = 0;
        return;
    }
    if (harvesting.length) {
        // As the game's own Harvest All: a plot still holding a plant whose type isn't locked on the Mutation tab.
        const i = harvesting.shift();
        const type = Number(gga.GamingSprout[i][1]);
        if (type > 0 && Number(gga.OptionsListAccount[583 + Math.max(0, type - 2)]) === 0)
            picked += harvestPlot(station, i);
        if (!harvesting.length) {
            noteHarvest();
            wait = pause();
        }
        return;
    }
    if (wait > 0) return void (wait -= TICK);
    if (harvestClicksLeft > 0) {
        harvestClicksLeft--;
        clickHarvestAll();
        presses++;
        last = "Harvest All";
        if (!harvesting.length) wait = pause();
        return;
    }
    // Press the next button that would give something; the ones that wouldn't are passed over at once, so with the
    // shovel and squirrel waiting it goes straight between Harvest All and the sprinkler.
    for (let tries = 0; tries < STEPS.length; tries++) {
        const button = STEPS[step];
        step = (step + 1) % STEPS.length;
        if (!button.ready(station)) continue;
        button.press(station);
        presses++;
        last = button.name;
        if (!harvesting.length) wait = pause(); // Harvest All pauses once its last plot is picked
        return;
    }
}

export function gamingLoopWaiting() {
    if (!inMap()) return "Waiting for a character to be in game";
    const station = openGarden();
    if (!station) return "Open the Gaming garden to start the loop";
    const cover = covered(station);
    return cover ? `Waiting while ${cover} is open` : null;
}

export function gamingLoopStatus() {
    if (!inMap()) return "Waiting for a character to be in game";
    const parts = [gamingLoopWaiting() ?? `Next: ${STEPS[step].name}`];
    if (last) parts.push(`last pressed ${last}`);
    if (presses) parts.push(presses === 1 ? "1 press" : `${presses} presses`);
    return parts.join("; ");
}
