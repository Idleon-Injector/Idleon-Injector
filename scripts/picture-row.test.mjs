// The row of pictures a page's region, character or cavern is picked from: one press, no list that opens.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const watched = new Map();
globalThis.ResizeObserver = class {
    constructor(told) {
        this.told = told;
    }
    observe(node) {
        watched.set(node, this.told);
    }
    disconnect() {}
};
const { router, game } = await createFakeApi(fakeGameData());
await loadUi(router);
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { PictureRow } = await importRepo("src/ui/components/views/account/components/PictureRow.js");
const { createCharacterSelector } = await importRepo("src/ui/components/views/account/components/CharacterSelector.js");

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const byClass = (root, name) =>
    elements(root).filter((node) =>
        String(node.attributes.class ?? "")
            .split(" ")
            .includes(name)
    );
const items = (root) => byClass(root, "picture-row__item");
const press = (node) => node.listeners.click({ currentTarget: node, target: node, preventDefault() {} });
const soon = () => new Promise((resolve) => setTimeout(resolve, 20));

const makeRow = (more = {}) => {
    const picked = van.state("a");
    const picks = [];
    const row = PictureRow({
        name: "Region",
        options: () => ["a", "b", "c"].map((id) => ({ id, label: `Region_${id}`, note: "3" })),
        picked: () => picked.val,
        onPick: (id) => {
            picks.push(id);
            picked.val = id;
        },
        ...more,
    });
    return { row, picks, picked };
};
const state = (row) => items(row).map((node) => [node.attributes["aria-pressed"], String(node.attributes.tabindex)]);

test("one press picks; the others stay the same elements, and Tab reaches only the picked one", async () => {
    const { row, picks } = makeRow();
    await until(() => items(row).length === 3, "the row");
    assert.deepEqual(state(row), [["true", "0"], ["false", "-1"], ["false", "-1"]]); // prettier-ignore
    const before = items(row);
    press(before[1]);
    await until(() => byClass(row, "is-picked")[0] === before[1], "the pressed one");
    assert.deepEqual(state(row), [["false", "-1"], ["true", "0"], ["false", "-1"]]); // prettier-ignore
    assert.ok(
        items(row).every((node, i) => node === before[i]),
        "nothing made anew"
    );
    press(before[1]);
    assert.deepEqual(picks, ["b"], "a press on the picked one does nothing");
});

test("a press while a save runs waits for its end, and only the last one counts", async () => {
    const busy = van.state(true);
    const { row, picks } = makeRow({ busy: () => busy.val });
    await until(() => items(row).length === 3, "the row");
    press(items(row)[1]);
    press(items(row)[2]);
    await until(() => byClass(row, "is-next")[0] === items(row)[2], "the last one pressed, marked");
    assert.deepEqual(picks, []);
    busy.val = false;
    await until(() => picks.length, "the pick");
    assert.deepEqual(picks, ["c"]);
});

test("a save that failed keeps the page on its character: the press waiting for it is forgotten", async () => {
    const busy = van.state(true);
    const { row, picks } = makeRow({ busy: () => busy.val, stay: () => true });
    await until(() => items(row).length === 3, "the row");
    press(items(row)[1]);
    busy.val = false;
    await soon();
    assert.deepEqual(picks, []);
    assert.equal(byClass(row, "is-next").length, 0);
    press(items(row)[1]);
    assert.deepEqual(picks, ["b"], "the next press goes there");
});

test("arrow keys move along the row without picking", async () => {
    const { row, picks } = makeRow();
    await until(() => items(row).length === 3, "the row");
    let at = null;
    items(row).forEach((node) => {
        node.getClientRects = () => [{}];
        node.focus = () => (at = node);
    });
    const key = (from, name) =>
        byClass(row, "picture-row__line")[0].listeners.keydown({ key: name, target: from, preventDefault() {} });
    const all = items(row);
    key(all[0], "ArrowRight");
    assert.equal(at, all[1]);
    key(all[1], "End");
    assert.equal(at, all[2]);
    key(all[2], "ArrowRight");
    assert.equal(at, all[2], "the end stays the end");
    key(all[2], "Home");
    assert.equal(at, all[0]);
    assert.deepEqual(picks, []);
});

test("characters show their class under the name; one the game says no class for shows none and still picks", async () => {
    const { gga } = game;
    const names = gga.GetPlayersUsernames;
    const selected = van.state(names[0]);
    const { node, setCharacters } = createCharacterSelector({
        id: "someone",
        selected,
        disabled: () => false,
        onChange: ({ target }) => (selected.val = target.value),
    });
    await setCharacters([...names, "Gone"]);
    await until(() => items(node).length === names.length + 1, "everyone");
    const notes = items(node).map((item) => text(byClass(item, "picture-row__note")[0]));
    assert.match(notes[0], /^[A-Z][a-z]/, "the class in normal case");
    assert.equal(notes.at(-1), "");
    press(items(node).at(-1));
    assert.equal(selected.val, "Gone");
});

test("twelve characters stand on two lines where one can't hold them, and slide only where two can't", async () => {
    const line = async (width, more, count = 12) => {
        const all = Array.from({ length: count }, (_, n) => ({
            id: `c${n}`,
            label: `Someone_${n}`,
            note: "Voidwalker",
        }));
        const { row } = makeRow({ options: () => all, ...more });
        row.clientWidth = width;
        watched.get(row)?.();
        await until(() => items(row).length === count, "the row");
        await soon();
        const now = byClass(row, "picture-row__line")[0];
        assert.equal(byClass(now, "picture-row__note").length, count, "each still says its class");
        return byClass(row, "is-two-lines").length ? now.attributes.style : "one line";
    };
    const folds = { folds: true };
    assert.equal(await line(642, folds), "--row-columns: 6", "the Steam game's first window");
    assert.equal(await line(642, folds, 10), "--row-columns: 5");
    assert.equal(await line(642, folds, 8), "one line");
    assert.equal(await line(1100, folds), "one line");
    assert.equal(await line(373, folds), "one line", "a phone");
    assert.equal(await line(642, {}), "one line", "regions slide");
});

test("every --name the menu's styles ask for exists: one that doesn't drops its whole line, like the ring under the keyboard", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const ui = new URL("../src/ui/", import.meta.url);
    const files = readdirSync(ui, { recursive: true })
        .map((file) => String(file).replaceAll("\\", "/"))
        .filter((file) => /\.(css|js)$/.test(file) && !file.startsWith("vendor/"))
        .map((file) => [file, readFileSync(new URL(file, ui), "utf8")]);
    const known = new Set(
        files.flatMap(([, source]) => [...source.matchAll(/(--[\w-]+)["'`]?\s*[:,]/g)].map((found) => found[1]))
    );
    const missing = files.flatMap(([file, source]) =>
        [...source.matchAll(/var\((--[\w-]+)\)/g)]
            .filter(([, name]) => !known.has(name))
            .map(([, name]) => file + " " + name)
    );
    assert.deepEqual(missing, []);
});
