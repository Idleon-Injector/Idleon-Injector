// The fake API behind the page screenshots answers every route the WebUI calls, from the fake game's data.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { request } from "../known-bugs/index.mjs";
import { createFakeApi } from "./fake-api.mjs";
import { fakeGameData } from "./fake-game-data.mjs";

const { takeConfigCopy } = createRequire(import.meta.url)("../../src/modules/configCopies.js");

const { router, game } = await createFakeApi();

// One example request for each route; a new route in services/api.js needs one here.
const EXAMPLES = {
    "/cheat-states": ["GET"],
    "/cheats": ["GET"],
    "/game/bundles": ["GET"],
    "/config": ["GET"],
    "/pages": ["GET"],
    "/app-info": ["GET"],
    "/update/check": ["GET"],
    "/devtools-url": ["GET"],
    "/heartbeat": ["GET"],
    "/search/keys": ["GET"],
    "/toggle": ["POST", { action: "godlike crit", on: true }],
    "/update/apply": ["POST", {}, 400],
    "/config/update": ["POST", { cheatConfig: {} }],
    "/config/save": ["POST", { cheatConfig: {} }],
    "/open-url": ["POST", { url: "https://example.com" }],
    "/search": ["POST", { query: "60", keys: ["StampLevelMAX"] }],
    "/game/gga/read": ["POST", { path: "gga.StampLevel[0]" }],
    "/game/gga/read-entries": ["POST", { rootPath: "gga.CustomLists.h", keys: ["StatueInfo"] }],
    "/game/gga/read-many": ["POST", { paths: ["gga.StatueG", "gga.AnvilPAstats"] }],
    "/game/gga/write": ["POST", { path: "gga.StatueG[0]", value: 2 }],
    "/game/gga/write-many": ["POST", { writes: [{ path: "gga.StatueG[1]", value: 2 }] }],
    "/game/gga/delete": ["POST", { path: "gga.Number2Letter" }],
    "/game/computed/read": ["POST", { namespace: "thingies", name: "anything" }],
    "/game/computed/read-many": ["POST", { namespace: "thingies", name: "anything", argSets: [[], [1]] }],
    // The fake game has no save copies yet.
    "/save-copies": ["GET"],
    "/save-copies/compare": ["POST", { id: "2026-11-20T00-00-00-000Z_Lumi_Main" }, 404],
    "/save-copies/restore": ["POST", { id: "2026-11-20T00-00-00-000Z_Lumi_Main", select: "all" }, 404],
    "/save-copies/since": ["POST", { ids: ["2026-11-20T00-00-00-000Z_Lumi_Main"] }],
    // The fake install has no config copies yet.
    "/config-history": ["GET"],
    "/support-report": ["GET"],
    "/account-check": ["GET"],
    // Planned on another character than the one in play: nothing is written.
    "/account-check/fix": ["POST", { path: "Research[8][29]", character: "Nobody" }, 409],
    "/config-history/undo": ["POST", { id: "2026-11-20T00-00-00-000Z" }, 400],
    "/changes": ["GET"],
    // No write has been sent yet.
    "/changes/answer": ["GET", undefined, 404],
    "/changes/missed": ["POST", { write: "no-such-write", missed: [0] }, 404],
    "/changes/undone": ["POST", { id: "no-such-action", indexes: [0] }, 404],
    // Pictures only come from the real game on the player's PC: the fake one has none.
    "/game/pet-frames": ["GET"],
    "/game/mob-frames": ["GET"],
    "/game/pictures": ["GET"],
};

const uiRoutes = [
    ...readFileSync(new URL("../../src/ui/services/api.js", import.meta.url), "utf8").matchAll(
        /_request\(\s*["`](\/[\w/-]+)/g
    ),
].map((match) => match[1]);

test("every route the WebUI calls has an example here", () => {
    assert.ok(uiRoutes.length > 20, "found the WebUI's routes");
    assert.deepEqual(
        [...new Set(uiRoutes)].filter((route) => !EXAMPLES[route]),
        []
    );
});

for (const [route, [method, body, status = 200]] of Object.entries(EXAMPLES)) {
    test(`${method} /api${route} answers on the fake game`, async () => {
        const response = await request(router, method, `/api${route}`, body);
        assert.equal(response.statusCode, status, JSON.stringify(response.body));
    });
}

test("reads come from the fake game's data, and what it lacks is listed", async () => {
    const stamps = await request(router, "POST", "/api/game/gga/read", { path: "gga.StampLevel[1]" });
    assert.deepEqual(stamps.body.value, fakeGameData().gga.StampLevel[1]);
    const cheats = await request(router, "GET", "/api/cheats");
    assert.ok(
        cheats.body.some((cheat) => cheat.value === "godlike crit"),
        "the real cheat list"
    );
    game.misses.clear();
    const missing = await request(router, "POST", "/api/game/gga/read", { path: "gga.NotInTheFakeGame.x" });
    assert.equal(missing.statusCode, 500);
    assert.deepEqual([...game.misses.keys()], ["gga.NotInTheFakeGame.x"]);
});

test("the fake game hands out no pet pictures, so CI and the page shots never hold one", async () => {
    assert.equal((await request(router, "GET", "/api/game/pet-picture?id=0")).statusCode, 404);
    assert.equal((await request(router, "GET", "/api/game/pet-frames?id=0")).body, null);
    assert.equal((await request(router, "GET", "/api/game/mob-picture?key=frogG")).statusCode, 404);
    assert.equal((await request(router, "GET", "/api/game/mob-frames?key=frogG")).body, null);
    const skulls = await request(router, "GET", "/api/game/pictures?kind=skull&names=0,1");
    assert.equal(skulls.body, null);
});

test("the fake game hands out no card pictures either", async () => {
    const strip = await request(router, "GET", "/api/game/pictures?kind=card&names=A0,Blank");
    assert.equal(strip.statusCode, 200);
    assert.equal(strip.body, null);
});

test("the fake game hands out no pack pictures, and its catalog says so", async () => {
    assert.equal((await request(router, "GET", "/api/game/bundle-picture?code=bun_a")).statusCode, 404);
    const { bundles } = (await request(router, "GET", "/api/game/bundles")).body;
    assert.equal(
        bundles.some((bundle) => bundle.picture),
        false
    );
    // Robot Pack, the one without a picture in the game's files, isn't out yet.
    assert.deepEqual(
        bundles.filter((bundle) => bundle.notOutYet).map((bundle) => bundle.code),
        ["bon_q"]
    );
});

test("the fake game's data is the same every time", () => {
    assert.deepEqual(fakeGameData(), fakeGameData());
});

test("a level a test gives the fake game doesn't carry into the next fixture", () => {
    const first = fakeGameData();
    const start = first.gga.Summon[0][0];
    first.gga.Summon[0][0] = start + 5; // a summoning upgrade levelled in one test
    assert.equal(fakeGameData().gga.Summon[0][0], start);
});

test("the fake shows config history but never undoes a change: no copy kept, no file written", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "fake-config-copies-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const copies = join(dir, "config-copies");
    const id = await takeConfigCopy(copies, 'exports.cheatConfig = { unlock: { islands: "x" } };', Date.now());
    const fake = await createFakeApi(undefined, { configCopiesDir: copies });
    const undo = await request(fake.router, "POST", "/api/config-history/undo", { id });
    assert.equal(undo.statusCode, 400);
    assert.deepEqual(readdirSync(copies), [`${id}.js`]);
    assert.deepEqual(readdirSync(dir), ["config-copies"]);
});
