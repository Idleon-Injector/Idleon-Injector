// A save whose answer gets lost (the server's to the page, or the game's to the server): it is in History when it
// landed or when nobody knows, so Undo can bring the old value back; it isn't when it didn't land; and Undo never puts
// an old value over something newer.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const { router, game } = await createFakeApi(fakeGameData());
await loadUi(router);
const { gga } = game;
const { fetchChanges } = await importRepo("src/ui/services/api.js");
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
afterEach(() => {
    globalThis.fetch = realFetch;
    game.runtime.evaluate = evaluate;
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
        await assert.rejects(saveOne(), /Failed to fetch/);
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
        return new Promise(() => {}); // the page that asked is gone
    };
    void save(TWO, "before the reload");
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
        await assert.rejects(undoAction(id), /^Error: No answer from the game\. It may have saved\.$/);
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
