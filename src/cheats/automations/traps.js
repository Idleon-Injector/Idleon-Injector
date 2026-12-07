/**
 * Critter Traps automation: while "automation traps" is on, once enough traps are done, every done trap of every
 * character is claimed with whoever is in play, the Trapper Drone's way (see helpers/automation/traps.js).
 */

import { defineAutomation } from "../core/automations.js";
import { runTraps, startTraps, stopTraps, trapsStatus } from "../helpers/automation/traps.js";

defineAutomation({
    id: "classes.automation.traps",
    cheat: "automation traps",
    label: "Critter Traps",
    interval: 1000,
    tick: runTraps,
    start: startTraps,
    stop: stopTraps,
    status: trapsStatus,
});
