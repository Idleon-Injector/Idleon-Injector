// Orion's and Poppy's pages on the fake game (components/ClickerPage.js): their upgrades as the game's screens have
// them, a pressed one on the right with what it gives in the game's words, and with none pressed Set all for one group
// only, never for what the clicker has (its feathers, its fish).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressedRow, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
const ola = game.gga.OptionsListAccount;
const ORION = "src/ui/pages/account/clickers/1-orion.js";
const POPPY = "src/ui/pages/account/clickers/2-poppy.js";

const text = (node) =>
    typeof node === "string" ? node : (node?.data ?? [...(node?.childNodes ?? [])].map(text).join(""));
const elements = (node) => (node?.nodeType === 1 ? [node, ...[...node.childNodes].flatMap(elements)] : []);
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));
const press = (node) => node.listeners.click({ detail: 1, preventDefault() {}, currentTarget: node, target: node });
const names = (root) => byClass(root, "press-tile__name").map(text);
const note = (root, name) =>
    text(
        byClass(
            byClass(root, "press-tile").find((tile) => names(tile)[0] === name),
            "press-tile__note"
        )[0]
    );
const open = async (file) => {
    const root = (await importRepo(file)).default.component();
    const body = () => byClass(root, "account-page-shell__body")[0];
    await until(() => body() && !byClass(root, "account-list")[0].attributes.hidden && names(root).length, file);
    await until(() => !byClass(root, "press-tile__note").every((each) => /^(Lv )?0$/.test(text(each))), "the levels");
    return root;
};
const setAll = async (root, value) => {
    const tray = byClass(root, "press-values--all")[0];
    const [input] = elements(tray).filter((node) => node.nodeName === "INPUT" || node.nodeName === "input");
    input.value = String(value);
    input.listeners.input({ target: input });
    press(elements(tray).find((node) => node.nodeName === "button" && text(node).trim() === "Set all"));
};
const trayLine = (root) => text(byClass(root, "tabbed-list__tools-label")[0]);
const part = (first, count) => Array.from({ length: count }, (_, i) => ola[first + i]);

test("orion: his nine upgrades in the game's order, and his feathers over them, not among them", async () => {
    const root = await open(ORION);
    assert.deepEqual(names(byClass(root, "clicker-part")[0]), [
        "Feather Generation",
        "Bonuses of Orion",
        "Feather Multiplier",
        "Feather Cheapener",
        "Feather Restart",
        "Super Feather Production",
        "Shiny Feathers",
        "Super Feather Cheapener",
        "The Great Mega Reset",
    ]);
    const values = byClass(root, "clicker-values")[0];
    assert.deepEqual(names(values), ["Feathers", "Feathers This Run", "Shiny Feathers Owned"]);
});

test("poppy: three groups with their names, the Tar Pit on its own tab", async () => {
    const root = await open(POPPY);
    assert.deepEqual(
        byClass(root, "clicker-part").map((each) => text(byClass(each, "account-section__title")[0])),
        ["Upgrades", "Shiny Fish", "Spirals", "Upgrades"]
    );
    assert.deepEqual(
        byClass(root, "clicker-part").map((each) => byClass(each, "press-tile").length),
        [12, 6, 5, 8]
    );
});

test("poppy: a fish and a Spiral say what they give, with the game's own number", async () => {
    const root = await open(POPPY);
    const line = (name) => text(byClass(pressedRow(root, name), "press-head__line")[0]);
    pressedRow(root, "Red Shiny Fish");
    await until(() => pressedRow(root, "Red Shiny Fish"), "the fish on the right");
    await until(() => line("Red Shiny Fish") === "8.03x Bluefin Fish caught", "what the fish gives");
    pressedRow(root, "Spiral 2");
    await until(() => pressedRow(root, "Spiral 2"), "the Spiral on the right");
    await until(() => line("Spiral 2") === "20.75x shiny fishing speed and luck", "what the Spiral gives");
});

test("poppy: Set all changes the picked group only, and asks before it lowers", async () => {
    for (let i = 0; i < 12; i++) ola[268 + i] = 3;
    for (let i = 0; i < 5; i++) ola[291 + i] = 2;
    const [fish, has, tar] = [part(281, 6), [ola[267], ola[280], ola[289], ola[290]], part(296, 9)];
    const root = await open(POPPY);
    await until(() => note(root, "Greatest Catch") === "Lv 3", "the levels");
    assert.equal(trayLine(root), "All 12 upgrades");
    await setAll(root, 9);
    await until(() => part(268, 12).every((level) => level === 9), "the upgrades to be set");

    press(byClass(root, "press-choice").find((node) => /Spirals/.test(text(node))));
    await until(() => trayLine(root) === "All 5 Spirals", "the Spirals to be picked");
    await setAll(root, 1);
    await until(() => trayLine(root) === "Lower 5 Spirals to 1?", "the question");
    assert.deepEqual(part(291, 5), [2, 2, 2, 2, 2], "nothing written yet");
    press(byClass(root, "tabbed-list__yes")[0]);
    await until(() => part(291, 5).every((level) => level === 1), "the Spirals to be set");

    assert.deepEqual(part(268, 12), Array(12).fill(9), "the upgrades stay");
    assert.deepEqual([part(281, 6), [ola[267], ola[280], ola[289], ola[290]], part(296, 9)], [fish, has, tar]);
});

test("orion: a save that failed is said under its picture too, and whatever saves it next clears it", async () => {
    ola[258] = 11;
    const root = await open(ORION);
    pressedRow(root, "Feather Restart");
    await until(() => pressedRow(root, "Feather Restart"), "the upgrade on the right");
    const row = pressedRow(root, "Feather Restart");
    const save = (value) => {
        const input = elements(row).find((node) => node.nodeName === "input");
        input.value = String(value);
        input.listeners.input({ target: input });
        row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    };
    Object.defineProperty(ola, 258, { get: () => 11, set() {}, configurable: true });
    try {
        save(12);
        await until(() => note(root, "Feather Restart") === "Not saved", "the tile to say so");
    } finally {
        Object.defineProperty(ola, 258, { value: 11, writable: true, configurable: true });
    }
    await setAll(root, 2000);
    await until(() => note(root, "Feather Restart") === "Lv 2,000", "Set all to save it instead");
    save("1,234,567");
    await until(() => note(root, "Feather Restart") === "Lv 1.23M", "the next try");
    assert.equal(ola[258], 1234567, "a number written with its commas is that number");
    // The field shows it in full, so its short form was typed.
    save("1.23M");
    await until(() => ola[258] === 1230000, "the short form to save too");
});

test("the names these had before still find them on the page", async () => {
    const root = await open(POPPY);
    const search = byClass(root, "press-tile").map((tile) => tile.attributes["data-search"]);
    for (const [name, old] of [
        ["Green Shiny Fish", "Shiny Fish Counter 3"],
        ["Spiral 2", "Spiral Upgrade 2"],
        ["Bonuses from Poppy", "Poppy Permanent Bonus"],
    ])
        assert.ok(search.includes(`${name} ${old}`), old);
    const values = [...byClass(root, "clicker-values"), ...byClass(await open(ORION), "clicker-values")]
        .flatMap((line) => byClass(line, "press-tile"))
        .map((tile) => tile.attributes["data-search"]);
    for (const old of [
        "Lifetime Bluefin Caught",
        "Shiny Progress Bar",
        "Feathers Made This Run",
        "Shiny Feathers (count)",
    ])
        assert.ok(
            values.some((words) => String(words).endsWith(old)),
            old
        );
});

test("what a clicker has is changed on the right too, in its own words and with its own number", async () => {
    ola[253] = 8.42e12;
    const root = await open(ORION);
    const has = () => pressedRow(root, "Feathers");
    await until(has, "the feathers on the right");
    const input = elements(has()).find((node) => node.nodeName === "input");
    assert.equal(text(byClass(has(), "press-values__label")[0]), "Count");
    input.value = "9.5T";
    input.listeners.input({ target: input });
    has().listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => ola[253] === 9.5e12, "the short form to save");
    await until(() => note(root, "Feathers") === "9.5T", "its tile to show it");
});
