// Pictures the game's graphics card didn't hand over (the server's `again`, a 503 for an <img>): the menu goes on asking
// until it has them, less and less often, and a page that stood without any is read again.
import assert from "node:assert/strict";
import { test } from "node:test";
import TinyRouter from "../src/modules/server/tinyRouter.js";
import { importRepo, loadUi } from "./known-bugs/index.mjs";

await loadUi(new TinyRouter());
const { art, loadArt, watchPictures } = await importRepo("src/ui/services/gamePictures.js");
const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");

// The timers are the test's own, so what follows them is waited for by turns of the event loop.
const turns = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

test("a strip that didn't come is asked for until it does, then its page is read again", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const [realFetch, realImage] = [globalThis.fetch, globalThis.Image];
    t.after(() => ([globalThis.fetch, globalThis.Image] = [realFetch, realImage]));
    globalThis.Image = class {
        decode = async () => {};
    };
    const asked = [];
    let works = false;
    globalThis.fetch = async (url) => {
        const names = new URL(url, "http://menu").searchParams.get("names").split(",");
        asked.push(names.join());
        const pictures = names.map((name) => (name === "None" ? null : { x: 0, width: 1, height: 1 }));
        const body = works ? { png: "data:,", pictures } : { again: true };
        return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    };
    await loadArt("item", ["Late", "None"]);
    assert.equal(art.get("item:Late"), null, "the page isn't held up");
    const before = reloadPlace.rawVal;
    const wait = async (ms) => {
        t.mock.timers.tick(ms);
        await turns();
    };
    // A minute of a failing card: 2, 5, then every 10 seconds.
    for (let s = 0; s < 57; s++) await wait(1000);
    assert.equal(asked.length, 1 + 7, "seldom enough for the game to run on");
    assert.equal(reloadPlace.rawVal, before);
    works = true;
    for (let s = 0; s < 10; s++) await wait(1000);
    assert.ok(art.get("item:Late"));
    assert.equal(art.get("item:None"), null, "a picture the game doesn't have");
    assert.notEqual(reloadPlace.rawVal, before);
    assert.equal(reloadPlace.rawVal.unsure, true, "nothing was undone there");
    const done = asked.length;
    for (let s = 0; s < 30; s++) await wait(1000);
    assert.equal(asked.length, done, "none is asked for once they are all settled");
});

test("a pet's picture that didn't come is asked for until it does; its page hears of one the game doesn't have", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const [realFetch, realListen] = [globalThis.fetch, globalThis.document.addEventListener];
    t.after(() => ([globalThis.fetch, globalThis.document.addEventListener] = [realFetch, realListen]));
    let onError;
    globalThis.document.addEventListener = (type, listener, capture) => {
        assert.deepEqual([type, capture], ["error", true]);
        onError = listener;
    };
    watchPictures();
    let status = 503;
    globalThis.fetch = async () => ({ ok: status === 200, status });
    const pet = (id) => {
        const shown = [];
        const node = {
            tagName: "IMG",
            heard: 0,
            get src() {
                return `http://menu/api/game/pet-picture?id=${id}`;
            },
            set src(url) {
                shown.push(url);
            },
            shown,
            dispatchEvent: () => fail(node),
        };
        return node;
    };
    const fail = (target) => {
        let stopped = false;
        onError({ target, stopPropagation: () => (stopped = true) });
        if (!stopped) target.heard++;
    };
    const [late, twin, none] = [pet(1), pet(1), pet(93)];
    fail(late);
    fail(twin);
    await turns();
    assert.deepEqual([late.shown.length, late.heard], [0, 0], "blank, and its row keeps its box");
    status = 200;
    t.mock.timers.tick(2000);
    await turns();
    assert.deepEqual([late.shown.length, twin.shown.length, late.heard], [1, 1, 0]);
    status = 404;
    fail(none);
    await turns();
    assert.deepEqual([none.shown.length, none.heard], [0, 1]);
});
