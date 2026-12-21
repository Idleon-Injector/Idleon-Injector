// Web mode starts the browser with its debugging port open only to the DevTools page that port serves, not to every site.
import assert from "node:assert/strict";
import os from "node:os";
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
        child_process: { spawn: (file, args) => ((launched = args), { on() {}, unref() {} }) },
        http,
        "chrome-remote-interface": { List: async () => (launched ? [page] : []) },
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

// Startup problems people hit (Discord, 2026-12-15): each one is a readable error naming the browser, not a crash.
function loadWeb({ browserPath = process.execPath, spawn, answer = {}, platform = os.platform(), parts = [] } = {}) {
    const logger = captureLogger();
    const http = {
        get(url, onResponse) {
            const handlers = {};
            const res = { on: (event, fn) => ((handlers[event] = fn), res) };
            setImmediate(() => {
                onResponse(res);
                handlers.data(JSON.stringify(answer));
                handlers.end();
            });
            return { on: () => {} };
        },
    };
    const { attachToTarget } = loadCommonJs("src/modules/game/gameAttachment.js", {
        os: { ...os, platform: () => platform },
        child_process: { spawn },
        http,
        "chrome-remote-interface": { List: async () => [] },
        "../config/configManager": {
            getCdpPort: () => 9999,
            getCheatConfig: () => ({ ingameUI: false }),
            getInjectorConfig: () => ({
                target: "web",
                webUrl: "https://www.legendsofidleon.com/ytGl5oc/",
                browserPath,
            }),
            isLinux: () => true,
            getLinuxTimeout: () => 50,
        },
        "../utils/logger": logger,
        "../utils/runtimePaths": { getRuntimePath: (name) => name },
        "../cli/board": { part: (i, st, { word } = {}) => parts.push(`${i} ${st} ${word}`) },
    });
    return { attachToTarget, lines: logger.lines };
}

const quietChild = () => ({ on() {}, unref() {} });

test("the log names the browser it starts", async () => {
    const { attachToTarget, lines } = loadWeb({ spawn: quietChild });
    await attachToTarget().catch(() => {});
    assert.ok(lines.includes(`info: Launching browser: ${process.execPath}`));
});

test("a Windows path whose backslashes were lost says to write it with /", async () => {
    const { attachToTarget } = loadWeb({ browserPath: "C:UsersLumiAppDataLocalchrome.exe", spawn: quietChild });
    await assert.rejects(
        attachToTarget(),
        /does not exist: C:UsersLumiAppDataLocalchrome\.exe\. Write the path with \/ instead of \\/
    );
    const plain = loadWeb({ browserPath: "C:/nowhere/chrome.exe", spawn: quietChild });
    await assert.rejects(plain.attachToTarget(), (error) => !error.message.includes("instead of"));
});

test("a browser that can't start is an error naming it, not a crash", async () => {
    const spawn = () => {
        const handlers = {};
        setImmediate(() => handlers.error(Object.assign(new Error("spawn EACCES"), { code: "EACCES" })));
        return { on: (event, fn) => (handlers[event] = fn), unref() {} };
    };
    for (const [platform, advice] of [
        ["win32", "Windows didn't allow it"],
        ["linux", "It isn't allowed to run"],
    ]) {
        const parts = [];
        const { attachToTarget } = loadWeb({ spawn, platform, parts });
        await assert.rejects(
            attachToTarget(),
            new RegExp(`Couldn't start the browser at .*: spawn EACCES\\. ${advice}`)
        );
        assert.deepEqual(parts, [], "the board's Browser part never says Opened, so the stop marks it, not Game");
    }
});

test("the board says Opened once the browser's process runs", async () => {
    const spawn = () => {
        const handlers = {};
        setImmediate(() => handlers.spawn());
        return { on: (event, fn) => (handlers[event] = fn), unref() {} };
    };
    const parts = [];
    const { attachToTarget } = loadWeb({ spawn, parts });
    await attachToTarget().catch(() => {});
    assert.deepEqual(parts, ["0 done Opened"]);
});

test("a browser that never answers says so and what to change", async () => {
    const { attachToTarget } = loadWeb({ spawn: quietChild });
    await assert.rejects(
        attachToTarget(),
        /started but didn't let the injector connect within 0\.05 seconds\. Set browserPath/
    );
});
