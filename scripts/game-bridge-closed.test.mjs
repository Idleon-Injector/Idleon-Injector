// Lumi, 2026-12-01: with the game closed, the Spelunking shop said "WebSocket is not open: readyState 3 (CLOSED)".
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { createGameBridge } = require("../src/modules/game/gameBridge");

const bridgeThatThrows = (message) =>
    createGameBridge({ evaluate: () => Promise.reject(new Error(message)) }, "window.__idleon_cheats__");

test("a read after the game closed says so in plain words", async () => {
    const bridge = bridgeThatThrows("WebSocket is not open: readyState 3 (CLOSED)");
    await assert.rejects(bridge.callHelper("readGamePath", ["Money"]), {
        message: "The game closed. Restart the injector.",
    });
    await assert.rejects(bridge.executeCheat("godlike crit"), { message: "The game closed. Restart the injector." });
});

test("any other failure keeps its own words", async () => {
    await assert.rejects(bridgeThatThrows("Target closed").callHelper("readGamePath", ["Money"]), {
        message: "Target closed",
    });
});
