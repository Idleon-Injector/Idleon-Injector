/**
 * Bubba automation: while "automation bubba" is on, switched-on Bubba upgrades are bought with meat every second.
 */

import { defineAutomation } from "../core/automations.js";
import { bubbaPicks, bubbaStatus, bubbaWaiting, runBubba } from "../helpers/automation/bubba.js";

defineAutomation({
    id: "w7.automation.bubba",
    cheat: "automation bubba",
    label: "Bubba",
    interval: 1000,
    tick: runBubba,
    status: bubbaStatus,
    waiting: bubbaWaiting,
    picks: bubbaPicks,
});
