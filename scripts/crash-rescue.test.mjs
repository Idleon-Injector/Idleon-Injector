// The crash rescue: a game whose page died, whose picture loop ended for good or whose pictures are gone is loaded again,
// at most twice in a row; one that is closed, reloaded by the player, slow, hidden or still loading is left alone.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { captureLogger, importRepo, loadCommonJs, loadGame } from "./known-bugs/index.mjs";

const MINUTE = 60_000;
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** A watched fake game. `answers` is what its page says; `words` what the player was shown there. */
function watch(t, config = { crashRescue: true }, keepCopy = async () => {}) {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1e12 });
    const client = new EventEmitter();
    const answers = {
        stopped: async () => false,
        asked: 0,
        lost: async () => false,
        looked: 0,
        save: async () => "saved",
        saves: 0,
        ready: true,
    };
    const words = [];
    const reloads = [];
    const on = (name) => (listener) => client.on(name, listener);
    Object.assign(client, {
        Inspector: {
            enable: async () => {},
            targetCrashed: on("crashed"),
            targetReloadedAfterCrash: on("reloaded after crash"),
        },
        Page: {
            loadEventFired: on("load"),
            frameNavigated: on("navigated"),
            reload: async (options) => void reloads.push(options),
        },
        Runtime: {
            evaluate: async ({ expression }) => {
                if (expression.includes("saveNow")) {
                    answers.saves++;
                    return { result: { value: await answers.save() } };
                }
                if (expression.includes("rescueWords")) {
                    const [, shown] = /"(\w*)"/.exec(expression);
                    const waits = shown === "restarted" && !answers.ready;
                    if (!waits) words.push(shown);
                    return { result: { value: !waits } };
                }
                if (expression.includes("picturesLost")) {
                    answers.looked++;
                    return { result: { value: await answers.lost() } };
                }
                answers.asked++;
                return { result: { value: await answers.stopped() } };
            },
        },
    });
    const logger = captureLogger();
    const errors = [];
    const { watchForCrash } = loadCommonJs("src/modules/game/crashRescue.js", {
        "../utils/logger": logger,
        "../supportReport": { noteGameError: (text) => errors.push(text) },
    });
    watchForCrash(client, config, keepCopy);
    const wait = async (ms) => {
        for (let left = ms; left > 0; left -= 1000) {
            t.mock.timers.tick(Math.min(left, 1000));
            await flush();
        }
    };
    const crash = async () => {
        client.emit("crashed");
        await wait(3000);
    };
    return { client, answers, words, reloads, config, errors, wait, crash, said: () => logger.lines };
}

test("a crashed game is loaded again after 3 s, and the help report knows", async (t) => {
    const { client, reloads, errors, wait, said } = watch(t);
    client.emit("crashed");
    await wait(2000);
    assert.equal(reloads.length, 0);
    await wait(1000);
    assert.deepEqual(reloads, [{ ignoreCache: true }]);
    assert.deepEqual(said(), ["warn: The game crashed. Loading it again."]);
    assert.deepEqual(errors, ["The game crashed: its page's process ended"]);
});

test("two crashes in a row are answered, the third is not", async (t) => {
    const { client, reloads, crash, wait, said } = watch(t);
    for (let i = 0; i < 4; i++) {
        await crash();
        client.emit("reloaded after crash");
        client.emit("load");
        await wait(MINUTE);
    }
    assert.equal(reloads.length, 2);
    assert.equal(said().at(-1), "warn: The game crashed again. Close it and start the injector again.");
});

test("a game that crashes while it loads again counts too", async (t) => {
    const { reloads, crash } = watch(t);
    for (let i = 0; i < 5; i++) await crash();
    assert.equal(reloads.length, 2);
});

test("after 10 calm minutes a crash starts a new count", async (t) => {
    const { client, reloads, crash, wait } = watch(t);
    for (let i = 0; i < 4; i++) {
        await crash();
        client.emit("load");
        await wait(11 * MINUTE);
    }
    assert.equal(reloads.length, 4);
});

test("closing the game right after its page ended doesn't open it again", async (t) => {
    const { client, reloads, answers, wait } = watch(t);
    client.emit("crashed");
    client.emit("disconnect");
    await wait(MINUTE);
    assert.deepEqual([reloads.length, answers.asked], [0, 0]);
});

test("a player who reloads the crashed game themselves isn't reloaded a second time", async (t) => {
    const { client, reloads, wait } = watch(t);
    client.emit("crashed");
    await wait(1000);
    client.emit("reloaded after crash");
    await wait(MINUTE);
    assert.equal(reloads.length, 0);
});

test("a game whose picture loop ended is loaded again once two checks in a row say so", async (t) => {
    const { client, answers, reloads, errors, wait, said } = watch(t);
    answers.stopped = async () => true;
    await wait(10_000);
    assert.equal(reloads.length, 0, "one check isn't enough");
    await wait(10_000);
    assert.equal(reloads.length, 1);
    assert.deepEqual(said(), ["warn: The game froze. Loading it again."]);
    assert.deepEqual(errors, ["The game froze: its picture loop ended"]);
    // It freezes again each time it loads: the second reload is the last.
    for (let i = 0; i < 4; i++) {
        client.emit("load");
        await wait(MINUTE);
    }
    assert.equal(reloads.length, 2);
    assert.match(said().at(-1), /froze again\. Close it/);
});

test("a picture that comes back between two checks is no freeze", async (t) => {
    const { answers, reloads, wait } = watch(t);
    let checks = 0;
    answers.stopped = async () => ++checks % 2 === 1;
    await wait(5 * MINUTE);
    assert.equal(reloads.length, 0);
});

test("a page too busy to answer is asked once and never reloaded", async (t) => {
    const { answers, reloads, wait } = watch(t);
    answers.stopped = () => new Promise(() => {});
    await wait(10 * MINUTE);
    assert.deepEqual([answers.asked, reloads.length], [1, 0]);
});

test("a page without the cheats, or one that changes under the question, is no freeze", async (t) => {
    const { answers, reloads, wait } = watch(t);
    answers.stopped = async () => undefined;
    await wait(MINUTE);
    answers.stopped = async () => {
        throw new Error("Inspected target navigated or closed");
    };
    await wait(MINUTE);
    assert.equal(reloads.length, 0);
});

test("switched off, it only tells the help report", async (t) => {
    const { answers, reloads, errors, crash, wait } = watch(t, { crashRescue: false });
    answers.stopped = async () => true;
    await crash();
    await wait(MINUTE);
    assert.deepEqual([reloads.length, answers.asked, errors.length], [0, 0, 1]);
});

test("switched off while a crash waits for its reload, or while a check is on its way, nothing is loaded", async (t) => {
    const { client, answers, reloads, config, wait } = watch(t);
    client.emit("crashed");
    config.crashRescue = false;
    await wait(3000);
    assert.equal(reloads.length, 0);
    config.crashRescue = true;
    answers.stopped = async () => true;
    await wait(10_000);
    answers.stopped = async () => {
        config.crashRescue = false;
        return true;
    };
    await wait(10_000);
    assert.equal(reloads.length, 0);
});

test("a frozen page's last save copy is kept before the reload; a dead page has none to give", async (t) => {
    const order = [];
    const { answers, reloads, crash, client, wait } = watch(t, undefined, async () => void order.push(reloads.length));
    await crash();
    assert.deepEqual([order, reloads.length], [[], 1]);
    client.emit("load");
    answers.stopped = async () => true;
    await wait(20_000);
    assert.deepEqual([order, reloads.length], [[1], 2]);
});

for (const [how, keepCopy] of [
    ["never comes", () => new Promise(() => {})],
    ["fails", () => Promise.reject(new Error("no game"))],
]) {
    test(`a save copy that ${how} doesn't hold up the reload for more than 5 s`, async (t) => {
        const { answers, reloads, wait } = watch(t, undefined, keepCopy);
        answers.stopped = async () => true;
        await wait(26_000);
        assert.equal(reloads.length, 1);
    });
}

test("a game closed while its save copy is kept isn't opened again", async (t) => {
    const { client, answers, reloads, wait } = watch(t, undefined, () => new Promise(() => {}));
    answers.stopped = async () => true;
    await wait(21_000);
    client.emit("disconnect");
    await wait(MINUTE);
    assert.equal(reloads.length, 0);
});

test("a game that lost its pictures saves once, then is loaded again; two looks have to say so", async (t) => {
    const order = [];
    const watched = watch(t, undefined, async () => void order.push("copy"));
    const { client, answers, words, reloads, errors, wait, said } = watched;
    answers.save = async () => {
        order.push(`save, ${reloads.length} reloads`);
        return "saved";
    };
    answers.lost = async () => true;
    await wait(2000);
    assert.deepEqual(
        [answers.saves, reloads.length, words],
        [0, 0, ["saving"]],
        "the first look only tells the player"
    );
    await wait(2000);
    assert.deepEqual(
        [order, words],
        [
            ["save, 0 reloads", "copy"],
            ["saving", "saved"],
        ]
    );
    assert.equal(reloads.length, 0, "the player can read it");
    await wait(2000);
    assert.equal(reloads.length, 1);
    assert.deepEqual(said(), ["warn: The game lost its pictures. Loading it again."]);
    assert.deepEqual(errors, ["The game lost its pictures: its canvases came back empty"]);
    await wait(MINUTE);
    assert.deepEqual([answers.saves, reloads.length], [1, 1], "nothing more until the new page is there");
    words.length = 0;
    for (let i = 0; i < 4; i++) {
        client.emit("load");
        await wait(MINUTE);
    }
    assert.equal(reloads.length, 2, "the second reload is the last");
    assert.match(said().at(-1), /lost its pictures again\. Close it/);
    assert.deepEqual(words.slice(0, 6), ["saving", "saved", "saving", "stopped", "saving", "stopped"]);
});

test("a look that says lost once takes its message away again and does nothing", async (t) => {
    const { answers, words, reloads, errors, wait, said } = watch(t);
    let looks = 0;
    answers.lost = async () => ++looks === 1;
    await wait(MINUTE);
    assert.deepEqual(words, ["saving", ""]);
    assert.deepEqual([answers.saves, reloads.length, errors.length, said().length], [0, 0, 0, 0]);
});

test("nothing to save: the page doesn't say saved, and a copy it still holds is kept", async (t) => {
    let copies = 0;
    const { answers, words, reloads, wait } = watch(t, undefined, async () => void copies++);
    answers.save = async () => "nothing";
    answers.lost = async () => true;
    await wait(6000);
    assert.deepEqual([words, reloads.length, copies], [["saving", "restarting"], 1, 1]);
});

for (const [what, save, shown, often = 1] of [
    ["gets no answer", async () => "internet", "internet", 6],
    ["is held back", async () => "later", "later"],
    ["never ends", () => new Promise(() => {}), "later"],
    ["can't be asked for", async () => Promise.reject(new Error("no game")), "later"],
]) {
    test(`while a save ${what} the game isn't loaded again; it is once one got through`, async (t) => {
        const { answers, words, errors, reloads, wait, said } = watch(t);
        answers.save = save;
        answers.lost = async () => true;
        await wait(10 * MINUTE);
        assert.deepEqual([reloads.length, errors.length, said().length], [0, 1, 1]);
        assert.ok(answers.saves >= 9 * often && answers.saves <= 10 * often, `tried ${answers.saves} times`);
        assert.match(said()[0], /can't save right now/);
        assert.deepEqual([words[0], ...new Set(words.slice(1))], ["saving", shown], "never saved");
        answers.save = async () => "saved";
        await wait(MINUTE + 10_000);
        assert.deepEqual([reloads.length, words.at(-1)], [1, "saved"]);
        assert.match(said().at(-1), /Loading it again/);
    });
}

test("after two reloads a game that can't save isn't told to close before it could", async (t) => {
    const { client, answers, words, wait } = watch(t);
    answers.lost = async () => true;
    for (let i = 0; i < 2; i++) {
        await wait(8000);
        client.emit("load");
    }
    words.length = 0;
    answers.save = async () => "internet";
    await wait(MINUTE);
    assert.deepEqual(words, ["saving"]);
    answers.save = async () => "saved";
    await wait(MINUTE);
    assert.deepEqual(words, ["saving", "stopped"]);
});

test("a game that lost its pictures, couldn't save and then freezes is loaded again all the same", async (t) => {
    const { answers, reloads, wait, said } = watch(t);
    answers.save = async () => "later";
    answers.lost = async () => true;
    await wait(MINUTE);
    answers.stopped = async () => true;
    await wait(20_000);
    assert.equal(reloads.length, 1);
    assert.match(said().at(-1), /froze/);
});

test("back from a crash the player is told once, as soon as character select is up", async (t) => {
    const { client, answers, words, reloads, wait, crash } = watch(t);
    answers.ready = false;
    await crash();
    assert.equal(reloads.length, 1);
    client.emit("load");
    await wait(10_000);
    assert.deepEqual(words, []);
    answers.ready = true;
    await wait(MINUTE);
    assert.deepEqual(words, ["restarted"]);
});

test("a page that dies while it saves without its pictures is loaded again once", async (t) => {
    const { answers, reloads, wait, crash } = watch(t);
    answers.save = () => new Promise(() => {});
    answers.lost = async () => true;
    await wait(8000);
    await crash();
    await wait(MINUTE);
    assert.equal(reloads.length, 1);
});

test("with the rescue off nothing is asked or shown, and a message is taken away", async (t) => {
    const { answers, words, config, wait } = watch(t);
    answers.lost = async () => true;
    answers.save = async () => "later";
    await wait(10_000);
    config.crashRescue = false;
    words.length = 0;
    const { looked } = answers;
    await wait(MINUTE);
    assert.deepEqual([words, answers.looked], [[""], looked]);
});

for (const trouble of ["lost", "stopped"])
    test(`rescue switched off after it gave up (${trouble}): the message goes, too`, async (t) => {
        const { client, answers, words, config, wait } = watch(t);
        answers[trouble] = async () => true;
        for (let i = 0; i < 2; i++) {
            await wait(25_000);
            client.emit("load");
        }
        await wait(25_000);
        assert.equal(words.at(-1), "stopped");
        config.crashRescue = false;
        await wait(MINUTE);
        assert.equal(words.at(-1), "");
        assert.equal(words.filter((shown) => shown === "").length, 1);
    });

for (const [what, happens, reloaded = 0] of [
    ["left in peace", () => {}, 1],
    ["with a new frame inside it", ({ client }) => client.emit("navigated", { frame: { parentId: "1" } }), 1],
    ["closed", ({ client }) => client.emit("disconnect")],
    ["reloaded by the player", ({ client }) => client.emit("load")],
    ["on its way to a new page", ({ client }) => client.emit("navigated", { frame: {} })],
    ["left alone because the rescue is switched off", ({ config }) => (config.crashRescue = false)],
]) {
    test(`a game ${what} while it saves: ${reloaded} reloads once the save got through`, async (t) => {
        const watched = watch(t);
        const { answers, reloads, wait } = watched;
        let through;
        answers.save = () => new Promise((resolve) => (through = resolve));
        answers.lost = async () => true;
        await wait(10_000);
        answers.lost = async () => false;
        happens(watched);
        through("saved");
        await wait(MINUTE);
        assert.equal(reloads.length, reloaded);
    });
}

// The page's own answer (core/frameWatch.js).
test("the loop has ended only when the screen refreshes and the game doesn't", async (t) => {
    const { context, state } = await loadGame({ setupDone: false });
    const { setup } = await importRepo("src/cheats/core/setup.js");
    const { gameStopped } = await importRepo("src/cheats/core/frameWatch.js");
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const app = { currentUpdate: 1000 };
    context["lime.app.Application"] = { current: { __backend: app } };
    const refresh = [];
    globalThis.requestAnimationFrame = (callback) => refresh.push(callback);
    globalThis.cancelAnimationFrame = () => (refresh.length = 0);
    t.after(() => {
        delete globalThis.requestAnimationFrame;
        delete globalThis.cancelAnimationFrame;
    });
    /** `count` screen refreshes; `each` is what the game does in one. */
    const screen = (count, each = () => {}) => {
        for (let i = 0; i < count; i++) {
            each(i);
            for (const callback of refresh.splice(0)) callback();
        }
    };
    assert.equal(gameStopped(), false, "still loading");
    t.mock.timers.reset();
    await setup.call(context);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    assert.equal(state.setupDone, true);

    const ended = gameStopped();
    screen(60);
    assert.equal(await ended, true);

    const runs = gameStopped();
    screen(60, () => app.currentUpdate++);
    assert.equal(await runs, false);

    const slow = gameStopped();
    screen(60, (i) => i === 50 && app.currentUpdate++);
    assert.equal(await slow, false);

    const hidden = gameStopped();
    t.mock.timers.tick(5000);
    assert.equal(await hidden, false);
    assert.equal(refresh.length, 0, "a hidden page piles up no callbacks");

    // A game update that renames the time of the newest frame must not look like a dead loop.
    delete app.currentUpdate;
    assert.equal(gameStopped(), false);
});
