/**
 * Gem shop automation: while "automation gemshop" is on, switched-on daily and weekly gem shop items are bought every
 * 10 seconds, each up to its amount.
 */

import { defineAutomation } from "../core/automations.js";
import {
    gemShopPicks,
    gemShopStatus,
    gemShopWaiting,
    runGemShop,
    startGemShop,
} from "../helpers/automation/gemshop.js";

defineAutomation({
    id: "account.automation.gemshop",
    cheat: "automation gemshop",
    label: "Gem shop",
    interval: 10000,
    tick: runGemShop,
    status: gemShopStatus,
    waiting: gemShopWaiting,
    picks: gemShopPicks,
    start: startGemShop,
});
