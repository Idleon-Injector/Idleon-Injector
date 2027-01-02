// Try again closes the old game before the new copy starts one (gameAttachment.js): only the game this injector started
// or attached to, by the port's own close request, and it counts as closed only once it's really gone.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { captureLogger, loadCommonJs } from "./known-bugs/index.mjs";

const WEB_URL = "https://www.legendsofidleon.com/ytGl5oc/";
const failure = (code) => Object.assign(new Error(code), { code });
const tab = (id, url = WEB_URL) => ({ id, type: "page", url, webSocketDebuggerUrl: `ws://tab/${id}` });

/**
 * gameAttachment.js with a game's port: `port.pages` are the pages it lists (null: the port refuses), `port.onClose`
 * runs when a page is asked to close. `port.child` is the program the injector launched.
 */
function setup(target) {
    const port = {
        resets: 0, // how many page lists fail first
        pages: null,
        asked: [],
        onClose() {},
        child: null,
        gameUrl: WEB_URL,
        browser: "ws://localhost/devtools/browser/ours",
    };
    const http = {
        get(url, onResponse) {
            if (port.fails) return { on: (event, fn) => setImmediate(fn) };
            const res = new EventEmitter();
            setImmediate(() => {
                onResponse(res);
                res.emit("data", JSON.stringify({ webSocketDebuggerUrl: port.browser }));
                res.emit("end");
            });
            return { on() {} };
        },
    };
    const spawn = () => {
        const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, unref() {}, kill() {} });
        child.stderr = new EventEmitter();
        port.child = child;
        if (port.fails) {
            setImmediate(() => child.emit("close"));
            return child;
        }
        port.pages = [...(port.pages ?? []), tab("game", target === "web" ? port.gameUrl : "file:///app.html")];
        setImmediate(() => {
            child.emit("spawn");
            child.stderr.emit("data", `DevTools listening on ${port.browser.replace("localhost", "127.0.0.1")}`);
        });
        return child;
    };
    const CDP = {
        async List() {
            if (!port.pages) throw failure("ECONNREFUSED");
            if (port.resets-- > 0) throw failure("ECONNRESET");
            return port.pages;
        },
        async Version() {
            if (!port.pages) throw failure("ECONNREFUSED");
            return { webSocketDebuggerUrl: port.browser };
        },
        async Close({ id }) {
            port.asked.push(id);
            port.onClose(id);
        },
    };
    const attachment = loadCommonJs("src/modules/game/gameAttachment.js", {
        os: { platform: () => "win32" },
        child_process: { spawn, execFile: (...args) => args.at(-1)(...(port.tasks ?? [new Error("no list")])) },
        http,
        "chrome-remote-interface": CDP,
        "../config/configManager": {
            getCdpPort: () => 9999,
            getCheatConfig: () => ({ ingameUI: false }),
            getInjectorConfig: () => ({
                target,
                webUrl: WEB_URL,
                browserPath: process.execPath,
                gameExePath: process.execPath,
            }),
            isLinux: () => !!port.timeout,
            getLinuxTimeout: () => port.timeout,
        },
        "../utils/logger": captureLogger(),
        "../utils/runtimePaths": { getRuntimePath: (name) => name },
    });
    return { port, ...attachment };
}

test("the Steam game counts as closed once its port is gone and its program has ended, not before", async () => {
    const { port, attachToTarget, gameIsOpen, closeGame } = setup("steam");
    await attachToTarget();
    assert.equal(await gameIsOpen(), true);
    port.onClose = () => {
        port.pages = []; // the window is gone, the program still ends
        setTimeout(() => (port.pages = null), 100);
        setTimeout(() => {
            port.ended = true;
            port.child.exitCode = 0;
        }, 500);
    };
    assert.equal(await closeGame(), true);
    assert.equal(port.ended, true);
    assert.deepEqual(port.asked, ["game"]);
});

test("a game that won't close is reported still open, and is never killed", async () => {
    const { port, attachToTarget, closeGame } = setup("steam");
    await attachToTarget();
    port.child.kill = () => assert.fail("killed");
    assert.equal(await closeGame(400), false);
    assert.deepEqual(port.asked, ["game"]);
});

test("a page list that fails while the game closes is asked for again", async () => {
    for (const target of ["steam", "web"]) {
        const { port, attachToTarget, closeGame } = setup(target);
        await attachToTarget();
        port.resets = 2;
        port.onClose = () => {
            port.pages = null;
            port.child.exitCode = 0;
        };
        assert.equal(await closeGame(), true, target);
        assert.deepEqual(port.asked, ["game"], target);
    }
});

test("on the web only the game's tab is closed: an older game and the browser stay", async () => {
    const { port, attachToTarget, gameIsOpen, closeGame } = setup("web");
    port.pages = [tab("mail", "https://example.com/"), tab("older")];
    assert.equal(await attachToTarget(), "ws://tab/game");
    port.onClose = (id) => (port.pages = port.pages.filter((page) => page.id !== id));
    assert.equal(await closeGame(), true);
    assert.deepEqual(port.asked, ["game"]);
    assert.equal(await gameIsOpen(), false);
    assert.equal(port.pages.length, 2);
});

test("a browser that ends with the game's tab is waited for, so the new one doesn't open in the old one", async () => {
    const { port, attachToTarget, closeGame } = setup("web");
    await attachToTarget();
    port.onClose = () => {
        port.pages = null;
        setTimeout(() => (port.child.exitCode = 0), 400);
    };
    assert.equal(await closeGame(), true);
    assert.equal(port.child.exitCode, 0);
});

test("a browser that hasn't ended is reported, one that stays open without a window is fine", async () => {
    const stuck = setup("web");
    await stuck.attachToTarget();
    stuck.port.onClose = () => (stuck.port.pages = null); // and its program goes on running
    assert.equal(await stuck.closeGame(), false);

    const windowless = setup("web");
    await windowless.attachToTarget();
    windowless.port.onClose = () => (windowless.port.pages = []);
    assert.equal(await windowless.closeGame(), true);
});

test("a browser that never showed the game is waited for too, once its window is gone", async () => {
    const { port, attachToTarget, closeGame } = setup("web");
    port.gameUrl = "https://example.com/";
    port.timeout = 300;
    await assert.rejects(attachToTarget(), /Timeout waiting for Idleon page/);
    port.pages = [];
    setTimeout(() => {
        port.pages = null;
        port.child.exitCode = 0;
    }, 400);
    assert.equal(await closeGame(), true);
    assert.equal(port.child.exitCode, 0);
});

test("at the Steam game's port only the game's own window is closed", async () => {
    const { port, attachToTarget, closeGame } = setup("steam");
    port.pages = [tab("someone else's", "https://example.com/")];
    await attachToTarget();
    await closeGame(400);
    assert.deepEqual(port.asked, ["game"]);
});

test("another program that takes the port after the game closed is left alone", async () => {
    const { port, attachToTarget, gameIsOpen, closeGame } = setup("steam");
    await attachToTarget();
    port.child.exitCode = 0;
    port.pages = [tab("someone else's")];
    port.browser = "ws://localhost/devtools/browser/other";
    assert.equal(await gameIsOpen(), false);
    port.child.exitCode = null; // the game's own program still ends
    assert.equal(await closeGame(400), false);
    assert.deepEqual(port.asked, []);
});

test("a browser that opened without a game to connect to counts as open until its window is gone", async () => {
    const { port, attachToTarget, gameIsOpen, closeGame } = setup("web");
    port.pages = [tab("older", "https://example.com/")];
    port.gameUrl = "https://example.com/";
    port.timeout = 300;
    await assert.rejects(attachToTarget(), /Timeout waiting for Idleon page/);
    assert.equal(await gameIsOpen(), true);
    assert.equal(await closeGame(), false);
    port.child.exitCode = 0; // it handed its window to a browser that was open already
    assert.equal(await gameIsOpen(), true);
    assert.deepEqual(port.asked, [], "its tabs may be the player's: none is closed");
    port.pages = [tab("older", "https://example.com/")];
    assert.equal(await gameIsOpen(), false, "only the tab from before is left");
    assert.equal(await closeGame(), true);
});

test("a Steam game that answers only after the start gave up is left to the player", async () => {
    const { port, attachToTarget, gameIsOpen, closeGame } = setup("steam");
    port.fails = true;
    port.timeout = 300;
    await assert.rejects(attachToTarget(), /Timeout/);
    assert.equal(await gameIsOpen(), false);
    port.pages = [tab("late")];
    assert.equal(await gameIsOpen(), true);
    assert.equal(await closeGame(), false, "no second game starts beside it");
    assert.deepEqual(port.asked, [], "it may be another program: it isn't closed");
});

test("a start that never got to a game closes nothing, whatever answers at the port", async () => {
    const { port, gameIsOpen, closeGame } = setup("steam");
    port.pages = [tab("someone else's")];
    assert.equal(await gameIsOpen(), false);
    assert.equal(await closeGame(), true);
    assert.deepEqual(port.asked, []);
});

test("Steam counts as closed only when Windows' list of programs says so", async () => {
    const { port, isSteamClosed } = setup("steam");
    assert.equal(await isSteamClosed(), false, "no list: it can't be told");
    port.tasks = [null, '"steam.exe","26684","Console","1","180.784 K"\r\n'];
    assert.equal(await isSteamClosed(), false);
    port.tasks = [null, "INFO: No tasks are running which match the specified criteria.\r\n"];
    assert.equal(await isSteamClosed(), true);
});
