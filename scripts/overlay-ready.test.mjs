// The in-game overlay's stand-in Close (#337): it shows until the menu in the frame says it has started. A frame that
// loads again (the menu reloaded) has to say so again: a page that failed to load (the injector is down) never does,
// so the stand-in Close comes back instead of leaving the player behind the overlay.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";

const READY = "idleon-injector:ready";

/** A bare element: what overlay.js uses of one. */
const element = (name) => ({
    nodeName: name,
    attributes: {},
    children: [],
    listeners: {},
    classes: new Set(),
    get classList() {
        return {
            add: (c) => this.classes.add(c),
            remove: (c) => this.classes.delete(c),
            toggle: (c, on) => (on ? this.classes.add(c) : this.classes.delete(c)),
            contains: (c) => this.classes.has(c),
        };
    },
    setAttribute(key, value) {
        this.attributes[key] = String(value);
    },
    hasAttribute(key) {
        return key in this.attributes || (key === "src" && this.src !== undefined);
    },
    append(...nodes) {
        this.children.push(...nodes);
    },
    appendChild(node) {
        this.children.push(node);
    },
    addEventListener(type, listener) {
        this.listeners[type] = listener;
    },
    remove() {},
    focus() {},
    blur() {},
    style: { setProperty() {}, removeProperty() {} },
});

const html = element("html");
globalThis.document = {
    documentElement: html,
    head: element("head"),
    body: element("body"),
    createElement: (name) => {
        const node = element(name);
        // The frame's window: what the game page posts to it.
        if (name === "iframe")
            node.contentWindow = { posted: [], postMessage: (data) => node.contentWindow.posted.push(data) };
        return node;
    },
};

const { setWebPort } = await importRepo("src/cheats/core/state.js");
const { injectWebUI, onMenuMessage } = await importRepo("src/cheats/ui/overlay.js");
setWebPort(8080, "key");
injectWebUI();
const container = globalThis.document.body.children[0];
const find = (node, wanted) => (wanted(node) ? node : node.children.map((child) => find(child, wanted)).find(Boolean));
const frame = find(container, (node) => node.nodeName === "iframe");
const ready = () => container.classes.has("is-ready");
// The menu's page in the frame: a started one answers the game page's ping with its ready message; a failed one doesn't.
const menu = (started) => {
    for (const data of frame.contentWindow.posted.splice(0))
        if (started && data !== READY) onMenuMessage({ source: frame.contentWindow, data: READY });
};

test("where the strip can't be drawn, the plain button still opens the menu", () => {
    const button = find(container, (node) => node.id === "cheat-ui-toggle" && node.className === "cheat-plain");
    assert.equal(button.innerHTML, "Cheats");
    button.onclick();
    assert.equal(container.classes.has("is-open"), true);
    assert.equal(frame.src, "http://localhost:8080");
});

test("the stand-in Close hides once the menu has started, and comes back when a reload of the frame fails", () => {
    frame.listeners.load?.();
    onMenuMessage({ source: frame.contentWindow, data: READY }); // the menu says it started
    menu(true);
    assert.equal(ready(), true, "the menu's own Close is there");

    // The frame loads again while the injector is down: the error page says nothing.
    frame.listeners.load?.();
    menu(false);
    assert.equal(ready(), false, "the stand-in Close shows again");

    // Loaded again with the injector back: the menu answers the ping.
    frame.listeners.load?.();
    menu(true);
    assert.equal(ready(), true);
});

test("a ready message from the menu before the frame's load still counts", () => {
    frame.listeners.load?.();
    menu(false);
    onMenuMessage({ source: frame.contentWindow, data: READY }); // the menu started, then the frame's load fired
    frame.listeners.load?.();
    menu(true);
    assert.equal(ready(), true);
});

test("a message from another window doesn't hide the stand-in Close", () => {
    frame.listeners.load?.();
    menu(false);
    onMenuMessage({ source: {}, data: READY });
    assert.equal(ready(), false);
});
