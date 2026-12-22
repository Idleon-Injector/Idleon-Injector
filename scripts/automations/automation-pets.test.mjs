// Automation, World 1 › Pets: "automation pets" pulls the daily free pet with the game's own freeCompanionBox once the
// game's timer allows it, from the box picked on its page. It waits with pet storage full, in the pet room, and before a
// character is in game. An old config's { id: "wish" } entry is ignored.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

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
    box = null,
    gameBox = 0,
    pull = true,
    map = 3,
    scene = "Town",
} = {}) => {
    game = { pets: Array.from({ length: pets }, (_, i) => `${i % 5},0,0,0`), storage, daily };
    calls.length = 0;
    context["com.stencyl.Engine"].engine.scene = { name: scene };
    Object.assign(firebase, {
        getCompanionInfoMe: () => game.pets,
        getStorage: () => game.storage,
        getFreeCompanionRemainingTime: () => game.daily,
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
            // The wish entry is an old config's: the event wish is gone, and it does nothing.
            pets: [
                { id: "daily", on: pull, ...(box && { box }) },
                { id: "wish", on: true },
            ],
        },
    });
    Object.assign(gga, {
        CurrentMap: map,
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
    setGame({ daily: HOUR });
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

test("with the free pet switched off it pulls nothing and says so, whatever an old wish entry says", async () => {
    await fresh({ pull: false });
    await turnOn();
    tick();
    tick();
    assert.deepEqual(calls, []);
    assert.equal(status(), "Free pet switched off.");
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

test("in the pet room or before a character is in game, a ready pull waits", async () => {
    for (const place of [{ map: 41, scene: "Pet_Room" }, { scene: "PlayerSelect" }, { scene: "TitleScreen" }]) {
        await fresh(place);
        await turnOn();
        tick();
        assert.deepEqual(calls, [], JSON.stringify(place));
        assert.equal(status(), "Free pull ready.");
        assert.equal(
            standsOf("w1.automation.pets").waiting,
            place.map ? "Waiting for you to leave the pet room" : "Waiting for a character to be in game"
        );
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
    await fresh({ daily: -1 });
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
    assert.equal(didOf("w1.automation.pets")[0], "Pulled the free pet");
    assert.deepEqual(standsOf("w1.automation.pets").picks, [{ what: "switch", on: 1, total: 1 }]);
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

test("one request at a time: a request the server drops holds the next pull a minute at most", async () => {
    await fresh();
    await turnOn();
    tick();
    assert.deepEqual(calls, [4]);
    // The timer moves on, but no pet shows up in the list.
    game.daily = 23 * HOUR;
    tick();
    game.daily = 0;
    tick();
    assert.deepEqual(calls, [4], "the next pull waits for the first one's pet");
    later(2 * MINUTE);
    tick();
    assert.deepEqual(calls, [4, 4]);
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
