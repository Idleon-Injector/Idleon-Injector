// Pictures the game's graphics card didn't hand over (the server's `again`, a 503 for an <img>): the menu goes on asking
// until it has them, less and less often, and a page that stood without any is read again.
import assert from "node:assert/strict";
import { test } from "node:test";
import TinyRouter from "../src/modules/server/tinyRouter.js";
import { importRepo, loadUi } from "./known-bugs/index.mjs";

await loadUi(new TinyRouter());
const { art, artReady, loadArt, watchPictures } = await importRepo("src/ui/services/gamePictures.js");
const { setClosedInGame } = await importRepo("src/ui/state/onScreen.js");
const { reloadPlace, startChangeLog } = await importRepo("src/ui/services/changeLog.js");
const { running } = await importRepo("src/ui/services/api.js");
const { useAccountLoad } = await importRepo("src/ui/components/views/account/accountLoadPolicy.js");

// The timers are the test's own, so what follows them is waited for by turns of the event loop.
const turns = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** The test's own clock, one second a step; what follows each comes to its end. */
const useClock = (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    return async (seconds) => {
        for (let s = 0; s < seconds; s++) {
            t.mock.timers.tick(1000);
            await turns();
        }
    };
};
/**
 * The game's strips: `failing` names the pictures the card doesn't hand over now, `late` the monsters not loaded yet, `none`
 * what the game has no picture of; `asked` each strip asked for. After a failure the server rests for a second.
 */
const useStrips = (t) => {
    const [realFetch, realImage] = [globalThis.fetch, globalThis.Image];
    t.after(() => ([globalThis.fetch, globalThis.Image] = [realFetch, realImage]));
    globalThis.Image = class {
        decode = async () => {};
    };
    const game = { failing: new Set(), late: new Set(), none: new Set(), asked: [], hold: null };
    globalThis.fetch = async (url) => {
        const names = new URL(url, "http://menu").searchParams.get("names").split(",");
        game.asked.push(names.join());
        if (game.rests) return Response.json({ again: "rest" });
        const again = names.some((name) => game.failing.has(name));
        if (again) {
            game.rests = true;
            setTimeout(() => (game.rests = false), 1000);
        }
        await game.hold;
        if (again) return Response.json({ again });
        const pictures = names.map((name) =>
            game.late.has(name) || game.none.has(name) ? null : { x: 0, width: 1, height: 1 }
        );
        const late = names.some((name) => game.late.has(name)) && { again: "monsters" };
        if (!pictures.some(Boolean)) return Response.json(late || null);
        return Response.json({ png: "data:,", pictures, ...late });
    };
    return game;
};
// The menu's state as the places are read from it, and the places read again.
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { default: vanX } = await importRepo("src/ui/vendor/van-x-0.6.3.js");
const menu = vanX.reactive({ activeTab: "" });
startChangeLog(menu, { addEventListener() {} });
const useReadAgain = (t) => {
    const seen = [];
    const { set } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(reloadPlace), "val");
    Object.defineProperty(reloadPlace, "val", {
        configurable: true,
        get: Object.getOwnPropertyDescriptor(Object.getPrototypeOf(reloadPlace), "val").get,
        set(place) {
            seen.push(place.view);
            set.call(this, place);
        },
    });
    t.after(() => {
        delete reloadPlace.val;
        menu.activeTab = "";
    });
    return seen;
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

test("the page read again is each one that stood without the picture, wherever the player went since", async (t) => {
    const wait = useClock(t);
    const game = useStrips(t);
    const seen = useReadAgain(t);
    const names = (from) => Array.from({ length: 41 }, (_, i) => `${from}${i}`);

    // Left for another page while the first strip is out; the second fails.
    game.failing.add("Two40");
    menu.activeTab = "left";
    const load = loadArt("item", names("Two"));
    menu.activeTab = "open";
    await load;
    game.failing.clear();
    await wait(3);
    assert.deepEqual(seen.splice(0), ["left"]);

    // One page waits for the strip another asked for, a third comes once it failed.
    game.failing.add("Both");
    game.hold = new Promise((resolve) => (game.release = resolve));
    menu.activeTab = "first";
    const first = loadArt("item", ["Both"]);
    menu.activeTab = "second";
    const second = loadArt("item", ["Both"]);
    game.release();
    await Promise.all([first, second]);
    const asked = game.asked.length;
    menu.activeTab = "third";
    await loadArt("item", ["Both"]);
    assert.equal(game.asked.length, asked, "it is asked for on its own time already");
    game.failing.clear();
    await wait(5);
    assert.deepEqual(seen.splice(0).sort(), ["first", "second", "third"]);

    // Left before its read came to the pictures at all.
    game.failing.add("Slow");
    menu.activeTab = "slow";
    const page = useAccountLoad({ label: "Slow" });
    let read;
    const run = page.run(async () => {
        await new Promise((resolve) => (read = resolve));
        await loadArt("item", ["Slow"]);
    });
    await turns();
    menu.activeTab = "elsewhere";
    read();
    await run;
    game.failing.clear();
    await wait(5); // to the end: both its pages are read again
    assert.ok(seen.includes("slow"), String(seen));
});

test("rows drawn by a binding that asks for pictures aren't drawn again as the player goes to another page", async (t) => {
    const wait = useClock(t);
    useStrips(t);
    t.after(() => (menu.activeTab = ""));
    let drawn = 0;
    van.derive(() => {
        drawn++;
        void loadArt("item", ["Row"]);
    });
    menu.activeTab = "another";
    await wait(1);
    assert.equal(drawn, 1);
});

test("a page whose pictures came is read again while another picture goes on failing, with no more asks for it", async (t) => {
    const wait = useClock(t);
    const game = useStrips(t);
    const seen = useReadAgain(t);
    game.failing.add("Never").add("Soon");
    menu.activeTab = "stuck";
    await loadArt("item", ["Never"]);
    menu.activeTab = "forge";
    const shown = [];
    const page = useAccountLoad({ label: "Forge" });
    await page.run(async () => {
        await Promise.all([loadArt("item", ["Soon"]), loadArt("item", ["Never"])]);
        shown.push(Boolean(art.get("item:Soon")));
    });
    assert.deepEqual(shown, [false]);
    game.failing.delete("Soon");
    game.asked.length = 0;
    await wait(20);
    assert.ok(seen.includes("forge"));
    assert.deepEqual(shown, [false, true]);
    assert.ok(game.asked.filter((names) => names === "Never").length <= 3, String(game.asked));
    game.failing.clear();
    await wait(11);
});

test("a strip with no answer (the injector starts anew) is asked for until there is one", async (t) => {
    const wait = useClock(t);
    useStrips(t);
    t.mock.method(console, "error", () => {});
    const answers = globalThis.fetch;
    globalThis.fetch = async () => {
        throw new TypeError("Failed to fetch");
    };
    await loadArt("item", ["Cut"]);
    await wait(30);
    globalThis.fetch = answers;
    await wait(10);
    assert.ok(art.get("item:Cut"));
});

test("late pictures read a page again only once no field is being typed in and nothing is being saved", async (t) => {
    const wait = useClock(t);
    const game = useStrips(t);
    const { activeElement } = globalThis.document;
    t.after(() => (globalThis.document.activeElement = activeElement));
    game.failing.add("Quiet");
    menu.activeTab = "quiet";
    t.after(() => (menu.activeTab = ""));
    const saving = van.state(false);
    const page = useAccountLoad({ label: "Quiet", busy: () => saving.val });
    let loads = 0;
    await page.run(async () => {
        loads++;
        await loadArt("item", ["Quiet"]);
    });
    globalThis.document.activeElement = { nodeName: "INPUT", type: "text" };
    game.failing.clear();
    await wait(10);
    assert.ok(art.get("item:Quiet"), "it shows by itself where it can");
    assert.deepEqual([loads, page.pending.val, page.loading.val], [1, false, false], "the field stays on");
    saving.val = true;
    globalThis.document.activeElement = activeElement;
    await wait(3);
    assert.deepEqual([loads, page.pending.val], [1, false], "left, and its value saves");
    saving.val = false;
    running.requests++; // a save its page doesn't count as busy
    await wait(3);
    assert.equal(loads, 1);
    running.requests--;
    await wait(3);
    assert.equal(loads, 2);
});

/** The menu's <img>s of pets and the answers they get: `answer` gives each ask's status, or throws. */
const usePets = (t) => {
    const [realFetch, realListen] = [globalThis.fetch, globalThis.document.addEventListener];
    t.after(() => ([globalThis.fetch, globalThis.document.addEventListener] = [realFetch, realListen]));
    let onError;
    globalThis.document.addEventListener = (type, listener, capture) => {
        assert.deepEqual([type, capture], ["error", true]);
        onError = listener;
    };
    watchPictures();
    const asked = [];
    const pets = { asked, answer: async () => 503, again: true };
    globalThis.fetch = async (url) => {
        asked.push(url);
        const status = await pets.answer(url);
        return { ok: status === 200, status, json: async () => ({ again: pets.again }) };
    };
    const urlOf = (id) => `http://menu/api/game/pet-picture?id=${id}`;
    pets.fail = (target) => {
        let stopped = false;
        if (target.isConnected) onError({ target, stopPropagation: () => (stopped = true) });
        if (!stopped) target.heard++;
    };
    pets.img = (id) => {
        let src = urlOf(id);
        const node = {
            tagName: "IMG",
            isConnected: true,
            heard: 0,
            shown: [],
            style: {},
            addEventListener: (type, listener) => type === "load" && (node.onLoad = () => listener({ target: node })),
            get src() {
                return src;
            },
            set src(url) {
                src = url;
                node.shown.push(url);
            },
            turnTo: (other) => (src = urlOf(other)),
            dispatchEvent: () => pets.fail(node),
        };
        return node;
    };
    return pets;
};

test("a pet's picture that didn't come is asked for until it does; its page hears of one the game doesn't have", async (t) => {
    const wait = useClock(t);
    const pets = usePets(t);
    const [late, twin, none] = [pets.img(1), pets.img(1), pets.img(93)];
    pets.fail(late);
    pets.fail(twin);
    await turns();
    assert.deepEqual([late.shown.length, late.heard], [0, 0], "blank, and its row keeps its box");
    assert.equal(pets.asked.length, 1, "once for a picture, not for each <img>");
    pets.answer = async () => {
        throw new TypeError("Failed to fetch");
    };
    await wait(2);
    assert.deepEqual([late.shown.length, late.heard], [0, 0], "no answer isn't no picture");
    pets.answer = async () => 200;
    await wait(10);
    assert.deepEqual([late.shown.length, twin.shown.length, late.heard], [1, 1, 0]);
    pets.answer = async () => 404;
    pets.fail(none);
    await turns();
    assert.deepEqual([none.shown.length, none.heard], [0, 1]);
});

test("an <img> that got another picture while the answer was out keeps it", async (t) => {
    useClock(t);
    const pets = usePets(t);
    for (const status of [200, 404]) {
        const pet = pets.img(1);
        pets.answer = async () => (pet.turnTo(5), status);
        pets.fail(pet);
        await turns();
        assert.deepEqual([pet.src.slice(-4), pet.shown.length, pet.heard], ["id=5", 0, 0]);
    }
});

test("pictures no page shows any more aren't asked for; a shown one is, once however many <img>s wait", async (t) => {
    const wait = useClock(t);
    const pets = usePets(t);
    const visits = Array.from({ length: 5 }, () => [1, 2, 3].map(pets.img));
    for (const visit of visits) {
        visit.forEach(pets.fail);
        await turns();
        for (const pet of visit) pet.isConnected = false;
    }
    const shown = pets.img(2);
    pets.fail(shown);
    await turns();
    pets.asked.length = 0;
    pets.answer = async () => 200;
    await wait(30);
    assert.deepEqual(pets.asked, [shown.src]);
    assert.equal(shown.shown.length, 1);
    assert.equal(visits[0][0].heard, 1, "its row, shown again, has its name and a Refresh that asks");
});

test("a page left as its picture's ask gets no answer stops none of the asks after it", async (t) => {
    const wait = useClock(t);
    const pets = usePets(t);
    const [left, shown] = [pets.img(1), pets.img(2)];
    pets.fail(left);
    pets.fail(shown);
    await turns();
    pets.answer = async (url) => {
        if (url === shown.src) return 200;
        left.isConnected = false;
        throw new TypeError("Failed to fetch");
    };
    await wait(10);
    assert.deepEqual([left.heard, shown.shown.length], [1, 1]);
});

test("a picture that comes but doesn't show is none: its page hears it, and it isn't asked for without end", async (t) => {
    const wait = useClock(t);
    const pets = usePets(t);
    pets.answer = async () => 200;
    const pet = pets.img(1);
    pets.fail(pet);
    await turns();
    pets.fail(pet); // what it was given doesn't decode
    await wait(30);
    assert.deepEqual([pets.asked.length, pet.heard], [1, 1]);
});

test("monsters the game hasn't loaded are asked for at one pace; no other picture waits for them, nor they for one", async (t) => {
    const wait = useClock(t);
    const game = useStrips(t);
    const seen = useReadAgain(t);
    menu.activeTab = "battles";
    game.late.add("LateMob").add("NoMob");
    game.none.add("NoMob").add("Nobody");
    await loadArt("mob", ["LateMob", "NoMob"]);
    await loadArt("mob", ["Nobody"]);
    for (let i = 0; i < 90; i++) game.late.add(`More${i}`);
    await loadArt("mob", [...game.late].slice(2));
    const asks = (kind) => game.asked.filter((names) => names.startsWith("Card") === (kind === "card")).length;
    game.asked.length = 0;
    const ticks = artReady.rawVal;
    await wait(60);
    assert.equal(asks("mob"), 20, "one ask every 3 seconds stands for them all");
    assert.equal(artReady.rawVal, ticks, "no row is drawn anew for nothing");
    assert.ok(!game.asked.includes("Nobody"), "none is none");

    game.failing.add("Card");
    await loadArt("item", ["Card"]);
    await wait(1);
    game.failing.clear();
    await wait(3);
    assert.ok(art.get("item:Card"), "the card's pictures come meanwhile");
    assert.ok(seen.splice(0).includes("battles"));

    game.failing.add("Card2");
    await loadArt("item", ["Card2"]);
    await loadArt("mob", ["Card3"]); // first asked for while the server rests
    await wait(10);
    game.asked.length = 0;
    await wait(60);
    assert.ok(asks("mob") <= 24, `one that never comes makes no more asks for the others: ${asks("mob")}`);
    assert.ok(asks("card") <= 8, `nor they for it: ${asks("card")}`);
    game.late.clear(); // a character entered
    await wait(6);
    assert.ok(art.get("mob:LateMob") && art.get("mob:More89"));
    assert.equal(art.get("mob:NoMob"), null);
    assert.ok(seen.includes("battles"), "its page is read again");
    game.failing.clear();
    await wait(12);
    assert.ok(art.get("item:Card2"));
    game.asked.length = 0;
    await wait(30);
    assert.deepEqual(game.asked, []);
});

test("nothing is asked for again behind a closed menu; it goes on once the menu is open", async (t) => {
    const wait = useClock(t);
    const game = useStrips(t);
    t.after(() => setClosedInGame(false));
    game.late.add("Closed");
    await loadArt("mob", ["Closed"]);
    setClosedInGame(true);
    game.asked.length = 0;
    await wait(30);
    assert.deepEqual(game.asked, []);
    game.late.clear();
    setClosedInGame(false);
    await wait(4);
    assert.ok(art.get("mob:Closed"));
});

test("a strip that came in part keeps what came, and only the rest is asked for", async (t) => {
    const wait = useClock(t);
    const game = useStrips(t);
    game.late.add("Rest");
    await loadArt("mob", ["Here", "Rest"]);
    const here = art.get("mob:Here");
    assert.ok(here);
    game.asked.length = 0;
    // Once loaded, the card can still fail: it is the card's to wait for from then on.
    game.late.clear();
    game.failing.add("Rest");
    await wait(4);
    game.failing.clear();
    await wait(4);
    assert.ok(art.get("mob:Rest"));
    assert.equal(art.get("mob:Here"), here);
    assert.deepEqual(game.asked, ["Rest", "Rest"]);
});

test("pets shown at character select stay blank, asked for one at a time, and come soon after a character enters", async (t) => {
    const wait = useClock(t);
    const pets = usePets(t);
    pets.again = "monsters";
    const shown = Array.from({ length: 30 }, (_, i) => pets.img(i));
    shown.forEach(pets.fail);
    await turns();
    pets.asked.length = 0;
    await wait(60);
    assert.equal(pets.asked.length, 20);
    assert.ok(shown.every((pet) => pet.heard === 0 && pet.shown.length === 0));
    assert.ok(
        shown.every((pet) => pet.style.visibility === "hidden"),
        "no torn picture"
    );
    pets.answer = async (url) => (url.endsWith("id=3") ? 404 : 200);
    await wait(4);
    assert.deepEqual([shown[0].shown.length, shown[29].shown.length, shown[3].heard], [1, 1, 1]);
    shown[0].onLoad();
    assert.deepEqual([shown[0].style.visibility, shown[3].style.visibility], ["", ""]);
    pets.asked.length = 0;
    await wait(30);
    assert.deepEqual(pets.asked, []);
});
