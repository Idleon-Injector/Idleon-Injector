// A batch write whose `expect` is refused writes none of its unguarded entries (#158): a Star Signs save claims
// signs and moves the star points balance (OptionsListAccount[40], guarded by `expect`) in one batch, so a claim
// can't land without its points. On the fake game, through the real write path.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
const g = game.gga;
const { writeManyVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
// The fake game runs in its own realm, so its arrays are copied before comparing.
const sign = (index) => [...g.StarSignProg[index]];

// The batch a Star Signs save sends: the claims, then the balance it read before them.
const starSignsSave = (read) => [
    { path: "StarSignProg[1]", value: ["_a", 1] },
    { path: "StarSignProg[2]", value: ["_a", 1] },
    { path: "OptionsListAccount[40]", value: read + 6, expect: read },
];

test("a balance refused by its expect leaves the claims unwritten", async () => {
    const saved = [[...g.StarSignProg[1]], [...g.StarSignProg[2]], g.OptionsListAccount[40]];
    g.StarSignProg[1] = ["_", 0];
    g.StarSignProg[2] = ["_", 0];
    g.OptionsListAccount[40] = 10;
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options = {}) => {
        if (String(url).endsWith("/game/gga/write-many")) g.OptionsListAccount[40] = 12; // the game moved it on
        return realFetch(url, options);
    };
    try {
        await assert.rejects(writeManyVerified(starSignsSave(10)), { message: "changed since" });
        assert.deepEqual(sign(1), ["_", 0], "the first claim is not written");
        assert.deepEqual(sign(2), ["_", 0], "the second claim is not written");
        assert.equal(g.OptionsListAccount[40], 12, "the game's balance stays");
    } finally {
        globalThis.fetch = realFetch;
        [g.StarSignProg[1], g.StarSignProg[2], g.OptionsListAccount[40]] = saved;
    }
});

test("a balance that holds saves the claims and the points together", async () => {
    const saved = [[...g.StarSignProg[1]], [...g.StarSignProg[2]], g.OptionsListAccount[40]];
    g.StarSignProg[1] = ["_", 0];
    g.StarSignProg[2] = ["_", 0];
    g.OptionsListAccount[40] = 10;
    try {
        await writeManyVerified(starSignsSave(10));
        assert.deepEqual([sign(1), sign(2), g.OptionsListAccount[40]], [["_a", 1], ["_a", 1], 16]);
    } finally {
        [g.StarSignProg[1], g.StarSignProg[2], g.OptionsListAccount[40]] = saved;
    }
});

// On #650's review: the values landed, but the page's save failed and History didn't have it, so no Undo.
test("a batch whose answer is lost is logged once when the game holds all of it, and fails when it holds a part", async (t) => {
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const realFetch = globalThis.fetch;
    const saved = [g.OptionsListAccount[300], g.OptionsListAccount[301]];
    t.after(() => {
        globalThis.fetch = realFetch;
        [g.OptionsListAccount[300], g.OptionsListAccount[301]] = saved;
    });
    const batch = [
        { path: "OptionsListAccount[300]", value: 41 },
        { path: "OptionsListAccount[301]", value: 42 },
    ];
    let meanwhile = () => {};
    globalThis.fetch = async (url, options) => {
        const answer = await realFetch(url, options);
        if (!String(url).endsWith("/game/gga/write-many")) return answer;
        meanwhile();
        return new Response(JSON.stringify({ error: "The game didn't answer" }), { status: 500 });
    };
    const logged = async () => (await fetchChanges()).actions.flatMap(({ entries }) => entries).length;
    const before = await logged();
    assert.equal((await writeManyVerified(batch)).ok, true);
    assert.equal(await logged(), before + 2);

    meanwhile = () => (g.OptionsListAccount[301] = 5);
    await assert.rejects(writeManyVerified(batch));
    assert.equal(await logged(), before + 2);

    // Whose value a read finds can't be told, so a character's batch isn't read back.
    meanwhile = () => {};
    await assert.rejects(writeManyVerified(batch, { character: g.UserInfo[0] }));
});

// CodeRabbit on #248 (#250): a bulk write that partly failed left the rows whose write landed on their old value.
test("a bulk set that partly fails shows what the game holds on every row it wrote", async () => {
    const { runBulkSet } = await importRepo("src/ui/components/views/account/accountShared.js");
    const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
    const options = g.OptionsListAccount;
    const saved = [options[300], options[301]];
    options[300] = 1;
    Object.defineProperty(options, 301, { get: () => 7, set() {}, configurable: true }); // the game keeps 7
    const states = [van.state(1), van.state(1)];
    try {
        await assert.rejects(
            runBulkSet({
                entries: [300, 301],
                getTargetValue: () => 9,
                getValueState: (_, i) => states[i],
                getPath: (index) => `OptionsListAccount[${index}]`,
            }),
            /Write mismatch/
        );
        assert.deepEqual(
            states.map((state) => state.val),
            [9, 7],
            "the landed row shows 9, the refused one what the game kept"
        );
    } finally {
        Object.defineProperty(options, 301, { value: saved[1], writable: true, configurable: true });
        options[300] = saved[0];
    }
});

// CodeRabbit on #253: a row saved while that read ran, back to the value it showed, kept the read's older value.
test("a row saved while the read after a failed bulk set runs keeps what its own save shows", async () => {
    const { runBulkSet, writeVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
    const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
    const options = g.OptionsListAccount;
    const saved = [options[300], options[301]];
    options[300] = 1;
    Object.defineProperty(options, 301, { get: () => 7, set() {}, configurable: true });
    const states = [van.state(1), van.state(1)];
    const realFetch = globalThis.fetch;
    // The read after the failed write: the row's own save lands while it runs, back to the 1 it shows.
    let written = false;
    globalThis.fetch = async (url, init) => {
        const answer = await realFetch(url, init);
        if (String(url).endsWith("/game/gga/write-many")) written = true;
        else if (written && String(url).endsWith("/game/gga/read-many")) {
            globalThis.fetch = realFetch;
            await writeVerified("OptionsListAccount[300]", 1);
        }
        return answer;
    };
    try {
        await assert.rejects(
            runBulkSet({
                entries: [300, 301],
                getTargetValue: () => 9,
                getValueState: (_, i) => states[i],
                getPath: (index) => `OptionsListAccount[${index}]`,
            })
        );
        assert.equal(states[0].val, 1, "the newer save's value, not the read's 9");
        assert.equal(states[1].val, 7);
    } finally {
        globalThis.fetch = realFetch;
        Object.defineProperty(options, 301, { value: saved[1], writable: true, configurable: true });
        options[300] = saved[0];
    }
});
