// Advanced › DevTools: a new Chrome refuses to be framed, so the page opens it in a globalThis.window of its own (live test of the
// new pages, 2026-12-26: a broken frame).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
await loadUi(router);
const { DevTools } = await importRepo("src/ui/components/views/DevTools.js");

globalThis.window.location ??= { port: "8080" };
globalThis.window.parent ??= globalThis.window;

const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const text = (node) => (typeof node === "string" ? node : (node.data ?? (node.childNodes ?? []).map(text).join("")));

test("DevTools opens in its own globalThis.window on a press, never in a frame, and says why when it can't", async () => {
    const page = DevTools();
    const all = elements(page);
    assert.ok(!all.some((node) => /^iframe$/i.test(node.nodeName)));
    const buttons = all.filter((node) => /^button$/i.test(node.nodeName) && text(node) !== "More");
    assert.deepEqual(buttons.map(text), ["Open DevTools"]);
    const opened = [];
    globalThis.window.open = (url) => opened.push(url);
    buttons[0].listeners.click({});
    await until(() => opened.length === 1, "the globalThis.window");
    assert.match(opened[0], /devtools/);

    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ error: "no game" }), { status: 500 });
    try {
        buttons[0].listeners.click({});
        await until(() => /Couldn't open DevTools: ./.test(text(page)), "the reason");
        assert.equal(opened.length, 1);
    } finally {
        globalThis.fetch = realFetch;
    }
});
