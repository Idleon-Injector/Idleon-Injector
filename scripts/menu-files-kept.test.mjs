// A browser keeps the menu's files between opens (a phone asked for 300 of them each time), and never an old one after
// an update or an edit; a menu that stayed open meanwhile gets no newer file, and loads again. A phone gets text compressed; this computer gets it as it is.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, beforeEach, mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { importRepo } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);
const fs = require("fs").promises;
const { createWebServer, startServer } = require("../src/modules/server/webServer");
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

test("a menu that stayed open loads again when the injector comes back with other files, and only then", async () => {
    let [status, reloads] = [200, 0];
    const asked = [];
    const sockets = [];
    const was = { window: globalThis.window, WebSocket: globalThis.WebSocket, fetch: globalThis.fetch };
    const timers = mock.timers;
    timers.enable({ apis: ["setTimeout"] });
    Object.assign(globalThis, {
        window: { location: { protocol: "http:", host: "localhost", reload: () => reloads++ } },
        WebSocket: class {
            static OPEN = 1;
            constructor() {
                sockets.push(this);
            }
        },
        fetch: async (url, options) => {
            asked.push([url, options.method]);
            return { status };
        },
    });
    try {
        const { initWebSocket } = await importRepo("src/ui/services/ws.js");
        const back = async () => {
            sockets.at(-1).onclose();
            timers.tick(10000);
            sockets.at(-1).onopen();
            await new Promise((resolve) => setImmediate(resolve));
        };
        initWebSocket();
        sockets[0].onopen();
        assert.deepEqual(asked, [], "the first connection asks nothing");
        await back();
        assert.equal(asked.length, 1);
        assert.match(String(asked[0]), /services\/ws\.js,HEAD$/, "its own address");
        assert.equal(reloads, 0, "the same files: it stays as it is");
        status = 404;
        await back();
        assert.equal(reloads, 1);
    } finally {
        timers.reset();
        Object.assign(globalThis, was);
    }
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
