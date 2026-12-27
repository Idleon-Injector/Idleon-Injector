// The wheel or a finger on what stands over a list (standingHeads.js) scrolls that list, on a phone too: for the browser
// those names aren't among the rows, so PageFrame.js passes both on.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
await loadUi(router);
const listeners = {};
globalThis.document.addEventListener = (type, listener) => (listeners[type] ??= new Set()).add(listener);
globalThis.document.removeEventListener = (type, listener) => listeners[type].delete(listener);
// A narrow window; without motion a glide is one step.
globalThis.window.matchMedia = (query) => ({
    matches: query.includes("reduced-motion"),
    addEventListener() {},
});
globalThis.getComputedStyle = ({ overflowY = "visible" }) => ({ overflowY });
const { scrollFromAnywhere } = await importRepo("src/ui/components/PageFrame.js");
scrollFromAnywhere();
const send = (type, event) => [...(listeners[type] ?? [])].forEach((listener) => listener({ type, ...event }));

const node = (kind, parentElement, more = {}) => ({
    parentElement,
    closest(selector) {
        return kind === selector ? this : (parentElement?.closest(selector) ?? null);
    },
    ...more,
});
const viewport = node(".viewport", null);
const page = node("page", viewport, { overflowY: "auto", scrollHeight: 900, clientHeight: 900, scrollTop: 0 });
const list = node(".tabbed-list__body", page, { overflowY: "auto", scrollHeight: 3000, clientHeight: 500 });
const label = node("label", node("[data-stands]", list));
const row = node("row", list);
beforeEach(() => Object.assign(list, { scrollTop: 200 }));

test("the wheel over the names scrolls their list, and over a row it is the browser's", () => {
    send("wheel", { target: label, deltaY: 120, deltaMode: 0 });
    assert.equal(list.scrollTop, 320);
    send("wheel", { target: row, deltaY: 120, deltaMode: 0 });
    assert.equal(list.scrollTop, 320);
});

test("a page around the list that can still scroll takes the wheel first", () => {
    page.scrollHeight = 1000;
    send("wheel", { target: label, deltaY: 120, deltaMode: 0 });
    page.scrollHeight = 900;
    assert.equal(list.scrollTop, 200);
});

const touch = { pointerType: "touch", isPrimary: true, pointerId: 1, target: label };
test("a finger on the names drags the list, and a throw goes on", () => {
    send("pointerdown", { ...touch, clientY: 300, timeStamp: 0 });
    send("pointermove", { ...touch, clientY: 297, timeStamp: 10 });
    assert.equal(list.scrollTop, 200, "a tap that shakes scrolls nothing");
    send("pointermove", { ...touch, clientY: 280, timeStamp: 20 });
    send("pointermove", { ...touch, pointerId: 2, clientY: 0, timeStamp: 25 });
    send("pointermove", { ...touch, clientY: 260, timeStamp: 40 });
    assert.equal(list.scrollTop, 240, "as far as the finger, and only that one");
    send("pointerup", { ...touch, clientY: 260, timeStamp: 45 });
    assert.equal(list.scrollTop, 490, "1 px a ms goes on for a quarter second");
    send("pointermove", { ...touch, clientY: 100, timeStamp: 60 });
    assert.equal(list.scrollTop, 490, "let go of is let go of");
});

test("a mouse, or a finger on a row, is left alone", () => {
    for (const one of [
        { ...touch, pointerType: "mouse" },
        { ...touch, target: row },
    ]) {
        send("pointerdown", { ...one, clientY: 300, timeStamp: 0 });
        send("pointermove", { ...one, clientY: 200, timeStamp: 10 });
        assert.equal(list.scrollTop, 200);
    }
});
