// The cog board's Arrange (#447): it only moves cogs, never ends lower, and Undo puts every one back. The fake menu
// works the board out its own way, from the game's rules, so a wrong rule in the solver shows as a worse board here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { createFakeGame } from "./page-shots/fake-game.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const MATRICES = [
    [[0, 1], [0, -1], [1, 0], [-1, 0]],
    [[1, 1], [1, -1], [-1, -1], [-1, 1]],
    [[-1, 0], [-2, 0], [-1, 1], [-1, -1], [-2, 1], [-2, -1]],
    [[1, 0], [2, 0], [1, 1], [1, -1], [2, 1], [2, -1]],
    [[0, -1], [0, -2], [-1, -1], [1, -1], [-1, -2], [1, -2]],
    [[0, 1], [0, 2], [1, 1], [-1, 1], [1, 2], [-1, 2]],
    [[0, 0]],
    [[0, 0]],
    [[2, 2], [2, -2], [-2, 2], [-2, -2]],
    [[0, 1], [0, -1], [1, 0], [-1, 0]],
    [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, -1], [-1, 1], [0, 2], [0, -2], [2, 0], [-2, 0]],
]; // prettier-ignore
const PATTERNS = ["adjacent", "diagonal", "left", "right", "up", "down", "", "", "corners", "", "around"];
let EXP = 1000; // a character's own EXP

const fixture = fakeGameData();
fixture.computed._customBlock_WorkbenchStuff = { CogSlots: () => shelfSize, PlayerConExp: () => EXP };
const game = await createFakeGame(fixture);
const { gga } = game;
const { cList } = await importRepo("src/cheats/core/globals.js");
const { arrangeCogs, undoArrangeCogs } = await importRepo("src/cheats/helpers/cogBoard.js");
cList.CogMatrices = MATRICES;
let shelfSize = 20;

const number = (value) => Number(value) || 0;
const reaches = (pattern, from, to) => {
    const [x, y] = [(to % 12) - (from % 12), Math.floor(to / 12) - Math.floor(from / 12)];
    if (pattern === "row") return y === 0;
    if (pattern === "column") return x === 0;
    if (pattern === "everything") return true;
    return (MATRICES[PATTERNS.indexOf(pattern)] ?? []).some(([column, row]) => column === x && row === y);
};
const menu = {
    _GenINFO: [],
    _customEvent_WorkbenchStuff2() {
        assert.equal(this._TRIGGEREDtext, "m");
        const spots = gga.CogMap.map((cog) => ({ ...cog.h }));
        const boosted = (spot, stat, boost) =>
            number(spots[spot][stat]) *
            (1 + spots.slice(0, 96).reduce((sum, cog, from) =>
                sum + (from !== spot && reaches(cog.h, from, spot) ? number(cog[boost]) : 0), 0) / 100); // prettier-ignore
        const board = [...Array(96).keys()];
        const spread = board.reduce((sum, spot) => sum + number(spots[spot].d), 0);
        this._GenINFO[12] = [
            board.reduce((sum, spot) => sum + boosted(spot, "a", "e"), 0),
            spread,
            board.reduce((sum, spot) => sum + boosted(spot, "c", "g"), 0),
        ];
        this._GenINFO[8] = spots.map((cog, spot) => {
            if (!gga.CogOrder[spot].startsWith("Player_")) return { h: cog };
            cog.b = EXP;
            let exp = (spot < 96 ? boosted(spot, "b", "f") : EXP) * (1 + spread / 100);
            if (exp < 1e6) exp = Math.floor(exp + 1e-9); // a hair up, so 1610 isn't 1609 from float sums
            gga.CogMap[spot].h.b = exp; // as the game does: the boosted EXP overwrites the character's own
            return { h: { ...cog, b: exp } };
        });
    },
};
gga.PixelHelperActor[8] = { behaviors: { getBehavior: (name) => name === "ActorEvents_481" && menu } };

/** A board with `cogs` by spot ([name, stats]), the first `unlocked` spots open. */
function board(cogs, unlocked = 96) {
    gga.CogOrder = Array.from({ length: 252 }, (_, spot) => cogs[spot]?.[0] ?? "Blank");
    gga.CogMap = Array.from({ length: 252 }, (_, spot) => ({ h: { ...cogs[spot]?.[1] } }));
    gga.FlagUnlock = Array.from({ length: 252 }, (_, spot) => (spot < unlocked ? -11 : 0));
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

test("a complete four-part cog stays together", () => {
    const part = { a: 800, e: 1.25, f: 20, h: "everything" };
    board({
        ...MIXED,
        12: ["CogZA00", part],
        13: ["CogZA01", part],
        24: ["CogZA02", part],
        25: ["CogZA03", part],
    });
    arrangeCogs("build");
    assert.deepEqual([12, 13, 24, 25].map((spot) => gga.CogOrder[spot]), ["CogZA00", "CogZA01", "CogZA02", "CogZA03"]); // prettier-ignore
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

test("at character select nothing happens", () => {
    board(MIXED);
    const [start, name] = [layout(), gga.UserInfo[0]];
    gga.UserInfo[0] = 0;
    assert.throws(() => arrangeCogs("build"), /No character in play/);
    gga.UserInfo[0] = name;
    assert.deepEqual(layout(), start);
});
