// Closing the game closes the injector too (main.js quits on the game connection's disconnect). An update closes the
// game on purpose, so it must not trip that: the injector exits only after the updater has started, or the update
// would never be applied.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { captureLogger, loadCommonJs } from "./known-bugs/index.mjs";

test("an update closes the game without the injector quitting first, then starts the updater and exits", async () => {
    const started = [];
    const { createUpdater } = loadCommonJs("src/modules/updateService.js", {
        child_process: { execFileSync: () => {}, spawn: (...args) => (started.push(args), { unref() {} }) },
        "./utils/logger": captureLogger(),
    });
    // A CDP client emits "disconnect" when its connection closes, closed on purpose or not.
    const client = new EventEmitter();
    client.close = async () => client.emit("disconnect");
    let quitEarly = false;
    client.on("disconnect", () => (quitEarly = true));
    const exits = [];
    const exit = process.exit;
    process.exit = (code) => exits.push(code);
    try {
        await createUpdater().applyPrepared(
            client,
            { injectorConfig: { target: "steam" } },
            { scriptPath: "update.cmd", updatedFileNames: "InjectCheatsUI.exe" }
        );
    } finally {
        process.exit = exit;
    }
    assert.equal(quitEarly, false, "the game closing for the update doesn't quit the injector");
    assert.equal(started.length, 1, "the updater was started");
    assert.deepEqual(exits, [0], "then the injector exits");
});
