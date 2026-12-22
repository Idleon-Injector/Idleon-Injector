/**
 * Critter Traps automation: while "automation traps" is on, once enough traps are done, every done trap of every
 * character is claimed with whoever is in play, without opening the trap menu (see helpers/automation/traps.js).
 */

import { defineAutomation } from "../core/automations.js";
import { blocker, runTraps, startTraps, trapsStatus } from "../helpers/automation/traps.js";

defineAutomation({
    id: "classes.automation.traps",
    cheat: "automation traps",
    label: "Critter Traps",
    interval: 1000,
    tick: runTraps,
    start: startTraps,
    status: trapsStatus,
    waiting: blocker,
    picks: () => [],
});
