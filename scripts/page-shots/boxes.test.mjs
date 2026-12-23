// What boxes.mjs calls a break, on made-up boxes; the page shots measure the real ones in a browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boxBreaks } from "./boxes.mjs";

let ids = 0;
const box = (kind, name, left, right, more = {}) => {
    const id = ++ids;
    const [top, bottom] = more.rows ?? [10, 46];
    return {
        kind,
        name,
        place: "Prehistrium Ore",
        id,
        inside: [id, ...(more.in ?? [])],
        layer: 0,
        left,
        right,
        top,
        bottom,
        ground: null,
        full: { left, right },
        ...more,
    };
};

test("Remove over the + of a wide amount is a break, side by side they are fine", () => {
    const remove = box("control", "Remove", 200, 280);
    assert.deepEqual(boxBreaks([box("control", "Raise", 170, 206), remove]), [
        '"Prehistrium Ore": "Raise" and "Remove" lie over each other',
    ]);
    assert.deepEqual(boxBreaks([box("control", "Raise", 160, 192), remove]), []);
    assert.deepEqual(boxBreaks([box("control", "Raise", 170, 201), remove]), [], "a shared edge isn't one");
});

test("what lies in a control, on another line or in a card over the page is no break", () => {
    const field = box("field", "Amount", 0, 100);
    assert.deepEqual(boxBreaks([field, box("control", "Raise", 80, 100, { in: [field.id] })]), []);
    assert.deepEqual(boxBreaks([field, box("control", "Remove", 0, 100, { rows: [44, 80] })]), []);
    assert.deepEqual(boxBreaks([field, box("control", "Remove", 0, 100, { layer: 7 })]), []);
    assert.equal(boxBreaks([field, box("text", "Slot 20", 0, 60, { rows: [30, 50] })]).length, 1);
});

test("an empty field, a cut number and words past their box are breaks", () => {
    assert.deepEqual(boxBreaks([box("field", "Progress", 0, 60, { empty: true })]), [
        '"Prehistrium Ore": the field "Progress" is empty',
    ]);
    assert.deepEqual(boxBreaks([box("field", "Amount", 0, 60, { cut: true })]), [
        '"Prehistrium Ore": the field "Amount" is cut',
    ]);
    const words = (more) => box("text", "Death Bringer", 0, 90, { full: { left: 0, right: 120 }, ...more });
    assert.deepEqual(boxBreaks([words()]), ['"Prehistrium Ore": the words "Death Bringer" are cut']);
    assert.deepEqual(boxBreaks([words({ dots: true })]), [], "it ends in …");
    assert.deepEqual(boxBreaks([words({ slides: true })]), [], "tabs that scroll sideways");
    assert.deepEqual(boxBreaks([box("text", "Death Bringer", 0, 120, { ground: { left: 0, right: 100 } })]), [
        '"Prehistrium Ore": the words "Death Bringer" run out of their box',
    ]);
});
