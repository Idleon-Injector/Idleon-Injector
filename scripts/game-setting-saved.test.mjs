// A setting changed in the game itself (a mark on the Exotic Market's cards) comes over the game's console, and the
// injector writes it to config.custom.js: that setting only, whatever else the game's console says.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCommonJs } from "./known-bugs/index.mjs";

test("the Exotic Market's marks are saved, and no other setting the console names", async () => {
    let hear;
    const saved = [];
    const domain = (own = {}) => new Proxy(own, { get: (it, key) => it[key] ?? (async () => {}) });
    const client = new Proxy(
        { Runtime: domain({ consoleAPICalled: (listener) => (hear = listener), exceptionThrown() {} }) },
        { get: (it, key) => (key === "then" ? undefined : (it[key] ?? domain())) }
    );
    const { setupIntercept } = loadCommonJs("src/modules/game/cheatInjection.js", {
        "chrome-remote-interface": async () => client,
        "../server/wsServer": { gameKey: "key", automationSwitched() {} },
        "../config/configManager": { saveConfiguration: async (config) => void saved.push(config) },
        "../utils/logger": { createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {}, file() {} }) },
        fs: { promises: { readFile: async () => "" } },
    });
    await setupIntercept(undefined, { interceptPattern: "" }, [], {}, 1);
    const farmingExotic = [{ id: "14", on: true, stopAt: 12000 }];
    const say = (...values) => hear({ type: "log", args: values.map((value) => ({ value })) });
    say("[Cheats] setting", "farmingExotic", JSON.stringify(farmingExotic));
    say("[Cheats] setting", "farmingFinalCrop", "3");
    say("farmingExotic");
    assert.deepEqual(saved, [{ cheatConfig: { automation: { farmingExotic } } }]);
});
