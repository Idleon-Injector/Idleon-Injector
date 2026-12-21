// The Steam game's own output: the injector never reads the game's stdout, so it must not pipe it. A pipe nobody reads
// fills up, and then the game's main process blocks on its next log line and stops answering: the window's X did
// nothing until the injector was closed (seen on the Steam client, 2026-12-02). stderr stays piped and read.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { captureLogger, loadCommonJs } from "./known-bugs/index.mjs";

const devtools = "ws://127.0.0.1:32123/devtools/browser/test";

/** gameAttachment.js on a pretend platform, with a spawn that records its options and a game that says where DevTools is. */
function load(platform) {
    const spawned = [];
    const spawn = (name, args, options) => {
        const child = new EventEmitter();
        child.stderr = new EventEmitter();
        child.unref = () => {};
        spawned.push({ name, options });
        setImmediate(() => child.stderr.emit("data", Buffer.from(`DevTools listening on ${devtools}\n`)));
        return child;
    };
    const http = {
        get(url, onResponse) {
            const handlers = {};
            const res = { on: (event, fn) => ((handlers[event] = fn), res) };
            setImmediate(() => {
                onResponse(res);
                handlers.data(JSON.stringify({ webSocketDebuggerUrl: devtools }));
                handlers.end();
            });
            return { on: () => {} };
        },
    };
    const { attachToTarget } = loadCommonJs("src/modules/game/gameAttachment.js", {
        child_process: { spawn },
        http,
        os: { platform: () => platform },
        fs: { existsSync: () => true, promises: { access: async () => {} } },
        "../config/configManager": {
            getCdpPort: () => 32123,
            getCheatConfig: () => ({ ingameUI: true }),
            getInjectorConfig: () => ({ target: "steam", gameExePath: "C:/Steam/LegendsOfIdleon.exe" }),
            isLinux: () => platform === "linux",
            getLinuxTimeout: () => 1000,
        },
        "../utils/logger": captureLogger(),
        "../utils/runtimePaths": { getRuntimePath: (name) => name },
    });
    return { attachToTarget, spawned };
}

for (const platform of ["win32", "linux"]) {
    test(`${platform}: the game (or Steam) is started with stdout not piped and stderr read`, async () => {
        const { attachToTarget, spawned } = load(platform);
        assert.equal(await attachToTarget(), undefined, "Steam connects to the game's only page, not the browser");
        assert.equal(spawned.length, 1);
        assert.deepEqual(spawned[0].options.stdio, ["ignore", "ignore", "pipe"]);
    });
}
