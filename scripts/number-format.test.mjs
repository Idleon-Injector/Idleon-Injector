import assert from "node:assert/strict";
import test from "node:test";
import { formatNumber } from "../src/ui/utils/numberFormat.js";

test("a number that rounds up to the next step takes the next letter", () => {
    const shown = {
        0: "0",
        999: "999",
        1000: "1K",
        4320: "4.32K",
        999_499: "999K",
        999_500: "1M",
        999_900_000: "1B",
        1_000_000_000: "1B",
        [999.9e12]: "1Q",
        [725e15]: "725Q",
        [999.9e18]: "1QQQ",
        [1.31e27]: "1.31E27",
    };
    for (const [value, text] of Object.entries(shown)) assert.equal(formatNumber(Number(value)), text, value);
    assert.equal(formatNumber(999.9e21), "1.00E24");
    assert.equal(formatNumber(-999_900), "-1M");
    assert.equal(formatNumber(0.5), "0.50");
});
