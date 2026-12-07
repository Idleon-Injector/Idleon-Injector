// Automation › Critter Traps: "automation traps" claims done traps the Trapper Drone's way, with whoever is in play.
// Once enough traps are done it opens the trap menu as the drone's collect button does (MenuType2 32, delete mode off),
// then claims every done trap of every character by the menu's "g" + (8 × character + slot) click, and closes it. It
// needs the drone (TowerInfo[6]) or a character who knows Eagle Eye (talent 310), and waits in a dungeon, while dead,
// with a menu open and out of game.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";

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
    // The trap menu, reduced to what the automation relies on: a claim restarts the trap, and in delete mode the
    // same click empties the slot.
    menu = {
        _UIinventoryOn9: Object.assign([], { 44: 0 }),
        _GenINFO: Object.assign([], { 52: 1 }),
        _TRIGGEREDtext: "hef",
        _customEvent_anotherThing() {
            const n = Number(this._TRIGGEREDtext.slice(1));
            const name = gga.GetPlayersUsernames[Math.floor(n / 8)];
            const traps = name === gga.UserInfo[0] ? gga.PlacedTraps : gga.PlayerDATABASE.h[name].h.PldTraps;
            claims.push({ text: this._TRIGGEREDtext, deleteMode: this._GenINFO[52] });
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
        AttackSelected: -1,
    });
    context["scripts.ActorEvents_345"]._customBlock_Dungon = () => dungeon;
};
// The game's side: with MenuType2 at 32, ActorEvents_481 draws the trap menu next frame.
const menuDraws = () => {
    if (gga.MenuType2 === 32) menu._UIinventoryOn9[44] = 1;
};
const traps = () => getAutomations().find(({ id }) => id === "classes.automation.traps");
const tick = () => mock.timers.tick(1000);
const turnOn = async () => {
    if (!traps().on) assert.equal((await cheat("automation traps")).ok, true);
};
const turnOff = async () => {
    if (traps().on) await cheat("automation traps");
};

test("any class opens the trap menu the drone's way and claims every done trap of every character", async () => {
    setGame();
    await turnOn();
    tick();
    assert.equal(gga.MenuType2, 32, "the trap menu, as the drone's collect button opens it");
    assert.equal(menu._GenINFO[52], 0, "with delete mode off");
    assert.equal(gga.AttackSelected, -1, "nothing is cast");
    assert.equal(traps().status.startsWith("Claiming"), true);
    menuDraws();
    menu._GenINFO[52] = 1; // the drone's remove button turns delete mode on after opening
    tick();
    // Other is character 0 (its slot 1 is done), Habib character 1 (its slot 0 is done).
    assert.deepEqual(claims, [
        { text: "g1", deleteMode: 0 },
        { text: "g8", deleteMode: 0 },
    ]);
    assert.equal(gga.PlayerDATABASE.h.Other.h.PldTraps[1][2], 0, "the claimed trap restarts, still placed");
    assert.equal(gga.PlacedTraps[0][2], 0);
    assert.equal(gga.PlacedTraps[0][0], 1);
    assert.equal(gga.PlacedTraps[1][2], 100, "a running trap is left alone");
    assert.equal(menu._TRIGGEREDtext, "hef", "the menu's own text is put back");
    assert.equal(gga.MenuType2, 0, "the menu is closed");
    assert.equal(traps().status, "0 of 1 done · 2 claimed", "short: no autoloot note once nothing is due");
    tick();
    assert.equal(gga.MenuType2, 0, "nothing done is left, so the menu stays closed");
    await turnOff();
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
        assert.equal(gga.MenuType2, 32, why);
        await turnOff();
    }

    setGame({ drone: 0 });
    await turnOn();
    tick();
    assert.equal(gga.MenuType2, 0);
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
        assert.equal(gga.MenuType2, 0, String(change));
        assert.equal(traps().status, status);
        await turnOff();
    }
});

test("it waits for closed menus and enough done traps", async () => {
    for (const change of [() => (gga.MenuType2 = 45), () => (gga.MenuType = 2)]) {
        setGame();
        change();
        await turnOn();
        tick();
        assert.notEqual(gga.MenuType2, 32, String(change));
        assert.equal(traps().status, "2 done · waiting for a closed menu · critters drop at the player (autoloot off)");
        await turnOff();
    }

    // The attack bar (Q) is open while playing; the drone opens its menu with it open, so this does too.
    setGame();
    gga.MenuType = 6;
    await turnOn();
    tick();
    assert.equal(gga.MenuType2, 32);
    await turnOff();

    setGame();
    state.updateCheatConfig({ automation: { trapsMinReady: 3 } });
    await turnOn();
    tick();
    assert.equal(gga.MenuType2, 0, "2 done traps are fewer than 3");
    assert.equal(traps().status, "2 of 3 done", "nothing due, so no autoloot note");
    gga.PlacedTraps[1][2] = 3600;
    tick();
    assert.equal(gga.MenuType2, 32);
    state.updateCheatConfig({ automation: { trapsMinReady: 1 } });
    await turnOff();
});

test("a menu that never draws is closed, and a character change or a death meanwhile claims nothing", async () => {
    setGame();
    await turnOn();
    tick();
    assert.equal(gga.MenuType2, 32);
    tick();
    tick();
    tick();
    assert.equal(gga.MenuType2, 0, "closed after 3 seconds without the menu");
    assert.match(traps().status, / · 1 try failed/);
    assert.deepEqual(claims, []);

    tick();
    assert.equal(gga.MenuType2, 32, "opened again");
    menuDraws();
    gga.UserInfo[0] = "Other";
    tick();
    assert.deepEqual(claims, [], "a menu opened for another character claims nothing");
    assert.equal(gga.MenuType2, 0);
    await turnOff();

    setGame();
    await turnOn();
    tick();
    menuDraws();
    gga.PlayerMoveMaps[0].h.Habib = 7;
    tick();
    assert.deepEqual(claims, [], "a character who died meanwhile claims nothing");
    assert.equal(gga.MenuType2, 0);
    await turnOff();
});

test("turning it off closes a menu it opened", async () => {
    setGame();
    await turnOn();
    tick();
    assert.equal(gga.MenuType2, 32);
    await turnOff();
    assert.equal(gga.MenuType2, 0);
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

test("the autoloot note shows only while a claim is due and wide autoloot is off", async () => {
    setGame();
    await turnOn();
    gga.MenuType2 = 45; // another menu open: the 2 done traps wait
    tick();
    assert.equal(traps().status, "2 done · waiting for a closed menu · critters drop at the player (autoloot off)");
    state.cheatState.wide.autoloot = true;
    assert.equal(traps().status, "2 done · waiting for a closed menu", "with wide autoloot they go to the chest");
    state.cheatState.wide.autoloot = false;
    await turnOff();
});
