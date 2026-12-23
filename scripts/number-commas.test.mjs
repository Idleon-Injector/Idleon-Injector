/** Commas in a typed number: between thousands they go, a decimal comma is refused and never saves ten times too much. */
import assert from "node:assert/strict";
import test from "node:test";
import { noCommas, parseNumber } from "../src/ui/utils/numberFormat.js";

const read = (typed) => parseNumber(noCommas(typed));

test("a number's thousands commas go, also where typing left them askew", () => {
    assert.equal(read("1,234,567"), 1234567);
    assert.equal(read("1,500T"), 1500e12);
    assert.equal(read("1,234.5"), 1234.5);
    assert.equal(read("1,2345"), 12345);
    assert.equal(read("16,900,000,000,0007"), 169000000000007);
    assert.equal(read("5200"), 5200);
});

test("a decimal comma is refused", () => {
    for (const typed of ["1,5T", "0,5", "0,500", "1234,5", "12,75", " 1,5"]) assert.equal(read(typed), null, typed);
});
