// The Steam game runs in a frame inside the page the cheats are in. The game's script has to hand its classes to that
// page too, before it registers them, or no early hook is there in time.
import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { captureLogger, loadCommonJs } from "./known-bugs/index.mjs";

const GAME = "var A={};A.ApplicationMain={};window.registered(A);";
const domain = (methods = {}) => new Proxy(methods, { get: (target, name) => target[name] ?? (async () => {}) });

/** The game's script as the injector hands it to the browser. */
async function injectedGame() {
    let onScript;
    let sent;
    const client = {
        DOM: domain(),
        Page: domain(),
        Network: domain(),
        Runtime: domain({ consoleAPICalled() {}, exceptionThrown() {} }),
        Fetch: domain({
            requestPaused: (handler) => (onScript = handler),
            getResponseBody: async () => ({ body: GAME, base64Encoded: false }),
            fulfillRequest: async ({ body }) => (sent = Buffer.from(body, "base64").toString("utf8")),
        }),
    };
    const { setupIntercept } = loadCommonJs("src/modules/game/cheatInjection.js", {
        "chrome-remote-interface": async () => client,
        fs: { promises: { readFile: async () => "" } },
        "../utils/logger": captureLogger(),
    });
    await setupIntercept("hook", { injreg: "\\w+\\.ApplicationMain\\s*?=", webPort: 8080 }, [], {}, 32123);
    await onScript({ requestId: "1", request: { url: "N.js" }, responseStatusCode: 200 });
    return sent;
}

/** Run the game's script in `window`; what it had handed out when its classes came. */
async function run(window) {
    let classes;
    window.registered = (registry) => (classes = registry);
    vm.runInNewContext(await injectedGame(), { window });
    return classes;
}

test("the Steam game, in a frame: the page around it has the game's classes as they come", async () => {
    const page = {};
    const frame = { parent: page };
    const classes = await run(frame);
    assert.equal(page.__idleon_cheats__, classes);
    assert.equal(frame.__idleon_cheats__, classes);
});

test("the web game, a page of its own", async () => {
    const page = {};
    page.parent = page;
    const classes = await run(page);
    assert.equal(page.__idleon_cheats__, classes);
});

test("a page around it that the browser keeps closed doesn't stop the game", async () => {
    const parent = new Proxy({}, { set: () => { throw new Error("SecurityError"); } }); // prettier-ignore
    const frame = { parent };
    const classes = await run(frame);
    assert.equal(frame.__idleon_cheats__, classes);
});
