import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const TinyRouter = require("../src/modules/server/tinyRouter");
const { createUpdater } = require("../src/modules/updateService");
const { setupApiRoutes } = require("../src/modules/server/apiRoutes");
const { setupGameRoutes } = require("../src/modules/server/routes/game");
const { setupConfigRoutes } = require("../src/modules/server/routes/config");
const { setupSearchRoutes } = require("../src/modules/server/routes/search");
const { setupCheatRoutes } = require("../src/modules/server/routes/cheats");

async function request(router, method, url, body = {}) {
    const response = {
        statusCode: 200,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(value) {
            this.body = JSON.parse(JSON.stringify(value));
            return this;
        },
        // A picture's bytes.
        setHeader() {},
        end(bytes) {
            this.body = bytes;
        },
    };
    const handler = router.routes[method].get(url.split("?")[0]);
    assert.equal(typeof handler, "function", `${method} ${url} must be registered`);
    await handler({ url, headers: { host: "localhost" }, json: async () => body }, response);
    return response;
}

test("the stop it returns ends the save copy timer and waits for the copy the game is handing over", async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    let asked = 0;
    let answer;
    const evaluate = ({ expression }) => {
        if (!expression.startsWith("takeSaveCopy")) return new Promise(() => {});
        asked++;
        return new Promise((resolve) => (answer = () => resolve({ result: { value: null } })));
    };
    const client = Object.assign(new EventEmitter(), { Runtime: { evaluate } });
    const stop = setupApiRoutes(new TinyRouter(), "window.fixture", client, {});
    t.mock.timers.tick(30_000);
    assert.equal(asked, 1, "a copy is being taken");

    let stopped = false;
    const stopping = stop().then(() => (stopped = true));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(stopped, false, "waits for it");
    answer();
    await stopping;
    t.mock.timers.tick(120_000);
    assert.equal(asked, 1, "and no other one is taken");
});

test("the app's info has its version and what it started with, whatever is saved since", async () => {
    const router = new TinyRouter();
    const config = { injectorConfig: { webPort: 8080, target: "steam" } };
    setupApiRoutes(router, "window.fixture", Object.assign(new EventEmitter(), { Runtime: {} }), config);
    config.injectorConfig.webPort = 9000;
    let info;
    router.routes.GET.get("/api/app-info")({}, { json: (data) => (info = data) });
    assert.deepEqual(info.startedWith, { webPort: 8080, target: "steam" });
    assert.match(info.version, /^\d+\.\d+/);
    assert.ok(info.address === null || /^\d+(\.\d+){3}$/.test(info.address), String(info.address));
});

test("API setup retains every endpoint and does not evaluate the game during registration", () => {
    const router = new TinyRouter();
    setupApiRoutes(router, "window.fixture", Object.assign(new EventEmitter(), { Runtime: {} }), {});
    const actual = Object.entries(router.routes).flatMap(([method, routes]) =>
        [...routes.keys()].map((url) => `${method} ${url}`)
    );
    assert.deepEqual(
        actual.sort(),
        [
            "GET /api/account-check",
            "GET /api/app-info",
            "GET /api/changes",
            "GET /api/changes/answer",
            "GET /api/changes/broken",
            "GET /api/cheat-states",
            "GET /api/cheats",
            "GET /api/config",
            "GET /api/config-history",
            "GET /api/devtools-url",
            "GET /api/game/bundles",
            "GET /api/game/pet-frames",
            "GET /api/game/pet-picture",
            "GET /api/game/mob-frames",
            "GET /api/game/mob-picture",
            "GET /api/game/bundle-picture",
            "GET /api/game/pictures",
            "GET /api/heartbeat",
            "GET /api/save-copies",
            "GET /api/search/keys",
            "GET /api/support-report",
            "GET /api/update/check",
            "POST /api/account-check/fix",

            "POST /api/changes/undone",
            "POST /api/config-history/undo",
            "POST /api/config/save",
            "POST /api/config/update",
            "POST /api/game/computed/read",
            "POST /api/game/computed/read-many",
            "POST /api/game/gga/delete",
            "POST /api/game/gga/read",
            "POST /api/game/gga/read-entries",
            "POST /api/game/gga/read-many",
            "POST /api/game/gga/write",
            "POST /api/game/gga/write-many",
            "POST /api/open-url",
            "POST /api/save-copies/compare",
            "POST /api/save-copies/restore",
            "POST /api/save-copies/since",
            "POST /api/search",
            "POST /api/toggle",
            "POST /api/update/apply",
        ].sort()
    );
});

test("API groups use the configured game bridge for reads and configuration updates", async () => {
    const router = new TinyRouter();
    const calls = [];
    const client = Object.assign(new EventEmitter(), {
        Runtime: {
            evaluate: async (options) => {
                calls.push(options);
                if (options.expression.startsWith("readGamePath(")) return { result: { value: { value: 7 } } };
                if (options.expression === "!!(window.fixture)") return { result: { value: true } };
                return { result: { value: "Config updated in game." } };
            },
        },
    });
    setupApiRoutes(router, "window.fixture", client, { cheatConfig: {}, startupCheats: [], injectorConfig: {} });
    const read = await request(router, "POST", "/api/game/gga/read", { path: "Lv0[0]" });
    assert.deepEqual(read.body, { value: 7 });
    const updated = await request(router, "POST", "/api/config/update", { cheatConfig: { enabled: true } });
    assert.equal(updated.body.message, "Configuration updated successfully");
    assert.equal(calls[0].expression, 'readGamePath("Lv0[0]")');
    assert.equal(calls[1].expression, "!!(window.fixture)");
    assert.match(calls[2].expression, /updateCheatConfig\(/);
    assert.equal(calls[2].allowUnsafeEvalBlockedByCSP, true);
});

test("game routes preserve Haxe array normalization, batch failures, and write validation", async () => {
    const router = new TinyRouter();
    const calls = [];
    const results = [
        { value: { value: { 0: "oak", 1: "copper" } } },
        {
            value: {
                results: [
                    { ok: true, value: { 0: 7 } },
                    { ok: false, error: "missing" },
                ],
            },
        },
        { value: { ok: false, results: [{ ok: true }, { ok: false, error: "read-only" }] } },
    ];
    setupGameRoutes(router, {
        callHelper: async (...args) => {
            calls.push(args);
            return results.shift();
        },
    });
    const read = await request(router, "POST", "/api/game/gga/read", { path: "Inventory" });
    assert.deepEqual(read.body, { value: ["oak", "copper"] });
    const batchRead = await request(router, "POST", "/api/game/gga/read-many", { paths: ["Lv0", "missing"] });
    assert.deepEqual(batchRead.body, {
        results: [
            { ok: true, value: [7] },
            { ok: false, error: "missing" },
        ],
    });
    const invalid = await request(router, "POST", "/api/game/gga/write-many", { writes: [{ path: "Lv0" }] });
    assert.equal(invalid.statusCode, 400);
    assert.equal(calls.length, 2);
    const writes = [
        { path: "Lv0[0]", value: 0 },
        { path: "Lv0[1]", value: -1 },
    ];
    const batchWrite = await request(router, "POST", "/api/game/gga/write-many", { writes });
    assert.deepEqual(batchWrite.body, { ok: false, results: [{ ok: true }, { ok: false, error: "read-only" }] });
    assert.deepEqual(calls, [
        ["readGamePath", ["Inventory"]],
        ["readGamePaths", [["Lv0", "missing"]]],
        ["writeGamePaths", [writes]],
    ]);
});

test("pet pictures come from the game as PNG bytes, one at a time, and are 404 without a game or picture", async () => {
    const router = new TinyRouter();
    const calls = [];
    let running = 0;
    let overlap = false;
    const png = Buffer.from("png-bytes");
    const answers = {
        0: { value: { png: `data:image/png;base64,${png.toString("base64")}`, width: 2, height: 3, durations: [100] } },
        1: { value: null }, // the game has no picture
        2: { error: { text: "ReferenceError: getPetPicture is not defined" } }, // a game without the helper
    };
    setupGameRoutes(router, {
        callHelper: async (name, args) => {
            calls.push([name, ...args]);
            overlap ||= running > 0;
            running++;
            await new Promise((resolve) => setTimeout(resolve, 5));
            running--;
            if (args[0] === 3) throw new Error("game closed");
            return answers[args[0]];
        },
    });
    const get = (url) => {
        const response = {
            statusCode: 200,
            headers: {},
            status(code) {
                this.statusCode = code;
                return this;
            },
            json(value) {
                this.body = value;
            },
            setHeader(name, value) {
                this.headers[name] = value;
            },
            end(bytes) {
                this.body = bytes;
            },
        };
        return router.routes.GET.get(url.split("?")[0])({ url, headers: { host: "localhost" } }, response).then(
            () => response
        );
    };

    const [still, none, noHelper, closed, bad, frames, noFrames] = await Promise.all([
        get("/api/game/pet-picture?id=0"),
        get("/api/game/pet-picture?id=1"),
        get("/api/game/pet-picture?id=2"),
        get("/api/game/pet-picture?id=3"),
        get("/api/game/pet-picture?id=x"),
        get("/api/game/pet-frames?id=0"),
        get("/api/game/pet-frames?id=1"),
    ]);
    assert.equal(still.statusCode, 200);
    assert.equal(still.headers["Content-Type"], "image/png");
    assert.deepEqual(still.body, png);
    assert.deepEqual(
        [none, noHelper, closed, bad].map((response) => response.statusCode),
        [404, 404, 404, 404]
    );
    assert.equal(frames.body.width, 2);
    assert.deepEqual(frames.body.durations, [100]);
    // The frames route answers null instead, so the page can ask it without a 404 in the browser's console.
    assert.equal(noFrames.statusCode, 200);
    assert.equal(noFrames.body, null);
    // The bad id never reaches the game; the rest go one at a time.
    assert.deepEqual(calls, [
        ["getPetPicture", 0, false],
        ["getPetPicture", 1, false],
        ["getPetPicture", 2, false],
        ["getPetPicture", 3, false],
        ["getPetPicture", 0, true],
        ["getPetPicture", 1, true],
    ]);
    assert.equal(overlap, false);
});

test("a picture the game's graphics card didn't hand over is asked for once more, then the menu hears to ask again", async (t) => {
    t.mock.timers.enable({ apis: ["Date"] });
    const router = new TinyRouter();
    const failed = { value: undefined, error: { text: "The graphics card didn't hand a picture back" } };
    const png = "data:image/png;base64,cG5n";
    const answers = [failed, { value: { png } }, failed, failed];
    setupGameRoutes(router, { callHelper: async () => answers.shift() });
    const read = async (path, query = "id=0&code=bun_a") => {
        const seen = { status: 200 };
        const res = {
            json: (value) => (seen.body = value),
            status: (code) => ((seen.status = code), res),
            setHeader() {},
            end: () => (seen.body = "picture"),
        };
        await router.routes.GET.get(path)({ url: `${path}?${query}` }, res);
        return seen;
    };
    assert.deepEqual((await read("/api/game/pet-frames")).body, { png });
    assert.deepEqual((await read("/api/game/pet-frames")).body, { again: true }, "not null: that is no picture");
    assert.equal(answers.length, 0);
    answers.push({ value: { png } }, { value: png });
    const notNow = await read("/api/game/pet-picture");
    assert.equal(notNow.status, 503, "a 404 is a pet without a picture");
    assert.equal(notNow.body.again, "rest", "another picture failed, this one wasn't asked for");
    assert.equal(answers.length, 2, "the game is left alone right after a failure");
    answers.unshift({ value: { png } });
    const map = await read("/api/game/pictures", "kind=background&names=UImap1");
    assert.deepEqual(map.body, { png }, "but a background is a file, not a read off the card");
    t.mock.timers.setTime(1000);
    assert.deepEqual(await read("/api/game/pet-picture"), { status: 200, body: "picture" });
    assert.deepEqual(await read("/api/game/bundle-picture"), { status: 200, body: "picture" });
});

test("monsters the game hasn't loaded yet are for later, and no other picture rests for them", async () => {
    const router = new TinyRouter();
    const later = { again: "monsters" };
    const calls = [];
    setupGameRoutes(router, {
        callHelper: async (name) => (calls.push(name), { value: name === "getBundlePicture" ? null : later }),
    });
    const read = async (path, query) => {
        const seen = { status: 200 };
        const res = { json: (value) => (seen.body = value), status: (code) => ((seen.status = code), res) };
        await router.routes.GET.get(path)({ url: `${path}?${query}` }, res);
        return seen;
    };
    for (const [path, query] of [
        ["/api/game/pet-picture", "id=0"],
        ["/api/game/mob-picture", "key=frogG"],
    ])
        assert.deepEqual(await read(path, query), { status: 503, body: { error: "Not now", ...later } });
    for (const [path, query] of [
        ["/api/game/pet-frames", "id=0"],
        ["/api/game/mob-frames", "key=frogG"],
        ["/api/game/pictures", "kind=mob&names=frogG"],
    ])
        assert.deepEqual(await read(path, query), { status: 200, body: later });
    assert.equal((await read("/api/game/bundle-picture", "code=bun_a")).status, 404);
    assert.equal(calls.length, 6, "each asked once, and the game not left alone after them");
    // A starter pack's card without its pet is shown, and asked for anew when it's next shown.
    const png = "data:image/png;base64,cG5n";
    for (const [value, kept] of [
        [{ png, ...later }, "no-store"],
        [png, "private, max-age=3600"],
    ]) {
        const own = new TinyRouter();
        setupGameRoutes(own, { callHelper: async () => ({ value }) });
        const headers = {};
        const res = { setHeader: (name, to) => (headers[name] = to), end: () => (headers.sent = true) };
        await own.routes.GET.get("/api/game/bundle-picture")({ url: "/x?code=bon_w" }, res);
        assert.deepEqual([res.statusCode, headers["Cache-Control"], headers.sent], [200, kept, true]);
    }
});

test("mob pictures come by monster key as pets' do; a key that isn't a plain word never reaches the game", async () => {
    const router = new TinyRouter();
    const calls = [];
    const png = Buffer.from("png-bytes");
    setupGameRoutes(router, {
        callHelper: async (name, args) => {
            calls.push([name, ...args]);
            if (args[0] === "frogG")
                return {
                    value: {
                        png: `data:image/png;base64,${png.toString("base64")}`,
                        width: 2,
                        height: 3,
                        durations: [100, 200],
                    },
                };
            return { value: null };
        },
    });
    const [still, none, path, empty, frames, noFrames] = await Promise.all([
        request(router, "GET", "/api/game/mob-picture?key=frogG"),
        request(router, "GET", "/api/game/mob-picture?key=fm_rat"),
        request(router, "GET", "/api/game/mob-picture?key=..%2FfrogG"),
        request(router, "GET", "/api/game/mob-picture"),
        request(router, "GET", "/api/game/mob-frames?key=frogG"),
        request(router, "GET", "/api/game/mob-frames?key=a.b"),
    ]);
    assert.equal(still.statusCode, 200);
    assert.deepEqual(
        [none, path, empty].map((response) => response.statusCode),
        [404, 404, 404]
    );
    assert.deepEqual(frames.body.durations, [100, 200]);
    assert.equal(noFrames.body, null);
    assert.deepEqual(calls, [
        ["getMonsterPicture", "frogG", false],
        ["getMonsterPicture", "fm_rat", false],
        ["getMonsterPicture", "frogG", true],
    ]);
});

test("pack pictures come from the game as PNG bytes, one at a time, and are 404 when the game has none", async () => {
    const router = new TinyRouter();
    const calls = [];
    let running = 0;
    let overlap = false;
    const png = Buffer.from("png-bytes");
    const answers = {
        bun_a: { value: `data:image/png;base64,${png.toString("base64")}` },
        bon_q: { value: null }, // Robot Pack: no picture in the game
        bun_b: { error: { text: "ReferenceError: getBundlePicture is not defined" } }, // a game without the helper
    };
    setupGameRoutes(router, {
        callHelper: async (name, args) => {
            calls.push([name, ...args]);
            overlap ||= running > 0;
            running++;
            await new Promise((resolve) => setTimeout(resolve, 5));
            running--;
            if (args[0] === "bun_c") throw new Error("game closed");
            return answers[args[0]] ?? { value: null };
        },
    });
    const get = (url) => {
        const response = {
            statusCode: 200,
            headers: {},
            status(code) {
                this.statusCode = code;
                return this;
            },
            json(value) {
                this.body = value;
            },
            setHeader(name, value) {
                this.headers[name] = value;
            },
            end(bytes) {
                this.body = bytes;
            },
        };
        return router.routes.GET.get(url.split("?")[0])({ url, headers: { host: "localhost" } }, response).then(
            () => response
        );
    };

    const [picture, none, noHelper, closed, noCode] = await Promise.all([
        get("/api/game/bundle-picture?code=bun_a"),
        get("/api/game/bundle-picture?code=bon_q"),
        get("/api/game/bundle-picture?code=bun_b"),
        get("/api/game/bundle-picture?code=bun_c"),
        get("/api/game/bundle-picture"),
    ]);
    assert.equal(picture.statusCode, 200);
    assert.equal(picture.headers["Content-Type"], "image/png");
    assert.deepEqual(picture.body, png);
    // Each of these leaves the row with just the pack's name.
    assert.deepEqual(
        [none, noHelper, closed, noCode].map((response) => response.statusCode),
        [404, 404, 404, 404]
    );
    // The game checks the code; the route only queues the asks, one at a time.
    assert.deepEqual(calls, [
        ["getBundlePicture", "bun_a"],
        ["getBundlePicture", "bon_q"],
        ["getBundlePicture", "bun_b"],
        ["getBundlePicture", "bun_c"],
        ["getBundlePicture", null],
    ]);
    assert.equal(overlap, false);
});

test("small pictures come from the game in strips, one ask at a time; only a known kind and plain names reach it", async () => {
    const router = new TinyRouter();
    const calls = [];
    let running = 0;
    let overlap = false;
    const strip = { png: "data:image/png;base64,c3RyaXA=", pictures: [{ x: 0, width: 28, height: 36 }, null] };
    setupGameRoutes(router, {
        callHelper: async (name, args) => {
            calls.push([name, ...args]);
            overlap ||= running > 0;
            running++;
            await new Promise((resolve) => setTimeout(resolve, 5));
            running--;
            if (args[1][0] === "Closed") throw new Error("game closed");
            if (args[1][0] === "Old") return { error: { text: "ReferenceError: getGamePictures is not defined" } };
            return { value: args[1][0] === "A0" ? strip : null };
        },
    });
    const get = (url) => request(router, "GET", url);
    const forty = Array.from({ length: 40 }, (_, i) => `A${i}`).join(",");
    const worldFour = ["meal", "spice", "egg", "breeding-upgrade", "chip", "jewel", "mob"];
    const account = (
        "vault event-shop ballot meritocracy task class bubba poppy clicker grimoire bone compass dust tesseract tachyon " +
        "armory royal-statue"
    ).split(" ");
    const worldsThreeAndSix =
        "atom prayer building crop land-rank sticker ninja-upgrade jade-upgrade charm summon-upgrade essence".split(
            " "
        );
    const worldsOneAndTwo = "statue bubble liquid sigil post-box arcade island arcade-ball main-bar".split(" ");
    const answers = await Promise.all([
        get("/api/game/pictures?kind=card&names=A0,ZZ9"),
        get("/api/game/pictures?kind=card-frame&names=2,3"),
        get("/api/game/pictures?kind=card-set&names=0,26"),
        get("/api/game/pictures?kind=skull&names=0,7"),
        get("/api/game/pictures?kind=item&names=EquipmentHats38,EquipmentNametagReplica10"),
        get("/api/game/pictures?kind=talent&names=10,639"),
        get("/api/game/pictures?kind=royal&names=0,30"),
        get("/api/game/pictures?kind=page&names=ClassIcons49,DG_Gift0"),
        get("/api/game/pictures?kind=town&names=Postboy_Pablob"),
        get("/api/game/pictures?kind=background&names=6bg"),
        get("/api/game/pictures?kind=dot&names=here,townopen"),
        ...[...worldFour, ...account, ...worldsThreeAndSix, ...worldsOneAndTwo].map((kind) =>
            get(`/api/game/pictures?kind=${kind}&names=3`)
        ),
        get("/api/game/pictures?kind=card&names=Closed"),
        get("/api/game/pictures?kind=card&names=Old"),
        get(`/api/game/pictures?kind=card&names=A0,${forty}`), // 41 names
        get("/api/game/pictures?kind=card&names=..%2Fx"),
        get("/api/game/pictures?kind=card&names=A0,"),
        get("/api/game/pictures?kind=card"),
        get("/api/game/pictures?kind=pet&names=A0"),
        get("/api/game/pictures?kind=item&names=..%2FCardsA0"),
        get(`/api/game/pictures?kind=item&names=${"A".repeat(33)}`),
        get("/api/game/pictures?kind=toString&names=A0"),
        get("/api/game/pictures?names=A0"),
    ]);
    assert.deepEqual(answers[0].body, strip);
    // Everything else answers null (200, so the browser logs no error) and the page shows the rows without pictures.
    assert.deepEqual(
        answers.slice(1).map((answer) => [answer.statusCode, answer.body]),
        answers.slice(1).map(() => [200, null])
    );
    assert.deepEqual(calls, [
        ["getGamePictures", "card", ["A0", "ZZ9"]],
        ["getGamePictures", "card-frame", ["2", "3"]],
        ["getGamePictures", "card-set", ["0", "26"]],
        ["getGamePictures", "skull", ["0", "7"]],
        ["getGamePictures", "item", ["EquipmentHats38", "EquipmentNametagReplica10"]],
        ["getGamePictures", "talent", ["10", "639"]],
        ["getGamePictures", "royal", ["0", "30"]],
        ["getGamePictures", "page", ["ClassIcons49", "DG_Gift0"]],
        ["getGamePictures", "town", ["Postboy_Pablob"]],
        ["getGamePictures", "background", ["6bg"]],
        ["getGamePictures", "dot", ["here", "townopen"]],
        ...[...worldFour, ...account, ...worldsThreeAndSix, ...worldsOneAndTwo].map((kind) => [
            "getGamePictures",
            kind,
            ["3"],
        ]),
        ["getGamePictures", "card", ["Closed"]],
        ["getGamePictures", "card", ["Old"]],
    ]);
    assert.equal(overlap, false);
});

test("the menu may ask for each kind of world 5's and 7's pictures, and the Rift's", async () => {
    const router = new TinyRouter();
    const asked = [];
    setupGameRoutes(router, {
        callHelper: async (helper, [kind]) => {
            asked.push(kind);
            return { value: null };
        },
    });
    const kinds = ["god", "artifact", "treasure", "import", "plant", "hole", "captain", "boat", "cave"].concat([
        "legend-talent",
        "reef",
        "minehead",
        "observation",
        "sushi",
        "jelly",
        "menagerie",
        "rift-bonus",
    ]);
    await Promise.all(kinds.map((kind) => request(router, "GET", `/api/game/pictures?kind=${kind}&names=3`)));
    assert.deepEqual(asked, kinds);
});

test("write-many hands the game the character a write is for, and answers its refusal with 409", async () => {
    const router = new TinyRouter();
    const calls = [];
    const refusal = "Character changed. Refresh.";
    let answer = { value: { error: refusal, refused: true } };
    setupGameRoutes(router, {
        callHelper: async (...args) => {
            calls.push(args);
            return answer;
        },
    });
    const writes = [{ path: "Lv0[0]", value: 1 }];
    const notAName = await request(router, "POST", "/api/game/gga/write-many", { writes, character: 7 });
    assert.equal(notAName.statusCode, 400);
    const refused = await request(router, "POST", "/api/game/gga/write-many", { writes, character: "Lumi_Main" });
    assert.equal(refused.statusCode, 409);
    assert.deepEqual(refused.body, { error: refusal });
    assert.deepEqual(calls, [["writeGamePaths", [writes, "Lumi_Main"]]]);
    // Anything else the game says is still a fault: 500.
    answer = { value: { error: "Batch write failed: boom" } };
    const failed = await request(router, "POST", "/api/game/gga/write-many", { writes, character: "Lumi_Main" });
    assert.equal(failed.statusCode, 500);
});

test("configuration routes share live objects and retain server updates when game context is lost", async () => {
    const router = new TinyRouter();
    const cheatConfig = { nested: { retained: true, amount: 1 } };
    const startupCheats = ["old"];
    const injectorConfig = { target: "steam", retained: true };
    setupConfigRoutes(router, { isAttached: async () => false }, { cheatConfig, startupCheats, injectorConfig });
    const updated = await request(router, "POST", "/api/config/update", {
        cheatConfig: { nested: { amount: 0 } },
        startupCheats: ["new"],
        injectorConfig: { target: "web" },
    });
    assert.equal(updated.statusCode, 200);
    assert.match(updated.body.message, /context lost/);
    assert.deepEqual(cheatConfig, { nested: { retained: true, amount: 0 } });
    assert.deepEqual(startupCheats, ["new"]);
    assert.deepEqual(injectorConfig, { target: "web", retained: true });
    const loaded = await request(router, "GET", "/api/config");
    assert.deepEqual(loaded.body.cheatConfig, cheatConfig);
    assert.deepEqual(loaded.body.startupCheats, startupCheats);
    assert.deepEqual(loaded.body.injectorConfig, injectorConfig);
});

test("search and cheat routes retain helper arguments and suggestion filtering", async () => {
    const router = new TinyRouter();
    const calls = [];
    const bridge = {
        callHelper: async (...args) => {
            calls.push(args);
            if (args[0] === "getAutoCompleteSuggestions") {
                return { value: [{ value: "gga Money" }, { value: "class warrior" }, { value: "cheats" }] };
            }
            return { value: { results: [], totalCount: 0 } };
        },
    };
    setupCheatRoutes(router, bridge);
    setupSearchRoutes(router, bridge);
    const cheats = await request(router, "GET", "/api/cheats");
    assert.deepEqual(cheats.body, [{ value: "class warrior" }]);
    const invalid = await request(router, "POST", "/api/search", { query: 0 });
    assert.equal(invalid.statusCode, 400);
    assert.equal(calls.length, 1);
    await request(router, "POST", "/api/search", { query: "0", withinPaths: ["Lv0"], compare: "equals" });
    assert.deepEqual(calls[1], ["searchGga", ["0", undefined, { withinPaths: ["Lv0"], compare: "equals" }]]);
});

function updateFixture({ offline = false } = {}) {
    const events = [];
    const timers = [];
    const client = {};
    const injectorConfig = { target: "web" };
    const prepared = { scriptPath: "fixture-update", updatedFileNames: "fixture.exe" };
    const updateInfo = { updateAvailable: true, latestVersion: "99.0.0" };
    let checks = 0;
    const dependencies = {
        "../../updateService": {
            createUpdater: () =>
                createUpdater({
                    checkRelease: async () => {
                        checks++;
                        return offline ? null : updateInfo;
                    },
                    prepareRelease: async (info) => {
                        assert.equal(info, updateInfo);
                        events.push("prepare");
                        return prepared;
                    },
                    applyPrepared: async (...args) => {
                        events.push("apply");
                        assert.equal(args[0], client);
                        assert.equal(args[1].injectorConfig, injectorConfig);
                        assert.equal(args[2], prepared);
                    },
                }),
        },
        "../../../../package.json": { version: "1.0.0" },
        "../../utils/logger": { createLogger: () => ({ error() {} }) },
    };
    const module = { exports: {} };
    vm.runInNewContext(readFileSync(new URL("../src/modules/server/routes/updates.js", import.meta.url), "utf8"), {
        module,
        require: (name) => {
            assert.ok(name in dependencies);
            return dependencies[name];
        },
        process: { pkg: true, exit: () => assert.fail("fixture must not exit") },
        URL,
        Date,
        setTimeout: (callback, delay) => {
            assert.equal(delay, 250);
            timers.push(callback);
        },
    });
    const router = new TinyRouter();
    module.exports.setupUpdateRoutes(router, client, injectorConfig);
    return {
        router,
        events,
        timers,
        get checks() {
            return checks;
        },
    };
}

test("update routes coalesce checks, cache results, and allow forced refresh", async () => {
    const fixture = updateFixture();
    await Promise.all([
        request(fixture.router, "GET", "/api/update/check"),
        request(fixture.router, "GET", "/api/update/check"),
    ]);
    assert.equal(fixture.checks, 1);
    await request(fixture.router, "GET", "/api/update/check");
    assert.equal(fixture.checks, 1);
    const refreshed = await request(fixture.router, "GET", "/api/update/check?force=1");
    assert.equal(fixture.checks, 2);
    assert.equal(refreshed.body.latestVersion, "99.0.0");
});

test("an update check that didn't reach GitHub says so, and the next check tries again", async () => {
    const fixture = updateFixture({ offline: true });
    const response = await request(fixture.router, "GET", "/api/update/check");
    assert.equal(response.body.updateAvailable, false);
    assert.equal(response.body.error, "GitHub didn't answer", "not a quiet 'no update'");
    await request(fixture.router, "GET", "/api/update/check");
    assert.equal(fixture.checks, 2, "a failed check isn't kept");
});

test("update apply prepares and responds before the deferred shutdown handoff", async () => {
    const fixture = updateFixture();
    const response = await request(fixture.router, "POST", "/api/update/apply");
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.updatedFileNames, "fixture.exe");
    assert.deepEqual(fixture.events, ["prepare"]);
    assert.equal(fixture.timers.length, 1);
    fixture.timers[0]();
    assert.deepEqual(fixture.events, ["prepare", "apply"]);
});
