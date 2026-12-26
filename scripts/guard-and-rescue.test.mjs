// The freeze guard and the crash rescue together: a timer that fails for good ends in a game loaded again, not in one that
// looks fine and no longer saves, and not in one that is loaded again without end.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { captureLogger, importRepo, loadCommonJs, loadGame } from "./known-bugs/index.mjs";

const { context, gga, state } = await loadGame({ setupDone: false });
const engine = { tasks: [] };
context["com.stencyl.Engine"].prototype = {
    addTask(timer) {
        engine.tasks.push(timer);
    },
};
const app = { currentUpdate: 0 };
context["lime.app.Application"] = { current: { __backend: app } };
const { setup } = await importRepo("src/cheats/core/setup.js");
const { gameStopped } = await importRepo("src/cheats/core/frameWatch.js");
await setup.call(context);
const { addTask } = context["com.stencyl.Engine"].prototype;

const flush = () => new Promise((resolve) => setImmediate(resolve));

/** The game and the injector beside it, second by second. `crashRescue` and `freezeGuard` are the two settings. */
function play(t, { crashRescue = true, freezeGuard = true } = {}) {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1e12 });
    state.cheatConfig.freezeGuard = freezeGuard;
    globalThis.queueMicrotask = () => {}; // the error told: tested in freeze-guard.test.mjs
    let refreshes = [];
    globalThis.requestAnimationFrame = (callback) => refreshes.push(callback);
    globalThis.cancelAnimationFrame = () => (refreshes = []);
    t.after(() => {
        delete globalThis.requestAnimationFrame;
        delete globalThis.cancelAnimationFrame;
    });
    const client = new EventEmitter();
    const game = { running: true, reloads: 0, seconds: 0 };
    /** A page just loaded: at character select, its loop running, no timers of a map yet. */
    const load = () => {
        engine.tasks = [];
        gga.PixelHelperActor = [0, 0, 0];
        gga.FamilyValuesMap = { h: { SwapPlayerStatus: "Swap" } };
        refreshes = [];
        game.running = true;
    };
    const on = (name) => (listener) => client.on(name, listener);
    Object.assign(client, {
        Inspector: { enable: async () => {}, targetCrashed() {}, targetReloadedAfterCrash() {} },
        Page: {
            loadEventFired: on("load"),
            frameNavigated: on("navigated"),
            reload: async () => {
                game.reloads++;
                load();
                client.emit("load");
            },
        },
        Runtime: {
            // The other questions are about lost pictures, and these are all there.
            evaluate: async ({ expression }) => ({
                result: { value: expression.includes("gameStopped") && (await gameStopped()) },
            }),
        },
    });
    const logger = captureLogger();
    const { watchForCrash } = loadCommonJs("src/modules/game/crashRescue.js", {
        "../utils/logger": logger,
        "../supportReport": { noteGameError() {} },
    });
    watchForCrash(client, { crashRescue }, async () => {});
    /** The player picks a character; its map's one-second timer runs `turn`. */
    const enter = (turn) => {
        gga.PixelHelperActor = [{ actor: "menu" }, 0, 0];
        gga.FamilyValuesMap = { h: { SwapPlayerStatus: "Login" } };
        addTask({ interval: 1000, toExecute: turn });
    };
    const seconds = async (count) => {
        for (let i = 0; i < count; i++) {
            for (let refresh = 0; refresh < 60; refresh++) {
                if (game.running) app.currentUpdate++;
                for (const callback of refreshes.splice(0)) callback();
            }
            try {
                if (game.running) for (const timer of engine.tasks) timer.toExecute(timer);
            } catch {
                game.running = false; // the game asks for its next frame after its timers
            }
            if (game.running) game.seconds++;
            t.mock.timers.tick(1000);
            await flush();
        }
    };
    load();
    return { game, client, enter, seconds, said: () => logger.lines };
}
const broken = () => {
    throw new Error("for good");
};

test("a timer that fails for good: the game stops after 5 s and is loaded again, once", async (t) => {
    const { game, enter, seconds, said } = play(t);
    enter(broken);
    await seconds(4);
    assert.deepEqual([game.running, game.reloads], [true, 0]);
    await seconds(1);
    assert.equal(game.running, false);
    await seconds(30);
    assert.deepEqual([game.running, game.reloads], [true, 1]);
    // At character select it stays, whatever time passes.
    await seconds(20 * 60);
    assert.deepEqual([game.running, game.reloads], [true, 1]);
    assert.deepEqual(said(), ["warn: The game froze. Loading it again."]);
});

test("a player who goes back in each time gets two reloads, then the word to start again", async (t) => {
    const { game, enter, seconds, said } = play(t);
    for (let i = 0; i < 4; i++) {
        if (game.running) enter(broken);
        await seconds(60);
    }
    assert.deepEqual([game.running, game.reloads], [false, 2]);
    assert.match(said().at(-1), /froze again\. Close it and start the injector again/);
});

test("a one-off failure is carried over: no stop, no reload", async (t) => {
    const { game, enter, seconds } = play(t);
    let turn = 0;
    enter(() => {
        if (++turn === 3) throw new Error("one bad value");
    });
    await seconds(60);
    assert.deepEqual([game.running, game.reloads, turn], [true, 0, 60]);
});

test("with the crash rescue off, the guard still stops at a timer that fails for good", async (t) => {
    const { game, enter, seconds } = play(t, { crashRescue: false });
    enter(broken);
    await seconds(120);
    assert.deepEqual([game.running, game.reloads, game.seconds], [false, 0, 4]);
});

test("with the guard off, the first failure stops the game and the rescue brings it back", async (t) => {
    const { game, enter, seconds } = play(t, { freezeGuard: false });
    enter(broken);
    await seconds(1);
    assert.equal(game.running, false);
    await seconds(30);
    assert.deepEqual([game.running, game.reloads], [true, 1]);
});
