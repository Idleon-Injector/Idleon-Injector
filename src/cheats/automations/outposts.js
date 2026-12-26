/**
 * Outposts automation (Royal Guardian): while "automation outposts" is on, the depots are linked to the resource nodes
 * with the least collected, once a minute, and each outpost's points go into the switched-on upgrades.
 */

import { defineAutomation } from "../core/automations.js";
import {
    outpostsPicks,
    outpostsStatus,
    outpostsWaiting,
    runOutposts,
    startOutposts,
} from "../helpers/automation/outposts.js";

defineAutomation({
    id: "classes.automation.outposts",
    cheat: "automation outposts",
    label: "Outposts",
    interval: 5000,
    tick: runOutposts,
    status: outpostsStatus,
    waiting: outpostsWaiting,
    picks: outpostsPicks,
    start: startOutposts,
});
