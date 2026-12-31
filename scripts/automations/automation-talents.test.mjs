// Automation › Talents: "automation talents" puts the free talent points of the character in play in the talents ticked for
// it, always the lowest one first, each up to its max. It never lowers a level, never spends points a page hasn't got, and
// waits while the talent menu is open, in a dungeon and at character select. Each character has its own ticks.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");
const { behavior } = await importRepo("src/cheats/core/globals.js");
const { spread } = await importRepo("src/cheats/helpers/automation/talents.js");

const ID = "classes.automation.talents";
const TICK = 2000;
const STARS = Array.from({ length: 65 }, (_, i) => 615 + i);
let total; // what each page gives, before what is spent
let menu; // the talent menu's own copy of the points
let dungeon;

const inScene = (name) => {
    context["com.stencyl.Engine"].engine.scene = { name };
    behavior.getCurrentSceneName = () => name;
};

// Two class pages (talents 0 to 14, 15 to 29) and the star talents. Talent 8 gives a Special point a level, talent 9 raises
// talent 10's max.
const setGame = ({ who = "Ann", levels = {}, maxes = {}, points = {}, classes = [1, 2] } = {}) => {
    inScene("Town");
    Object.assign(gga.CustomLists.h, {
        MapName: Object.assign(Array(100).fill("Other"), { 3: "Town" }),
        ClassNames: ["Blank", "BEGINNER", "JOURNEYMAN"],
        TalentOrder: Array.from({ length: 680 }, (_, i) => i),
        TalentIconNames: Array.from({ length: 680 }, (_, i) => `TALENT_${i}`),
        // The game keeps places free: 14 on the first page, and every star talent from 620 on.
        TalentDescriptions: Array.from({ length: 680 }, (_, i) => [[i === 14 || i >= 620 ? "_" : "Gives_+{"]]),
    });
    Object.assign(gga, {
        CurrentMap: 3,
        MenuType: 0,
        CharacterClass: 2,
        UserInfo: [who, 0, 0],
        GetPlayersUsernames: ["Ann", "Bob"],
        PlayerStuff: [0, 0, 0],
        SkillLevels: Array.from({ length: 680 }, (_, i) => levels[i] ?? 0),
        SkillLevelsMAX: Array.from({ length: 680 }, (_, i) => maxes[i] ?? 10),
        TalPresetLISTS: [Array(680).fill(0), Array(680).fill(7)],
    });
    total = [0, 0, 0, 0, 0, 0].map((_, at) => points[at] ?? 0);
    dungeon = -1;
    menu = { _SkillTabSelectedd: 2 };
    gga.PixelHelperActor = Object.assign([], gga.PixelHelperActor, {
        0: { behaviors: { getBehavior: (name) => (name === "ActorEvents_29" ? menu : {}) } },
    });
    context["scripts.ActorEvents_12"]._customBlock_ReturnClasses = () => classes;
    context["scripts.ActorEvents_345"]._customBlock_Dungon = () => dungeon;
    context["scripts.ActorEvents_124"]._customBlock_TotalTalentPoints = (spent) => {
        gga.SkillLevelsMAX[10] = (maxes[10] ?? 10) + gga.SkillLevels[9];
        assert.deepEqual(spent, sums(classes), "asked with what is spent on each page");
        return total.map((points, at) => points + (at === 5 ? gga.SkillLevels[8] : 0) - spent[at]);
    };
};
const sum = (ids) => ids.reduce((all, id) => all + gga.SkillLevels[id], 0);
const sums = (classes) => [
    ...[0, 1, 2, 3, 4].map((at) => (classes[at] ? sum(Array.from({ length: 15 }, (_, i) => 15 * at + i)) : 0)),
    sum(STARS),
];
const tickFor = (talents, who = "Ann") => [{ id: who, talents }];
const setTicks = (entries) => state.updateCheatConfig({ automation: { talents: entries } });
const now = () => getAutomations().find(({ id }) => id === ID);
// It looks at the points twice before it spends them, then again after.
const run = (ticks = 3) => mock.timers.tick(TICK * ticks);
const levels = (...ids) => ids.map((id) => gga.SkillLevels[id]);
const start = (game, ticks) => {
    if (state.cheatState.automation.talents) cheat("automation talents", false);
    setGame(game);
    setTicks(ticks);
    cheat("automation talents", true);
    run();
};

test("too few points are spread evenly, the lowest talent first", () => {
    start({ levels: { 0: 6, 1: 1, 2: 0 }, points: { 0: 7 + 8 } }, tickFor([0, 1, 2]));
    assert.deepEqual(levels(0, 1, 2), [6, 5, 4], "8 points: 0 goes to 1, then both together, one point for the first");
    assert.equal(now().status, "No points left");
    assert.equal(now().did[0].what, "Raised Talent 2 to 4");
    // New points go on from there.
    total[0] += 4;
    run();
    assert.deepEqual(levels(0, 1, 2), [7, 6, 6]);
});

test("exactly enough points fill them, and what is left over stays", () => {
    start({ levels: { 0: 8 }, points: { 0: 20 } }, tickFor([0, 1]));
    assert.deepEqual(levels(0, 1), [10, 10]);
    assert.equal(now().status, "Every ticked talent is full");
    start({ levels: { 0: 8 }, points: { 0: 100 } }, tickFor([0, 1]));
    assert.deepEqual(levels(0, 1, 2), [10, 10, 0], "nothing past a max, nothing in what isn't ticked");
    assert.deepEqual([now().status, now().waiting], ["Every ticked talent is full", null]);
});

test("no points and points below zero change nothing", () => {
    start({ levels: { 0: 3 }, points: { 0: 3 } }, tickFor([0]));
    assert.deepEqual([levels(0), now().status], [[3], "No points left"]);
    start({ levels: { 0: 9 }, points: { 0: 2 } }, tickFor([0, 1]));
    assert.deepEqual([levels(0, 1), now().status], [[9, 0], "No points left"], "7 too many spent: nothing is lowered");
});

test("a page's points stay on it; the star talents have their own", () => {
    start({ points: { 0: 3, 1: 0, 5: 4 } }, tickFor([0, 15, 615, 616]));
    assert.deepEqual(levels(0, 15, 615, 616), [3, 0, 2, 2]);
});

test("locked talents are skipped until they are unlocked", () => {
    const maxes = { 0: -1, 1: 5 };
    start({ maxes, points: { 0: 9 } }, tickFor([0]));
    assert.deepEqual([levels(0), now().status], [[0], "Waiting for a ticked talent to unlock"]);
    setTicks(tickFor([0, 1]));
    run();
    assert.deepEqual(levels(0, 1), [0, 5]);
    gga.SkillLevelsMAX[0] = 10;
    run();
    assert.deepEqual(levels(0, 1), [4, 5], "unlocked, it takes what is left");
});

test("a level above the max is left alone, and a max with a fraction is never passed", () => {
    start({ levels: { 0: 30 }, maxes: { 1: 4.6 }, points: { 0: 60 } }, tickFor([0, 1]));
    assert.deepEqual([levels(0, 1), now().status], [[30, 4], "Every ticked talent is full"]);
});

test("talents that give points or a higher max: both are counted again", () => {
    start({ points: { 0: 5, 5: 0 } }, tickFor([8, 615]));
    assert.deepEqual(levels(8, 615), [5, 5], "talent 8's five levels gave five Special points");
    start({ levels: { 10: 10 }, points: { 0: 10 + 20 } }, tickFor([9, 10]));
    assert.deepEqual(levels(9, 10), [10, 20], "talent 9's levels raised talent 10's max");
});

test("after a change the talent menu counts what is spent again; without one it isn't touched", () => {
    // As the game's _event_TALENTS: opened on a page (classes from 1, star talents 0 to -4), it counts again only when that
    // isn't the page it counted for.
    const countsOn = (page) => menu._SkillTabSelectedd !== page;
    for (const closedOn of [2, 1, 0, -1, -2, -3, -4]) {
        start({}, []);
        menu._SkillTabSelectedd = closedOn;
        total[0] = 2;
        run(5);
        assert.ok(!countsOn(closedOn), "nothing spent");
        setTicks(tickFor([0]));
        run();
        assert.deepEqual(levels(0), [2]);
        assert.ok(countsOn(closedOn), `closed on page ${closedOn}`);
    }
    menu._SkillTabSelectedd = 1;
    run(5);
    assert.equal(menu._SkillTabSelectedd, 1);
});

test("only the preset in use changes", () => {
    start({ points: { 0: 2 } }, tickFor([0]));
    assert.ok(gga.TalPresetLISTS[1].every((level) => level === 7));
});

test("it waits, saying why: nothing ticked, the menu, a dungeon, character select", () => {
    start({ points: { 0: 9 } }, []);
    assert.equal(now().waiting, "No talents ticked for Ann, so its points stay");
    setTicks(tickFor([0]));
    gga.MenuType = 2;
    run();
    assert.deepEqual([now().waiting, levels(0)], ["Waiting for the talent menu to close", [0]]);
    gga.MenuType = 0;
    dungeon = 1;
    run();
    assert.deepEqual([now().waiting, levels(0)], ["Paused in a dungeon", [0]]);
    dungeon = -1;
    inScene("PlayerSelect");
    run();
    assert.deepEqual([now().waiting, levels(0)], ["Waiting for a character to be in game", [0]]);
    assert.deepEqual(now().picks, [{ what: "talent", on: 1, total: 68 }], "at character select too");
    inScene("Town");
    run();
    assert.deepEqual([now().waiting, now().status, levels(0)], [null, "No points left", [9]]);
});

test("each character has its own ticks, also when they change in the middle of it", () => {
    start({ points: { 0: 9 } }, [...tickFor([0]), ...tickFor([1], "Bob")]);
    assert.deepEqual(levels(0, 1), [9, 0]);
    assert.deepEqual(now().picks, [{ what: "talent", on: 2, total: 68 }]);
    // Bob comes in while Ann's points were just looked at: his are looked at anew.
    setGame({ points: { 0: 9 } });
    mock.timers.tick(TICK);
    setGame({ who: "Bob", points: { 0: 4 } });
    mock.timers.tick(TICK);
    assert.deepEqual(levels(0, 1), [0, 0], "not yet: the same points twice first");
    run();
    assert.deepEqual(levels(0, 1), [0, 4]);
    // One without ticks of its own: the others' are no trouble.
    setGame({ who: "Bobby", points: { 0: 4 } });
    run();
    assert.equal(now().waiting, "No talents ticked for Bobby, so its points stay");
    assert.deepEqual([levels(0, 1), now().failed], [[0, 0], null]);
});

test("points that still change after a character came in are not spent yet", () => {
    start({ points: { 0: 9 } }, []);
    setTicks(tickFor([0]));
    for (const points of [50, 40, 30]) {
        total[0] = points;
        mock.timers.tick(TICK);
    }
    assert.deepEqual(levels(0), [0]);
    total[0] = 6;
    run();
    assert.deepEqual(levels(0), [6]);
});

test("odd settings and points that are no numbers are left out", () => {
    const odd = [null, {}, { id: 0, talents: [0] }, { id: "Ann" }, { id: "Ann", talents: [999, "x", null, 3.5] }];
    start({ points: { 0: 9 } }, [...odd, { id: "Ann", talents: [14] }]);
    assert.equal(now().waiting, "No talents ticked for Ann, so its points stay", "14 is a place the game keeps free");
    assert.equal(now().failed, null);
    setTicks(null);
    run();
    assert.equal(now().waiting, "No talents ticked for Ann, so its points stay");
    setTicks(tickFor([0]));
    total[0] = NaN;
    run();
    assert.deepEqual([levels(0), now().failed], [[0], null]);
});

test("switched off it spends nothing; on again it goes on", () => {
    start({ points: { 0: 2 } }, tickFor([0]));
    cheat("automation talents", false);
    total[0] += 3;
    run(5);
    assert.deepEqual(levels(0), [2]);
    cheat("automation talents", true);
    run();
    assert.deepEqual(levels(0), [5]);
});

test("what it did: one or two by name with their level, more counted", () => {
    start({ points: { 0: 12 } }, tickFor([0, 1, 2, 3, 4, 5]));
    assert.equal(didOf("classes.automation.talents")[0], "Raised 6 talents");
});

test("the page reads every character's talent pages, with points only for the one in play", () => {
    start({ levels: { 0: 3 }, maxes: { 1: -1 }, points: { 0: 5, 5: 2 } }, []);
    // Bob is saved and has the same class, Cid has been kept from before some talents came, Dot is brand new.
    gga.GetPlayersUsernames = ["Ann", "Bob", "Cid", "Dot"];
    const saved = (fields) => ({ h: { CharacterClass: 2, ...fields } });
    gga.PlayerDATABASE = {
        h: {
            Ann: saved({ SkillLevels: [99], SkillLevelsMAX: [99] }), // from before this session
            Bob: saved({ SkillLevels: [7, 0], SkillLevelsMAX: [20, -1] }),
            Cid: saved(),
        },
    };
    context["scripts.ActorEvents_12"]._customBlock_ReturnClasses = (n) => Array.from({ length: n }, (_, i) => i + 1);
    const before = JSON.stringify(gga.PlayerDATABASE);
    const { character, characters, talents } = readComputed("automation", "talents").value;
    assert.equal(character, "Ann");
    assert.deepEqual(
        characters[0].pages.map(({ place, name, points, talents: own }) => [place, name, points, own.length]),
        [
            [0, "BEGINNER", 2, 14],
            [1, "JOURNEYMAN", 0, 15],
            [5, "Special", 2, 5],
        ]
    );
    assert.deepEqual(talents[1], { name: "TALENT_1", about: "Gives_+{" });
    const first = characters.map(({ name, pages }) => [name, pages.map(({ points }) => points), pages[0].talents[0]]);
    assert.deepEqual(first, [
        ["Ann", [2, 0, 2], [0, 3, 10, 0]],
        ["Bob", [null, null, null], [0, 7, 20, 0]],
        ["Cid", [null, null, null], [0, null, null, 0]],
        ["Dot", [null], [615, null, null, 0]],
    ]);
    assert.deepEqual(characters[1].pages[0].talents.slice(1, 3), [
        [1, 0, null, 1],
        [2, 0, null, 2],
    ]);
    // New ones: a Beginner has its one page.
    gga.PlayerDATABASE.h.Dot = { h: { CharacterClass: 1, SkillLevels: [], SkillLevelsMAX: [] } };
    const dot = () => readComputed("automation", "talents").value.characters[3].pages.map(({ name }) => name);
    assert.deepEqual(dot(), ["BEGINNER", "Special"]);
    gga.PlayerDATABASE.h.Dot.h.CharacterClass = 0;
    assert.deepEqual(dot(), ["Special"]);
    delete gga.PlayerDATABASE.h.Dot;
    assert.equal(JSON.stringify(gga.PlayerDATABASE), before, "nothing is written there");
    // At character select nobody's points are known.
    inScene("PlayerSelect");
    const out = readComputed("automation", "talents").value;
    assert.deepEqual([out.character, out.characters.length, out.characters[0].pages[0].points], [null, 4, null]);
});

test("off, it counts every character's ticks that there are", () => {
    start({}, [...tickFor([0, 1, 14]), ...tickFor([2], "Bob"), ...tickFor([3], "Gone")]);
    gga.PlayerDATABASE = { h: { Bob: { h: { CharacterClass: 2 } } } };
    assert.deepEqual(now().picks, [{ what: "talent", on: 3, total: 68 }]);
    inScene("PlayerSelect");
    assert.equal(now().picks[0].on, 3);
});

test("spreading a huge number of points takes no time", () => {
    const talents = Array.from({ length: 65 }, (_, i) => ({ level: i, max: 1e12 }));
    spread(talents, 1e13);
    const all = talents.map(({ level }) => level);
    assert.ok(Math.max(...all) - Math.min(...all) <= 1);
    assert.equal(
        all.reduce((n, level) => n + level, 0),
        1e13 + (65 * 64) / 2
    );
});
