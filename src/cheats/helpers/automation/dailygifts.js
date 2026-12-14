/**
 * Daily Gifts: today's gift box is claimed and unopened boxes are opened the way the gift menu's buttons do it
 * (helpers/dailyGifts.js). It waits while that menu is open (MenuType2 111), so it never handles a box the player is
 * clicking, and until a character is in game. A day starts at 08:00 UTC.
 * Settings: cheatConfig.automation.dailygifts, { id: "claim" | "open", on }.
 */

import { gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { claimGift, giftClaimed, nextGiftIn, openGiftBox } from "../dailyGifts.js";
import { inMap } from "./engine.js";

const GIFT_MENU = 111;
const HOUR = 3600e3;

const minutes = (ms) => Math.ceil(ms / 60e3);
const duration = (ms) => {
    const m = minutes(ms);
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};
const switchedOn = (id) => Boolean(cheatConfig.automation.dailygifts.find((entry) => String(entry.id) === id)?.on);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "es"}`;

let opened = null; // { count, time }: the boxes the last opening tick opened

export function runDailyGifts() {
    if (!inMap() || gga.MenuType2 === GIFT_MENU) return;
    if (switchedOn("claim")) claimGift();
    if (!switchedOn("open")) return;
    let count = 0;
    while (gga.DailyGifts[3].length >= 2) {
        openGiftBox();
        count++;
    }
    if (count) opened = { count, time: Date.now() };
}

export function dailyGiftsStatus() {
    const claim = switchedOn("claim");
    if (!claim && !switchedOn("open")) return "Claim and Open switched off.";
    if (gga.MenuType2 === GIFT_MENU) return "Waiting while the gift menu is open.";
    if (!inMap()) return "Waiting for a character to be in game";
    const parts = [];
    if (claim) parts.push(giftClaimed() ? `Next gift in ${duration(nextGiftIn() * 1000)}.` : "Gift ready.");
    if (opened && Date.now() - opened.time < HOUR)
        parts.push(`Opened ${plural(opened.count, "box")} ${Math.floor((Date.now() - opened.time) / 60e3)}m ago.`);
    return parts.join(" ") || "Nothing to open.";
}
