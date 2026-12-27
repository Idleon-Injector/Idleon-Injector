// Save copies (#32) on the fake game: the real hook on the game's cloud save, the real server routes, and copies on
// disk in a temporary folder. Done when copies appear and old ones go on schedule, and a restore's writes never hold the
// values that are never rolled back (the page writes them: save-copies-page.test.mjs).
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import zlib from "node:zlib";
import { importRepo, request } from "./known-bugs/index.mjs";
import { createFakeGame } from "./page-shots/fake-game.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const require = createRequire(import.meta.url);
const TinyRouter = require("../src/modules/server/tinyRouter");
const { createGameBridge } = require("../src/modules/game/gameBridge");
const { setupSaveCopyRoutes } = require("../src/modules/server/routes/saveCopies");
const { diffSave, listCopies, pickExpired, pruneCopies, whatStayed, writeCopy } = require("../src/modules/saveCopies");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "save-copies-test-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));
let dirs = 0;
const newDir = () => path.join(root, String(dirs++));

const data = fakeGameData();
const gga = data.gga;
Object.assign(gga, {
    UserInfo: ["Ann", 0, 0],
    GetPlayersUsernames: ["Ann", "Bob"],
    Money: 100,
    Cards: { h: { Bat: 3, Frog: 1 } },
    Lv0: [1, 2, 3],
    StampLevel: [
        [1, 2],
        [3, 4],
    ],
    GemsOwned: 50,
    ServerGemsReceived: 500,
    BundlesReceived: { h: { bun_a: 1 } },
    TimeAway: { h: { GlobalTime: 1000, Forge: 900, Player: 950 } },
    CloudsaveTimer: 10,
    PlayerDATABASE: {
        h: {
            Ann: { h: { Lv0: [1, 2, 3], Money: 1, PlayerAwayTime: 1 } },
            Bob: { h: { Lv0: [4, 5], Money: 7, PlayerAwayTime: 800 } },
        },
    },
});
const game = await createFakeGame(data);

// Every game call the server makes, so a test can see what was written.
const expressions = [];
const evaluate = game.runtime.evaluate;
game.runtime.evaluate = (options) => {
    expressions.push(options.expression);
    return evaluate(options);
};
const writesSent = () =>
    expressions
        .filter((e) => e.startsWith("writeGamePath"))
        .flatMap((e) => JSON.parse(`[${e.slice(e.indexOf("(") + 1, -1)}]`)[0])
        .map((w) => w.path);

// The real hook on the game's cloud save, on a FirebaseStorage whose commitSave answers "saved".
const globals = await importRepo("src/cheats/core/globals.js");
globals.firebase.commitSave = () => "saved";
await importRepo("src/cheats/hooks/firebase.js");
const hooks = await importRepo("src/cheats/core/hooks.js");
hooks.installHooks();

function server(dir = newDir()) {
    const router = new TinyRouter();
    const saveCopies = setupSaveCopyRoutes(router, createGameBridge(game.runtime, "ctx"), dir);
    saveCopies.stop();
    return { router, dir, pull: saveCopies.pullSaveCopy };
}

/** The game cloud-saves, the server takes the copy; returns the copy's id. */
async function cloudSave(app) {
    assert.equal(globals.firebase.commitSave(), "saved", "the game's save goes on as before");
    await app.pull();
    return (await listCopies(app.dir))[0].id;
}

test("the hook on the game's cloud save installs", () => {
    assert.ok(!hooks.getHookFailures().some((f) => f.startsWith("saveCopies")), hooks.getHookFailures().join("\n"));
});

test("a cloud save makes one copy on disk, and nothing more until the next save", async () => {
    const app = server();
    assert.deepEqual((await request(app.router, "GET", "/api/save-copies")).body, { copies: [], warning: null });
    const id = await cloudSave(app);
    await app.pull();
    const { body } = await request(app.router, "GET", "/api/save-copies");
    assert.equal(body.copies.length, 1);
    assert.equal(body.warning, null);
    assert.equal(body.copies[0].id, id);
    assert.equal(body.copies[0].character, "Ann");
    assert.ok(Math.abs(body.copies[0].time - Date.now()) < 60_000);
    assert.deepEqual(
        fs.readdirSync(app.dir).filter((f) => !f.endsWith(".json.gz")),
        [],
        "no temporary file is left"
    );
    const copy = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(app.dir, `${id}.json.gz`))));
    assert.equal(copy.character, "Ann");
    assert.deepEqual(copy.players, ["Ann", "Bob"]);
    assert.deepEqual(copy.save.Cards, { h: { Bat: 3, Frog: 1 } });
    assert.equal(copy.save.ServerGemsReceived, 500);
    assert.equal(copy.save.DNSM, undefined, "the game's caches aren't save data");
    assert.equal(copy.save.CustomLists, undefined, "nor are its static lists");
});

test("a copy leaves out the fields Haxe adds to the game's objects, wherever they sit, and keeps text like them", async () => {
    const { readSave } = await importRepo("src/cheats/core/saveCopy.js");
    const { Cards, Tasks } = gga;
    const closures = { 7: () => {} };
    const text = 'a "__id__":5, text';
    gga.Cards = { h: { Bat: 3, inner: { __id__: 4 } }, __id__: 12, hx__closures__: closures };
    gga.Tasks = [
        { __id__: 1, a: 1 },
        { hx__closures__: closures, b: 2 },
        { c: text, __id__: 3, d: NaN },
    ];
    try {
        const { save } = JSON.parse(readSave());
        assert.deepEqual(save.Cards, { h: { Bat: 3, inner: {} } });
        assert.deepEqual(save.Tasks, [{ a: 1 }, { b: 2 }, { c: text, d: null }]);
    } finally {
        Object.assign(gga, { Cards, Tasks });
    }
});

test("a copy stays valid JSON with Haxe's fields side by side at the start, the middle or the end, or alone", async () => {
    const { readSave } = await importRepo("src/cheats/core/saveCopy.js");
    const { Cards } = gga;
    const fields = { __id__: 5, hx__closures__: { 7: () => {} }, a: 1, b: "x", inner: null };
    // Every order of every choice of those fields; `inner` ends with both markers.
    const orders = (left) => [
        [],
        ...left.flatMap((key) => orders(left.filter((k) => k !== key)).map((o) => [key, ...o])),
    ];
    const make = (keys) =>
        Object.fromEntries(
            keys.map((key) => [key, key === "inner" ? { c: 2, __id__: 6, hx__closures__: {} } : fields[key]])
        );
    const clean = (keys) =>
        Object.fromEntries(
            keys
                .filter((key) => key !== "__id__" && key !== "hx__closures__")
                .map((key) => [key, key === "inner" ? { c: 2 } : fields[key]])
        );
    const shapes = orders(Object.keys(fields));
    try {
        gga.Cards = shapes.map(make);
        assert.deepEqual(JSON.parse(readSave()).save.Cards, shapes.map(clean));
        gga.Cards = { __id__: 1.5, a: 1 };
        assert.deepEqual(JSON.parse(readSave()).save.Cards, gga.Cards, "a number Haxe never writes stays whole");
    } finally {
        gga.Cards = Cards;
    }
});

// Game version 145 saves Daily Gifts and the Resource Fund; the copy keeps them by their game names, as the rest
// (the cloud save calls DailyGifts "DailyGift").
test("a copy has the save parts game version 145 added: Daily Gifts, its plushies and the Resource Fund", async () => {
    const added = { DailyGifts: [[1, 2], [3]], DailyGiftPlush: [0, 1], ResFund: [[5, 0], [2]] };
    Object.assign(gga, added);
    try {
        const app = server();
        const id = await cloudSave(app);
        const copy = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(app.dir, `${id}.json.gz`))));
        for (const [key, value] of Object.entries(added)) assert.deepEqual(copy.save[key], value, key);
    } finally {
        for (const key of Object.keys(added)) delete gga[key];
    }
});

test("retention over 31 days of saves every 4 minutes: the last 24 hours, then the newest copy of each day", () => {
    const now = Date.parse("2026-11-20T12:00:00Z");
    const HOUR = 3600e3;
    const copies = [];
    for (let time = now; time > now - 31 * 24 * HOUR; time -= 4 * 60e3) {
        copies.push({ id: String(time), time, character: "Ann", size: 50_000 });
    }
    const { expired, trimmed } = pickExpired(copies, now);
    const gone = new Set(expired);
    const kept = copies.filter((c) => !gone.has(c.id));
    assert.equal(trimmed, 0);
    assert.ok(
        copies.filter((c) => now - c.time < 24 * HOUR).every((c) => !gone.has(c.id)),
        "every copy of the last 24 hours stays"
    );
    assert.ok(
        kept.every((c) => now - c.time < 30 * 24 * HOUR),
        "nothing older than 30 days stays"
    );
    const older = kept.filter((c) => now - c.time >= 24 * HOUR);
    const days = older.map((c) => new Date(c.time).toDateString());
    assert.equal(new Set(days).size, days.length, "one copy a day after the first 24 hours");
    for (const c of older) {
        const sameDay = copies.filter((o) => new Date(o.time).toDateString() === new Date(c.time).toDateString());
        assert.equal(c.time, Math.max(...sameDay.map((o) => o.time)), "the newest copy of its day");
    }
    assert.equal(kept.length, 360 + older.length);
    assert.ok(older.length >= 28 && older.length <= 30, `${older.length} daily copies`);
    assert.ok(kept.reduce((sum, c) => sum + c.size, 0) < 25e6, "about 20 MB at 50 KB a copy");
});

test("a value the game keeps in another shape while it runs is never restored in its saved shape", () => {
    // OptionsList[11] is 0 in the save and a list in play; CauldronInfo[8] is [] until the game builds it.
    const [group] = diffSave(
        { character: "Ann", save: { OptionsList: [0, [], 0] } },
        { character: "Ann", save: { OptionsList: [[596, 10], [[1, 2]], 7] } }
    );
    assert.deepEqual(
        group.changes.map((c) => [c.path, c.restorable]),
        [
            ["OptionsList[0]", false],
            // An empty list is a list: a character without buffs, say.
            ["OptionsList[1]", true],
            ["OptionsList[2]", true],
        ]
    );
});

test("retention keeps a restore's own copies their 30 days, and drops them last for the size cap", () => {
    const now = Date.parse("2026-11-20T12:00:00Z");
    const DAY = 24 * 3600e3;
    const copy = (id, age, label = null) => ({ id, time: now - age, character: "Ann", size: 40, label });
    const copies = [
        copy("new", 0),
        copy("plain", 3 * DAY - 2000),
        copy("after", 3 * DAY - 1000, { kind: "restored", from: 0, what: "Cards" }),
        copy("before", 3 * DAY, { kind: "before" }),
        copy("old", 31 * DAY, { kind: "before" }),
    ];
    assert.deepEqual(pickExpired(copies, now, 1e6).expired, ["old"], "the newest of their day or not");
    assert.deepEqual(pickExpired(copies.slice(0, 4), now, 120), { expired: ["plain"], trimmed: 1 });
    assert.deepEqual(pickExpired(copies.slice(0, 4), now, 50).expired, ["plain", "before", "after"]);
});

test("retention: over the size cap the oldest copies go first, the newest always stays", () => {
    const now = Date.now();
    const copies = [0, 1, 2, 3].map((i) => ({ id: `c${i}`, time: now - i * 60e3, character: "Ann", size: 40 }));
    assert.deepEqual(pickExpired(copies, now, 100), { expired: ["c3", "c2"], trimmed: 2 });
    assert.deepEqual(pickExpired(copies.slice(0, 1), now, 10), { expired: [], trimmed: 0 });
});

test("retention runs on each new copy and deletes the copies it doesn't keep", async () => {
    const app = server();
    const json = JSON.stringify({ character: "Ann", players: [], save: {} });
    // At noon, so the copies a minute apart are from the same day whenever the test runs.
    const daysAgo = (days) => new Date().setHours(12, 0, 0, 0) - days * 24 * 3600e3;
    const old = daysAgo(40);
    await writeCopy(app.dir, old, json);
    await writeCopy(app.dir, old + 60e3, json);
    const twoDaysAgo = daysAgo(2);
    await writeCopy(app.dir, twoDaysAgo, json);
    await writeCopy(app.dir, twoDaysAgo - 60e3, json);
    fs.writeFileSync(path.join(app.dir, "notes.txt"), "not a copy");
    assert.equal((await listCopies(app.dir)).length, 4);
    await cloudSave(app);
    const left = await listCopies(app.dir);
    assert.deepEqual(
        left.map((c) => c.time),
        [left[0].time, twoDaysAgo],
        "the new copy and the newest of two days ago"
    );
    assert.ok(fs.existsSync(path.join(app.dir, "notes.txt")), "other files are left alone");
    assert.equal(await pruneCopies(app.dir), 0);
});

test("compare lists every difference by save key and marks the values that are never rolled back", async () => {
    const app = server();
    const id = await cloudSave(app);
    gga.Money = 999;
    gga.Cards.h.Bat = 7;
    gga.Cards.h.Owl = 1;
    delete gga.Cards.h.Frog;
    gga.Lv0.push(4);
    gga.StampLevel[0] = [1];
    gga.StampLevel[1] = [3, 4, 5];
    gga.GemsOwned = 0;
    gga.ServerGemsReceived = 900;
    gga.BundlesReceived.h.bun_b = 1;
    gga.TimeAway.h.Forge = 990;
    gga.TimeAway.h.Player = 995;
    gga.CloudsaveTimer = 12;
    gga.PlayerDATABASE.h.Bob.h.Money = 70;
    gga.PlayerDATABASE.h.Bob.h.PlayerAwayTime = 999;
    gga.PlayerDATABASE.h.Ann.h.Money = 2;

    const { statusCode, body } = await request(app.router, "POST", "/api/save-copies/compare", { id });
    assert.equal(statusCode, 200, JSON.stringify(body));
    assert.equal(body.id, id);
    assert.equal(body.character, "Ann");
    const byPath = Object.fromEntries(
        body.groups.flatMap((g) =>
            g.changes.map((c) => [c.path, [g.key, c.copy, c.now, c.neverRestored, c.restorable]])
        )
    );
    const ownProgress = body.groups.flatMap((g) => g.changes.filter((c) => c.onItsOwn).map((c) => c.path));
    assert.deepEqual(
        ownProgress.sort(),
        ["CloudsaveTimer", "PlayerDATABASE.h.Bob.h.PlayerAwayTime", "TimeAway.h.Forge", "TimeAway.h.Player"],
        "the game's own progress is marked"
    );
    assert.deepEqual(byPath, {
        Money: ["Money", 100, 999, false, true],
        "Cards.h.Bat": ["Cards", 3, 7, false, true],
        // Only in the save now: taken away again.
        "Cards.h.Owl": ["Cards", undefined, 1, false, true],
        // Only in the copy: added again.
        "Cards.h.Frog": ["Cards", 1, undefined, false, true],
        // A list that changed its length goes back whole: both saves are from the same game version.
        Lv0: ["Lv0", [1, 2, 3], [1, 2, 3, 4], false, true],
        "StampLevel[0]": ["StampLevel", [1, 2], [1], false, true],
        "StampLevel[1]": ["StampLevel", [3, 4], [3, 4, 5], false, true],
        // Gems were bought since the copy (ServerGemsReceived went up): putting back 50 would lose them.
        GemsOwned: ["GemsOwned", 50, 0, false, false],
        ServerGemsReceived: ["ServerGemsReceived", 500, 900, true, false],
        "BundlesReceived.h.bun_b": ["BundlesReceived", undefined, 1, true, false],
        "TimeAway.h.Forge": ["TimeAway", 900, 990, true, false],
        "TimeAway.h.Player": ["TimeAway", 950, 995, true, false],
        CloudsaveTimer: ["CloudsaveTimer", 10, 12, true, false],
        "PlayerDATABASE.h.Bob.h.Money": ["PlayerDATABASE", 7, 70, false, true],
        "PlayerDATABASE.h.Bob.h.PlayerAwayTime": ["PlayerDATABASE", 800, 999, true, false],
        // Ann is in play: her values are the top-level keys, so her PlayerDATABASE entry isn't compared.
    });
});

/** A stored copy's save, by id. */
const saveOf = (app, id) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(app.dir, `${id}.json.gz`)))).save;
const restore = (app, id, select) => request(app.router, "POST", "/api/save-copies/restore", { id, select });

test("a restore is a fork: a copy before, the values written into the game, a copy after", async () => {
    const app = server();
    const id = await cloudSave(app);
    const copyTime = (await listCopies(app.dir))[0].time;
    const atCopy = { bat: gga.Cards.h.Bat, money: gga.Money, bob: gga.PlayerDATABASE.h.Bob.h.Money };
    const cardsMap = gga.Cards;
    gga.Money = 1;
    gga.Cards.h.Bat = 99;
    gga.PlayerDATABASE.h.Bob.h.Money = 1;

    // Only the cards.
    let res = await restore(app, id, ["Cards"]);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.results, [{ path: "gga.Cards.h.Bat", ok: true }]);
    assert.equal(res.body.ok, true);
    assert.equal(gga.Cards.h.Bat, atCopy.bat);
    assert.equal(gga.Cards, cardsMap, "written into the game's map, not replacing it");
    assert.equal(gga.Money, 1);
    const [after, before] = await listCopies(app.dir);
    assert.deepEqual([after.id, before.id], [res.body.after, res.body.before], "both listed, newest first");
    assert.deepEqual(before.label, { kind: "before" });
    assert.deepEqual(after.label, { kind: "restored", from: copyTime, what: "Cards" });
    assert.equal(saveOf(app, before.id).Cards.h.Bat, 99, "the save as it was before");
    assert.equal(saveOf(app, after.id).Cards.h.Bat, atCopy.bat, "and as it is after");

    // Going back is restoring "Before restore", the same action.
    res = await restore(app, before.id, ["Cards"]);
    assert.equal(res.body.ok, true);
    assert.equal(gga.Cards.h.Bat, 99);
    assert.deepEqual((await listCopies(app.dir))[0].label, { kind: "restored", from: before.time, what: "Cards" });

    // A second click finds nothing left to put back, and makes no copies.
    const copies = (await listCopies(app.dir)).length;
    res = await restore(app, before.id, ["Cards"]);
    assert.deepEqual(res.body, {
        ok: true,
        results: [],
        stayed: [],
        before: null,
        after: null,
        afterError: null,
        cloudSaved: null,
    });
    assert.equal((await listCopies(app.dir)).length, copies);
});

test("Restore all writes everything restorable, the game's own progress too, and never the protected values", async () => {
    const app = server();
    const id = await cloudSave(app);
    const atCopy = { money: gga.Money, bob: gga.PlayerDATABASE.h.Bob.h.Money };
    const protectedNow = () =>
        structuredClone({
            ServerGemsReceived: gga.ServerGemsReceived,
            BundlesReceived: gga.BundlesReceived,
            TimeAway: gga.TimeAway,
            CloudsaveTimer: gga.CloudsaveTimer,
            BobAway: gga.PlayerDATABASE.h.Bob.h.PlayerAwayTime,
        });
    gga.Money = atCopy.money + 5;
    gga.PlayerDATABASE.h.Bob.h.Money = atCopy.bob + 5;
    gga.ServerGemsReceived += 100;
    gga.BundlesReceived.h.bun_c = 1;
    gga.TimeAway.h.Forge += 50;
    gga.CloudsaveTimer += 1;
    gga.PlayerDATABASE.h.Bob.h.PlayerAwayTime += 50;
    const before = protectedNow();

    expressions.length = 0;
    const res = await restore(app, id, "all");
    assert.equal(res.body.ok, true, JSON.stringify(res.body));
    assert.equal(gga.Money, atCopy.money);
    assert.equal(gga.PlayerDATABASE.h.Bob.h.Money, atCopy.bob);
    for (const p of writesSent()) {
        assert.ok(
            !/^gga\.(ServerGemsReceived|BundlesReceived|TimeAway|CloudsaveTimer|GemsOwned)\b/.test(p) &&
                !/PlayerAwayTime$/.test(p),
            `${p} must never be written by a restore`
        );
    }
    assert.deepEqual(protectedNow(), before, "the never-rolled-back values are as they were");
    assert.equal((await listCopies(app.dir))[0].label.what, "all");
});

// #649: the restore took the item and its balls back, and the game side still held them as given.
test("a restore that takes an Event Shop item and its gift back lets the item give again, and going back doesn't", async () => {
    const { readComputed, writePaths } = await importRepo("src/cheats/api/stateAccessors.js");
    gga.CustomLists.h.NinjaInfo = Object.assign([], { 39: ["Omega_Balls_@_Gives_Omega_Balls", "200"] });
    gga.Number2Letter = ["_"];
    gga.OptionsListAccount[311] = "";
    gga.OptionsListAccount[625] = 7;
    const own = () => {
        const { writes } = readComputed("eventShop", "plan", [[0]]).value;
        writePaths(writes.map((write) => ({ ...write, path: `gga.${write.path}` })));
    };
    const app = server();
    const id = await cloudSave(app);
    own();
    assert.equal(gga.OptionsListAccount[625], 17);
    const res = await restore(app, id, ["OptionsListAccount"]);
    assert.equal(res.body.ok, true, JSON.stringify(res.body));
    assert.deepEqual([gga.OptionsListAccount[311], gga.OptionsListAccount[625]], ["", 7]);

    // Back again with "Before restore": the item returns with its balls, so off and on gives no more.
    assert.equal((await restore(app, res.body.before, ["OptionsListAccount"])).body.ok, true);
    assert.deepEqual([gga.OptionsListAccount[311], gga.OptionsListAccount[625]], ["_", 17]);
    gga.OptionsListAccount[311] = "";
    own();
    assert.deepEqual([gga.OptionsListAccount[311], gga.OptionsListAccount[625]], ["_", 17]);

    await restore(app, id, ["OptionsListAccount"]);
    own();
    assert.equal(gga.OptionsListAccount[625], 17, "taken back once more, it gives again");
});

/** The save's lists and maps, in a game of its own version: hats, an item's upgrades, jars, a cog's map in a new slot. */
const withLists = (t) => {
    const StringMap = globals.gameContext["haxe.ds.StringMap"];
    const mapOf = (h) => Object.assign(new StringMap(), { h });
    const added = {
        OptionsListAccount: Object.assign([], { 241: 146 }),
        DoOnceREAL: 412.1,
        Spelunk: Object.assign([], { 13: [0, 0], 46: ["HatA", "HatB"] }),
        Jars: [[1, 0.5]],
        ItemMap: [mapOf({ STR: 5 }), mapOf({})],
        CogMap: [mapOf({ a: 1 })],
        FarmCrop: mapOf({ 1: 10 }),
    };
    const old = Object.fromEntries(Object.keys(added).map((key) => [key, gga[key]]));
    Object.assign(gga, added);
    t.after(() => {
        for (const key of Object.keys(old))
            if (old[key] === undefined) delete gga[key];
            else gga[key] = old[key];
    });
    return { StringMap, mapOf };
};
/** What the lists hold, as a copy keeps it. */
const listsNow = () => JSON.stringify(["Spelunk", "Jars", "ItemMap", "CogMap", "FarmCrop"].map((key) => gga[key]));

test("lists and maps that got longer, shorter or empty go back whole, and Before restore brings them again", async (t) => {
    const { StringMap, mapOf } = withLists(t);
    const app = server();
    const before = listsNow();
    const held = { hats: gga.Spelunk[46], jars: gga.Jars, items: gga.ItemMap[0], cogs: gga.CogMap };
    const id = await cloudSave(app);

    gga.Spelunk[46].push("HatC", "HatD"); // Add all
    gga.Jars.length = 0; // every jar opened
    delete gga.ItemMap[0].h.STR; // another item in the slot
    gga.ItemMap[1].h.LUK = 3;
    gga.CogMap.push(mapOf({ b: 2 }));
    gga.FarmCrop.h[7] = 1;
    delete gga.FarmCrop.h[1];
    const changed = listsNow();

    let res = await restore(app, id, "all");
    assert.equal(res.body.ok, true, JSON.stringify(res.body.results));
    assert.deepEqual(res.body.stayed, []);
    assert.equal(listsNow(), before);
    assert.ok(!("LUK" in gga.ItemMap[1].h), "the key is gone, not empty");
    assert.deepEqual(
        [
            gga.Spelunk[46] === held.hats,
            gga.Jars === held.jars,
            gga.ItemMap[0] === held.items,
            gga.CogMap === held.cogs,
        ],
        [true, true, true, true],
        "written into the game's own lists and maps"
    );

    res = await restore(app, res.body.before, "all");
    assert.equal(res.body.ok, true, JSON.stringify(res.body.results));
    assert.equal(listsNow(), changed);
    assert.ok(gga.CogMap[1] instanceof StringMap, "a map that comes back is one of the game's");

    // One part alone: the hats, nothing else.
    res = await restore(app, id, ["Spelunk"]);
    assert.deepEqual(gga.Spelunk[46], ["HatA", "HatB"]);
    assert.equal(gga.Jars.length, 0);
});

test("a copy from another game version: what the player collected goes back, what the update added stays and is named", async (t) => {
    withLists(t);
    const app = server();
    const id = await cloudSave(app);
    gga.OptionsListAccount[241] = 147;
    gga.DoOnceREAL = 420.1;
    gga.Spelunk[13] = [5, 6, 7]; // a table with a place more
    gga.Spelunk[46].push("HatC");

    const compared = await request(app.router, "POST", "/api/save-copies/compare", { id });
    assert.equal(compared.body.otherGame, true);
    const res = await restore(app, id, "all");
    assert.equal(res.body.ok, true, JSON.stringify(res.body.results));
    assert.deepEqual(gga.Spelunk[46], ["HatA", "HatB"]);
    assert.deepEqual(gga.Spelunk[13], [0, 0, 7], "the place the game reads now is still there");
    assert.deepEqual(
        [gga.OptionsListAccount[241], gga.DoOnceREAL],
        [147, 420.1],
        "the update's one-time changes don't run again"
    );
    assert.deepEqual(res.body.stayed.map(({ key }) => key).sort(), ["Spelunk"]);
});

test("what changed since the copy before passes over one that can't be read", async () => {
    const app = server();
    const first = await cloudSave(app);
    gga.Money += 1;
    const broken = await cloudSave(app);
    const last = await cloudSave(app);
    fs.writeFileSync(path.join(app.dir, `${broken}.json.gz`), "half a file");
    const { body } = await request(app.router, "POST", "/api/save-copies/since", { ids: [last, broken, first] });
    assert.deepEqual(body.since[last].keys, [{ key: "Money", n: 1 }]);
    assert.equal(body.since[broken], null);
    assert.equal(body.since[first].first, true);

    // The oldest one that can be read is the first; one before it that can't still says so.
    const other = server();
    const oldest = await cloudSave(other);
    fs.writeFileSync(path.join(other.dir, `${oldest}.json.gz`), "half a file");
    assert.equal(
        (await request(other.router, "POST", "/api/save-copies/since", { ids: [oldest] })).body.since[oldest],
        null
    );
});

test("a value the game moves by itself is named when its write failed, and only then", () => {
    const groups = [{ key: "Exp0", changes: [{ path: "Exp0[0]", onItsOwn: true, restorable: true }] }];
    assert.deepEqual(whatStayed(groups, "all"), []);
    assert.deepEqual(whatStayed(groups, "all", new Set(["Exp0[0]"])), [{ key: "Exp0", n: 1 }]);
});

test("after a restore the game saves to the cloud at once, and the answer says whether it got through", async (t) => {
    const app = server();
    const id = await cloudSave(app);
    const answers = [];
    game.runtime.evaluate = (options) => {
        if (options.expression !== "saveNow()") return evaluate(options);
        answers.push(gga.Money);
        return Promise.resolve({ result: { value: game.saves } });
    };
    t.after(() => {
        game.runtime.evaluate = (options) => (expressions.push(options.expression), evaluate(options));
        delete game.saves;
    });
    const money = gga.Money;
    for (const [said, through] of [
        ["saved", true],
        ["internet", false], // offline
        ["nothing", false], // cloud saves are off (cloudz)
    ]) {
        game.saves = said;
        gga.Money = money + 1;
        assert.equal((await restore(app, id, "all")).body.cloudSaved, through, said);
    }
    assert.deepEqual(answers, [money, money, money], "asked once each, after the values were back");
});

test("a character made since the copy is never taken away, and is named", async (t) => {
    const app = server();
    const id = await cloudSave(app);
    gga.PlayerDATABASE.h.Cat = { h: { Money: 3 } };
    t.after(() => delete gga.PlayerDATABASE.h.Cat);
    const res = await restore(app, id, "all");
    assert.equal(gga.PlayerDATABASE.h.Cat.h.Money, 3);
    assert.deepEqual(res.body.stayed, [{ key: "PlayerDATABASE", n: 1 }]);
});

test("a broken backup file and one from another account are refused with a reason, and nothing is written", async () => {
    const app = server();
    const id = await cloudSave(app);
    const file = path.join(app.dir, `${id}.json.gz`);
    const whole = fs.readFileSync(file);
    gga.Money += 5;
    expressions.length = 0;
    const broken = [whole.subarray(0, 60), Buffer.from("not a backup"), Buffer.alloc(0), zlib.gzipSync("null")];
    for (const bytes of broken) {
        fs.writeFileSync(file, bytes);
        const res = await restore(app, id, "all");
        assert.equal(res.statusCode, 404);
        assert.equal(res.body.error, "This backup's file is broken. Pick another one.");
    }
    fs.writeFileSync(file, zlib.gzipSync(JSON.stringify({ character: "Zed", players: ["Zed"], save: { Money: 1 } })));
    const res = await restore(app, id, "all");
    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /^This backup is from another account/);
    assert.deepEqual(writesSent(), []);
});

test("a selection matching only protected values has nothing to restore", async () => {
    const app = server();
    const id = await cloudSave(app);
    gga.ServerGemsReceived += 1;
    gga.TimeAway.h.Forge += 1;
    expressions.length = 0;
    const res = await restore(app, id, [
        "ServerGemsReceived",
        "TimeAway",
        "BundlesReceived",
        "CloudsaveTimer",
        "PlayerDATABASE",
    ]);
    // TimeAway is what the game moves by itself: not named.
    assert.deepEqual(res.body, {
        ok: true,
        results: [],
        stayed: [{ key: "ServerGemsReceived", n: 1 }],
        before: null,
        after: null,
        afterError: null,
        cloudSaved: null,
    });
    assert.deepEqual(writesSent(), []);
});

test("gems bought since a copy: its GemsOwned and gem purchases are kept; without, they can be put back", async () => {
    const app = server();
    const id = await cloudSave(app);
    const gems = gga.GemsOwned;
    gga.GemsOwned += 300;
    let res = await request(app.router, "POST", "/api/save-copies/compare", { id });
    let change = res.body.groups.find((g) => g.key === "GemsOwned").changes[0];
    assert.deepEqual([change.restorable, change.gemsBought], [true, false], "gems spent or cheated, none bought");

    gga.ServerGemsReceived += 300;
    res = await request(app.router, "POST", "/api/save-copies/compare", { id });
    change = res.body.groups.find((g) => g.key === "GemsOwned").changes[0];
    assert.deepEqual([change.restorable, change.gemsBought], [false, true]);
    res = await restore(app, id, ["GemsOwned"]);
    assert.deepEqual(res.body.results, []);
    assert.equal(gga.GemsOwned, gems + 300);
    gga.GemsOwned = gems;
});

test("a gem bought between the plan and the write refuses the restore, and the gems stay", async () => {
    const app = server();
    const id = await cloudSave(app);
    const gems = gga.GemsOwned;
    gga.GemsOwned += 300;
    gga.Money += 7;
    const money = gga.Money;
    const real = game.runtime.evaluate;
    game.runtime.evaluate = (options) => {
        if (options.expression.startsWith("writeGamePaths(")) gga.GemsOwned += 50;
        return real(options);
    };
    let res;
    try {
        res = await restore(app, id, ["GemsOwned", "Money"]);
    } finally {
        game.runtime.evaluate = real;
    }
    assert.equal(res.body.ok, false);
    assert.ok(
        res.body.results.every((r) => !r.ok && r.error === "changed since"),
        JSON.stringify(res.body)
    );
    assert.equal(gga.GemsOwned, gems + 350, "the bought gems stay");
    assert.equal(gga.Money, money, "and nothing else is written");
    assert.equal(res.body.after, null);
    gga.GemsOwned = gems;
});

// CodeRabbit on #318: what changed since the copy before is worked out again once retention deleted that one.
test("what a copy changed follows the copy before it, after retention deletes the one in between", async () => {
    const app = server();
    const bat = gga.Cards.h.Bat;
    const ids = [];
    for (const value of [1, 2, 1]) {
        gga.Cards.h.Bat = value;
        ids.push(await cloudSave(app));
        await new Promise((resolve) => setTimeout(resolve, 5)); // each copy its own millisecond
    }
    gga.Cards.h.Bat = bat;
    const since = async () =>
        (await request(app.router, "POST", "/api/save-copies/since", { ids: [ids[2]] })).body.since[ids[2]];
    assert.deepEqual((await since()).keys, [{ key: "Cards", n: 1 }]);
    const middle = fs.readdirSync(app.dir).find((name) => name.startsWith(ids[1]));
    fs.unlinkSync(path.join(app.dir, middle));
    assert.deepEqual((await since()).keys, [], "the same Bat as the copy before it now");
});

// CodeRabbit on #318: the gem values a restore puts back stand or fall together. A gem bought between the plan and
// the write refuses GemsOwned, and with it the gem purchases, so a purchase never goes back without its gems.
test("a gem bought between the plan and the write keeps the gem purchases too", async () => {
    const app = server();
    const kept = gga.GemItemsPurchased;
    gga.GemItemsPurchased = [0, 0, 0];
    const id = await cloudSave(app);
    const gems = gga.GemsOwned;
    gga.GemsOwned -= 20; // spent on the item below
    gga.GemItemsPurchased = [1, 0, 0];
    const real = game.runtime.evaluate;
    game.runtime.evaluate = (options) => {
        if (options.expression.startsWith("writeGamePaths(")) gga.GemsOwned += 50;
        return real(options);
    };
    let res;
    try {
        res = await restore(app, id, ["GemsOwned", "GemItemsPurchased"]);
    } finally {
        game.runtime.evaluate = real;
    }
    assert.equal(res.body.ok, false);
    assert.ok(
        res.body.results.every((r) => !r.ok && r.error === "changed since"),
        JSON.stringify(res.body)
    );
    assert.equal(gga.GemsOwned, gems + 30, "the bought gems stay");
    assert.deepEqual([...gga.GemItemsPurchased], [1, 0, 0], "and so does the purchase");
    gga.GemsOwned = gems;
    gga.GemItemsPurchased = kept;
});

test("a restore that landed says so even when its copy after can't be made", async () => {
    const app = server();
    const id = await cloudSave(app);
    const bat = gga.Cards.h.Bat;
    gga.Cards.h.Bat = 77;
    const real = game.runtime.evaluate;
    let wrote = false;
    game.runtime.evaluate = (options) => {
        if (options.expression.startsWith("writeGamePaths(")) wrote = true;
        else if (wrote && options.expression.startsWith("readSave(")) throw new Error("the game is busy");
        return real(options);
    };
    let res;
    try {
        res = await restore(app, id, ["Cards"]);
    } finally {
        game.runtime.evaluate = real;
    }
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.ok, true);
    assert.ok(res.body.before, "the way back is there");
    assert.equal(res.body.after, null);
    assert.match(res.body.afterError, /busy/);
    assert.equal(gga.Cards.h.Bat, bat);
});

test("two quick restores each get their own before-copy, taken after the first restore", async () => {
    const app = server();
    const id = await cloudSave(app);
    const atCopy = { bat: gga.Cards.h.Bat, money: gga.Money };
    gga.Cards.h.Bat = 55;
    gga.Money = 2;
    const [first, second] = await Promise.all([restore(app, id, ["Cards"]), restore(app, id, ["Money"])]);
    assert.notEqual(first.body.before, second.body.before);
    assert.equal(saveOf(app, first.body.before).Cards.h.Bat, 55);
    assert.equal(saveOf(app, second.body.before).Cards.h.Bat, atCopy.bat, "the second one starts from the first's");
    assert.equal(saveOf(app, second.body.before).Money, 2);
    assert.equal(gga.Money, atCopy.money);
});

test("compare and restore refuse a copy taken while playing another character", async () => {
    const app = server();
    const id = await cloudSave(app);
    gga.UserInfo[0] = "Bob";
    try {
        for (const route of ["compare", "restore"]) {
            expressions.length = 0;
            const res = await request(app.router, "POST", `/api/save-copies/${route}`, { id, select: "all" });
            assert.equal(res.statusCode, 409);
            assert.match(res.body.error, /taken while playing Ann/);
            assert.deepEqual(writesSent(), []);
        }
    } finally {
        gga.UserInfo[0] = "Ann";
    }
});

test("bad requests: an unknown or malformed id, or a bad selection", async () => {
    const app = server();
    const id = await cloudSave(app);
    for (const body of [{}, { id: "../../config.custom" }, { id: "2026-01-01T00-00-00-000Z_Nobody" }]) {
        const res = await request(app.router, "POST", "/api/save-copies/compare", body);
        assert.ok([400, 404].includes(res.statusCode), JSON.stringify(res.body));
    }
    for (const select of [undefined, "some", [], [""], [1]]) {
        const res = await request(app.router, "POST", "/api/save-copies/restore", { id, select });
        assert.equal(res.statusCode, select?.length === 0 ? 200 : 400, `select ${JSON.stringify(select)}`);
    }
});

test("a copy that can't be written shows a warning, and the game and the next copy go on", async () => {
    const blocked = newDir();
    fs.writeFileSync(blocked, "a file where the folder should be");
    const app = server(blocked);

    assert.equal(globals.firebase.commitSave(), "saved");
    await app.pull();
    let { body } = await request(app.router, "GET", "/api/save-copies");
    assert.deepEqual(body.copies, []);
    assert.match(body.warning, /couldn't be written/);

    fs.rmSync(blocked);
    await cloudSave(app);
    ({ body } = await request(app.router, "GET", "/api/save-copies"));
    assert.equal(body.warning, null, "the warning clears once a copy is stored");
    assert.equal(body.copies.length, 1);
});

test("a copy the game side can't make never breaks the game's save, and shows as a warning", async () => {
    const app = server();
    const userInfo = gga.UserInfo;
    delete gga.UserInfo;
    try {
        assert.equal(globals.firebase.commitSave(), "saved");
    } finally {
        gga.UserInfo = userInfo;
    }
    await app.pull();
    const { body } = await request(app.router, "GET", "/api/save-copies");
    assert.deepEqual(body.copies, []);
    assert.match(body.warning, /couldn't be made/);
});

test("without the game (closed, or before the cheats are in), pulling does nothing", async () => {
    const router = new TinyRouter();
    const bridge = createGameBridge(
        { evaluate: async () => ({ result: {}, exceptionDetails: { text: "gone" } }) },
        "ctx"
    );
    const app = setupSaveCopyRoutes(router, bridge, newDir());
    app.stop();
    await app.pullSaveCopy();
    assert.deepEqual((await request(router, "GET", "/api/save-copies")).body, { copies: [], warning: null });
});
