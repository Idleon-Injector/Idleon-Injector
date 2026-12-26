/**
 * Clicker automations: while "automation orion" or "automation poppy" is on, its switched-on upgrades are bought every
 * second with feathers, or with fish (Poppy's) and tartar fish (her Tar Pit's). Poppy also lands both catches and plays
 * her shiny catch with her menu closed (see helpers/automation/clickers.js).
 */

import { defineAutomation } from "../core/automations.js";
import {
    clickerPicks,
    clickerStatus,
    clickerWaiting,
    runClicker,
    startClicker,
    stopClicker,
} from "../helpers/automation/clickers.js";

for (const [key, id, label] of [
    ["orion", "w1.automation.orion", "Orion"],
    ["poppy", "w2.automation.poppy", "Poppy"],
]) {
    defineAutomation({
        id,
        cheat: `automation ${key}`,
        label,
        interval: 1000,
        tick: runClicker(key),
        status: clickerStatus(key),
        waiting: clickerWaiting(key),
        picks: clickerPicks(key),
        start: startClicker(key),
        stop: stopClicker(key),
    });
}
