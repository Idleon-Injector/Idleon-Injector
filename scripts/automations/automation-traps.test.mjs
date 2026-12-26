// Automation › Critter Traps: "automation traps" claims done traps with whoever is in play, without opening the trap
// menu. Once enough traps are done it claims every done trap of every character by the menu's "g" + (8 × character +
// slot) click, with its delete mode off for the claim and put back after, and leaves any open menu as it is. It needs
// the Trapper Drone (TowerInfo[6]) or a character who knows Eagle Eye (talent 310), and waits in a dungeon, while dead
// and out of game.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { getAutomationTraps } = await importRepo("src/cheats/helpers/automation/traps.js");

const DONE = [1, 0, 3600, "Critter1", 10, 0, 3600, 50, 0]; // map, x, elapsed, critter, qty, type, length, exp, rare
const RUNNING = [1, 0, 100, "Critter1", 10, 0, 3600, 50, 0];
const EMPTY = [-1, 0, 0, 0, 0, 0, 0, 0, 0];
const slots = (...traps) => Array.from({ length: 8 }, (_, i) => traps[i] ?? EMPTY);
const talents = (eagleEye) => Object.assign(Array(400).fill(0), { 310: eagleEye });

const claims = [];
let menu;
let dungeon;
const setGame = ({
    characterClass = 1, // a Warrior: any class claims
    drone = 1,
    eagleEye = 0,
    otherEagleEye = 0,
    mine = slots(DONE, RUNNING),
    other = slots(RUNNING, DONE),
} = {}) => {
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    gga.CustomLists.h.MapName = Object.assign(Array(10).fill("Other"), { 3: "Town" });
    claims.length = 0;
    dungeon = -1;
    // The trap menu's actor, never opened: its click claims (it restarts the trap), and in delete mode the same click
    // empties the slot. Like the game's, the claim reads nothing of the menu being open.
    menu = {
        _GenINFO: Object.assign([], { 52: 0 }),
        _TRIGGEREDtext: "hef",
        _customEvent_anotherThing() {
            const n = Number(this._TRIGGEREDtext.slice(1));
            const name = gga.GetPlayersUsernames[Math.floor(n / 8)];
            const traps = name === gga.UserInfo[0] ? gga.PlacedTraps : gga.PlayerDATABASE.h[name].h.PldTraps;
            claims.push({
                text: this._TRIGGEREDtext,
                deleteMode: this._GenINFO[52],
                menus: [gga.MenuType, gga.MenuType2],
            });
            if (this._GenINFO[52] === 1) traps[n % 8] = [...EMPTY];
            else traps[n % 8][2] = 0;
        },
    };
    const player = { behaviors: { getBehavior: (name) => (name === "ActorEvents_20" ? {} : null) } };
    Object.assign(gga, {
        CurrentMap: 3,
        CharacterClass: characterClass,
        TowerInfo: Object.assign(Array(30).fill(0), { 6: drone }),
        SkillLevels: talents(eagleEye),
        UserInfo: ["Habib"],
        GetPlayersUsernames: ["Other", "Habib"],
        PlacedTraps: mine.map((trap) => [...trap]),
        PlayerDATABASE: {
            h: { Other: { h: { PldTraps: other.map((trap) => [...trap]), SkillLevels: talents(otherEagleEye) } } },
        },
        PlayerMoveMaps: [{ h: { Habib: 0 } }],
        OtherPlayers: { h: { Habib: player } },
        PixelHelperActor: Object.assign([], { 8: { behaviors: { getBehavior: () => menu } } }),
        MenuType: 0,
        MenuType2: 0,
    });
    context["scripts.ActorEvents_345"]._customBlock_Dungon = () => dungeon;
};
const traps = () => getAutomations().find(({ id }) => id === "classes.automation.traps");
const tick = () => mock.timers.tick(1000);
const turnOn = async () => {
    if (!traps().on) assert.equal((await cheat("automation traps")).ok, true);
};
const turnOff = async () => {
    if (traps().on) await cheat("automation traps");
};

test("any class claims every done trap of every character in one tick, without opening the menu", async () => {
    setGame();
    await turnOn();
    tick();
    // Other is character 0 (its slot 1 is done), Habib character 1 (its slot 0 is done).
    assert.deepEqual(claims, [
        { text: "g1", deleteMode: 0, menus: [0, 0] },
        { text: "g8", deleteMode: 0, menus: [0, 0] },
    ]);
    assert.deepEqual([gga.MenuType, gga.MenuType2], [0, 0], "no menu opened");
    assert.equal(gga.PlayerDATABASE.h.Other.h.PldTraps[1][2], 0, "the claimed trap restarts, still placed");
    assert.equal(gga.PlacedTraps[0][2], 0);
    assert.equal(gga.PlacedTraps[0][0], 1);
    assert.equal(gga.PlacedTraps[1][2], 100, "a running trap is left alone");
    assert.equal(menu._TRIGGEREDtext, "hef", "the menu's own text is put back");
    assert.equal(traps().status, "Waiting for traps, 0 of 1 done", "short: no autoloot note once nothing is due");
    assert.deepEqual(didOf("classes.automation.traps"), ["Claimed 2 traps"]);
    tick();
    assert.equal(claims.length, 2, "nothing done is left");
    await turnOff();
});

test("with delete mode left on (the drone's remove button), it still claims, then puts the mode back", async () => {
    setGame();
    menu._GenINFO[52] = 1;
    await turnOn();
    tick();
    assert.deepEqual(
        claims.map(({ deleteMode }) => deleteMode),
        [0, 0],
        "each claim with delete mode off"
    );
    assert.equal(gga.PlacedTraps[0][0], 1, "the trap is still placed");
    assert.equal(gga.PlayerDATABASE.h.Other.h.PldTraps[1][0], 1);
    assert.equal(menu._GenINFO[52], 1, "a menu the player has open keeps its mode");
    await turnOff();
});

test("it claims while another menu is open, and leaves that menu as it is", async () => {
    for (const [menuType, menuType2, which] of [
        [1, 0, "Items"],
        [0.1, 2, "the anvil"],
        [0, 32, "the trap menu itself"],
    ]) {
        setGame();
        Object.assign(gga, { MenuType: menuType, MenuType2: menuType2 });
        await turnOn();
        tick();
        assert.equal(claims.length, 2, which);
        assert.deepEqual([gga.MenuType, gga.MenuType2], [menuType, menuType2], `${which} stays open`);
        await turnOff();
    }
});

test("it claims with the Trapper Drone or Eagle Eye on any character, and waits with neither", async () => {
    for (const [game, why] of [
        [{ drone: 0, eagleEye: 3 }, "Eagle Eye on the character in play"],
        [{ drone: 0, otherEagleEye: 3 }, "Eagle Eye on another character"],
        [{ drone: 1 }, "the drone alone"],
    ]) {
        setGame(game);
        await turnOn();
        tick();
        assert.equal(claims.length, 2, why);
        await turnOff();
    }

    setGame({ drone: 0 });
    await turnOn();
    tick();
    assert.deepEqual(claims, []);
    assert.equal(traps().status, "Waiting for the Trapper Drone or Eagle Eye");
    await turnOff();
});

test("dungeons, death and character select claim nothing", async () => {
    for (const [change, status] of [
        [() => (dungeon = 2), "Paused in a dungeon"],
        [() => (gga.PlayerMoveMaps[0].h.Habib = 7), "Paused while the character is dead"],
        [
            () => (context["com.stencyl.Engine"].engine.scene = { name: "PlayerSelect" }),
            "Waiting for a character to be in game",
        ],
        [() => (gga.OtherPlayers.h = {}), "Waiting for a character to be in game"],
    ]) {
        setGame();
        change();
        await turnOn();
        tick();
        assert.deepEqual(claims, [], String(change));
        assert.equal(traps().status, status);
        await turnOff();
    }
});

test("it waits for enough done traps", async () => {
    setGame();
    state.updateCheatConfig({ automation: { trapsMinReady: 3 } });
    await turnOn();
    tick();
    assert.deepEqual(claims, [], "2 done traps are fewer than 3");
    assert.equal(traps().status, "Waiting for traps, 2 of 3 done", "nothing due, so no autoloot note");
    gga.PlacedTraps[1][2] = 3600;
    tick();
    assert.equal(claims.length, 3);
    state.updateCheatConfig({ automation: { trapsMinReady: 1 } });
    await turnOff();
});

test("the autoloot note shows only while a claim is due and wide autoloot is off", async () => {
    setGame();
    await turnOn(); // not ticked yet: the 2 done traps are due
    assert.equal(traps().status, "Claiming 2 traps; critters drop at the player (autoloot off)");
    state.cheatState.wide.autoloot = true;
    assert.equal(traps().status, "Claiming 2 traps", "with wide autoloot they go to the chest");
    state.cheatState.wide.autoloot = false;
    await turnOff();
});

test("the page's read: each character's done and placed traps, and when its next one is done", () => {
    setGame({ mine: slots(DONE, [1, 0, 3000, "Critter1", 10, 0, 3600, 50, 0], RUNNING), other: slots() });
    assert.deepEqual(getAutomationTraps().characters, [
        { name: "Other", done: 0, placed: 0, next: null },
        { name: "Habib", done: 1, placed: 3, next: 600 },
    ]);
    setGame({ mine: slots(DONE) });
    assert.equal(getAutomationTraps().characters[1].next, null, "all done");
    assert.equal(getAutomationTraps().status, "Off");
});

test("with w3 trapping on, the next trap is done sooner by its speed", () => {
    setGame({ mine: slots([1, 0, 3000, "Critter1", 10, 0, 3600, 50, 0]) });
    state.cheatState.w3.trapping = true; // the default speed is t => t * 10
    try {
        assert.equal(getAutomationTraps().characters[1].next, 60, "600 s of trap time take 60 s");
    } finally {
        state.cheatState.w3.trapping = false;
    }
    assert.equal(getAutomationTraps().characters[1].next, 600);
});
