// Automation (#447): "automation cogs" keeps the cog board arranged for the picked rate. A search is a lot of work, so most
// of this is about when it doesn't search.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { COG_MATRICES, cogMenu, setCogs } from "../fake-cog-board.mjs";
import { importRepo, loadCommonJs, loadGame } from "../known-bugs/index.mjs";
import { didOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
// How long each look at the clock takes, in ms: at 0 a search is done in one go, above it one slice at a time.
let [clock, passes] = [0, 0];
mock.method(performance, "now", () => (clock += passes));
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");
const { behavior } = await importRepo("src/cheats/core/globals.js");

const CHEAT = "automation cogs";
const OFF_FIRST = { ok: false, message: "Switch Cogs automation off first." };
let exp; // a character's own EXP
let speed; // a character's own build speed, by its place in GetPlayersUsernames
let multiplier; // the game's own on every character's build speed and flaggy rate
let held; // the actors the player can hold a cog with
let menu;
let calculations; // how often the board was worked out: a search does it twice or more, a look never

const COGS = {
    0: ["Player_one", { a: 100, c: 10 }],
    1: ["Cog1A00", { a: 50 }],
    97: ["Player_two", { a: 100, c: 10 }],
    108: ["Cog2A00", { e: 50, f: 20, h: "adjacent" }],
    109: ["Cog1A01", { c: 70 }],
};
/** A character in game with these cogs; spots 0-2 take cogs. */
function setUp(cogs = COGS, unlocked = 3) {
    context["com.stencyl.Engine"].engine.scene = { name: "W3_Town" };
    Object.assign(gga.CustomLists.h, {
        MapName: Object.assign(Array(400).fill("Other"), { 100: "W3_Town" }),
        CogMatrices: COG_MATRICES,
    });
    [exp, speed, held, calculations] = [1000, [100, 100], [], 0];
    multiplier = { ExtraBuildSPDmulti: 1, ExtraFlaggyRatemulti: 1 };
    Object.assign(gga, {
        CurrentMap: 100,
        MenuType2: 0,
        UserInfo: ["one"],
        GetPlayersUsernames: ["one", "two"],
        TowerInfo: [1],
    });
    setCogs(gga, cogs, unlocked);
    arrive();
    context["scripts.ActorEvents_345"]._customBlock_WorkbenchStuff = (kind, character) =>
        ({ CogSlots: 20, PlayerConExp: exp, PlayerBuildSpd: speed[character], ...multiplier })[kind] ?? 0;
    context["scripts.ActorEvents_124"]._customBlock_NotateNumber = String;
    behavior.getActorType = (type) => type;
    behavior.getActorsOfType = () => held;
    behavior.getCurrentSceneName = () => "W3_Town";
    setRate("build");
}
/** The game makes the menu's behavior anew with every map and works the board out at once. */
function arrive() {
    menu = cogMenu(gga, () => exp);
    const calculate = menu._customEvent_WorkbenchStuff2;
    menu._customEvent_WorkbenchStuff2 = function () {
        calculations++;
        calculate.call(this);
    };
    gga.PixelHelperActor[8] = { behaviors: { getBehavior: () => menu } };
    menu._TRIGGEREDtext = "m";
    menu._customEvent_WorkbenchStuff2();
    calculations = 0;
}
const setRate = (cogsRate) => state.updateCheatConfig({ automation: { cogsRate } });
const read = () => readComputed("automation", "cogs").value;
const automation = () => getAutomations().find(({ id }) => id === "w3.automation.cogs");
const seconds = (count) => mock.timers.tick(count * 1000);
const names = () => gga.CogOrder.filter((name) => name !== "Blank").sort();
const searched = () => {
    const did = calculations > 0;
    calculations = 0;
    return did;
};
/** Each test's automation, switched off however the test ends. */
const testOn = (name, run) =>
    test(name, async () => {
        setUp();
        try {
            await run();
        } finally {
            await cheat(CHEAT, false);
        }
    });

test("off: nothing moves, and the page reads the rates, the setting and that nothing can be undone", () => {
    setUp();
    const order = [...gga.CogOrder];
    seconds(120);
    assert.deepEqual(gga.CogOrder, order);
    assert.equal(searched(), false);
    assert.deepEqual(read(), {
        on: false,
        status: "Off",
        rate: "build",
        rates: { build: "150", flaggy: "10", exp: "2000" },
        unlocked: true,
        undo: false,
    });
});

testOn("on: the board is arranged within a second, then only looked at", async () => {
    const cogs = names();
    assert.equal((await cheat(CHEAT, true)).ok, true);
    assert.equal(read().status, "Checking the board");
    seconds(1);
    assert.equal(read().rates.build, "225", "the booster between the character and the cog");
    assert.equal(read().status, "Best layout found for build rate · cogs moved 0m ago");
    assert.equal(automation().status, read().status);
    assert.deepEqual(didOf("w3.automation.cogs"), ["Moved cogs for build rate"]);
    assert.deepEqual(names(), cogs, "no cog lost or doubled");
    assert.equal(searched(), true);
    seconds(600);
    assert.equal(searched(), false, "nothing changed in ten minutes");
});

testOn("a new cog is placed within 3 seconds, a worse one costs one search and moves nothing", async () => {
    await cheat(CHEAT, true);
    seconds(1);
    searched();
    seconds(20); // the rest after a search
    gga.CogOrder[110] = "Cog1A02";
    gga.CogMap[110] = { h: { a: 400 } };
    seconds(2);
    assert.equal(searched(), false, "not before the 3 seconds are over");
    seconds(1);
    assert.equal(searched(), true);
    assert.ok(gga.CogOrder.indexOf("Cog1A02") < 3);

    const order = [...gga.CogOrder];
    const blank = gga.CogOrder.indexOf("Blank", 108);
    gga.CogOrder[blank] = "Cog1A03";
    gga.CogMap[blank] = { h: { a: 1 } };
    seconds(19);
    assert.equal(searched(), false, "resting 20 seconds after the last search");
    seconds(1);
    assert.equal(searched(), true);
    order[blank] = "Cog1A03";
    assert.deepEqual(gga.CogOrder, order);
    seconds(600);
    assert.equal(searched(), false);
});

testOn("a cog with new stats, a newly unlocked spot and cogs moved by hand each count as a change", async () => {
    await cheat(CHEAT, true);
    seconds(1);
    searched();
    gga.CogMap[gga.CogOrder.indexOf("Cog1A01")].h.a = 900; // the same name in the same spot
    seconds(20);
    assert.ok(gga.CogOrder.indexOf("Cog1A01") < 3);
    const build = Number(read().rates.build);
    searched();
    gga.FlagUnlock[3] = -11;
    seconds(20);
    assert.equal(searched(), true);
    assert.ok(Number(read().rates.build) > build, "the fourth spot is used");

    const best = read().rates.build;
    const from = gga.CogOrder.indexOf("Cog1A01");
    for (const list of [gga.CogOrder, gga.CogMap]) [list[from], list[115]] = [list[115], list[from]];
    seconds(20);
    assert.equal(read().rates.build, best, "put back on the board");
});

testOn("a character's own speed creeping up is no change until it's a tenth more", async () => {
    await cheat(CHEAT, true);
    seconds(1);
    searched();
    speed = [105, 109];
    seconds(20);
    assert.equal(searched(), false);
    speed = [105, 111];
    seconds(3);
    assert.equal(searched(), true);
    speed = [112, 118];
    seconds(20);
    assert.equal(searched(), false, "counted from the last search");
});

testOn("what the game multiplies every character's rate by counts too", async () => {
    for (const [rate, kind] of [
        ["build", "ExtraBuildSPDmulti"],
        ["flaggy", "ExtraFlaggyRatemulti"],
    ]) {
        // prettier-ignore
        setRate(rate);
        await cheat(CHEAT, true);
        seconds(1);
        searched();
        multiplier[kind] = 1.5;
        seconds(20);
        assert.equal(searched(), true, rate);
        await cheat(CHEAT, false);
    }
});

testOn("another rate picked is arranged for at once", async () => {
    await cheat(CHEAT, true);
    seconds(1);
    const best = { flaggy: ["flaggy rate", 80], exp: ["construction EXP", 2200], build: ["build rate", 225] };
    for (const [rate, [name, value]] of Object.entries(best)) {
        searched();
        setRate(rate);
        assert.equal(read().status, "Checking the board");
        seconds(1);
        assert.equal(read().rate, rate);
        assert.equal(searched(), true);
        assert.equal(Number(read().rates[rate]), value);
        assert.match(read().status, new RegExp(`^Best layout found for ${name}`));
    }
});

testOn("a board that is at its best already says so, without cogs moved", async () => {
    const did = didOf("w3.automation.cogs");
    await cheat("cogs build");
    await cheat(CHEAT, true);
    seconds(1);
    assert.equal(read().status, "Best layout found for build rate");
    assert.deepEqual(didOf("w3.automation.cogs"), did);
});

testOn("a rate the config file can't mean counts as build", async () => {
    for (const rate of ["speed", "toString", null, 5]) {
        setRate(rate);
        assert.equal(read().rate, "build");
    }
    await cheat(CHEAT, true);
    seconds(1);
    assert.equal(read().rates.build, "225");
    assert.equal(automation().error, null);
});

testOn("a held cog pauses it quietly; it goes on the second the cog is down", async () => {
    const cog = { recycled: false, behaviors: { getBehavior: () => ({ _PixelType: 3 }) } };
    held = [cog];
    const order = [...gga.CogOrder];
    await cheat(CHEAT, true);
    seconds(90);
    assert.deepEqual(gga.CogOrder, order);
    assert.equal(read().status, "Paused while you hold a cog");
    assert.equal(automation().error, null);
    cog.recycled = true;
    seconds(1);
    assert.equal(read().rates.build, "225");
});

testOn("deleting cogs on the open board pauses it, as a click would hit the cog moved there", async () => {
    menu._GenINFO[3] = 1;
    menu._GenINFO[20] = 1;
    gga.MenuType2 = 28;
    await cheat(CHEAT, true);
    seconds(5);
    assert.equal(searched(), false);
    assert.equal(read().status, "Paused while deleting cogs is on");
    gga.MenuType2 = 0; // closed with it still on
    seconds(1);
    assert.equal(read().rates.build, "225");
});

testOn("nothing loaded yet, as at launch or character select: it waits quietly, then starts", async () => {
    const actor = gga.PixelHelperActor[8];
    const unloaded = { rates: null, unlocked: null, undo: false };
    const waiting = { on: true, status: "Waiting for a character to be in game", rate: "build", ...unloaded };
    gga.PixelHelperActor[8] = 0; // the game's "not created yet"
    await cheat(CHEAT, true);
    seconds(90);
    assert.deepEqual(read(), waiting);

    gga.PixelHelperActor[8] = actor;
    const { _GenINFO } = menu;
    menu._GenINFO = [0, -1, 0, 0, 0, 0, 0, {}, []]; // the menu is there, the board not worked out
    seconds(5);
    assert.deepEqual(read(), waiting);

    menu._GenINFO = _GenINFO;
    context["com.stencyl.Engine"].engine.scene = { name: "PlayerSelect" };
    seconds(5);
    assert.deepEqual(read(), waiting);
    assert.equal(searched(), false);
    assert.equal(automation().error, null);

    context["com.stencyl.Engine"].engine.scene = { name: "W3_Town" };
    seconds(1);
    assert.equal(read().rates.build, "225");
});

testOn("before Construction's first building nothing is done", async () => {
    gga.TowerInfo = [0];
    await cheat(CHEAT, true);
    seconds(120);
    assert.equal(searched(), false);
    assert.equal(read().status, "Cogs aren't unlocked yet");
    assert.equal(read().unlocked, false);
});

testOn("a character switch loads the same cogs again: no search", async () => {
    await cheat(CHEAT, true);
    seconds(1);
    gga.CogOrder = [...gga.CogOrder];
    gga.CogMap = gga.CogMap.map((cog) => ({ h: Object.fromEntries(Object.entries(cog.h).reverse()) }));
    gga.UserInfo = ["two"];
    arrive();
    seconds(120);
    assert.equal(searched(), false);
    assert.equal(read().rates.build, "225");
});

testOn("switched off it stops; switched on again it looks at once", async () => {
    await cheat(CHEAT, true);
    seconds(30);
    await cheat(CHEAT, false);
    gga.CogOrder[110] = "Cog1A02";
    gga.CogMap[110] = { h: { a: 400 } };
    searched();
    seconds(120);
    assert.equal(searched(), false);
    assert.equal(read().status, "Off");
    await cheat(CHEAT, true);
    seconds(1);
    assert.ok(gga.CogOrder.indexOf("Cog1A02") < 3);
});

testOn("a search that fails is reported once, not every second, and tried again after a change", async () => {
    const { CogMatrices } = gga.CustomLists.h;
    gga.CustomLists.h.CogMatrices = undefined;
    const errors = mock.method(console, "error", () => {});
    await cheat(CHEAT, true);
    seconds(300);
    errors.mock.restore();
    assert.equal(errors.mock.callCount(), 1);
    assert.notEqual(automation().error, null);
    assert.equal(read().status, "The search failed. It tries again when the cogs change");
    gga.CustomLists.h.CogMatrices = CogMatrices;
    gga.CogOrder[110] = "Cog1A02";
    gga.CogMap[110] = { h: { a: 400 } };
    seconds(3);
    assert.ok(gga.CogOrder.indexOf("Cog1A02") < 3);
});

/** Runs `during` in the middle of a search, then the search to its end. */
async function searching(during) {
    passes = 1;
    try {
        await cheat(CHEAT, true);
        mock.timers.tick(1100);
        await during();
        // In small steps: a timer started inside a tick waits for the next one.
        for (let i = 0; i < 4000; i++) mock.timers.tick(15);
    } finally {
        passes = 0;
    }
}

testOn("a search goes on over many frames, moves nothing until it's done, and ends on the same board", async () => {
    await cheat("cogs build");
    const best = [...gga.CogOrder];
    await cheat("cogs undo");
    const start = [...gga.CogOrder];
    await searching(() => {
        assert.equal(read().status, "Checking the board");
        assert.equal(automation().failed, null);
        assert.deepEqual(gga.CogOrder, start);
    });
    assert.deepEqual(gga.CogOrder, best);
    assert.equal(didOf("w3.automation.cogs")[0], "Moved cogs for build rate");
    searched();
    seconds(600);
    assert.equal(searched(), false, "one search was enough");
});

testOn("a cog that lands during a search is kept and placed by the next one", async () => {
    await searching(() => {
        gga.CogOrder[110] = "Cog1A02";
        gga.CogMap[110] = { h: { a: 400 } };
    });
    assert.ok(gga.CogOrder.indexOf("Cog1A02") < 3);
    assert.deepEqual(names(), ["Cog1A00", "Cog1A01", "Cog1A02", "Cog2A00", "Player_one", "Player_two"]);
});

testOn("a cog picked up during a search stops it from moving any until the cog is down", async () => {
    const order = [...gga.CogOrder];
    const cog = { recycled: false, behaviors: { getBehavior: () => ({ _PixelType: 3 }) } };
    await searching(() => (held = [cog]));
    assert.deepEqual(gga.CogOrder, order);
    assert.equal(automation().error, null);
    cog.recycled = true;
    seconds(1);
    assert.equal(read().rates.build, "225");
});

testOn("another rate picked during a search is the one arranged for", async () => {
    await searching(() => setRate("flaggy"));
    assert.equal(read().rates.flaggy, "80");
    assert.equal(didOf("w3.automation.cogs")[0], "Moved cogs for flaggy rate");
});

testOn("switched off during a search, no cog moves", async () => {
    const order = [...gga.CogOrder];
    await searching(() => cheat(CHEAT, false));
    assert.deepEqual(gga.CogOrder, order);
});

testOn("while it's on, the one-time commands and undo are refused; nothing moves", async () => {
    await cheat(CHEAT, true);
    seconds(1);
    const order = [...gga.CogOrder];
    for (const goal of ["build", "flaggy", "exp", "undo"]) assert.deepEqual(await cheat(`cogs ${goal}`), OFF_FIRST);
    assert.equal((await cheat("cogs fast")).message, "Use cogs build, flaggy, exp or undo.");
    assert.deepEqual(gga.CogOrder, order);
});

testOn(
    "a one-time arrangement can be undone, until the automation moves cogs; its own leave nothing to undo",
    async () => {
        const start = [...gga.CogOrder];
        await cheat("cogs flaggy");
        assert.equal(read().undo, true);
        await cheat(CHEAT, true);
        assert.equal(read().undo, false, "refused while it's on");
        await cheat(CHEAT, false);
        assert.equal(read().undo, true, "on and off again before it did anything");
        await cheat("cogs undo");
        assert.deepEqual(gga.CogOrder, start);
        assert.equal(read().undo, false);

        await cheat("cogs flaggy");
        await cheat(CHEAT, true);
        seconds(1);
        await cheat(CHEAT, false);
        assert.equal(read().undo, false);
        assert.deepEqual(await cheat("cogs undo"), { ok: false, message: "Nothing to undo." });

        await cheat("cogs flaggy");
        assert.equal(read().undo, true);
        gga.CogOrder[110] = "Cog1A02"; // a new cog: the board isn't the one to go back from
        assert.equal(read().undo, false);
    }
);

test("a switch saved on starts with the game still loading, and works once a character is in", async () => {
    setUp();
    const actor = gga.PixelHelperActor[8];
    gga.PixelHelperActor = Array(28).fill(0);
    Object.assign(gga, { CogOrder: [], CogMap: [], TowerInfo: [] });
    const { deepMerge } = loadCommonJs("src/modules/utils/objectUtils.js");
    const defaults = loadCommonJs("config.js").cheatConfig;
    assert.equal(defaults.automation.cogsRate, "build");
    state.updateCheatConfig({ automation: deepMerge(defaults, { automation: { cogsRate: "flaggy" } }).automation });
    assert.equal((await cheat(CHEAT, true)).ok, true);
    seconds(10);
    assert.equal(automation().error, null);
    setCogs(gga, COGS, 3);
    gga.TowerInfo = [1];
    gga.PixelHelperActor[8] = actor;
    arrive();
    seconds(1);
    assert.equal(read().rate, "flaggy");
    assert.equal(read().rates.flaggy, "80");
    await cheat(CHEAT, false);
});
