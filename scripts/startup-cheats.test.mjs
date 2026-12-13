// Settings › Startup: each change saves the list to the config file on its own (no Save button). A value saves on
// Enter and keeps its field, Remove takes out only its own entry (the row that took its place keeps its value), and
// the rows follow changes made elsewhere.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store } = await loadUi(router);
await store.loadCheats();
globalThis.requestAnimationFrame = () => {};
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { fetchConfig, saveConfigPart } = await importRepo("src/ui/services/api.js");
const { StartupCheats } = await importRepo("src/ui/components/config/StartupCheats.js");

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

const PARAM = "w7 sushitools knowledge";
const open = async (cheats) => {
    await saveConfigPart(() => ({ startupCheats: cheats }));
    const config = van.state(await fetchConfig());
    const { content } = StartupCheats(config);
    const holder = van.tags.div(content);
    const rows = () => byClass(holder, "settings-row");
    await until(() => rows().length === cheats.length, "the rows");
    return { config, rows };
};
const inputOf = (row) => elements(row).find((node) => node.nodeName === "input");
const controlsOf = (row) => byClass(row, "account-row__controls")[0];
const fileList = async () => (await fetchConfig()).startupCheats;

test("a value saves on Enter, on its own, and keeps its field", async () => {
    assert.ok(
        store.data.cheats.some((c) => c.value === PARAM && c.needsParam),
        `${PARAM} takes a value`
    );
    const { rows } = await open(["godlike", `${PARAM} 3 500`, "godlike reach"]);
    const field = inputOf(rows()[1]);
    assert.equal(field.attributes.value ?? field.value, "3 500");
    field.value = "4 600";
    field.listeners.input({ target: field });
    controlsOf(rows()[1]).listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
    const state = () => String(byClass(rows()[1], "save-state")[0].attributes.class);
    await until(() => state().includes("save-state--success"), "the value to save");
    assert.deepEqual(await fileList(), ["godlike", `${PARAM} 4 600`, "godlike reach"]);
    assert.equal(inputOf(rows()[1]), field, "the field is kept");
});

test("Remove takes out its own entry only, and the next row keeps its value", async () => {
    const { rows, config } = await open(["godlike reach", `${PARAM} 1 2`]);
    const kept = rows()[1];
    const remove = byClass(rows()[0], "settings-row__reset")[0];
    // The first press asks in place; the second takes it out.
    await remove.listeners.click({ detail: 1, currentTarget: remove });
    assert.equal(rows().length, 2, "one press removes nothing");
    await remove.listeners.click({ detail: 1, currentTarget: remove });
    await until(() => rows().length === 1, "the removed row to go");
    assert.deepEqual(await fileList(), [`${PARAM} 1 2`]);
    assert.equal(rows()[0], kept, "the other row is kept");
    assert.deepEqual(config.val.startupCheats, [`${PARAM} 1 2`]);
});

test("rows follow a change made elsewhere", async () => {
    const { rows, config } = await open(["godlike", `${PARAM} 1 2`]);
    const field = inputOf(rows()[1]);
    config.val = { ...config.val, startupCheats: ["godlike", `${PARAM} 7 8`, "godlike reach"] };
    await until(() => rows().length === 3, "the added row");
    assert.equal(inputOf(rows()[1]), field, "the value row is kept");
    await until(() => (field.attributes.value ?? field.value) === "7 8", "the new value to show");
});

// Two entries can be the same action: a row changes and removes its own place, never the first match.
test("of two same entries, a row edits and removes only its own", async () => {
    const { rows } = await open([`${PARAM} 1 2`, `${PARAM} 1 2`]);
    const second = rows()[1];
    const field = inputOf(second);
    field.value = "3 4";
    field.listeners.input({ target: field });
    controlsOf(second).listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
    await until(() => String(byClass(second, "save-state")[0].attributes.class).includes("success"), "the save");
    assert.deepEqual(await fileList(), [`${PARAM} 1 2`, `${PARAM} 3 4`]);

    await saveConfigPart(() => ({ startupCheats: [`${PARAM} 1 2`, `${PARAM} 1 2`] }));
    const again = await open([`${PARAM} 1 2`, `${PARAM} 1 2`]);
    const remove = byClass(again.rows()[1], "settings-row__reset")[0];
    await remove.listeners.click({ detail: 1, currentTarget: remove });
    await remove.listeners.click({ detail: 1, currentTarget: remove });
    await until(() => again.rows().length === 1, "the second row to go");
    assert.deepEqual(await fileList(), [`${PARAM} 1 2`], "the first stays");
});

// #333: another writer took out the first of two same entries while this row's Remove waited its turn.
test("of two same entries, a Remove whose list changed meanwhile is refused and shows the list as it is", async () => {
    const { rows } = await open(["godlike", "godlike", "godlike reach"]);
    const first = rows()[0];
    const remove = byClass(first, "settings-row__reset")[0];
    await remove.listeners.click({ detail: 1, currentTarget: remove });
    const other = saveConfigPart(() => ({ startupCheats: ["godlike", "godlike reach"] }));
    await remove.listeners.click({ detail: 1, currentTarget: remove });
    await other;
    const state = () => String(byClass(first, "save-state")[0].attributes.class);
    await until(() => state().includes("save-state--error"), "the Remove to be refused");
    assert.deepEqual(await fileList(), ["godlike", "godlike reach"], "the other godlike stays");
    await until(() => rows().length === 2, "the rows to show the list as it is now");
});

// A second Remove confirmed on the same row while the first saves would take out the twin that took its place.
for (const twins of [
    ["godlike", "godlike"],
    [`${PARAM} 1 2`, `${PARAM} 3 4`],
]) {
    test(`a Remove confirmed again while the row's first one saves is refused (${twins[1]})`, async () => {
        const { rows } = await open(twins);
        const first = rows()[0];
        const remove = byClass(first, "settings-row__reset")[0];
        for (let i = 0; i < 4; i++) remove.listeners.click({ detail: 1, currentTarget: remove });
        const state = () => String(byClass(first, "save-state")[0].attributes.class);
        await until(() => state().includes("save-state--error"), "the second Remove to be refused");
        assert.deepEqual(await fileList(), [twins[1]], "the twin stays");
    });
}

test("a value saved while another row's save runs still saves: the page's own save isn't a change elsewhere", async () => {
    const { rows } = await open([`${PARAM} 1 2`, `${PARAM} 1 2`]);
    const enter = (row, value) => {
        const field = inputOf(row);
        field.value = value;
        field.listeners.input({ target: field });
        controlsOf(row).listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
    };
    const [first, second] = rows();
    enter(first, "3 4");
    enter(second, "5 6");
    const saved = (row) => String(byClass(row, "save-state")[0].attributes.class).includes("save-state--success");
    await until(() => saved(first) && saved(second), "both values to save");
    assert.deepEqual(await fileList(), [`${PARAM} 3 4`, `${PARAM} 5 6`]);
});

test("an entry that isn't a command shows as written, and Remove takes it", async () => {
    const { rows } = await open([5, { odd: true }, "godlike reach"]);
    for (const left of [2, 1]) {
        const remove = byClass(rows()[0], "settings-row__reset")[0];
        await remove.listeners.click({ detail: 1, currentTarget: remove });
        await remove.listeners.click({ detail: 1, currentTarget: remove });
        await until(() => rows().length === left, "the odd entry to go");
    }
    assert.deepEqual(await fileList(), ["godlike reach"]);
});
