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

    // Closed by the bar's button: the pages stop reading the game until it's opened again.
    const { onScreen } = await importRepo("src/ui/state/onScreen.js");
    message({ source: {}, data: "idleon-injector:closed" });
    assert.equal(onScreen(), true);
    message({ source: parent, data: "idleon-injector:closed" });
    assert.equal(onScreen(), false);
    // Started closed, by a pin, maybe at character select: its first opening reads the page again, later ones don't.
    const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
    assert.equal(reloadPlace.val, null);
    listeners.focus.forEach((listener) => listener({}));
    assert.equal(onScreen(), true);
    const read = reloadPlace.val;
    assert.ok(read.view);
    message({ source: parent, data: "idleon-injector:closed" });
    listeners.focus.forEach((listener) => listener({}));
    assert.equal(reloadPlace.val, read);

    // A pin switched an automation: whether it starts with the game and its things follow, as with its own switch.
    const { fetchConfig } = await importRepo("src/ui/services/api.js");
    const { autostarts } = await importRepo("src/ui/menu/autostart.js");
    const starts = async () => (await fetchConfig()).startupCheats.includes("automation vault");
    const { cheatConfig } = await importRepo("src/cheats/core/state.js");
    const { inTurn } = await importRepo("src/ui/components/views/account/automation.js");
    const { getAutomations, switchAutomation } = await importRepo("src/cheats/core/automations.js");
    const { id } = getAutomations().find(({ cheat }) => cheat === "automation vault");
    const vaultOn = () => (cheatConfig.automation.vault ?? []).filter(({ on }) => on).length;
    const switched = async (state, source = parent, really = state) => {
        posted.length = 0;
        switchAutomation(id, really === "on");
        message({ source, data: `idleon-injector:switched:${state}:automation vault` });
        await inTurn(() => {});
    };
    cheatConfig.automation.vault = [];
    await switched("on", {});
    assert.equal(vaultOn(), 0, "another window's word doesn't count");
    await switched("on", parent, "off");
    assert.equal(vaultOn(), 0, "nor what the game doesn't have so: any page can frame the menu and say it");
    message({ source: parent, data: "idleon-injector:switched:on:spawn frogG 100" });
    await inTurn(() => {});
    assert.deepEqual((await fetchConfig()).startupCheats, []);
    assert.deepEqual(posted, []);
    await switched("on");
    const all = vaultOn();
    assert.ok(all > 1);
    assert.equal(await starts(), true);
    await inTurn(() => fetchConfig());
    assert.equal(autostarts("automation vault"), true, "and Home's box shows it");
    await switched("off");
    assert.equal(await starts(), false);
    assert.equal(vaultOn(), all, "off leaves its things on");
    cheatConfig.automation.vault = [{ id: "1", on: true }];
    await switched("on");
    assert.equal(vaultOn(), 1);
    assert.deepEqual(posted, []);
    // Why it failed goes back to the pin.
    const readGame = router.routes.POST.get("/api/game/computed/read");
    let meanwhile = () => {};
    router.routes.POST.set("/api/game/computed/read", async (req, res) => {
        if ((await req.json()).name === "list") return readGame(req, res);
        meanwhile();
        return res.status(500).json({ error: "no character" });
    });
    cheatConfig.automation.vault = [];
    await switched("on");
    const [failed] = posted;
    meanwhile = () => switchAutomation(id, false);
    await switched("on");
    assert.deepEqual(posted, [], "switched off again meanwhile: no word that it's on");
    router.routes.POST.set("/api/game/computed/read", readGame);
    assert.match(
        failed,
        /^idleon-injector:switch-failed:automation vault:It's on, but nothing in it is: .*no character/
    );
    assert.equal(vaultOn(), 0);
    await switched("off");
    const save = router.routes.POST.get("/api/config/save");
    router.routes.POST.set("/api/config/save", (req, res) => res.status(500).json({ error: "EPERM: C:\\x" }));
    await switched("on");
    router.routes.POST.set("/api/config/save", save);
    assert.deepEqual(posted, ["idleon-injector:switch-failed:automation vault:It's on now, but couldn't be saved."]);

    // What closes the bar's tray: a press in the menu, and Escape.
    posted.length = 0;
    const fire = (type, event) => listeners[type].forEach((listener) => listener(event));
    fire("pointerdown", {});
    fire("keydown", { key: "a" });
    fire("keydown", { key: "Escape" });
    assert.deepEqual(posted, ["idleon-injector:pressed", "idleon-injector:pressed"]);
});
