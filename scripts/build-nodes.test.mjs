// Rows built again after a read: what the old rows followed ends with them (buildNodes in accountShared.js).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";

const TinyRouter = (await import("../src/modules/server/tinyRouter.js")).default;
await loadUi(new TinyRouter());
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { createStaticRowReconciler } = await importRepo("src/ui/components/views/account/accountShared.js");
const { div } = van.tags;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("rows that were replaced stop following the page's states, the rows on the page go on", async () => {
    const level = van.state(1);
    const list = div();
    const reconcile = createStaticRowReconciler(list);
    let drawn = 0;
    const rows = (n) => () => Array.from({ length: n }, () => div({ class: () => (drawn++, `level-${level.val}`) }));
    for (let i = 0; i < 5; i++) {
        const old = [...list.childNodes];
        assert.equal(reconcile(String(i), rows(3)), true);
        // The test page's nodes don't know they left; a browser's do.
        for (const node of old) node.isConnected = false;
    }
    drawn = 0;
    level.val = 2;
    await settle();
    assert.equal(drawn, 3, "only the three rows on the page follow");
    assert.deepEqual(
        list.childNodes.map((row) => row.className ?? row.attributes.class),
        ["level-2", "level-2", "level-2"]
    );
});

test("a row kept from an earlier build goes on following, whatever happened to the rows built with it", async () => {
    const level = van.state(1);
    const list = div();
    const reconcile = createStaticRowReconciler(list);
    const row = () => div({ class: () => `level-${level.val}` });
    let kept;
    reconcile("a", () => [row(), (kept = row())]);
    list.firstChild.isConnected = false;
    reconcile("b", () => [kept, row()]);
    level.val = 2;
    await settle();
    assert.equal(kept.className ?? kept.attributes.class, "level-2");
});

test("a box that every build returns again doesn't keep the rows built beside it", async () => {
    const level = van.state(1);
    const list = div();
    const reconcile = createStaticRowReconciler(list);
    const box = div();
    let drawn = 0;
    for (let i = 0; i < 5; i++) {
        const old = list.childNodes.filter((node) => node !== box);
        reconcile(String(i), () => [div({ class: () => (drawn++, `level-${level.val}`) }), box]);
        // The first build made the box, so its row goes on as long as the box; no later one does.
        for (const node of old) node.isConnected = false;
    }
    drawn = 0;
    level.val = 2;
    await settle();
    assert.equal(drawn, 2);
});

test("a state the build reads itself never builds the rows again, and a build that fails says why", async () => {
    const level = van.state(1);
    const list = div();
    const reconcile = createStaticRowReconciler(list);
    let builds = 0;
    reconcile("a", () => (builds++, [div(String(level.val))]));
    const row = list.firstChild;
    level.val = 2;
    await settle();
    level.val = 3;
    await settle();
    assert.equal(builds, 1);
    assert.equal(list.firstChild, row, "the same row, so its field and focus stay");
    assert.throws(
        () =>
            reconcile("b", () => {
                throw new Error("no cards in the save");
            }),
        /no cards in the save/
    );
});
