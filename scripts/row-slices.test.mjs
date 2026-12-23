// The rows of a page with hundreds of them (rowSlices.js): the open tab's come with the page, the closed tabs' after it,
// and a tab opened before its turn, or a list that changed while its rows were still coming, ends up right too.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";

await loadUi({ routes: { GET: new Map(), POST: new Map() } });
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { allRowsMade, rowsInSlices } = await importRepo("src/ui/components/views/account/rowSlices.js");

const { div } = van.tags;
const { document } = globalThis;
// As in a browser: only what hangs in the body is in the document.
Object.defineProperty(Object.getPrototypeOf(Object.getPrototypeOf(document.body)), "isConnected", {
    get() {
        let at = this;
        while (at.parentNode) at = at.parentNode;
        return at === document.body;
    },
});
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

test("the open tab has every row at once, the other tab's follow, each once and in order", async () => {
    const { made, a, b } = twoTabs();
    b.fill(numbered("b", 90));
    a.fill(numbered("a", 130));
    assert.deepEqual(names(a.node), numbered("a", 130), "all of the open tab: Set all and the search count on it");
    assert.deepEqual(names(b.node), [], "nothing of the other one");
    await until(allRowsMade, "every row");
    assert.deepEqual(names(b.node), numbered("b", 90));
    assert.deepEqual([...made].sort(), [...numbered("a", 130), ...numbered("b", 90)].sort());
});

test("a tab opened before its turn has every row with it", async () => {
    const { activeId, b } = twoTabs();
    b.fill(numbered("b", 90));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(names(b.node), []);
    activeId.val = "b";
    await Promise.resolve();
    assert.deepEqual(names(b.node), numbered("b", 90));
    await until(allRowsMade, "the end");
    assert.deepEqual(names(b.node), numbered("b", 90));
});

test("a list that changes while its rows are still coming holds only the new ones; the same list keeps its rows", async () => {
    const { made, b } = twoTabs();
    b.fill(numbered("old", 200));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(b.fill(numbered("new", 100)), true);
    await until(allRowsMade, "every row");
    assert.deepEqual(names(b.node), numbered("new", 100));
    const [first] = b.node.childNodes;
    const count = made.length;
    assert.equal(b.fill(numbered("new", 100)), false);
    assert.equal(b.node.childNodes[0], first);
    assert.equal(made.length, count);
});

// A page that keeps its rows across reads (the Outposts) hands the same nodes back, and changes what they show right
// after. VanJS drops a binding whose node is outside the document at that moment.
test("a row still follows its state when it changes while the row waits, new or kept from the list before", async () => {
    for (const open of ["a", "b"]) {
        const activeId = van.state(open);
        const node = div();
        document.body.append(node);
        const reconcile = rowsInSlices(activeId)("a", node);
        const states = numbered("row", 60).map((name) => van.state(name));
        const kept = [];
        const rows = states.map((state, n) => () => (kept[n] ??= div(() => state.val)));
        const says = () => names(node);
        const change = (word) => states.forEach((state, n) => (state.val = `${word}${n}`));

        reconcile("60", () => [...rows]);
        change("first");
        await until(() => allRowsMade() && says()[59] === "first59", "the rows as they are now");
        reconcile("59", () => rows.slice(1));
        change("second");
        await new Promise((resolve) => setTimeout(resolve, 0));
        change("third");
        await until(allRowsMade, "every row");
        await new Promise((resolve) => setTimeout(resolve, 0));
        assert.deepEqual(says(), numbered("third", 60).slice(1), `tab ${open} open`);
        node.remove();
    }
});

test("rows that were replaced stop following the page's states, in the open tab and in a closed one", async () => {
    for (const open of ["a", "b"]) {
        const level = van.state(1);
        const node = div();
        document.body.append(node);
        const reconcile = rowsInSlices(van.state(open))("a", node);
        let drawn = 0;
        const rows = () =>
            Array.from({ length: 30 }, () => () => div({ class: () => (drawn++, `level-${level.val}`) }));
        for (let i = 0; i < 4; i++) {
            reconcile(String(i), rows);
            await until(allRowsMade, "every row");
        }
        drawn = 0;
        level.val = 2;
        await new Promise((resolve) => setTimeout(resolve, 20));
        assert.equal(drawn, 30, `tab ${open} open: only the rows on the page follow`);
        node.remove();
    }
});
