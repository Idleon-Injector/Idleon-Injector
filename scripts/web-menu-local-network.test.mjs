// Web mode on Chrome 142+ (Local Network Access): the game's page may only frame the menu on localhost when its site has
// the permission, or the in-game menu shows "The connection is blocked". The injector grants it when it starts the
// browser, only while the in-game menu is on, and keeps that connection open: Chrome drops a CDP grant when the
// connection that made it closes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { captureLogger, loadCommonJs } from "./known-bugs/index.mjs";

const browserUrl = "ws://localhost:9999/devtools/browser/test";
const page = { type: "page", url: "https://www.legendsofidleon.com/ytGl5oc/", webSocketDebuggerUrl: "ws://page" };

/** gameAttachment.js on fakes: a browser that answers at once, and a CDP that records grants and closes. */
function load({ refuse = [], ingameUI = true, enableUI = true } = {}) {
    const grants = [];
    let closed = 0;
    let launched = false;
    const cdp = Object.assign(
        async ({ target }) => {
            assert.equal(target, browserUrl, "the grant goes through the browser's own connection");
            return {
                Browser: {
                    setPermission: async (grant) => {
                        if (refuse.includes(grant.permission.name)) throw new Error("Unknown permission");
                        grants.push(grant);
                    },
                },
                close: async () => closed++,
            };
        },
        { List: async () => (launched ? [page] : []) }
    );
    const http = {
        get(url, onResponse) {
            const handlers = {};
            const res = { on: (event, fn) => ((handlers[event] = fn), res) };
            setImmediate(() => {
                onResponse(res);
                handlers.data(JSON.stringify({ webSocketDebuggerUrl: browserUrl }));
                handlers.end();
            });
            return { on: () => {} };
        },
    };
    const { attachToTarget } = loadCommonJs("src/modules/game/gameAttachment.js", {
        child_process: { spawn: () => ((launched = true), { on() {}, unref() {} }) },
        http,
        "chrome-remote-interface": cdp,
        "../config/configManager": {
            getCdpPort: () => 9999,
            getCheatConfig: () => ({ ingameUI }),
            getInjectorConfig: () => ({ target: "web", webUrl: page.url, browserPath: process.execPath, enableUI }),
            isLinux: () => false,
            getLinuxTimeout: () => 1000,
        },
        "../utils/logger": captureLogger(),
        "../utils/runtimePaths": { getRuntimePath: (name) => name },
    });
    return { attachToTarget, grants, closed: () => closed };
}

test("web mode lets the game's site reach this computer and keeps that connection open", async () => {
    // Chrome 142-144 know only local-network-access; a refused name doesn't stop the others.
    const { attachToTarget, grants, closed } = load({ refuse: ["loopback-network"] });
    assert.equal(await attachToTarget(), page.webSocketDebuggerUrl, "it still attaches to the game's page");
    assert.deepEqual(
        grants.map((grant) => [grant.permission.name, grant.setting, grant.origin]),
        [["local-network-access", "granted", "https://www.legendsofidleon.com"]]
    );
    assert.equal(closed(), 0, "closing it would drop the grant");
});

test("with the in-game menu or the web UI off, the game's site gets nothing", async () => {
    for (const off of [{ ingameUI: false }, { enableUI: false }]) {
        const { attachToTarget, grants } = load(off);
        assert.equal(await attachToTarget(), page.webSocketDebuggerUrl);
        assert.deepEqual(grants, [], JSON.stringify(off));
    }
});
