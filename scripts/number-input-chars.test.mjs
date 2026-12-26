// A field tells its style how long its shown text is (--chars), so the − can stand close before the number and a tile's
// number and its cap ("40 / 600") in the middle as one unit. It follows the value, in both the plain and the formatted field.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
await loadUi(router);

const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { NumberInput, CappedValue } = await importRepo("src/ui/components/NumberInput.js");

// VanJS draws a changed state in a microtask; this waits for it.
const drawn = () => new Promise((resolve) => setImmediate(resolve));
const chars = (wrapper) => {
    const style = String(wrapper.attributes.style ?? wrapper.style ?? "");
    return Number(style.match(/--chars:\s*(\d+)/)?.[1]);
};

test("a plain field's --chars follows its value", async () => {
    const value = van.state("40");
    const field = NumberInput({ value, cap: 600 });
    await drawn();
    assert.equal(chars(field), 2);
    value.val = "1234";
    await drawn();
    assert.equal(chars(field), 4);
    value.val = "";
    await drawn();
    assert.equal(chars(field), 1, "an empty field still keeps room for one digit");
});

test("a formatted field counts the text it shows, not the number behind it", async () => {
    const value = van.state("1030");
    const field = NumberInput({
        value,
        cap: 5000,
        formatter: (raw) => (Number(raw) >= 1000 ? `${(Number(raw) / 1000).toFixed(2)}K` : String(raw)),
        parser: (text) => text,
    });
    await drawn();
    assert.equal(chars(field), 5, '"1.03K" is five characters');
    value.val = "7";
    await drawn();
    assert.equal(chars(field), 1);
});

test("both kinds of field say how long their text is, so a narrow one keeps − and + up to six signs", async () => {
    const signs = (wrapper) => String(wrapper.attributes["data-signs"] ?? wrapper.dataset?.signs);
    for (const more of [{}, { formatter: String, parser: (text) => text }]) {
        const value = van.state("0");
        const field = NumberInput({ value, ...more });
        for (const [shown, says] of [
            ["0", "few"],
            ["7500", "few"],
            ["999999", "some"],
            ["1234567", "many"],
            ["2147483647", "most"],
        ]) {
            value.val = shown;
            await drawn();
            assert.equal(signs(field), says, `${shown}, ${more.formatter ? "formatted" : "plain"}`);
        }
    }
});

test("a read-only number says when it has no cap, so its cap's room stays free", () => {
    const classes = (cap) => String(CappedValue({ value: 5, cap }).attributes.class);
    assert.ok(classes(null).includes("capped-value--no-cap"));
    assert.ok(!classes(10).includes("capped-value--no-cap"));
});

// Live test of the new pages: a whole-number field dropped the point of "1.2M" as it was typed, so 12M was saved, 2.5
// was 25, and "abc" was no number at all.
test("what is typed key by key is never another number: short forms are read whole, a fraction rounds, words stay", async () => {
    const left = async (mode, keys, leave = "blur") => {
        const value = van.state("7");
        const field = NumberInput({ value, mode, onIncrement: () => (value.val = String(Number(value.val) + 1)) });
        const [, input, raise] = field.childNodes.filter((node) => /^(input|button)$/i.test(node.nodeName));
        input.value = "";
        for (const key of keys) {
            input.value += key;
            input.listeners.input({ target: input });
        }
        if (!keys) input.listeners.input({ target: input });
        if (leave === "+") raise.listeners.click({});
        else input.listeners[leave]({ key: "Enter", target: input });
        await drawn();
        return value.val;
    };
    const each = (mode) =>
        Promise.all(["1.2M", "8.44Q", "2.5", "12,345", "1,5", "abc", "", "-3"].map((keys) => left(mode, keys)));
    assert.deepEqual(await each("int"), ["1200000", "8440000000000000", "3", "12345", "1,5", "abc", "", "-3"]);
    assert.deepEqual(await each("float"), ["1200000", "8440000000000000", "2.5", "12345", "1,5", "abc", "", "-3"]);
    assert.equal(await left("any", "8.44Q"), "8.44Q", "its page checks the text itself");
    assert.equal(await left("int", "8.44Q", "keydown"), "8440000000000000", "Enter, before the row saves");
    assert.equal(await left("int", "2.5", "+"), "4", "+ goes on from the number typed");
});
