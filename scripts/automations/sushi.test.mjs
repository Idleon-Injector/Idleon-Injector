// What Sushi Auto Play does, written against the automation before it became a defineAutomation (#17): the game
// actions it takes, when it takes them, and what it answers. A fake Sushi station stands in for the game.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { mock, test } from "node:test";
import { importRepo, loadGame, loadUi } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

const require = createRequire(import.meta.url);
const TinyRouter = require("../../src/modules/server/tinyRouter");
const { setupApiRoutes } = require("../../src/modules/server/apiRoutes");

mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 0 });
const game = await loadGame();
const { cheatConfig } = game.state;
const flush = () => new Promise((resolve) => setImmediate(resolve));
/** Move the fake clock in 50 ms steps, the automation's pace, letting each step's work finish. */
async function advance(ms) {
    for (let i = 0; i < ms / 50; i++) {
        mock.timers.tick(50);
        await flush();
    }
}
const run = async (action) => {
    const result = await game.cheat(action);
    return result.ok ? JSON.parse(result.message) : result;
};

/**
 * A Sushi board with 6 open slots (the last 2 reserved), tiers 0-5 and 2 cookable tiers. Merging ("i<slot>")
 * upgrades the slot and starts a 120 ms East Wind chain; buying ("A") costs 1 fuel, fills the first open slot and
 * is pending for 60 ms; `stuck` keeps East Wind going forever. Every native trigger is logged with the milliseconds since
 * the station was set up.
 */
function station(board = [], fuel = 1e9) {
    const start = Date.now();
    const log = [];
    const sushi = [
        Array(120).fill(-1),
        Array(120).fill(-1),
        [],
        Array(15).fill(0),
        [fuel, 0, 0, 0, 0],
        Array(7).fill(0),
    ];
    board.forEach((tier, index) => (sushi[0][index] = tier));
    for (let index = 0; index < 6; index++) sushi[1][index] = 0;
    let pendingUntil = 0;
    const info = Object.assign([], { 142: 0, 150: 0, 151: -1, 158: 0 });
    const ui = {
        stuck: false,
        _GenINFO: info,
        _UIinventory17On: Object.assign([], { 64: 1 }),
        _TRIGGEREDtext: "",
        _customEvent_sushistuff() {
            const trigger = this._TRIGGEREDtext;
            if (trigger === "m") return; // refreshes the station's totals
            log.push(`${Date.now() - start}:${trigger}`);
            if (trigger[0] === "i") {
                sushi[0][Number(trigger.slice(1))]++;
                pendingUntil = Date.now() + 120;
            }
        },
        _customEvent_sushistuff2() {
            const trigger = this._TRIGGEREDtext;
            log.push(`${Date.now() - start}:${trigger}`);
            if (trigger === "B") sushi[4][4] = (sushi[4][4] + 1) % 2;
            if (trigger === "A") {
                sushi[4][0]--;
                sushi[0][sushi[0].findIndex((tier, index) => sushi[1][index] >= 0 && tier === -1)] = sushi[4][4];
                pendingUntil = Date.now() + 60;
            }
        },
    };
    Object.defineProperty(info, 157, { get: () => (ui.stuck || Date.now() < pendingUntil ? [1] : []) });
    game.gga.MenuType2 = 102;
    game.gga.PixelHelperActor[27] = { behaviors: { getBehavior: () => ui } };
    game.gga.Sushi = sushi;
    const rules = { MaxTier: 5, MaxCookTier: 1, FuelCost: 1, UpgradeQTY: 0, UniqueSushi: 99, FireplaceEffect: 0 };
    game.context["scripts.ActorEvents_579"]._customBlock_SushiStuff = (name) => rules[name] ?? 0;
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, tier: 1, targetCount: 2, targetTier: 3 };
    return { log, ui, board: sushi[0] };
}

const ON = { enabled: true, message: "Auto Play enabled. It will idle when the goal is reached." };
const OFF = { enabled: false, message: "Auto Play disabled." };

test("Auto Play buys, merges and waits for East Wind on the same steps, then idles at the goal", async () => {
    const { log, board } = station();
    assert.deepEqual(await run("w7 sushitools"), ON);
    assert.equal((await run("w7 sushitools status")).message, "Waiting for the board…");
    await advance(5000);

    const status = await run("w7 sushitools status");
    assert.equal(status.message, "Finished: 2/2 tier 3+ sushi.");
    assert.deepEqual([status.enabled, status.busy, status.merges, status.cycles], [true, false, 6, 3]);
    assert.deepEqual(board.slice(0, 6), [2, 2, -1, -1, -1, -1], "sorted at the end");
    assert.deepEqual(didOf("w7.sushi"), ["Finished 2 tier 3+ sushi", "Merged sushi 2 times", "Bought 1 tier 1 sushi"]);
    assert.deepEqual(log, [
        "50:A",
        "150:A",
        "250:A",
        "350:A",
        "450:i0",
        "450:h1",
        "600:h2",
        "600:h3",
        "600:i0",
        "600:h1",
        "750:h2",
        "750:i0",
        "750:h1",
        "900:A",
        "1000:A",
        "1100:A",
        "1200:h2",
        "1200:i0",
        "1200:h1",
        "1350:A",
        "1450:h3",
        "1450:i0",
        "1450:h1",
        "1600:h3",
        "1600:i0",
        "1600:h1",
        "1750:h1",
        "1750:h2",
    ]);

    // It stays on, idle, until it's turned off; nothing else happens meanwhile.
    await advance(1000);
    assert.equal(log.length, 28);
    assert.deepEqual(await run("w7 sushitools"), OFF);
    assert.equal((await run("w7 sushitools status")).enabled, false);
});

test("a goal the board has met already isn't noted as its doing", async () => {
    station([2, 2]);
    const did = didOf("w7.sushi");
    assert.deepEqual(await run("w7 sushitools"), ON);
    await advance(1000);
    assert.equal((await run("w7 sushitools status")).message, "Finished: 2/2 tier 3+ sushi.");
    assert.deepEqual(didOf("w7.sushi"), did);
    assert.deepEqual(await run("w7 sushitools"), OFF);
});

test("turning it off stops it before its next step", async () => {
    const { log } = station();
    assert.deepEqual(await run("w7 sushitools"), ON);
    await advance(200);
    assert.deepEqual(log, ["50:A", "150:A"]);
    assert.deepEqual(await run("w7 sushitools"), OFF);
    await advance(2000);
    assert.deepEqual(log, ["50:A", "150:A"]);
    const status = await run("w7 sushitools status");
    assert.deepEqual([status.enabled, status.busy, status.message], [false, false, "Auto Play disabled."]);
});

test("the in-game buttons and the East Wind hook see the state the cheat's Auto Play sets, and only while it runs", async () => {
    // The module both hooks import (hooks/sushiButton.js, hooks/sushiWind.js).
    const autoPlay = await importRepo("src/cheats/helpers/sushi/autoPlay.js");
    const seen = () => [autoPlay.enabled, autoPlay.windExtended, autoPlay.windHigher];
    const { ui } = station();
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, extendChain: true, higherTier: false };
    ui._GenINFO[151] = 0;
    assert.equal((await run("w7 sushitools")).ok, false);
    assert.deepEqual(seen(), [false, false, false], "a refused start sets nothing");
    ui._GenINFO[151] = -1;
    assert.deepEqual(await run("w7 sushitools"), ON);
    assert.deepEqual(seen(), [true, true, false]);
    assert.deepEqual(await run("w7 sushitools"), OFF);
    assert.deepEqual(seen(), [false, false, false]);
});

test("a sushi picked up mid-run stops it with the reason, and it stays on until turned off", async () => {
    const after = station();
    assert.deepEqual(await run("w7 sushitools"), ON);
    await advance(50);
    after.ui._GenINFO[151] = 3; // picked up while the purchase settles
    await advance(500);
    let status = await run("w7 sushitools status");
    assert.deepEqual(after.log, ["50:A"]);
    assert.equal(status.message, "Stopped: A sushi is being dragged; purchasing stopped.");
    assert.deepEqual(standsOf("w7.sushi"), {
        waiting: null,
        failed: "Stopped: A sushi is being dragged; purchasing stopped.",
        picks: [],
    });
    assert.deepEqual([status.enabled, status.busy], [true, false]);
    assert.deepEqual(await run("w7 sushitools"), OFF);

    const merging = station([0, 0]);
    assert.deepEqual(await run("w7 sushitools"), ON);
    await advance(50);
    merging.ui._GenINFO[151] = 2; // picked up while East Wind settles
    await advance(500);
    status = await run("w7 sushitools status");
    assert.deepEqual(merging.log, ["50:i0", "50:h1"]);
    assert.equal(status.message, "Stopped: Dragging detected; stopped.");
    assert.deepEqual(await run("w7 sushitools"), OFF);
});

test("East Wind that never settles stops it after 60 seconds", async () => {
    const { ui, log } = station([0, 0]);
    assert.deepEqual(await run("w7 sushitools"), ON);
    await advance(50);
    assert.deepEqual(log, ["50:i0", "50:h1"]);
    ui.stuck = true;
    await advance(59950);
    assert.equal((await run("w7 sushitools status")).message, "Waiting for East Wind after merge 1…");
    await advance(50);
    assert.equal((await run("w7 sushitools status")).message, "Stopped: East Wind did not settle within 60 seconds.");
    assert.deepEqual(await run("w7 sushitools"), OFF);
});

test("sushi in the reserved slots are sorted out first, and a bad board refuses to start", async () => {
    const { log } = station([-1, -1, -1, -1, 0, 1]);
    assert.deepEqual(await run("w7 sushitools"), ON);
    await advance(100);
    assert.deepEqual(log, ["50:h0", "50:h1", "50:h4", "50:h5", "100:A"]);
    assert.deepEqual(await run("w7 sushitools"), OFF);
    await advance(50); // before #17, the stopped loop still held the board until its next 50 ms step

    const { ui } = station();
    ui._GenINFO[151] = 0;
    assert.deepEqual(await run("w7 sushitools"), { ok: false, message: "Release the sushi before starting." });
    assert.equal((await run("w7 sushitools status")).enabled, false);
    station([0, 0, 0, 0, 0, 0]);
    assert.deepEqual(await run("w7 sushitools"), {
        ok: false,
        message: "Clear 2 slots before starting; no sushi will be deleted.",
    });
    assert.equal((await run("w7 sushitools status")).enabled, false);
});

// Issue #4. The game reads only slots 0-119, but its East Wind can chain from slot 119 into a "slot 120" and upgrade
// it, which makes Sushi[0] longer than Sushi[1]. The game ignores those entries; so do the tools.
test("a board the game's East Wind made longer than 120 plays and sorts, and its extra entries are left alone", async () => {
    const { board } = station();
    board.push(1, 2);
    assert.deepEqual(await run("w7 sushitools"), ON);
    await advance(5000);
    const status = await run("w7 sushitools status");
    assert.equal(status.message, "Finished: 2/2 tier 3+ sushi.");
    assert.equal(status.board.length, 120);
    assert.deepEqual(board.slice(0, 6), [2, 2, -1, -1, -1, -1]);
    assert.deepEqual(board.slice(120), [1, 2]);
    assert.deepEqual(await run("w7 sushitools"), OFF);

    const sorting = station([-1, -1, -1, -1, 0, 1]);
    sorting.board.push(3);
    assert.deepEqual(await run("w7 sushitools sort"), { enabled: false, message: "Sorted 4 slots." });
    assert.deepEqual(sorting.board.slice(0, 6), [1, 0, -1, -1, -1, -1]);
    assert.deepEqual(sorting.board.slice(120), [3]);
});

test("a board shorter than 120, which the game never makes, refuses with what's wrong", async () => {
    station().board.length = 119;
    assert.deepEqual(await run("w7 sushitools"), {
        ok: false,
        message:
            "The Sushi board save has 119 slots instead of 120, so the Sushi tools can't use it. Please report this on the injector's GitHub.",
    });
    assert.equal((await run("w7 sushitools status")).enabled, false);
});

test("while Auto Play is on, the WebUI's active-cheats list shows it, and a click there turns it off", async () => {
    const router = new TinyRouter();
    const client = Object.assign(new EventEmitter(), { Runtime: game.runtime });
    setupApiRoutes(router, "context", client, { cheatConfig: {}, startupCheats: [], injectorConfig: {} });
    const { store } = await loadUi(router);
    station();
    assert.deepEqual(await run("w7 sushitools"), ON);
    await store.loadCheatStates();
    assert.ok(store.getActiveCheats().includes("w7 sushitools"));

    assert.equal((await store.executeCheat("w7 sushitools")).ok, true);
    assert.equal((await run("w7 sushitools status")).enabled, false);
    await store.loadCheatStates();
    assert.ok(!store.getActiveCheats().includes("w7 sushitools"));
});

// Issue #79: with a target the board can't hold, the start said only that it must fit.
test("a target the board can't hold refuses to start, saying the most that fits", async () => {
    station();
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, targetCount: 40, reserveSlots: 2 };
    assert.deepEqual(await run("w7 sushitools"), {
        ok: false,
        message: "Target quantity 40 doesn't fit: 4 at most with 2 empty slots.",
    });
    assert.equal((await run("w7 sushitools status")).enabled, false);
});

// Issue #79: out of fuel, the sushi it had just bought stayed on the board unmerged.
test("out of fuel, it merges what it bought before stopping, and says so", async () => {
    const { log, board } = station([], 3);
    assert.deepEqual(await run("w7 sushitools"), ON);
    await advance(5000);
    const status = await run("w7 sushitools status");
    assert.equal(status.message, "Stopped: Not enough fuel for tier 1 sushi. Nothing on the board is left to merge.");
    assert.deepEqual([status.enabled, status.busy, status.merges], [true, false, 1]);
    assert.deepEqual(log.filter((entry) => entry.endsWith(":A")).length, 3, "bought 3, the fuel it had");
    assert.deepEqual(board.slice(0, 4).sort(), [-1, -1, 0, 1], "two of them merged; the third has no pair");
    assert.deepEqual(await run("w7 sushitools"), OFF);
});

// The WebUI's Automation › Sushi Station page (once World 7's Tools tab) on the real API routes and the fake station.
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
async function until(check, what) {
    for (let i = 0; i < 100; i++) {
        if (check()) return;
        await advance(50);
    }
    assert.fail(`timed out waiting for ${what}`);
}
let openRoot = null;
// What the tab hands the config file save (no config file in a test), and the order of its saves and session updates.
const savedBodies = [];
const configPosts = [];
async function openTools() {
    if (openRoot) openRoot.offsetParent = null; // leave the last test's tab, so only this one polls
    const router = new TinyRouter();
    const client = Object.assign(new EventEmitter(), { Runtime: game.runtime });
    // The server's config always holds the follower pick (config.js); a read of the game compares it.
    const serverConfig = { w1: { companion: { current: "" } } };
    setupApiRoutes(router, "context", client, { cheatConfig: serverConfig, startupCheats: [], injectorConfig: {} });
    const update = router.routes.POST.get("/api/config/update");
    router.post("/api/config/save", async (req, res) => {
        const body = await req.json();
        savedBodies.push(body);
        configPosts.push("save");
        // As the server's save does once the file is written: the session takes it and sends it to the game.
        await update({ json: async () => body }, { status: () => ({ json() {} }), json() {} });
        res.json({ message: "Configuration successfully saved to config.custom.js" });
    });
    router.post("/api/config/update", (req, res) => {
        configPosts.push("update");
        return update(req, res);
    });
    await loadUi(router);
    const root = (await importRepo("src/ui/pages/automation/sushi-station/sushi-station.js")).default.component();
    openRoot = root;
    const field = (title) => elements(root).find((node) => node.attributes["aria-label"] === title);
    // What it buys and what it makes hold their own numbers, there once pressed.
    const open = async (title) => {
        const owner = { "Purchase tier": "Buys", "Target tier": "Makes", "Target quantity": "Makes" }[title];
        if (!owner || field(title)) return;
        byClass(root, "press-tile")
            .find((tile) => text(tile).startsWith(owner))
            .listeners.click({});
        await until(() => field(title), `${title}'s field`);
    };
    const tab = {
        root,
        // Auto Play's own switch, and what stands under it: what it is doing, or why the last press didn't work.
        main: () => field("Sushi Station: Auto Play"),
        status: () => text(byClass(root, "press-switch__note")[0]),
        // A setting's own save state, on its line.
        saveState(title) {
            let row = field(title);
            while (!byClass(row, "save-state__label").length) row = row.parentNode;
            return text(byClass(row, "save-state__label")[0]);
        },
        open,
        field,
        toggle: (title) => field(`Auto Play: ${title}`),
    };
    await until(() => tab.main()?.attributes.disabled === false, "the tab to load");
    return tab;
}
const flip = (tab, on) => tab.main().listeners.change({ target: { checked: on } });
async function setField(tab, title, value) {
    await tab.open(title);
    const input = tab.field(title);
    input.value = String(value);
    input.listeners.input({ target: input });
    let row = input.parentNode;
    while (!row.listeners.keydown) row = row.parentNode; // the settings' save-on-Enter
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await advance(200);
}

// Issue #79: the settings took a target of 40 on a 33-slot board, and Enable said only that it must fit.
test("Tools tab: a target the board can't hold isn't saved, and Enable says the most that fits", async () => {
    station();
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, targetCount: 2, reserveSlots: 2 };
    const tab = await openTools();
    await setField(tab, "Target quantity", 40);
    assert.equal(tab.saveState("Target quantity"), "Target quantity: 4 at most on this board");
    assert.equal(cheatConfig.w7.sushitools.targetCount, 2, "not saved");
    await setField(tab, "Empty slots", 6);
    assert.equal(tab.saveState("Empty slots"), "Empty slots: 5 at most on this board");
    await setField(tab, "Empty slots", 2);

    flip(tab, true);
    await advance(200);
    assert.equal(tab.status(), "Target quantity: 4 at most on this board", "said on Auto Play's line");
    assert.equal((await run("w7 sushitools status")).enabled, false);

    await setField(tab, "Target quantity", 4);
    assert.equal(cheatConfig.w7.sushitools.targetCount, 4, "a target that fits saves");
});

// A save sent the whole config read before it: another page's change landing in between went back to its old value.
// Only the tool settings go, to the file first, then to the session and the game.
test("Tools tab: a settings save sends only the tool settings, to the file and then the session", async () => {
    station();
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, targetCount: 2, reserveSlots: 2 };
    const tab = await openTools();
    const count = savedBodies.length;
    configPosts.length = 0;
    await setField(tab, "Target quantity", 3);
    assert.equal(savedBodies.length, count + 1);
    assert.deepEqual(Object.keys(savedBodies.at(-1)), ["cheatConfig"]);
    assert.deepEqual(Object.keys(savedBodies.at(-1).cheatConfig), ["w7"]);
    assert.deepEqual(Object.keys(savedBodies.at(-1).cheatConfig.w7), ["sushitools"]);
    assert.equal(savedBodies.at(-1).cheatConfig.w7.sushitools.targetCount, 3);
    assert.deepEqual(configPosts, ["save"], "one save, which the session takes");
    assert.equal(cheatConfig.w7.sushitools.targetCount, 3, "the game has it");
});

// In-game check: a target of 40 said why only on Enter or on leaving the whole section; Tab to the next field
// said nothing. Each setting now saves on its own, on leaving its field.
test("Tools tab: Tab from a target the board can't hold to the next field says why at once", async () => {
    station();
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, targetCount: 2, reserveSlots: 2 };
    const tab = await openTools();
    const leave = async (from, to) => {
        let row = from;
        while (!row.listeners.focusout) row = row.parentNode;
        row.listeners.focusout({ target: from, relatedTarget: to, currentTarget: row });
        await advance(200);
    };
    await tab.open("Target quantity");
    const target = tab.field("Target quantity");
    target.value = "40";
    target.listeners.input({ target });
    await leave(target, tab.field("Empty slots"));
    assert.equal(tab.saveState("Target quantity"), "Target quantity: 4 at most on this board");
    assert.equal(cheatConfig.w7.sushitools.targetCount, 2, "not saved");

    target.value = "4";
    target.listeners.input({ target });
    await leave(target, tab.field("Empty slots"));
    assert.notEqual(tab.saveState("Target quantity"), "Target quantity: 4 at most on this board", "the reason goes");
    assert.equal(cheatConfig.w7.sushitools.targetCount, 4, "saved on leaving its field");
});

// Issue #79: started from the in-game button, the tab kept showing "Enable Auto Play" until REFRESH.
test("Tools tab: follows Auto Play started and stopped in the game, with its progress", async () => {
    station();
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, targetCount: 2, reserveSlots: 2 };
    const tab = await openTools();
    const { startSushi, stopSushi } = await importRepo("src/cheats/helpers/sushi/autoPlay.js");
    startSushi(); // what the in-game Start button runs
    await until(() => tab.main().attributes.checked, "the tab to see Auto Play on");
    await tab.open("Target quantity");
    assert.equal(tab.field("Target quantity").attributes.disabled, true, "settings lock while it runs");
    await until(() => tab.status().startsWith("Finished"), "the tab to show its progress");
    assert.equal(tab.status(), "Finished: 2/2 tier 3+ sushi.");
    stopSushi();
    await until(() => !tab.main().attributes.checked, "the tab to see Auto Play off");
    assert.equal(tab.status(), "Auto Play disabled.");
});

// Issue #79 (after #24): "Show in-game buttons" took effect only after SAVE SETTINGS.
test("Tools tab: Show in-game buttons reaches the game at once, even beside a setting that can't save", async () => {
    station();
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, targetCount: 2, reserveSlots: 2, ingameButtons: false };
    const tab = await openTools();
    await tab.open("Target quantity");
    tab.field("Target quantity").value = "40";
    tab.field("Target quantity").listeners.input({ target: tab.field("Target quantity") });
    const toggle = tab.toggle("Show in-game buttons");
    toggle.listeners.change({ target: { checked: true } });
    await advance(200);
    assert.equal(cheatConfig.w7.sushitools.ingameButtons, true);
    assert.equal(cheatConfig.w7.sushitools.targetCount, 2, "the unsaved target stays unsaved");
    toggle.listeners.change({ target: { checked: false } });
    await advance(200);
    assert.equal(cheatConfig.w7.sushitools.ingameButtons, false);
});

/**
 * Holds the next request `match(url, body)` picks: `sent` lists every picked request's body as the server got it.
 * Held "before", it reaches the server only on `release()`; held "after", the server answers at once and the tab
 * gets that answer, or `release(body)` instead, only on release.
 */
function holdNext(match, at) {
    const real = globalThis.fetch;
    const held = { started: false, sent: [] };
    const gate = new Promise((resolve) => (held.release = resolve));
    globalThis.fetch = async (url, options = {}) => {
        const body = JSON.parse(options.body ?? "{}");
        if (!match(url, body)) return real(url, options);
        const first = !held.started;
        held.started = true;
        if (first && at === "before") await gate;
        held.sent.push(body);
        const response = await real(url, options);
        if (!first || at !== "after") return response;
        const instead = await gate;
        return instead
            ? new Response(JSON.stringify(instead), { headers: { "content-type": "application/json" } })
            : response;
    };
    return held;
}

// PR #323 review: each setting saves on its own, so two rows saving at once both keep their value.
test("Tools tab: two settings saved at once both reach the file", async () => {
    station();
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, targetCount: 2, reserveSlots: 2, tier: 1 };
    const tab = await openTools();
    const saves = holdNext((url) => url.endsWith("/config/save"), "before");
    await tab.open("Purchase tier");
    void setField(tab, "Purchase tier", 2);
    await until(() => saves.started, "the first save to reach the file");
    await setField(tab, "Target quantity", 3);
    saves.release();
    await advance(400);
    assert.equal(cheatConfig.w7.sushitools.tier, 2, "the first row's value stays");
    assert.equal(cheatConfig.w7.sushitools.targetCount, 3);
});

// PR #323 review: two rows saved at once could leave a pair the board can't hold, each checked against the old other.
test("Tools tab: a setting saved behind another is checked against it, so the pair still fits the board", async () => {
    station();
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, targetCount: 2, reserveSlots: 2 };
    const tab = await openTools();
    const saves = holdNext((url) => url.endsWith("/config/save"), "before");
    await tab.open("Target quantity");
    void setField(tab, "Target quantity", 4);
    await until(() => saves.started, "the first save to reach the file");
    await setField(tab, "Empty slots", 3);
    saves.release();
    await advance(400);
    assert.equal(cheatConfig.w7.sushitools.targetCount, 4);
    assert.equal(cheatConfig.w7.sushitools.reserveSlots, 2, "3 empty slots don't fit beside 4 targets");
    assert.equal(tab.saveState("Empty slots"), "Target quantity: 3 at most on this board");
});

// PR #86 review: two quick flips of "Show in-game buttons" saved at once, and the older save could land last.
test("Tools tab: quick flips of Show in-game buttons save one after another, so the file keeps the last choice", async () => {
    station();
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, targetCount: 2, reserveSlots: 2, ingameButtons: false };
    const tab = await openTools();
    const saves = holdNext((url) => url.endsWith("/config/save"), "before");
    const toggle = tab.toggle("Show in-game buttons");
    toggle.listeners.change({ target: { checked: true } });
    await until(() => saves.started, "the first save to reach the file");
    toggle.listeners.change({ target: { checked: false } });
    await advance(200);
    saves.release();
    await advance(400);
    assert.deepEqual(
        saves.sent.map((config) => config.cheatConfig.w7.sushitools.ingameButtons),
        [true, false],
        "the file ends with the switch as shown"
    );
    assert.equal(cheatConfig.w7.sushitools.ingameButtons, false);
});

// PR #86 review: a status poll that read the game before a click landed after it and undid the click on screen.
test("Tools tab: a status poll from before a click doesn't undo the click's result or its message", async () => {
    station();
    cheatConfig.w7.sushitools = { ...cheatConfig.w7.sushitools, targetCount: 2, reserveSlots: 2 };
    const tab = await openTools();
    const isStatus = (url, body) => body.action === "w7 sushitools status";
    let poll = holdNext(isStatus, "after");
    await until(() => poll.started, "a status poll"); // it has read Auto Play off
    flip(tab, true);
    await until(() => tab.main().attributes.checked, "the click to turn Auto Play on");
    poll.release();
    await advance(50);
    assert.ok(tab.main().attributes.checked, "the older poll left Auto Play on");

    poll = holdNext(isStatus, "after");
    await until(() => poll.started, "another status poll");
    flip(tab, false);
    await until(() => !tab.main().attributes.checked, "the click to turn Auto Play off");
    poll.release({ ok: false, message: "Lost the game." });
    await advance(50);
    assert.equal(tab.status(), "Auto Play disabled.", "the older poll's failure didn't replace the click's message");
});
