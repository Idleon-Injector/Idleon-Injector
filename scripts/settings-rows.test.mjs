// Settings lists the settings, not a page's own data: a map a page fills (the Wardrobe's golden food per character,
// default {}) is no row of its own. A Reset names its setting for screen readers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store } = await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const { saveConfigPart } = await importRepo("src/ui/services/api.js");

const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
async function until(check, what) {
    for (let i = 0; i < 500; i++) {
        if (check()) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`timed out waiting for ${what}`);
}

await saveConfigPart(() => ({ cheatConfig: { wide: { wardrobe: { goldenfood: { SchiKrom1: 3 } } } } }));
const { VIEWS } = await importRepo("src/ui/state/constants.js");
const { Config } = await importRepo("src/ui/components/views/Config.js");
store.app.activeTab = VIEWS.CONFIG.id;
const page = Config();
const keys = () =>
    elements(page)
        .map((n) => n.attributes?.["data-config-key"])
        .filter(Boolean);
await until(() => keys().includes("cheatConfig.w4.fasteggs"), "the settings");

test("a map a page fills is no row of its own", () => {
    assert.deepEqual(
        keys().filter((key) => key.startsWith("cheatConfig.wide.wardrobe.goldenfood")),
        [],
        "golden food per character stays on the Wardrobe page"
    );
    assert.ok(keys().includes("cheatConfig.wide.wardrobe.loadouts"), "the loadouts list is still a row");
});

test("the pins list is no row: pins are set on Home and on cheat rows", () => {
    assert.ok(keys().includes("injectorConfig.webPort"), "the Injector tab's settings are rows");
    assert.ok(!keys().includes("injectorConfig.pinnedCheats"));
});

test("Reset names its setting", () => {
    const row = elements(page).find((n) => n.attributes?.["data-config-key"] === "cheatConfig.w4.fasteggs");
    const reset = elements(row).find((n) => String(n.attributes.class).includes("settings-row__reset"));
    assert.equal(reset.attributes["aria-label"], "Reset Egg incubation speed");
});
