// A menu left open in the browser asks again as soon as the injector is back, before the game has its data. That is no
// failure: the console window shows no line for it, and the page keeps loading until the game says it is ready.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { test } from "node:test";
import { importRepo, loadGame, loadUi, request, until } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);
const board = require("../src/modules/cli/board.js");
const wsServer = require("../src/modules/server/wsServer.js");
const TinyRouter = require("../src/modules/server/tinyRouter.js");
const { setupApiRoutes } = require("../src/modules/server/apiRoutes.js");
const NodeWebSocket = globalThis.WebSocket; // loadGame() stubs it for the game side

// What the console window shows of the log.
let lines = [];
board.on = () => true;
board.setOn = () => {};
board.log = (level, message) => ["warn", "error"].includes(level) && lines.push(message);

const game = await loadGame({ ready: false });
const { registerCommonVariables } = await importRepo("src/cheats/core/globals.js");
// More of what cheats/main.js puts on the game window.
const helpers = {
    ...(await importRepo("src/cheats/api/suggestions.js")),
    ...(await importRepo("src/cheats/api/search.js")),
    ...(await importRepo("src/cheats/core/automations.js")),
    ...(await importRepo("src/cheats/helpers/petPictures.js")),
    getBundleCatalog: (await importRepo("src/cheats/helpers/bundles.js")).getBundleCatalog,
};
const accessors = await importRepo("src/cheats/api/stateAccessors.js");
Object.assign(helpers, {
    readGamePath: accessors.onceReady(accessors.readPath),
    readGamePaths: accessors.onceReady(accessors.readPaths),
    readGameEntries: accessors.onceReady(accessors.readEntries),
    readComputedValue: accessors.onceReady(accessors.readComputed),
    readComputedValues: accessors.onceReady(accessors.readComputedMany),
});
// The rows a few cheats add from the game's own lists, which the pretend game lacks, aren't this test's matter.
for (const cheat of Object.values((await importRepo("src/cheats/core/registration.js")).cheats))
    delete cheat.suggestions;
let broken = null;
const Runtime = {
    async evaluate({ expression }) {
        const [, name, args] = /^(\w+)\((.*)\)$/s.exec(expression) ?? [];
        if (!helpers[name]) return game.runtime.evaluate({ expression });
        try {
            if (broken?.name === name) throw broken.error;
            return { result: { type: "object", value: await helpers[name](...JSON.parse(`[${args}]`)) } };
        } catch (error) {
            // As the game's page reports it.
            return { result: {}, exceptionDetails: { text: "Uncaught", exception: { description: error.stack } } };
        }
    },
};
const client = Object.assign(new EventEmitter(), { Runtime });
const router = new TinyRouter();
setupApiRoutes(router, "context", client, { cheatConfig: {}, startupCheats: [], injectorConfig: {} });

test("a page read before anyone is logged in says so, not what the read tripped over", async () => {
    for (const [url, body] of [
        ["/api/game/gga/read", { path: "OptionsListAccount" }],
        ["/api/game/gga/read-many", { paths: ["Lv0", "Money"] }],
        ["/api/game/gga/read-entries", { rootPath: "PlayerDATABASE.h", keys: ["Ann"], fields: ["Lv0"] }],
        ["/api/game/computed/read", { namespace: "farming", name: "field" }],
        ["/api/game/computed/read-many", { namespace: "farming", name: "field", argSets: [[0], [1]] }],
    ]) {
        const { body: answer } = await request(router, "POST", url, body);
        assert.equal(answer.error, "The game isn't ready. Log in if you haven't.", url);
    }
});

test("a menu open before the game is ready gets its cheats once it is, and the console shows no line", async (t) => {
    const server = createServer();
    wsServer.initWebSocket(server, Runtime, "context", () => true);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    globalThis.WebSocket = NodeWebSocket;
    const setIntervalReal = globalThis.setInterval;
    globalThis.setInterval = (...args) => setIntervalReal(...args).unref();
    globalThis.window = {
        location: { protocol: "http:", host: `127.0.0.1:${server.address().port}` },
        matchMedia: () => ({ matches: false, addEventListener() {} }),
    };
    const { store } = await loadUi(router);
    const ws = await importRepo("src/ui/services/ws.js");
    t.after(() => {
        ws.closeWebSocket();
        wsServer.closeWebSocket();
        server.close();
    });

    store.initHeartbeat();
    await store.loadCheats();
    await until(() => ws.getConnectionStatus(), "the page connects");
    // What else an open page asks for by itself.
    for (const [method, url, body] of [
        ["GET", "/api/cheats"],
        ["GET", "/api/cheat-states"],
        ["GET", "/api/config"],
        ["GET", "/api/account-check"],
        ["GET", "/api/game/bundles"],
        ["GET", "/api/game/pet-frames?id=0"],
        ["GET", "/api/game/pictures?kind=card&names=A0"],
        ["POST", "/api/game/gga/read", { path: "OptionsListAccount" }],
        ["POST", "/api/game/gga/read-many", { paths: ["OptionsListAccount"] }],
        ["POST", "/api/game/computed/read", { namespace: "automation", name: "list" }],
    ])
        await request(router, method, url, body);
    assert.deepEqual((await request(router, "GET", "/api/search/keys")).body, { keys: null }, "the search page waits");
    await wsServer.broadcastCheatStates();
    assert.deepEqual(lines, [], "nothing failed");
    assert.deepEqual([store.data.cheats.length, store.app.cheatsError], [0, ""], "the page says it is loading");

    // The game has its data: the start sends the states out (main.js).
    registerCommonVariables(game.context);
    game.state.markSetupDone();
    await wsServer.broadcastCheatStates();
    await until(() => store.data.cheats.length || lines.length, "the page's list");
    assert.deepEqual(lines, []);
    assert.ok(store.data.cheats.some(({ value }) => value === "godlike reach"));
    assert.deepEqual(lines, []);
});

for (const [url, name, line] of [
    ["/api/cheats", "getAutoCompleteSuggestions", "Couldn't read the cheat list: the item list is broken"],
    ["/api/search/keys", "getGgaKeys", "Couldn't read the game's keys: the item list is broken"],
])
    test(`a real failure at ${url} shows one line with its reason`, async (t) => {
        lines = [];
        broken = { name, error: new Error("the item list is broken") };
        t.after(() => (broken = null));
        const answer = await request(router, "GET", url);
        assert.equal(answer.statusCode, 500);
        assert.match(answer.body.details, /the item list is broken/);
        assert.deepEqual(lines, [line]);
    });
