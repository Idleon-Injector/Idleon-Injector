// Small reliability fixes: request text, background failures, the console prompt and search's watch.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { test } from "node:test";
import { captureLogger, importRepo, loadCommonJs } from "./known-bugs/index.mjs";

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
        Page: { loadEventFired() {}, reload: async () => {} },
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
});

/**
 * The console with a prompt that answers `answers` in turn (an Error is thrown, a string is the command typed), then
 * waits for the player.
 */
function startConsole(t, answers) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const logger = captureLogger();
    const prompts = { n: 0 };
    const { startCliInterface } = loadCommonJs("src/modules/cli/cliInterface.js", {
        enquirer: class {
            async prompt() {
                if (prompts.n >= answers.length) return new Promise(() => {});
                const answer = answers[prompts.n++];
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
    // Each retry waits on a timer: run a minute of them at a time, letting the console's promises settle between.
    const minutes = async (n) => {
        for (let i = 0; i < n; i++) {
            for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
            t.mock.timers.tick(60_000);
        }
    };
    return { logger, prompts, minutes, ended: () => ended };
}

test("a console prompt that always fails stops after 5 tries instead of retrying every second", async (t) => {
    const { logger, prompts, minutes, ended } = startConsole(t, Array(50).fill(new Error("stdin closed")));
    await minutes(30);
    assert.equal(prompts.n, 5);
    assert.ok(ended(), "the console stopped");
    assert.ok(logger.lines.at(-1).includes("console stopped"), logger.lines.join("\n"));
});

test("a console prompt that answers between failures keeps going", async (t) => {
    const fail = new Error("hiccup");
    const { logger, prompts, minutes, ended } = startConsole(t, [
        ...Array(4).fill(fail),
        "godlike",
        ...Array(4).fill(fail),
    ]);
    await minutes(30);
    assert.equal(prompts.n, 9, "every answer was asked for");
    assert.ok(!ended(), "the console waits for the player");
    assert.ok(!logger.lines.some((line) => line.includes("console stopped")), logger.lines.join("\n"));
});
