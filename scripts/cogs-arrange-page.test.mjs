// Construction › Cogs' Arrange (#447): a press on a rate runs the game's real cogs command on the fake game, the page
// reads the board again and says the old and new rate on the tray's line, and Undo puts every cog back.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const PAGE = "src/ui/pages/world-3/construction/1-buildings.js";
const PAGE_ID = "w3.construction.buildings";
const fixture = fakeGameData();
Object.assign(fixture.computed._customBlock_WorkbenchStuff, { CogSlots: () => 20, PlayerConExp: () => 1000 });
const { router, game } = await createFakeApi(fixture);
const { store } = await loadUi(router);
const { gga } = game;
const { cList } = await importRepo("src/cheats/core/globals.js");
await importRepo("src/cheats/cheats/cogs.js");
const { runCheat } = await importRepo("src/cheats/core/registration.js");
cList.CogMatrices = Array.from({ length: 11 }, () => []); // no pattern reaches anything: a cog's own rate counts
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);

// The game's own sums over the board, without boosts (cog-board.test.mjs checks the solver with them).
const sum = (spots, stat) => spots.reduce((total, spot) => total + (Number(gga.CogMap[spot].h[stat]) || 0), 0);
const menu = {
    _GenINFO: [],
    _customEvent_WorkbenchStuff2() {
        const board = [...Array(96).keys()];
        this._GenINFO[12] = [sum(board, "a"), 0, sum(board, "c")];
        this._GenINFO[8] = gga.CogMap.map((cog, spot) =>
            gga.CogOrder[spot].startsWith("Player_") ? { h: { b: 1000 * (1 + sum(board, "d") / 100) } } : cog
        );
    },
};
gga.PixelHelperActor[8] = { behaviors: { getBehavior: () => menu } };

/** Spots 0-3 are open: two cogs and a character on them, better cogs on the shelf (108 on). */
const COGS = {
    0: ["Cog1A00", { a: 100, c: 100 }],
    1: ["Cog1B01", { a: 200, c: 10 }],
    2: ["Player_Lumi_Main", { a: 10, c: 10, b: 1000 }],
    108: ["Cog2A01", { a: 5000, c: 1 }],
    109: ["Cog2B01", { a: 1, c: 7000 }],
    110: ["Cog2C01", { a: 1, d: 50 }],
    228: ["CogSm_1", { a: 1 }],
};
let commands;
let answerCheat;
beforeEach(async () => {
    gga.CogOrder = Array.from({ length: 252 }, (_, spot) => COGS[spot]?.[0] ?? "Blank");
    gga.CogMap = Array.from({ length: 252 }, (_, spot) => ({ h: { ...COGS[spot]?.[1] } }));
    gga.FlagUnlock = Array.from({ length: 120 }, (_, spot) => (spot < 4 || spot === 96 ? -11 : 0));
    gga.FlagsPlaced = [-1, -1];
    commands = [];
    answerCheat = (action) => runCheat(action, {});
    game.page.cheat = (action) => {
        commands.push(action);
        return answerCheat(action);
    };
});
const realFetch = globalThis.fetch;
afterEach(() => (globalThis.fetch = realFetch));

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const attr = (node, name) => {
    const value = node?.attributes?.[name];
    return typeof value === "function" ? value() : value;
};
const byClass = (root, name) =>
    elements(root).filter((node) =>
        String(attr(node, "class") ?? "")
            .split(" ")
            .includes(name)
    );
const click = (node) =>
    node.listeners.click({ preventDefault() {}, stopPropagation() {}, clientX: 0, clientY: 0, detail: 1 });
const quietly = async (task) => {
    const realError = console.error;
    console.error = () => {};
    try {
        return await task();
    } finally {
        console.error = realError;
    }
};
const gate = () => {
    let open;
    const opened = new Promise((resolve) => (open = resolve));
    return { opened, open };
};

const openCogs = async () => {
    const root = (await importRepo(PAGE)).default.component();
    const button = (label) => elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
    const refresh = button("Refresh");
    await until(() => byClass(root, "cogs-slot").length && !attr(refresh, "disabled"), "the page to load");
    click(button("Cogs"));
    const slot = (index) =>
        byClass(root, "cogs-slot").find((node) => String(attr(node, "title")).endsWith(`(Index ${index})`));
    const editor = byClass(root, "cogs-editor")[0];
    const page = {
        root,
        refresh,
        slot,
        editor,
        goal: (label) => button(label),
        undo: byClass(root, "undo-all__button")[0],
        line: () => text(byClass(root, "tabbed-list__tools-label")[0]),
        failing: () => byClass(root, "is-failure").length > 0,
        heard: () => text(byClass(byClass(root, "cogs-arrange")[0], "account-write-feedback")[0]),
        hasUndo: () => !attr(page.undo, "hidden"),
        shut: () => Boolean(attr(editor, "hidden")),
        busy: () => attr(byClass(root, "cogs-scroll")[0], "aria-busy") === "true",
        stat: (code) => byClass(editor, "account-row").find((row) => row.attributes["data-stat"] === code),
        press: async (node) => {
            await click(node);
            await new Promise((resolve) => setTimeout(resolve, 20)); // VanJS shows the last changes
        },
    };
    // The fake elements have no closest(): the tray's one tool is the element that says so.
    const tool = byClass(root, "cogs-arrange")[0];
    assert.equal(tool.attributes["data-one-tool"], "");
    for (const node of elements(tool)) node.closest = (selector) => (selector === "[data-one-tool]" ? tool : null);
    await until(() => page.line().startsWith("Arranges"), "the tray's line");
    return page;
};
const cogsOn = (from, to) => gga.CogOrder.slice(from, to);

test("Arrange: each rate arranges on one press, says the old and new rate, and Undo puts every cog back", async () => {
    for (const [label, best] of [
        ["Build rate", "Cog2A01"],
        ["Flaggy rate", "Cog2B01"],
        ["Construction EXP", "Cog2C01"],
    ]) {
        const page = await openCogs();
        assert.equal(page.line(), "Arranges your cogs and characters. Characters making cogs stay where they are.");
        assert.ok(!page.hasUndo(), "nothing to undo yet");
        const [order, stats] = [[...gga.CogOrder], [...gga.CogMap]];

        await page.press(page.goal(label));
        assert.match(page.line(), new RegExp(`^${label}: \\S+ to \\S+ per hour\\.$`));
        assert.equal(page.heard(), page.line(), "a screen reader hears it");
        assert.ok(cogsOn(0, 4).includes(best), `${label}: the best cog is on the board`);
        assert.ok(page.hasUndo());

        // The page shows the board as it is now: the slot's editor has the moved cog's own stats.
        const at = gga.CogOrder.indexOf(best);
        click(page.slot(at));
        await until(() => text(byClass(page.editor, "account-section")[0]).includes(best.slice(0, 4)), "the cog");
        await until(() => page.stat(Object.keys(COGS[108 + ["Cog2A01", "Cog2B01", "Cog2C01"].indexOf(best)][1])[1]));

        await page.press(page.undo);
        assert.equal(page.line(), "Every cog is back where it was.");
        assert.equal(page.heard(), page.line());
        assert.deepEqual(gga.CogOrder, order);
        assert.ok(
            gga.CogMap.every((cog, spot) => cog === stats[spot]),
            "each with its own stats"
        );
        assert.ok(!page.hasUndo(), "one Undo per arrangement");
        assert.deepEqual(commands.splice(0), [`cogs ${{ B: "build", F: "flaggy", C: "exp" }[label[0]]}`, "cogs undo"]);
    }
});

test("Arrange: no better layout says so, and keeps the Undo of the arrangement before it", async () => {
    const page = await openCogs();
    await page.press(page.goal("Build rate"));
    const arranged = [...gga.CogOrder];
    await page.press(page.goal("Build rate"));
    assert.match(page.line(), /^Build rate: \S+ per hour, no better layout found\.$/);
    assert.deepEqual(gga.CogOrder, arranged);
    assert.ok(page.hasUndo(), "the board is still the one that arrangement left");

    const fresh = await openCogs();
    await fresh.press(fresh.goal("Build rate"));
    assert.match(fresh.line(), /no better layout found/);
    assert.ok(!fresh.hasUndo(), "nothing moved, so nothing to undo");
});

test("Arrange: an Undo the game refuses says why and goes; the next arrangement takes the reason away", async () => {
    const page = await openCogs();
    await page.press(page.goal("Build rate"));
    gga.CogOrder[115] = "CogNew"; // the player made a cog
    await quietly(() => page.press(page.undo));
    assert.equal(page.line(), "The board changed since.");
    assert.ok(page.failing(), "in the tray's failure colour");
    assert.ok(!page.hasUndo());

    await page.press(page.goal("Flaggy rate"));
    assert.match(page.line(), /^Flaggy rate: /);
    assert.ok(!page.failing());
    assert.ok(page.hasUndo());

    // The game was started again: it has no arrangement to undo, though the board is the same.
    answerCheat = () => ({ ok: false, message: "Nothing to undo." });
    await quietly(() => page.press(page.undo));
    assert.equal(page.line(), "Nothing to undo.");
    assert.ok(!page.hasUndo());
});

test("Arrange: the page knows the game's own words for an undo that's gone", () => {
    const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const gone = read(PAGE)
        .match(/const UNDO_GONE = \[(.*)\];/)[1]
        .match(/"[^"]+"/g);
    const undo = read("src/cheats/helpers/cogBoard.js").split("export function undoArrangeCogs")[1];
    assert.equal(gone.length, 2);
    for (const words of gone) assert.ok(undo.includes(words), words);
});

test("Arrange: a read that shows a changed board takes Undo away", async () => {
    const page = await openCogs();
    await page.press(page.goal("Build rate"));
    await click(page.refresh);
    assert.ok(page.hasUndo(), "the same board keeps it");
    gga.CogOrder[115] = "CogNew";
    click(page.refresh);
    await until(() => !page.hasUndo(), "Undo to go");
});

test("Arrange: a failure says why, leaves the board as it is and can be tried again", async () => {
    const page = await openCogs();
    await page.press(page.goal("Build rate"));
    const order = [...gga.CogOrder];

    const inPlay = gga.UserInfo[0];
    gga.UserInfo[0] = 0; // character select
    await quietly(() => page.press(page.goal("Flaggy rate")));
    assert.equal(page.line(), "No character in play.");
    assert.ok(page.hasUndo(), "the board didn't change, so its Undo stays");
    await quietly(() => page.press(page.undo));
    assert.equal(page.line(), "No character in play.");
    assert.ok(page.hasUndo(), "Undo can be tried again with a character in play");
    gga.UserInfo[0] = inPlay;

    answerCheat = () => ({ ok: false, message: "Character changed. Refresh." });
    await quietly(() => page.press(page.goal("Flaggy rate")));
    assert.equal(page.line(), "Character changed. Refresh.");

    // The connection to the game drops: the server's own words say nothing to a player.
    answerCheat = () => {
        throw new Error("Target closed");
    };
    await quietly(() => page.press(page.goal("Flaggy rate")));
    assert.ok(page.failing());
    assert.ok(!/cheat|server/i.test(page.line()), page.line());
    assert.deepEqual(gga.CogOrder, order);

    answerCheat = (action) => runCheat(action, {});
    await page.press(page.goal("Flaggy rate"));
    assert.match(page.line(), /^Flaggy rate: \S+ to /);
});

test("Arrange: one that fails halfway shows the board the game holds now", async () => {
    const page = await openCogs();
    answerCheat = () => {
        [gga.CogOrder[0], gga.CogOrder[3]] = [gga.CogOrder[3], gga.CogOrder[0]];
        [gga.CogMap[0], gga.CogMap[3]] = [gga.CogMap[3], gga.CogMap[0]];
        return { ok: false, message: "Couldn't work out the board." };
    };
    await quietly(() => page.press(page.goal("Build rate")));
    assert.equal(page.line(), "Couldn't work out the board.");
    click(page.slot(3));
    await until(() => page.stat("a"), "the moved cog's stats on its new spot");
    assert.ok(page.hasUndo(), "cogs moved, so Undo is there to try");
});

test("Arrange: rapid clicks run one arrangement, and nothing else starts while it runs", async () => {
    const page = await openCogs();
    const { opened, open } = gate();
    answerCheat = (action) => opened.then(() => runCheat(action, {}));
    const build = page.goal("Build rate");
    for (let i = 0; i < 5; i++) click(build);
    click(page.goal("Flaggy rate"));
    await until(() => commands.length === 1, "the command to reach the game");
    assert.equal(page.line(), "Arranging…");
    assert.ok(page.busy(), "the board says it's busy");
    assert.ok(attr(page.goal("Flaggy rate"), "aria-disabled") === "true" && attr(build, "aria-disabled") === "true");
    assert.ok(attr(page.refresh, "disabled"), "no Refresh of a board on the move");
    click(page.slot(0));
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.ok(page.shut(), "no cog opens on a board on the move");
    open();
    await until(() => !page.busy(), "it to end");
    assert.deepEqual(commands, ["cogs build"]);

    const undone = gate();
    answerCheat = (action) => undone.opened.then(() => runCheat(action, {}));
    for (let i = 0; i < 3; i++) click(page.undo);
    await until(() => commands.length === 2, "the undo to reach the game");
    assert.equal(page.line(), "Putting the cogs back…");
    click(build);
    undone.open();
    await until(() => !page.busy(), "it to end");
    assert.deepEqual(commands, ["cogs build", "cogs undo"]);
});

// What's typed in the open cog belongs to that cog: it saves before the cogs move, and never after.
const typeIn = (page, row, value) => {
    const input = elements(row).find((node) => node.nodeName === "input");
    input.listeners.focus?.({ target: input });
    input.value = value;
    input.listeners.input?.({ target: input });
    input.focus();
    const leave = () => row.listeners.focusout({ target: input, currentTarget: row, relatedTarget: null });
    input.blur = () => {
        globalThis.document.activeElement = globalThis.document.body;
        leave();
    };
    return { input, leave };
};
const openStat = async (page, index, code) => {
    click(page.slot(index));
    await until(() => page.stat(code), "the cog's stats");
    return page.stat(code);
};

test("Arrange: a stat typed in the open cog saves to that cog before the cogs move, and not after", async () => {
    const page = await openCogs();
    const held = gga.CogMap[0];
    const { input, leave } = typeIn(page, await openStat(page, 0, "a"), "150");
    let before;
    answerCheat = (action) => {
        before = held.h.a;
        return runCheat(action, {});
    };
    await page.press(page.goal("Build rate"));
    assert.equal(before, 150, "saved before the command ran");
    assert.ok(page.shut(), "the editor closes: its spot may hold another cog");
    const stats = gga.CogMap.map((cog) => JSON.stringify(cog.h));
    // Typed while it waited, and the old field left only now.
    input.value = "999";
    input.listeners.input({ target: input });
    leave();
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.deepEqual(gga.CogMap.map((cog) => JSON.stringify(cog.h)), stats, "nothing is written to a moved cog"); // prettier-ignore
    await page.press(page.undo);
    assert.equal(gga.CogMap[0], held, "Undo takes the saved stat back with its cog");
    assert.equal(held.h.a, 150);
});

test("Arrange: a stat that can't save stops it, with the reason left on its field", async () => {
    const page = await openCogs();
    const row = await openStat(page, 0, "a");
    const { input } = typeIn(page, row, "abc");
    await quietly(() => page.press(page.goal("Build rate")));
    assert.equal(page.line(), "The open cog isn't saved. Fix it first.");
    assert.deepEqual(commands, [], "nothing moved");
    assert.ok(!page.shut());
    assert.match(text(row), /not a number/);
    row.listeners.keydown({ key: "Escape", target: input, preventDefault() {} });
    await page.press(page.goal("Build rate"));
    assert.match(page.line(), /^Build rate: \S+ to /);
});

test("Arrange: it waits for a Lock that's saving; a Lock after it takes Undo away", async () => {
    const page = await openCogs();
    const hold = gate();
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write")) await hold.opened;
        return realFetch(url, options);
    };
    click(page.slot(3));
    const lock = page.goal("Lock");
    await until(() => !attr(lock, "disabled"), "spot 3's Lock");
    click(lock);
    click(page.goal("Build rate"));
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.deepEqual(commands, [], "not while the Lock saves");
    hold.open();
    await until(() => commands.length === 1 && !page.busy(), "it to run after");
    assert.equal(gga.FlagUnlock[3], 0);
    assert.equal(gga.CogOrder[3], "Blank", "arranged around the locked spot");

    // Four cogs fill the board; with one taken off its spot can be locked, and Undo would put a cog there.
    await page.press(page.undo);
    gga.FlagUnlock[4] = -11;
    gga.CogOrder[0] = "Blank";
    gga.CogMap[0] = { h: {} };
    for (const spot of [108, 109, 110]) [gga.CogOrder[spot], gga.CogMap[spot]] = ["Blank", { h: {} }];
    gga.CogOrder[108] = "Cog2A01";
    gga.CogMap[108] = { h: { a: 5000 } };
    await click(page.refresh);
    await page.press(page.goal("Build rate"));
    const empty = gga.CogOrder.slice(0, 5).findIndex((name, spot) => name === "Blank" && gga.FlagUnlock[spot] === -11);
    assert.ok(page.hasUndo() && empty >= 0);
    click(page.slot(empty));
    await until(() => !attr(lock, "disabled"), "the empty spot's Lock");
    click(lock);
    await until(() => !page.hasUndo(), "Undo to go");
});

test("Arrange: another tiny cog picked after it takes Undo away", async () => {
    const page = await openCogs();
    await page.press(page.goal("Build rate"));
    click(page.slot(96));
    await until(() => page.stat("tier"), "the tiny cog's rows");
    click(byClass(page.stat("type"), "step-picker__step")[2]);
    await until(() => !page.hasUndo(), "Undo to go");
    assert.equal(gga.CogOrder[228], "CogSmb1");
});

test("Arrange: from the keyboard, focus goes from Undo to the first rate when Undo goes", async () => {
    const page = await openCogs();
    const build = page.goal("Build rate");
    build.focus();
    await page.press(build);
    assert.equal(globalThis.document.activeElement, build, "the pressed rate keeps it");
    page.undo.focus();
    await page.press(page.undo);
    await until(() => globalThis.document.activeElement === build, "focus on the first rate");
});

test("Arrange: the page opened again reads the board, so a stale Undo goes", async () => {
    const { startChangeLog } = await importRepo("src/ui/services/changeLog.js");
    const { menuTree } = await importRepo("src/ui/menu/pageRegistry.js");
    const { buildMenuTree } = await importRepo("src/ui/menu/menuModel.js");
    startChangeLog(store.app, { addEventListener() {} });
    const other = "src/ui/pages/world-3/atom-collider/atom-collider.js";
    menuTree.val = buildMenuTree(
        await Promise.all([PAGE, other].map(async (file) => (await importRepo(file)).default))
    );
    store.openMenu({ world: 3, page: PAGE_ID });
    const page = await openCogs();
    await page.press(page.goal("Build rate"));
    store.openMenu({ world: 3, page: "w3.atomcollider" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    gga.CogOrder[115] = "CogNew";
    store.openMenu({ world: 3, page: PAGE_ID });
    await until(() => !page.hasUndo(), "Undo to go");
});

test("Arrange: on a phone the panel keeps the page's width, so every rate and Undo can be reached", () => {
    // Nothing is laid out in Node: npm run page-shots measures it at 400 px.
    const css = readFileSync(new URL("../src/ui/pages/world-3/construction/cogs.css", import.meta.url), "utf8");
    assert.match(css, /\.account-list\.is-cogs \{\s*min-width: 0;/);
    assert.match(
        css,
        /@media \(max-width: 760px\) \{[^@]*\.cogs-arrange \.tabbed-list__tool-label \{\s*display: none;/
    );
});
