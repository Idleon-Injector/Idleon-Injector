/**
 * Advice Fish automation: while "automation advicefish" is on, switched-on Advice Fish upgrades are bought every second
 * with the current character's coins by the shared rule, each up to its stop-at.
 */

import { defineAutomation } from "../core/automations.js";
import { adviceFish } from "../helpers/automation/advicefish.js";

defineAutomation({
    id: "w7.automation.advicefish",
    cheat: "automation advicefish",
    label: "Advice Fish",
    interval: 1000,
    tick: adviceFish.run,
    status: adviceFish.status,
    waiting: adviceFish.waiting,
    picks: adviceFish.picks,
    start: adviceFish.start,
});
