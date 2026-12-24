// What the pages of levels put on a press page (PressParts.js): why a save failed stays with its thing until something
// else saved it, tiles are made again only for other things, and Set all asks before it lowers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { usePress } = await importRepo("src/ui/components/views/account/components/PressPage.js");
const { PressLevel, PressRest, SetAllLevels, useFailures, useTiles } = await importRepo(
    "src/ui/components/views/account/components/PressParts.js"
);

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node) => (node?.nodeType === 1 ? [node, ...node.childNodes.flatMap(elements)] : []);
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));

test("a tile says what failed of any of its numbers, until the player reads again", () => {
    const failures = useFailures();
    assert.equal(failures.on(1), "");
    failures.of(1, "flair").val = "game kept old value";
    assert.deepEqual([failures.on(1), failures.on(11), failures.on(2)], ["Not saved", "", ""]);
    failures.clear();
    assert.equal(failures.on(1), "");
});

test("the same things keep their tiles across a read; others close the pressed one that is gone", () => {
    const press = usePress();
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
    const rest = PressRest({
        press: usePress(),
        things: () => lines,
        word: () => "thing",
        artOf: () => "",
        where: () => "none at max",
        tools: (ask) => [
            (control = SetAllLevels({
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
    await until(() => /Lower 1 thing to 3\?/.test(text(rest)), "the question");
    assert.deepEqual(written, []);
    assert.equal(byClass(rest, "press-values__where")[0].attributes.hidden, true, "it stands where the count was");
});
