// "giftmissed" claims this week's Daily Gifts days before today that weren't claimed, each as its own day's claim
// would have: that day's box, two on every 3rd day claimed in all, and the plushies' daily gains. "giftmissed status"
// lists them and changes nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadGame } from "../known-bugs/index.mjs";

const { gga, context, cheat } = await loadGame();

// Day 20439, a Wednesday; its week's root day, the Sunday, is 20436.
const ROOT = 20436;
let gains;
const setGame = ({ today = ROOT + 3, week = ROOT, claimed = [1, 0, 0, 0, 0, 0, 0], total = 3 } = {}) => {
    gains = 0;
    gga.DailyGifts = [Array(8).fill(0), [0, 0, 0, total, week], [...claimed], [], [], [0], [0, 0, 0, 0, 0]];
    context["scripts.ActorEvents_189"]._customBlock_DailyGifts = (name, day) => {
        if (name === "Calendar_CurrentDay") return today;
        if (name === "Calendar_RootDay") return ROOT;
        // Each day's own box, told apart by the day it is asked for.
        if (name === "Calendar_GiftSkillType") return day - ROOT;
        if (name === "Calendar_GiftBoxType") return 10 + day - ROOT;
        if (name === "GiveDailyPlushGains") gains++;
        return 0;
    };
    context["scripts.ActorEvents_345"]._customBlock_ActionBlock = (kind, _, set, type) => {
        if (kind === "GiveGiftbox") gga.DailyGifts[3].push(set, type);
    };
};
const status = async () => JSON.parse((await cheat("giftmissed status")).message).missed;

test("status lists the missed days before today, and changes nothing", async () => {
    setGame();
    const before = structuredClone(gga.DailyGifts);
    assert.deepEqual(await status(), ["Monday", "Tuesday"], "not Sunday (claimed) or Wednesday (today)");
    assert.deepEqual(gga.DailyGifts, before);
});

test("it claims each missed day's own box, leaves today, and claims nothing twice", async () => {
    setGame();
    assert.deepEqual(await cheat("giftmissed"), {
        ok: true,
        message: "Claimed 2 missed days (Monday, Tuesday): 2 gift boxes.",
    });
    assert.deepEqual(gga.DailyGifts[2], [1, 1, 1, 0, 0, 0, 0]);
    assert.deepEqual(gga.DailyGifts[3], [1, 11, 2, 12]);
    assert.equal(gga.DailyGifts[1][3], 5);
    assert.equal(gains, 2);
    assert.equal((await cheat("giftmissed")).message, "No missed days this week.");
    assert.deepEqual(gga.DailyGifts[3], [1, 11, 2, 12]);
    assert.equal(gains, 2);
});

test("every 3rd day claimed in all gives two boxes", async () => {
    setGame({ total: 4 });
    assert.equal((await cheat("giftmissed")).message, "Claimed 2 missed days (Monday, Tuesday): 3 gift boxes.");
    assert.deepEqual(gga.DailyGifts[3], [1, 11, 2, 12, 2, 12], "Tuesday is day 6");
});

test("a week the gift menu hasn't shown: last week's claims don't count, and are cleared first", async () => {
    setGame({ week: ROOT - 7, claimed: [1, 1, 1, 1, 1, 1, 1] });
    assert.deepEqual(await status(), ["Sunday", "Monday", "Tuesday"]);
    assert.equal((await cheat("giftmissed")).ok, true);
    assert.equal(gga.DailyGifts[1][4], ROOT);
    assert.deepEqual(gga.DailyGifts[2], [1, 1, 1, 0, 0, 0, 0]);
});

test("on Sunday nothing is missed yet, and other words are refused", async () => {
    setGame({ today: ROOT, claimed: [0, 0, 0, 0, 0, 0, 0] });
    assert.deepEqual(await status(), []);
    assert.equal((await cheat("giftmissed")).message, "No missed days this week.");
    assert.equal((await cheat("giftmissed now")).ok, false);
});
