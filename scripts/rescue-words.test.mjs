// What the player reads while the crash rescue works (core/rescueWords.js): the right lines, "saved" only when told so, no
// way for a press or a key to change anything, and gone without a trace.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadGame } from "./known-bugs/index.mjs";

const element = (name) => ({
    name,
    children: [],
    attributes: {},
    listeners: {},
    style: {},
    textContent: "",
    append(...nodes) {
        for (const node of nodes) node.bar = this;
        this.children.push(...nodes);
    },
    setAttribute(key, value) {
        this.attributes[key] = value;
    },
    addEventListener(type, listener) {
        this.listeners[type] = listener;
    },
});
const bar = { offsetHeight: 32 };
let steam = false;
const document = (globalThis.document = {
    head: element("head"),
    body: element("body"),
    createElement: element,
    getElementById: (id) => (steam && id === "menuBar" ? bar : null),
});

const { context, gga } = await loadGame({ setupDone: false });
const { engine } = context["com.stencyl.Engine"];
engine.scene = { name: "PlayerSwap" };
const { setup } = await importRepo("src/cheats/core/setup.js");
const { prepareRescue, rescueWords } = await importRepo("src/cheats/core/rescueWords.js");

const message = () => document.body.children.find((node) => node.id === "cheat-rescue");
const inside = (name, node = message()) =>
    node.name === name ? [node] : node.children.flatMap((child) => inside(name, child));
const read = (t) => {
    t.mock.timers.tick(50);
    if (message().hidden) return null;
    return [...inside("strong"), ...inside("p")].map((node) => node.textContent);
};
/** The three parts of the bar: "is-done", "is-now" or "" each; null without the bar. */
const steps = () => (inside("i")[0].bar.hidden ? null : inside("i").map((step) => step.className));

test("nothing is put on the page before there is something to say", async () => {
    assert.equal(rescueWords(""), false);
    assert.equal(rescueWords("restarted"), false, "the game isn't up yet");
    await setup.call(context);
    assert.equal(rescueWords("restarted"), false, "still loading");
    assert.equal(message(), undefined);
});

test("each step has its lines, and at character select nothing is said to be saving", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const shown = (state) => [rescueWords(state), ...read(t)];
    const stay = "Don't close the game";
    assert.deepEqual(shown("saving"), [true, stay, "Something broke. Saving your progress…"]);
    assert.equal(inside("strong")[0].bar.attributes.role, "status");
    assert.deepEqual(steps(), ["is-now", "", ""]);
    assert.equal(inside("img").length, 0, "no picture in this game: the words stand alone");
    assert.deepEqual(shown("saved"), [true, stay, "Saved. It restarts by itself in a moment."]);
    assert.deepEqual(steps(), ["is-done", "is-now", ""]);
    assert.match(shown("internet")[2], /^No internet\. /);
    assert.match(shown("later")[2], /^It can't save yet\. /);
    assert.deepEqual(shown("stopped"), [true, "Please restart the game", "Close it and start the injector again."]);
    assert.equal(steps(), null);
    engine.scene = { name: "PlayerSelect" };
    assert.deepEqual(shown("saving"), [true, stay, "Something broke. It restarts by itself in a moment."]);
    assert.equal(document.body.children.length, 1, "one message, not six");
});

test("a press stops at the message and leaves the keys with the game; keys aren't listened to", () => {
    const { listeners } = message();
    for (const press of ["pointerdown", "mousedown", "touchstart", "wheel", "contextmenu"]) {
        let kept = false;
        listeners[press]({ preventDefault: () => (kept = true) });
        assert.equal(kept, true, press);
    }
    assert.deepEqual(
        Object.keys(listeners).filter((type) => type.startsWith("key")),
        []
    );
});

test("it leaves the Steam game's bar free", () => {
    assert.equal(message().style.top, "0px");
    steam = true;
    rescueWords("saving");
    assert.equal(message().style.top, "32px");
    steam = false;
});

test("a false alarm goes away; the word about a crash goes by itself and lets presses through", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    rescueWords("saving");
    rescueWords("");
    assert.equal(read(t), null);
    gga.PixelHelperActor = [0];
    assert.equal(rescueWords("restarted"), true);
    assert.deepEqual(read(t), ["The game crashed and was restarted.", ""]);
    assert.equal(message().className, "is-note");
    assert.equal(steps(), null);
    t.mock.timers.tick(7000);
    assert.equal(read(t), null);
});

test("the font is loaded once, from bytes that came with the page, when the browser has a moment", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const fonts = [];
    document.fonts = { add: (font) => fonts.push(font) };
    globalThis.FontFace = class {
        constructor(name, bytes) {
            Object.assign(this, { name, bytes });
        }
        load = async () => this;
    };
    const idle = [];
    globalThis.requestIdleCallback = (run) => idle.push(run);
    prepareRescue(btoa("wOF2"));
    assert.equal(idle.length, 0, "not during the start");
    t.mock.timers.tick(5000);
    for (const run of [...idle, ...idle]) run();
    await Promise.resolve();
    assert.deepEqual(
        fonts.map((font) => String.fromCharCode(...font.bytes)),
        ["wOF2"]
    );
});
