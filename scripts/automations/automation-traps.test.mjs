// Automation, Classes › Critter Traps: "automation traps" casts Eagle Eye (talent 310) on a Hunter, Beast Master or Wind Walker (class 21, 25, 29)
// who knows it, once enough traps are done, then claims every done trap of every character from the trap menu the
// cast opens, by its "g" + (8 × character + slot) click, with the menu's delete mode off. Nothing is cast in a
// dungeon, while dead, with a menu open, on cooldown or without the mana.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");

const DONE = [1, 0, 3600, "Critter1", 10, 0, 3600, 50, 0]; // map, x, elapsed, critter, qty, type, length, exp, rare
const RUNNING = [1, 0, 100, "Critter1", 10, 0, 3600, 50, 0];
const EMPTY = [-1, 0, 0, 0, 0, 0, 0, 0, 0];
const slots = (...traps) => Array.from({ length: 8 }, (_, i) => traps[i] ?? EMPTY);

const claims = [];
let menu;
let dungeon;
let mpBoost; // the Holes MPcostboost the game multiplies every mana cost by
const setGame = ({
    characterClass = 29,
    eagleEye = 5,
    mine = slots(DONE, RUNNING),
    other = slots(RUNNING, DONE),
    mp = 100,
    cooldown = 0,
} = {}) => {
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    gga.CustomLists.h.MapName = Object.assign(Array(10).fill("Other"), { 3: "Town" });
    claims.length = 0;
    dungeon = -1;
    // The trap menu, reduced to what the automation relies on: a claim restarts the trap, and in delete mode the
    // same click empties the slot.
    menu = {
        _UIinventoryOn9: Object.assign([], { 44: 0 }),
        _GenINFO: Object.assign([], { 52: 0 }),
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
        SkillLevels: Object.assign(Array(400).fill(0), { 310: eagleEye }),
        UserInfo: ["Habib"],
        GetPlayersUsernames: ["Other", "Habib"],
        PlacedTraps: mine.map((trap) => [...trap]),
        PlayerDATABASE: { h: { Other: { h: { PldTraps: other.map((trap) => [...trap]) } } } },
        PlayerMoveMaps: [{ h: { Habib: 0 } }],
        OtherPlayers: { h: { Habib: player } },
        PixelHelperActor: Object.assign([], { 8: { behaviors: { getBehavior: () => menu } } }),
        MenuType: 0,
        MenuType2: 0,
        AttackSelected: -1,
        AttackQueue: 0,
        AttackCooldowns: { h: { 310: cooldown } },
        AttackMoveGET: { h: { EAGLE_EYE: { h: { manaCost: 2 } } } },
        PlayerMP: mp,
    });
    context["scripts.ActorEvents_345"]._customBlock_Dungon = () => dungeon;
    mpBoost = 1;
    context["scripts.ActorEvents_579"]._customBlock_Holes = (name) => (name === "MPcostboost" ? mpBoost : 0);
};
// The game's side of a cast: the attack queue casts the selected talent next frame, and 310 opens the trap menu.
const castLands = () => {
    if (gga.AttackSelected !== 310) return;
    gga.AttackSelected = -1;
    gga.MenuType2 = 32;
    menu._UIinventoryOn9[44] = 1;
};
const traps = () => getAutomations().find(({ id }) => id === "classes.automation.traps");
const tick = () => mock.timers.tick(1000);
const turnOn = async () => {
    if (!traps().on) assert.equal((await cheat("automation traps")).ok, true);
};
const turnOff = async () => {
    if (traps().on) await cheat("automation traps");
};

test("a Wind Walker casts Eagle Eye and claims every done trap of every character, then closes the menu", async () => {
    setGame();
    await turnOn();
    tick();
    assert.equal(gga.AttackSelected, 310, "Eagle Eye selected for the attack queue");
    assert.equal(traps().status.startsWith("Casting Eagle Eye"), true);
    castLands();
    menu._GenINFO[52] = 1; // the Trapper Drone's remove button turns delete mode on after opening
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
    assert.match(traps().status, /2 traps claimed/);
    tick();
    assert.equal(gga.AttackSelected, -1, "nothing done is left, so no new cast");
    await turnOff();
});

test("a Hunter and a Beast Master cast Eagle Eye too: it is a Hunter talent", async () => {
    for (const characterClass of [21, 25]) {
        setGame({ characterClass });
        await turnOn();
        tick();
        assert.equal(gga.AttackSelected, 310, `class ${characterClass} selects Eagle Eye`);
        await turnOff();
    }
});

test("other classes, an unlearned Eagle Eye, dungeons and death cast nothing", async () => {
    for (const [game, status] of [
        [{ characterClass: 19 }, "Waiting for a Hunter, Beast Master or Wind Walker in play"], // an Archer
        [{ eagleEye: 0 }, "Waiting for this character to learn Eagle Eye"],
    ]) {
        setGame(game);
        await turnOn();
        tick();
        assert.equal(gga.AttackSelected, -1);
        assert.equal(traps().status, status);
        await turnOff();
    }

    setGame();
    dungeon = 2;
    await turnOn();
    tick();
    assert.equal(gga.AttackSelected, -1);
    assert.equal(traps().status, "Paused in a dungeon");
    await turnOff();

    setGame();
    gga.PlayerMoveMaps[0].h.Habib = 7;
    await turnOn();
    tick();
    assert.equal(gga.AttackSelected, -1);
    assert.equal(traps().status, "Paused while the character is dead");
    await turnOff();

    setGame();
    context["com.stencyl.Engine"].engine.scene = { name: "PlayerSelect" };
    await turnOn();
    tick();
    assert.equal(gga.AttackSelected, -1);
    assert.equal(traps().status, "Waiting for a character to be in game");
    await turnOff();
});

test("it waits for the cooldown, the mana, closed menus and enough done traps", async () => {
    for (const [change, waiting] of [
        [() => (gga.AttackCooldowns.h[310] = 3), "Eagle Eye's cooldown"],
        [() => (gga.PlayerMP = 1), "mana"],
        // On map 216 Eagle Eye's 2 MP can cost 4.28.
        [() => ((gga.PlayerMP = 3), (mpBoost = 2.14)), "mana"],
        [() => (gga.MenuType2 = 45), "a closed menu"],
        [() => (gga.MenuType = 2), "a closed menu"],
        [() => (gga.AttackQueue = 0.5), "the current attack"],
        [() => (gga.AttackSelected = 12), "the current attack"],
    ]) {
        setGame();
        change();
        await turnOn();
        tick();
        assert.notEqual(gga.AttackSelected, 310, String(change));
        assert.match(traps().status, new RegExp(`^2 traps done; waiting for ${waiting} to cast Eagle Eye`));
        await turnOff();
    }

    // The attack bar (Q) is open while playing; the game's skill keys cast from it, so this does too.
    setGame();
    gga.MenuType = 6;
    await turnOn();
    tick();
    assert.equal(gga.AttackSelected, 310);
    await turnOff();

    setGame();
    state.updateCheatConfig({ automation: { trapsMinReady: 3 } });
    await turnOn();
    tick();
    assert.equal(gga.AttackSelected, -1, "2 done traps are fewer than 3");
    assert.match(traps().status, /^2 of 3 traps done/);
    gga.PlacedTraps[1][2] = 3600;
    tick();
    assert.equal(gga.AttackSelected, 310);
    state.updateCheatConfig({ automation: { trapsMinReady: 1 } });
    await turnOff();
});

test("a cast that never opens the menu is taken back, and a character change drops it", async () => {
    setGame();
    await turnOn();
    tick();
    assert.equal(gga.AttackSelected, 310);
    tick();
    tick();
    tick();
    assert.equal(gga.AttackSelected, -1, "taken back after 3 seconds without the menu");
    assert.match(traps().status, /1 cast missed/);
    assert.deepEqual(claims, []);

    tick();
    assert.equal(gga.AttackSelected, 310, "cast again");
    castLands();
    gga.UserInfo[0] = "Other";
    gga.GetPlayersUsernames = ["Other", "Habib"];
    tick();
    assert.deepEqual(claims, [], "a menu opened for another character claims nothing");
    await turnOff();
});

test("turning it off takes back a cast that hasn't landed", async () => {
    setGame();
    await turnOn();
    tick();
    assert.equal(gga.AttackSelected, 310);
    await turnOff();
    assert.equal(gga.AttackSelected, -1);
});
