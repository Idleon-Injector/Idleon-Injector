// A browser keeps the menu's files between opens (a phone asked for 300 of them each time), and never an old one after
// an update or an edit; a menu that stayed open meanwhile gets no newer file, and loads again. A phone gets text compressed; this computer gets it as it is.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { importRepo } from "./known-bugs/index.mjs";
import { gunzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const fs = require("fs").promises;
const { createWebServer, startServer } = require("../src/modules/server/webServer");
const { sendText } = require("../src/modules/server/compress");
const ui = fileURLToPath(new URL("../src/ui/", import.meta.url));

let server;
let phone = false;
before(async () => {
    const router = createWebServer({ enableUI: true });
    router.get("/api/list", (req, res) => res.json({ names: Array(500).fill("Bubble") }));
    server = await startServer(router, 0);
    server.prependListener("connection", (socket) => {
        if (phone) Object.defineProperty(socket, "remoteAddress", { value: "192.168.1.20" });
    });
});
beforeEach(() => (phone = false));
after(() => new Promise((resolve) => server.close(resolve)));

const get = (path, headers = {}) =>
    new Promise((resolve, reject) => {
        const { port } = server.address();
        http.get({ port, host: "127.0.0.1", path, agent: false, headers }, async (res) => {
            const chunks = [];
            for await (const chunk of res) chunks.push(chunk);
            resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) });
        }).on("error", reject);
    });
const KEPT = "private, max-age=31536000, immutable";
const openMenu = async () => {
    const page = await get("/");
    assert.equal(page.headers["cache-control"], "no-store", "the page itself is asked for at every open");
    const versions = new Set(page.body.toString().match(/\/v-\w+\//g));
    assert.equal(versions.size, 1, "one version for all its files");
    return [...versions][0];
};

test("the menu page names its files by version, and only those addresses are kept", async () => {
    const at = await openMenu();
    const page = (await get("/")).body.toString();
    assert.deepEqual(page.match(/["']\/(?!v-)[^"']*["']/g), null, "no file without its version");
    for (const file of ["components/App.js", "entry/style.css", "assets/fonts/geist/geist-latin-ext.woff2"]) {
        const kept = await get(at + file);
        assert.equal(kept.status, 200, file);
        assert.equal(kept.headers["cache-control"], KEPT, file);
    }
    const off = await get(`${at}components/App.js`, { "Cache-Control": "no-cache" });
    assert.equal(off.headers["cache-control"], "no-store", "a browser with its cache off isn't told to keep it");
    assert.equal(await openMenu(), at, "the same files keep their addresses");
    const plain = await get("/components/App.js");
    assert.equal(plain.headers["cache-control"], "no-store");
    assert.deepEqual(plain.body, (await get(`${at}components/App.js`)).body);
    assert.equal((await get(`${at}components/Nothing.js`)).status, 404);
    assert.equal((await get(`${at}../../package.json`)).status, 404);
});

test("a changed file gives every file a new address, and the old ones are gone", async (t) => {
    const old = await openMenu();
    const { stat, readFile } = fs;
    const changed = join(ui, "components", "App.js");
    let edited = false;
    t.mock.method(fs, "stat", async (file) => {
        const stats = await stat(file);
        if (file === changed) stats.mtimeMs += edited ? 2 : 1;
        return stats;
    });
    // As long as before: a file's size alone doesn't tell.
    t.mock.method(fs, "readFile", async (file, ...rest) => {
        const content = await readFile(file, ...rest);
        return file === changed && edited ? content.fill("/", 0, 1) : content;
    });
    assert.equal(await openMenu(), old, "a newer time alone (the same files unpacked again) changes nothing");
    edited = true;
    // Before the page is opened again, as after a restart: a menu still open gets none of the new files.
    assert.equal((await get(`${old}components/App.js`)).status, 404);
    assert.equal((await get(`${old}components/Sidebar.js`)).status, 404);
    const now = await openMenu();
    assert.notEqual(now, old);
    assert.equal((await get(`${now}components/App.js`)).headers["cache-control"], KEPT);
    assert.equal((await get(`${old}components/Sidebar.js`)).status, 404);
});

// A module loaded from two addresses runs twice, each with a state of its own: the menu would split in two.
test("the menu's code names its files by relative paths only", () => {
    const folders = readdirSync(ui, { withFileTypes: true }).filter((entry) => entry.isDirectory());
    const byPlainPath = new RegExp(
        `["'\`]/(?:${folders.map((entry) => entry.name).join("|")})/[^"'\`]*\\.(?:js|css|json|woff2)\\b`
    );
    const found = readdirSync(ui, { recursive: true })
        .filter((file) => /\.(js|css)$/.test(file))
        .filter((file) => {
            const text = readFileSync(join(ui, file), "utf8");
            return byPlainPath.test(text) || /(?:\bfrom|\bimport)\s*\(?\s*["'`]\//.test(text);
        });
    assert.deepEqual(found, []);
});

test("one file that can't be read, or an editor's hidden one, doesn't take the menu down or change its addresses", async (t) => {
    const at = await openMenu();
    const { readdir, stat } = fs;
    let extra = "";
    t.mock.method(fs, "readdir", async (dir, ...rest) => {
        const names = await readdir(dir, ...rest);
        return extra && dir === join(ui, "components") ? [...names, extra] : names;
    });
    t.mock.method(fs, "stat", async (file) => {
        if (file.endsWith("App.js.swp")) return { size: 1, mtimeMs: 1, isDirectory: () => false };
        return stat(file);
    });
    for (extra of [".App.js.swp", ".#App.js", "gone.js"]) assert.equal(await openMenu(), at, extra);
});

test("an edit that keeps a file's size and time still gives it a new address", async (t) => {
    const old = await openMenu();
    const { readFile } = fs;
    t.mock.method(fs, "readFile", async (file, ...rest) => {
        const content = await readFile(file, ...rest);
        return file === join(ui, "components", "App.js") ? content.fill("/", 0, 1) : content;
    });
    assert.equal((await get(`${old}components/App.js`)).status, 404);
    const now = await openMenu();
    assert.notEqual(now, old);
    assert.equal((await get(`${now}components/App.js`)).status, 200);
});

// The menu's side of an update: `answer` is what its own address says ("down": no answer at all).
let menus = 0;
async function openWs(t) {
    const page = { visibilityState: "visible", addEventListener: (name, seen) => (menu.seen = seen) };
    const menu = { page, answer: 200, asked: [], reloads: 0, sockets: [], seen: null };
    const names = ["window", "document", "WebSocket", "fetch"];
    const was = Object.fromEntries(names.map((name) => [name, globalThis[name]]));
    t.after(() => Object.assign(globalThis, was));
    t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
    Object.assign(globalThis, {
        window: { location: { protocol: "http:", host: "localhost", reload: () => menu.reloads++ } },
        document: page,
        WebSocket: class {
            static OPEN = 1;
            constructor() {
                menu.sockets.push(this);
            }
        },
        fetch: async (url, options) => {
            menu.asked.push(`${options.method} ${options.cache} ${url}`);
            if (menu.answer === "down") throw new TypeError("Failed to fetch");
            return { status: menu.answer, ok: menu.answer === 200 };
        },
    });
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    menu.opens = () => (menu.sockets.at(-1).onopen(), settle());
    menu.closes = () => menu.sockets.at(-1).onclose();
    menu.waits = (ms = 10000) => (t.mock.timers.tick(ms), settle());
    menu.comesBack = async () => {
        menu.closes();
        await menu.waits();
        await menu.opens();
    };
    const { initWebSocket } = await import(`../src/ui/services/ws.js?menu=${++menus}`); // each menu has its own
    initWebSocket();
    return menu;
}

test("a menu that stayed open loads again when the injector comes back with other files, and only then", async (t) => {
    const menu = await openWs(t);
    await menu.opens();
    await menu.comesBack();
    assert.equal(menu.asked.length, 2, "asked once per connection");
    assert.match(menu.asked[0], /^HEAD no-store .*services\/ws\.js/, "its own address, past what the browser keeps");
    await menu.waits(60000);
    assert.equal(menu.asked.length, 2, "a clear answer ends it");
    assert.equal(menu.reloads, 0, "the same files: it stays as it is");
    menu.answer = 404;
    await menu.comesBack();
    assert.equal(menu.reloads, 1);
});

test("a file another program holds for a moment is no update: the menu isn't told its version is gone", async (t) => {
    const at = await openMenu();
    const { readFile } = fs;
    let code = "EBUSY";
    t.mock.method(fs, "readFile", async (file, ...rest) => {
        if (file === join(ui, "services", "ws.js")) throw Object.assign(new Error(code), { code });
        return readFile(file, ...rest);
    });
    assert.equal((await get(`${at}services/ws.js`)).status, 500);
    assert.equal(await openMenu(), at);
    code = "ENOENT";
    assert.equal((await get(`${at}services/ws.js`)).status, 404);
});

test("a menu doesn't load again under somebody's typing or a save, but after a minute at the latest", async (t) => {
    const { running } = await importRepo("src/ui/services/api.js");
    t.after(() => (running.requests = 0));
    const field = { matches: () => true };
    const menu = await openWs(t);
    menu.answer = 404;
    const seconds = async (count) => {
        for (let i = 0; i < count; i++) await menu.waits(1000);
    };
    menu.page.activeElement = field;
    await menu.opens();
    await seconds(20);
    assert.equal(menu.reloads, 0, "typing");
    menu.page.activeElement = { matches: () => false };
    running.requests = 1;
    await seconds(20);
    assert.equal(menu.reloads, 0, "then saving");
    running.requests = 0;
    await seconds(1);
    assert.equal(menu.reloads, 1, "then neither");
    menu.page.activeElement = field;
    await menu.comesBack();
    await seconds(59);
    assert.equal(menu.reloads, 1);
    await seconds(1);
    assert.equal(menu.reloads, 2, "a minute");
    await menu.comesBack();
    menu.closes();
    await seconds(9);
    menu.page.activeElement = null;
    await seconds(1);
    assert.equal(menu.reloads, 2, "the injector is gone again: no reload onto nothing");
});

test("the menu counts a request until its answer or its failure", async (t) => {
    const { checkHeartbeat, fetchCheatStates, running } = await importRepo("src/ui/services/api.js");
    t.mock.method(console, "error", () => {});
    const answers = [];
    t.mock.method(globalThis, "fetch", () => new Promise((resolve, reject) => answers.push({ resolve, reject })));
    const both = Promise.allSettled([checkHeartbeat(), fetchCheatStates()]);
    assert.equal(running.requests, 2);
    answers[0].resolve(new Response("{}", { headers: { "content-type": "application/json" } }));
    answers[1].reject(new TypeError("Failed to fetch"));
    await both;
    assert.equal(running.requests, 0);
});

test("a menu whose injector was updated before its first connection loads again", async (t) => {
    const menu = await openWs(t);
    menu.answer = 404;
    await menu.comesBack(); // the first try failed, the next one reached the updated injector
    assert.equal(menu.reloads, 1);
});

test("a menu whose injector was updated while it loaded, before a first connection that works, loads again", async (t) => {
    const menu = await openWs(t);
    menu.answer = 404;
    await menu.opens();
    assert.equal(menu.reloads, 1);
});

for (const unclear of ["down", 500])
    test(`a check without a clear answer (${unclear}) is asked again until there is one`, async (t) => {
        const menu = await openWs(t);
        await menu.opens();
        menu.answer = unclear;
        await menu.comesBack();
        await menu.waits();
        assert.equal(menu.asked.length, 3);
        assert.equal(menu.reloads, 0, "that alone doesn't load it again");
        menu.answer = 404;
        await menu.waits();
        assert.equal(menu.reloads, 1);
    });

test("a phone that slept through the update, its dead connection still open to it, loads again when it's looked at", async (t) => {
    const menu = await openWs(t);
    await menu.opens();
    menu.answer = 404;
    menu.page.visibilityState = "hidden";
    menu.seen();
    await menu.waits(60000);
    assert.equal(menu.reloads, 0);
    menu.page.visibilityState = "visible";
    menu.seen();
    await menu.waits(0);
    assert.equal(menu.reloads, 1);
});

test("a phone gets text compressed, this computer as it is", async () => {
    const asks = { "Accept-Encoding": "gzip, deflate" };
    const paths = ["/", "/components/App.js", "/api/list"];
    const here = [];
    for (const path of paths) {
        here.push(await get(path, asks));
        assert.equal(here.at(-1).headers["content-encoding"], undefined, path);
    }
    phone = true;
    for (const [i, path] of paths.entries()) {
        const there = await get(path, asks);
        assert.equal(there.headers["content-encoding"], "gzip", path);
        assert.equal(there.headers["content-type"], here[i].headers["content-type"]);
        assert.deepEqual(gunzipSync(there.body), here[i].body, path);
        assert.deepEqual((await get(path)).body, here[i].body, "one that can't read gzip gets it as it is");
    }
    assert.equal((await get("/assets/fonts/geist/geist-latin-ext.woff2", asks)).headers["content-encoding"], undefined);
});

// A route that answers and then fails: the router answers once more. Nobody does this today; it would end the injector.
test("a second answer to a phone is dropped, not an error outside any handler", async () => {
    const { ServerResponse } = http;
    const req = { method: "GET", socket: { remoteAddress: "192.168.1.20" }, headers: { "accept-encoding": "gzip" } };
    const res = new ServerResponse(req);
    sendText(req, res, "first");
    sendText(req, res, "second");
    const thrown = await new Promise((resolve) => {
        process.once("uncaughtException", resolve);
        setTimeout(() => (process.removeListener("uncaughtException", resolve), resolve(null)), 200);
    });
    assert.equal(thrown, null);
    assert.equal(res.writableEnded, true);
});
