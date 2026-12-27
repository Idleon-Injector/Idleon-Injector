// A page shown again after the settings were saved elsewhere (a History undo, Settings, another page) reads them again,
// so Pets shows Off once an undo took Pets+ away, without Refresh. Shown again with nothing saved since, it reads nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressedRow, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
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
const petName = (id) =>
    game.gga.MonsterDefinitionsGET.h[game.gga.CustomLists.h.CompanionDB[id][0]].h.Name.replaceAll("_", " ");
// A pet, pressed: its tier shows on the right.
const pet = 0;
const rowOf = (id) => pressedRow(page, petName(id));
const stepsOf = (row) => byClass(row, "step-picker__step");
const tierOf = (id) => text(stepsOf(rowOf(id)).find((step) => step.attributes["aria-checked"] === "true"));
const press = (button) => button.listeners.click({ preventDefault() {}, stopPropagation() {}, currentTarget: button });
await until(() => byClass(page, "press-tile").length > 3 && rowOf(pet), "the pets to load");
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
    await saveConfigFile({
        cheatConfig: { w1: { companion: { companions: `${pet}:1` } } },
        startupCheats: ["w1 companion"],
    });
    await away();
    await back();
    await until(() => tierOf(pet) === "Pets+", "the next showing to read it");
});

test("a reread that fails on showing says so, and the next showing reads again", async () => {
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

// Opened before anyone is logged in, or on the character screen: the page's reason goes by itself once it can read.
test("a page that couldn't be read tries again while it is shown, and when it is shown again", async (t) => {
    const { useAccountLoad } = await importRepo("src/ui/components/views/account/accountLoadPolicy.js");
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const logged = t.mock.method(console, "error", () => {});
    const settle = async () => {
        for (let i = 0; i < 20; i++) {
            t.mock.timers.tick(0); // VanJS's own timer
            await new Promise((resolve) => setImmediate(resolve));
        }
    };
    let writing = false;
    const { run, loading, error } = useAccountLoad({ label: "Test", busy: () => writing });
    let ready = false;
    let reads = 0;
    await run(async () => {
        reads++;
        if (!ready) throw new Error("The game isn't ready.");
    });
    await settle();
    for (let i = 0; i < 3; i++) {
        t.mock.timers.tick(5000);
        assert.equal(loading.rawVal, false, "the reason stands while it tries");
        await settle();
    }
    assert.equal(reads, 4);
    assert.equal(error.rawVal, "The game isn't ready.");
    assert.equal(logged.mock.callCount(), 1, "logged once");

    writing = true;
    t.mock.timers.tick(5000);
    await settle();
    assert.equal(reads, 4, "not while the page writes");
    writing = false;
    t.mock.timers.tick(5000);
    await settle();
    assert.equal(reads, 5, "the round after the write");

    store.app.activeTab = VIEWS.HISTORY.id;
    await settle();
    t.mock.timers.tick(20000);
    await settle();
    assert.equal(reads, 5, "not while another page is shown");
    ready = true;
    store.app.activeTab = VIEWS.PAGES.id;
    await settle();
    assert.equal(reads, 6, "shown again");
    assert.equal(error.rawVal, null);
    t.mock.timers.tick(20000);
    await settle();
    assert.equal(reads, 6, "read: no more tries");
});
