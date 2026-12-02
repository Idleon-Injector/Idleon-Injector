// The web server answers only this computer's own pages and programs, and opening a link runs no shell.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import net from "node:net";
import vm from "node:vm";
import { after, before, test } from "node:test";

const require = createRequire(import.meta.url);
const childProcess = require("child_process");

// Stand-ins before the server modules load, so no test opens a browser or runs a command.
const ran = [];
childProcess.exec = (command, callback) => {
    ran.push({ shell: command });
    callback?.(null);
};
childProcess.execFile = (file, args, options, callback) => {
    ran.push({ file, args });
    (callback ?? options)?.(null);
};

const WebSocket = require("ws");
const { createWebServer, startServer } = require("../src/modules/server/webServer");
const { gameKey } = require("../src/modules/server/wsServer");
const { setupApiRoutes } = require("../src/modules/server/apiRoutes");

let server;
let port;

before(async () => {
    const router = createWebServer({ enableUI: true });
    router.post("/api/echo", async (req, res) => res.json(await req.json()));
    const runtime = { evaluate: async () => ({ result: { value: {} } }) };
    server = await startServer(router, 0, { runtime, context: "ctx" });
    port = server.address().port;
});

after(() => new Promise((resolve) => server.close(resolve)));

/** Send a raw HTTP request (fetch can't set Host or Origin) and return the status code. */
function send(path, { method = "GET", headers = {}, body = "", port: to = port, address = "127.0.0.1" } = {}) {
    const lines = [`${method} ${path} HTTP/1.1`, "Connection: close"];
    const all = { Host: `localhost:${to}`, ...headers };
    if (body) all["Content-Length"] = Buffer.byteLength(body);
    for (const [name, value] of Object.entries(all)) if (value !== null) lines.push(`${name}: ${value}`);
    return new Promise((resolve, reject) => {
        const socket = net.connect(to, address, () => socket.write(`${lines.join("\r\n")}\r\n\r\n${body}`));
        let answer = "";
        socket.on("data", (chunk) => (answer += chunk));
        socket.on("end", () => resolve(Number(answer.split(" ")[1])));
        socket.on("error", reject);
    });
}

const json = (headers = {}) => ({
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: '{"a":1}',
});

test("the server listens on this computer only", () => {
    assert.equal(server.address().address, "127.0.0.1");
});

// Whether this computer has an IPv6 loopback at all (some Linux machines turn IPv6 off).
const ipv6 = await new Promise((resolve) => {
    const probe = net.createServer().once("error", () => resolve(false));
    probe.listen(0, "::1", () => probe.close(() => resolve(true)));
});
const noIpv6 = ipv6 ? false : "this computer has no IPv6 loopback (::1)";

test("over ::1 the server answers with the same checks as over 127.0.0.1", { skip: noIpv6 }, async () => {
    assert.equal(await send("/", { address: "::1" }), 200, "the menu page over ::1");
    assert.equal(await send("/api/echo", { ...json({ Origin: `http://localhost:${port}` }), address: "::1" }), 200);
    assert.equal(await send("/api/echo", { ...json({ Origin: "https://evil.example" }), address: "::1" }), 403);
    assert.equal(await send("/", { address: "::1", headers: { Host: `evil.example:${port}` } }), 403);
});

test("closing the server stops ::1 at once and waits for its connections", { skip: noIpv6 }, async () => {
    const router = createWebServer({ enableUI: true });
    let arrived;
    const inFlight = new Promise((resolve) => (arrived = resolve));
    router.get("/api/slow", () => arrived()); // never answers
    const closing = await startServer(router, 0);
    const to = closing.address().port;
    const open = net.connect(to, "::1", () => open.write(`GET /api/slow HTTP/1.1\r\nHost: localhost:${to}\r\n\r\n`));
    await inFlight;
    let closed = false;
    const done = new Promise((resolve) => closing.close(() => resolve((closed = true))));
    const refused = await new Promise((resolve) =>
        net
            .connect(to, "::1", function () {
                this.destroy();
                resolve(false);
            })
            .on("error", () => resolve(true))
    );
    assert.equal(refused, true, "no new ::1 connection once closing");
    assert.equal(closed, false, "the callback waits for the open ::1 connection");
    open.destroy();
    await done;
});

test("a taken ::1 address doesn't stop the server; it answers on 127.0.0.1", { skip: noIpv6 }, async () => {
    const blocker = net.createServer();
    await new Promise((resolve) => blocker.listen(0, "::1", resolve));
    const taken = blocker.address().port;
    try {
        const v4 = await startServer(createWebServer({ enableUI: true }), taken);
        try {
            assert.equal(await send("/", { port: taken }), 200);
        } finally {
            await new Promise((resolve) => v4.close(resolve));
        }
    } finally {
        await new Promise((resolve) => blocker.close(resolve));
    }
});

test("the network setting opens the server to other devices, still behind the same checks", async () => {
    const lan = await startServer(createWebServer({ enableUI: true }), 0, null, { lan: true });
    try {
        assert.notEqual(lan.address().address, "127.0.0.1");
        const lanPort = lan.address().port;
        const status = await send("/", { port: lanPort, headers: { Host: `192.168.1.20:${lanPort}` } });
        assert.equal(status, 200, "a phone opening the PC's address");
        if (ipv6) assert.equal(await send("/", { port: lanPort, address: "::1" }), 200, "localhost over ::1");
    } finally {
        await new Promise((resolve) => lan.close(resolve));
    }
});

test("the UI's own page and its saves still work", async () => {
    assert.equal(await send("/"), 200);
    assert.equal(await send("/api/echo", json({ Origin: `http://localhost:${port}` })), 200);
    assert.equal(await send("/api/echo", json({ Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}` })), 200);
    assert.equal(await send("/api/echo", json({ "Content-Type": "application/json; charset=utf-8" })), 200);
    // A program on this computer (curl, a script) sends no Origin.
    assert.equal(await send("/api/echo", json()), 200);
});

test("a site's name pointing at this computer is refused (DNS rebinding)", async () => {
    assert.equal(await send("/", { headers: { Host: `evil.example:${port}` } }), 403);
    assert.equal(await send("/api/echo", json({ Host: `evil.example:${port}` })), 403);
    assert.equal(await send("/", { headers: { Host: "localhost:1" } }), 403);
    assert.equal(await send("/", { headers: { Host: null } }), 400);
});

test("a request from another site is refused", async () => {
    for (const Origin of ["https://evil.example", "null", `http://localhost:${port + 1}`, "file://"]) {
        assert.equal(await send("/api/echo", json({ Origin })), 403, Origin);
    }
});

test("another site's page can't load an address here as a picture or script (no Origin, but Sec-Fetch-Site)", async () => {
    for (const site of ["cross-site", "same-site"]) {
        const headers = { "Sec-Fetch-Site": site, "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "image" };
        assert.equal(await send("/api/cheats", { headers }), 403, site);
        assert.equal(await send("/", { headers }), 403, `${site} picture of the menu page`);
        const frame = { "Sec-Fetch-Site": site, "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "iframe" };
        assert.equal(await send("/api/cheats", { headers: frame }), 403, `${site} frame of an API address`);
    }
});

test("the menu's own requests, a typed address and the game's menu frame still work", async () => {
    const own = { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", Origin: `http://localhost:${port}` };
    assert.equal(await send("/api/echo", json(own)), 200);
    assert.equal(await send("/", { headers: { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Dest": "script" } }), 200);
    const typed = { "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document" };
    assert.equal(await send("/", { headers: typed }), 200);
    // The game's page (file:// on Steam, the game's site on the web) opens the menu in a frame.
    const frame = { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "iframe" };
    assert.equal(await send("/", { headers: frame }), 200);
});

test("a write that isn't JSON is refused, so a plain form or text post can't reach the API", async () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", null]) {
        const status = await send("/api/echo", { method: "POST", headers: { "Content-Type": type }, body: '{"a":1}' });
        assert.equal(status, 415, String(type));
    }
});

test("static files stay inside the UI folder", async () => {
    for (const path of [
        "/../../../package.json",
        "/..%2f..%2f..%2fpackage.json",
        "/%2e%2e/%2e%2e/%2e%2e/package.json",
        "/..\\..\\..\\package.json",
        "/..%5c..%5c..%5cpackage.json",
        "/C:/Windows/win.ini",
    ]) {
        assert.equal(await send(path), 404, path);
    }
});

/** Open a WebSocket with this Origin; resolves true when it connects. */
function wsOpens(origin, { host = `localhost:${port}`, path = "/" } = {}) {
    return new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { origin, headers: { Host: host } });
        ws.on("open", () => {
            ws.close();
            resolve(true);
        });
        ws.on("error", () => resolve(false));
    });
}

test("the WebSocket takes the UI and the game, and nothing else", async () => {
    assert.equal(await wsOpens(`http://localhost:${port}`), true, "the UI");
    // The game's page connects with the key injected with the cheats (Steam's page is file://, sent as Origin null).
    assert.equal(await wsOpens("null", { path: `/?key=${gameKey}` }), true, "the Steam game's page");
    assert.equal(await wsOpens("https://www.legendsofidleon.com", { path: `/?key=${gameKey}` }), true, "the web game");
    assert.equal(await wsOpens("null"), false, "a sandboxed page without the key");
    assert.equal(await wsOpens("null", { path: "/?key=guess" }), false, "a wrong key");
    assert.equal(await wsOpens(undefined), true, "a program on this computer");
    assert.equal(await wsOpens("https://evil.example"), false, "another site");
    assert.equal(await wsOpens(`http://localhost:${port}`, { host: `evil.example:${port}` }), false, "DNS rebinding");
});

// CodeRabbit on #350: a request target the URL parser can't read is refused, not a crash of the injector.
test("a WebSocket upgrade with an unreadable target is refused and the server keeps running", async () => {
    const answer = await new Promise((resolve) => {
        const socket = net.connect(port, "127.0.0.1", () =>
            socket.write(
                "GET //[ HTTP/1.1\r\nHost: localhost:" +
                    port +
                    "\r\nOrigin: https://evil.example\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n" +
                    "Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n"
            )
        );
        socket.on("data", (data) => resolve(String(data).split("\r\n")[0]) || socket.destroy());
        socket.on("error", () => resolve("error"));
    });
    assert.match(answer, / 401 /);
    assert.equal(await wsOpens(`http://localhost:${port}`), true, "still running");
});

test("opening a link runs no shell and opens only web links", async () => {
    const router = new (require("../src/modules/server/tinyRouter"))();
    setupApiRoutes(router, "ctx", Object.assign(new EventEmitter(), { Runtime: {} }), {});
    const openUrl = router.routes.POST.get("/api/open-url");
    const call = (url) =>
        new Promise((resolve) => {
            const res = {
                status: (code) => ((res.code = code), res),
                json: (body) => resolve({ code: res.code ?? 200, body }),
            };
            openUrl({ json: async () => ({ url }) }, res);
        });

    ran.length = 0;
    const link = 'https://example.com/a?b=1&c="x" & calc';
    assert.equal((await call(link)).code, 200);
    assert.equal(ran.length, 1);
    assert.equal(ran[0].shell, undefined, "no shell command");
    assert.equal(ran[0].args.at(-1), new URL(link).href, "the link is one argument");

    ran.length = 0;
    for (const url of [
        "file:///C:/Windows/System32/calc.exe",
        "C:\\Windows\\System32\\calc.exe",
        "javascript:alert(1)",
        "not a url",
    ]) {
        assert.equal((await call(url)).code, 400, url);
    }
    assert.deepEqual(ran, [], "nothing ran for a link that isn't a web page");
});

test("the game gets the WebSocket key with the cheats", async () => {
    const { captureLogger, loadCommonJs } = await import("./known-bugs/index.mjs");
    const evaluated = [];
    let onScriptPaused;
    const domain = (methods = {}) => new Proxy(methods, { get: (target, name) => target[name] ?? (async () => {}) });
    const client = {
        DOM: domain(),
        Page: domain(),
        Network: domain(),
        Runtime: domain({ consoleAPICalled() {}, evaluate: async ({ expression }) => evaluated.push(expression) }),
        Fetch: domain({
            requestPaused: (handler) => (onScriptPaused = handler),
            getResponseBody: async () => ({ body: "game.ApplicationMain = {};", base64Encoded: false }),
        }),
    };
    const { setupIntercept } = loadCommonJs("src/modules/game/cheatInjection.js", {
        "chrome-remote-interface": async () => client,
        // The injected script's last line hands back what the game received.
        fs: { promises: { readFile: async () => "webKey" } },
        "../utils/logger": captureLogger(),
    });
    const injectorConfig = { injreg: "\\w+\\.ApplicationMain\\s*?=", webPort: 8080 };
    await setupIntercept("fixture-hook", injectorConfig, [], {}, 0);
    await onScriptPaused({ requestId: "1", request: { url: "N.js" }, responseStatusCode: 200 });
    assert.equal(vm.runInNewContext(evaluated.at(-1)), gameKey);
});

test("a settings save can't change every object in the injector", () => {
    const { deepMerge } = require("../src/modules/utils/objectUtils");
    deepMerge({ a: {} }, JSON.parse('{ "__proto__": { "polluted": 1 }, "a": { "__proto__": { "polluted": 2 } } }'));
    assert.equal({}.polluted, undefined);
});
