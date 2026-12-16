/**
 * Daily Gifts' missed days: this week's days before today whose box wasn't claimed. DailyGifts[2] holds the week's
 * claimed days, Sunday first, and [1][4] the week the menu last showed (a day starts at 08:00 UTC); see
 * helpers/dailyGifts.js. The game can't claim a day late; this claims each missed day as the menu's claim button would
 * have on that day: that day's box (by its own day number), twice on every 3rd day claimed, then the plushies' daily
 * gains.
 */

import { events, gga } from "../core/globals.js";

const gifts = (name, a = 0, b = 0) => events(189)._customBlock_DailyGifts(name, a, b);
const giveBox = (set, type) => events(345)._customBlock_ActionBlock("GiveGiftbox", "_", set, type);
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** This week's missed days, Sunday first: { index, name }. A week the menu hasn't shown has none claimed yet. */
export function missedGiftDays() {
    const root = gifts("Calendar_RootDay");
    const today = gifts("Calendar_CurrentDay");
    const stale = root !== Number(gga.DailyGifts[1][4]);
    const missed = [];
    for (let index = 0; index < today - root; index++)
        if (stale || Number(gga.DailyGifts[2][index]) === 0) missed.push({ index, name: DAYS[index] });
    return missed;
}

/**
 * Claim every missed day of this week. The menu clears a new week's claimed days when it opens, so that's done first.
 * @returns {{ days: string[], boxes: number }} the days claimed and the boxes they gave
 */
export function claimMissedGifts() {
    const missed = missedGiftDays();
    const days = gga.DailyGifts;
    const root = gifts("Calendar_RootDay");
    if (root !== Number(days[1][4])) {
        days[1][4] = root;
        for (let i = 0; i < 7; i++) days[2][i] = 0;
    }
    let boxes = 0;
    for (const { index } of missed) {
        const day = root + index;
        days[2][index] = 1;
        days[1][3] = Math.round(Number(days[1][3]) + 1);
        const copies = days[1][3] % 3 === 0 ? 2 : 1;
        for (let n = 0; n < copies; n++)
            giveBox(gifts("Calendar_GiftSkillType", day), gifts("Calendar_GiftBoxType", day));
        boxes += copies;
        gifts("GiveDailyPlushGains");
    }
    return { days: missed.map(({ name }) => name), boxes };
}
