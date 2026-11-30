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

// Hold the next file save until release(), so a test can act while a setting saves.
const realSave = router.routes.POST.get("/api/config/save");
let gate = null;
let arrived = 0;
router.routes.POST.set("/api/config/save", async (req, res) => {
    arrived++;
    if (gate) await gate;
    return realSave(req, res);
});
const hold = () => {
    let release;
    gate = new Promise((resolve) => (release = resolve));
    return () => {
        gate = null;
        release();
    };
};
const { fetchConfig } = await importRepo("src/ui/services/api.js");
const radio = (key, label) => elements(row(key)).find((n) => n.attributes?.role === "radio" && text(n) === label);

test("a word picked back while the first pick saves is saved last", async () => {
    const before = arrived;
    const release = hold();
    radio("injectorConfig.logLevel", "Debug").listeners.click({});
    await until(() => arrived > before, "the first save to arrive");
    radio("injectorConfig.logLevel", "Info").listeners.click({});
    release();
    await until(() => arrived > before + 1, "the second pick to save");
    for (let i = 0; i < 100 && (await fetchConfig()).injectorConfig.logLevel !== "info"; i++)
        await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal((await fetchConfig()).injectorConfig.logLevel, "info");
});

test("a value typed while Reset waits its turn stays in the field", async () => {
    const key = "cheatConfig.w4.fasteggs";
    const field = () => elements(row(key)).find((n) => n.nodeName === "input");
    const controls = elements(row(key)).find((n) => String(n.attributes.class).includes("account-row__controls"));
    const type = (value) => {
        const input = field();
        input.value = value;
        input.listeners.input({ target: input });
        delete input.value;
    };
    const before = arrived;
    const release = hold();
    type("5");
    controls.listeners.keydown({ key: "Enter", target: field(), preventDefault() {} });
    await until(() => arrived > before, "the typed value's save");
    const reset = elements(row(key)).find((n) => String(n.attributes.class).includes("settings-row__reset"));
    reset.listeners.click({});
    type("6");
    release();
    await until(() => arrived > before + 1, "Reset's save");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(field().attributes.value, "6", "the newer typing is kept");
});

// Found live on 2026-11-30: leaving a switch after flipping it saved its text draft, so the game got "false" (words,
// which read as on) instead of false.
test("leaving a switch after a flip saves nothing more, and the setting stays a boolean", async () => {
    const key = "cheatConfig.steamachieve";
    const box = elements(row(key)).find((n) => n.nodeName === "input");
    const controls = elements(row(key)).find((n) => String(n.attributes.class).includes("account-row__controls"));
    const before = arrived;
    box.listeners.change({ target: { checked: false } });
    await until(() => arrived > before, "the flip to save");
    await new Promise((resolve) => setTimeout(resolve, 50));
    controls.listeners.focusout({ target: box, relatedTarget: null, currentTarget: controls });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(arrived, before + 1, "leaving it saves nothing");
    assert.equal((await fetchConfig()).cheatConfig.steamachieve, false);
});
