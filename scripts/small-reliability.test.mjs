// Small reliability fixes: request text, background failures, the console prompt and search's watch.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { test } from "node:test";
import { captureLogger, importRepo, loadCommonJs, until } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);
const TinyRouter = require("../src/modules/server/tinyRouter");

test("a request body keeps a character that arrives split across two chunks", async () => {
    const bytes = Buffer.from(JSON.stringify({ name: "Ünïcødé 🐉" }));
    const cut = bytes.indexOf(0xf0) + 2; // inside the dragon's four bytes
    const req = Object.assign(Readable.from([bytes.subarray(0, cut), bytes.subarray(cut)], { objectMode: false }), {
        method: "POST",
        url: "/api/echo",
        headers: { host: "localhost" },
    });
    let received;
    const router = new TinyRouter();
    router.post("/api/echo", async (r, res) => {
        received = await r.json();
        res.end();
    });
    await router.handle(req, { setHeader() {}, end() {} });
    assert.deepEqual(received, { name: "Ünïcødé 🐉" });
});

test("a failed promise nobody waited for is logged and the injector keeps running", (t) => {
    const before = process.listeners("unhandledRejection");
    const logger = captureLogger();
    const client = Object.assign(new EventEmitter(), {
        Runtime: { evaluate: async () => ({ result: { value: true } }) },
        Page: { loadEventFired() {}, frameNavigated() {}, reload: async () => {} },
    });
    loadCommonJs("src/main.js", {
        "./modules/config/configManager": {
            loadConfiguration() {},
            getInjectorConfig: () => ({ enableUI: false, target: "web" }),
            getStartupCheats: () => [],
            getCheatConfig: () => ({}),
            getDefaultConfig: () => ({}),
            getCdpPort: () => 32123,
            getWebPort: () => 8080,
        },
        "./modules/config/setupWizard": { runSetupWizard: async () => {} },
        "./modules/game/gameAttachment": { attachToTarget: async () => "fixture-hook" },
        "./modules/game/cheatInjection": { setupIntercept: async () => client, createCheatContext: () => "window" },
        "./modules/game/crashRescue": { watchForCrash: async () => {} },
        "./modules/server/webServer": { createWebServer: () => ({}), startServer: async () => {} },
        "./modules/server/apiRoutes": { setupApiRoutes() {} },
        "./modules/cli/cliInterface": { startCliInterface: async () => {} },
        "./modules/updateService": { createUpdater: () => ({ check: async () => null }) },
        "./modules/utils/logger": logger,
    });
    const added = process.listeners("unhandledRejection").filter((listener) => !before.includes(listener));
    t.after(() => added.forEach((listener) => process.off("unhandledRejection", listener)));

    assert.equal(added.length, 1);
    added[0](new Error("boom"), Promise.resolve());
    assert.ok(
        logger.lines.some((line) => line.startsWith("error: ") && line.includes("boom")),
        logger.lines.join("\n")
    );
});

test("search's watch sends the last value of a burst of changes once the throttle ends", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
    const { monitor } = await importRepo("src/cheats/core/valueMonitor.js");
    const sent = [];
    monitor.ws = { readyState: WebSocket.OPEN, send: (text) => sent.push(JSON.parse(text).value) };
    t.after(() => (monitor.ws = null));

    for (const value of [1, 2, 3]) monitor.broadcast("burst", value);
    assert.deepEqual(sent, [1], "the first change goes at once");
    t.mock.timers.tick(monitor.throttleMs);
    assert.deepEqual(sent, [1, 3], "the burst ends on its last value");
    t.mock.timers.tick(monitor.throttleMs * 10);
    assert.deepEqual(sent, [1, 3], "and sends it once");

    // A busy game runs the held-back send late: a newer change that went at once by then is not undone by it.
    monitor.broadcast("late", 1);
    monitor.broadcast("late", 2);
    t.mock.timers.setTime(Date.now() + monitor.throttleMs * 2);
    monitor.broadcast("late", 3);
    t.mock.timers.tick(monitor.throttleMs * 10);
    assert.deepEqual(sent.slice(2), [1, 3], "the watch ends on the newest value");
});

/**
 * The console with a prompt that answers `answers` in turn (an Error is thrown, a string is the command typed), then
 * waits for the player.
 */
function startConsole(t, answers) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const logger = captureLogger();
    const prompts = { asked: 0 };
    const { startCliInterface } = loadCommonJs("src/modules/cli/cliInterface.js", {
        enquirer: class {
            async prompt() {
                const answer = answers[prompts.asked++];
                if (answer === undefined) return new Promise(() => {});
                if (answer instanceof Error) throw answer;
                return { action: answer };
            }
        },
        "../game/gameBridge": {
            createGameBridge: () => ({
                callHelper: async () => ({ value: [{ value: "godlike", message: "Godlike" }] }),
                executeCheat: async () => ({ value: { ok: true, message: "done" } }),
            }),
        },
        "../utils/openUrl": { openUrl() {} },
        "../config/configManager": { getInjectorConfig: () => ({}), getCheatConfig: () => ({}), pullGameConfig() {} },
        "../utils/logger": { ...logger, setActivePrompt() {} },
        "../server/wsServer": { broadcastCheatStates() {} },
        "../updateService": { createUpdater() {} },
    });
    let ended = false;
    startCliInterface("window", {}, {}).then(() => (ended = true));
    // Waits for the next prompt or the console's end, running the retry timers a minute at a time meanwhile.
    const next = () => {
        const asked = prompts.asked;
        return until(
            () => {
                t.mock.timers.tick(60_000);
                return prompts.asked > asked || ended;
            },
            `prompt ${asked + 1} or the console's end`
        );
    };
    return { logger, prompts, next, ended: () => ended };
}

// until's slower waits are timers too, which these tests mock: a console that never moves on fails at the timeout.
test(
    "a console prompt that always fails stops after 5 tries instead of retrying every second",
    { timeout: 10_000 },
    async (t) => {
        const { logger, prompts, next, ended } = startConsole(t, Array(50).fill(new Error("stdin closed")));
        while (!ended() && prompts.asked <= 5) await next();
        assert.equal(prompts.asked, 5);
        assert.ok(ended(), "the console stopped");
        assert.ok(logger.lines.at(-1).includes("console stopped"), logger.lines.join("\n"));
    }
);

test("a console prompt that answers between failures keeps going", { timeout: 10_000 }, async (t) => {
    const fail = new Error("hiccup");
    const { logger, prompts, next, ended } = startConsole(t, [
        ...Array(4).fill(fail),
        "godlike",
        ...Array(4).fill(fail),
    ]);
    while (!ended() && prompts.asked < 10) await next();
    assert.equal(prompts.asked, 10, "every answer was asked for, and the prompt after them waits for the player");
    assert.ok(!ended(), "the console still runs");
    assert.ok(!logger.lines.some((line) => line.includes("console stopped")), logger.lines.join("\n"));
});
