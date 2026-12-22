/**
 * Gaming loop automation: while "automation gamingloop" is on and the Gaming garden is open, presses Harvest All, the
 * shovel, the squirrel and the sprinkler in turn, with a human-like pause after each press.
 */

import { defineAutomation } from "../core/automations.js";
import {
    TICK,
    gamingLoopStatus,
    noteHarvest,
    gamingLoopWaiting,
    runGamingLoop,
    startGamingLoop,
} from "../helpers/automation/gamingloop.js";

defineAutomation({
    id: "w5.automation.gamingloop",
    cheat: "automation gamingloop",
    label: "Gaming Loop",
    interval: TICK,
    tick: runGamingLoop,
    start: startGamingLoop,
    stop: noteHarvest,
    status: gamingLoopStatus,
    waiting: gamingLoopWaiting,
    picks: () => [],
});
