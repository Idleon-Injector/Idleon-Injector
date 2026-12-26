// How many pins the strip in the game's bar shows (src/cheats/ui/strip.js): the player's number, or what looks good in the
// window, and never more than there is room for. What doesn't fit is behind "+N".
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";

const { pinsShown } = await importRepo("src/cheats/ui/strip.js");
const LOTS = 5000;

test("without a number: 7 in a small window, 12 in a wide one, and one more instead of a '+1'", () => {
    assert.equal(pinsShown(20, "", 960, LOTS), 7);
    assert.equal(pinsShown(20, "", 1920, LOTS), 12);
    assert.equal(pinsShown(8, "", 960, LOTS), 8);
    assert.equal(pinsShown(9, "", 960, LOTS), 7);
    assert.equal(pinsShown(3, undefined, 960, LOTS), 3);
});

test("the player's number counts as typed, 0 and more than there are included", () => {
    assert.equal(pinsShown(20, 3, 960, LOTS), 3);
    assert.equal(pinsShown(20, "15", 960, LOTS), 15);
    assert.equal(pinsShown(20, 0, 960, LOTS), 0);
    assert.equal(pinsShown(5, 400, 960, LOTS), 5);
    assert.equal(pinsShown(4, 3, 960, LOTS), 3, "3 means 3");
    assert.equal(pinsShown(20, "a few", 960, LOTS), 7, "no number: automatic");
});

test("whatever the number says, only what fits is in the bar", () => {
    assert.equal(pinsShown(20, 400, 1920, 200), 4); // 4 pins and "+16"
    assert.equal(pinsShown(20, 400, 1920, 50), 0); // only "+20"
    assert.equal(pinsShown(20, "", 320, 20), null); // only Cheats
    assert.equal(pinsShown(0, "", 320, 0), 0);
});
