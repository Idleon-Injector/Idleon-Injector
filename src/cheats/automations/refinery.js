/**
 * Refinery automation: while "automation refinery" is on, the full bar of each switched-on salt is claimed each second
 * so the salt ranks up, as the menu's claim button does. Salts with auto-refine on are left alone.
 */

import { defineAutomation } from "../core/automations.js";
import {
    refineryPicks,
    refineryStatus,
    refineryWaiting,
    runRefinery,
    startRefinery,
} from "../helpers/automation/refinery.js";

defineAutomation({
    id: "w3.automation.refinery",
    cheat: "automation refinery",
    label: "Refinery",
    interval: 1000,
    tick: runRefinery,
    start: startRefinery,
    status: refineryStatus,
    waiting: refineryWaiting,
    picks: refineryPicks,
});
