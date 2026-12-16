/**
 * Daily Gifts: claim this week's missed days (helpers/dailyGiftsMissed.js). "giftmissed status" answers with the
 * missed days as JSON, for Account › Daily Gifts.
 */

import { defineCheat } from "../core/registration.js";
import { claimMissedGifts, missedGiftDays } from "../helpers/dailyGiftsMissed.js";

defineCheat({
    name: "giftmissed",
    category: "Tools",
    message: "Claim this week's missed Daily Gifts days, each as its own day's claim would. Usage: giftmissed [status]",
    fn: function (params) {
        if (params[0] === "status") return JSON.stringify({ missed: missedGiftDays().map(({ name }) => name) });
        if (params.length) throw new Error("Usage: giftmissed, or giftmissed status");
        const { days, boxes } = claimMissedGifts();
        if (!days.length) return "No missed days this week.";
        return `Claimed ${days.length} missed day${days.length === 1 ? "" : "s"} (${days.join(", ")}): ${boxes} gift box${boxes === 1 ? "" : "es"}.`;
    },
});
