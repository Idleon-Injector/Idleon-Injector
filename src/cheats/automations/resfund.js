/**
 * Resource Fund automation: while "automation resfund" is on, every Resource Fund upgrade the account's ores pay for
 * is bought each second, cheapest first, as the Stamps menu's buy does.
 */

import { defineAutomation } from "../core/automations.js";
import { resfundStatus, resfundWaiting, runResfund, startResfund } from "../helpers/automation/resfund.js";

defineAutomation({
    id: "w1.automation.resfund",
    cheat: "automation resfund",
    label: "Resource Fund",
    interval: 1000,
    tick: runResfund,
    start: startResfund,
    status: resfundStatus,
    waiting: resfundWaiting,
    picks: () => [],
});
