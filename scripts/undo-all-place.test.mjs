// Where Undo all lands in a tray whose tools wrap onto two lines (#241): a phone at 400 px, after a Set all.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
await loadUi(router);
const { place } = await importRepo("src/ui/components/views/account/UndoAllOffer.js");

// A box as the browser measures it; the tray's corner is the page's, so offsets equal page coordinates.
const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

test("at 400 px, Undo all after Set all goes to the tray's line, never over the level field", () => {
    // Measured on Stamps at 400 px: the tray's line, Set all (field and button) on the first line of tools, Exalt
    // all | Unexalt all wrapped onto the second; the tools end at 365.
    const said = box(95, 489, 125, 20);
    const setAllRow = box(95, 515, 221, 36);
    const group = box(95, 559, 155, 36);
    const label = {};
    const field = { tagName: "DIV", offsetLeft: 95, offsetTop: 515, offsetHeight: 36, offsetWidth: 150 };
    const tools = {
        children: [{ getBoundingClientRect: () => setAllRow }, { getBoundingClientRect: () => group }],
        getBoundingClientRect: () => box(95, 515, 270, 80),
        previousElementSibling: label,
        querySelector: () => null,
    };
    const parent = { clientWidth: 400 };
    const anchor = {
        offsetParent: parent,
        offsetLeft: 250,
        offsetTop: 515,
        offsetHeight: 36,
        offsetWidth: 66,
        previousElementSibling: Object.assign(field, { offsetParent: parent }),
        querySelector: () => null,
        closest: (selector) => (selector === "[data-undo-at-end]" ? tools : null),
        getBoundingClientRect: () => box(250, 515, 66, 36),
    };
    const style = { setProperty() {} };
    const node = { offsetParent: parent, offsetWidth: 113, style };
    // The tray's line ends where its words do.
    globalThis.document.createRange = () => ({
        selectNodeContents: (element) => assert.equal(element, label),
        getBoundingClientRect: () => said,
    });

    assert.equal(place(node, anchor), false, "it covers nothing");
    assert.equal(style.top, "499px", "on the tray's line (its middle), not on Set all's");
    assert.equal(style.left, "252px", "at that line's free right end");
});

test("tools of pictures and full-width fields keep an empty line for Undo all, and it goes there", () => {
    // The Cards page's right side at 1920 px (PressPage.js): six pictures, the field, and the line under it.
    const boxes = { pictures: box(1462, 381, 418, 128), field: box(1532, 532, 348, 40), line: box(1462, 572, 418, 32) };
    const nodeOf = (rect) => ({ getBoundingClientRect: () => rect });
    const [pictures, field, line] = [boxes.pictures, boxes.field, boxes.line].map(nodeOf);
    const tools = {
        children: [pictures, field, line],
        querySelector: (selector) => (selector === "[data-undo-line]" ? line : null),
        getBoundingClientRect: () => box(1462, 381, 418, 223),
        previousElementSibling: null,
    };
    const parent = { clientWidth: 1920 };
    const anchor = {
        offsetParent: parent,
        offsetLeft: 1535,
        offsetTop: 381,
        offsetHeight: 128,
        offsetWidth: 56,
        closest: () => tools,
        getBoundingClientRect: () => box(1535, 381, 56, 128),
    };
    const style = { setProperty() {} };
    globalThis.document.createRange = () => ({ selectNodeContents() {} });

    assert.equal(place({ offsetParent: parent, offsetWidth: 113, style }, anchor), false, "it covers nothing");
    assert.equal(style.top, "588px", "the middle of the line kept for it");
    assert.equal(style.left, "1767px", "at its right end");
});

test("a kept line whose words leave no room for a reason is taken whole, not the line of the button", () => {
    // The Wardrobe's right side at 1440 px: Worn now (full width), and on the kept line "Equipped on ..." while an Undo
    // says why it didn't work.
    const nodeOf = (rect) => ({ getBoundingClientRect: () => rect });
    const line = nodeOf(box(1400, 450, 0, 28));
    const equip = nodeOf(box(1100, 402, 300, 44));
    const words = { ...nodeOf(box(1100, 446, 300, 56)), parentElement: null };
    const tools = {
        children: [equip, line],
        querySelector: () => line,
        getBoundingClientRect: () => box(1100, 402, 300, 44),
        previousElementSibling: words,
    };
    const parent = { clientWidth: 300 };
    const anchor = {
        offsetParent: parent,
        offsetLeft: 0,
        offsetTop: 0,
        offsetHeight: 44,
        offsetWidth: 300,
        previousElementSibling: null,
        nextElementSibling: null,
        closest: () => tools,
        getBoundingClientRect: equip.getBoundingClientRect,
    };
    const { getComputedStyle } = globalThis;
    globalThis.getComputedStyle = () => ({ backgroundColor: "rgb(12, 12, 14)" });
    try {
        for (const [what, said] of [
            ["one line", box(1100, 454, 142, 20)],
            ["two lines", box(1100, 454, 168, 40)],
        ]) {
            const set = {};
            const style = { setProperty: (name, value) => (set[name] = value) };
            globalThis.document.createRange = () => ({ selectNodeContents() {}, getBoundingClientRect: () => said });
            assert.equal(
                place({ offsetParent: parent, offsetWidth: 286, style }, anchor),
                true,
                `${what}: it covers them`
            );
            assert.equal(set["--undo-all-bg"], "rgb(12, 12, 14)", `${what}: on their ground`);
            assert.deepEqual([style.left, style.width], ["0px", "300px"], `${what}: the whole line`);
            const [middle, height] = [parseFloat(style.top) + 402, parseFloat(style.height)];
            assert.ok(middle - height / 2 >= 446, `${what}: under the button`);
            assert.ok(
                middle - height / 2 <= said.top && middle + height / 2 >= said.bottom,
                `${what}: nothing shows half`
            );
        }
    } finally {
        globalThis.getComputedStyle = getComputedStyle;
    }
});
