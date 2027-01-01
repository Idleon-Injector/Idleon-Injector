// What boxes.mjs calls a break, on made-up boxes; the page shots measure the real ones in a browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boxBreaks, moved, pageBoxBreaks, sidewaysLists, unevenColumns } from "./boxes.mjs";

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
    assert.deepEqual(boxBreaks([box("field", "Salt", 0, 60, { small: true })]), [
        '"Prehistrium Ore": the field "Salt" is written too small to read (under 11px)',
    ]);
    const words = (more) => box("text", "Death Bringer", 0, 90, { full: { left: 0, right: 120 }, ...more });
    assert.deepEqual(boxBreaks([words()]), ['"Prehistrium Ore": the words "Death Bringer" are cut']);
    assert.deepEqual(boxBreaks([words({ dots: true })]), [], "it ends in …");
    assert.deepEqual(boxBreaks([words({ slides: true })]), [], "tabs that scroll sideways");
    assert.deepEqual(boxBreaks([box("text", "Death Bringer", 0, 120, { ground: { left: 0, right: 100 } })]), [
        '"Prehistrium Ore": the words "Death Bringer" run out of their box',
    ]);
});

test("nothing may move for the mouse: a row that grows is named, a rounded pixel and what only then comes up aren't", () => {
    const at = (what, left, right, top, bottom) => ({ what, left, right, top, bottom });
    const rest = [at("the row", 0, 700, 0, 89), at("its field", 0, 0, 0, 0), at("the row under it", 0, 700, 89, 140)];
    const grown = [rest[0], rest[1], at("the row under it", 0, 700, 125, 176)];
    assert.equal(moved(rest, grown), "the row under it");
    const fine = [at("the row", 0, 700, 1, 90), at("its field", 600, 700, 10, 46), rest[2]];
    assert.equal(moved(rest, fine), "");
});

test("a button that opens nothing is a break; one that opens is measured, then closed again", async () => {
    const pressed = [];
    const works = new Set([1]);
    // Drawn again just after its first press: the new button isn't marked, so it is found and pressed anew.
    const redrawn = 2;
    const open = new Set();
    let marked = false;
    const evaluate = async (code) => {
        const has = (name) => code.startsWith(`(function ${name}`);
        if (has("markOpeners")) {
            if (marked) return [];
            marked = true;
            return [
                { id: 0, name: "Broken" },
                { id: 1, name: "Slot 1" },
                { id: redrawn, name: "Cheats" },
            ];
        }
        if (has("pressOpener")) {
            const [, id, on] = code.match(/"id":(\d+).*, (true|false)\)$/);
            pressed.push([Number(id), on === "true"]);
            const lost = Number(id) === redrawn && !works.has(redrawn) && works.add(redrawn);
            if (!lost && works.has(Number(id))) open[on === "true" ? "add" : "delete"](Number(id));
            return undefined;
        }
        if (code.startsWith("Boolean(")) return !code.includes(`"${redrawn}"`);
        if (code.startsWith("((doc, id)")) return open.has(Number(code.match(/, (\d+)\)$/)[1]));
        return [];
    };
    const heard = [];
    await pageBoxBreaks({
        evaluate,
        settle: async () => {},
        touch: async () => {},
        point: async () => {},
        screens: [true],
        onOpen: (name, breaks) => heard.push([name, breaks]),
    });
    assert.deepEqual(heard, [
        ["", []],
        ["", ['"Broken" opens nothing']],
        ["Slot 1", []],
        ["Cheats", []],
    ]);
    assert.deepEqual(pressed, [
        [0, true],
        [1, true],
        [1, false],
        [redrawn, true],
        [redrawn, true],
        [redrawn, false],
    ]);
});

test("columns compare whole grids, including the buttons that already line up within a grid", () => {
    const page = { children: [], querySelectorAll: () => page.children.flatMap((grid) => grid.children) };
    const doc = { body: page, querySelector: () => null };
    const cell = (parent, name, left) => {
        const node = {
            parentElement: parent,
            children: [],
            classList: [name],
            className: name,
            textContent: name,
            closest: () => null,
            matches: (selector) => selector === "button",
            getBoundingClientRect: () => ({ left, right: left + 40, width: 40, height: 40 }),
        };
        parent.children.push(node);
        return node;
    };
    // Special talents have five, five, then three centred buttons. Only the last page has four in total.
    for (const n of [13, 13, 13, 4]) {
        const grid = cell(page, "group", 0);
        for (let i = 0; i < n; i++) cell(grid, "talent", ((i % 5) + Number(i >= 10)) * 50);
    }
    assert.deepEqual(unevenColumns(doc), []);
    const shifted = page.children[1].children[2];
    shifted.getBoundingClientRect = () => ({ left: 108, right: 148, width: 40, height: 40 });
    assert.match(unevenColumns(doc).join(), /8px apart/);
});

test("a list wider than its place counts only where it can be scrolled sideways", () => {
    const list = (overflowX) => ({ clientWidth: 300, scrollWidth: 314, overflowX });
    const doc = {
        querySelectorAll: () => [list("auto"), list("visible")],
        defaultView: { getComputedStyle: (el) => el },
    };
    assert.deepEqual(sidewaysLists(doc), ["the list scrolls sideways (14px)"]);
});
