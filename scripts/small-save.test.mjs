// The smaller local save against a copy of the game's own save code: the game's two fixed tables stay out of it, and
// the game reads it, with or without the injector.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { gameLists, importRepo, loadGame } from "./known-bugs/index.mjs";

const { context, gga, state } = await loadGame({ setupDone: false });
const { cheatConfig } = state;
const engine = context["com.stencyl.Engine"].engine;
const KEY = "/play/:mySave";
const errors = [];
console.error = (...args) => errors.push(args.join(" "));

// The browser's store: as the real one, it refuses what no longer fits and keeps nothing of it.
const store = {
    text: null,
    full: false,
    fits: null, // the one text a full store still takes: the one it held
    getItem: (key) => (key === KEY ? store.text : null),
    removeItem: () => (store.text = null),
    setItem(key, text) {
        if (store.full && text !== store.fits) throw new Error("QuotaExceededError");
        store.text = text;
    },
};
globalThis.localStorage = store;

// The game's own code, as far as a save goes (N.js v146).
class SharedObject {
    constructor() {
        this.__localPath = "/play/";
        this.__name = "mySave";
        this.data = store.text ? JSON.parse(store.text) : {};
    }
    flush() {
        const text = JSON.stringify(this.data);
        try {
            store.removeItem(`${this.__localPath}:${this.__name}`);
            store.setItem(`${this.__localPath}:${this.__name}`, text);
        } catch {
            return 1;
        }
        return 0;
    }
}
let shared;
const ATTRIBUTES = ["GemsOwned", "CustomLists", "CustomMaps"];
const Script = {
    saveGame(name, done) {
        for (const key of ATTRIBUTES)
            if (![0, false].includes(engine.savableAttributes.h[key])) shared.data[key] = structuredClone(gga[key]);
        if (shared.flush() === 0) done?.(true);
    },
    loadGame() {
        for (const key of Object.keys(shared.data)) gga[key] = structuredClone(shared.data[key]);
    },
};
const tables = () => ({ CustomLists: { h: { ...gameLists(), Items: ["a", "b"] } }, CustomMaps: { h: { Words: "c" } } });
let fills = false; // what a game update could change; the first tests are such a game, the rest are today's
function SceneEvents10() {}
SceneEvents10.prototype = {
    init() {
        if (fills && gga.DoOnce === 0) Object.assign(gga, tables());
        return "scene";
    },
};

context["com.stencyl.behavior.Script"] = Script;
context["openfl.net.SharedObject"] = SharedObject;
engine.savableAttributes = { h: {} };
globalThis.window = { __idleon_cheats__: context };
await importRepo("src/cheats/core/smallSave.js").catch(() => {});
(await importRepo("src/cheats/core/hooks.js")).installEarlyHooks();
context["scripts.SceneEvents_10"] = SceneEvents10;
context["scripts.SceneEvents_20"] = function SceneEvents20() {};
context["scripts.SceneEvents_20"].prototype = { init() {} };
const { setup } = await importRepo("src/cheats/core/setup.js");

/** The game opens: it fills its tables, then reads the save there is. */
function open() {
    shared = new SharedObject();
    gga.DoOnce = 0;
    gga.CustomLists = { h: {} };
    gga.CustomMaps = { h: {} };
    assert.equal(new context["scripts.SceneEvents_10"]().init(), "scene");
    Script.loadGame();
}
const saved = () => JSON.parse(store.text);

open();
Object.assign(gga, tables()); // what the injector's setup reads
const { hookFailures } = await setup.call(context);
const flush = SharedObject.prototype.flush;

beforeEach(() => {
    cheatConfig.smallSave = true;
    Object.assign(store, { text: null, full: false });
    engine.savableAttributes = { h: {} };
    gga.GemsOwned = 5;
    SharedObject.prototype.flush = flush;
    open();
    errors.length = 0;
});

test("its hooks are on", () => {
    assert.deepEqual(
        hookFailures.filter((line) => line.startsWith("smallSave")),
        []
    );
});

test("a save before the tables are filled is the game's own, and nothing is said", () => {
    Script.saveGame("mySave");
    assert.deepEqual(saved(), { GemsOwned: 5, CustomLists: { h: {} }, CustomMaps: { h: {} } });
    assert.deepEqual(errors, []);
});

test("a game that no longer fills its tables itself saves them as before, and that is said once", () => {
    store.text = JSON.stringify({ GemsOwned: 9, ...tables() });
    open();
    Script.saveGame("mySave");
    Script.saveGame("mySave");
    assert.deepEqual(saved(), { GemsOwned: 9, ...tables() });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /^Small save: /);
});

test("today's game fills its tables at each start", () => {
    fills = true;
    open();
    assert.deepEqual(gga.CustomLists, tables().CustomLists);
});

test("a save while the game has set its tables aside doesn't write the empty ones", () => {
    gga.CustomLists = { h: {} };
    gga.CustomMaps = { h: {} };
    Script.saveGame("mySave");
    assert.deepEqual(saved(), { GemsOwned: 5 });
});

test("a save leaves the game's tables out, and the game goes on with them", () => {
    let done = null;
    Script.saveGame("mySave", (ok) => (done = ok));
    assert.deepEqual(saved(), { GemsOwned: 5 });
    assert.equal(done, true);
    assert.deepEqual(gga.CustomLists, tables().CustomLists);
    assert.deepEqual(engine.savableAttributes.h, {}, "the game's own list of what it saves is as it was");
    assert.deepEqual(errors, []);
});

test("an older full save loads, and the next save is small", () => {
    store.text = JSON.stringify({ GemsOwned: 9, ...tables() });
    open();
    assert.equal(gga.GemsOwned, 9);
    Script.saveGame("mySave");
    assert.deepEqual(saved(), { GemsOwned: 9 });
});

test("the write as the game closes is small too", () => {
    store.text = JSON.stringify({ GemsOwned: 9, ...tables() });
    open();
    shared.flush();
    assert.deepEqual(saved(), { GemsOwned: 9 });
});

test("the game alone reads a small save and has its tables", () => {
    Script.saveGame("mySave");
    cheatConfig.smallSave = false; // from here the game's own code
    gga.GemsOwned = 0;
    open();
    assert.equal(gga.GemsOwned, 5);
    assert.deepEqual({ CustomLists: gga.CustomLists, CustomMaps: gga.CustomMaps }, tables());
});

test("a write that fails keeps the save before it, and says so once", () => {
    Script.saveGame("mySave");
    gga.GemsOwned = 6;
    const before = store.text;
    Object.assign(store, { full: true, fits: before });
    let done = null;
    Script.saveGame("mySave", (ok) => (done = ok));
    Script.saveGame("mySave");
    assert.equal(store.text, before);
    assert.equal(done, null, "the game isn't told it saved");
    assert.equal(errors.length, 1);
});

test("off in the config, the save is the game's own", () => {
    cheatConfig.smallSave = false;
    Script.saveGame("mySave");
    assert.deepEqual(saved(), { GemsOwned: 5, ...tables() });
});

test("without the game's list of what it saves, the save is the game's own", () => {
    const own = { ...tables(), GemsOwned: 5 };
    engine.savableAttributes = null;
    assert.throws(() => Script.saveGame("mySave"), TypeError, "the double itself needs it; the injector adds no error");
    shared.data = own;
    shared.flush();
    assert.deepEqual(saved(), own);
});
