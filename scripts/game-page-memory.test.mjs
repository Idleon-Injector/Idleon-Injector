// What the injector's connection makes the game's page keep: nothing it downloads, and no object it logged or threw.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCommonJs } from "./known-bugs/index.mjs";

test("the game's page keeps no downloads and no logged objects for the injector", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let hear;
    let hearError;
    let limits;
    const released = [];
    const domain = (own = {}) => new Proxy(own, { get: (it, key) => it[key] ?? (async () => {}) });
    const client = new Proxy(
        {
            Runtime: domain({
                consoleAPICalled: (listener) => (hear = listener),
                exceptionThrown: (listener) => (hearError = listener),
                releaseObjectGroup: async ({ objectGroup }) => released.push(objectGroup),
            }),
            Network: domain({ enable: async (options) => (limits = options) }),
        },
        { get: (it, key) => (key === "then" ? undefined : (it[key] ?? domain())) }
    );
    const { setupIntercept } = loadCommonJs("src/modules/game/cheatInjection.js", {
        "chrome-remote-interface": async () => client,
        "../server/wsServer": { gameKey: "key", automationSwitched() {} },
        "../utils/logger": { createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {}, file() {} }) },
        fs: { promises: { readFile: async () => "" } },
    });
    await setupIntercept(undefined, { interceptPattern: "" }, [], {}, 1);
    assert.deepEqual(limits, { maxTotalBufferSize: 0, maxResourceBufferSize: 0 });

    hear({ type: "log", args: [{ value: "only words" }] });
    t.mock.timers.tick(1000);
    assert.deepEqual(released, [], "words hold nothing");

    // An error each frame: let go of once a second, not once each.
    for (let i = 0; i < 60; i++) {
        hear({ type: "log", args: [{ value: "failed:" }, { objectId: String(i), description: "Error" }] });
        hearError({ exceptionDetails: { text: "Uncaught" } });
    }
    t.mock.timers.tick(1000);
    assert.deepEqual(released, ["console"]);
    hearError({ exceptionDetails: { text: "Uncaught" } });
    t.mock.timers.tick(1000);
    assert.deepEqual(released, ["console", "console"], "a later one is let go of too");
});
