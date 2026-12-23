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
    const closed = [];
    const sockets = new WebSocketServer({ server }).on("connection", (ws, req) => {
        connected.push(req.url);
        ws.on("close", () => closed.push(req.url));
        ws.on("message", (data) => ws.send(JSON.stringify({ id: JSON.parse(data).id, result: {} })));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const base = `ws://127.0.0.1:${port}`;
    t.after(() => {
        sockets.clients.forEach((ws) => ws.terminate());
        server.closeAllConnections();
        server.close();
    });
    return { port, connected, closed, game: `${base}/devtools/page/game` };
}

function loadIntercept(readFile = async () => "") {
    return loadCommonJs("src/modules/game/cheatInjection.js", {
        fs: { promises: { readFile } },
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

test("a setup that fails after connecting lets go of the game, so Try again's copy is the only one on it", async (t) => {
    const browser = await fakeBrowser(t);
    const { setupIntercept } = loadIntercept(async () => {
        throw new Error("cheats.js can't be read");
    });
    await assert.rejects(setupIntercept(browser.game, {}, [], {}, browser.port), /can't be read/);
    await until(() => browser.closed.length === 1, "the connection to close");
    assert.deepEqual(browser.connected, ["/devtools/page/game"]);
});

/** main.js with a game page whose cheats are missing until `page.cheats` is set; returns its log, the page's events to
 * fire, the console board's stop screen and the parts it settled. `enableUI` and `mocks` change what main.js gets. */
function startWithoutCheats(t, { enableUI = false, mocks = {} } = {}) {
    const events = ["unhandledRejection", "uncaughtException"];
    const before = events.map((event) => process.listeners(event));
    t.after(() => {
        events.forEach((event, i) =>
            process.listeners(event).forEach((listener) => before[i].includes(listener) || process.off(event, listener))
        );
        process.exitCode = undefined; // the fatal error's, which would fail this file
    });
    const logger = captureLogger();
    const screen = { shown: 0, resumed: false, closedWithGame: false, parts: [] };
    const page = new EventEmitter();
    const client = Object.assign(new EventEmitter(), {
        Runtime: {
            evaluate: async ({ expression }) => ({
                result: { value: expression.startsWith("!!") ? !!page.cheats : { message: "ok", hookFailures: [] } },
            }),
        },
        Page: {
            loadEventFired: (handler) => page.on("load", handler),
            frameNavigated: (handler) => page.on("navigated", handler),
            reload: async () => (page.reloaded = true),
        },
    });
    loadCommonJs("src/main.js", {
        "./modules/config/configManager": {
            loadConfiguration() {},
            getInjectorConfig: () => ({ enableUI, target: "steam" }),
            getStartupCheats: () => [],
            getCheatConfig: () => ({}),
            getDefaultConfig: () => ({}),
            getCdpPort: () => 32123,
            getWebPort: () => 8080,
        },
        "./modules/config/setupWizard": { runSetupWizard: async () => {} },
        "./modules/game/gameAttachment": { attachToTarget: async () => undefined },
        "./modules/game/cheatInjection": { setupIntercept: async () => client, createCheatContext: () => "window.x" },
        "./modules/game/crashRescue": { watchForCrash: async () => {} },
        "./modules/server/webServer": { createWebServer: () => ({}), startServer: async () => {} },
        "./modules/server/apiRoutes": { setupApiRoutes() {} },
        "./modules/cli/cliInterface": { startCliInterface: async () => {} },
        "./modules/shutdown": { closeWithGame: () => (screen.closedWithGame = true), exitAfterWrites: async () => {} },
        "./modules/updateService": { createUpdater: () => ({ check: async () => null }) },
        "./modules/utils/logger": logger,
        "./modules/cli/board": {
            start() {},
            platform() {},
            setUpdate() {},
            part: (i, st) => screen.parts.push(`${i} ${st}`),
            ready() {},
            print() {},
            // The stop screen waits for Enter (Try again) or Esc (Close); here nobody presses either.
            stop: () => (screen.shown++, new Promise(() => {})),
            resume: () => (screen.resumed = true),
        },
        ...mocks,
    });
    const fatal = () => logger.lines.filter((line) => line.startsWith("error: Fatal error"));
    return { page, client, fatal, lines: logger.lines, screen };
}

test("a start whose reloaded game has no cheats ends in an error instead of loading for good", async (t) => {
    const { page, client, fatal, lines, screen } = startWithoutCheats(t);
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

    // The stop screen says to close the game, then try again: closing it leaves the screen waiting for Enter.
    client.emit("disconnect");
    assert.equal(screen.closedWithGame, false);
});

test("a later load that gets the cheats takes back the fatal error: no exit on the next key, no failed exit code", async (t) => {
    const { page, fatal, lines, screen } = startWithoutCheats(t);
    await until(() => page.reloaded, "the injector's reload");
    page.emit("navigated", { frame: { id: "main" } });
    page.emit("load");
    await until(() => fatal().length === 1, "the fatal error");
    assert.equal(process.exitCode, 1);

    page.cheats = true; // the player reloads, and this time the cheats are in
    page.emit("navigated", { frame: { id: "main" } });
    page.emit("load");
    await until(() => lines.some((line) => line.includes("Cheats ready!")), "the cheats");
    assert.equal(screen.shown, 1);
    assert.equal(screen.resumed, true, "the stop screen, whose Esc would exit, is gone");
    assert.equal(process.exitCode, undefined);
});

/** gameAttachment.js on the web with a debugging port that lists `list()`, and the browsers it launched. */
function loadWebAttach(list) {
    const launched = [];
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
        child_process: { spawn: () => (launched.push("browser"), { on() {}, unref() {} }) },
        http,
        "chrome-remote-interface": { List: async () => list() },
        "../config/configManager": {
            getCdpPort: () => 9999,
            getCheatConfig: () => ({ ingameUI: false }),
            getInjectorConfig: () => ({
                target: "web",
                webUrl: "https://www.legendsofidleon.com/ytGl5oc/",
                browserPath: process.execPath,
            }),
            isLinux: () => false,
            getLinuxTimeout: () => 5000,
        },
        "../utils/logger": captureLogger(),
        "../utils/runtimePaths": { getRuntimePath: (name) => name },
    });
    return { attachToTarget, launched };
}

const failure = (code) => Object.assign(new Error(code), { code });

test("no browser open yet (the port refuses): the start launches one and takes its game", async () => {
    const game = {
        id: "new",
        type: "page",
        url: "https://www.legendsofidleon.com/ytGl5oc/",
        webSocketDebuggerUrl: "ws://tab/new",
    };
    let calls = 0;
    const { attachToTarget, launched } = loadWebAttach(async () => {
        if (calls++ === 0) throw failure("ECONNREFUSED");
        return [game];
    });
    assert.equal(await attachToTarget(), game.webSocketDebuggerUrl);
    assert.deepEqual(launched, ["browser"]);
});

test("a browser whose tab list fails for another reason: the start fails before launching, old game tabs aren't taken", async () => {
    const { attachToTarget, launched } = loadWebAttach(async () => {
        throw failure("ECONNRESET");
    });
    await assert.rejects(attachToTarget(), /ECONNRESET/);
    assert.deepEqual(launched, []);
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
    const { attachToTarget } = loadWebAttach(async () => (lists.length > 1 ? lists.shift() : lists[0]));
    assert.equal(await attachToTarget(), newGame.webSocketDebuggerUrl);
});

test("a page load that comes while the menu still starts waits to hear if it did, before the board says so", async (t) => {
    let failMenu;
    const startServer = () => new Promise((_, reject) => (failMenu = () => reject(new Error("no port"))));
    const { page, screen } = startWithoutCheats(t, {
        enableUI: true,
        mocks: { "./modules/server/webServer": { createWebServer: () => ({}), startServer } },
    });
    await until(() => page.reloaded, "the injector's reload");
    page.cheats = true;
    page.emit("load");
    await until(() => failMenu, "the menu to start");
    page.emit("load");
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(!screen.parts.some((part) => part.startsWith("3")), "the second load says nothing about the menu yet");
    failMenu();
    await until(() => screen.parts.some((part) => part.startsWith("3")), "the menu's part");
    assert.deepEqual(
        screen.parts.filter((part) => part.startsWith("3")),
        ["3 fail"]
    );
});

test("every load that got the cheats sends what is on to the console, with the menu off too", async (t) => {
    const calls = [];
    const { page, screen } = startWithoutCheats(t, {
        mocks: {
            "./modules/server/wsServer": {
                connectGame: () => calls.push("game"),
                broadcastCheatStates: async () => calls.push("states"),
            },
        },
    });
    await until(() => page.reloaded, "the injector's reload");
    page.emit("load");
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, [], "a load without the cheats has nothing to tell");
    page.cheats = true;
    page.emit("load");
    await until(() => screen.parts.includes("3 off"), "the menu's part");
    page.emit("load"); // the game reloaded: the startup cheats are on again
    await until(() => calls.length === 4, "the second load's states");
    assert.deepEqual(calls, ["game", "states", "game", "states"]);
});

test("Try again keeps the game connected until the save copy being taken is stored, and waits for a settings save", async (t) => {
    const order = [];
    const step = (name) => async () => {
        await new Promise((resolve) => setImmediate(resolve));
        order.push(name);
    };
    const { page, client } = startWithoutCheats(t, {
        enableUI: true,
        mocks: {
            child_process: { spawn: () => (order.push("new copy"), new EventEmitter()) },
            "./modules/game/gameAttachment": { attachToTarget: async () => undefined, releaseMenuFrame() {} },
            "./modules/server/webServer": { createWebServer: () => ({}), startServer: async () => {} },
            "./modules/server/apiRoutes": { setupApiRoutes: () => step("save copy stored") },
            "./modules/shutdown": {
                closeWithGame() {},
                exitAfterWrites: async () => {},
                settle: step("settings saved"),
            },
            "./modules/cli/board": {
                start() {},
                platform() {},
                part() {},
                handoff() {},
                stop: async () => "retry",
            },
        },
    });
    client.close = step("game let go");
    await until(() => page.reloaded, "the injector's reload");
    page.emit("navigated", { frame: { id: "main" } });
    page.emit("load"); // no cheats: the stop screen, where the player picks Try again
    await until(() => order.includes("new copy"), "the new copy");
    assert.deepEqual(order, ["save copy stored", "game let go", "settings saved", "new copy"]);
});
