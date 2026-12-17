/**
 * Daily Gifts: add unopened gift boxes (DailyGifts[3] holds each as a set, type pair). Set 0, type 0 is the mining box
 * the game's gift codes and a day's claim give.
 */

import { defineCheat } from "../core/registration.js";
import { events, gga } from "../core/globals.js";

// The save holds every box on its own, so a huge amount would bloat it.
const MAX_UNOPENED = 10000;

defineCheat({
    name: "giftbox",
    category: "Tools",
    message: "Add unopened Daily Gifts boxes. Usage: giftbox [amount]",
    needsParam: true,
    fn: function (params) {
        const amount = Number(params[0]);
        if (!Number.isInteger(amount) || amount < 1) throw new Error("Give a whole number above 0, e.g. giftbox 100");
        const boxes = gga.DailyGifts[3];
        const room = MAX_UNOPENED - boxes.length / 2;
        if (room < 1) throw new Error(`You have ${MAX_UNOPENED} gift boxes, the most it adds up to. Open some first.`);
        if (amount > room) throw new Error(`Too many: ${MAX_UNOPENED} boxes is the limit, so ${room} more fit.`);
        for (let i = 0; i < amount; i++) events(345)._customBlock_ActionBlock("GiveGiftbox", "_", 0, 0);
        return `Added ${amount} gift box${amount === 1 ? "" : "es"}.`;
    },
});
