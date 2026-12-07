/**
 * Critter Traps automation: while "automation traps" is on and a Hunter, Beast Master or Wind Walker who knows
 * Eagle Eye is in play, Eagle
 * Eye is cast once enough traps are done, and every done trap of every character is claimed from the menu it opens.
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
