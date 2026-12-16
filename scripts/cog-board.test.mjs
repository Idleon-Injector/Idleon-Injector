// The cog board's Arrange (#447): it only moves cogs, never ends lower, and Undo puts every one back. The fake menu
// (fake-cog-board.mjs) works the board out its own way, so a wrong rule in the solver shows as a worse board here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { COG_MATRICES, cogMenu, setCogs } from "./fake-cog-board.mjs";
import { createFakeGame } from "./page-shots/fake-game.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

let EXP = 1000; // a character's own EXP

const fixture = fakeGameData();
fixture.computed._customBlock_WorkbenchStuff = { CogSlots: () => shelfSize, PlayerConExp: () => EXP };
const game = await createFakeGame(fixture);
const { gga } = game;
const { cList } = await importRepo("src/cheats/core/globals.js");
const { arrangeCogs, undoArrangeCogs } = await importRepo("src/cheats/helpers/cogBoard.js");
cList.CogMatrices = COG_MATRICES;
let shelfSize = 20;

const menu = cogMenu(gga, () => EXP);
gga.PixelHelperActor[8] = { behaviors: { getBehavior: (name) => name === "ActorEvents_481" && menu } };

function board(cogs, unlocked) {
    setCogs(gga, cogs, unlocked);
    shelfSize = 20;
}
const layout = () => gga.CogOrder.map((name, spot) => [name, gga.CogMap[spot]]);
const everyCog = () =>
    layout()
        .map(([name, cog]) => `${name} ${JSON.stringify({ ...cog.h, b: undefined })}`)
        .sort();
const spotOf = (name) => gga.CogOrder.indexOf(name);
/** The rates the game works with now; EXP goes only to characters on the board or making cogs. */
const rates = () => {
    menu._TRIGGEREDtext = "m";
    menu._customEvent_WorkbenchStuff2();
    const paid = menu._GenINFO[8].slice(0, 108).filter((cog, spot) => gga.CogOrder[spot].startsWith("Player_"));
    const [build, , flaggy] = menu._GenINFO[12];
    return { build, flaggy, exp: paid.reduce((sum, cog) => sum + cog.h.b, 0) };
};

const MIXED = {
    0: ["Cog1A00", { a: 100 }],
    1: ["Cog1A01", { c: 70 }],
    5: ["Player_one", { a: 900, c: 300 }],
    40: ["Cog2A00", { e: 50, h: "adjacent" }],
    97: ["Player_two", { a: 800, c: 200 }],
    108: ["Cog3A00", { a: 500, g: 30, h: "row" }],
    109: ["Cog3A01", { a: 20, d: 12 }],
    110: ["Player_three", { a: 1000, c: 350 }],
    111: ["Cog2A01", { f: 40, h: "around" }],
    112: ["Cog2A02", { e: 30, g: 60, h: "up" }],
    113: ["CogSm_0", {}], // the day's small cogs land on the shelf
    114: ["CogSmb3", {}],
    127: ["Cog1A05", { a: 90, d: 3 }],
    128: ["Cog1A06", { a: 5000 }], // past the shelf's size
    228: ["CogSma1", { a: 1 }],
};

test("each goal only moves cogs, ends higher, and undo puts every one back", () => {
    for (const goal of ["build", "flaggy", "exp"]) {
        board(MIXED);
        const [start, cogs] = [layout(), everyCog()];
        const now = rates()[goal];
        const { before, after } = arrangeCogs(goal);
        assert.ok(after > before, `${goal}: ${before} to ${after}`);
        assert.deepEqual([before, after], [now, rates()[goal]], `${goal}: the game's own rates`);
        assert.deepEqual(everyCog(), cogs, `${goal}: the same cogs with the same stats`);
        assert.equal(spotOf("Player_two"), 97, "a character making cogs stays");
        assert.equal(spotOf("Cog1A06"), 128, "past the shelf's size stays");
        assert.deepEqual(["CogSma1", "CogSm_0", "CogSmb3"].map(spotOf), [228, 113, 114], "small cogs stay");
        undoArrangeCogs();
        layout().forEach(([name, cog], spot) => {
            assert.equal(name, start[spot][0], `${goal}: spot ${spot}`);
            assert.equal(cog, start[spot][1], `${goal}: spot ${spot}'s own stats`);
        });
        assert.throws(undoArrangeCogs, /Nothing to undo/);
    }
});

test("finds the best layout where it can be worked out by hand", () => {
    // One booster that reaches up to 4 spots and four equal characters: all four beside it.
    board({
        108: ["Cog2A00", { e: 50, h: "adjacent" }],
        ...Object.fromEntries([0, 11, 84, 95].map((spot, i) => [spot, [`Player_${i}`, { a: 100 }]])),
    });
    assert.equal(Math.round(arrangeCogs("build").after), 600);

    // EXP: two characters boosted by 40%, and 12 + 3 for everyone, the one making cogs included.
    board(MIXED);
    assert.equal(Math.round(arrangeCogs("exp").after), Math.round(EXP * (1.4 + 1.4 + 1) * 1.15));
});

// A real board: two complete four-part cogs, eight strong boosters and one character far ahead of the rest.
const PART = { a: 856, c: 221, d: 39, h: "everything", e: 1.25, f: 20 };
const AROUND = { e: 123, f: 148, h: "around" };
const REAL = {
    12: ["CogZA00", PART],
    13: ["CogZA01", PART],
    14: ["CogZA00", PART],
    15: ["CogZA01", PART],
    16: ["Cog1A00", { a: 55 }],
    24: ["CogZA02", PART],
    25: ["CogZA03", PART],
    26: ["CogZA02", PART],
    27: ["CogZA03", PART],
    36: ["Player_a", { a: 179, c: 46 }],
    37: ["CogY", AROUND],
    38: ["CogY", AROUND],
    39: ["CogY", AROUND],
    40: ["Player_b", { a: 143, c: 38 }],
    48: ["Player_c", { a: 368, c: 84 }],
    49: ["CogY", AROUND],
    50: ["Player_d", { a: 199, c: 50 }],
    51: ["CogY", AROUND],
    52: ["Player_e", { a: 143, c: 38 }],
    60: ["Player_f", { a: 593, c: 126 }],
    61: ["CogY", AROUND],
    62: ["CogY", AROUND],
    63: ["CogY", AROUND],
    64: ["Player_g", { a: 127, c: 34 }],
    74: ["Player_h", { a: 220, c: 54 }],
    75: ["Player_i", { a: 12067, c: 1632 }],
    96: ["Player_j", { a: 39, c: 12 }],
};

test("on a real board the search ends within 1% of one 50 times as long, wherever the cogs stood", () => {
    const BEST = 178710; // what four searches of 30 million swaps agree on, each from another layout
    let seed = 3;
    const random = (below) => (seed = (seed * 48271) % 2147483647) % below;
    for (let round = 0; round < 4; round++) {
        const cogs = { 96: REAL[96] };
        for (const [spot, cog] of Object.entries(REAL)) {
            let to = Number(spot);
            if (round && to < 96)
                do to = random(96);
                while (cogs[to]);
            cogs[to] = cog;
        }
        board(cogs);
        const { after } = arrangeCogs("build");
        assert.ok(after > BEST * 0.99, `start ${round}: ${after}`);
        assert.equal(rates().build, after);
    }
});

test("one character among many boosts isn't left in a corner of the search", () => {
    // Two small boards where a search that starts too cold ended 16% and 21% short: [open spots, the best, [f, pattern]].
    const boards = [
        [27, 5360, [[111, "around"], [146, "column"], [27, "down"], [88, "column"], [64, "right"]]],
        [16, 5140, [[30, "adjacent"], [51, "right"], [29, "column"], [97, "right"], [28, "left"], [81, "right"], [132, "corners"], [98, "around"], [112, "corners"], [120, "corners"]]],
    ]; // prettier-ignore
    for (const [unlocked, best, boosts] of boards) {
        const cogs = boosts.map(([f, h], i) => [108 + i, ["Cog3A00", { f, h }]]);
        board({ 11: ["Player_one", {}], ...Object.fromEntries(cogs) }, unlocked);
        assert.ok(arrangeCogs("exp").after >= best * 0.99, `${unlocked} spots: ${rates().exp} of ${best}`);
    }
});

test("cogs only go on unlocked spots", () => {
    board({ ...MIXED, 0: undefined, 1: undefined, 5: undefined, 40: undefined, 2: ["Cog1A00", { a: 100 }] }, 4);
    arrangeCogs("build");
    assert.deepEqual([...new Set(gga.CogOrder.slice(4, 96))], ["Blank"]);
    assert.equal(gga.CogOrder.slice(0, 4).includes("Player_three"), true);

    board(MIXED, 0);
    const start = layout();
    const { before, after } = arrangeCogs("build");
    assert.equal(after, before, "no spot unlocked");
    assert.deepEqual(layout(), start);
});

const squares = () =>
    gga.CogOrder.filter(
        (_, spot) =>
            spot < 84 && spot % 12 < 11 && [0, 1, 12, 13].every((part, i) => gga.CogOrder[spot + part] === `CogZA0${i}`)
    ).length;

test("a four-part cog is put together where it pays, and one that's complete stays where it is", () => {
    // Each part of a complete one gives every character 20% EXP.
    const parts = [0, 1, 2, 3].map((i) => [`CogZA0${i}`, { ...PART }]);
    const loose = { 3: parts[2], 50: parts[0], 108: parts[1], 120: parts[3] };
    const characters = { 30: ["Player_one", { a: 10 }], 70: ["Player_two", { a: 10 }] };
    board({ ...loose, ...characters });
    const cogs = everyCog().map((cog) => cog.split(" ")[0]);
    assert.equal(arrangeCogs("exp").after, 2 * EXP * 1.8 * (1 + (4 * 39) / 100));
    assert.equal(squares(), 1);
    assert.deepEqual(everyCog().map((cog) => cog.split(" ")[0]), cogs); // prettier-ignore

    board({ 12: parts[0], 13: parts[1], 24: parts[2], 25: parts[3], ...characters, 108: ["Cog1A00", { a: 100 }] });
    for (const goal of ["build", "flaggy", "exp"]) {
        arrangeCogs(goal);
        assert.deepEqual([12, 13, 24, 25].map((spot) => gga.CogOrder[spot]), ["CogZA00", "CogZA01", "CogZA02", "CogZA03"], goal); // prettier-ignore
    }
    // One corner locked: no square fits, so the parts count on their own.
    board({ ...loose, ...characters }, 12);
    arrangeCogs("exp");
    assert.equal(squares(), 0);
    assert.equal(rates().exp, 2 * EXP * (1 + (4 * 39) / 100));
});

test("an empty board and shelf change nothing", () => {
    board({});
    assert.deepEqual(arrangeCogs("flaggy"), { label: "Flaggy rate", before: 0, after: 0 });
});

test("EXP counts only for characters the game pays, so none goes to the shelf", () => {
    const characters = Array.from({ length: 10 }, (_, i) => [i * 5, [`Player_${i}`, { a: 100 }]]);
    board({ ...Object.fromEntries(characters), 108: ["Cog3A00", { d: 16 }] }, 60);
    assert.deepEqual(arrangeCogs("exp"), { label: "Construction EXP", before: 10000, after: 11600 });
    assert.equal(rates().exp, 11600);
    characters.forEach(([, [name]]) => assert.ok(spotOf(name) < 60, `${name} is on the board`));
});

test("a layout the game pays less for, from rounding each character's EXP down, is put back", (t) => {
    t.after(() => (EXP = 1000));
    EXP = 1; // 2 + 1 now; a 60% boost on both is 3.2, paid as 1 + 1
    board({
        5: ["Cog3A00", { f: 100, h: "diagonal" }],
        16: ["Player_one", { a: 1 }],
        17: ["Player_two", { a: 1 }],
        108: ["Cog3A01", { f: 60, h: "adjacent" }],
    });
    gga.FlagUnlock = gga.FlagUnlock.map((_, spot) => ([5, 16, 17].includes(spot) ? -11 : 0));
    const start = layout().map(([name]) => name);
    assert.deepEqual(arrangeCogs("exp"), { label: "Construction EXP", before: 3, after: 3 });
    assert.deepEqual(layout().map(([name]) => name), start); // prettier-ignore
});

test("a layout the game pays the same for, from the same rounding, is put back too", (t) => {
    t.after(() => (EXP = 1000));
    EXP = 2; // a 40% boost makes it 2.8, paid as 2
    board({ 5: ["Player_one", { a: 1 }], 108: ["Cog3A00", { f: 40, h: "adjacent" }] });
    const start = [...gga.CogOrder];
    assert.deepEqual(arrangeCogs("exp"), { label: "Construction EXP", before: 2, after: 2 });
    assert.deepEqual(gga.CogOrder, start);
});

test("cogs that make no difference for the goal stay where they are", () => {
    // 60 spots, 2 characters, 30 build cogs with boosts among them, and one EXP cog on the shelf.
    const builders = Array.from({ length: 30 }, (_, i) => [
        i * 2,
        [`Cog1A${i}`, { a: 100, ...(i % 5 ? {} : { e: 40, h: "around" }) }],
    ]);
    board(
        {
            ...Object.fromEntries(builders),
            1: ["Player_one", { a: 10 }],
            51: ["Player_two", { a: 10 }],
            108: ["Cog3A00", { f: 40, h: "around" }],
        },
        60
    );
    const start = rates();
    const { before, after } = arrangeCogs("exp");
    assert.deepEqual([before, after], [2000, 2800]);
    const moved = builders.filter(([spot, [name]]) => spotOf(name) !== spot);
    assert.ok(moved.length <= 1, `${moved.length} build cogs moved`);
    builders.forEach(([, [name]]) => assert.ok(spotOf(name) < 60, `${name} is on the board`));
    assert.ok(rates().build > start.build * 0.95, `build ${start.build} to ${rates().build}`);
});

test("on a full board the cog worth least makes room", () => {
    board({ 0: ["Cog1A00", { a: 900 }], 1: ["Cog1A01", { a: 5 }], 2: ["Cog1A02", { c: 700 }], 3: ["Player_one", { a: 50 }], 108: ["Cog3A00", { d: 10 }] }, 4); // prettier-ignore
    assert.equal(arrangeCogs("exp").after, 1100);
    assert.deepEqual(gga.CogOrder.slice(0, 4), ["Cog1A00", "Cog3A00", "Cog1A02", "Player_one"]);
    assert.equal(spotOf("Cog1A01"), 108);
});

test("on random boards no goal ever lowers its own rate, and no cog is lost, doubled or locked away", () => {
    let seed = 7;
    const random = (below) => (seed = (seed * 48271) % 2147483647) % below;
    const patterns = ["adjacent", "diagonal", "left", "up", "corners", "around", "row", "column", undefined];
    for (let round = 0; round < 4; round++) {
        const cogs = {};
        for (let spot = 0; spot < 128; spot++) {
            if (spot >= 96 && spot < 108) continue;
            const kind = random(10);
            if (kind < 2) continue;
            const stats = { a: random(500), c: random(200), h: patterns[random(9)] };
            stats["defg"[random(4)]] = random(50);
            cogs[spot] = kind === 2 ? ["CogSm_1", {}] : [`Cog${random(4)}A0${random(3)}`, stats];
            if (kind === 3) cogs[spot] = [`Player_${spot}`, { a: 300, c: 90 }];
            if (kind === 2 && spot < 108) delete cogs[spot];
        }
        for (const goal of ["build", "flaggy", "exp"]) {
            board(cogs, 70);
            const [start, all, now] = [layout(), everyCog(), rates()[goal]];
            const { before, after } = arrangeCogs(goal);
            assert.deepEqual([before, after], [now, rates()[goal]], "the rates said are the game's");
            assert.ok(after >= before, `${goal}: ${before} to ${after}`);
            assert.deepEqual(everyCog(), all);
            layout().forEach(([name], spot) => {
                if (spot >= 70 && spot < 108) assert.equal(name, start[spot][0], "locked spots keep what they have");
                if (name.startsWith("CogSm")) assert.equal(start[spot][0], name, "small cogs stay");
            });
            undoArrangeCogs();
            assert.deepEqual(layout().map(([name]) => name), start.map(([name]) => name)); // prettier-ignore
        }
    }
});

test("undo refuses two cogs of one name swapped by hand", () => {
    board({ 0: ["Cog3A00", { a: 1 }], 1: ["Cog3A00", { a: 500 }], 108: ["Cog3A00", { a: 700 }] }, 2);
    arrangeCogs("build");
    [gga.CogMap[0], gga.CogMap[1]] = [gga.CogMap[1], gga.CogMap[0]];
    const now = layout();
    assert.throws(undoArrangeCogs, /The board changed since/);
    assert.deepEqual(layout(), now);
});

test("undo refuses to put a cog on a spot locked since", () => {
    board({ 0: ["Cog1A00", { a: 100 }], 14: ["Cog2A00", { e: 50, h: "adjacent" }] });
    arrangeCogs("build");
    const [from] = [0, 14].filter((spot) => gga.CogOrder[spot] === "Blank");
    gga.FlagUnlock[from] = 0;
    const now = layout();
    assert.throws(undoArrangeCogs, /The board changed since/);
    assert.deepEqual(layout(), now);
});

test("undo still works after the game loaded the same board again, as on a character switch", () => {
    board(MIXED);
    const start = layout().map(([name]) => name);
    arrangeCogs("build");
    gga.CogMap = gga.CogMap.map((cog) => ({ h: Object.fromEntries(Object.entries(cog.h).reverse()) }));
    undoArrangeCogs();
    assert.deepEqual(layout().map(([name]) => name), start); // prettier-ignore
});

test("undo still works after the game set the stats it makes from the construction level again", () => {
    board({ ...REAL, 20: ["Cog1A00", { a: 900 }], 21: ["Cog1A00", { a: 5 }] });
    for (const { h } of gga.CogMap) if (h.h === "everything") h.l = 1;
    const start = layout().map(([name]) => name);
    arrangeCogs("build");
    for (const { h } of gga.CogMap) {
        // Opening the construction menu does this to "around" cogs, a map change to four-part ones.
        if (h.h === "around") Object.assign(h, { e: 130, f: 155 }, delete h.g);
        if (h.l === 1) Object.assign(h, { a: 900, c: 230, d: 40 });
    }
    undoArrangeCogs();
    assert.deepEqual(layout().map(([name]) => name), start); // prettier-ignore

    // Another cog's stats are its own: two of one name changed over by hand still count.
    arrangeCogs("build");
    const [one, two] = gga.CogOrder.flatMap((name, spot) => (name === "Cog1A00" ? [spot] : []));
    [gga.CogMap[one], gga.CogMap[two]] = [gga.CogMap[two], gga.CogMap[one]];
    assert.throws(undoArrangeCogs, /The board changed since/);
});

test("undo refuses a board that changed since", () => {
    board(MIXED);
    arrangeCogs("build");
    const moved = spotOf("Player_one");
    gga.CogOrder[moved] = "Blank";
    const now = layout();
    assert.throws(undoArrangeCogs, /The board changed since/);
    assert.deepEqual(layout(), now);
});

test("while a cog is held nothing moves; once it's dropped, arranging works again", () => {
    board(MIXED);
    const start = layout();
    const cog = { recycled: false, behaviors: { getBehavior: () => ({ _PixelType: 3 }) } };
    fixture.actors = { 131: [cog] };
    assert.throws(() => arrangeCogs("build"), /Put the cog you're holding down first/);
    assert.deepEqual(layout(), start);
    cog.recycled = true; // dropped: the game keeps the actor to use again
    arrangeCogs("build");
    cog.recycled = false;
    assert.throws(undoArrangeCogs, /Put the cog you're holding down first/);
    delete fixture.actors;
    undoArrangeCogs();
    assert.deepEqual(layout(), start);
});

test("while a click deletes cogs nothing moves: it would hit the cog moved there", (t) => {
    t.after(() => {
        gga.MenuType2 = 0;
        [menu._GenINFO[3], menu._GenINFO[20]] = [0, 0];
    });
    board(MIXED);
    arrangeCogs("build");
    const now = layout();
    gga.MenuType2 = 28;
    [menu._GenINFO[3], menu._GenINFO[20]] = [1, 1];
    for (const run of [() => arrangeCogs("flaggy"), undoArrangeCogs])
        assert.throws(run, /Switch deleting cogs off first/);
    assert.deepEqual(layout(), now);
});

test("at character select nothing happens", () => {
    board(MIXED);
    const [start, name] = [layout(), gga.UserInfo[0]];
    gga.UserInfo[0] = 0;
    assert.throws(() => arrangeCogs("build"), /No character in play/);
    gga.UserInfo[0] = name;
    assert.deepEqual(layout(), start);
});
