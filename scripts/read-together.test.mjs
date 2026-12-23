// The single reads of one tick go to the game as one request (services/api.js), on the real routes and the game's own
// path reader. A batch that fails falls back to single reads, which a page wouldn't show, so these count the requests.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
const { MOST_READS, deleteGga, executeCheatAction, gga, ggaMany, readCList, readComputed, requestLimit } =
    await importRepo("src/ui/services/api.js");
console.error = () => {}; // the failed reads below are asked for

const sent = [];
const realFetch = globalThis.fetch;
const countingFetch = (url, options = {}) => {
    sent.push([url.split("/").pop(), options.body && JSON.parse(options.body)]);
    return realFetch(url, options);
};
beforeEach(() => {
    globalThis.fetch = countingFetch;
    sent.length = 0;
    game.gga.ReadTogether = {
        h: { a: 1, list: [1, 2, 3], numbered: { 0: "x", 1: "y" }, far: Infinity, none: undefined },
    };
});
const routes = () => sent.map(([route]) => route);
const reasonOf = (read) =>
    read.then(
        () => assert.fail("it was read"),
        ({ message }) => message
    );

test("one tick's reads are one request, the same path once", async () => {
    const list = game.gga.CustomLists.h.RANDOlist[0];
    const values = await Promise.all([gga("ReadTogether.a"), readCList("RANDOlist[0]"), gga("ReadTogether.a")]);
    assert.deepEqual(values, [1, JSON.parse(JSON.stringify(list)), 1]);
    assert.deepEqual(sent, [["read-many", { paths: ["gga.ReadTogether.a", "gga.CustomLists.h.RANDOlist[0]"] }]]);
});

test("a read by itself keeps the single route, also when two ask for it", async () => {
    assert.equal(await gga("ReadTogether.a"), 1);
    await Promise.all([gga("ReadTogether.a"), gga("ReadTogether.a")]);
    assert.deepEqual(routes(), ["read", "read"]);
});

test("other kinds of read in the same tick don't split it", async () => {
    await Promise.all([
        gga("ReadTogether.a"),
        readComputed("automation", "list").catch(() => {}),
        gga("ReadTogether.list"),
    ]);
    assert.deepEqual(routes().sort(), ["read", "read-many"]);
});

test("whoever shares a path gets a value of their own", async () => {
    const [one, two, three] = await Promise.all([
        gga("ReadTogether.list"),
        gga("ReadTogether.list"),
        gga("ReadTogether.a"),
    ]);
    one.push(4);
    assert.deepEqual([two, three], [[1, 2, 3], 1]);
});

test("every shape reads the same together as alone", async () => {
    const paths = ["list", "numbered", "far", "none", "missing", "h", "list[9]"].map((name) => `ReadTogether.${name}`);
    const alone = [];
    for (const path of paths) alone.push(await gga(path));
    sent.length = 0;
    assert.deepEqual(await Promise.all(paths.map((path) => gga(path))), alone);
    assert.deepEqual(routes(), ["read-many"]);
    assert.deepEqual(alone.slice(0, 4), [[1, 2, 3], ["x", "y"], null, undefined]);
});

test("a path that can't be read fails only its own caller, for the reason it gives alone", async () => {
    const alone = await reasonOf(gga("NotThere.at.all"));
    const [good, reason, also] = await Promise.all([
        gga("ReadTogether.a"),
        reasonOf(gga("NotThere.at.all")),
        reasonOf(gga("NotThere.at.all")),
    ]);
    assert.deepEqual([good, reason, also], [1, alone, alone]);
});

test("a batch the game can't run says what each read alone would say", async (t) => {
    const { readGamePath, readGamePaths } = game.page;
    t.after(() => Object.assign(game.page, { readGamePath, readGamePaths }));
    game.page.readGamePath = game.page.readGamePaths = () => {
        throw new Error("The game said no");
    };
    const alone = await reasonOf(gga("ReadTogether.a"));
    assert.deepEqual(await Promise.all(["a", "list"].map((name) => reasonOf(gga(`ReadTogether.${name}`)))), [
        alone,
        alone,
    ]);
});

test("reads with no answer in time fail together, once", async (t) => {
    const { timeoutMs } = requestLimit;
    t.after(() => (requestLimit.timeoutMs = timeoutMs));
    requestLimit.timeoutMs = 20;
    globalThis.fetch = (url) => (sent.push([url.split("/").pop()]), new Promise(() => {}));
    const reasons = await Promise.all(["a", "list"].map((name) => reasonOf(gga(`ReadTogether.${name}`))));
    assert.deepEqual(reasons, ["Couldn't load. Try again.", "Couldn't load. Try again."]);
    assert.deepEqual(routes(), ["read-many"], "waiting again for each path would double the wait");
});

for (const [name, change, route] of [
    ["a write", () => gga("ReadTogether.a", 2), "write"],
    ["a write of many", () => ggaMany([{ path: "ReadTogether.a", value: 2 }]), "write-many"],
    ["a delete", () => deleteGga("ReadTogether.a"), "delete"],
    ["a cheat", () => executeCheatAction("wide autoloot", true), "toggle"],
])
    test(`${name} goes after the reads asked for before it, and before the ones after it`, async () => {
        const before = [gga("ReadTogether.a"), gga("ReadTogether.list")];
        const changed = change();
        const after = [gga("ReadTogether.a"), gga("ReadTogether.numbered")];
        assert.deepEqual(routes(), ["read-many", route], "both are on their way before the tick ends");
        assert.equal((await Promise.all(before))[0], 1);
        await Promise.all([changed, ...after]);
        assert.deepEqual(routes(), ["read-many", route, "read-many"]);
    });

test("a read after a save reads the game again: nothing is kept", async () => {
    await Promise.all([gga("ReadTogether.a"), gga("ReadTogether.list")]);
    await gga("ReadTogether.a", 7);
    assert.deepEqual(await Promise.all([gga("ReadTogether.a"), gga("ReadTogether.list")]), [7, [1, 2, 3]]);
    game.gga.ReadTogether.h.a = 8;
    assert.deepEqual(await Promise.all([gga("ReadTogether.a"), gga("ReadTogether.list")]), [8, [1, 2, 3]]);
});

test("a very long list is split, so the game never reads it all in one go", async () => {
    game.gga.ReadTogether.h.many = Array.from({ length: MOST_READS + 5 }, (_, i) => i * 2);
    const values = await Promise.all(game.gga.ReadTogether.h.many.map((_, i) => gga(`ReadTogether.many[${i}]`)));
    assert.deepEqual(values, game.gga.ReadTogether.h.many);
    assert.deepEqual(
        sent.map(([route, { paths }]) => [route, paths.length]),
        [
            ["read-many", MOST_READS],
            ["read-many", 5],
        ]
    );
});
