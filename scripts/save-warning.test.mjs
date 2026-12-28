// What a change broke in the save, said beside its Undo ("This broke 3 outposts."): the real server, check and page
// parts on the fake game. Only places that were whole before the change count, an Undo takes the line away, and a check
// that fails or can't tell says nothing and never holds the change up.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const require = createRequire(import.meta.url);
const { createSaveWatch } = require("../src/modules/server/saveWatch");

// ---- the watch by itself, with checks answered in the order they are asked ----

const outpost = (n, count = 1) => ({
    path: `RoyalMaps[${n - 1}][${count > 1 ? `2…${count + 1}` : 8}]`,
    place: { kind: "outpost", n, name: "Spore_Meadows" },
    what: "is empty",
    limit: "",
    count,
});
const slots = (from, to) => ({
    path: from === to ? `ItemQuantity[${from}]` : `ItemQuantity[${from}…${to}]`,
    place: { kind: "inventory", n: from + 1, ...(to > from && { to: to + 1 }) },
    what: "is NaN",
    limit: "",
    count: to - from + 1,
});
/** A game whose save is `save.problems`; `save.fail` makes the check fail. */
const fakeSave = () => {
    const save = { problems: [], character: "Bobby", inPlay: true, extra: 0, fail: null, hang: false };
    const gameBridge = {
        async callHelper(name) {
            assert.equal(name, "checkSave");
            if (save.hang) return new Promise(() => {});
            if (save.fail === "throw") throw new Error("The game closed.");
            if (save.fail) return { error: { text: "ReferenceError: checkSave is not defined" } };
            const problems = structuredClone(save.problems);
            const total = problems.reduce((sum, { count }) => sum + count, 0) + save.extra;
            return { value: { problems, total, character: save.character, inPlay: save.inPlay }, error: null };
        },
    };
    const watch = createSaveWatch(gameBridge);
    /** A change that leaves the save with `problems`. */
    const change = async (id, problems, options) => {
        const end = watch.start(id, options);
        save.problems = problems;
        end();
        return watch.brokenBy(id, options);
    };
    return { save, watch, change };
};
const paths = ({ problems }) => problems.map(({ path }) => path);

test("only what a change broke counts, also inside a run that grew", async () => {
    const { save, change } = fakeSave();
    save.problems = [outpost(1), slots(2, 3)];
    assert.deepEqual(paths(await change("a", [outpost(1), outpost(5, 4), slots(1, 5)])), [
        "RoyalMaps[4][2…5]",
        "ItemQuantity[1]",
        "ItemQuantity[4]",
        "ItemQuantity[5]",
    ]);
    assert.deepEqual(paths(await change("b", [outpost(1, 3), outpost(5, 4), slots(1, 5)])), [], "broken already");
    assert.deepEqual(paths(await change("c", [])), [], "nothing broken");
});

test("each of several changes gets its own, however many writes it has", async () => {
    const { save, watch, change } = fakeSave();
    await change("a", [outpost(1)]);
    await change("b", [outpost(1), outpost(2)]);
    await change("a", [outpost(1), outpost(2), outpost(3)]);
    assert.deepEqual(paths(await watch.brokenBy("a")), ["RoyalMaps[0][8]", "RoyalMaps[2][8]"]);
    assert.deepEqual(paths(await watch.brokenBy("b")), ["RoyalMaps[1][8]"]);
    save.problems = [outpost(3)];
    assert.deepEqual(paths(await watch.brokenBy("a")), ["RoyalMaps[2][8]"], "only what is still broken");
    assert.deepEqual(paths(await watch.brokenBy("b")), []);
    assert.deepEqual(paths(await watch.brokenBy("nobody")), []);
});

test("a second change while the first is still being looked at takes none of its blame", async () => {
    const { save, watch } = fakeSave();
    const endA = watch.start("a");
    save.problems = [outpost(1)];
    endA(); // its look is on the way
    const endB = watch.start("b");
    save.problems = [outpost(1), outpost(2)];
    endB();
    assert.deepEqual(paths(await watch.brokenBy("a")), ["RoyalMaps[0][8]"]);
    assert.deepEqual(paths(await watch.brokenBy("b")), ["RoyalMaps[1][8]"]);
});

test("a change sent while another still runs gets no blame: the other's own steps may come after it", async () => {
    const { save, watch, change } = fakeSave();
    const endA = watch.start("a");
    save.problems = [outpost(1)];
    const endB = watch.start("b");
    save.problems = [outpost(1), outpost(2)];
    endA();
    endB();
    assert.deepEqual(paths(await watch.brokenBy("a")), ["RoyalMaps[0][8]"]);
    assert.deepEqual(paths(await watch.brokenBy("b")), []);
    // A small write that isn't watched, sent before the change was over.
    const endC = watch.start("c");
    const endSmall = watch.start("small", { watched: false });
    save.problems = [outpost(1), outpost(2), outpost(3)];
    endC();
    endSmall();
    assert.deepEqual(paths(await watch.brokenBy("c")), []);
    assert.deepEqual(paths(await change("d", [outpost(1), outpost(2), outpost(3), outpost(4)])), ["RoyalMaps[3][8]"]);
});

test("an Undo isn't blamed for what was broken before its change, only for what it breaks itself", async () => {
    const { save, watch, change } = fakeSave();
    save.problems = [outpost(1)];
    await change("a", []);
    assert.deepEqual(paths(await change("a", [outpost(1), outpost(2)], { undo: true })), ["RoyalMaps[1][8]"]);
    // Nobody knows what was broken before this one.
    save.fail = "missing";
    const end = watch.start("b");
    save.fail = null;
    save.problems = [];
    end();
    assert.deepEqual(paths(await change("b", [outpost(1)], { undo: true })), []);
});

test("an Undo of a change nobody looked at isn't blamed: the save may have been broken before it", async () => {
    const { save, watch, change } = fakeSave();
    save.problems = [outpost(1)];
    const endSmall = watch.start("a", { watched: false });
    save.problems = [];
    endSmall();
    assert.deepEqual(paths(await change("a", [outpost(1)], { undo: true })), []);
    // A small value first, then many in the same press.
    save.problems = [outpost(1)];
    const endFirst = watch.start("b", { watched: false });
    save.problems = [];
    endFirst();
    await change("b", []);
    assert.deepEqual(paths(await change("b", [outpost(1)], { undo: true })), []);
});

test("an Undo with another character in play isn't blamed: old problems have other paths then", async () => {
    const { save, change } = fakeSave();
    save.problems = [slots(3, 3)];
    await change("a", []);
    save.character = "Al_ice";
    const saved = { ...slots(3, 3), path: "PlayerDATABASE.h.Bobby.h.ItemQuantity[3]" };
    assert.deepEqual(paths(await change("a", [saved], { undo: true })), []);
});

test("a change keeps what it broke while an Undo of it is refused", async () => {
    const { save, watch, change } = fakeSave();
    await change("a", [outpost(1), outpost(2)]);
    assert.deepEqual(paths(await change("a", save.problems, { undo: true })), []);
    assert.deepEqual(paths(await watch.brokenBy("a")), ["RoyalMaps[0][8]", "RoyalMaps[1][8]"]);
});

test("put right and broken again later is another's doing, and a cut list never says put right", async () => {
    const { save, watch, change } = fakeSave();
    await change("a", [outpost(1)]);
    save.problems = [];
    assert.deepEqual(paths(await watch.brokenBy("a")), []);
    save.problems = [outpost(1)];
    assert.deepEqual(paths(await watch.brokenBy("a")), []);
    save.problems = [];
    await change("b", [outpost(1)]);
    Object.assign(save, { problems: [slots(1, 60)], extra: 1 });
    assert.equal(await watch.brokenBy("b"), null, "the outpost may be the one that isn't listed");
});

test("a game that stops answering holds nobody up", async (t) => {
    const { save, watch, change } = fakeSave();
    await change("a", [outpost(1)]);
    save.hang = true;
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const answer = watch.brokenBy("a");
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(3000);
    assert.equal(await answer, null);
});

test("nobody is blamed when a check fails, the character changed, or the check can't list everything", async () => {
    for (const fail of ["throw", "missing"]) {
        const { save, watch } = fakeSave();
        const end = watch.start("a");
        save.problems = [outpost(1)];
        save.fail = fail;
        end();
        assert.deepEqual(paths(await watch.brokenBy("a")), []);
    }
    for (const other of [{ character: "Al_ice" }, { inPlay: false }]) {
        const { save, watch } = fakeSave();
        const end = watch.start("a");
        Object.assign(save, other, { problems: [slots(1, 1)] });
        end();
        assert.deepEqual(paths(await watch.brokenBy("a")), []);
    }
    const { save, watch, change } = fakeSave();
    save.extra = 5;
    assert.deepEqual(paths(await change("a", [outpost(1)])), [], "it may be one of the 5");
    save.extra = 0;
    await change("b", [outpost(1), outpost(2)]);
    save.extra = 5;
    assert.equal((await watch.brokenBy("b")).more, true);
    save.character = "Al_ice";
    assert.equal(await watch.brokenBy("b"), null, "another character's save says nothing about it");
});

// ---- the words ----

const { router, game } = await createFakeApi();
await loadUi(router);
const { brokeWords } = await importRepo("src/ui/components/views/saveProblems.js");

test("the line names what broke, short", () => {
    const say = (...problems) => brokeWords({ problems, more: false });
    assert.equal(say(outpost(1), outpost(2, 4), outpost(3)), "This broke 3 outposts.");
    assert.equal(say(outpost(1, 4)), "This broke the outpost on Spore Meadows.");
    assert.equal(say(slots(3, 3)), "This broke inventory slot 4.");
    const vial = { path: "CauldronInfo[4][2]", place: { kind: "vial", n: 3, name: "COPPER_CORONA" }, count: 1 };
    assert.equal(say(vial), "This broke Copper Corona.");
    assert.equal(say({ path: "Research[8][1]", place: null, count: 1 }), "This broke Research.");
    assert.equal(say(outpost(1), vial, slots(3, 3)), "This broke 3 things in your save.");
    assert.equal(brokeWords({ problems: [slots(3, 3), slots(5, 5)], more: true }), "This broke 2+ inventory slots.");
    assert.equal(say(), "");
    assert.equal(brokeWords(undefined), "", "an older answer without it");
    const hides = {
        path: "OptionsList[3]",
        what: "is no storage tab",
        limit: "Makes the game's windows disappear",
        count: 1,
    };
    assert.equal(say(hides), "This broke the game's windows.");
});

// ---- from the press to the line, on the real routes ----

const gga = game.gga;
const { withAction } = await importRepo("src/ui/services/changeLog.js");
const { writeManyVerified, writeVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
const { useAutoSave } = await importRepo("src/ui/components/views/account/autoSave.js");
await importRepo("src/ui/components/views/account/UndoAllOffer.js");

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(/\s+/).includes(name));

/** A button on a page, with just enough layout for the offer beside it. */
const control = () => {
    const parent = globalThis.document.createElement("div");
    const anchor = globalThis.document.createElement("button");
    parent.append(anchor);
    anchor.parentElement = parent;
    anchor.after = (node) => {
        node.offsetParent = { clientWidth: 400 };
        node.style = { setProperty() {} };
        parent.append(node);
    };
    const offer = () => parent.childNodes.find((node) => node !== anchor);
    return {
        anchor,
        offer,
        line: () => (offer() ? text(byClass(offer(), "undo-all__status")[0]) : null),
        undo: () => byClass(offer(), "undo-all__button")[0].listeners.click({}),
    };
};
const VIALS = [6, 2, 3, 3];
const setVials = (button, levels) =>
    withAction({ label: "Set all", anchor: button.anchor }, () =>
        writeManyVerified(levels.map((value, i) => ({ path: `CauldronInfo[4][${i}]`, value })))
    );
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

test("a button that broke something says so beside Undo, and Undo takes the line away", async () => {
    gga.CauldronInfo[4] = [20, ...VIALS.slice(1)]; // one is broken already
    const button = control();
    await setVials(button, [20, 20, 20, 3]);
    await until(() => button.line() === "This broke 2 vials.", "the line");
    assert.match(String(button.offer().attributes.class), /undo-all--broke/);
    button.undo();
    await until(() => gga.CauldronInfo[4][1] === VIALS[1], "the undo");
    assert.deepEqual([...gga.CauldronInfo[4]], [20, ...VIALS.slice(1)]);
    await until(() => !/undo-all--broke/.test(String(button.offer()?.attributes.class ?? "")), "the line to go");
    assert.doesNotMatch(button.line() ?? "", /broke/);
});

test("one that broke nothing says nothing, and a line goes once its damage is put right", async () => {
    gga.CauldronInfo[4] = [...VIALS];
    const fine = control();
    await setVials(fine, [13, 13, 13, 13]);
    await settle();
    assert.equal(fine.line(), "");
    const button = control();
    await setVials(button, [20, 13, 13, 13]);
    await until(() => /^This broke /.test(button.line()), "the line");
    // A field's save elsewhere, on no button.
    await withAction({ kind: "row" }, () => writeVerified("CauldronInfo[4][0]", 13));
    await until(() => !button.offer(), "the line to go");
});

test("a check that fails says nothing and the change is saved all the same", async () => {
    gga.CauldronInfo[4] = [...VIALS];
    const { runtime } = game;
    const { evaluate } = runtime;
    runtime.evaluate = (options) =>
        options.expression.startsWith("checkSave(") ? Promise.reject(new Error("no")) : evaluate(options);
    const button = control();
    await setVials(button, [20, 20, 20, 20]);
    assert.deepEqual([...gga.CauldronInfo[4]], [20, 20, 20, 20]);
    await settle();
    assert.equal(button.line(), "");
    runtime.evaluate = evaluate;
});

test("a field that saves many values says it beside its own Undo", async () => {
    gga.CauldronInfo[4] = [...VIALS];
    const save = useAutoSave({
        prepare: () => ({
            write: () => writeManyVerified([0, 1].map((i) => ({ path: `CauldronInfo[4][${i}]`, value: 20 }))),
        }),
    });
    await save.save({ closest: () => null });
    await until(() => save.undo.broke.val === "This broke 2 vials.", "the words");
    await save.undo.run();
    assert.equal(save.undo.broke.val, "");
    assert.deepEqual([...gga.CauldronInfo[4]], VIALS);
});

test("one value from a button counts too, and an Undo that breaks something itself says so where it was pressed", async () => {
    gga.CauldronInfo[4] = [...VIALS];
    let id;
    const button = control();
    await withAction({ label: "Reset", anchor: button.anchor }, (action) => {
        ({ id } = action);
        return writeManyVerified([{ path: "CauldronInfo[4][0]", value: 20 }]);
    });
    await until(() => /^This broke /.test(button.line()), "the line");
    // The game breaks two more as the old value goes back.
    const { runtime } = game;
    const { evaluate } = runtime;
    runtime.evaluate = async (options) => {
        const answer = await evaluate(options);
        if (options.expression.startsWith("writeGamePaths(")) gga.CauldronInfo[4].splice(1, 2, 20, 20);
        return answer;
    };
    const { warning } = await undoAction(id);
    runtime.evaluate = evaluate;
    assert.equal(warning, "Undo broke 2 vials. See Support.");
});

test("a small save's Undo that brings an old problem back blames nobody", async () => {
    gga.CauldronInfo[4] = [20, ...VIALS.slice(1)];
    let id;
    await withAction({ kind: "row" }, (action) => {
        ({ id } = action);
        return writeVerified("CauldronInfo[4][0]", 13);
    });
    const { warning } = await undoAction(id);
    assert.equal(gga.CauldronInfo[4][0], 20);
    assert.equal(warning, undefined);
});

test("the line and its Undo stay when the game refuses an Undo from History", async () => {
    gga.CauldronInfo[4] = [...VIALS];
    const { changesVersion } = await importRepo("src/ui/services/changeLog.js");
    const button = control();
    let id;
    await withAction({ label: "Set all", anchor: button.anchor }, (action) => {
        ({ id } = action);
        return writeManyVerified([0, 1].map((i) => ({ path: `CauldronInfo[4][${i}]`, value: 20 })));
    });
    await until(() => button.line() === "This broke 2 vials.", "the line");
    const { runtime } = game;
    const { evaluate } = runtime;
    runtime.evaluate = async (options) =>
        options.expression.startsWith("writeGamePaths(")
            ? { result: { value: { error: "Character changed. Refresh.", refused: true } } }
            : evaluate(options);
    await assert.rejects(undoAction(id));
    runtime.evaluate = evaluate;
    changesVersion.val++;
    await settle();
    assert.equal(button.line(), "This broke 2 vials.");
    await undoAction(id);
    assert.deepEqual([...gga.CauldronInfo[4]], VIALS);
    await until(() => !button.offer(), "the line to go once it is undone");
});

test("an Undo that breaks something and leaves the totals says both", async () => {
    gga.CauldronInfo[4] = [...VIALS];
    let id;
    await withAction({ label: "Max all" }, (action) => {
        ({ id } = action);
        return writeManyVerified([{ path: "OptionsListAccount[670]", value: 13 }]);
    });
    const { runtime } = game;
    const { evaluate } = runtime;
    runtime.evaluate = async (options) => {
        if (options.expression.startsWith("deleteGamePath(")) throw new Error("no");
        const answer = await evaluate(options);
        if (options.expression.startsWith("writeGamePaths(")) gga.CauldronInfo[4][1] = 20;
        return answer;
    };
    const { warning } = await undoAction(id);
    runtime.evaluate = evaluate;
    assert.match(warning, /^Undo broke .+\. See Support\. Totals may be off\. Refresh\.$/);
});

test("an older answer never replaces a newer one", async () => {
    gga.CauldronInfo[4] = [...VIALS];
    const { changesVersion } = await importRepo("src/ui/services/changeLog.js");
    const real = router.routes.GET.get("/api/changes/broken");
    const asked = [];
    router.routes.GET.set("/api/changes/broken", async (req, res) => {
        const n = await new Promise((resolve) => asked.push(resolve));
        res.json({ problems: Array.from({ length: n }, (_, i) => outpost(i + 1)), more: false });
    });
    const save = useAutoSave({
        prepare: () => ({ write: () => writeVerified("CauldronInfo[4][0]", 7) }),
    });
    const button = control();
    /** The looks asked for by now. */
    const looks = async () => {
        await settle();
        assert.ok(asked.length);
        return asked.splice(0);
    };
    const answerAll = async (list, n) => {
        for (const answer of list) answer(n);
        await settle();
    };
    const said = () => [save.undo.broke.val, button.line()];
    await save.save({ closest: () => null });
    await setVials(button, [8, 8, 8, 8]);
    await answerAll(await looks(), 5);
    assert.deepEqual(said(), ["This broke 5 outposts.", "This broke 5 outposts."]);
    changesVersion.val++;
    const older = await looks();
    changesVersion.val++;
    await answerAll(await looks(), 3);
    assert.deepEqual(said(), ["This broke 3 outposts.", "This broke 3 outposts."]);
    await answerAll(older, 4);
    assert.deepEqual(said(), ["This broke 3 outposts.", "This broke 3 outposts."]);
    router.routes.GET.set("/api/changes/broken", real);
});

// A row of its own on a page without a free line: the button's neighbour on the left, and `rows` of other buttons.
const crowded = (rows, t) => {
    const { document } = globalThis;
    const button = control();
    const { anchor } = button;
    const parent = anchor.parentElement;
    Object.assign(parent, { clientWidth: 400, closest: () => null });
    const box = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height });
    Object.assign(anchor, { offsetParent: parent, offsetLeft: 208, offsetTop: 100, offsetWidth: 80, offsetHeight: 30 });
    anchor.previousElementSibling = {
        offsetParent: parent,
        offsetLeft: 0,
        offsetTop: 100,
        offsetWidth: 200,
        offsetHeight: 30,
        classList: { contains: () => false },
    };
    const page = { closest: () => null };
    const other = { closest: () => other };
    let node = null;
    anchor.after = (offer) => {
        node = offer;
        node.offsetParent = parent;
        Object.assign(node, { offsetWidth: 180, offsetHeight: 28 });
        node.style = { setProperty() {} };
        // What the page draws from the styles: `top` is the offer's middle.
        node.getBoundingClientRect = () => {
            const [left, width] = [node.style.left, node.style.width].map(Number.parseFloat);
            return box(left, Number.parseFloat(node.style.top) - 14, width, 28);
        };
        node.contains = (at) => at === node;
        parent.append(node);
    };
    const { elementsFromPoint } = document;
    const { getComputedStyle } = globalThis;
    globalThis.getComputedStyle = () => ({ backgroundColor: "rgb(0, 0, 0)" });
    document.elementsFromPoint = (x, y) => {
        const { left, top, right, bottom } = node.getBoundingClientRect();
        const mine = x >= left && x <= right && y >= top && y <= bottom ? [node] : [];
        return [...mine, rows.some(([from, to]) => y > from && y < to) ? other : page];
    };
    t.after(() => {
        document.elementsFromPoint = elementsFromPoint;
        globalThis.getComputedStyle = getComputedStyle;
    });
    return { ...button, middle: () => Number.parseFloat(node.style.top) };
};

test("the line that stays never lies over a neighbouring button: under its own, or over it", async (t) => {
    for (const [rows, at] of [
        [[[100, 130]], 150],
        [
            [
                [100, 130],
                [134, 164],
            ],
            80,
        ],
    ]) {
        gga.CauldronInfo[4] = [...VIALS];
        const button = crowded(rows, t);
        await setVials(button, [20, 20, 20, 3]);
        await until(() => button.line() === "This broke 3 vials.", "the line");
        await settle();
        assert.equal(button.middle(), at);
        assert.ok(button.offer());
    }
});

test("with no room free of other buttons it goes after its time, as any Undo does", async (t) => {
    gga.CauldronInfo[4] = [...VIALS];
    const button = crowded([[0, 400]], t);
    const { setTimeout: real } = globalThis;
    t.after(() => (globalThis.setTimeout = real));
    const waits = [];
    globalThis.setTimeout = (run, ms, ...args) => {
        if (ms === 10000) waits.push(run);
        return real(run, ms, ...args);
    };
    await setVials(button, [20, 20, 20, 3]);
    await until(() => button.line() === "This broke 3 vials.", "the line");
    await settle();
    assert.equal(waits.length >= 2, true, "its time runs again");
    waits.at(-1)();
    assert.equal(button.offer(), undefined);
});
