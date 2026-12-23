// The rows of a page with hundreds of them (rowSlices.js): the open tab's first rows come with the page, the rest after
// it, and a tab opened before its turn, or a list that changed while its rows were still coming, ends up right too.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";

await loadUi({ routes: { GET: new Map(), POST: new Map() } });
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { allRowsMade, rowsInSlices } = await importRepo("src/ui/components/views/account/rowSlices.js");

const { div } = van.tags;
globalThis.document.body = globalThis.document.createElement("body");
const names = (node) => node.childNodes.map((row) => String(row.childNodes[0].data ?? row.childNodes[0]));
const numbered = (name, count) => Array.from({ length: count }, (_, n) => `${name}${n}`);
/** Two tabs, "a" open: each tab's `fill(names)` gives its list those rows. `made` holds the rows in the order made. */
const twoTabs = () => {
    const activeId = van.state("a");
    const rowsOf = rowsInSlices(activeId);
    const made = [];
    const tab = (id) => {
        const node = div();
        const reconcile = rowsOf(id, node);
        const fill = (rows) =>
            reconcile(rows.join("|"), () =>
                rows.map((name) => () => {
                    made.push(name);
                    return div(name);
                })
            );
        return { node, fill };
    };
    return { activeId, made, a: tab("a"), b: tab("b") };
};

test("the open tab's first rows are there at once, every other row follows, each once and in order", async () => {
    const { made, a, b } = twoTabs();
    b.fill(numbered("b", 90));
    a.fill(numbered("a", 130));
    assert.deepEqual(names(a.node), numbered("a", 40), "a screen of the open tab");
    assert.deepEqual(names(b.node), [], "nothing of the other one");
    await until(allRowsMade, "every row");
    assert.deepEqual(names(a.node), numbered("a", 130));
    assert.deepEqual(names(b.node), numbered("b", 90));
    assert.deepEqual(made, [...numbered("a", 130), ...numbered("b", 90)], "the open tab's first");
});

test("a row waiting for the others is in the document, so what it shows still follows its state", async () => {
    const body = globalThis.document.body;
    const { a, b } = twoTabs();
    a.fill(numbered("a", 60));
    b.fill(numbered("b", 200));
    const waiting = () => body.childNodes.flatMap((node) => names(node));
    await until(() => waiting().includes("b0"), "the other tab's first rows");
    assert.deepEqual(names(b.node), []);
    await until(allRowsMade, "every row");
    assert.deepEqual(names(b.node), numbered("b", 200));
    assert.deepEqual(waiting(), [], "nothing stays behind");
});

test("a tab opened before its turn has its first rows with it", async () => {
    const { activeId, a, b } = twoTabs();
    a.fill(numbered("a", 400));
    b.fill(numbered("b", 90));
    activeId.val = "b";
    await until(() => names(b.node).length, "the opened tab");
    assert.deepEqual(names(b.node), numbered("b", 40));
    assert.ok(names(a.node).length < 400, "while the first tab still waits");
    await until(allRowsMade, "every row");
    assert.deepEqual(names(a.node), numbered("a", 400));
    assert.deepEqual(names(b.node), numbered("b", 90));
});

test("a list that changes while its rows are still coming holds only the new ones; the same list keeps its rows", async () => {
    const { made, a } = twoTabs();
    a.fill(numbered("old", 200));
    await new Promise((resolve) => setTimeout(resolve));
    assert.equal(a.fill(numbered("new", 100)), true);
    await until(allRowsMade, "every row");
    assert.deepEqual(names(a.node), numbered("new", 100));
    const [first] = a.node.childNodes;
    const count = made.length;
    assert.equal(a.fill(numbered("new", 100)), false);
    assert.equal(a.node.childNodes[0], first);
    assert.equal(made.length, count);
});
