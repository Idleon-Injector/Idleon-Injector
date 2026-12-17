// "giftbox <amount>" adds unopened Daily Gifts boxes (set 0, type 0, the box the codes and a day's claim give), through
// the game's own GiveGiftbox. Anything but a whole number above 0, or past the limit on unopened boxes, adds none.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadGame } from "../known-bugs/index.mjs";

const { gga, context, cheat } = await loadGame();

const setGame = (boxes = []) => {
    gga.DailyGifts = [[], [], [], [...boxes], [], [0], []];
    context["scripts.ActorEvents_345"]._customBlock_ActionBlock = (kind, _, set, type) => {
        if (kind === "GiveGiftbox") gga.DailyGifts[3].push(set, type);
    };
};

test("it adds that many boxes after the ones already there", async () => {
    setGame([0, 2]);
    assert.deepEqual(await cheat("giftbox 3"), { ok: true, message: "Added 3 gift boxes." });
    assert.deepEqual(gga.DailyGifts[3], [0, 2, 0, 0, 0, 0, 0, 0]);
    setGame();
    assert.deepEqual(await cheat("giftbox 1"), { ok: true, message: "Added 1 gift box." });
});

test("anything but a whole number above 0 adds nothing", async () => {
    setGame([0, 0]);
    for (const amount of ["", " 0", " -5", " 1.5", " abc", " 10x", " NaN", " Infinity"]) {
        const result = await cheat(`giftbox${amount}`);
        assert.equal(result.ok, false, `"giftbox${amount}"`);
        assert.match(result.message, /whole number/);
    }
    assert.deepEqual(gga.DailyGifts[3], [0, 0]);
});

test("the limit counts the boxes already there", async () => {
    setGame([0, 0]);
    const over = await cheat("giftbox 10000");
    assert.equal(over.ok, false);
    assert.match(over.message, /9999 more/);
    assert.equal(gga.DailyGifts[3].length, 2);
    assert.equal((await cheat("giftbox 9999")).ok, true);
    assert.equal(gga.DailyGifts[3].length, 20000);
    const full = await cheat("giftbox 1");
    assert.equal(full.ok, false);
    assert.match(full.message, /Open some first/);
    assert.equal(gga.DailyGifts[3].length, 20000);
});
