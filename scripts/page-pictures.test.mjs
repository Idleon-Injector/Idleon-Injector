// When the pages' own pictures come (services/pagePictures.js): what Home needs is asked for at once, without waiting for
// the sidebar's, and shows together. The pictures are stand-ins: no game picture is ever in the repo or its tests.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
await loadUi(router);
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { art } = await importRepo("src/ui/services/gamePictures.js");
const { askAgain, pagePicture, picturesReady, wantPicture } = await importRepo("src/ui/services/pagePictures.js");

globalThis.Image = class {
    decode() {
        return Promise.resolve();
    }
};
const create = globalThis.document.createElement;
globalThis.document.createElement = (name) => {
    const node = create(name);
    if (name !== "canvas") return node;
    const solid = (x, y, width, height) => ({
        data: new Uint8ClampedArray(width * height * 4).fill(255),
        width,
        height,
    });
    node.getContext = () =>
        new Proxy({}, { get: (_, what) => (what === "getImageData" ? solid : () => {}), set: () => true });
    return node;
};

let asks; // [kind, names, answer()] in the order they were asked
let held; // kinds whose answer waits for answer()
let missing; // names the game has no picture of
router.routes.GET.set("/api/game/pictures", async (req, res) => {
    const query = new URL(req.url, "http://localhost").searchParams;
    const kind = query.get("kind");
    const names = query.get("names").split(",");
    await new Promise((answer) => {
        asks.push([kind, names, answer]);
        if (!held.has(kind)) answer();
    });
    res.json({
        png: "data:,",
        pictures: names.map((name, i) => (missing.has(name) ? null : { x: i * 10, width: 10, height: 10 })),
    });
});
beforeEach(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200)); // the last test's rest is in
    askAgain();
    await new Promise((resolve) => setTimeout(resolve, 100));
    [asks, held, missing] = [[], new Set(), new Set()];
    art.clear();
});
const asked = (kind, name) => asks.find(([one, names]) => one === kind && names.includes(name));
const has = (name) => pagePicture(name, 40) !== null;

test("Home's pictures don't wait for the sidebar's, and each kind is asked without waiting for the other", async () => {
    held.add("page").add("town");
    wantPicture("World 1", 24);
    await until(() => asks.length, "the sidebar's ask");
    wantPicture("item:Sword", 40);
    wantPicture("mob:mushG", 40);
    wantPicture("card:Card1", 40);
    await until(() => asked("item", "Sword") && asked("mob", "mushG") && asked("card", "Card1"), "Home's asks");
    await until(() => has("item:Sword") && has("mob:mushG") && has("card:Card1"), "Home's pictures");
    assert.equal(has("World 1"), false);
    for (const [, , answer] of asks) answer();
    await until(() => has("World 1"), "the sidebar's");
});

test("what was asked for together shows together, once the slowest kind is in", async () => {
    const names = ["item:Shield", "card:Card2", "mob:frogG", "class:7"];
    held.add("mob");
    for (const name of names) wantPicture(name, 40);
    // How many of them each tick could draw.
    const seen = [];
    van.derive(() => (void picturesReady.val, seen.push(names.filter(has).length)));
    await until(() => asked("mob", "frogG") && asked("item", "Shield") && asked("class", "7"), "every kind asked");
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(Math.max(0, ...seen), 0, "none shows by itself");
    asked("mob", "frogG")[2]();
    await until(() => seen.at(-1) === 4, "the pictures");
    assert.deepEqual([...new Set(seen)], [0, 4]);
});

test("a picture the game doesn't have holds nothing up, isn't asked for with every other one, and is asked again", async () => {
    missing.add("Nothing");
    wantPicture("item:Nothing", 40);
    wantPicture("item:Bow", 40);
    await until(() => has("item:Bow"), "the other one");
    assert.equal(has("item:Nothing"), false);
    wantPicture("item:Staff", 40);
    await until(() => has("item:Staff"), "a later one");
    const times = () => asks.filter(([, names]) => names.includes("Nothing")).length;
    assert.equal(times(), 1);
    missing.clear();
    askAgain(); // the game is back
    await until(() => has("item:Nothing"), "it, once the game has it");
    assert.equal(times(), 2);
});

test("once the game was asked often enough, what it lacks is asked for with the next picture a page wants", async () => {
    const later = [];
    const real = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...args) => (ms >= 3000 && ms !== 10000 ? later.push(fn) : real(fn, ms, ...args));
    try {
        missing.add("Late");
        wantPicture("item:Late", 40);
        const times = () => asks.filter(([, names]) => names.includes("Late")).length;
        for (let tries = 1; tries <= 4; tries++) {
            await until(() => times() === tries && later.length, `wait ${tries}`);
            later.pop()();
        }
        await until(() => times() === 5, "the last try");
        await new Promise((resolve) => real(resolve, 100));
        assert.equal(later.length, 0);
        missing.clear();
        wantPicture("item:Axe", 40);
        await until(() => has("item:Axe") && has("item:Late"), "both");
    } finally {
        globalThis.setTimeout = real;
        askAgain();
    }
});
