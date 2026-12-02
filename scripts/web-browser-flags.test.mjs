// Web mode starts the browser with its debugging port open only to the DevTools page that port serves, not to every site.
import assert from "node:assert/strict";
import { test } from "node:test";
import { captureLogger, loadCommonJs } from "./known-bugs/index.mjs";

test("web mode allows only the debugging port's own DevTools page, not every origin", async () => {
    const page = { type: "page", url: "https://www.legendsofidleon.com/ytGl5oc/", webSocketDebuggerUrl: "ws://page" };
    let launched;
    const http = {
        get(url, onResponse) {
            const handlers = {};
            const res = { on: (event, fn) => ((handlers[event] = fn), res) };
            setImmediate(() => {
                onResponse(res);
                handlers.data(JSON.stringify({ webSocketDebuggerUrl: "ws://browser" }));
                handlers.end();
            });
            return { on: () => {} };
        },
    };
    const { attachToTarget } = loadCommonJs("src/modules/game/gameAttachment.js", {
        child_process: { spawn: (file, args) => ((launched = args), { unref() {} }) },
        http,
        "chrome-remote-interface": { List: async () => [page] },
        "../config/configManager": {
            getCdpPort: () => 9999,
            getCheatConfig: () => ({ ingameUI: false }),
            getInjectorConfig: () => ({ target: "web", webUrl: page.url, browserPath: process.execPath }),
            isLinux: () => false,
            getLinuxTimeout: () => 1000,
        },
        "../utils/logger": captureLogger(),
        "../utils/runtimePaths": { getRuntimePath: (name) => name },
    });

    assert.equal(await attachToTarget(), page.webSocketDebuggerUrl);
    const allowed = launched.filter((arg) => arg.startsWith("--remote-allow-origins="));
    assert.deepEqual(allowed, ["--remote-allow-origins=http://localhost:9999"]);
});
