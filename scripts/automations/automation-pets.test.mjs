// Automation, World 1 › Pets: "automation pets" pulls the daily free pet with the game's own freeCompanionBox once the
// game's timer allows it, from the box picked on its page, and makes the free event wish during an event; each has its
// own switch. It waits with pet storage full, in the pet room or the wish menu, and before a character is in game.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

const MINUTE = 60e3;
const HOUR = 60 * MINUTE;
// The game's pet data, as firebase.js answers it: remaining times in ms (-1 until the data loads).
let game;
// The game's clock moves on two hours with each setup, so a pull or request from an earlier test is long over.
let clock = 1e9;
const calls = [];
const firebase = context.FirebaseStorage;
const setGame = ({
    pets = 10,
    storage = 0,
    daily = 0,
    wish = HOUR,
    guarantee = 10,
    event = false,
    box = null,
    gameBox = 0,
    pull = true,
    wishes = true,
    map = 3,
    menu = 0,
    scene = "Town",
} = {}) => {
    game = { pets: Array.from({ length: pets }, (_, i) => `${i % 5},0,0,0`), storage, daily, wish, guarantee, event };
    calls.length = 0;
    context["com.stencyl.Engine"].engine.scene = { name: scene };
    context["scripts.ActorEvents_345"]._customBlock_eventStatus = () => (game.event ? "On" : "NahOff");
    Object.assign(firebase, {
        getCompanionInfoMe: () => game.pets,
        getStorage: () => game.storage,
        getFreeCompanionRemainingTime: () => game.daily,
        getFreeCompanionRemainingTimeDaily: () => game.wish,
        getCompanionGuarantee: (box) => (box === 501 ? game.guarantee : 0),
        freeCompanionBox: (series) => calls.push(series),
    });
    Object.assign(gga.CustomLists.h, {
        MapName: Object.assign(Array(50).fill("Other"), { 3: "Town", 41: "Pet_Room" }),
        CompanionDB: Object.assign([], { 47: ["babyBoa", "+{% thing", 5, 0, 0, 0, 0, 0, 0, 0, 0, 9] }),
    });
    gga.MonsterDefinitionsGET.h.babyBoa = { h: { Name: "Baby_Boa" } };
    const ola = Array(700).fill(0);
    ola[351] = gameBox;
    state.updateCheatConfig({
        automation: {
            pets: [
                { id: "daily", on: pull, ...(box && { box }) },
                { id: "wish", on: wishes },
            ],
        },
    });
    Object.assign(gga, {
        CurrentMap: map,
        MenuType2: menu,
        OptionsListAccount: ola,
        TimeAway: { h: { GlobalTime: (clock += 7200) } },
        DNSM: { h: { CompanionBon: { h: { 1: 3 } }, CompanionLVz: { h: { 1: 0 } } } },
    });
};
// The server's answer to a pull: the pet joins the list and the timer starts again.
const answer = (entry = "47,0,0,0") => {
    game.pets = [...game.pets, entry];
    game.daily = 23 * HOUR;
};
const pets = () => getAutomations().find(({ id }) => id === "w1.automation.pets");
// What the overview and the Pets page show: the automation's status while it runs.
const status = () => readComputed("automation", "list").value.find(({ id }) => id === "w1.automation.pets").status;
const tick = () => mock.timers.tick(10000);
const later = (ms) => {
    gga.TimeAway.h.GlobalTime += ms / 1000;
};
const turnOn = async () => {
    if (!pets().on) assert.equal((await cheat("automation pets")).ok, true);
};
const turnOff = async () => {
    if (pets().on) await cheat("automation pets");
};
// A fresh ready window: the timers move on once, so nothing sent in an earlier test still counts.
const fresh = async (options) => {
    setGame({ daily: HOUR, wish: HOUR });
    await turnOn();
    tick();
    await turnOff();
    setGame(options);
};

test("off, it pulls nothing and has no status", async () => {
    await fresh();
    tick();
    tick();
    assert.deepEqual(calls, []);
    assert.equal(status(), null);
});

test("before the timer is up it waits and says when, in hours and minutes rounded up", async () => {
    await fresh({ daily: 4 * HOUR + 11 * MINUTE + 30e3 });
    await turnOn();
    tick();
    assert.deepEqual(calls, []);
    assert.equal(status(), "Next free pull in 4h 12m.");
    game.daily = 12 * MINUTE;
    assert.equal(status(), "Next free pull in 12m.");
    game.daily = HOUR;
    assert.equal(status(), "Next free pull in 1h 0m.");
    await turnOff();
});

test("a ready pull goes once to the box picked on the page, whatever the game's pet menu has picked", async () => {
    // The current set by default, with Legacy picked in the game.
    await fresh({ gameBox: 1 });
    await turnOn();
    tick();
    assert.deepEqual(calls, [4]);
    answer();
    tick();
    // The next window, with Legacy picked on the page in between.
    state.updateCheatConfig({
        automation: {
            pets: [
                { id: "daily", on: true, box: "legacy" },
                { id: "wish", on: true },
            ],
        },
    });
    gga.OptionsListAccount[351] = 0;
    game.daily = 0;
    tick();
    assert.deepEqual(calls, [4, 0]);
    await turnOff();
});

test("with the free pet switched off it pulls nothing and says so; the wish still goes", async () => {
    await fresh({ pull: false, wish: 0, event: true });
    await turnOn();
    tick();
    assert.deepEqual(calls, [5]);
    assert.equal(status(), "Free pet switched off.");
    await turnOff();
});

test("with the event wish switched off only the free pet goes", async () => {
    await fresh({ wishes: false, wish: 0, event: true });
    await turnOn();
    tick();
    answer();
    tick();
    tick();
    assert.deepEqual(calls, [4]);
    await turnOff();
});

test("a slow server answer doesn't cause a second pull; the next window does", async () => {
    await fresh();
    await turnOn();
    tick();
    tick();
    tick();
    assert.deepEqual(calls, [4]);
    // Off and on while the server is still answering doesn't send another either.
    await turnOff();
    await turnOn();
    tick();
    assert.deepEqual(calls, [4]);
    // Nor a server that takes minutes.
    later(5 * MINUTE);
    tick();
    assert.deepEqual(calls, [4]);
    answer();
    tick();
    game.daily = 0;
    tick();
    assert.deepEqual(calls, [4, 4]);
    await turnOff();
});

test("with pet storage full it waits and says so; storage counts at least 120", async () => {
    await fresh({ pets: 120, storage: 100 });
    await turnOn();
    tick();
    assert.deepEqual(calls, []);
    assert.equal(status(), "Pet storage is full.");
    game.storage = 121;
    assert.equal(status(), "Free pull ready.");
    tick();
    assert.deepEqual(calls, [4]);
    await turnOff();
});

test("in the pet room, in the wish menu, or before a character is in game, a ready pull waits", async () => {
    for (const place of [{ map: 41 }, { menu: 74 }, { scene: "PlayerSelect" }, { scene: "TitleScreen" }]) {
        await fresh(place);
        await turnOn();
        tick();
        assert.deepEqual(calls, [], JSON.stringify(place));
        assert.equal(status(), "Free pull ready.");
        await turnOff();
    }
    // Leaving the pet room lets it go.
    await fresh({ map: 41 });
    await turnOn();
    tick();
    gga.CurrentMap = 3;
    tick();
    assert.deepEqual(calls, [4]);
    await turnOff();
});

test("before the pet data loads it pulls nothing", async () => {
    await fresh({ daily: -1, wish: -1, event: true });
    await turnOn();
    tick();
    assert.deepEqual(calls, []);
    assert.equal(status(), "Waiting for a character to be in game");
    await turnOff();
});

test("the pulled pet shows by name for an hour, then the next pull's time", async () => {
    await fresh();
    await turnOn();
    tick();
    // Off and on before the pet arrives: it is still noted, its bonus too.
    await turnOff();
    await turnOn();
    answer();
    tick();
    assert.equal(status(), "Pulled Baby Boa 0m ago.");
    assert.equal(gga.DNSM.h.CompanionBon.h[47], 5);
    later(25 * MINUTE);
    assert.equal(status(), "Pulled Baby Boa 25m ago.");
    later(35 * MINUTE);
    assert.match(status(), /^Next free pull in /);
    await turnOff();
});

test("a pulled pet gives its bonus at once, as the game's tables give it after a map change", async () => {
    await fresh();
    await turnOn();
    tick();
    assert.equal(gga.DNSM.h.CompanionBon.h[47], undefined);
    answer();
    tick();
    assert.equal(gga.DNSM.h.CompanionBon.h[47], 5);
    assert.equal(gga.DNSM.h.CompanionLVz.h[47], 0);
    // Pets already owned keep theirs.
    assert.equal(gga.DNSM.h.CompanionBon.h[1], 3);
    await turnOff();
    // A Pets+ pet (column 4 is 1) gives its upgraded bonus, column 11, over the plain one of a kind already owned.
    await fresh();
    Object.assign(gga.DNSM.h.CompanionBon.h, { 47: 5 });
    Object.assign(gga.DNSM.h.CompanionLVz.h, { 47: 0 });
    await turnOn();
    tick();
    answer("47,0,0,0,1");
    tick();
    assert.equal(gga.DNSM.h.CompanionBon.h[47], 9);
    assert.equal(gga.DNSM.h.CompanionLVz.h[47], 1);
    // A plain one of a kind already owned changes nothing.
    gga.DNSM.h.CompanionBon.h[1] = 3;
    game.daily = 0;
    later(2 * MINUTE);
    tick();
    answer("1,0,0,0");
    tick();
    assert.equal(gga.DNSM.h.CompanionBon.h[1], 3);
    assert.equal(gga.DNSM.h.CompanionBon.h[47], 9);
    await turnOff();
    // Gone to character select before the pet arrived: the game has no tables there, and the next map fills them.
    await fresh();
    await turnOn();
    tick();
    context["com.stencyl.Engine"].engine.scene = { name: "PlayerSelect" };
    gga.DNSM = { h: {} };
    answer();
    tick();
    assert.equal(pets().error, null);
    assert.equal(status(), "Pulled Baby Boa 0m ago.");
    await turnOff();
});

test("the free event wish goes once during an event, not without one or at the guarantee's 80", async () => {
    await fresh({ daily: HOUR, wish: 0, event: true });
    await turnOn();
    tick();
    tick();
    assert.deepEqual(calls, [5]);
    await turnOff();

    for (const gates of [{ event: false }, { guarantee: 80 }, { wish: 5 * MINUTE }, { pets: 120 }]) {
        await fresh({ daily: HOUR, wish: 0, event: true, ...gates });
        await turnOn();
        tick();
        assert.deepEqual(calls, [], JSON.stringify(gates));
        await turnOff();
    }
});

test("one request at a time: a wish waits for the pull's pet, and a pull for the wish's answer", async () => {
    await fresh({ wish: 0, event: true });
    await turnOn();
    tick();
    assert.deepEqual(calls, [4]);
    // The server is slow: the timer has moved on, the pet isn't in the list yet.
    game.daily = 23 * HOUR;
    tick();
    assert.deepEqual(calls, [4], "the wish waits");
    game.pets = [...game.pets, "47,0,0,0"];
    tick();
    assert.deepEqual(calls, [4, 5]);
    assert.equal(status(), "Pulled Baby Boa 0m ago.");
    await turnOff();

    // A wish that gives no pet holds the next pull a minute at most.
    await fresh({ daily: HOUR, wish: 0, event: true });
    await turnOn();
    tick();
    assert.deepEqual(calls, [5]);
    game.wish = 23 * HOUR;
    game.daily = 0;
    tick();
    assert.deepEqual(calls, [5]);
    later(2 * MINUTE);
    tick();
    assert.deepEqual(calls, [5, 4]);
    await turnOff();
});

test("while the game's pet lists show the companion cheat's pets it pulls nothing and says why", async () => {
    await fresh();
    state.cheatState.w1.companion = true;
    state.updateCheatConfig({ w1: { companion: { showInGame: true } } });
    await turnOn();
    tick();
    assert.deepEqual(calls, []);
    assert.equal(status(), "Off while the game shows the cheat's pets.");
    // The option alone, with the cheat off, changes nothing.
    state.cheatState.w1.companion = false;
    tick();
    assert.deepEqual(calls, [4]);
    state.updateCheatConfig({ w1: { companion: { showInGame: false } } });
    await turnOff();
});
