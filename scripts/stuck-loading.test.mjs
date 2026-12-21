// A start that sat at "Loading…" for good (2026-12-21): with a menu tab open in the game's browser, the injector
// connected to that tab instead of the game, so the game never got the cheats and nothing said why.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import http from "node:http";
import { createRequire } from "node:module";
import { test } from "node:test";
import { WebSocketServer } from "ws";
import { captureLogger, loadCommonJs, until } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);

/** A browser's debugging port listing a menu tab before the game, as Chrome lists its newest tab first. */
async function fakeBrowser(t) {
    const server = http.createServer((req, res) => {
        const page = (id, url) => ({ id, type: "page", url, webSocketDebuggerUrl: `${base}/devtools/page/${id}` });
        if (req.url === "/json/protocol")
            return res.end(JSON.stringify(require("chrome-remote-interface/lib/protocol.json")));
        res.end(
            JSON.stringify([
                page("menu", "http://localhost:8080/"),
                page("game", "https://www.legendsofidleon.com/ytGl5oc/"),
            ])
        );
    });
    const connected = [];
    new WebSocketServer({ server }).on("connection", (ws, req) => {
        connected.push(req.url);
        ws.on("message", (data) => ws.send(JSON.stringify({ id: JSON.parse(data).id, result: {} })));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const base = `ws://127.0.0.1:${port}`;
    t.after(() => {
        server.closeAllConnections();
        server.close();
    });
    return { port, connected, game: `${base}/devtools/page/game` };
}

function loadIntercept() {
    return loadCommonJs("src/modules/game/cheatInjection.js", {
        fs: { promises: { readFile: async () => "" } },
        "../utils/logger": captureLogger(),
    });
}

test("the injector connects to the game's tab, not the first tab the browser lists", async (t) => {
    const browser = await fakeBrowser(t);
    const client = await loadIntercept().setupIntercept(
        browser.game,
        { interceptPattern: "*N.js" },
        [],
        {},
        browser.port
    );
    await client.close();
    assert.deepEqual(browser.connected, ["/devtools/page/game"]);
});

test("the Steam game, the only page there, is still the one it connects to without an address", async (t) => {
    const browser = await fakeBrowser(t);
    const client = await loadIntercept().setupIntercept(undefined, { interceptPattern: "*N.js" }, [], {}, browser.port);
    await client.close();
    assert.deepEqual(browser.connected, ["/devtools/page/menu"], "the library's own pick: the first page");
});

/** main.js with a game page whose cheats are missing; returns its log and the page's events to fire. */
function startWithoutCheats(t) {
    const events = ["unhandledRejection", "uncaughtException"];
    const before = events.map((event) => process.listeners(event));
    t.after(() => {
        events.forEach((event, i) =>
            process.listeners(event).forEach((listener) => before[i].includes(listener) || process.off(event, listener))
        );
        process.exitCode = undefined; // the fatal error's, which would fail this file
    });
    const logger = captureLogger();
    const page = new EventEmitter();
    const client = Object.assign(new EventEmitter(), {
        Runtime: { evaluate: async () => ({ result: { value: false } }) },
        Page: {
            loadEventFired: (handler) => page.on("load", handler),
            frameNavigated: (handler) => page.on("navigated", handler),
            reload: async () => (page.reloaded = true),
        },
    });
    loadCommonJs("src/main.js", {
        "./modules/config/configManager": {
            loadConfiguration() {},
            getInjectorConfig: () => ({ enableUI: false, target: "steam" }),
            getStartupCheats: () => [],
            getCheatConfig: () => ({}),
            getDefaultConfig: () => ({}),
            getCdpPort: () => 32123,
            getWebPort: () => 8080,
        },
        "./modules/config/setupWizard": { runSetupWizard: async () => {} },
        "./modules/game/gameAttachment": { attachToTarget: async () => undefined },
        "./modules/game/cheatInjection": { setupIntercept: async () => client, createCheatContext: () => "window.x" },
        "./modules/server/webServer": { createWebServer: () => ({}), startServer: async () => {} },
        "./modules/server/apiRoutes": { setupApiRoutes() {} },
        "./modules/cli/cliInterface": { startCliInterface: async () => {} },
        "./modules/updateService": { createUpdater: () => ({ check: async () => null }) },
        "./modules/utils/logger": logger,
        // The fatal error waits for Enter; here nobody presses it.
        readline: { createInterface: () => ({ question() {}, close() {} }) },
    });
    const fatal = () => logger.lines.filter((line) => line.startsWith("error: Fatal error"));
    return { page, fatal, lines: logger.lines };
}

test("a start whose reloaded game has no cheats ends in an error instead of loading for good", async (t) => {
    const { page, fatal, lines } = startWithoutCheats(t);
    await until(() => page.reloaded, "the injector's reload");

    // The game's own first load, before the reload arrived: the cheats come with the reload, so it waits.
    page.emit("load");
    await until(() => lines.filter((line) => line.includes("Cheat context not found")).length === 1, "the first load");
    assert.deepEqual(fatal(), [], "the load before the reload doesn't end the start");

    page.emit("navigated", { frame: { id: "main" } });
    page.emit("navigated", { frame: { id: "ad", parentId: "main" } });
    page.emit("load");
    await until(() => fatal().length === 1, "a fatal error once the reloaded game loaded without cheats");
    assert.match(fatal()[0], /The game loaded without the cheats/);
});

test("a browser still open from an earlier start: the cheats go in the game this start opens, not an older one", async () => {
    const tab = (id, url) => ({ id, type: "page", url, webSocketDebuggerUrl: `ws://tab/${id}` });
    const oldGame = tab("old", "https://www.legendsofidleon.com/ytGl5oc/");
    const menu = tab("menu", "http://localhost:8080/");
    const newGame = tab("new", oldGame.url);
    // Before the launch, then twice after it: the new window's tab shows up a moment later, listed first.
    const lists = [
        [menu, oldGame],
        [menu, oldGame],
        [newGame, menu, oldGame],
    ];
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
        child_process: { spawn: () => ({ on() {}, unref() {} }) },
        http,
        "chrome-remote-interface": { List: async () => (lists.length > 1 ? lists.shift() : lists[0]) },
        "../config/configManager": {
            getCdpPort: () => 9999,
            getCheatConfig: () => ({ ingameUI: false }),
            getInjectorConfig: () => ({ target: "web", webUrl: oldGame.url, browserPath: process.execPath }),
            isLinux: () => false,
            getLinuxTimeout: () => 5000,
        },
        "../utils/logger": captureLogger(),
        "../utils/runtimePaths": { getRuntimePath: (name) => name },
    });
    assert.equal(await attachToTarget(), newGame.webSocketDebuggerUrl);
});
