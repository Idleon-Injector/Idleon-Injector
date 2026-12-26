// What the pages of levels put on a press page (PressParts.js): why a save failed stays with its thing until something
// else saved it, tiles are made again only for other things, and Set all asks before it lowers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { ACCOUNT, PressSide, PressTile, usePress } = await importRepo(
    "src/ui/components/views/account/components/PressPage.js"
);
const { PressLevel, PressRest, SetAllLevels, useFailures, useTiles } = await importRepo(
    "src/ui/components/views/account/components/PressParts.js"
);

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node) => (node?.nodeType === 1 ? [node, ...node.childNodes.flatMap(elements)] : []);
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));

test("a tile says what failed of any of its numbers, until the player reads again", () => {
    const failures = useFailures(usePress({ whose: ACCOUNT }));
    assert.equal(failures.on(1), "");
    failures.of(1, "flair").val = "game kept old value";
    assert.deepEqual([failures.on(1), failures.on(11), failures.on(2)], ["Not saved", "", ""]);
    failures.clear();
    assert.equal(failures.on(1), "");
});

test("the same things keep their tiles across a read; others close the pressed one that is gone", () => {
    const press = usePress({ whose: ACCOUNT });
    const tiles = useTiles(press);
    let made = 0;
    let forgot = 0;
    const read = (ids) => tiles({ key: ids, ids, side: { forget: () => forgot++ }, make: () => made++ });
    assert.deepEqual([read(["a", "b"]), read(["a", "b"]), made, forgot], [true, false, 1, 1]);
    press.open.val = "a";
    read(["a", "c"]);
    assert.equal(press.open.val, "a", "still there");
    read(["c"]);
    assert.equal(press.open.val, null, "gone");
});

test("tiles a page makes once stay known when the others are made again", () => {
    const press = usePress({ whose: ACCOUNT });
    const tiles = useTiles(press);
    const once = { node: { isConnected: true } };
    const stale = { node: { isConnected: false } };
    press.tiles.set("ball", once);
    press.tiles.set("1", stale);
    const side = { forget: () => press.tiles.clear() };
    tiles({ key: [1], ids: ["ball", "1", "2"], side, make: () => press.tiles.set("2", {}) });
    assert.deepEqual([...press.tiles.keys()], ["2", "ball"], "the sheet scrolls to it, the keys reach it");
});

test("only a level with a max has Max", () => {
    const row = (max) => PressLevel({ name: "Thing", valueState: van.state(1), writePath: "Lv0[0]", max });
    const buttons = (node) =>
        byClass(node, "account-btn")
            .filter((b) => !b.attributes.hidden)
            .map(text);
    assert.deepEqual(buttons(row(5)), ["Max"]);
    assert.deepEqual(buttons(row(Infinity)), []);
});

test("Enter in Set all asks before it lowers, and a held Enter asks nothing", async () => {
    const lines = [{ valueState: van.state(5), max: null, min: 0 }];
    const written = [];
    let control;
    const open = usePress({ whose: ACCOUNT });
    const rest = PressRest({
        press: open,
        things: () => lines,
        word: () => "thing",
        artOf: () => "",
        where: () => "none at max",
        tools: (ask) => [
            (control = SetAllLevels({
                press: open,
                ask,
                lines: () => lines,
                word: () => "thing",
                write: async (plan) => written.push(...plan.map(({ value }) => value)),
            })),
        ],
    });
    const field = elements(control).find((node) => node.nodeName.toLowerCase() === "input");
    field.value = "3";
    field.listeners.input({ target: field });
    const press = (more) =>
        control.listeners.keydown({ key: "Enter", target: { tagName: "INPUT" }, preventDefault: () => {}, ...more });
    const button = byClass(control, "account-btn")[0];
    let clicks = 0;
    control.querySelector = () => ({ click: () => (clicks++, button.listeners.click({ preventDefault: () => {} })) });
    press({ repeat: true });
    assert.equal(clicks, 0);
    press({});
    await until(() => /Lower 1 thing to level 3\?/.test(text(rest)), "the question");
    assert.deepEqual(written, []);
    assert.equal(byClass(rest, "press-values__where")[0].attributes.hidden, true, "it stands where the count was");
});

// Review of #718: what one thing, tab or character left behind never reaches another's.
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const reads = (row) => /save-state--error/.test(String(byClass(row, "save-state")[0].attributes.class));
const input = (row) => elements(row).find((node) => node.nodeName.toLowerCase() === "input");

test("a page that doesn't say whose things it shows can't be built", () => {
    const press = usePress();
    for (const make of [
        () => useFailures(press),
        () => useTiles(press),
        () => SetAllLevels({ press }),
        () => PressRest({ press }),
    ])
        assert.throws(make, /Say whose things the page shows/);
});

test("a row taken off the page saves nothing of what was typed; one that is left does", async () => {
    const written = [];
    const valueState = van.state(50);
    const row = PressLevel({ name: "Thing", valueState, max: Infinity, write: async (n) => (written.push(n), n) });
    const type = () => {
        input(row).value = "570";
        input(row).listeners.input({ target: input(row) });
    };
    type();
    row.listeners.focusout({ currentTarget: row, target: input(row), relatedTarget: null });
    row.isConnected = false; // Chromium says the focus left while the row goes
    await settle();
    assert.deepEqual(written, []);
    row.isConnected = true;
    type();
    row.listeners.focusout({ currentTarget: row, target: input(row), relatedTarget: null });
    await until(() => written.length, "the save");
    assert.deepEqual(written, [570]);
});

test("a row made again after a failed save goes on saying why, until it saves", async () => {
    const press = usePress({ whose: ACCOUNT });
    const failures = useFailures(press);
    failures.of("a").val = "game kept old value";
    const row = PressLevel({
        name: "Thing",
        valueState: van.state(1),
        max: Infinity,
        write: async (n) => n,
        failure: failures.of("a"),
    });
    await settle();
    assert.ok(reads(row), "the reason is on the row");
    assert.match(text(row), /game kept old value/i);
    assert.equal(failures.on("a"), "Not saved");
    input(row).value = "7";
    input(row).listeners.input({ target: input(row) });
    row.listeners.keydown({ key: "Enter", target: input(row), preventDefault() {} });
    await until(() => failures.on("a") === "", "the save to clear it");
});

test("a failed save, a question and an opened thing belong to the character they were for", async () => {
    const who = van.state("Ann");
    const press = usePress({ whose: () => who.val });
    const failures = useFailures(press);
    failures.of("a").val = "game kept old value";

    const written = [];
    const line = { valueState: van.state(5), max: null, min: 0 };
    let control;
    let ask;
    const rest = PressRest({
        press,
        things: () => [line],
        word: () => "thing",
        artOf: () => "",
        tools: (asks) => {
            ask = asks;
            return [
                (control = SetAllLevels({
                    press,
                    ask,
                    lines: () => [line],
                    word: () => "thing",
                    write: async (plan) => written.push(...plan),
                })),
            ];
        },
    });
    const made = [];
    PressSide({
        press,
        list: globalThis.document.createElement("div"),
        name: "Thing",
        rest,
        detail: (id) => (made.push(`${who.rawVal} ${id}`), globalThis.document.createElement("p")),
    });
    press.open.val = "a";
    await settle();
    press.open.val = null;
    await settle();
    const button = byClass(control, "account-btn")[0];
    input(control).value = "3";
    input(control).listeners.input({ target: input(control) });
    await button.listeners.click({ preventDefault() {} });
    assert.match(text(rest), /Lower 1 thing to level 3\?/);

    who.val = "Bob";
    await settle();
    assert.equal(failures.on("a"), "", "Bob's saved");
    assert.doesNotMatch(text(rest), /Lower 1 thing/, "Ann's question is gone");
    press.open.val = "a";
    await settle();
    assert.deepEqual(made, ["Ann a", "Bob a"], "what it opened is made again");
    assert.deepEqual(written, []);
    who.val = "Ann";
    assert.equal(failures.on("a"), "Not saved", "Ann's still says so");
});

test("another tab ends a question about the last one", async () => {
    const activeId = van.state("A");
    const press = usePress({ whose: ACCOUNT });
    let ask;
    const rest = PressRest({
        press,
        activeId,
        things: () => [1],
        word: () => "thing",
        artOf: () => "",
        tools: (asks) => ((ask = asks), []),
    });
    ask({ question: "Lower 1 thing?", confirmLabel: "Lower it", onConfirm() {} });
    await settle();
    assert.match(text(rest), /Lower 1 thing\?/);
    activeId.val = "B";
    await settle();
    assert.doesNotMatch(text(rest), /Lower 1 thing\?/);
});

test("tiles made again keep the keys on the picture they were on", () => {
    const press = usePress({ whose: ACCOUNT });
    const tiles = useTiles(press);
    const focused = [];
    const { activeElement } = globalThis.document;
    const read = (ids) =>
        tiles({
            key: ids,
            ids,
            side: { forget: () => press.tiles.clear() },
            make: () =>
                ids.forEach((id) => {
                    PressTile({ press, id, name: id }).focus = () => focused.push(id);
                }),
        });
    try {
        read(["a", "b"]);
        globalThis.document.activeElement = press.tiles.get("b").node;
        read(["a", "b", "c"]);
        assert.deepEqual(focused, ["b"]);
    } finally {
        globalThis.document.activeElement = activeElement;
    }
});

test("a tile says Not saved only of what didn't save", async () => {
    const { notSaved } = await importRepo("src/ui/components/views/account/components/PressPage.js");
    assert.equal(notSaved("Disk full"), "Not saved");
    assert.equal(notSaved("Saved. Bonuses update when you open Stamps."), "");
    assert.equal(notSaved("some changes may have applied"), "Check it");
    assert.equal(notSaved(""), "");
});

test("a character's face is its class's picture, the figure for a class the game has no picture for", async () => {
    const { readPeople } = await importRepo("src/ui/components/views/account/components/PressFaces.js");
    const { art } = await importRepo("src/ui/services/gamePictures.js");
    const { GetPlayersUsernames, PlayerDATABASE } = game.gga;
    const classes = { Ann: 7, Bea: 0, Cid: 999, Dee: -1 };
    const names = Object.keys(classes);
    const of = (name) => ({ h: { CharacterClass: classes[name] } });
    Object.assign(game.gga, {
        GetPlayersUsernames: names,
        PlayerDATABASE: { h: Object.fromEntries(names.map((name) => [name, of(name)])) },
    });
    art.set("class:7", {});
    try {
        assert.deepEqual(
            (await readPeople()).map(({ name, picture }) => [name, picture]),
            [
                ["Ann", "7"],
                ["Bea", "1"],
                ["Cid", "1"],
                ["Dee", "1"],
            ]
        );
    } finally {
        art.delete("class:7");
        Object.assign(game.gga, { GetPlayersUsernames, PlayerDATABASE });
    }
});
