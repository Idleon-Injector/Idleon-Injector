// Settings saves each setting on its own, to config.custom.js and the running game, and says so on the page: no Apply
// or Save settings bar. A formula's pick saves at once; the save sends only that setting, never the read's gameRead
// (#112).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store } = await loadUi(router);
globalThis.requestAnimationFrame = () => {};

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};

async function until(check, what) {
    for (let i = 0; i < 300; i++) {
        if (check()) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`timed out waiting for ${what}`);
}

const { VIEWS } = await importRepo("src/ui/state/constants.js");
const { Config } = await importRepo("src/ui/components/views/Config.js");
store.app.activeTab = VIEWS.CONFIG.id;
const root = Config();
const row = (key) => elements(root).find((n) => n.attributes?.["data-config-key"] === key);
await until(() => row("cheatConfig.w4.fasteggs"), "the settings");

test("Settings says a change saves to the file and the running game, and has no Apply or Save", () => {
    assert.match(text(root), /A change saves to your config file and the running game\./);
    const words = elements(root)
        .filter((n) => n.nodeName === "button")
        .map((n) => text(n).trim());
    assert.ok(!words.includes("Apply") && !words.includes("Save settings"), "no Apply or Save settings");
});

test("a formula's pick saves that setting alone, without the read's gameRead", async () => {
    const realFetch = globalThis.fetch;
    const sent = [];
    globalThis.fetch = (url, options) => {
        if (/\/config\/(save|update)/.test(String(url))) sent.push(JSON.parse(options.body));
        return realFetch(url, options);
    };
    try {
        const times = elements(row("cheatConfig.w4.fasteggs")).find(
            (n) => n.attributes?.role === "radio" && text(n) === "×"
        );
        times.listeners.click({ target: times });
        await until(() => sent.length === 1, "the save");
    } finally {
        globalThis.fetch = realFetch;
    }
    assert.deepEqual(sent[0], { cheatConfig: { w4: { fasteggs: "(t) => t * 4" } } }, "÷ 4 became × 4, alone");
    assert.equal("gameRead" in sent[0], false);
});
