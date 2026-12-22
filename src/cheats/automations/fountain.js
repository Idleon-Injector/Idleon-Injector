/**
 * Fountain automation: while "automation fountain" is on, every second the W5 Hole Fountain's full coin stacks are
 * claimed and its switched-on upgrades are bought with coins, each coin saving and buying on its own.
 */

import { defineAutomation } from "../core/automations.js";
import {
    fountain,
    fountainStatus,
    fountainWaiting,
    runFountain,
    startFountain,
} from "../helpers/automation/fountain.js";

defineAutomation({
    id: "w5.automation.fountain",
    cheat: "automation fountain",
    label: "Fountain",
    interval: 1000,
    tick: runFountain,
    status: fountainStatus,
    waiting: fountainWaiting,
    picks: fountain.picks,
    start: startFountain,
});
