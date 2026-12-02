// Small reliability fixes in the Node side: request text and background failures.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { test } from "node:test";
import { captureLogger, loadCommonJs } from "./known-bugs/index.mjs";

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
