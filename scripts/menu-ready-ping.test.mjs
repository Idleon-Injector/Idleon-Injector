// The menu in the game's frame answers the game page's ping with its ready message (#337), so the game page puts away
// its stand-in Close after every load of the frame, not only the first.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
await loadUi(router);
const root = globalThis.document.createElement("html");
root.classList.add("in-overlay");
globalThis.document.documentElement = root;
globalThis.document.querySelector = () => null;
const posted = [];
const parent = { postMessage: (data) => posted.push(data) };
const listeners = {};
Object.assign(globalThis.window, {
    parent,
    addEventListener: (type, listener) => (listeners[type] ??= []).push(listener),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
});
const message = (event) => (listeners.message ?? []).forEach((listener) => listener(event));

test("the menu says it started, and says it again when the game page asks", async (t) => {
    // Its heartbeat and update checks run on timers that would keep the test from ending.
    t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
    const { App } = await importRepo("src/ui/components/App.js");
    App();
    assert.deepEqual(posted, ["idleon-injector:ready"]);
    message({ source: parent, data: "idleon-injector:ping" });
    assert.deepEqual(posted, ["idleon-injector:ready", "idleon-injector:ready"]);
    // Another window's ping, or another message, gets no answer.
    message({ source: {}, data: "idleon-injector:ping" });
    message({ source: parent, data: "something else" });
    assert.equal(posted.length, 2);
});
