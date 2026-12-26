/**
 * Farming automation: while "automation farming" is on, grows every found crop up to the top GMO goal bought,
 * harvesting, locking and planting its plots (all but farmingSkipPlots) without the farm menu (see helpers/automation/farming.js).
 */

import { defineAutomation } from "../core/automations.js";
import { blocker, farmingStatus, runFarming, startFarming, stopFarming } from "../helpers/automation/farming.js";

defineAutomation({
    id: "w6.automation.farming",
    cheat: "automation farming",
    label: "Farming",
    interval: 1000,
    tick: runFarming,
    start: startFarming,
    stop: stopFarming,
    status: farmingStatus,
    waiting: blocker,
    picks: () => [],
});
