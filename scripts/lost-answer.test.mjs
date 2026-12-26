// A save whose answer gets lost (the server's to the page, or the game's to the server): it is in History when it
// landed or when nobody knows, so Undo can bring the old value back; it isn't when it didn't land; and Undo never puts
// an old value over something newer.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, beforeEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const { router, game } = await createFakeApi(fakeGameData());
await loadUi(router);
const { gga } = game;
const { fetchChanges, gga: writeGame, matchesVerifiedValue } = await importRepo("src/ui/services/api.js");
const require = createRequire(import.meta.url);
const { valuesMatch } = require("../src/modules/server/valuesMatch.js");
const { createChangeLog } = require("../src/modules/server/routes/changes.js");
const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
const { runBulkSet, writeManyVerified, writeVerified } = await importRepo(
    "src/ui/components/views/account/accountShared.js"
);
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { changesVersion, currentPlace, lastBulkAction, reloadPlace, withAction } =
    await importRepo("src/ui/services/changeLog.js");

const A = "OptionsListAccount[41]";
const B = "OptionsListAccount[42]";
const at = (path) => gga.OptionsListAccount[Number(/\d+/.exec(path)[0])];
const ONE = [{ path: A, value: 10 }];
const TWO = [
    { path: A, value: 10 },
    { path: B, value: 20 },
];

const realFetch = globalThis.fetch;
const { evaluate } = game.runtime;
beforeEach(() => {
    gga.OptionsListAccount[41] = 1;
    gga.OptionsListAccount[42] = 2;
});
// An answer a page that is gone never gets; it ends with the test, so its action doesn't stay open for the next ones.
let gone = [];
const pageGone = () => new Promise((_resolve, reject) => gone.push(reject));
afterEach(async () => {
    globalThis.fetch = realFetch;
    game.runtime.evaluate = evaluate;
    for (const end of gone) end(new TypeError("Failed to fetch"));
    gone = [];
    await new Promise((resolve) => setTimeout(resolve, 20));
});

const isWrite = (url) => /\/game\/gga\/write(-many)?$/.test(String(url));
/** The next write reaches the server or not, and the page never hears of it. */
const loseAnswer = ({ arrives = true, alsoLater = false } = {}) => {
    globalThis.fetch = async (url, options) => {
        if (!isWrite(url)) {
            if (alsoLater && /\/changes/.test(String(url))) throw new TypeError("Failed to fetch");
            return realFetch(url, options);
        }
        if (!alsoLater) globalThis.fetch = realFetch;
        if (arrives) await realFetch(url, options);
        throw new TypeError("Failed to fetch");
    };
};
/** The game runs the next write or not, and the server never hears of it. */
const loseGame = ({ runs = true } = {}) => {
    game.runtime.evaluate = async (request) => {
        if (!/^writeGamePaths?\(/.test(request.expression)) return evaluate.call(game.runtime, request);
        game.runtime.evaluate = evaluate;
        if (runs) await evaluate.call(game.runtime, request);
        throw new Error("Target closed");
    };
};
const save = (writes, label = "test") => withAction({ label }, () => writeManyVerified(writes));
const newest = async () => (await fetchChanges()).actions[0];
const labelled = async (label) => (await fetchChanges()).actions.find((action) => action.label === label);

for (const [name, saveOne] of [
    ["a single value", () => withAction({ label: "one" }, () => writeVerified(A, 10))],
    ["several values", () => save(ONE, "one")],
]) {
    test(`${name}, the answer lost after it landed: saved, as if the answer had come, and Undo brings it back`, async () => {
        loseAnswer();
        await saveOne();
        const action = await newest();
        assert.deepEqual(
            action.entries.map(({ path, before, after, unsure }) => [path, before, after, unsure]),
            [[A, 1, 10, undefined]]
        );
        await undoAction(action.id);
        assert.equal(at(A), 1);
    });

    test(`${name}, never arrived: it fails, and History has nothing of it`, async () => {
        const last = (await newest())?.id;
        loseAnswer({ arrives: false });
        await assert.rejects(saveOne(), /^Error: Couldn't save\. Try again\.$/);
        assert.equal(at(A), 1);
        assert.equal((await newest())?.id, last);
    });

    for (const runs of [true, false])
        test(`${name}, the game's own answer lost (it ${runs ? "landed" : "didn't land"}): kept as unsure, the page reads again`, async () => {
            const [seen, place] = [changesVersion.val, currentPlace()];
            reloadPlace.val = null;
            loseGame({ runs });
            const failed = await saveOne().then(
                () => null,
                (error) => error
            );
            const action = await newest();
            assert.equal(action.label, "one");
            if (runs && name === "a single value") assert.equal(failed, null, "read back from the game");
            else {
                assert.match(failed.message, /^No answer from the game\. It may have saved\.$/);
                assert.equal(action.entries[0].unsure, true);
                assert.deepEqual(reloadPlace.val, { ...place, unsure: true });
                assert.equal(lastBulkAction.val.action.id, action.id, "Undo all is offered");
            }
            assert.ok(changesVersion.val > seen, "History reads again");
            await undoAction(action.id);
            assert.equal(at(A), 1, "nothing to put back, or put back");
            assert.ok((await labelled("one")).entries.every(({ undone }) => undone));
        });
}

test("nobody can be asked any more: it says so, and the entry is there once the server answers again", async () => {
    loseAnswer({ alsoLater: true });
    await assert.rejects(save(TWO, "cut off"), /^Error: No answer from the game\. It may have saved\.$/);
    globalThis.fetch = realFetch;
    const action = await labelled("cut off");
    assert.equal(action.entries.length, 2);
    await undoAction(action.id);
    assert.deepEqual([at(A), at(B)], [1, 2]);
});

test("the page reloaded while it saved: the save is in History all the same", async () => {
    let arrived;
    const landed = new Promise((resolve) => (arrived = resolve));
    globalThis.fetch = async (url, options) => {
        if (!isWrite(url)) return realFetch(url, options);
        await realFetch(url, options);
        arrived();
        return pageGone(); // the page that asked is gone
    };
    void save(TWO, "before the reload").catch(() => {});
    await landed;
    globalThis.fetch = realFetch;
    const action = await labelled("before the reload");
    assert.deepEqual(
        action.entries.map(({ before, after }) => [before, after]),
        [
            [1, 10],
            [2, 20],
        ]
    );
    await undoAction(action.id);
    assert.deepEqual([at(A), at(B)], [1, 2]);
});

test("a value the game refused or kept is not in History, with the answer lost or not", async () => {
    for (const lose of [() => {}, loseAnswer]) {
        lose();
        await assert.rejects(
            save(
                [
                    { path: A, value: 10 },
                    { path: "NoSuchList[0][3]", value: 1 },
                ],
                "half"
            )
        );
        const { entries } = await newest();
        assert.deepEqual(
            entries.map(({ path }) => path),
            [A]
        );
        gga.OptionsListAccount[41] = 1;
    }
});

test("a second change of the same value meanwhile: Undo leaves the newer one alone", async () => {
    loseGame();
    await assert.rejects(save(ONE, "first"), /No answer/);
    await save([{ path: A, value: 30 }], "second");
    const [first, second] = [await labelled("first"), await labelled("second")];
    await assert.rejects(undoAction(first.id), /changed since/);
    assert.equal(at(A), 30);
    await undoAction(second.id);
    assert.equal(at(A), 10);
    await undoAction(first.id);
    assert.equal(at(A), 1);
});

test("one nobody knows of that didn't land, then the same value by newer changes: Undo of the first is refused", async () => {
    loseGame({ runs: false });
    await assert.rejects(save(ONE, "unknown"), /No answer/);
    await save([{ path: A, value: 7 }], "to 7");
    await save(ONE, "to 10");
    await assert.rejects(undoAction((await labelled("unknown")).id), /changed since/);
    assert.equal(at(A), 10, "10 is what the newest change set, not the unknown one");
});

test("Undo of an action whose last save got lost and didn't land puts the rest of it back", async () => {
    await withAction({ label: "gear, then food" }, async () => {
        await writeManyVerified(TWO);
        loseGame({ runs: false });
        await assert.rejects(writeManyVerified([{ path: B, value: 21 }]), /No answer/);
    });
    assert.deepEqual([at(A), at(B)], [10, 20]);
    await undoAction((await labelled("gear, then food")).id);
    assert.deepEqual([at(A), at(B)], [1, 2]);
});

test("an Undo whose own answer is lost is still marked as undone", async () => {
    await save(TWO, "undo me");
    const { id } = await labelled("undo me");
    loseAnswer();
    await undoAction(id);
    assert.deepEqual([at(A), at(B)], [1, 2]);
    assert.ok((await labelled("undo me")).entries.every(({ undone }) => undone));
});

test("an Undo nobody knows the end of: the page reads again, and the next press finishes or redoes it", async () => {
    for (const runs of [true, false]) {
        const label = `undo lost, ${runs}`;
        await save(TWO, label);
        const { id } = await labelled(label);
        reloadPlace.val = null;
        loseGame({ runs });
        await assert.rejects(undoAction(id), /^Error: No answer from the game\. It may be undone\.$/);
        assert.ok(reloadPlace.val);
        assert.deepEqual([at(A), at(B)], runs ? [1, 2] : [10, 20]);
        await undoAction(id);
        assert.deepEqual([at(A), at(B)], [1, 2]);
        assert.ok((await labelled(label)).entries.every(({ undone }) => undone));
    }
});

test("while the game hasn't answered, Undo waits: what it holds says nothing yet", async () => {
    let answer;
    game.runtime.evaluate = async (request) => {
        if (!/^writeGamePaths\(/.test(request.expression)) return evaluate.call(game.runtime, request);
        await new Promise((resolve) => (answer = resolve));
        return evaluate.call(game.runtime, request);
    };
    const saving = save(ONE, "slow");
    await until(() => answer, "the write to be on its way");
    await assert.rejects(undoAction((await labelled("slow")).id), /still saving/);
    game.runtime.evaluate = evaluate;
    answer();
    await saving;
    await undoAction((await labelled("slow")).id);
    assert.equal(at(A), 1);
});

test("a refusal whose answer got lost still says why, and is not in History", async () => {
    loseAnswer();
    await assert.rejects(
        withAction({ label: "someone else" }, () => writeManyVerified(ONE, { character: "Nobody" })),
        /Character changed\. Refresh\./
    );
    assert.equal(at(A), 1);
    assert.equal(await labelled("someone else"), undefined);
});

test("a value the game kept differently is not in History, the answer lost or not", async () => {
    let kept = 1;
    Object.defineProperty(gga.OptionsListAccount, 41, {
        get: () => kept,
        set: (value) => {
            kept = Math.min(5, value);
        },
        configurable: true,
        enumerable: true,
    });
    try {
        for (const lose of [() => {}, loseAnswer]) {
            for (const saveIt of [() => writeManyVerified(TWO), () => writeVerified(A, 10)]) {
                kept = 1;
                lose();
                await assert.rejects(withAction({ label: "capped" }, saveIt), /mismatch/);
                assert.ok(!(await newest()).entries.some(({ path, undone }) => path === A && !undone));
            }
        }
    } finally {
        Object.defineProperty(gga.OptionsListAccount, 41, {
            value: 1,
            writable: true,
            configurable: true,
            enumerable: true,
        });
    }
});

test("a value that runs on by itself, saved or not, nobody knows: Undo doesn't put an old one over it", async () => {
    loseGame({ runs: false });
    await assert.rejects(save([{ path: A, value: 500, runs: true }], "growth"), /No answer/);
    gga.OptionsListAccount[41] = 4;
    await assert.rejects(undoAction((await labelled("growth")).id), /changed since/);
    assert.equal(at(A), 4);
});

test("Set all, nobody knows: the rows show what the game holds, and Undo all puts it back", async () => {
    const levels = [van.state(1), van.state(2)];
    loseGame();
    await assert.rejects(
        withAction({ label: "Set all" }, () =>
            runBulkSet({
                entries: levels,
                getTargetValue: () => 50,
                getValueState: (entry) => entry,
                getPath: (_entry, index) => [A, B][index],
            })
        ),
        /No answer/
    );
    assert.deepEqual(
        levels.map((level) => level.val),
        [50, 50]
    );
    await undoAction(lastBulkAction.val.action.id);
    assert.deepEqual([at(A), at(B)], [1, 2]);
});

/** The next write lands, and then nothing reaches the injector until the connection is back (the returned call). */
const dropConnection = () => {
    globalThis.fetch = async (url, options) => {
        if (isWrite(url)) {
            globalThis.fetch = async () => {
                throw new TypeError("Failed to fetch");
            };
            await realFetch(url, options);
        } else return realFetch(url, options);
        throw new TypeError("Failed to fetch");
    };
    return () => (globalThis.fetch = realFetch);
};
/** The next write lands and its answer breaks off after its headers. */
const cutAnswer = () => {
    globalThis.fetch = async (url, options) => {
        const response = await realFetch(url, options);
        if (!isWrite(url)) return response;
        globalThis.fetch = realFetch;
        const body = new ReadableStream({ start: (stream) => stream.error(new TypeError("network error")) });
        return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    };
};

test("an answer cut off after its headers is a lost one", async () => {
    for (const saveIt of [() => writeVerified(A, 10), () => writeManyVerified(ONE)]) {
        gga.OptionsListAccount[41] = 1;
        cutAnswer();
        await withAction({ label: "cut short" }, saveIt);
        const { id, entries } = await newest();
        assert.deepEqual(
            entries.map(({ before, after }) => [before, after]),
            [[1, 10]]
        );
        await undoAction(id);
        assert.equal(at(A), 1);
    }
});

test("a second press after an Undo that landed unheard says it is undone, not why it can't be", async () => {
    await save(ONE, "pressed twice");
    const { id } = await labelled("pressed twice");
    const back = dropConnection();
    await assert.rejects(undoAction(id), /It may be undone/);
    back();
    const { reloadPlace, lastUndone } = await importRepo("src/ui/services/changeLog.js");
    const before = reloadPlace.rawVal;
    assert.equal((await undoAction(id)).id, id);
    assert.equal(at(A), 1);
    assert.notEqual(reloadPlace.rawVal, before, "the page reads the game again");
    assert.deepEqual({ ...lastUndone.rawVal }, { id, done: true });
    await assert.rejects(undoAction(id), /already undone/);
});

test("an Undo that landed while the connection went is marked as undone, and a newer save stays", async () => {
    await save(ONE, "before it went");
    const { id } = await labelled("before it went");
    const back = dropConnection();
    await assert.rejects(undoAction(id), /It may be undone/);
    back();
    assert.equal(at(A), 1);
    assert.ok((await labelled("before it went")).entries.every(({ undone }) => undone));
    await save(ONE, "saved again");
    await assert.rejects(undoAction(id), /already undone/);
    assert.equal(at(A), 10);
});

test("an Undo nobody knows the end of, then the same value saved again: the old one isn't put over it", async () => {
    for (const runs of [true, false]) {
        const label = `then again, ${runs}`;
        gga.OptionsListAccount[41] = 1;
        await save(ONE, label);
        const { id } = await labelled(label);
        loseGame({ runs });
        await assert.rejects(undoAction(id), /It may be undone/);
        await save(ONE, `${label}, newer`);
        await assert.rejects(undoAction(id), /changed since/);
        assert.equal(at(A), 10);
    }
});

test("an Undo nobody knows the end of, of an action that saved one value twice: the next press ends it", async () => {
    for (const runs of [true, false]) {
        const label = `twice, ${runs}`;
        await withAction({ label }, async () => {
            await writeManyVerified(TWO);
            await writeManyVerified([{ path: A, value: 20 }]);
        });
        const { id } = await labelled(label);
        loseGame({ runs });
        await assert.rejects(undoAction(id), /It may be undone/);
        await undoAction(id);
        assert.deepEqual([at(A), at(B)], [1, 2]);
        assert.ok((await labelled(label)).entries.every(({ undone }) => undone));
    }
});

test("the cached totals go with an Undo whose answer got lost, wherever it got lost", async () => {
    const path = "OptionsListAccount[319]";
    const old = gga.OptionsListAccount[319];
    const totals = gga.DNSM.h;
    for (const [name, lose] of [
        ["the server's answer", loseAnswer],
        ["the connection", dropConnection],
        ["the game's answer", loseGame],
    ]) {
        await save([{ path, value: 7 }], name);
        const { id } = await labelled(name);
        totals.SummWinBonus = 99;
        lose();
        await undoAction(id).catch(() => {});
        globalThis.fetch = realFetch;
        await undoAction(id).catch(() => {});
        assert.equal(gga.OptionsListAccount[319], old, name);
        assert.equal("SummWinBonus" in totals, false, name);
        assert.ok((await labelled(name)).entries[0].undone, name);
    }
});

test("a value that runs on by itself goes back after an Undo whose answer got lost", async () => {
    for (const runs of [true, false]) {
        const label = `growth, ${runs}`;
        gga.OptionsListAccount[41] = 1;
        await save([{ path: A, value: 500, runs: true }], label);
        const { id } = await labelled(label);
        loseGame({ runs });
        await assert.rejects(undoAction(id), /It may be undone/);
        gga.OptionsListAccount[41] += 3;
        await undoAction(id);
        assert.equal(at(A), 1);
    }
});

test("a newer save of the whole object around a value, or of one inside it, is newer too", async () => {
    gga.OptionsListAccount[43] = { a: 11, b: 2 };
    const inner = [{ path: "OptionsListAccount[43].a", value: 16 }];
    const whole = [{ path: "OptionsListAccount[43]", value: { a: 16, b: 5 } }];
    try {
        loseGame({ runs: false });
        await assert.rejects(save(inner, "one stat"), /No answer/);
        await save(whole, "all stats");
        await assert.rejects(undoAction((await labelled("one stat")).id), /changed since/);
        assert.deepEqual({ ...gga.OptionsListAccount[43] }, { a: 16, b: 5 });
        await undoAction((await labelled("all stats")).id);
        assert.deepEqual({ ...gga.OptionsListAccount[43] }, { a: 11, b: 2 });
        await undoAction((await labelled("one stat")).id);

        await save(whole, "all stats, first");
        await save(inner, "one stat, later");
        await assert.rejects(undoAction((await labelled("all stats, first")).id), /changed since/);
        assert.deepEqual({ ...gga.OptionsListAccount[43] }, { a: 16, b: 5 });
    } finally {
        gga.OptionsListAccount[43] = 0;
    }
});

test("a newer save from Search, which isn't in the log, stays too; one that failed doesn't count", async () => {
    loseGame({ runs: false });
    await assert.rejects(save(ONE, "then Search"), /No answer/);
    await writeGame(A, 10);
    await assert.rejects(undoAction((await labelled("then Search")).id), /changed since/);
    assert.equal(at(A), 10);

    gga.OptionsListAccount[42] = 2;
    await save([{ path: B, value: 20 }], "Search failed");
    loseAnswer({ arrives: false });
    await assert.rejects(writeGame(B, 30));
    await undoAction((await labelled("Search failed")).id);
    assert.equal(at(B), 2);
});

test("a save that lands between an Undo's look at the log and its write stays", async () => {
    await save(ONE, "older");
    const { id } = await labelled("older");
    globalThis.fetch = async (url, options) => {
        if (isWrite(url)) {
            globalThis.fetch = realFetch;
            await save(ONE, "just now");
        }
        return realFetch(url, options);
    };
    await assert.rejects(undoAction(id), /changed since/);
    assert.equal(at(A), 10);
    await undoAction((await labelled("just now")).id);
    await undoAction(id);
    assert.equal(at(A), 1);
});

test("an Undo asks the game for no more when the log is long", async () => {
    const path = (field) => `PlayerDATABASE.h[Lumi_Main].h.${field}`;
    for (let i = 0; i < 40; i++) await save([{ path: path("Lv0[2]"), value: 40 + i }], "older");
    loseGame({ runs: true });
    await assert.rejects(save([{ path: path("Lv0[3]"), value: 77 }], "unsure"), /No answer/);
    const { id } = await labelled("unsure");
    let sent = 0;
    globalThis.fetch = (url, options) => (sent++, realFetch(url, options));
    await undoAction(id).catch(() => {});
    assert.ok(sent < 10, `${sent} requests`);
});

test("a page that is gone before the game kept another value leaves nothing in History", async () => {
    let kept = 1;
    Object.defineProperty(gga.OptionsListAccount, 41, {
        get: () => kept,
        set: (value) => {
            kept = Math.min(5, value);
        },
        configurable: true,
        enumerable: true,
    });
    try {
        for (const saveIt of [() => writeVerified(A, 10), () => writeManyVerified(ONE)]) {
            let arrived;
            const landed = new Promise((resolve) => (arrived = resolve));
            globalThis.fetch = async (url, options) => {
                if (!isWrite(url)) return realFetch(url, options);
                arrived(await realFetch(url, options));
                return pageGone();
            };
            void withAction({ label: "page gone" }, saveIt).catch(() => {});
            await landed;
            assert.equal(await labelled("page gone"), undefined);
        }
    } finally {
        Object.defineProperty(gga.OptionsListAccount, 41, {
            value: 1,
            writable: true,
            configurable: true,
            enumerable: true,
        });
    }
});

test("the injector closed since before the save: it fails as it did, with no Undo all", async () => {
    const offered = lastBulkAction.val;
    globalThis.fetch = async () => {
        throw new TypeError("Failed to fetch");
    };
    for (const saveIt of [() => writeVerified(A, 10), () => writeManyVerified(ONE)])
        await assert.rejects(withAction({ label: "closed" }, saveIt), /Couldn't save\. Try again\./);
    assert.equal(lastBulkAction.val, offered);
});

test("a game page without its helpers yet: nothing ran, so nothing is in History, and an open one reads again", async () => {
    for (const saveIt of [() => writeVerified(A, 10), () => writeManyVerified(ONE)]) {
        game.runtime.evaluate = async (request) =>
            /^writeGamePaths?\(/.test(request.expression)
                ? {
                      exceptionDetails: {
                          text: "Uncaught",
                          exception: {
                              description: `ReferenceError: ${/^\w+/.exec(request.expression)[0]} is not defined\n    at x`,
                          },
                      },
                  }
                : evaluate.call(game.runtime, request);
        const seen = changesVersion.val;
        await assert.rejects(withAction({ label: "no helpers" }, saveIt), /is not defined/);
        assert.equal(await labelled("no helpers"), undefined);
        assert.ok(changesVersion.val > seen);
    }
});

test("many other writes before the page asks: the answer is still there, and an old one is no 'never came'", async (t) => {
    globalThis.fetch = async (url, options) => {
        if (!isWrite(url)) return realFetch(url, options);
        await realFetch(url, options);
        globalThis.fetch = realFetch;
        for (let i = 0; i < 60; i++) await writeGame(B, 100 + i);
        throw new TypeError("Failed to fetch");
    };
    await save(ONE, "in a crowd");
    assert.equal((await labelled("in a crowd")).entries.length, 1);

    globalThis.fetch = async (url, options) => {
        if (!isWrite(url)) return realFetch(url, options);
        await realFetch(url, options);
        globalThis.fetch = realFetch;
        const now = Date.now();
        t.mock.method(Date, "now", () => now + 61000);
        await writeGame(B, 5);
        throw new TypeError("Failed to fetch");
    };
    await assert.rejects(save([{ path: A, value: 11 }], "much later"), /It may have saved/);
    assert.equal((await labelled("much later")).entries.length, 1);
});

test("the server's rule for what the game kept is the page's", () => {
    const values = [0, 1, 2, -1, 1.5, "", " ", "0", "1", "1.5", "a", "true", " False ", true, false, null];
    values.push([], [1, "2"], ["1", 2], {}, { a: 1, b: [2] }, { b: [2], a: 1 }, { a: 1 }, "[object Object]");
    for (const expected of values)
        for (const actual of [...values, undefined])
            assert.equal(
                valuesMatch(expected, actual),
                matchesVerifiedValue(expected, actual),
                `${JSON.stringify(expected)} and ${JSON.stringify(actual)}`
            );
});

test("an Undo's check for newer saves looks at each value a few times, however many the log holds", async () => {
    const VALUES = 100;
    const ACTIONS = 20;
    const send = async () => ({ status: 200, body: {}, landed: Array(VALUES).fill(true) });
    for (const undone of [0, ACTIONS - 1]) {
        const log = createChangeLog();
        for (let action = 0; action < ACTIONS; action++) {
            const writes = Array.from({ length: VALUES }, (_, i) => ({ path: `Lists[${action}][${i}]`, value: 1 }));
            const entries = writes.map(({ path }) => ({ path, before: 0, hasBefore: true, character: null }));
            await log.run({ change: { action: { id: action }, entries } }, writes, send);
        }
        // The work is counted, not timed: every look at an entry's number, path or place.
        let looks = 0;
        for (const entry of log.actions.flatMap((action) => action.entries))
            for (const key of ["index", "path", "slot"]) {
                const value = entry[key];
                Object.defineProperty(entry, key, { enumerable: true, get: () => (looks++, value) });
            }
        const { entries } = log.actions[undone];
        const undo = { id: undone, entries: entries.map((entry) => [entry.index]), back: [] };
        const writes = entries.map(({ path }) => ({ path, value: 0 }));
        looks = 0;
        assert.equal((await log.run({ undo }, writes, send)).status, 200);
        assert.ok(looks < 10 * VALUES * ACTIONS, `${looks} looks at ${VALUES * ACTIONS} values`);
    }
});

test("the log keeps what the page knew of a value, and nothing else that is sent as such", async () => {
    const log = createChangeLog();
    const says = { name: "Kitchen 1", picture: "town:Kitchen", words: [[1, "On"]] };
    let deep = {};
    for (let i = 0; i < 5000; i++) deep = { deep };
    const sent = [says, "Kitchen 1", { name: deep, deep, words: [[deep, "On"], [0, deep], "On"] }, { ...says, deep }];
    const writes = sent.map((_, i) => ({ path: `${A}[${i}]`, value: 1 }));
    const entries = sent.map((known, i) => ({
        path: writes[i].path,
        before: 0,
        hasBefore: true,
        character: null,
        says: known,
    }));
    const send = async () => ({ status: 200, body: {}, landed: sent.map(() => true) });
    await log.run({ change: { action: { id: "a" }, entries } }, writes, send);
    assert.deepEqual(
        log.actions[0].entries.map((entry) => entry.says),
        [says, undefined, undefined, says]
    );
    JSON.stringify(log.actions);
});

// The steps that belong to a change (its stat update, then the food stacks worked out from it) go along with the write:
// the injector does them once the values landed, so they are done with the page's connection gone too.
const STATS = "wide wardrobestats";
const FOOD = { namespace: "wardrobe", name: "food", args: [{ goldenMaximum: 5 }] };
const AFTER = { cheat: STATS, then: FOOD };
/** The game's stat updates (each notes what A held then) and its food step, which sets B. `fail`: what goes wrong. */
const withSteps = async (run, fail = {}) => {
    const ran = [];
    const { cheat, readComputedValue } = game.page;
    game.page.cheat = (action) => {
        ran.push([action, at(A)]);
        return fail.stats ? { ok: false, message: "The game is busy" } : { ok: true, message: "ok" };
    };
    game.page.readComputedValue = (namespace, name, args) => {
        if (name !== "food") return readComputedValue(namespace, name, args);
        assert.equal(JSON.stringify(args), JSON.stringify(FOOD.args));
        ran.push(["food", at(A)]);
        return fail.food ? { error: "No food" } : { value: { limits: 5, writes: [{ path: B, value: 99 }] } };
    };
    try {
        await run(ran);
    } finally {
        Object.assign(game.page, { cheat, readComputedValue });
        globalThis.fetch = realFetch;
    }
};
const equip = (label, writes = ONE, after = AFTER) =>
    withAction({ label }, () => writeManyVerified(writes, { after, character: gga.UserInfo[0] }));

test("a change is finished though the connection went with its answer, and so is its Undo", () =>
    withSteps(async (ran) => {
        const back = dropConnection();
        await assert.rejects(equip("set, cut off"), /It may have saved/);
        back();
        assert.deepEqual(ran, [
            [STATS, 10],
            ["food", 10],
            [STATS, 10],
        ]);
        assert.deepEqual([at(A), at(B)], [10, 99]);
        const action = await labelled("set, cut off");
        assert.deepEqual(
            action.entries.map(({ path, before, after, waiting, unsure }) => [path, before, after, waiting, unsure]),
            [
                [A, 1, 10, undefined, undefined],
                [B, 2, 99, undefined, undefined],
            ],
            "the food is in the same action, so one Undo has it"
        );
        ran.length = 0;
        const again = dropConnection();
        await assert.rejects(undoAction(action.id), /It may be undone/);
        again();
        assert.deepEqual([at(A), at(B)], [1, 2]);
        assert.deepEqual(ran, [[STATS, 1]], "the stats follow the Undo");
        assert.ok((await labelled("set, cut off")).entries.every(({ undone }) => undone));
    }));

test("with its answer there, the page hears how a change's steps went", async () => {
    await withSteps(async () => {
        const { after } = await equip("heard");
        assert.deepEqual(after, { ok: true, value: { limits: 5, writes: [{ path: B, value: 99 }] }, saved: 1 });
        assert.equal(lastBulkAction.val.action.entries, 2, "Undo all counts the food too");
        assert.equal((await undoAction((await labelled("heard")).id)).warning, undefined);
    });
    gga.OptionsListAccount[42] = 2;
    await withSteps(
        async () => {
            const { after } = await equip("no food");
            assert.deepEqual(after, { ok: false, step: "then", error: "No food" });
            assert.equal((await labelled("no food")).entries.length, 1);
        },
        { food: true }
    );
    gga.OptionsListAccount[41] = 1;
    await withSteps(
        async (ran) => {
            const { after } = await equip("no stats");
            assert.deepEqual(after, { ok: false, step: "cheat", error: "The game is busy" });
            assert.deepEqual(ran, [[STATS, 10]], "the food is worked out from the new stats, so it waits");
            reloadPlace.val = null;
            const { warning } = await undoAction((await labelled("no stats")).id);
            assert.equal(warning, "Undone. Totals may be off. Refresh.");
            assert.deepEqual(reloadPlace.val.after, { ok: false, step: "cheat", error: "The game is busy" });
        },
        { stats: true }
    );
});

test("a change that didn't land runs none of its steps, one that landed in part only the stats", () =>
    withSteps(async (ran) => {
        await assert.rejects(
            withAction({ label: "nobody" }, () => writeManyVerified(ONE, { after: AFTER, character: "Nobody" }))
        );
        assert.deepEqual(ran, []);
        const failed = await equip("in part", [...ONE, { path: "NoSuchList[0][3]", value: 1 }]).catch((error) => error);
        assert.deepEqual(ran, [[STATS, 10]]);
        assert.deepEqual(failed.after, { ok: true });
        assert.equal(at(B), 2);
    }));

test("an Undo is refused while the injector still does a change's steps", () =>
    withSteps(async () => {
        const { cheat } = game.page;
        let go;
        game.page.cheat = (action) => new Promise((resolve) => (go = () => resolve(cheat(action))));
        const saving = equip("on its way", ONE, { cheat: STATS });
        await until(() => go, "the stat update to run");
        await assert.rejects(undoAction((await labelled("on its way")).id), /still saving/);
        game.page.cheat = cheat;
        go();
        await saving;
        await undoAction((await labelled("on its way")).id);
        assert.equal(at(A), 1);
    }));

test("an Undo the game took and nobody heard of: the next press has the stats worked out again", () =>
    withSteps(async (ran) => {
        await equip("unheard", ONE, { cheat: STATS });
        const { id } = await labelled("unheard");
        loseGame();
        await assert.rejects(undoAction(id), /It may be undone/);
        ran.length = 0;
        await undoAction(id);
        assert.deepEqual(ran, [[STATS, 1]]);
    }));

test("the cached totals go with a change whose connection went, a single value or several", async () => {
    const path = "OptionsListAccount[319]";
    const old = gga.OptionsListAccount[319];
    const totals = gga.DNSM.h;
    for (const saveIt of [() => writeVerified(path, 7), () => writeManyVerified([{ path, value: 8 }])]) {
        totals.SummWinBonus = 99;
        dropConnection();
        await assert.rejects(withAction({ label: "totals" }, saveIt), /It may have saved/);
        globalThis.fetch = realFetch;
        assert.equal("SummWinBonus" in totals, false);
    }
    gga.OptionsListAccount[319] = old;
});

/** What a page says after a save whose connection went: its own line, a tray's, and a field's. */
test("'It may have saved.' goes once that change is undone, not with another one", async () => {
    const { useSaid } = await importRepo("src/ui/components/inPlace.js");
    const { useAutoSave } = await importRepo("src/ui/components/views/account/autoSave.js");
    const { ListPanel } = await importRepo("src/ui/components/views/account/tabShared.js");
    const { useWriteStatus } = await importRepo("src/ui/components/views/account/accountShared.js");
    const textOf = (node) => node.data ?? (node.childNodes ?? []).map(textOf).join("");
    const lost = async (label, saveIt) => {
        dropConnection();
        await withAction({ label }, saveIt);
        globalThis.fetch = realFetch;
        return (await labelled(label)).id;
    };
    const said = useSaid();
    const field = useAutoSave({ prepare: () => ({ write: () => writeVerified(B, 30) }) });
    const bulk = useWriteStatus();
    const anchor = globalThis.document.createElement("button");
    const panel = ListPanel({
        body: globalThis.document.createElement("div"),
        tools: () => [anchor],
        toolsLabel: () => "All rows",
    });
    const find = (node, name) =>
        String(node.attributes?.class ?? "")
            .split(" ")
            .includes(name)
            ? node
            : (node.childNodes ?? []).map((child) => find(child, name)).find(Boolean);
    const tray = find(panel, "tabbed-list__tools");
    tray.contains = (node) => node === anchor;
    const line = () => textOf(tray.childNodes[0]);

    const own = await lost("own line", () => save(ONE).catch((error) => said.say("failed", error.message)));
    const fields = await lost("field", () => field.save());
    const trays = await withAction({ label: "tray", anchor }, () => {
        dropConnection();
        return bulk.run(() => writeManyVerified([{ path: "OptionsListAccount[43]", value: 5 }]));
    }).then(async () => {
        globalThis.fetch = realFetch;
        return (await labelled("tray")).id;
    });
    const words = () => [said.said.val?.text ?? "", field.reason.val, line()];
    const NO = "No answer from the game. It may have saved.";
    await until(() => line() === NO, "the tray's line");
    assert.deepEqual(words(), [NO, NO, NO]);
    await undoAction(own);
    await until(() => words()[0] === "", "its own line to go");
    assert.deepEqual(words().slice(1), [NO, NO]);
    await undoAction(fields);
    await until(() => field.status.val === null, "the field's to go");
    assert.equal(line(), NO);
    await undoAction(trays);
    await until(() => line() === "All rows", "the tray's to go");
});

const offerOf = async () => {
    await importRepo("src/ui/components/views/account/UndoAllOffer.js");
    const parent = globalThis.document.createElement("div");
    const anchor = globalThis.document.createElement("button");
    parent.append(anchor);
    anchor.parentElement = parent;
    anchor.after = (node) => {
        node.offsetParent = { clientWidth: 400 };
        node.style = { setProperty() {} };
        parent.append(node);
    };
    const all = (node, out = []) => {
        if (node?.nodeType !== 1) return out;
        out.push(node);
        for (const child of node.childNodes) all(child, out);
        return out;
    };
    const textOf = (node) => node.data ?? (node.childNodes ?? []).map(textOf).join("");
    const inOffer = (name) =>
        parent.childNodes
            .filter((node) => node !== anchor)
            .flatMap((node) => all(node))
            .find((node) => {
                const value = node.attributes.class;
                return String(typeof value === "function" ? value() : value)
                    .split(" ")
                    .includes(name);
            });
    const hidden = (node) => {
        const value = node.attributes.hidden ?? node.hidden;
        return Boolean(typeof value === "function" ? value() : value);
    };
    return {
        anchor,
        button: () => {
            const node = inOffer("undo-all__button");
            return node && !hidden(node) ? node : null;
        },
        status: () => textOf(inOffer("undo-all__status") ?? { childNodes: [] }),
    };
};

test("Undo all stays while nobody knows of the save, and after a lost Undo it can be pressed again", async (t) => {
    const { anchor, button, status } = await offerOf();
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const turn = async (done, what) => {
        for (let i = 0; i < 200 && !done(); i++) {
            t.mock.timers.tick(1);
            await new Promise((resolve) => setImmediate(resolve));
        }
        assert.ok(done(), what);
    };
    try {
        dropConnection();
        await assert.rejects(
            withAction({ label: "stays", anchor }, () => writeManyVerified(TWO)),
            /It may have saved/
        );
        await turn(button, "Undo all is offered");
        t.mock.timers.tick(60000);
        assert.ok(button(), "a minute later it still is");

        // Nothing gets through at all: nothing was undone, and the button is still there.
        button().listeners.click({});
        await turn(() => status() === "Couldn't undo. Try again.", "why it stopped");
        assert.ok(button());

        // The connection goes with the Undo itself, before it arrives.
        globalThis.fetch = async (url, options) => {
            if (!isWrite(url)) return realFetch(url, options);
            globalThis.fetch = async () => {
                throw new TypeError("Failed to fetch");
            };
            throw new TypeError("Failed to fetch");
        };
        button().listeners.click({});
        await turn(() => status() === "No answer from the game. It may be undone.", "nobody knows");
        assert.deepEqual([at(A), at(B)], [10, 20]);
        t.mock.timers.tick(60000);
        assert.ok(button(), "the button stays");

        globalThis.fetch = realFetch;
        button().listeners.click({});
        await turn(() => at(A) === 1 && at(B) === 2, "the next press undoes it");
        await turn(() => !button(), "and the offer is done");
    } finally {
        t.mock.timers.runAll();
        t.mock.timers.reset();
    }
});
