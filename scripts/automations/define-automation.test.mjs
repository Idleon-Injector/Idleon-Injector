// The core runs every automation (#17): its toggle cheat starts and stops it, a running one shows in the active-cheats
// list, a tick that throws is reported without stopping anything, and a stopped one never ticks again.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { importRepo, loadGame, loadUi } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

const require = createRequire(import.meta.url);
const TinyRouter = require("../../src/modules/server/tinyRouter");
const { setupApiRoutes } = require("../../src/modules/server/apiRoutes");

mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 0 });
const game = await loadGame();
const { cheat, defineCheat, state } = game;
const { defineAutomation, getAutomations, logDone, switchAutomation } = await importRepo(
    "src/cheats/core/automations.js"
);
const { cheats } = await importRepo("src/cheats/core/registration.js");
const errors = [];
console.error = (...args) => errors.push(args.join(" "));

const ticks = { steady: 0, flaky: 0, command: 0 };
defineCheat({
    name: "fixture",
    message: "fixture",
    allowToggleChildren: true,
    subcheats: [
        { name: "steady", message: "steady loop" },
        { name: "flaky", message: "flaky loop" },
        { name: "picky", message: "picky loop" },
    ],
});
defineCheat({ name: "fixturelog", message: "logging loop" });
let go = () => {}; // what the logging loop does in its next tick
let stands = { waiting: null, failed: null };
defineAutomation({
    id: "fixture.log",
    cheat: "fixturelog",
    interval: 100,
    tick: () => go(),
    status: () => "logging",
    waiting: () => stands.waiting,
    failed: () => stands.failed,
    picks() {
        if (!stands) throw new Error("no game yet");
        return [];
    },
    stop: () => void logDone("Stopped", "it"),
});
defineAutomation({
    id: "fixture.steady",
    cheat: "fixture steady",
    interval: 100,
    tick: () => ticks.steady++,
    status: () => `ticked ${ticks.steady}`,
    waiting: () => null,
    picks: () => [{ what: "row", on: 1, total: 2 }],
});
defineAutomation({
    id: "fixture.flaky",
    cheat: "fixture flaky",
    interval: 100,
    tick() {
        ticks.flaky++;
        throw new Error(`bad tick ${ticks.flaky}`);
    },
    status: () => "flaky",
    waiting: () => null,
    picks: () => [],
});
defineAutomation({
    id: "fixture.picky",
    cheat: "fixture picky",
    interval: 100,
    tick() {},
    status: () => "picky",
    waiting: () => null,
    picks: () => [],
    start() {
        throw new Error("Open the picky menu first.");
    },
});
// A command with its own answer starts and stops its automation itself.
defineCheat({
    name: "fixturecmd",
    message: "command loop",
    fn: (params, on) => switchAutomation("fixture.command", on),
});
defineAutomation({
    id: "fixture.command",
    cheat: "fixturecmd",
    interval: 100,
    tick: () => ticks.command++,
    status: () => "command",
    waiting: () => null,
    picks: () => [],
    start: () => "Command loop on.",
    stop: () => "Command loop off.",
});

const automation = (id) => getAutomations().find((entry) => entry.id === id);

test("a tick's long work runs in slices between frames, one at a time, until it's done, fails or is switched off", async (t) => {
    let [clock, steps, begun] = [0, 0, 0];
    t.mock.method(performance, "now", () => clock);
    const log = () => automation("fixture.log");
    // 10 steps of 2 ms: three to a slice of 5 ms, the next slice 15 ms later.
    const work = function* () {
        begun++;
        for (let i = 0; i < 10; i++) {
            [clock, steps] = [clock + 2, steps + 1];
            yield;
        }
        logDone("Did", "long work");
    };
    const wait = (ms) => {
        for (let i = 0; i < ms; i++) mock.timers.tick(1);
    };
    t.after(async () => {
        await cheat("fixturelog", false);
        go = () => {};
    });

    go = () => work();
    await cheat("fixturelog", true);
    wait(100);
    assert.equal(steps, 3, "the tick's own slice");
    wait(14);
    assert.equal(steps, 3, "the game's turn");
    wait(1);
    assert.equal(steps, 6);
    assert.deepEqual(didOf("fixture.log"), []);
    wait(30);
    assert.equal(steps, 10);
    assert.deepEqual(didOf("fixture.log"), ["Did long work"]);

    // Slower than the 100 ms between two ticks: the next tick waits for it.
    [steps, begun] = [0, 0];
    go = function* () {
        begun++;
        for (;;) yield (clock += 5);
    };
    wait(1000);
    assert.equal(begun, 1);
    await cheat("fixturelog", false);
    const stopped = clock;
    wait(1000);
    assert.equal(clock, stopped, "switched off, its work ends");

    go = function* () {
        begun++;
        yield (clock += 5);
        throw new Error("half way");
    };
    begun = 0;
    await cheat("fixturelog", true);
    wait(115);
    assert.equal(log().failed, "half way");
    assert.equal(log().on, true);
    wait(100);
    assert.equal(begun, 2, "the next tick starts afresh");
    await cheat("fixturelog", false);

    // Nothing is drawn on a hidden page, and its timers hardly run.
    go = () => work();
    steps = 0;
    globalThis.document.hidden = true;
    t.after(() => delete globalThis.document.hidden);
    await cheat("fixturelog", true);
    wait(100);
    assert.equal(steps, 10);
});

test("the toggle cheat starts and stops its automation, which ticks only while on", async () => {
    assert.deepEqual(await cheat("fixture steady"), { ok: true, message: "Activated steady loop." });
    mock.timers.tick(350);
    assert.equal(ticks.steady, 3);
    assert.deepEqual(automation("fixture.steady"), {
        id: "fixture.steady",
        cheat: "fixture steady",
        label: undefined,
        whenOff: undefined,
        startup: true,
        on: true,
        error: null,
        status: "ticked 3",
        did: [],
        waiting: null,
        failed: null,
        picks: [{ what: "row", on: 1, total: 2 }],
    });

    assert.deepEqual(await cheat("fixture steady", false), { ok: true, message: "Deactivated steady loop." });
    mock.timers.tick(1000);
    assert.equal(ticks.steady, 3, "stopping really stops");
    assert.equal(automation("fixture.steady").status, null);

    // A group's "all on" starts its automations too, reporting the one that refused, and "all off" stops them.
    assert.deepEqual(await cheat("fixture", true), { ok: false, message: "Open the picky menu first." });
    assert.deepEqual(
        getAutomations().map(({ id, on }) => [id, on]),
        [
            ["w7.sushi", false],
            ["w7.automation.advicefish", false],
            ["classes.automation.armory", false],
            ["wide.autoboss", false],
            ["w7.automation.bubba", false],
            ["w2.automation.bubbles", false],
            ["w1.automation.orion", false],
            ["w2.automation.poppy", false],
            ["w3.automation.cogs", false],
            ["classes.automation.compass", false],
            ["w3.automation.construction", false],
            ["w4.automation.cooking", false],
            ["account.automation.dailygifts", false],
            ["w6.automation.farming", false],
            ["w5.automation.fountain", false],
            ["w5.automation.gaming", false],
            ["w5.automation.gamingloop", false],
            ["account.automation.gemshop", false],
            ["classes.automation.grimoire", false],
            ["w7.automation.jelly", false],
            ["w3.bookcap", false],
            ["classes.automation.outposts", false],
            ["w1.automation.pets", false],
            ["w3.automation.refinery", false],
            ["w1.automation.resfund", false],
            ["account.automation.shops", false],
            ["w6.automation.sneaking", false],
            ["w6.automation.summoning", false],
            ["w6.automation.summonplay", false],
            ["classes.automation.talents", false],
            ["classes.automation.tesseract", false],
            ["classes.automation.traps", false],
            ["account.automation.vault", false],
            ["fixture.log", false],
            ["fixture.steady", true],
            ["fixture.flaky", true],
            ["fixture.picky", false],
            ["fixture.command", false],
        ]
    );
    assert.equal(state.cheatState.fixture.picky, false);
    mock.timers.tick(100);
    assert.deepEqual([ticks.steady, ticks.flaky], [4, 1]);
    await cheat("fixture", false);
    mock.timers.tick(1000);
    assert.deepEqual([ticks.steady, ticks.flaky], [4, 1]);
});

test("a command switches its automation and answers with the automation's own message", async () => {
    assert.deepEqual(await cheat("fixturecmd", true), { ok: true, message: "Command loop on." });
    assert.deepEqual(await cheat("fixturecmd", true), { ok: true, message: "fixture.command is already on." });
    mock.timers.tick(200);
    assert.deepEqual(await cheat("fixturecmd"), { ok: true, message: "Command loop off." });
    mock.timers.tick(500);
    assert.equal(ticks.command, 2);
});

test("an automation that refuses to start fails its cheat and leaves the toggle off", async () => {
    assert.deepEqual(await cheat("fixture picky"), { ok: false, message: "Open the picky menu first." });
    assert.equal(state.cheatState.fixture.picky, false);
    assert.equal(automation("fixture.picky").on, false);
});

test("a tick that throws is reported, and it and the other automations keep going", async () => {
    await cheat("fixture steady", true);
    await cheat("fixture flaky", true);
    const before = { ...ticks, errors: errors.length };
    mock.timers.tick(300);
    assert.equal(ticks.flaky, before.flaky + 3, "the throwing automation keeps its schedule");
    assert.equal(ticks.steady, before.steady + 3, "the other automation is unaffected");
    assert.equal(automation("fixture.flaky").error, `bad tick ${ticks.flaky}`);
    assert.equal(automation("fixture.flaky").on, true);
    assert.deepEqual(
        errors.slice(before.errors).map((line) => line.split(":")[0]),
        Array(3).fill("Automation fixture.flaky failed")
    );
    await cheat("fixture flaky", false);
    await cheat("fixture steady", false);
    mock.timers.tick(1000);
    assert.equal(ticks.flaky, before.flaky + 3);
    assert.equal(ticks.steady, before.steady + 3);
});

const tickOf = (fn) => {
    go = fn;
    mock.timers.tick(100);
};

test("the last three things an automation did are kept, newest first, with their time", async () => {
    game.gga.GetPlayersUsernames = ["Ann", "Bob"];
    await cheat("fixturelog", true);
    assert.deepEqual(didOf("fixture.log"), []);
    tickOf(() => logDone("Bought", "Bettah_Tools", { to: 1048 }));
    assert.deepEqual(automation("fixture.log").did, [{ what: "Bought Bettah Tools to 1,048", time: Date.now() }]);
    tickOf(() => {});
    tickOf(() => logDone("Claimed", "9 traps"));
    tickOf(() => logDone("Won", "White 6"));
    tickOf(() => logDone("Built", "3D_Printer製Prints_things", { to: 2 }));
    assert.deepEqual(didOf("fixture.log"), ["Built 3D Printer to 2", "Won White 6", "Claimed 9 traps"]);
    assert.deepEqual(didOf("fixture.steady"), [], "another automation's log is its own");
});

test("what one tick does to the same thing is one line, and many alike are one too", () => {
    tickOf(() => {
        logDone("Bought", "Peanut", { count: 30 });
        logDone("Bought", "ROID_RAGIN_IV", { to: 5 });
        logDone("Bought", "Peanut", { count: 1970 });
        logDone("Bought", "ROID_RAGIN_IV", { to: 6 });
    });
    assert.deepEqual(didOf("fixture.log").slice(0, 2), ["Bought Roid Ragin IV to 6", "Bought 2,000 Peanut"]);
    tickOf(() => {
        for (const [i, name] of ["A", "B", "C", "A"].entries()) logDone("Bought", name, { to: i, many: "upgrades" });
        logDone("Claimed", "2 full stacks");
    });
    assert.deepEqual(didOf("fixture.log").slice(0, 2), ["Claimed 2 full stacks", "Bought 3 upgrades"]);
    tickOf(() => logDone("Bought", "2_Hour_Lantern", { count: 8 }));
    assert.equal(didOf("fixture.log")[0], "Bought 8x 2 Hour Lantern");
    // The game writes this name in lower case; the menu's own words ("full stacks") stay as they are.
    tickOf(() => logDone("Bought", "fishy|discount", { to: 7, many: "upgrades" }));
    assert.equal(didOf("fixture.log")[0], "Bought Fishy discount to 7");
});

test("a tick that throws keeps what it had done, says it failed until one works, and its error stays until it does something", () => {
    tickOf(() => {
        logDone("Bought", "Seed", { to: 1 });
        throw new Error("the game broke");
    });
    assert.equal(didOf("fixture.log")[0], "Bought Seed to 1");
    assert.equal(standsOf("fixture.log").failed, "the game broke");
    tickOf(() => {});
    assert.equal(standsOf("fixture.log").failed, null);
    assert.equal(automation("fixture.log").error, "the game broke", "a tick with nothing to do proves nothing");
    tickOf(() => logDone("Bought", "Seed", { to: 2 }));
    assert.equal(automation("fixture.log").error, null);
    errors.length = 0;
});

test("waiting and its own failure are told only while it is on; what can't be asked yet is null", async () => {
    stands = { waiting: "Waiting for the vault to close", failed: "It gave up" };
    assert.deepEqual(standsOf("fixture.log"), { ...stands, picks: [] });
    await cheat("fixturelog", false);
    assert.deepEqual(standsOf("fixture.log"), { waiting: null, failed: null, picks: [] });
    await cheat("fixturelog", true);
    stands = null;
    assert.deepEqual(standsOf("fixture.log"), { waiting: null, failed: null, picks: null });
    stands = { waiting: null, failed: null };
});

test("the log stays when it's switched off and on, and goes with the account", async () => {
    logDone("Bought", "by hand");
    assert.notEqual(didOf("fixture.log")[0], "Bought by hand", "outside an automation nothing is noted");
    await cheat("fixturelog", false);
    assert.equal(didOf("fixture.log")[0], "Stopped it", "stopping can finish a line");
    await cheat("fixturelog", true);
    assert.equal(didOf("fixture.log").length, 3);
    game.gga.GetPlayersUsernames = ["Cid"]; // signed out and in as someone else
    tickOf(() => logDone("Won", "White 1"));
    assert.deepEqual(didOf("fixture.log"), ["Won White 1"]);
    game.gga.GetPlayersUsernames = ["Ann", "Bob"];
    assert.deepEqual(didOf("fixture.log"), []);
    await cheat("fixturelog", false);
});

test("what is switched on counts an id's last entry, as the automations read them", async () => {
    const { countOn } = await importRepo("src/cheats/helpers/automation/engine.js");
    const entries = [{ id: "0", on: true }, { id: 0, on: false }, { id: 1, on: true }, { id: 9, on: true }]; // prettier-ignore
    assert.deepEqual(countOn("row", [0, 1, 2], entries), { what: "row", on: 1, total: 3 });
});

test("a running automation shows in the WebUI's active-cheats list, and a click there turns it off", async () => {
    const client = Object.assign(new EventEmitter(), { Runtime: game.runtime });
    const router = new TinyRouter();
    setupApiRoutes(router, "context", client, { cheatConfig: {}, startupCheats: [], injectorConfig: {} });
    const { store } = await loadUi(router);

    await cheat("fixturecmd", true);
    await cheat("fixture steady", true);
    await store.loadCheatStates();
    assert.deepEqual(store.getActiveCheats().sort(), ["fixture steady", "fixturecmd"]);

    // The list sends the opposite of what it shows, so a second click can't turn it back on.
    assert.equal((await store.executeCheat("fixturecmd")).ok, true);
    await store.loadCheatStates();
    assert.deepEqual(store.getActiveCheats(), ["fixture steady"]);
    assert.equal(automation("fixture.command").on, false);
    await cheat("fixture steady", false);
});

test("every automation's cheat is a command, and the folder holds the real ones", async () => {
    const { automationFiles } = await importRepo("rollup.config.mjs");
    assert.ok(automationFiles().includes("autoboss.js"), "automation files are found by scanning the folder");
    assert.ok(!automationFiles().includes("_example.js"));
    for (const { id, cheat: command } of getAutomations()) assert.ok(cheats[command], `${id}: ${command}`);
    assert.deepEqual(
        getAutomations()
            .map(({ id }) => id)
            .filter((id) => !id.startsWith("fixture")),
        [
            "w7.sushi",
            "w7.automation.advicefish",
            "classes.automation.armory",
            "wide.autoboss",
            "w7.automation.bubba",
            "w2.automation.bubbles",
            "w1.automation.orion",
            "w2.automation.poppy",
            "w3.automation.cogs",
            "classes.automation.compass",
            "w3.automation.construction",
            "w4.automation.cooking",
            "account.automation.dailygifts",
            "w6.automation.farming",
            "w5.automation.fountain",
            "w5.automation.gaming",
            "w5.automation.gamingloop",
            "account.automation.gemshop",
            "classes.automation.grimoire",
            "w7.automation.jelly",
            "w3.bookcap",
            "classes.automation.outposts",
            "w1.automation.pets",
            "w3.automation.refinery",
            "w1.automation.resfund",
            "account.automation.shops",
            "w6.automation.sneaking",
            "w6.automation.summoning",
            "w6.automation.summonplay",
            "classes.automation.talents",
            "classes.automation.tesseract",
            "classes.automation.traps",
            "account.automation.vault",
        ]
    );
});

test("each automation's tests say what it notes as done (did.mjs)", () => {
    const scripts = fileURLToPath(new URL("..", import.meta.url));
    const tests = readdirSync(scripts, { recursive: true }).filter((file) => file.endsWith(".test.mjs"));
    const code = tests.map((file) => readFileSync(join(scripts, file), "utf8")).join("\n");
    for (const { id } of getAutomations().filter(({ id }) => !id.startsWith("fixture")))
        assert.ok(
            code.includes(`didOf("${id}")`),
            `No test says what ${id} did. Call logDone() in it once the game has taken what it does, and check the line in its test with didOf("${id}") from scripts/automations/did.mjs.`
        );
});

test("automations switched on together tick once a second each, none in the same frame as another", (t) => {
    const clock = Date.now();
    t.mock.method(performance, "now", () => Date.now());
    const at = {};
    const ids = Array.from({ length: 25 }, (_, i) => `fixture.together${i}`);
    for (const id of ids) {
        at[id] = [];
        const tick = () => at[id].push(Date.now() - clock);
        const interval = id.endsWith("7") ? 2000 : 1000;
        defineAutomation({ id, cheat: id, interval, tick, status: () => "", waiting: () => null, picks: () => [] });
    }
    for (const id of ids) switchAutomation(id, true);
    for (let ms = 0; ms < 4000; ms += 10) mock.timers.tick(10);
    assert.deepEqual(at[ids[0]], [1000, 2000, 3000, 4000], "the first one starts at once");
    assert.deepEqual(at[ids[1]], [1030, 2030, 3030], "the next a little after it, and it keeps that place");
    const places = ids.map((id) => at[id][0] % 1000).sort((a, b) => a - b);
    assert.ok(
        places.every((place, i) => i === 0 || place - places[i - 1] >= 30),
        places.join()
    );

    for (const id of ids.slice(1)) switchAutomation(id, false);
    const [, second] = ids;
    switchAutomation(second, true);
    switchAutomation(second, false);
    const before = at[second].length;
    mock.timers.tick(3000);
    assert.equal(at[second].length, before, "switched off while it waits for its place, it never starts");
    switchAutomation(ids[0], false);
});

const everySecond = (id, tick) =>
    defineAutomation({ id, cheat: id, interval: 1000, tick, status: () => "", waiting: () => null, picks: () => [] });

test("automations whose start a busy game held up still get their own places", (t) => {
    // The game is busy: the clock moves on, and every timer due by then fires at that one moment.
    let clock = 0;
    let timers = [];
    const add = (fn, ms, every) => {
        timers.push({ fn, at: clock + ms, every });
        return timers.at(-1);
    };
    const drop = (timer) => void (timers = timers.filter((one) => one !== timer));
    const passes = (ms) => {
        clock += ms;
        for (let due; (due = timers.filter(({ at }) => at <= clock).sort((a, b) => a.at - b.at)[0]); ) {
            if (!due.every) drop(due);
            // As Chromium does: a late interval keeps its beat and leaves out the ones it missed.
            else due.at += due.every * Math.ceil((clock - due.at + 1) / due.every);
            due.fn();
        }
    };
    t.mock.method(performance, "now", () => clock);
    t.mock.method(globalThis, "setTimeout", (fn, ms) => add(fn, ms));
    t.mock.method(globalThis, "setInterval", (fn, ms) => add(fn, ms, ms));
    t.mock.method(globalThis, "clearInterval", drop);

    for (const busy of [400, 1000, 2500]) {
        const at = {};
        const ids = Array.from({ length: 24 }, (_, i) => `fixture.busy${busy}.${i}`);
        for (const id of ids) {
            at[id] = [];
            const tick = () => at[id].push(clock);
            everySecond(id, tick);
        }
        for (const id of ids) switchAutomation(id, true);
        passes(busy);
        const last = ids.at(-1);
        switchAutomation(last, false); // held up, so it waits for its place again
        const later = `fixture.busy${busy}.later`;
        at[later] = [];
        everySecond(later, () => at[later].push(clock));
        switchAutomation(later, true);
        for (let ms = 0; ms < 5000; ms++) passes(1);

        const running = [...ids.slice(0, -1), later];
        const places = running.map((id) => at[id].at(-1) % 1000).sort((a, b) => a - b);
        const gaps = places.map((place, i) => (places[i + 1] ?? places[0] + 1000) - place);
        assert.ok(Math.min(...gaps) >= 15, `busy for ${busy} ms: ${places.join()}`);
        assert.deepEqual(at[last], [], "switched off while it waits again, it never starts");
        for (const id of running) switchAutomation(id, false);
        assert.deepEqual(timers, [], "nothing is left running");
    }
});

test("automations switched on at scattered moments don't run out of places", (t) => {
    let now = 0;
    t.mock.method(performance, "now", () => now);
    const starts = [];
    t.mock.method(globalThis, "setInterval", () => starts.push(now));
    t.mock.method(globalThis, "setTimeout", (fn, ms) => starts.push(now + ms));
    t.mock.method(globalThis, "clearInterval", () => {});
    const ids = Array.from({ length: 28 }, (_, i) => `fixture.scattered${i}`);
    ids.forEach((id, i) => {
        // The first ones 59 ms apart: no room for another at 30 ms from both.
        now = i < 17 ? i * 59 : 5000 + i;
        everySecond(id, () => {});
        switchAutomation(id, true);
    });
    const places = starts.map((at) => at % 1000).sort((a, b) => a - b);
    const gaps = places.map((place, i) => (places[i + 1] ?? places[0] + 1000) - place);
    assert.ok(Math.min(...gaps) >= 15, places.join());
    for (const id of ids) switchAutomation(id, false);
});
