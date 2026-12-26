/**
 * Daily Gifts automation: while "automation dailygifts" is on, today's gift box is claimed and unopened boxes are
 * opened, each as switched on on the Daily Gifts automation page.
 */

import { defineAutomation } from "../core/automations.js";
import {
    dailyGiftsPicks,
    dailyGiftsStatus,
    dailyGiftsWaiting,
    runDailyGifts,
} from "../helpers/automation/dailygifts.js";

defineAutomation({
    id: "account.automation.dailygifts",
    cheat: "automation dailygifts",
    label: "Daily Gifts",
    interval: 10000,
    tick: runDailyGifts,
    status: dailyGiftsStatus,
    waiting: dailyGiftsWaiting,
    picks: dailyGiftsPicks,
});
