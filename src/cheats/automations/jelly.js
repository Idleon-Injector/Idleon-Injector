/**
 * Jelly auto-play: while "automation jelly" is on and there are operations left, opens the Jelly Operator, buys what
 * the planner picks of the switched-on upgrades and plays each operation (see helpers/automation/jelly.js).
 */

import { defineAutomation } from "../core/automations.js";
import {
    TICK,
    jellyPicks,
    jellyStatus,
    jellyWaiting,
    runJelly,
    startJelly,
    stopJelly,
} from "../helpers/automation/jelly.js";

defineAutomation({
    id: "w7.automation.jelly",
    cheat: "automation jelly",
    label: "Jelly Operator",
    interval: TICK,
    tick: runJelly,
    start: startJelly,
    stop: stopJelly,
    status: jellyStatus,
    waiting: jellyWaiting,
    picks: jellyPicks,
});
