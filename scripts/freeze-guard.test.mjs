// The freeze guard: a failing timer ends its own turn, not the game's frames, and its error is still told. While a
// character loads or the game writes its save, the game stops as before, so nothing half done is saved.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { captureLogger, importRepo, loadCommonJs, loadGame } from "./known-bugs/index.mjs";

const { context, gga, state } = await loadGame({ setupDone: false });

// The game's own timer list and frame (com.stencyl.Engine, TimedTask): an error leaves the frame before it asks for the
// next one.
const engine = Object.create(
    (context["com.stencyl.Engine"].prototype = {
        addTask(timer) {
            this.tasks.push(timer);
        },
    })
);
let running;
const frame = () => {
    running = false;
    for (const timer of [...engine.tasks]) {
        timer.timer -= 10;
        if (timer.timer > 0) continue;
        timer.toExecute(timer);
        if (timer.repeats) timer.timer += timer.interval;
        else engine.tasks.splice(engine.tasks.indexOf(timer), 1);
    }
    running = true;
};
const every = (interval, toExecute, repeats = true) =>
    engine.addTask({ interval, timer: interval, repeats, toExecute });
/** Run `count` frames, stopping where the game would. */
const frames = (count) => {
    let error;
    for (let i = 0; i < count && running; i++) {
        try {
            frame();
        } catch (thrown) {
            error = thrown;
        }
    }
    return error;
};

const { setup } = await importRepo("src/cheats/core/setup.js");
await setup.call(context);

const told = [];
globalThis.queueMicrotask = (rethrow) => {
    try {
        rethrow();
    } catch (error) {
        told.push(error);
    }
};
beforeEach((t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1e12 });
    engine.tasks = [];
    running = true;
    told.length = 0;
    state.cheatConfig.freezeGuard = true;
    gga.PixelHelperActor = [{ actor: "menu" }, 0, 0];
    gga.FamilyValuesMap = { h: { SwapPlayerStatus: "Login" } };
});

test("a failing timer doesn't stop the game, and the others and its own next turns go on", () => {
    const ran = { bad: 0, good: 0 };
    every(20, () => {
        if (++ran.bad === 1) throw new TypeError("one bad value");
    });
    every(10, () => ran.good++);
    assert.equal(frames(10), undefined);
    assert.deepEqual([running, ran], [true, { bad: 5, good: 10 }]);
    assert.deepEqual(
        told.map((error) => error.message),
        ["one bad value"],
        "the error itself, with its own stack"
    );
});

test("a timer that runs once is done after its error", () => {
    every(
        10,
        () => {
            throw new Error("only once");
        },
        false
    );
    frames(3);
    assert.deepEqual([running, engine.tasks.length, told.length], [true, 0, 1]);
});

test("a timer that always fails is told every 5 s, not at each turn", (t) => {
    every(10, () => {
        throw new Error("always");
    });
    frames(100);
    assert.equal(told.length, 1);
    t.mock.timers.tick(5000);
    frames(100);
    assert.equal(told.length, 2);
    assert.equal(running, true);
});

test("the timer gets what the game gives it", () => {
    let got;
    every(10, function (timer) {
        got = [this === timer, timer === engine.tasks[0]];
    });
    frames(1);
    assert.deepEqual(got, [true, true]);
});

for (const [when, change] of [
    ["at character select", () => (gga.PixelHelperActor = [0, 0, 0])],
    ["while the local save is written", () => (gga.PixelHelperActor = [])],
    ["while a character is loading", () => (gga.FamilyValuesMap.h.SwapPlayerStatus = "Swap")],
    ["with the setting off", () => (state.cheatConfig.freezeGuard = false)],
]) {
    test(`${when} the game stops at the error, as without the guard`, () => {
        change();
        every(10, () => {
            throw new Error("half done");
        });
        assert.equal(frames(5)?.message, "half done");
        assert.equal(running, false);
    });
}

test("the save's own error stops the game: the lists it had set aside are not back", () => {
    every(10, () => {
        gga.PixelHelperActor = []; // Design_23_23_EveryScene._event_SAVING
        throw new Error("the save broke off");
    });
    assert.equal(frames(5)?.message, "the save broke off");
});

test("a game error lands in the help report and, once, in the log file", async () => {
    let hear;
    const domain = (own = {}) => new Proxy(own, { get: (it, key) => it[key] ?? (async () => {}) });
    const client = new Proxy(
        { Runtime: domain({ exceptionThrown: (listener) => (hear = listener) }) },
        { get: (it, key) => (key === "then" ? undefined : (it[key] ?? domain())) }
    );
    const logger = captureLogger();
    const report = loadCommonJs("src/modules/supportReport.js");
    const { setupIntercept } = loadCommonJs("src/modules/game/cheatInjection.js", {
        "chrome-remote-interface": async () => client,
        "../server/wsServer": { gameKey: "key", automationSwitched() {} },
        "../utils/logger": logger,
        "../supportReport": report,
        fs: { promises: { readFile: async () => "" } },
    });
    await setupIntercept(undefined, { interceptPattern: "" }, [], {}, 1);
    const callFrames = [{ functionName: "_event_X", url: "https://game/N.js", lineNumber: 0, columnNumber: 4 }];
    const thrown = { exception: { description: "TypeError: x is null\n    at _event_X" }, stackTrace: { callFrames } };
    hear({ exceptionDetails: thrown });
    hear({ exceptionDetails: thrown });
    assert.deepEqual(
        report.gameErrors().map(({ text, frame, count }) => [text, frame, count]),
        [["TypeError: x is null", "_event_X (N.js:1:5)", 2]]
    );
    assert.deepEqual(
        logger.lines.filter((line) => line.startsWith("warn")),
        ["warn: The game had an error: TypeError: x is null\n    at _event_X"]
    );
});
