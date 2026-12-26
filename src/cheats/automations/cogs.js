/**
 * Cogs automation: while "automation cogs" is on, the cog board stays arranged for the picked rate, so new cogs get placed
 * by themselves. It looks at the picked rate every second and at the board every 3 seconds.
 */

import { defineAutomation } from "../core/automations.js";
import { blocker, cogsFailed, cogsStatus, runCogs, startCogs } from "../helpers/automation/cogs.js";

defineAutomation({
    id: "w3.automation.cogs",
    cheat: "automation cogs",
    label: "Cogs",
    interval: 1000,
    tick: runCogs,
    start: startCogs,
    status: cogsStatus,
    waiting: blocker,
    failed: cogsFailed,
    picks: () => [],
});
