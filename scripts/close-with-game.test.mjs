// Closing the game closes the injector too (main.js quits on the game connection's disconnect), but not before the
// two things in shutdown.js: an update under way closes the game on purpose and must start the updater before the
// injector exits, and a save copy on its way to disk gets to finish (the game kept no other copy).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { captureLogger, loadCommonJs } from "./known-bugs/index.mjs";

const shutdown = createRequire(import.meta.url)("../src/modules/shutdown.js");

test("an update closes the game, starts the updater, and only then exits", async () => {
    const events = [];
    const { createUpdater } = loadCommonJs("src/modules/updateService.js", {
        child_process: { execFileSync: () => {}, spawn: () => (events.push("spawn"), { unref() {} }) },
        "./utils/logger": captureLogger(),
    });
    const client = { close: async () => events.push("game closed") };
    const exit = process.exit;
    process.exit = (code) => events.push(`exit ${code}`);
    try {
        await createUpdater().applyPrepared(
            client,
            { injectorConfig: { target: "steam" } },
            { scriptPath: "update.cmd", updatedFileNames: "InjectCheatsUI.exe" }
        );
    } finally {
        process.exit = exit;
    }
    assert.deepEqual(events, ["game closed", "spawn", "exit 0"]);
});

test("a prepared update is marked under way, so the game closing doesn't end the injector before it", async () => {
    const { createUpdater } = loadCommonJs("src/modules/updateService.js", { "./utils/logger": captureLogger() });
    const updater = createUpdater({
        checkRelease: async () => ({ updateAvailable: true }),
        prepareRelease: async () => ({ scriptPath: "update.cmd", updatedFileNames: "InjectCheatsUI.exe" }),
    });
    assert.equal(shutdown.isUpdating(), false);
    await updater.prepare();
    assert.equal(shutdown.isUpdating(), true);
});

test("a write on its way to disk is waited for, but not past the limit", async () => {
    let written = false;
    shutdown.track(new Promise((resolve) => setTimeout(() => resolve((written = true)), 50)));
    await shutdown.settle(5000);
    assert.equal(written, true, "the exit waits for the write");

    shutdown.track(new Promise(() => {}));
    const started = Date.now();
    await shutdown.settle(100);
    assert.ok(Date.now() - started < 2000, "a write that never ends doesn't keep the injector open");
});
