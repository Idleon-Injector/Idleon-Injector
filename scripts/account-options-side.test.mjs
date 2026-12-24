// Account Options' picked slot beside the list (#735): its field keeps its draft and its focus when the window crosses
// the width where it moves, Escape leads back to its line, a guess the search opened stays, and a save nobody heard back
// from doesn't say it failed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { importRepo, loadUi, turns, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
const { store } = await loadUi(router);
const ola = game.gga.OptionsListAccount;
const SCHEMA = JSON.parse(readFileSync(new URL("../src/ui/config/optionsAccountSchema.json", import.meta.url), "utf8"));
store.data.accountSchema = SCHEMA;
const { AccountOptionsTab, pickedSlot } = await importRepo("src/ui/components/views/account/AccountOptionsTab.js");
const { beside } = await importRepo("src/ui/components/views/detailSide.js");

const nodes = (node) => (node?.nodeType === 1 ? [node, ...[...node.childNodes].flatMap(nodes)] : []);
const text = (node) =>
    typeof node === "string" ? node : (node?.data ?? [...(node?.childNodes ?? [])].map(text).join(""));
const byClass = (root, name) => nodes(root).filter((node) => String(node.attributes.class).split(" ").includes(name));
const pause = () => new Promise((resolve) => setTimeout(resolve, 5)).then(turns);

const open = async () => {
    pickedSlot.val = null;
    const root = AccountOptionsTab();
    const rowOf = (index) => nodes(root).find((node) => node.attributes["data-index"] === index);
    await until(() => rowOf(5), "the slots to be listed");
    const opener = (index) => byClass(rowOf(index), "option-row__head")[0];
    // A line's own words; under it stands its detail in a small window.
    const line = (index) => text(byClass(opener(index), "option-row__value")[0]);
    const detail = (index) => nodes(root).find((node) => node.attributes.id === `account-option-${index}`);
    const press = async (index) => {
        opener(index).listeners.click({});
        await until(() => byClass(detail(index), "option-item")[0], `slot ${index} to open`);
    };
    const field = (index) => nodes(detail(index)).find((node) => node.nodeName === "input");
    const wrapper = (index) => byClass(detail(index), "option-input-wrapper")[0];
    const type = (index, value) => {
        const input = field(index);
        // What the page puts in the field is what it says, as in a browser.
        if (!Object.hasOwn(input, "value"))
            Object.defineProperty(input, "value", {
                get: () => input.attributes.value,
                set(next) {
                    input.attributes.value = next;
                },
            });
        input.tagName = "INPUT";
        input.focus();
        wrapper(index).listeners.focusin({ target: input });
        input.value = value;
        input.listeners.input({ target: input });
    };
    // A key in the field: the side hears it on its way in (its listener comes after its onkeydown), then the row, then
    // the side's onkeydown.
    const key = async (index, name) => {
        const event = { key: name, target: field(index), preventDefault() {}, stopPropagation() {} };
        const side = byClass(root, "history-side")[0];
        const [out, ...onTheWayIn] = side.handlers.keydown;
        onTheWayIn.forEach((each) => each(event));
        wrapper(index).listeners.keydown(event);
        out(event);
        await pause();
    };
    return { root, rowOf, opener, line, detail, press, field, wrapper, type, key };
};

test("a slot's line says its number and name to the page's search, as the menu's search asks for them", async () => {
    const { rowOf } = await open();
    const words = rowOf(3).attributes["data-search"];
    assert.ok(words.startsWith(`#3 ${SCHEMA[3].name}`), words);
});

test("a half-typed value stays a draft, with its focus, when the window crosses 1280 px", async () => {
    beside.val = true;
    const was = ola[5];
    try {
        const { press, field, wrapper, type, detail, rowOf } = await open();
        await press(5);
        type(5, "12345");
        // Chromium says the focus left (focusout, blur) while a field is moved to another place on the page.
        const moved = detail(5);
        const input = field(5);
        const { remove } = moved;
        moved.remove = function () {
            if (globalThis.document.activeElement === input) {
                input.blur();
                for (const type of ["focusout", "blur"]) {
                    let stopped = false;
                    const event = {
                        target: input,
                        currentTarget: wrapper(5),
                        relatedTarget: null,
                        stopPropagation() {},
                        stopImmediatePropagation: () => (stopped = true),
                    };
                    for (const each of moved.handlers[type] ?? []) each(event);
                    if (!stopped && type === "focusout") wrapper(5).listeners.focusout(event);
                }
            }
            remove.call(this);
        };
        for (const [wide, home] of [
            [false, () => rowOf(5)],
            [true, () => moved.parentNode],
        ]) {
            beside.val = wide;
            await until(() => moved.parentNode === home() && globalThis.document.activeElement === input, "the move");
            await pause();
            assert.equal(ola[5], was, "nothing was saved");
            assert.equal(input.value, "12345", "the draft is still there");
        }
        assert.ok(String(moved.parentNode.attributes.class).includes("history-side"));
        // Leaving the field still saves.
        wrapper(5).listeners.focusout({ target: input, currentTarget: wrapper(5), relatedTarget: null });
        await until(() => ola[5] === 12345, "the save on leaving");
    } finally {
        ola[5] = was;
        beside.val = false;
    }
});

test("Escape takes a draft back first, and from a field without one goes to the slot's line", async () => {
    beside.val = true;
    const was = ola[5];
    try {
        const { press, type, key, field, opener } = await open();
        opener(5).parentNode.querySelector = () => opener(5);
        await press(5);
        type(5, "777");
        await pause();
        await key(5, "Escape");
        assert.ok(globalThis.document.activeElement === field(5), "the first one only takes the draft back");
        assert.equal(Number(field(5).value), was);
        await key(5, "Escape");
        assert.ok(globalThis.document.activeElement === opener(5), "the second one leaves");
        assert.equal(ola[5], was);
    } finally {
        beside.val = false;
    }
});

test("with Hide AI guesses on, a guess the menu's search opened stays when another line is pressed or it is closed", async () => {
    const guess = Object.keys(SCHEMA)
        .map(Number)
        .find((index) => SCHEMA[index].AI && index < ola.length);
    const { root, rowOf, press, opener } = await open();
    const hide = nodes(root).find((node) => node.nodeName === "input" && node.attributes.type === "checkbox");
    hide.listeners.change({ target: { checked: true } });
    await until(() => !rowOf(guess), "the guesses to go");
    pickedSlot.val = guess;
    await until(() => rowOf(guess), "the guess the search opened");
    opener(guess).listeners.click({}); // closes it, under its line
    await pause();
    assert.ok(rowOf(guess), "closed, it stays");
    await press(3);
    await pause();
    assert.ok(rowOf(guess), "it stays when another line is pressed");
    hide.listeners.change({ target: { checked: false } });
    hide.listeners.change({ target: { checked: true } });
    await until(() => !rowOf(guess), "the switch to hide it again");
    hide.listeners.change({ target: { checked: false } });
    await pause();
});

test("a value left behind says it may have saved when nobody knows, and says it aloud; a refused one wasn't saved", async () => {
    const was = [ola[5], ola[8]];
    const { root, press, type, key, line } = await open();
    const aloud = () =>
        nodes(root)
            .filter((node) => node.attributes.role === "status" && byClass(root, "sr-only").includes(node))
            .map(text)
            .join("");
    const realFetch = globalThis.fetch;
    try {
        await press(8);
        // The write reaches the game; its answer and the reads after it are lost.
        let lost = false;
        globalThis.fetch = async (url, options) => {
            if (lost) throw new TypeError("Failed to fetch");
            if (!/write/.test(String(url))) return realFetch(url, options);
            lost = true;
            await realFetch(url, options);
            throw new TypeError("Failed to fetch");
        };
        type(8, "555");
        await key(8, "Enter");
        await press(3);
        await until(() => line(8) === "May have saved", "the line of a save nobody knows about");
        assert.equal(ola[8], 555);
        assert.ok(aloud().includes(`${SCHEMA[8].name}: May have saved`), aloud());

        globalThis.fetch = realFetch;
        await press(5);
        type(5, "word");
        await key(5, "Enter");
        await press(3);
        await until(() => line(5) === "Not saved", "the line of a value that can't be one");
        assert.equal(ola[5], was[0]);
    } finally {
        globalThis.fetch = realFetch;
        [ola[5], ola[8]] = was;
    }
});

test("an undo nobody heard back from may be undone; one the game refused is not", async () => {
    const { notSaved } = await importRepo("src/ui/components/views/account/components/PressPage.js");
    assert.equal(notSaved("No answer from the game. It may be undone.", "Not undone"), "May be undone");
    assert.equal(notSaved("The game has another value now.", "Not undone"), "Not undone");
});
