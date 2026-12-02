// The harness prints what the menu logs about a failure it handled only when the test that started the work fails
// (#381). A line that comes late, from a request still running after its test ended, belongs to that test: it shows
// under that test's name if that test failed, and never under the test running when it arrives.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("a menu log that arrives after its test ended shows only with that test's failure", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "test-logs-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "src/ui"), { recursive: true });
    // A menu request that finishes later and logs the failure it handled; `logged` settles once it has.
    writeFileSync(
        join(dir, "src/ui/menu.mjs"),
        `export let logged;
export const later = (ms, line) =>
    (logged = new Promise((resolve) => setTimeout(() => resolve(console.error(line)), ms)));
`
    );
    const harness = new URL("./known-bugs/index.mjs", import.meta.url).href;
    writeFileSync(
        join(dir, "late.test.mjs"),
        `
import { test } from "node:test";
import { loadUi } from ${JSON.stringify(harness)};
import { later, logged } from "./src/ui/menu.mjs";
await loadUi(async () => ({}));
test("A1 fails", () => {
    later(50, "line-A1");
    throw new Error("A1 failed");
});
test("B1 passes", () => logged);
test("A2 passes", () => void later(50, "line-A2"));
test("B2 fails", async () => {
    const lateA2 = logged;
    await later(0, "line-B2");
    await lateA2;
    throw new Error("B2 failed");
});
test("A3 fails in its after hook", (t) => {
    later(50, "line-A3");
    t.after(() => {
        throw new Error("A3 cleanup failed");
    });
});
test("B3 passes", () => logged);
test("A4 logs, then fails in its after hook", async (t) => {
    await later(0, "line-A4");
    t.after(() => {
        throw new Error("A4 cleanup failed");
    });
});
test("A5 fails in its after hook while its line comes", (t) => {
    later(0, "line-A5");
    t.after(async () => {
        await logged;
        throw new Error("A5 cleanup failed");
    });
});
test("B5 passes", () => {});
`
    );
    // Without NODE_TEST_CONTEXT the fixture reports as text, as a test file run on its own does.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const run = spawnSync(process.execPath, [join(dir, "late.test.mjs")], { encoding: "utf8", env });
    const out = run.stdout + run.stderr;
    assert.match(out, /fail 5/);
    assert.match(out, /\(late, from the failed test "A1 fails"\) line-A1/, "A1's late line shows with A1's failure");
    assert.match(out, /line-B2/, "B2's own line shows with B2's failure");
    assert.match(
        out,
        /\(late, from the failed test "A3 fails in its after hook"\) line-A3/,
        "A3 failed after its body"
    );
    assert.match(out, /line-A4/, "A4's own line shows though A4 failed only after afterEach ran");
    assert.match(out, /line-A5/, "A5's line, come while its after hook ran, shows with A5's failure");
    assert.doesNotMatch(out, /line-A2/, "A2 passed, so its late line doesn't show under B2's failure");
});
