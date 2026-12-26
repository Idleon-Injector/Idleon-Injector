// Pages that read every tab at once: the open tab's rows are made at once, the closed ones' right after, each once, with
// the newest read's values, and a tab opened early gets its rows as it opens.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
await loadUi(router);
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { openTabFirst } = await importRepo("src/ui/components/views/account/openTabFirst.js");

const setUp = (open = "a") => {
    const activeId = van.state(open);
    const shown = [];
    const showIn = openTabFirst(activeId);
    const tab = (id) => showIn(id, (rows) => shown.push(`${id}:${rows}`));
    return { activeId, shown, a: tab("a"), b: tab("b"), c: tab("c") };
};

test("the open tab's rows are made at once, the closed tabs' after it", async () => {
    const { shown, a, b, c } = setUp();
    b(1);
    c(1);
    a(1);
    assert.deepEqual(shown, ["a:1"]);
    await until(() => shown.length === 3, "the closed tabs' rows");
    assert.deepEqual(shown, ["a:1", "b:1", "c:1"]);
});

test("a tab opened before its turn gets its rows as it opens, and only once", async () => {
    const { activeId, shown, b, c } = setUp();
    b(1);
    c(1);
    activeId.val = "c";
    await until(() => shown.length > 0, "the opened tab's rows");
    assert.equal(shown[0], "c:1");
    await until(() => shown.length === 2, "the other tab's rows");
    await new Promise((done) => setTimeout(done, 60));
    assert.deepEqual(shown, ["c:1", "b:1"]);
});

test("a second read before a closed tab's turn shows the newest values, and later ones land at once", async () => {
    const { shown, b } = setUp();
    b("old");
    b("new");
    await until(() => shown.length === 1, "the closed tab's rows");
    assert.deepEqual(shown, ["b:new"]);
    b("newer");
    assert.deepEqual(shown, ["b:new", "b:newer"]);
});

test("a tab whose rows can't be made doesn't keep the next one from its turn", async (t) => {
    const activeId = van.state("a");
    const showIn = openTabFirst(activeId);
    const failures = [];
    const onError = (error) => failures.push(error.message);
    const others = process.listeners("uncaughtException");
    process.removeAllListeners("uncaughtException");
    process.on("uncaughtException", onError);
    t.after(() => {
        process.removeListener("uncaughtException", onError);
        others.forEach((listener) => process.on("uncaughtException", listener));
    });
    const shown = [];
    showIn("b", () => {
        throw new Error("no rows");
    })(1);
    showIn("c", (rows) => shown.push(rows))(1);
    await until(() => shown.length === 1, "the next tab's rows");
    assert.deepEqual(failures, ["no rows"]);
});
