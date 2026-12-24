// Where a row's save mark (✓, Undo) stands: level with the small line under the name, never over the name (AccountRow's
// watch), and which rows are the lower one-line rows. The layout is given; the test reads what the row gets.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";

let measure;
globalThis.ResizeObserver = class {
    constructor(callback) {
        measure = callback;
    }
    observe() {}
};
const { watchOneLine } = await importRepo("src/ui/components/views/account/components/AccountRow.js");

const box = (top, height) => () => ({ top, height, bottom: top + height });
const rowOf = ({ info = [10, 40], small = [34, 16], mark = 22 }) => {
    const style = {};
    const row = {
        low: false,
        children: [],
        toggleAttribute: (name, on) => (row.low = on),
        classList: { toggle: (name, on) => (row.oneLine = on) },
        querySelector: () =>
            mark === null
                ? null
                : {
                      closest: () => row,
                      style: {
                          getPropertyValue: (name) => style[name] ?? "",
                          setProperty: (name, value) => (style[name] = value),
                      },
                      // Where the browser draws it: its place in the row, moved by the drop it already has.
                      getBoundingClientRect: () => box(mark + (parseFloat(style["--mark-drop"]) || 0), 14)(),
                  },
    };
    const target = {
        parentElement: row,
        offsetTop: 0,
        getBoundingClientRect: box(...info),
        querySelector: () => small && { getBoundingClientRect: box(...small) },
    };
    const oneLine = watchOneLine(target);
    const start = oneLine.val;
    measure([{ target }]);
    return { row, start, oneLine, drop: () => style["--mark-drop"], again: () => measure([{ target }]) };
};

test("the mark stands level with the small line, and stays there when the row is measured again", () => {
    const { row, drop, again } = rowOf({});
    assert.equal(row.low, true);
    assert.equal(drop(), "13px", "from the row's middle (29) to the small line's (42)");
    again();
    assert.equal(drop(), "13px");
});

test("a row without a small line, without a mark, or with its mark under the words keeps its place", () => {
    for (const at of [{ small: null }, { small: [0, 0] }, { mark: null }, { mark: 60 }]) {
        const { row, drop } = rowOf(at);
        assert.equal(row.low, false, JSON.stringify(at));
        assert.equal(drop() ?? "", "", JSON.stringify(at));
    }
});

test("a row whose words are one line starts so; one whose words wrap changes in the measuring, before it's painted", () => {
    const plain = rowOf({ info: [10, 21], small: null });
    assert.deepEqual([plain.start, plain.row.oneLine, plain.oneLine.val], [true, true, true]);
    const wrapped = rowOf({ info: [10, 42], small: null });
    assert.deepEqual([wrapped.start, wrapped.row.oneLine, wrapped.oneLine.val], [true, false, false]);
    const titled = rowOf({ info: [10, 21] });
    assert.deepEqual([titled.start, titled.row.oneLine, titled.oneLine.val], [false, false, false]);
});
