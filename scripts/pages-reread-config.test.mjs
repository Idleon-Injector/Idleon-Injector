// A page shown again after the settings were saved elsewhere (a History undo, Settings, another page) reads them again,
// so Pets shows Off once an undo took Pets+ away, without Refresh. Shown again with nothing saved since, it reads nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store } = await loadUi(router);
// Click again places its tooltip on the next frame and on <body>, as in the menu.
globalThis.requestAnimationFrame = () => {};
globalThis.document.body = globalThis.document.createElement("body");
globalThis.document.body.appendChild = (child) => globalThis.document.body.append(child);
const { executeCheatAction, saveConfigFile } = await importRepo("src/ui/services/api.js");
const { startChangeLog } = await importRepo("src/ui/services/changeLog.js");
const { VIEWS } = await importRepo("src/ui/state/constants.js");
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");

// Each config read the menu makes.
let reads = 0;
const read = router.routes.GET.get("/api/config");
router.routes.GET.set("/api/config", (req, res) => (reads++, read(req, res)));

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));

// The Pets page, open in the Pages view as the menu mounts it.
store.app.activeTab = VIEWS.PAGES.id;
startChangeLog(store.app, globalThis.document.createElement("div"));
const page = (await importRepo("src/ui/pages/world-1/pets/pets.js")).default.component();
const rows = () => byClass(page, "pet-row");
const rowOf = (id) => rows().find((row) => Number(row.attributes["data-pet-id"]) === id);
const stepsOf = (row) => byClass(row, "step-picker__step");
const tierOf = (id) => text(stepsOf(rowOf(id)).find((step) => step.attributes["aria-checked"] === "true"));
const press = (button) => button.listeners.click({ preventDefault() {}, stopPropagation() {}, currentTarget: button });
await until(() => rows().length > 3, "the pets to load");
// The view the menu's derivations last saw: the page's run before this one, as they were made first.
let seen = store.app.activeTab;
van.derive(() => (seen = store.app.activeTab));
/** Another view, then the Pets page again, as the sidebar switches them; each waits until the menu saw it. */
const show = async (view) => {
    store.app.activeTab = view;
    await until(() => seen === view, `the menu to show ${view}`);
};
const away = () => show(VIEWS.HISTORY.id);
const back = () => show(VIEWS.PAGES.id);

test("shown again with nothing saved since, the page reads nothing", async () => {
    const before = reads;
    await away();
    await back();
    await away();
    await back();
    assert.equal(reads, before);
});

test("Pets+ on, then an undo elsewhere takes it away: reopened, Pets shows Off without Refresh", async () => {
    const [pet] = rows().map((row) => Number(row.attributes["data-pet-id"]));
    await press(stepsOf(rowOf(pet)).find((step) => text(step) === "Pets+"));
    await until(() => tierOf(pet) === "Pets+", "Pets+ on the page");

    // Config history's undo, while another view is open: the settings save puts the companions back, and the running
    // cheat goes off.
    await away();
    await saveConfigFile({ cheatConfig: { w1: { companion: { companions: "" } } }, startupCheats: [] });
    await executeCheatAction("w1 companion", false);
    assert.equal(tierOf(pet), "Pets+", "a hidden page reads nothing yet");
    const before = reads;
    await back();
    await until(() => tierOf(pet) === "Off", "the page to read the settings again");
    assert.ok(reads > before);

    // Read once: shown again with nothing saved since, it keeps what it read.
    const after = reads;
    await away();
    await back();
    assert.equal(reads, after);
});

test("a save while the page is shown is read on its next showing", async () => {
    const [pet] = rows().map((row) => Number(row.attributes["data-pet-id"]));
    await saveConfigFile({
        cheatConfig: { w1: { companion: { companions: `${pet}:1` } } },
        startupCheats: ["w1 companion"],
    });
    await away();
    await back();
    await until(() => tierOf(pet) === "Pets+", "the next showing to read it");
});

test("a reread that fails on showing says so, and the next showing reads again", async () => {
    const [pet] = rows().map((row) => Number(row.attributes["data-pet-id"]));
    await away();
    await saveConfigFile({ cheatConfig: { w1: { companion: { companions: `${pet}:0` } } } });
    router.routes.GET.set("/api/config", (req, res) => (reads++, res.status(500).json({ error: "disk gone" })));
    await back();
    await until(() => /disk gone/.test(text(page)), "the failed read to show");
    router.routes.GET.set("/api/config", (req, res) => (reads++, read(req, res)));
    await away();
    assert.match(text(page), /disk gone/, "the error stays until a read works");
    await back();
    await until(() => tierOf(pet) === "Normal", "the next showing to read again");
    assert.doesNotMatch(text(page), /disk gone/);
});
