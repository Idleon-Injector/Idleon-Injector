// The right side as a sheet (PressPage.js): it comes up under the pointer and takes the focus, so what opened it must not
// press what lies there (review of #697: a held Enter on "Change all" also pressed All on).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const { router } = await createFakeApi(fakeGameData());
await loadUi(router);
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { PressAll, PressSide, PressTile, usePress } = await importRepo(
    "src/ui/components/views/account/components/PressPage.js"
);
const { div } = van.tags;

test("a sheet's buttons don't hear the press that opened it", async () => {
    const press = usePress();
    press.sheet.val = true;
    const list = div(PressAll(press, "Change all"));
    const side = PressSide({ press, list, name: "Thing", rest: div(), detail: () => div() });
    van.add(globalThis.document.body, list, side);
    const event = (more) => {
        const heard = { stopped: false, prevented: false };
        return Object.assign(heard, {
            isTrusted: true,
            timeStamp: performance.now(),
            target: side,
            preventDefault: () => (heard.prevented = true),
            stopPropagation: () => (heard.stopped = true),
            ...more,
        });
    };
    const click = (more) => {
        const heard = event(more);
        side.listeners.click(heard);
        return heard.prevented && heard.stopped;
    };
    list.childNodes[0].listeners.click({});
    await until(() => click(), "the sheet to be up");
    assert.equal(click({ isTrusted: false }), false, "a press the page makes itself");
    assert.equal(click({ timeStamp: performance.now() + 400 }), false, "a new press");

    const key = (more) => {
        const heard = event(more);
        side.listeners.keydown(heard);
        return heard.prevented;
    };
    assert.equal(key({ key: "Enter", repeat: true }), true, "still held down");
    assert.equal(key({ key: "Enter", repeat: false }), false, "pressed anew");
    press.sheet.val = false;
    await until(() => !click(), "beside the page nothing comes up");
});

test("the cheats have the room of the page's tallest thing before anything is pressed", async () => {
    globalThis.requestAnimationFrame = (run) => setTimeout(run);
    const press = usePress();
    // The one with the most words is the tallest.
    const words = { a: "Ash", b: "Birch with a long story", c: "Cedar" };
    const list = div();
    const talls = { a: 100, b: 300 };
    const side = PressSide({
        press,
        list,
        name: "Thing",
        rest: div(),
        detail: (id) => {
            const node = div(div({ class: "press-head" }));
            Object.defineProperty(node, "tall", { value: talls[id] });
            Object.defineProperty(node.childNodes[0], "head", { value: id === "b" ? 210 : 60 });
            return node;
        },
    });
    const tiles = Object.entries(words).map(([id, name]) => PressTile({ press, id, name, art: () => "" }));
    // The last test here, so these stay. What a browser lays out, on every node: a thing is as tall as it says, and the side stands on no page.
    const every = Object.getPrototypeOf(side);
    Object.defineProperties(every, {
        clientHeight: { configurable: true, get: () => 1000 },
        getClientRects: { configurable: true, value: () => [1] },
        closest: { configurable: true, value: () => null },
        classList: { configurable: true, value: { toggle() {}, remove() {} } },
    });
    const tallOf = (node) => node.head ?? node.childNodes?.[0]?.tall ?? 0;
    Object.defineProperties(every, {
        offsetHeight: {
            configurable: true,
            get() {
                return tallOf(this);
            },
        },
        getBoundingClientRect: {
            configurable: true,
            value() {
                return { height: tallOf(this), bottom: this.foot ?? 0 };
            },
        },
    });
    van.add(list, div(...tiles));
    van.add(globalThis.document.body, list, side);
    press.made.val++;
    const stage = side.childNodes[1]; // after the cross
    let headRoom;
    stage.style.setProperty = (name, value) => name === "--head-room" && (headRoom = value);
    await until(() => stage.style.minHeight === "300px", "the room to be kept", 3000);
    assert.equal(headRoom, "210px", "the fields under the words keep one place too");
    assert.equal(stage.childNodes.length, 1, "what was built to measure is gone");

    // A page whose thing needs more than the usual part: it has all the room the cheats leave, and no more.
    const cheats = side.childNodes[2];
    Object.defineProperties(cheats, { head: { value: 250 }, foot: { value: 250 } });
    van.add(cheats, div());
    talls.b = 700;
    press.made.val++;
    await until(() => stage.style.minHeight === "700px", "the free room to be used", 3000);
    assert.equal(stage.style.maxHeight, "", "nothing scrolls while there is room");
    talls.b = 900;
    press.made.val++;
    await until(() => stage.style.minHeight === "726px", "the room to end over the cheats", 3000);
    press.toggle("a");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(stage.style.minHeight, "726px", "a press doesn't move the cheats");
});
