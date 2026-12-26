// Closing the game closes the injector too (main.js calls shutdown.closeWithGame on the game connection's
// disconnect), but not before the two things in shutdown.js: an update under way closes the game on purpose and must
// start the updater before the injector exits, and a write on its way to disk (a save copy the game already handed
// over, a restore's copies, a config save) gets to finish, for at most 5 s.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { captureLogger, loadCommonJs, useInstallDir } from "./known-bugs/index.mjs";

/** A fresh shutdown.js (its state is per run), and what process.exit was called with, in order with `events`. */
function setup(t) {
    const events = [];
    const exit = process.exit;
    process.exit = (code) => events.push(`exit ${code}`);
    t.after(() => (process.exit = exit));
    const shutdown = loadCommonJs("src/modules/shutdown.js", { "./utils/logger": captureLogger() });
    const loadUpdater = (deps) =>
        loadCommonJs("src/modules/updateService.js", {
            "./utils/logger": captureLogger(),
            "./shutdown": shutdown,
        }).createUpdater(deps);
    return { events, shutdown, loadUpdater };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
const later = () => {
    let resolve, reject;
    const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
    return { promise, resolve, reject };
};

test("an update closes the game, starts the updater, and only then exits", async (t) => {
    const { events, shutdown } = setup(t);
    const { createUpdater } = loadCommonJs("src/modules/updateService.js", {
        child_process: { execFileSync: () => {}, spawn: () => (events.push("spawn"), { unref() {} }) },
        "./utils/logger": captureLogger(),
        "./shutdown": shutdown,
    });
    const client = { close: async () => events.push("game closed") };
    await createUpdater().applyPrepared(
        client,
        { injectorConfig: { target: "steam" } },
        { scriptPath: "update.cmd", updatedFileNames: "InjectCheatsUI.exe" }
    );
    assert.deepEqual(events, ["game closed", "spawn", "exit 0"]);
});

test("the game closing exits once the write on its way to disk is done", async (t) => {
    const { events, shutdown } = setup(t);
    const write = later();
    shutdown.track(write.promise.then(() => events.push("written")));
    shutdown.closeWithGame();
    await flush();
    assert.deepEqual(events, [], "waits for the write");
    write.resolve();
    await flush();
    assert.deepEqual(events, ["written", "exit 0"]);
});

test("closing the game after a fatal start error still exits as a failure", async (t) => {
    const { events, shutdown } = setup(t);
    process.exitCode = 1;
    t.after(() => (process.exitCode = undefined));
    await shutdown.closeWithGame();
    assert.deepEqual(events, ["exit 1"]);
});

test("a write that never ends keeps the injector open 5 s, no longer", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { events, shutdown } = setup(t);
    shutdown.track(new Promise(() => {}));
    shutdown.closeWithGame();
    await flush();
    t.mock.timers.tick(4999);
    await flush();
    assert.deepEqual(events, []);
    t.mock.timers.tick(1);
    await flush();
    assert.deepEqual(events, ["exit 0"]);
});

test("an update that starts while the game closing waits for a write is left to exit by itself", async (t) => {
    const { events, shutdown } = setup(t);
    const write = later();
    shutdown.track(write.promise);
    shutdown.closeWithGame();
    shutdown.startUpdating();
    write.resolve();
    await flush();
    assert.deepEqual(events, [], "the update starts the updater and exits itself");
    shutdown.stopUpdating(); // it failed: the game is gone, so the injector closes now
    await flush();
    assert.deepEqual(events, ["exit 0"]);
});

test("the game closing during an update's download doesn't end it; a failed download closes the injector", async (t) => {
    const { events, shutdown, loadUpdater } = setup(t);
    const download = later();
    const updater = loadUpdater({
        checkRelease: async () => ({ updateAvailable: true }),
        prepareRelease: () => download.promise,
    });
    const preparing = updater.prepare();
    await flush();
    shutdown.closeWithGame();
    await flush();
    assert.deepEqual(events, [], "the download goes on");
    download.reject(new Error("download failed"));
    await assert.rejects(preparing, /download failed/);
    await flush();
    assert.deepEqual(events, ["exit 0"]);
});

test("a prepared update keeps the injector open when the game closes", async (t) => {
    const { events, shutdown, loadUpdater } = setup(t);
    const prepared = { scriptPath: "update.cmd", updatedFileNames: "InjectCheatsUI.exe" };
    const updater = loadUpdater({
        checkRelease: async () => ({ updateAvailable: true }),
        prepareRelease: async () => prepared,
    });
    assert.equal(await updater.prepare(), prepared);
    shutdown.closeWithGame();
    await flush();
    assert.deepEqual(events, [], "the update closes the game and exits by itself");
});

test("asking for an update when there is none lets the game closing end the injector", async (t) => {
    const { events, shutdown, loadUpdater } = setup(t);
    const updater = loadUpdater({
        checkRelease: async () => ({ updateAvailable: false }),
        prepareRelease: async () => assert.fail("nothing to download"),
    });
    assert.equal(await updater.prepare(), null);
    shutdown.closeWithGame();
    await flush();
    assert.deepEqual(events, ["exit 0"]);
});

test("an update from the console that fails lets the game closing end the injector again", async (t) => {
    const { events, shutdown, loadUpdater } = setup(t);
    const updater = loadUpdater({
        prepareRelease: async () => {
            throw new Error("download failed");
        },
    });
    await assert.rejects(updater.prepareAndExit({}, {}, { updateAvailable: true }), /download failed/);
    shutdown.closeWithGame();
    await flush();
    assert.deepEqual(events, ["exit 0"]);
});

test("a restore's copies before and after are waited for", async (t) => {
    const tracked = [];
    const written = [];
    const { setupSaveCopyRoutes } = loadCommonJs("src/modules/server/routes/saveCopies.js", {
        "../../utils/logger": captureLogger(),
        "../../shutdown": { track: (promise) => (tracked.push(promise), promise) },
        "../../saveCopies": {
            diffSave: () => [],
            whatStayed: () => [],
            restoreWrites: () => [{ path: "gga.Money", value: 5 }],
            writeCopy: (dir, time, json, label) => {
                const promise = Promise.resolve(label.kind);
                written.push(promise);
                return promise;
            },
            listCopies: async () => [],
            readCopy: async () => ({ character: "Ann" }),
            pruneCopies: async () => 0,
        },
        "./game": {
            normalizeReadValue: (value) => value,
            writeGamePaths: async () => ({ results: [{ ok: true, value: 5 }] }),
        },
    });
    const routes = {};
    const app = { get() {}, post: (path, handler) => (routes[path] = handler) };
    const gameBridge = { callHelper: async () => ({ value: JSON.stringify({ character: "Ann" }) }) };
    const copies = setupSaveCopyRoutes(app, gameBridge, "unused");
    t.after(copies.stop);
    const res = { status: () => res, json: (body) => (res.body = body) };
    await routes["/api/save-copies/restore"]({ json: async () => ({ id: "x", select: "all" }) }, res);
    assert.equal(res.body.before, "before");
    assert.equal(res.body.after, "restored");
    assert.deepEqual(tracked, written);
    assert.equal(tracked.length, 2);
});

test("a config save on its way to disk is waited for", async (t) => {
    const dir = useInstallDir(t, { cheatConfig: { amount: 1 } });
    const { events, shutdown } = setup(t);
    const { loadConfiguration, saveConfiguration } = loadCommonJs("src/modules/config/configManager.js", {
        "../utils/logger": captureLogger(),
        "../shutdown": shutdown,
    });
    loadConfiguration();
    process.exit = (code) => events.push(`exit ${code}, file ${existsSync(join(dir, "config.custom.js"))}`);
    const saving = saveConfiguration({ cheatConfig: { amount: 5 } });
    shutdown.closeWithGame();
    await saving;
    await flush();
    assert.deepEqual(events, ["exit 0, file true"]);
});

test("two overlapping updates: one failing doesn't release the other's hold", async (t) => {
    const { events, shutdown } = setup(t);
    shutdown.startUpdating();
    shutdown.startUpdating();
    shutdown.closeWithGame();
    shutdown.stopUpdating(); // the first attempt failed
    await flush();
    assert.deepEqual(events, [], "the other is still under way: it exits by itself");
    shutdown.stopUpdating(); // the second failed too: the game is gone, so the injector closes now
    await flush();
    assert.deepEqual(events, ["exit 0"]);
});

test("a write that starts during the wait is waited for too", async (t) => {
    const { events, shutdown } = setup(t);
    const first = later();
    const second = later();
    shutdown.track(first.promise);
    shutdown.closeWithGame();
    await flush();
    shutdown.track(second.promise.then(() => events.push("late save written")));
    first.resolve();
    await flush();
    assert.deepEqual(events, [], "still waiting for the late save");
    second.resolve();
    await flush();
    assert.deepEqual(events, ["late save written", "exit 0"]);
});

test("Ctrl+C closes the injector with 130 once the save copy on its way to disk is written", async (t) => {
    const { events, shutdown } = setup(t);
    const write = later();
    shutdown.track(write.promise.then(() => events.push("written")));
    shutdown.exitAfterWrites(130);
    await flush();
    assert.deepEqual(events, [], "waits for the write");
    write.resolve();
    await flush();
    assert.deepEqual(events, ["written", "exit 130"]);
});
