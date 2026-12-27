// Account › Automation (#92) on the fake game. The overview lists every "automation …" toggle with its switch and
// status; a switch runs the cheat and keeps it in the startup cheats, Enable all runs on one click and Disable all
// asks in the tray first (#25). The Shops tab lists the shops by world; an item's switch and its stop-at (saved on
// Enter, empty for no limit) save cheatConfig.automation.shops to the game and the config file, and a save the game
// refuses puts the row back and says why at the row.
import assert from "node:assert/strict";
import { test } from "node:test";
import { holdsControls, importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

// An automation a test leaves on (a filtered run, a failed assertion) keeps its timer; like loadGame, don't let it
// keep the process alive. A root after() hook can't do it: with top-level awaits between tests it runs too early.
const setIntervalReal = globalThis.setInterval;
globalThis.setInterval = (...args) => setIntervalReal(...args).unref();
const { router, game } = await createFakeApi();
// The fake game's cheats don't run; this one runs the real automation switch, as the game's cheat does.
const { getAutomations, switchAutomation } = await importRepo("src/cheats/core/automations.js");
const commands = [];
const saves = [];
const updates = [];
let refuseUpdate = false;
let refuseNextUpdates = 0; // how many of the next session updates the game refuses
let refuseUpdateNumber = null; // refuse the session update with this number (updates.length once it arrived)
let slowOnAnswer = 0; // ms the game takes to answer a switch-on it has already applied
let slowOffBefore = 0; // ms the game takes before it applies a switch-off
let failNextToggle = false; // the next switch fails in the game
let holdNextListRead = null; // a promise the next automation list read waits on, answering what it read before
let slowUpdate = 0; // ms each session update takes
let holdNextUpdate = null; // a promise the next session update waits on before the game answers it
let slowSave = 0; // ms each config file save takes
let failSave = false; // the config file save fails
// The automation settings the game holds but the config file doesn't, as the server's config read says them: a session
// update the game took adds its keys, a file save that works writes them all.
let fileLacks = [];
let holdNextConfigRead = null; // a promise the next config read waits on, answering what it read before
let failNextConfigRead = false; // the next config read fails
let failNextListRead = false; // the next automation list read fails
let failListReadAt = null; // the automation list read with this number (listAsked once it arrived) fails
let shopsFails = false; // whether that error still holds (the newest tick threw too)
let shopsTickError = null; // an error the automation list reads give Shops, as after a tick that threw
let holdNextOff = null; // a promise the next switch-off waits on before the game applies it
let holdNextOn = null; // a promise the next switch-on waits on before the game applies it
let holdNextOnAnswer = null; // a promise the next switch-on waits on after the game applied it, before it answers
// The startup cheats in the config file: a save writes them, a read gives them back.
let fileStartup = [];
// What the fake game has done, for tests to wait on: switches applied, automation list reads asked and answered.
const applied = [];
const order = []; // ["toggle", cheat, on] as a switch arrives, ["save"] as a config file save lands, ["list"] as a list read answers
let listAsked = 0;
let listAnswered = 0;
let configAnswered = 0;
let configAsked = 0;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
router.routes.POST.set("/api/toggle", async (req, res) => {
    const { action, on } = await req.json();
    commands.push([action, on]);
    order.push(["toggle", action, on]);
    const automation = getAutomations().find(({ cheat }) => cheat === action);
    if (!on) await wait(slowOffBefore);
    if (!on && holdNextOff) {
        const hold = holdNextOff;
        holdNextOff = null;
        await hold;
    }
    if (on && holdNextOn) {
        const hold = holdNextOn;
        holdNextOn = null;
        await hold;
    }
    if (failNextToggle) {
        failNextToggle = false;
        return res.json({ ok: false, message: "the cheat broke" });
    }
    const result = switchAutomation(automation.id, on);
    applied.push([action, on]);
    if (on) await wait(slowOnAnswer);
    if (on && holdNextOnAnswer) {
        const hold = holdNextOnAnswer;
        holdNextOnAnswer = null;
        await hold;
    }
    res.json(result);
});
const readComputedRoute = router.routes.POST.get("/api/game/computed/read");
router.routes.POST.set("/api/game/computed/read", async (req, res) => {
    const { name } = await req.json();
    if (name !== "list") return readComputedRoute(req, res);
    listAsked++;
    if (failNextListRead || listAsked === failListReadAt) {
        failNextListRead = false;
        listAnswered++;
        return res.status(500).json({ error: "the game didn't answer" });
    }
    const hold = holdNextListRead;
    holdNextListRead = null;
    let read;
    await readComputedRoute(req, {
        status() {
            return this;
        },
        json: (data) => (read = data),
    });
    if (hold) await hold;
    if (shopsTickError)
        read = {
            ...read,
            value: read.value.map((entry) =>
                entry.cheat === "automation shops"
                    ? { ...entry, error: shopsTickError, failed: shopsFails ? shopsTickError : null }
                    : entry
            ),
        };
    listAnswered++;
    order.push(["list"]);
    res.json(read);
});
const update = router.routes.POST.get("/api/config/update");
router.routes.POST.set("/api/config/update", async (req, res) => {
    const body = await req.json();
    updates.push(body);
    await wait(slowUpdate);
    if (holdNextUpdate) {
        const hold = holdNextUpdate;
        holdNextUpdate = null;
        await hold;
    }
    if (refuseUpdate || refuseNextUpdates > 0 || updates.length === refuseUpdateNumber) {
        refuseNextUpdates = Math.max(0, refuseNextUpdates - 1);
        return res.json({ message: "Config update failed", details: "the game is busy" });
    }
    fileLacks = [...new Set([...fileLacks, ...Object.keys(body.cheatConfig?.automation ?? {})])];
    return update(req, res);
});
router.routes.POST.set("/api/config/save", async (req, res) => {
    const body = await req.json();
    await wait(slowSave);
    if (failSave) return res.status(500).json({ error: "the disk is full" });
    saves.push(body);
    fileLacks = [];
    order.push(["save"]);
    fileStartup = body.startupCheats ?? fileStartup; // the server merges a partial save into the file
    res.json({ ok: true });
});
const readConfig = router.routes.GET.get("/api/config");
router.routes.GET.set("/api/config", async (req, res) => {
    configAsked++;
    const hold = holdNextConfigRead;
    holdNextConfigRead = null;
    if (failNextConfigRead) {
        failNextConfigRead = false;
        return res.status(500).json({ error: "the config didn't load" });
    }
    let read;
    await readConfig(req, {
        status() {
            return this;
        },
        json: (data) => (read = data),
    });
    read = structuredClone({ ...read, startupCheats: [...fileStartup], unsavedSettings: [...fileLacks] });
    if (hold) await hold;
    configAnswered++;
    res.json(read);
});
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
globalThis.document.body = globalThis.document.createElement("body");
globalThis.document.body.appendChild = (child) => globalThis.document.body.append(child);

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const classes = (node) => String(typeof node.attributes.class === "function" ? "" : node.attributes.class);
const byClass = (root, name) => elements(root).filter((node) => classes(node).split(" ").includes(name));
const row = (root, name) =>
    byClass(root, "account-row").find((node) => text(byClass(node, "account-row__name")[0]) === name);
const checkbox = (node) =>
    elements(node).find((entry) => entry.nodeName === "input" && entry.attributes.type === "checkbox");
const button = (root, label) =>
    elements(root).find(
        (node) => node.nodeName === "button" && text(node).trim() === label && !node.attributes.disabled
    );
const settle = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
// The fake API answers in-process, so once the fake game has answered, the page's handling of it is queued as
// promises: one timer turn later it has run, however busy the machine is.
const handled = () => settle(0);
// Every step queued so far has run (a queued no-op twice: a step's own follow-up is queued as it ends).
const queueIdle = async () => {
    const { inTurn } = await importRepo("src/ui/components/views/account/automation.js");
    await inTurn(() => {});
    await inTurn(() => {});
    await handled();
};
// A second automation, "automation testkit", for the bulk switches; defined once, by whichever test needs it first.
const testKit = async () => {
    if (getAutomations().some(({ id }) => id === "test.kit")) return;
    const { defineAutomation } = await importRepo("src/cheats/core/automations.js");
    defineAutomation({
        id: "test.kit",
        cheat: "automation testkit",
        label: "Test kit",
        interval: 1000,
        tick() {},
        status: () => "Ticking",
    });
};
const startup = () => fileStartup;
// Turned on with nothing on in it, Shops switches all its items on too (tested in "a switch turns the automation on..." and
// automation-turn-on.test.mjs). The tests of its switch and of single items have one item in World 7 on all along, as a
// player who picked something has; the lists they compare leave it out.
const STAYS_ON = "6:item4";
const others = (list) => list?.filter(({ id }) => id !== STAYS_ON);
// The shop list the last config file save that carried one wrote.
const fileShops = () => others(saves.findLast((body) => body.cheatConfig)?.cheatConfig.automation.shops);
const shopsOn = () => getAutomations().find(({ cheat }) => cheat === "automation shops").on;

// Every automation the game declares with a label, in the sidebar's order, as the overview shows them.
const ALL_LABELS = [
    "Pets",
    "Resource Fund",
    "Bubbles",
    "Construction",
    "Cogs",
    "Refinery",
    "Critter Traps",
    "Cooking",
    "Gaming",
    "Gaming Loop",
    "Fountain",
    "Farming",
    "Sneaking",
    "Summoning",
    "Summoning Autoplay",
    "Sushi Auto Play",
    "Advice Fish",
    "Orion",
    "Poppy",
    "Bubba",
    "Grimoire",
    "Compass",
    "Tesseract",
    "Royal Armory",
    "Outposts",
    "Shops",
    "Gem shop",
    "Upgrade Vault",
    "Daily Gifts",
];
// Their cheats, in the order the game lists (and Disable all switches) them.
const ALL_CHEATS = [
    "automation advicefish",
    "automation armory",
    "automation bubba",
    "automation bubbles",
    "automation orion",
    "automation poppy",
    "automation cogs",
    "automation compass",
    "automation construction",
    "automation cooking",
    "automation dailygifts",
    "automation farming",
    "automation fountain",
    "automation gaming",
    "automation gamingloop",
    "automation gemshop",
    "automation grimoire",
    "automation outposts",
    "automation pets",
    "automation refinery",
    "automation resfund",
    "automation shops",
    "automation sneaking",
    "automation summoning",
    "automation summonplay",
    "automation tesseract",
    "automation traps",
    "automation vault",
];
// Nothing switched on in any automation, as a new player has it: turning one on switches its things on too.
const nothingOn = async () => {
    const { updateSessionConfig } = await importRepo("src/ui/services/api.js");
    const { cheatConfig } = await importRepo("src/cheats/core/state.js");
    const lists = Object.entries(cheatConfig.automation).filter(([, held]) => held?.[0]?.id !== undefined);
    await updateSessionConfig({ cheatConfig: { automation: Object.fromEntries(lists.map(([key]) => [key, []])) } });
    updates.length = saves.length = 0;
};
// A tray tool that asks: its first answer ("Disable them").
const answerYes = (root) => byClass(root, "tabbed-list__yes")[0].listeners.click({});
const overview = (await importRepo("src/ui/pages/automation/overview/overview.js")).default.component();
await until(() => row(overview, "Shops"), "the overview to list Shops");

test("the overview's tools act on every automation, and their title says so while the page is searched", async () => {
    const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
    const all = /All \d+ automations/;
    assert.match(text(overview), all);
    holdsControls(); // the page's body asks what it stands in while it is searched
    searchHits.val = new Set();
    try {
        await settle();
        assert.match(text(overview), all, "Enable all still switches all of them on");
        assert.doesNotMatch(text(overview), /matching/);
    } finally {
        searchHits.val = null;
        await settle();
        delete Object.getPrototypeOf(globalThis.document.createElement("i")).closest;
    }
});

test("the overview lists the automations with a label, each with its status", () => {
    assert.deepEqual(byClass(overview, "account-row__name").map(text), ALL_LABELS, "autoboss stays a cheat");
    assert.equal(text(byClass(row(overview, "Shops"), "automation-row__status")[0]), "Off");
    assert.equal(byClass(overview, "row-art").length, ALL_LABELS.length, "each with its picture");
    assert.equal(button(overview, "Disable all"), undefined, "nothing runs, so nothing to disable");
});

test("a switch turns the automation on now and at every start, and off again", async () => {
    const box = checkbox(row(overview, "Shops"));
    await box.listeners.change({ target: { checked: true } });
    await until(() => saves.length === 2, "the start and the items to save");
    assert.deepEqual(commands.at(-1), ["automation shops", true]);
    assert.equal(shopsOn(), true);
    assert.deepEqual(startup(), ["automation shops"]);
    assert.equal(fileShops().length, 45, "with nothing on yet every item goes on with it");
    await until(
        () =>
            text(byClass(row(overview, "Shops"), "automation-row__status")[0]) ===
            "On, with all 45 switched on. Waiting for a character to be in game",
        () =>
            `the status to show the game line, not ${text(byClass(row(overview, "Shops"), "automation-row__status")[0])}`
    );

    await box.listeners.change({ target: { checked: false } });
    await until(() => saves.length === 3, "the config file to save");
    assert.equal(shopsOn(), false);
    assert.deepEqual(startup(), []);
    await nothingOn();
});

test("Enable all runs on one click; Disable all asks in the tray and writes nothing until it is answered", async () => {
    await until(() => button(overview, "Enable all"), "Enable all");
    await button(overview, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => shopsOn() && button(overview, "Disable all"), "every automation to run");
    // Gem shop, Outposts and Pets spend what doesn't come back: they run, and the player picks.
    const { automation } = (await importRepo("src/cheats/core/state.js")).cheatConfig;
    for (const key of ["gemshop", "outposts", "pets"]) assert.ok(!automation[key].some(({ on }) => on), key);
    for (const key of ["shops", "vault", "kitchens", "meals", "poppyTarpit", "statues", "dailygifts"])
        assert.ok(automation[key].length && automation[key].every(({ on }) => on), key);
    assert.deepEqual(startup(), ALL_CHEATS);

    const since = commands.length;
    const disable = button(overview, "Disable all");
    await disable.listeners.click({ preventDefault() {} });
    await settle();
    assert.ok(text(overview).includes(`Disable ${ALL_CHEATS.length} automations, now and at start?`), "the tray asks");
    assert.equal(commands.length, since, "asking runs nothing");
    assert.equal(shopsOn(), true);

    await answerYes(overview);
    await until(
        () => !shopsOn() && commands.length - since === ALL_CHEATS.length && !startup().length,
        "every automation to stop, now and at start"
    );
    assert.deepEqual(
        commands.slice(since),
        ALL_CHEATS.map((cheat) => [cheat, false])
    );
    assert.deepEqual(startup(), []);
});

const shops = (await importRepo("src/ui/pages/automation/shops/shops.js")).default.component();
const tileOf = (name) =>
    byClass(shops, "press-tile").find((node) => text(byClass(node, "press-tile__name")[0]) === name);
await until(() => tileOf("Lucky Whisker"), "the Shops tab to load");
// An item as it shows once its tile was pressed: its switch and its stop-at. The page keeps what it once showed, so the
// tests press the items they use once.
const pickRow = (name) =>
    byClass(shops, "press-side__one").find((node) => text(byClass(node, "press-head__name")[0]) === name);
for (const name of [
    "Golden Bramble",
    "Grand Drift",
    "Hollow Lantern",
    "Pink Headband",
    "Royal Pebble",
    "Sleepy Fang",
    "Tiny Spark",
    "Velvet Stone",
    "Lucky Whisker",
]) {
    tileOf(name).listeners.click({ detail: 1 });
    await until(() => pickRow(name), `${name} pressed`);
}
// The open world's items (World 1, the first tab): what Enable all and Disable all cover.
const itemsOf = (i) => byClass(byClass(shops, "account-page-pane")[i], "press-tile").length;
const w1Items = () => itemsOf(0);
// Shops' Disable all asks in its tray; this answers the question.
const saved = () => others(updates.at(-1)?.cheatConfig.automation.shops) ?? [];
const field = (name) =>
    elements(pickRow(name)).find((node) => node.nodeName === "input" && node.attributes.type !== "checkbox");
const metric = (name) => byClass(pickRow(name), "press-field")[0];
// How an item's saves stand: its stop-at's line and its switch.
const saveState = (name) => {
    const node = pickRow(name);
    const flip = text(byClass(byClass(node, "state-switch")[0], "account-write-feedback")[0]);
    const refused = classes(byClass(node, "press-switch__note")[0]).includes("is-failed");
    return [
        classes(byClass(node, "save-state")[0]),
        /Saving/.test(flip) && "save-state--loading",
        /Saved/.test(flip) && "save-state--success",
        refused && "save-state--error",
    ]
        .filter(Boolean)
        .join(" ");
};
const { rowSaving } = await importRepo("src/ui/components/views/account/autoSave.js");
async function typeStopAt(name, value) {
    const input = field(name);
    input.listeners.input({ target: { value } });
    const since = updates.length;
    metric(name).listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    // Its own save's whole step, not just a save reaching the game: one still running (an item's switch) sends first.
    await until(
        () => (updates.length > since || /save-state--error/.test(saveState(name))) && !rowSaving(),
        `${name}'s stop-at save`
    );
    await handled();
}

test("the Shops tab shows the shop automation's switch, the shops by world, and today's stock", async () => {
    // The overview's Enable all above switched every item on; the tests from here start as a new player does.
    await nothingOn();
    await update(
        { json: async () => ({ cheatConfig: { automation: { shops: [{ id: STAYS_ON, on: true }] } } }) },
        { json() {} }
    );
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await queueIdle();
    assert.equal(classes(tileOf("Lucky Whisker")).includes("is-bare"), true, "an item switched off is dim");
    assert.ok(row(shops, "Shops"), "the same switch as the overview");
    assert.deepEqual(
        byClass(shops, "tabbed-list__tab").map((node) => text(node).trim()),
        [1, 2, 3, 4, 5, 6, 7].map((world) => `World ${world}`)
    );
    assert.match(text(pickRow("Lucky Whisker")), /50 left in the shop today/);
    assert.match(text(pickRow("Grand Drift")), /Sold out for today/, "sold out still lists");
    assert.match(text(pickRow("Hollow Lantern")), /World not reached yet/, "a shop in a world not reached yet says so");
    assert.doesNotMatch(text(pickRow("Hollow Lantern")), /left in the shop/);
    assert.match(text(shops), /All \d+ shop items in World 1/, "the tray says what Enable all covers: the open world");
});

test("switching an item on while Shops is off switches Shops on too, now and at start", async () => {
    assert.equal(shopsOn(), false);
    const since = commands.length;
    await checkbox(pickRow("Lucky Whisker")).listeners.change({ target: { checked: true } });
    await until(
        () => shopsOn() && /save-state--success/.test(saveState("Lucky Whisker")),
        () =>
            `Shops to go on: ${shopsOn()} ${saveState("Lucky Whisker")} ${JSON.stringify(commands.slice(since))} ${text(pickRow("Lucky Whisker"))}`
    );
    assert.deepEqual(saved(), [{ id: "0:item0", on: true }]);
    assert.deepEqual(commands.slice(since), [["automation shops", true]]);
    assert.deepEqual(startup(), ["automation shops"]);
    await until(
        () => text(byClass(row(shops, "Shops"), "automation-row__status")[0]) !== "Off",
        "the tab's own switch row to show it on"
    );

    // With Shops on, another item doesn't run the cheat again; switching items off leaves Shops on.
    await checkbox(pickRow("Lucky Whisker")).listeners.change({ target: { checked: false } });
    await checkbox(pickRow("Royal Pebble")).listeners.change({ target: { checked: true } });
    await until(() => saved().some(({ id, on }) => id === "1:item3" && on), "the second item to save");
    await settle();
    assert.deepEqual(commands.slice(since), [["automation shops", true]]);
    assert.equal(shopsOn(), true);
    await checkbox(pickRow("Royal Pebble")).listeners.change({ target: { checked: false } });
    await until(() => !saved().length, "the item to save off");
    assert.equal(shopsOn(), true, "items keep their own switches; the overview stops Shops");
});

test("an item's switch and stop-at save the shop list to the game and the config file", async () => {
    const savesBefore = saves.length;
    await checkbox(pickRow("Lucky Whisker")).listeners.change({ target: { checked: true } });
    await until(() => saves.length > savesBefore, "the switch to save");
    assert.deepEqual(saved(), [{ id: "0:item0", on: true }]);

    await typeStopAt("Lucky Whisker", "250");
    assert.deepEqual(saved(), [{ id: "0:item0", on: true, stopAt: 250 }]);
    await until(() => fileShops()?.[0]?.stopAt === 250, "the file save");
    assert.deepEqual(fileShops(), [{ id: "0:item0", on: true, stopAt: 250 }]);

    // A switched-off item keeps its stop-at; an empty stop-at is no limit.
    await checkbox(pickRow("Lucky Whisker")).listeners.change({ target: { checked: false } });
    await until(() => !saved()[0].on, "the switch to save");
    assert.deepEqual(saved(), [{ id: "0:item0", on: false, stopAt: 250 }]);
    await typeStopAt("Lucky Whisker", "");
    assert.deepEqual(saved(), [], "nothing left to keep");
    assert.equal(field("Lucky Whisker").attributes.placeholder, "No limit");
});

test("a save the game refuses puts the switch back and says why at the row", async () => {
    refuseUpdate = true;
    const box = checkbox(pickRow("Tiny Spark"));
    await box.listeners.change({ target: { checked: true } });
    await until(() => /save-state--error/.test(saveState("Tiny Spark")), "the row to show the failure");
    assert.equal(box.checked, false);
    assert.match(text(pickRow("Tiny Spark")), /busy/);
    refuseUpdate = false;
});

test("a stop-at that isn't a whole number is refused at its field and nothing is saved", async () => {
    const before = updates.length;
    const input = field("Royal Pebble");
    input.listeners.input({ target: { value: "-5" } });
    metric("Royal Pebble").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => /save-state--error/.test(saveState("Royal Pebble")), "the field to refuse");
    assert.equal(updates.length, before);
    assert.match(text(pickRow("Royal Pebble")), /whole number/);

    // Escape puts the saved value back.
    metric("Royal Pebble").listeners.keydown({ key: "Escape", target: input, preventDefault() {} });
    await settle();
    assert.doesNotMatch(saveState("Royal Pebble"), /save-state--error/);
});

test("quick switch flips save one after another, so the file keeps the last choice", async () => {
    const box = checkbox(pickRow("Golden Bramble"));
    const flips = [true, false, true].map((checked) => box.listeners.change({ target: { checked } }));
    await Promise.all(flips);
    await until(() => /save-state--success/.test(saveState("Golden Bramble")), "the saves to end");
    await queueIdle();
    assert.deepEqual(saved(), [{ id: "1:item5", on: true }]);
    assert.deepEqual(fileShops(), [{ id: "1:item5", on: true }], "the file keeps the last choice too");
    assert.equal(box.checked, true);
});

test("Shops: Enable all switches every item on in one click and one save, and Shops with them", async () => {
    await switchAutomation("account.automation.shops", false);
    const before = updates.length;
    await button(shops, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => shopsOn() && updates.length > before && !button(shops, "Enable all"), "every item to go on");
    assert.equal(updates.length, before + 1, "one save");
    const total = w1Items();
    assert.equal(saved().length, total);
    assert.ok(saved().every(({ on }) => on));
    assert.deepEqual(startup(), ["automation shops"]);
});

test("Shops: Disable all asks in the tray, then switches every item off and keeps stop-ats", async () => {
    // Its own items on, so it runs alone too (--test-name-pattern).
    await checkbox(pickRow("Velvet Stone")).listeners.change({ target: { checked: true } });
    await until(() => saved().some(({ id, on }) => id === "1:item7" && on), "Velvet Stone to switch on");
    await typeStopAt("Velvet Stone", "40");
    const disable = button(shops, "Disable all");
    const before = updates.length;
    await disable.listeners.click({ preventDefault() {} });
    await settle();
    assert.match(text(shops), /Disable \d+ shop items? in World 1\?/, "the tray's line asks");
    assert.equal(updates.length, before, "asking saves nothing");

    await answerYes(shops);
    await until(() => updates.length > before, "the items to switch off");
    await settle();
    assert.deepEqual(saved(), [{ id: "1:item7", on: false, stopAt: 40 }]);
    assert.equal(shopsOn(), true, "only the overview stops Shops itself");
    await switchAutomation("account.automation.shops", false);
});

// Lumi's pick (#205): like every other page's tools, Shops' act on the open tab, a world.
test("Shops: Enable all and Disable all act on the open world only, as the tray's line says", async () => {
    const tab = (label) => byClass(shops, "tabbed-list__tab").find((node) => text(node).trim() === label);
    await tab("World 2").listeners.click({ preventDefault() {} });
    await settle();
    const w2 = itemsOf(1);
    assert.ok(w2 > 0 && w2 < byClass(shops, "press-tile").length, "W2 holds some of the items");
    assert.match(text(shops), new RegExp(`All ${w2} shop items? in World 2`));
    const before = updates.length;
    await button(shops, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => updates.length > before && button(shops, "Disable all"), "W2's items to go on");
    const switchedOn = saved().filter(({ on }) => on);
    assert.equal(switchedOn.length, w2, "only W2's items went on");
    await button(shops, "Disable all").listeners.click({ preventDefault() {} });
    await settle();
    assert.ok(
        text(shops).includes(`Disable ${w2} shop item${w2 === 1 ? "" : "s"} in World 2?`),
        "the tray's line asks"
    );
    await answerYes(shops);
    await until(() => !saved().some(({ on }) => on), "W2's items to go off");
    await tab("World 1").listeners.click({ preventDefault() {} });
    await settle();
    await switchAutomation("account.automation.shops", false);
});

// CodeRabbit's review of #105.
const ui = await importRepo("src/ui/components/views/account/automation.js");
const { fetchConfig, saveConfigPart } = await importRepo("src/ui/services/api.js");
const heldShops = async () => (await fetchConfig()).cheatConfig.automation.shops;
const gameShops = async () => others(await heldShops());
const statusOf = (root) => text(byClass(row(root, "Shops"), "automation-row__status")[0]);
const freshPicks = async () => {
    const picks = ui.createAutomationPicks("shops");
    picks.sync(await heldShops());
    return picks;
};

test("review: a startup change and an item save that overlap both reach the config file", async () => {
    await ui.switchAutomation("automation shops", false);
    const picks = await freshPicks();
    slowSave = 20;
    await Promise.all([ui.switchAutomation("automation shops", true), picks.set("0:item1", { stopAt: 7 })]);
    slowSave = 0;
    assert.deepEqual(fileStartup, ["automation shops"], "the item save didn't write back the old startup list");
    assert.ok(
        fileShops().some(({ id, stopAt }) => id === "0:item1" && stopAt === 7),
        "and the startup change didn't lose the item's stop-at"
    );
    await picks.set("0:item1", { stopAt: null });
    await ui.switchAutomation("automation shops", false);
});

test("#465: a startup switch can't put back the list a Settings save or a restore wrote while it read", async () => {
    await ui.switchAutomation("automation shops", false);
    const before = [...fileStartup];
    slowSave = 20;
    // The restore is asked for first and reaches the file while the switch reads the list.
    await Promise.all([
        saveConfigPart(() => ({ startupCheats: ["restored"] })),
        ui.switchAutomation("automation shops", true),
    ]);
    slowSave = 0;
    assert.deepEqual(fileStartup, ["restored", "automation shops"]);
    await ui.switchAutomation("automation shops", false);
    await saveConfigPart(() => ({ startupCheats: before }));
});

test("review: a failed save doesn't undo an edit made after it", async () => {
    const picks = await freshPicks();
    slowUpdate = 20;
    refuseNextUpdates = 1;
    const first = picks.set("0:item1", { stopAt: 10 }).catch((error) => error);
    const second = picks.set("0:item1", { stopAt: 20 });
    assert.match((await first).message, /busy/);
    await second;
    slowUpdate = 0;
    assert.equal(picks.get("0:item1").stopAt.val, 20);
    assert.ok(saved().some(({ id, stopAt }) => id === "0:item1" && stopAt === 20));
    await picks.set("0:item1", { stopAt: null });
});

// #412: Shops goes on, now and at start, before the item is sent; a file that can't save stops it there.
test("review: a file that can't save Shops' start keeps the item off, and says why", async () => {
    await ui.switchAutomation("automation shops", false);
    failSave = true;
    const box = checkbox(pickRow("Tiny Spark"));
    await box.listeners.change({ target: { checked: true } });
    await until(() => /save-state--error/.test(saveState("Tiny Spark")), "the row to show the failure");
    assert.match(text(pickRow("Tiny Spark")), /disk is full/);
    assert.ok(
        !(await gameShops()).some(({ id, on }) => id === "0:item2" && on),
        "the item isn't sent while Shops isn't in the startup cheats"
    );
    assert.equal(box.checked, false, "so the switch goes back off");
    assert.equal(shopsOn(), true, "Shops runs now; the same click puts it in the startup cheats");

    // The overview's switch: the game runs Shops, the file didn't save; the row says both.
    await checkbox(row(overview, "Shops")).listeners.change({ target: { checked: true } });
    await until(() => /disk is full/.test(text(row(overview, "Shops"))), "the overview row to say why");
    assert.equal(shopsOn(), true);
    await until(() => statusOf(overview) !== "Off", "the overview row to show Shops running");
    failSave = false;
    await checkbox(pickRow("Tiny Spark")).listeners.change({ target: { checked: true } });
    await until(() => saved().some(({ id, on }) => id === "0:item2" && on), "the same click to send the item");
    assert.deepEqual(startup(), ["automation shops"], "with Shops in the startup cheats");
    await checkbox(pickRow("Tiny Spark")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id }) => id === "0:item2"), "the item to switch off");
    await ui.switchAutomation("automation shops", false);
});

test("review: a stop-at typed while the last one saves is saved after it", async () => {
    slowUpdate = 30;
    const input = field("Lucky Whisker");
    input.listeners.input({ target: { value: "10" } });
    metric("Lucky Whisker").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await settle(5);
    input.listeners.input({ target: { value: "20" } });
    metric("Lucky Whisker").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => saved().some(({ id, stopAt }) => id === "0:item0" && stopAt === 20), "20 to save");
    slowUpdate = 0;
    await settle(80);
    assert.equal(saved().find(({ id }) => id === "0:item0").stopAt, 20);
    await typeStopAt("Lucky Whisker", "");
});

test("review: an overview bulk switch that fails part-way shows what the game now runs", async () => {
    // Another test switched Shops off behind the overview's back; Refresh reads it again.
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => button(overview, "Enable all"), "Enable all");
    failSave = true;
    await button(overview, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => /disk is full/.test(text(overview)), "the bulk failure to be said");
    failSave = false;
    assert.equal(shopsOn(), true);
    await until(() => statusOf(overview) !== "Off", "the row to show Shops running");
    await ui.switchAutomation("automation shops", false);
});

test("review: an item switched on while Shops already runs still puts Shops in the startup cheats", async () => {
    switchAutomation("account.automation.shops", true); // on in the game only, say from the Cheats page
    fileStartup = [];
    const since = commands.length;
    await checkbox(pickRow("Royal Pebble")).listeners.change({ target: { checked: true } });
    await until(() => fileStartup.includes("automation shops"), "Shops to be in the startup cheats");
    assert.deepEqual(commands.slice(since), [], "the cheat doesn't run again");
    await checkbox(pickRow("Royal Pebble")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id }) => id === "1:item3"), "the item to switch off");
    await ui.switchAutomation("automation shops", false);
});

test("review: a refresh that read the config before an item saved doesn't put the old picks back", async () => {
    // One queue: the item's save waits for the Refresh ahead of it, and the Refresh's (older) read is dropped.
    let release;
    holdNextConfigRead = new Promise((resolve) => (release = resolve));
    try {
        await until(() => button(shops, "Refresh"), "Refresh");
        const asked = configAsked;
        void button(shops, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => configAsked > asked, "the Refresh's config read to be held");
        const sent = updates.length;
        void checkbox(pickRow("Grand Drift")).listeners.change({ target: { checked: true } });
        await handled();
        assert.equal(updates.length, sent, "the save waits for the read queued before it");
    } finally {
        release();
    }
    await until(() => fileShops()?.some(({ id, on }) => id === "0:item1" && on), "the item to save");
    // The next save carries the whole list: Grand Drift must still be in it.
    await checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: true } });
    await until(() => saved().some(({ id }) => id === "1:item4"), "the second item to save");
    assert.ok(
        saved().some(({ id, on }) => id === "0:item1" && on),
        "Grand Drift kept"
    );
    await button(shops, "Disable all").listeners.click({ preventDefault() {} });
    await answerYes(shops);
    await until(() => !saved().some(({ on }) => on), "everything off");
    await ui.switchAutomation("automation shops", false);
});

test("review: with every item on and Shops off, Enable all still switches Shops on", async () => {
    await until(() => button(shops, "Enable all"), "Enable all");
    await button(shops, "Enable all").listeners.click({ preventDefault() {} });
    const total = w1Items();
    await until(
        () => shopsOn() && saved().length === total && saved().every(({ on }) => on),
        "every item and Shops on"
    );
    await until(() => button(shops, "Refresh"), "Refresh, once the bulk save ends");
    await ui.switchAutomation("automation shops", false);
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => button(shops, "Enable all"), "Enable all to be available with Shops off");
    await button(shops, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => shopsOn() && button(shops, "Disable all"), "Shops to go on, and the bulk save to end");
    await button(shops, "Disable all").listeners.click({ preventDefault() {} });
    await answerYes(shops);
    await until(() => !saved().some(({ on }) => on), "everything off");
    await ui.switchAutomation("automation shops", false);
});

// CodeRabbit's second review of #105.
test("review 2: an Off clicked while an On is still answering leaves the automation off, now and at start", async () => {
    await ui.switchAutomation("automation shops", false);
    slowOnAnswer = 40;
    const on = ui.switchAutomation("automation shops", true);
    await settle(5);
    const off = ui.switchAutomation("automation shops", false);
    await Promise.all([on, off]);
    slowOnAnswer = 0;
    assert.equal(shopsOn(), false);
    assert.deepEqual(fileStartup, [], "the On's startup change didn't land after the Off");
});

test("review 2: a refused save goes back to what the game took, not to an older edit", async () => {
    const picks = await freshPicks();
    slowUpdate = 10;
    // Each save sends only its own edit: the first (10) is taken, the second (20) is refused.
    refuseUpdateNumber = updates.length + 2;
    const first = picks.set("0:item1", { stopAt: 10 });
    const second = picks.set("0:item1", { stopAt: 20 }).catch((error) => error);
    await first;
    assert.match((await second).message, /busy/);
    slowUpdate = 0;
    refuseUpdateNumber = null;
    assert.ok(
        (await gameShops()).some(({ id, stopAt }) => id === "0:item1" && stopAt === 10),
        "the game has 10"
    );
    assert.equal(picks.get("0:item1").stopAt.val, 10, "so the field shows 10");
    await picks.set("0:item1", { stopAt: null });
});

test("review 2: an overview read that started before a switch doesn't put the old state back", async () => {
    await ui.switchAutomation("automation shops", false);
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(overview) === "Off", "the overview to read Shops off");
    let releaseRead;
    let releaseOn;
    holdNextListRead = new Promise((resolve) => (releaseRead = resolve));
    holdNextOn = new Promise((resolve) => (releaseOn = resolve)); // the switch, once its turn comes, waits here
    try {
        const asked = listAsked;
        void button(overview, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => listAsked > asked, "the Refresh's read to be held");
        const toggled = commands.length;
        void checkbox(row(overview, "Shops")).listeners.change({ target: { checked: true } });
        await handled();
        assert.notEqual(statusOf(overview), "Off", "the click shows at once");
        const answered = listAnswered;
        releaseRead();
        await until(() => listAnswered > answered && commands.length > toggled, "the read, then the switch's turn");
        await handled();
        assert.notEqual(statusOf(overview), "Off", "the read queued before the click (Off) doesn't put it back");
    } finally {
        releaseRead();
        releaseOn();
    }
    await queueIdle();
    assert.equal(shopsOn(), true);
    assert.notEqual(statusOf(overview), "Off");
    await ui.switchAutomation("automation shops", false);
});

// CodeRabbit's third review of #105, and the same mistakes elsewhere on the pages.
test("review 3: two refused saves leave the stop-at at what the game holds, not at the first edit", async () => {
    const picks = await freshPicks();
    assert.equal(picks.get("0:item1").stopAt.val, null);
    slowUpdate = 10;
    refuseNextUpdates = 2;
    const first = picks.set("0:item1", { stopAt: 10 }).catch((error) => error);
    const second = picks.set("0:item1", { stopAt: 20 }).catch((error) => error);
    await Promise.all([first, second]);
    slowUpdate = 0;
    assert.ok(!(await gameShops()).some(({ id }) => id === "0:item1"), "the game took neither");
    assert.equal(picks.get("0:item1").stopAt.val, null, "so the field shows no limit");
});

test("review 3: after the file failed, Enter on the same stop-at saves it to the file", async () => {
    failSave = true;
    await typeStopAt("Lucky Whisker", "10");
    assert.match(text(pickRow("Lucky Whisker")), /disk is full/);
    failSave = false;
    const before = saves.length;
    const input = field("Lucky Whisker");
    metric("Lucky Whisker").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(
        () => saves.length > before,
        () => `the file save, not ${saveState("Lucky Whisker")}`
    );
    assert.ok(fileShops().some(({ id, stopAt }) => id === "0:item0" && stopAt === 10));
    await typeStopAt("Lucky Whisker", "");
});

// #412: Shops goes on before the items are sent; a file that can't save its start stops the items there.
test("review 3 sibling: Shops' Enable all starts Shops but sends no item when the file can't save", async () => {
    await ui.switchAutomation("automation shops", false);
    failSave = true;
    await until(() => button(shops, "Enable all"), "Enable all");
    await button(shops, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => /disk is full/.test(text(shops)), "the failure to be said");
    failSave = false;
    assert.equal(shopsOn(), true, "Shops runs; Enable all again puts it in the startup cheats");
    assert.ok(!(await gameShops()).some(({ on }) => on), "no item is sent");
    await ui.switchAutomation("automation shops", false);
});

test("review 3 sibling: the overview's Enable all puts a running automation back in the startup cheats", async () => {
    switchAutomation("account.automation.shops", true); // running, but its startup save failed earlier
    fileStartup = [];
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => button(overview, "Enable all"), "Enable all, though Shops runs");
    await button(overview, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => fileStartup.includes("automation shops"), "Shops to be in the startup cheats");
    await ui.switchAutomation("automation shops", false);
});

test("review 3 sibling: the overview's Disable all stops every automation, even after one's file save fails", async () => {
    // A second automation, so the bulk switch has one after the failing one.
    await testKit();
    switchAutomation("account.automation.shops", true);
    switchAutomation("test.kit", true);
    fileStartup = ["automation shops", "automation testkit"];
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => row(overview, "Test kit") && button(overview, "Disable all"), "both rows and Disable all");
    failSave = true;
    await button(overview, "Disable all").listeners.click({ preventDefault() {} });
    await answerYes(overview);
    await until(() => /disk is full/.test(text(overview)), "the failure to be said");
    failSave = false;
    const on = () =>
        getAutomations()
            .filter(({ on }) => on)
            .map(({ id }) => id);
    await until(
        () => !on().length,
        () => `every automation to stop, not ${on()}`
    );
    switchAutomation("test.kit", false);
});

// PR #323 review: a switch flipped on while Disable all asked was stopped too, without a question.
test("review: a switch flipped while the overview's Disable all asks makes it ask again", async () => {
    await testKit();
    switchAutomation("account.automation.shops", true);
    switchAutomation("test.kit", false);
    fileStartup = ["automation shops"];
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => row(overview, "Test kit") && button(overview, "Disable all"), "both rows and Disable all");
    await button(overview, "Disable all").listeners.click({ preventDefault() {} });
    await settle();
    assert.ok(text(overview).includes("Disable 1 automation, now and at start?"));
    const since = commands.length;
    // Shown at once, before its step and the page's read after it end.
    void checkbox(row(overview, "Test kit")).listeners.change({ target: { checked: true } });
    await answerYes(overview);
    await settle();
    assert.ok(text(overview).includes("Disable 2 automations, now and at start?"), "it asks again");
    assert.ok(!commands.slice(since).some(([, on]) => on === false), "nothing stopped yet");
    await answerYes(overview);
    await until(() => !getAutomations().some(({ on }) => on), "both to stop");
});

// #321 (from #323): Disable all stopped every running automation, also one the question didn't name (switched on in
// the game after the page read its list). It stops only the ones it asked about.
test("the overview's Disable all stops only the automations its question named", async () => {
    await testKit();
    switchAutomation("account.automation.shops", true);
    switchAutomation("test.kit", false);
    fileStartup = ["automation shops"];
    await settle();
    await until(() => button(overview, "Refresh"), "the page's last read to end");
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => row(overview, "Test kit") && button(overview, "Disable all"), "both rows and Disable all");
    await button(overview, "Disable all").listeners.click({ preventDefault() {} });
    await settle();
    assert.ok(text(overview).includes("Disable 1 automation, now and at start?"));
    // Meanwhile the game starts Test kit; the page hasn't read it yet.
    switchAutomation("test.kit", true);
    await answerYes(overview);
    await until(() => !getAutomations().some(({ id, on }) => id === "account.automation.shops" && on), "Shops to stop");
    await settle();
    assert.ok(
        getAutomations().some(({ id, on }) => id === "test.kit" && on),
        "Test kit, which it didn't ask about, keeps running"
    );
    switchAutomation("test.kit", false);
});

// A second reader's review of 99dacf9: each sequence it reproduced.
const fieldText = (name) => {
    const input = field(name);
    return String(input.value ?? input.attributes.value ?? "");
};

test("reader: a stop-at typed while a refused save is still answering is saved after it", async () => {
    await ui.switchAutomation("automation shops", false);
    slowUpdate = 30;
    refuseNextUpdates = 1;
    const input = field("Lucky Whisker");
    input.listeners.input({ target: { value: "10" } });
    metric("Lucky Whisker").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    const before = updates.length;
    await until(() => updates.length > before, "10 to be sent");
    input.listeners.input({ target: { value: "20" } });
    metric("Lucky Whisker").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    // Saved to the file means the game took it first.
    await until(
        () => fileShops()?.some(({ id, stopAt }) => id === "0:item0" && stopAt === 20),
        () => `20 to be saved, field shows "${fieldText("Lucky Whisker")}"`
    );
    slowUpdate = 0;
    assert.ok((await gameShops()).some(({ id, stopAt }) => id === "0:item0" && stopAt === 20));
    await typeStopAt("Lucky Whisker", "");
    await ui.switchAutomation("automation shops", false);
});

test("reader: a refused save elsewhere leaves text typed (not yet entered) in another field", async () => {
    field("Golden Bramble").listeners.input({ target: { value: "33" } });
    refuseNextUpdates = 1;
    await checkbox(pickRow("Tiny Spark")).listeners.change({ target: { checked: true } });
    await until(() => /save-state--error/.test(saveState("Tiny Spark")), "the refusal (said after the read-back)");
    assert.equal(fieldText("Golden Bramble"), "33");
    metric("Golden Bramble").listeners.keydown({ key: "Escape", target: field("Golden Bramble"), preventDefault() {} });
});

// #412: Shops goes on before the item is sent, so an item the game refuses leaves it on (with no item, it does nothing).
test("reader: an item switched on starts Shops, now and at start, even when the game refuses the item", async () => {
    await ui.switchAutomation("automation shops", false);
    const picks = ui.createAutomationPicks("shops", { cheat: "automation shops" });
    picks.sync(await heldShops());
    refuseNextUpdates = 1;
    await assert.rejects(picks.set("0:item2", { on: true }), /busy/);
    assert.ok(!(await gameShops()).some(({ id, on }) => id === "0:item2" && on), "the game runs no item");
    assert.equal(shopsOn(), true);
    assert.ok(fileStartup.includes("automation shops"));
    await ui.switchAutomation("automation shops", false);
});

test("reader: the Shops tab's own switch shows Shops running after an item's file save failed", async () => {
    await ui.switchAutomation("automation shops", false);
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(shops) === "Off", "the tab to read Shops off");
    failSave = true;
    await checkbox(pickRow("Tiny Spark")).listeners.change({ target: { checked: true } });
    await until(() => /disk is full/.test(text(pickRow("Tiny Spark"))), "the failure");
    failSave = false;
    assert.equal(shopsOn(), true);
    await until(
        () => statusOf(shops) !== "Off",
        () => `the tab's switch to show Shops on, not ${statusOf(shops)}`
    );
    assert.equal(checkbox(pickRow("Tiny Spark")).checked, false, "the item isn't on");
    await ui.switchAutomation("automation shops", false);
});

test("reader: an item switched on just after Shops' Off leaves Shops on now and at start", async () => {
    await ui.switchAutomation("automation shops", true);
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(shops) !== "Off", "the tab to read Shops on");
    let release;
    holdNextOff = new Promise((resolve) => (release = resolve));
    try {
        const asked = commands.length;
        void checkbox(row(shops, "Shops")).listeners.change({ target: { checked: false } });
        await until(() => commands.length > asked, "the Off to reach the game and be held");
        const sent = updates.length;
        void checkbox(pickRow("Royal Pebble")).listeners.change({ target: { checked: true } });
        await handled();
        assert.equal(updates.length, sent, "the item's save waits behind the held Off");
        assert.equal(shopsOn(), true, "the Off isn't applied yet");
    } finally {
        release();
    }
    await until(() => /save-state--success/.test(saveState("Royal Pebble")) && shopsOn(), "the item, then Shops on");
    assert.ok(fileStartup.includes("automation shops"), "the item, clicked last, puts Shops back at start too");
    await checkbox(pickRow("Royal Pebble")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "1:item3" && on), "the item off");
    await ui.switchAutomation("automation shops", false);
});
test("reader: a refused switch shows off with its reason, and a save elsewhere doesn't send it again", async () => {
    refuseNextUpdates = 1;
    await checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: true } });
    await until(() => /save-state--error/.test(saveState("Sleepy Fang")), "the refusal");
    assert.match(text(pickRow("Sleepy Fang")), /busy/);
    await typeStopAt("Royal Pebble", "7");
    assert.ok(!(await gameShops()).some(({ id, on }) => id === "1:item4" && on), "Sleepy Fang stays off");
    assert.match(saveState("Sleepy Fang"), /save-state--error/, "and keeps saying why");
    await typeStopAt("Royal Pebble", "");
});

test("reader: an item's file failure goes once a later save writes the file", async () => {
    failSave = true;
    await checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: true } });
    await until(() => /disk is full/.test(text(pickRow("Sleepy Fang"))), "the file failure");
    failSave = false;
    await typeStopAt("Royal Pebble", "7");
    // The file save comes after the game's answer: wait for it, not for a fixed time.
    await until(() => fileShops().some(({ id, on }) => id === "1:item4" && on), "the file to have it now");
    await until(() => !/save-state--error/.test(saveState("Sleepy Fang")), "its file failure to go");
    await checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "1:item4" && on), "Sleepy Fang off");
    await typeStopAt("Royal Pebble", "");
    await ui.switchAutomation("automation shops", false);
});

test("reader: an older switch's failure isn't said once a newer switch worked", async () => {
    await ui.switchAutomation("automation shops", true);
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(overview) !== "Off", "the overview to read Shops on");
    slowOffBefore = 40;
    failNextToggle = true;
    const box = checkbox(row(overview, "Shops"));
    const asked = commands.length;
    const reads = listAnswered;
    const configs = configAnswered;
    void box.listeners.change({ target: { checked: false } });
    await until(() => commands.length > asked, "the Off to reach the game");
    void box.listeners.change({ target: { checked: true } });
    // Each switch reads the list and the config back after it ends (the On also reads the config for its startup
    // change): every read answered means both switches are done.
    await until(
        () => shopsOn() && listAnswered >= reads + 2 && configAnswered >= configs + 3,
        "both switches and their read-backs"
    );
    await handled();
    slowOffBefore = 0;
    assert.equal(shopsOn(), true);
    assert.doesNotMatch(text(row(overview, "Shops")), /cheat broke/);
    await ui.switchAutomation("automation shops", false);
});

test("reader: the Shops tab's switch read that a newer one overtook is dropped", async () => {
    await ui.switchAutomation("automation shops", false);
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(shops) === "Off", "the tab to read Shops off");
    let release;
    let releaseOn;
    holdNextListRead = new Promise((resolve) => (release = resolve));
    holdNextOn = new Promise((resolve) => (releaseOn = resolve)); // the switch, once its turn comes, waits here
    try {
        const asked = listAsked;
        void button(shops, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => listAsked > asked, "the Refresh's read to be held");
        void checkbox(row(shops, "Shops")).listeners.change({ target: { checked: true } });
        await handled();
        assert.notEqual(statusOf(shops), "Off", "the click shows at once");
        const answered = listAnswered;
        const toggled = commands.length;
        release();
        await until(
            () => listAnswered > answered && commands.length > toggled,
            "the older read, then the switch's turn"
        );
        await handled();
        assert.equal(shopsOn(), false, "the switch hasn't applied yet");
        assert.notEqual(statusOf(shops), "Off", "the older read (Off) doesn't replace the click");
    } finally {
        release();
        releaseOn();
    }
    await queueIdle();
    assert.equal(shopsOn(), true);
    await until(() => statusOf(shops) !== "Off", "the switch's own read to show Shops on");
    await ui.switchAutomation("automation shops", false);
});

// Found walking the four questions over every await after the reader's review.
// The item's save is held until it reaches the game: Shops' start before it reads the config too (#412).
const refuseWithReadBackFailing = async (name) => {
    let release;
    holdNextUpdate = new Promise((resolve) => (release = resolve));
    refuseNextUpdates = 1;
    const sent = updates.length;
    void checkbox(pickRow(name)).listeners.change({ target: { checked: true } });
    await until(() => updates.length > sent, "the item's save to reach the game and be held");
    failNextConfigRead = true; // the read-back after the refusal
    release();
};

test("walk: a refused save whose read-back fails still says why the save failed", async () => {
    await refuseWithReadBackFailing("Pink Headband");
    await until(() => /save-state--error/.test(saveState("Pink Headband")), "the failure");
    assert.match(text(pickRow("Pink Headband")), /busy/, "the refusal, not the read");
    failNextConfigRead = false;
});

test("walk: a switch that fails says why, even when reading the game back fails too", async () => {
    await ui.switchAutomation("automation shops", false);
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(shops) === "Off", "the tab to read Shops off");
    failNextToggle = true;
    failNextListRead = true; // the Shops tab's read-back after the switch
    await checkbox(row(shops, "Shops")).listeners.change({ target: { checked: true } });
    await until(() => /cheat broke|didn't answer/.test(text(row(shops, "Shops"))), "a failure to be said");
    assert.match(text(row(shops, "Shops")), /cheat broke/, "the switch's own failure");
    failNextListRead = false;
});

// CodeRabbit's fourth review of #105, on the one-queue structure.
test("round 4: Shops switched off after an item was switched on stays off", async () => {
    await ui.switchAutomation("automation shops", true);
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(shops) !== "Off", "the tab to read Shops on");
    let release;
    holdNextUpdate = new Promise((resolve) => (release = resolve));
    try {
        const sent = updates.length;
        void checkbox(pickRow("Grand Drift")).listeners.change({ target: { checked: true } });
        await until(() => updates.length > sent, "the item's save to reach the game and be held");
        void checkbox(row(shops, "Shops")).listeners.change({ target: { checked: false } });
        await handled();
    } finally {
        release();
    }
    await queueIdle();
    assert.equal(shopsOn(), false, "the Off, clicked after the item, wins");
    assert.ok(!fileStartup.includes("automation shops"), "and at start");
    await checkbox(pickRow("Grand Drift")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "0:item1" && on), "the item off");
});

test("round 4: a refused item whose read-back fails says the refusal; Shops went on before it", async () => {
    await ui.switchAutomation("automation shops", false);
    await refuseWithReadBackFailing("Golden Bramble");
    await until(() => /save-state--error/.test(saveState("Golden Bramble")), "the refusal");
    failNextConfigRead = false;
    assert.match(text(pickRow("Golden Bramble")), /busy/, "the refusal is said");
    assert.equal(shopsOn(), true, "Shops went on before the item was sent (#412)");
    await ui.switchAutomation("automation shops", false);
});

test("round 4: when the start and the file both fail, the item's row says the start failed", async () => {
    await ui.switchAutomation("automation shops", false);
    failSave = true;
    failNextToggle = true; // Shops' start
    await checkbox(pickRow("Velvet Stone")).listeners.change({ target: { checked: true } });
    await until(() => /save-state--error/.test(saveState("Velvet Stone")), "the failure");
    failSave = false;
    failNextToggle = false;
    assert.match(text(pickRow("Velvet Stone")), /cheat broke/, "Shops couldn't start, so the item wasn't sent (#412)");
    await checkbox(pickRow("Velvet Stone")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "1:item7" && on), "the item off");
});

test("round 4: when Shops can't start and its read-back fails too, the item's row says why it couldn't start", async () => {
    await ui.switchAutomation("automation shops", false);
    failNextToggle = true; // Shops' start
    failListReadAt = listAsked + 2; // ensureOn's own read works; the Shops tab's read-back after it fails
    await checkbox(pickRow("Lucky Whisker")).listeners.change({ target: { checked: true } });
    await until(() => /save-state--error/.test(saveState("Lucky Whisker")), "the failure");
    failListReadAt = null;
    failNextToggle = false;
    assert.match(text(pickRow("Lucky Whisker")), /cheat broke/, "the start's failure, not the read's");
    await checkbox(pickRow("Lucky Whisker")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "0:item0" && on), "the item off");
});

test("round 4: Enable all after switching one automation off switches it back on with the rest", async () => {
    await testKit();
    switchAutomation("account.automation.shops", true);
    switchAutomation("test.kit", false);
    fileStartup = ["automation shops"];
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => row(overview, "Test kit") && button(overview, "Enable all"), "both rows and Enable all");
    let release;
    holdNextOff = new Promise((resolve) => (release = resolve));
    try {
        const asked = commands.length;
        void checkbox(row(overview, "Shops")).listeners.change({ target: { checked: false } });
        await until(() => commands.length > asked, "the Off to reach the game and be held");
        await until(() => button(overview, "Enable all"), "Enable all");
        void button(overview, "Enable all").listeners.click({ preventDefault() {} });
        await handled();
    } finally {
        release();
    }
    await queueIdle();
    const on = getAutomations()
        .filter(({ on }) => on)
        .map(({ id }) => id)
        .sort();
    const every = getAutomations().filter(({ cheat }) => cheat.startsWith("automation "));
    assert.deepEqual(on, every.map(({ id }) => id).sort(), "Enable all, clicked after the Off, switches every one");
    assert.deepEqual(fileStartup.sort(), [...ALL_CHEATS, "automation testkit"].sort());
    for (const { id } of every) switchAutomation(id, false);
});

// A second reader's review of 9a3241c.
test("reader 2: a newer stop-at the game refuses on a row whose switch started Shops ends showing the refusal", async () => {
    await ui.switchAutomation("automation shops", false);
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(shops) === "Off", "the tab to read Shops off");
    let release;
    holdNextUpdate = new Promise((resolve) => (release = resolve));
    try {
        const sent = updates.length;
        void checkbox(pickRow("Tiny Spark")).listeners.change({ target: { checked: true } });
        await until(() => updates.length > sent, "the switch's save to reach the game and be held");
        refuseUpdateNumber = updates.length + 1; // the stop-at's save
        const input = field("Tiny Spark");
        input.listeners.input({ target: { value: "20" } });
        metric("Tiny Spark").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        await handled();
    } finally {
        release();
    }
    // The stop-at takes its turn on the row once the switch's write has ended: wait for the row's result.
    await until(() => updates.length >= refuseUpdateNumber, "the stop-at's save to reach the game after the switch");
    await until(
        () => !/save-state--loading/.test(saveState("Tiny Spark")),
        () => `the row's last write to end, not ${saveState("Tiny Spark")}`
    );
    await queueIdle();
    refuseUpdateNumber = null;
    assert.equal(shopsOn(), true, "the switch, taken, started Shops");
    assert.match(saveState("Tiny Spark"), /save-state--error/, "the newer stop-at's refusal is what the row shows");
    assert.match(text(pickRow("Tiny Spark")), /busy/);
    await checkbox(pickRow("Tiny Spark")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "0:item2" && on), "the item off");
    await ui.switchAutomation("automation shops", false);
});

// #412: an item is never left picked while its automation is off.
test("reader 2: with `cheat`, a switch that fails keeps the item off, and the same click again does both", async () => {
    await ui.switchAutomation("automation shops", false);
    const picks = ui.createAutomationPicks("shops", { cheat: "automation shops" });
    picks.sync(await heldShops());
    const sent = updates.length;
    failNextToggle = true;
    await assert.rejects(picks.set("0:item5", { on: true }), /cheat broke/);
    assert.equal(updates.length, sent, "the item isn't sent");
    assert.equal(picks.get("0:item5").on.val, false);
    assert.equal(shopsOn(), false);
    await picks.set("0:item5", { on: true });
    assert.ok(
        (await gameShops()).some(({ id, on }) => id === "0:item5" && on),
        "the game runs the item"
    );
    assert.equal(shopsOn(), true, "Shops goes on in the same step");
    assert.ok(fileStartup.includes("automation shops"), "and at start");
    await picks.set("0:item5", { on: false });
    await ui.switchAutomation("automation shops", false);
});

test("reader 2: on, then off before the save runs, saves each in turn and leaves the item off", async () => {
    await ui.switchAutomation("automation shops", false);
    const picks = ui.createAutomationPicks("shops", { cheat: "automation shops" });
    picks.sync(await heldShops());
    let release;
    const hold = new Promise((resolve) => (release = resolve));
    const ahead = ui.inTurn(() => hold); // a step ahead of the saves
    const first = picks.set("0:item5", { on: true });
    const second = picks.set("0:item5", { on: false });
    release();
    await Promise.all([ahead, first, second]);
    assert.ok(!(await gameShops()).some(({ id, on }) => id === "0:item5" && on), "the game runs no item");
    // Each click is its own step, as if clicked slowly: the On ran the item, so it started the automation, and the
    // Off leaves the automation on (an item's switch never stops it).
    assert.equal(shopsOn(), true);
    await ui.switchAutomation("automation shops", false);
});

test("reader 2: a read the game answers late is said, and a switch clicked meanwhile still wins", async () => {
    await ui.switchAutomation("automation shops", false);
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(overview) === "Off", "the overview to read Shops off");
    const timeout = ui.steps.timeoutMs;
    ui.steps.timeoutMs = 100;
    let release;
    let answered;
    const from = order.length;
    holdNextListRead = new Promise((resolve) => (release = resolve));
    try {
        await until(() => button(overview, "Refresh"), "Refresh");
        const asked = listAsked;
        void button(overview, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => listAsked > asked, "the Refresh's read to be held");
        await until(() => /still waiting/.test(text(overview)), "the overview to say the read is still waiting");
        void checkbox(row(overview, "Shops")).listeners.change({ target: { checked: true } });
        await handled();
        assert.notEqual(statusOf(overview), "Off", "the click shows at once");
    } finally {
        ui.steps.timeoutMs = timeout;
        answered = listAnswered;
        release();
    }
    // The late read (Off) lands before the switch runs: the row keeps the click, then shows what the switch did.
    await until(() => listAnswered > answered, "the held read to be answered");
    await handled();
    assert.notEqual(statusOf(overview), "Off", "the late read doesn't put Off back");
    await until(
        () => shopsOn() && !/still waiting/.test(text(overview)),
        () => `the switch to run and the outcomes to replace the notices, not ${text(overview)}`
    );
    const sequence = order.slice(from).map(([kind, , on]) => (kind === "toggle" ? `toggle ${on}` : kind));
    assert.ok(sequence.indexOf("list") < sequence.indexOf("toggle true"), "the switch ran after the late read ended");
    const reads = listAnswered;
    await until(() => button(overview, "Refresh"), "Refresh");
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => listAnswered > reads, "a new Refresh");
    await handled();
    assert.notEqual(statusOf(overview), "Off", "the new Refresh reads the On");
    assert.doesNotMatch(text(overview), /still waiting/);
    await ui.switchAutomation("automation shops", false);
});

test("reader 2: a new click on an automation's switch clears its last failure while the retry runs", async () => {
    await ui.switchAutomation("automation shops", true);
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(overview) !== "Off", "the overview to read Shops on");
    failNextToggle = true;
    await checkbox(row(overview, "Shops")).listeners.change({ target: { checked: false } });
    await until(() => /cheat broke/.test(text(row(overview, "Shops"))), "the failure to be said");
    let release;
    holdNextOff = new Promise((resolve) => (release = resolve));
    try {
        const asked = commands.length;
        void checkbox(row(overview, "Shops")).listeners.change({ target: { checked: false } });
        await until(() => commands.length > asked, "the retry to reach the game and be held");
        assert.doesNotMatch(text(row(overview, "Shops")), /cheat broke/, "the old failure goes when the retry starts");
    } finally {
        release();
    }
    await queueIdle();
    assert.equal(shopsOn(), false);
});

// CodeRabbit's fifth review of #105: each step sends what the game accepted plus its own change, and a step the game
// answers late holds the queue instead of letting a later step run under it.
const { updateSessionConfig } = await importRepo("src/ui/services/api.js");

test("round 5: an On the game answers after the deadline can't undo an Off clicked after it", async () => {
    await ui.switchAutomation("automation shops", false);
    const timeout = ui.steps.timeoutMs;
    ui.steps.timeoutMs = 100;
    let release;
    holdNextOnAnswer = new Promise((resolve) => (release = resolve));
    const notices = [];
    const from = order.length;
    let on;
    let off;
    try {
        on = ui.switchAutomation("automation shops", true, (notice) => notices.push(notice));
        await until(() => notices.length, "the On to say it is still waiting");
        assert.match(notices[0], /still waiting/);
        assert.equal(shopsOn(), true, "the game applied the On");
        off = ui.switchAutomation("automation shops", false);
    } finally {
        ui.steps.timeoutMs = timeout;
        release();
    }
    await Promise.all([on, off]);
    const sequence = order.slice(from).map(([kind, , value]) => (kind === "toggle" ? `toggle ${value}` : kind));
    assert.deepEqual(sequence, ["toggle true", "save", "toggle false", "save"], "the On ended before the Off began");
    assert.equal(shopsOn(), false);
    assert.ok(!fileStartup.includes("automation shops"), "the On's late startup change came before the Off, not after");
});

test("round 5: an item's save doesn't carry a switch queued after it", async () => {
    const picks = await freshPicks();
    let release;
    const hold = new Promise((resolve) => (release = resolve));
    const ahead = ui.inTurn(() => hold); // a step ahead of the saves
    const first = picks.set("0:item1", { stopAt: 9 });
    refuseUpdateNumber = updates.length + 2; // the switch's own save
    const second = picks.set("1:item5", { on: true }).catch((error) => error);
    release();
    await Promise.all([ahead, first]);
    assert.match((await second).message, /busy/);
    refuseUpdateNumber = null;
    const sentFirst = updates.at(-2).cheatConfig.automation.shops;
    assert.ok(!sentFirst.some(({ id }) => id === "1:item5"), "the stop-at's save sent only its own change");
    assert.ok(!(await gameShops()).some(({ id, on }) => id === "1:item5" && on), "the game doesn't run it");
    assert.ok(!fileShops().some(({ id, on }) => id === "1:item5" && on), "nor does the file");
    assert.equal(picks.get("1:item5").on.val, false);
    await picks.set("0:item1", { stopAt: null });
});

test("round 5: a refused item whose read-back fails isn't sent with a later save", async () => {
    const picks = await freshPicks();
    refuseNextUpdates = 1;
    failNextConfigRead = true; // the read-back after the refusal
    await assert.rejects(picks.set("1:item5", { on: true }), /busy/);
    failNextConfigRead = false;
    assert.equal(picks.get("1:item5").on.val, false, "it shows what the game had");
    await picks.set("0:item1", { stopAt: 4 });
    assert.ok(!saved().some(({ id }) => id === "1:item5"), "the later save doesn't send it");
    await picks.set("0:item1", { stopAt: null });
});

test("round 5: an edit made while a Refresh reads keeps what the Refresh read", async () => {
    // Another client switches Sleepy Fang on behind the page's back.
    await updateSessionConfig({
        cheatConfig: { automation: { shops: [...(await heldShops()), { id: "1:item4", on: true }] } },
    });
    let release;
    holdNextConfigRead = new Promise((resolve) => (release = resolve));
    try {
        await until(() => button(shops, "Refresh"), "Refresh");
        const asked = configAsked;
        void button(shops, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => configAsked > asked, "the Refresh's config read to be held");
        const input = field("Lucky Whisker");
        input.listeners.input({ target: { value: "15" } });
        metric("Lucky Whisker").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        await handled();
    } finally {
        release();
    }
    await until(() => saved().some(({ id, stopAt }) => id === "0:item0" && stopAt === 15), "the stop-at to save");
    assert.ok(
        saved().some(({ id, on }) => id === "1:item4" && on),
        "the save keeps Sleepy Fang, which the Refresh read"
    );
    assert.equal(checkbox(pickRow("Sleepy Fang")).attributes.checked, true, "and its switch shows it on");
    await checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "1:item4" && on), "Sleepy Fang off");
    await typeStopAt("Lucky Whisker", "");
    await ui.switchAutomation("automation shops", false);
});

test("round 5: a switch that fails, with the read after it failing too, doesn't keep the click", async () => {
    await ui.switchAutomation("automation shops", false);
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(shops) === "Off", "the tab to read Shops off");
    failNextToggle = true;
    failNextListRead = true; // the Shops tab's read-back after the switch
    const box = checkbox(row(shops, "Shops"));
    await box.listeners.change({ target: { checked: true } });
    await until(() => /cheat broke/.test(text(row(shops, "Shops"))), "the failure to be said");
    failNextListRead = false;
    assert.equal(box.checked, false, "the switch doesn't show the click as if it worked");
    assert.match(statusOf(shops), /unknown/i, "it may have switched, so it isn't known until a read");
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(shops) === "Off", "the next read to show it again");
});

test("round 5: a failed switch doesn't overwrite a newer click", async () => {
    await ui.switchAutomation("automation shops", false);
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(overview) === "Off", "the overview to read Shops off");
    let releaseOn;
    let releaseOff;
    holdNextOn = new Promise((resolve) => (releaseOn = resolve));
    holdNextOff = new Promise((resolve) => (releaseOff = resolve));
    failNextToggle = true; // the On
    const box = checkbox(row(overview, "Shops"));
    try {
        const asked = commands.length;
        void box.listeners.change({ target: { checked: true } });
        await until(() => commands.length > asked, "the On to reach the game and be held");
        void box.listeners.change({ target: { checked: false } });
        releaseOn();
        await until(() => commands.length > asked + 1, "the On to fail and the Off to reach the game");
        await handled();
        assert.equal(statusOf(overview), "Off", "the newer click shows, not the failed On");
        assert.equal(box.attributes.checked, false, "and so does the switch");
    } finally {
        releaseOn();
        releaseOff();
    }
    await queueIdle();
    assert.equal(shopsOn(), false);
    assert.equal(statusOf(overview), "Off");
    // Once both clicks' runs end, each sets the switch to what shows: the Off.
    await until(
        () => box.checked === false,
        () => `the switch to end off, not ${box.checked}`
    );
});

test("round 5: a stop-at that isn't a whole number is refused after the row's file failure went", async () => {
    failSave = true;
    await typeStopAt("Velvet Stone", "12");
    await until(() => /disk is full/.test(text(pickRow("Velvet Stone"))), "the file failure");
    failSave = false;
    await typeStopAt("Royal Pebble", "7"); // another row writes the file
    await until(() => !/save-state--error/.test(saveState("Velvet Stone")), "the file failure to go");
    const input = field("Velvet Stone");
    input.listeners.input({ target: { value: "-5" } }); // the field drops a "." as it is typed, not a "-"
    metric("Velvet Stone").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => /save-state--error/.test(saveState("Velvet Stone")), "the field to refuse -5");
    assert.match(text(pickRow("Velvet Stone")), /whole number/);
    metric("Velvet Stone").listeners.keydown({ key: "Escape", target: input, preventDefault() {} });
    await typeStopAt("Velvet Stone", "");
    await typeStopAt("Royal Pebble", "");
});

test("round 5 sweep: the overview's Disable all shows what the game answered when the read after it fails", async () => {
    await ui.switchAutomation("automation shops", true);
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(overview) !== "Off" && button(overview, "Disable all"), "the overview to read Shops on");
    await button(overview, "Disable all").listeners.click({ preventDefault() {} });
    failListReadAt = listAsked + 2; // the bulk switch's own read works; the page's read after it fails
    await answerYes(overview);
    await until(() => !shopsOn() && listAnswered >= failListReadAt, "the switch and the failed read");
    await queueIdle();
    failListReadAt = null;
    assert.equal(statusOf(overview), "Off", "the game answered the Off, so the row shows it");
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(overview) === "Off" && !/didn't answer/.test(text(overview)), "a read that works");
});

// A second reader's review of b47f9d7: the deadline is a notice while a step waits, and the outcome replaces it.
const lateBy = async (ms, body) => {
    const timeout = ui.steps.timeoutMs;
    ui.steps.timeoutMs = ms;
    try {
        return await body();
    } finally {
        ui.steps.timeoutMs = timeout;
    }
};

test("reader 3: a switch row says it is still waiting while the game hasn't answered, then shows the outcome", async () => {
    await ui.switchAutomation("automation shops", false);
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(overview) === "Off", "the overview to read Shops off");
    let release;
    holdNextOnAnswer = new Promise((resolve) => (release = resolve));
    try {
        await lateBy(100, async () => {
            void checkbox(row(overview, "Shops")).listeners.change({ target: { checked: true } });
            await until(() => /still waiting/.test(text(row(overview, "Shops"))), "the row to say it is still waiting");
        });
    } finally {
        release();
    }
    await until(
        () => !/still waiting/.test(text(row(overview, "Shops"))) && statusOf(overview) !== "Off",
        () => `the outcome to replace the notice, not ${text(row(overview, "Shops"))}`
    );
    await queueIdle();
    assert.doesNotMatch(text(row(overview, "Shops")), /still waiting/);
    assert.equal(shopsOn(), true);
    await ui.switchAutomation("automation shops", false);
});

test("reader 3: an item row says it is still waiting, then shows the save worked", async () => {
    let release;
    holdNextUpdate = new Promise((resolve) => (release = resolve));
    try {
        await lateBy(100, async () => {
            void checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: true } });
            await until(() => /still waiting/.test(text(pickRow("Sleepy Fang"))), "the row to say it is still waiting");
        });
    } finally {
        release();
    }
    await until(() => /save-state--success/.test(saveState("Sleepy Fang")), "the save to show it worked");
    assert.doesNotMatch(text(pickRow("Sleepy Fang")), /still waiting/);
    await checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "1:item4" && on), "Sleepy Fang off");
    await ui.switchAutomation("automation shops", false);
});

test("reader 3: an item row says it is still waiting, then why the game refused", async () => {
    let release;
    holdNextUpdate = new Promise((resolve) => (release = resolve));
    refuseUpdateNumber = updates.length + 1;
    try {
        await lateBy(100, async () => {
            void checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: true } });
            await until(() => /still waiting/.test(text(pickRow("Sleepy Fang"))), "the row to say it is still waiting");
        });
    } finally {
        release();
    }
    await until(() => /busy/.test(text(pickRow("Sleepy Fang"))), "the refusal to replace the notice");
    refuseUpdateNumber = null;
    assert.doesNotMatch(text(pickRow("Sleepy Fang")), /still waiting/);
    assert.match(saveState("Sleepy Fang"), /save-state--error/);
});

test("reader 3: Shops' Enable all says it is still waiting, then the notice goes when it worked", async () => {
    await ui.switchAutomation("automation shops", false);
    await until(() => button(shops, "Enable all"), "Enable all");
    let release;
    holdNextUpdate = new Promise((resolve) => (release = resolve));
    try {
        await lateBy(100, async () => {
            void button(shops, "Enable all").listeners.click({ preventDefault() {} });
            await until(() => /still waiting/.test(text(shops)), "the bar to say it is still waiting");
        });
    } finally {
        release();
    }
    await until(() => shopsOn() && !/still waiting/.test(text(shops)), "the outcome to replace the notice");
    await button(shops, "Disable all").listeners.click({ preventDefault() {} });
    await answerYes(shops);
    await until(() => !saved().some(({ on }) => on), "everything off");
    await ui.switchAutomation("automation shops", false);
});

test("reader 3: the overview's Enable all says it is still waiting, then the notice goes when it worked", async () => {
    await testKit(); // a second automation, so it runs alone too
    await ui.switchAutomation("automation shops", false);
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => button(overview, "Enable all"), "Enable all");
    let release;
    holdNextOnAnswer = new Promise((resolve) => (release = resolve));
    try {
        await lateBy(100, async () => {
            void button(overview, "Enable all").listeners.click({ preventDefault() {} });
            await until(() => /still waiting/.test(text(overview)), "the bar to say it is still waiting");
        });
    } finally {
        release();
    }
    await until(
        () => shopsOn() && !/still waiting/.test(text(overview)),
        () => `the outcome to replace the notice, not ${text(overview)}`
    );
    await queueIdle();
    assert.doesNotMatch(text(overview), /still waiting/);
    switchAutomation("account.automation.shops", false);
    switchAutomation("test.kit", false);
});

test("reader 3: a step waiting behind a late one says so too", async () => {
    let release;
    const hold = new Promise((resolve) => (release = resolve));
    const ahead = ui.inTurn(() => hold); // an earlier step the game hasn't answered
    const notices = [];
    const sent = commands.length;
    const behind = lateBy(100, () => ui.switchAutomation("automation shops", true, (notice) => notices.push(notice)));
    try {
        await until(() => notices.length, "the queued switch to say it is still waiting");
        assert.equal(commands.length, sent, "it hasn't run: it waits behind the earlier step");
    } finally {
        release(); // a failed check above must not leave the queue held for the tests after it
    }
    await Promise.all([ahead, behind]);
    assert.equal(shopsOn(), true);
    await ui.switchAutomation("automation shops", false);
});

// Leftovers the reader-3 fixes named: a wait isn't a failure, and a notice stays while any step is still late.
const failurePanel = (root) => text(byClass(root, "empty-state--failed")[0]);

test("reader 3: a slow Refresh says it is still waiting on the page's line, not under the read-failed title", async () => {
    await until(() => button(shops, "Refresh"), "Refresh");
    let release;
    holdNextListRead = new Promise((resolve) => (release = resolve));
    try {
        await lateBy(100, async () => {
            const asked = listAsked;
            void button(shops, "Refresh").listeners.click({ preventDefault() {} });
            await until(() => listAsked > asked, "the Refresh's read to be held");
            await until(
                () => byClass(shops, "said--line").some((line) => /still waiting/.test(text(line))),
                "the page's line to say it is still waiting"
            );
        });
        assert.doesNotMatch(failurePanel(shops), /still waiting/, "not under the read-failed title");
    } finally {
        release();
    }
    await until(() => !/still waiting/.test(text(shops)), "the read's end to clear the notice");
    assert.equal(failurePanel(shops), "Couldn't read the shops", "and the read-failed panel says nothing");
});

test("reader 3: an item row's notice stays while its second slow save still waits", async (t) => {
    // Also when the test fails, so the row queue tests below don't start on a full row.
    t.after(async () => {
        await checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: false } });
        await typeStopAt("Sleepy Fang", "");
        await until(() => !saved().some(({ id }) => id === "1:item4"), "Sleepy Fang cleared");
        await ui.switchAutomation("automation shops", false);
    });
    await ui.switchAutomation("automation shops", false);
    let releaseFirst;
    let releaseSecond;
    holdNextUpdate = new Promise((resolve) => (releaseFirst = resolve));
    const sent = updates.length;
    try {
        await lateBy(100, async () => {
            void checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: true } });
            await until(() => updates.length > sent, "the switch's save to reach the game and be held");
            const input = field("Sleepy Fang");
            input.listeners.input({ target: { value: "6" } });
            metric("Sleepy Fang").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
            await until(() => /still waiting/.test(text(pickRow("Sleepy Fang"))), "the row to say it is still waiting");
            await settle(ui.steps.timeoutMs); // the stop-at's own deadline too, not only the switch's
        });
        holdNextUpdate = new Promise((resolve) => (releaseSecond = resolve));
        releaseFirst();
        await until(() => updates.length > sent + 1, "the switch to end and the stop-at's save to be held");
        await handled();
        assert.match(text(pickRow("Sleepy Fang")), /still waiting/, "the stop-at still waits, so the notice stays");
    } finally {
        releaseFirst();
        releaseSecond?.();
    }
    await until(
        () =>
            /save-state--success/.test(saveState("Sleepy Fang")) && !/still waiting/.test(text(pickRow("Sleepy Fang"))),
        () => `both outcomes to replace the notice, not ${text(pickRow("Sleepy Fang"))}`
    );
});

// The re-read of 1c38c56.
const laterClickKeepsNotice = async (page) => {
    await ui.switchAutomation("automation shops", false);
    await button(page, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(page) === "Off", "the page to read Shops off");
    const box = checkbox(row(page, "Shops"));
    let releaseRead;
    let releaseOff;
    holdNextListRead = new Promise((resolve) => (releaseRead = resolve)); // the On's read-back
    try {
        await lateBy(100, async () => {
            const asked = listAsked;
            void box.listeners.change({ target: { checked: true } });
            await until(() => listAsked > asked, "the On to end and its read-back to be held");
            void box.listeners.change({ target: { checked: false } });
            await until(() => /still waiting/.test(text(row(page, "Shops"))), "the Off's notice");
        });
        holdNextOff = new Promise((resolve) => (releaseOff = resolve));
        const toggled = commands.length;
        releaseRead();
        await until(() => commands.length > toggled, "the On's outcome, then the Off to reach the game and be held");
        await handled();
        assert.match(text(row(page, "Shops")), /still waiting/, "the Off still waits, so its notice stays");
    } finally {
        releaseRead();
        releaseOff?.();
    }
    await until(
        () => !shopsOn() && statusOf(page) === "Off" && !/still waiting/.test(text(row(page, "Shops"))),
        () => `the Off's outcome to replace the notice, not ${text(row(page, "Shops"))}`
    );
};

test("reader 3: a switch row's notice stays while a later click still waits, after an earlier click's outcome", () =>
    laterClickKeepsNotice(overview));

test("reader 3: on the Shops tab too, a later click's notice outlasts an earlier click's outcome", () =>
    laterClickKeepsNotice(shops));

const shownText = (node) =>
    node?.nodeType === 1 && classes(node).split(" ").includes("is-hidden-until-ready")
        ? ""
        : typeof node === "string"
          ? node
          : node?.nodeType === 3
            ? node.data
            : (node?.childNodes ?? []).map(shownText).join("");

for (const [name, path] of [
    ["the overview", "src/ui/pages/automation/overview/overview.js"],
    ["the Shops tab", "src/ui/pages/automation/shops/shops.js"],
]) {
    test(`reader 3: ${name}'s slow first load shows that it is still waiting, outside the hidden body`, async () => {
        let release;
        holdNextListRead = new Promise((resolve) => (release = resolve));
        const asked = listAsked;
        let page;
        try {
            await lateBy(100, async () => {
                page = (await importRepo(path)).default.component();
                await until(() => listAsked > asked, "the first read to be held");
                await until(
                    () => /still waiting/.test(shownText(page)),
                    () => `a shown notice, not ${shownText(page)}`
                );
            });
        } finally {
            release();
        }
        await until(() => !/still waiting/.test(text(page)), "the first read's end to clear the notice");
    });
}

test("reader 3: the Shops tab says its read after a switch is still waiting", async () => {
    await ui.switchAutomation("automation shops", false);
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(shops) === "Off", "the tab to read Shops off");
    let release;
    holdNextListRead = new Promise((resolve) => (release = resolve)); // the switch's read-back
    try {
        await lateBy(100, async () => {
            const asked = listAsked;
            void checkbox(row(shops, "Shops")).listeners.change({ target: { checked: true } });
            await until(() => listAsked > asked, "the switch to end and its read-back to be held");
            await until(() => /still waiting/.test(text(shops)), "the page to say the read-back is still waiting");
        });
    } finally {
        release();
    }
    await until(
        () => !/still waiting/.test(text(shops)) && statusOf(shops) !== "Off",
        "the read-back's end to clear the notice"
    );
    await ui.switchAutomation("automation shops", false);
});

// A wait isn't a failure: the notice has the "saving…" look (muted words, no warning mark), on every surface.
const looksWaiting = (node) =>
    byClass(node, "said--waiting").length > 0 &&
    !byClass(node, "said--failed").length &&
    !byClass(byClass(node, "said--waiting")[0], "said__mark").length;

test("reader 3: the waiting notice looks like saving, not like a failure", async () => {
    await ui.switchAutomation("automation shops", false);
    await button(overview, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(overview) === "Off", "the overview to read Shops off");

    // A switch row.
    let release;
    holdNextOnAnswer = new Promise((resolve) => (release = resolve));
    try {
        await lateBy(100, async () => {
            void checkbox(row(overview, "Shops")).listeners.change({ target: { checked: true } });
            await until(() => /still waiting/.test(text(row(overview, "Shops"))), "the switch row's notice");
        });
        assert.ok(looksWaiting(row(overview, "Shops")), "the switch row's notice is muted, with no warning mark");
    } finally {
        release();
    }
    await until(() => !/still waiting/.test(text(row(overview, "Shops"))), "the switch's outcome");

    // An item row.
    holdNextUpdate = new Promise((resolve) => (release = resolve));
    try {
        await lateBy(100, async () => {
            void checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: true } });
            await until(() => /still waiting/.test(text(pickRow("Sleepy Fang"))), "the item row's notice");
        });
        assert.match(saveState("Sleepy Fang"), /save-state--loading/, "the item row keeps the saving look");
        assert.doesNotMatch(saveState("Sleepy Fang"), /save-state--error/);
        assert.doesNotMatch(classes(metric("Sleepy Fang")), /is-save-failed/);
    } finally {
        release();
    }
    await until(() => /save-state--success/.test(saveState("Sleepy Fang")), "the item's outcome");

    // The page's line.
    holdNextListRead = new Promise((resolve) => (release = resolve));
    try {
        await lateBy(100, async () => {
            void button(shops, "Refresh").listeners.click({ preventDefault() {} });
            await until(
                () => byClass(shops, "said--line").some((line) => /still waiting/.test(text(line))),
                "the page line's notice"
            );
        });
        const line = byClass(shops, "said--line").find((node) => /still waiting/.test(text(node)));
        assert.ok(looksWaiting(line), "the page line's notice is muted, with no warning mark");
    } finally {
        release();
    }
    await until(() => !/still waiting/.test(text(shops)), "the read's end");
    await checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "1:item4" && on), "Sleepy Fang off");
    await ui.switchAutomation("automation shops", false);
});

// The browser re-read of a0398d2: a slow item save's notice is clamped beside the field like a failure's reason (the
// same `save-state--said` class), with the full words in its title, and short enough to fit in two lines.
test("reader 3: an item row's waiting notice is clamped like a failure's reason, with its title", async () => {
    let release;
    holdNextUpdate = new Promise((resolve) => (release = resolve));
    try {
        await lateBy(100, async () => {
            void checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: true } });
            await until(() => /still waiting/.test(text(pickRow("Sleepy Fang"))), "the item row's notice");
        });
        assert.match(saveState("Sleepy Fang"), /save-state--said/, "the clamp a failure's reason gets");
        const label = byClass(pickRow("Sleepy Fang"), "save-state__label")[0];
        assert.equal(label.attributes.title, text(label), "the title has the words");
        assert.ok(text(label).length <= 26, `two lines of the clamp hold it: "${text(label)}"`);
    } finally {
        release();
    }
    await until(() => /save-state--success/.test(saveState("Sleepy Fang")), "the item's outcome");
    await checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "1:item4" && on), "Sleepy Fang off");
    await ui.switchAutomation("automation shops", false);
});

// CodeRabbit's sixth review of #105.
test("round 6: a switch that may have applied shows Unknown, even over an older tick error", async () => {
    await ui.switchAutomation("automation shops", false);
    shopsTickError = "the shop closed";
    try {
        await button(shops, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => /the shop closed/.test(statusOf(shops)), "the tab to read Shops with its tick error");
        failNextToggle = true;
        failNextListRead = true; // the Shops tab's read-back after the switch
        await checkbox(row(shops, "Shops")).listeners.change({ target: { checked: true } });
        await until(() => /cheat broke/.test(text(row(shops, "Shops"))), "the switch's failure to be said");
        assert.match(statusOf(shops), /Unknown/, "not knowing whether it runs comes before the old tick error");
    } finally {
        failNextToggle = false;
        failNextListRead = false;
        shopsTickError = null;
    }
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => statusOf(shops) === "Off", "a read that works to show it again");
});

// Lumi 2026-12-05: one Open Gift error hid Bubba's "Saving for Fun Gifts", so Bubba looked stuck.
test("a tick error follows what the automation is doing instead of hiding it", async () => {
    await ui.switchAutomation("automation shops", true);
    try {
        await button(shops, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => !["Off", ""].includes(statusOf(shops)), "the tab to read Shops on");
        const doing = statusOf(shops);
        shopsTickError = "the shop closed";
        await button(shops, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => /the shop closed/.test(statusOf(shops)), "the tab to read Shops with its tick error");
        assert.equal(statusOf(shops), `${doing.replace(/\.$/, "")}. Last error: the shop closed`);
        const red = () => byClass(byClass(row(shops, "Shops"), "automation-row__status")[0], "is-failed").map(text);
        assert.deepEqual(red(), [], "one it went on from is as quiet as the rest");
        shopsFails = true;
        await button(shops, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => red().length === 1, "red while it fails");
        assert.equal(red()[0], "Last error: the shop closed", "the error only, not what it is doing");
    } finally {
        shopsTickError = null;
        shopsFails = false;
        await ui.switchAutomation("automation shops", false);
    }
});

// The local review of 45299ae.
test("local review: a picks save changes the server's settings, not config.js's defaults", async () => {
    const picks = await freshPicks();
    await picks.set("0:item1", { stopAt: 3 });
    try {
        const { cheatConfig, defaultConfig } = await fetchConfig();
        assert.ok(cheatConfig.automation.shops.some(({ id, stopAt }) => id === "0:item1" && stopAt === 3));
        assert.ok(
            !defaultConfig.cheatConfig.automation.shops.some(({ id }) => id === "0:item1"),
            "the defaults stay as they are"
        );
    } finally {
        await picks.set("0:item1", { stopAt: null });
    }
});

test("local review: a pick the game refuses after the server took it isn't sent with a later save", async () => {
    const picks = await freshPicks();
    const apply = game.page.updateCheatConfig;
    game.page.updateCheatConfig = () => {
        game.page.updateCheatConfig = apply; // only this once
        throw new Error("the game is busy");
    };
    await assert.rejects(picks.set("1:item6", { on: true }), /busy/);
    assert.equal(picks.get("1:item6").on.val, false, "it shows what the game had");
    await picks.set("0:item1", { stopAt: 4 });
    try {
        assert.ok(!saved().some(({ id }) => id === "1:item6"), "the later save doesn't send it");
        assert.ok(!(await gameShops()).some(({ id, on }) => id === "1:item6" && on), "and the game doesn't run it");
    } finally {
        await picks.set("0:item1", { stopAt: null });
    }
});

test("local review: when the game can't be read either, the server's copy of a refused pick isn't taken", async () => {
    const picks = await freshPicks();
    const apply = game.page.updateCheatConfig;
    const read = game.page.readCheatConfig;
    game.page.updateCheatConfig = () => {
        game.page.updateCheatConfig = apply;
        // The game stops answering: its read-back gives the server's copy, which took the refused pick.
        game.page.readCheatConfig = () => {
            game.page.readCheatConfig = read;
            throw new Error("the game isn't there");
        };
        throw new Error("the game is busy");
    };
    await assert.rejects(picks.set("1:item6", { on: true }), /busy/);
    assert.equal(picks.get("1:item6").on.val, false, "it shows what the game had");
    await picks.set("0:item1", { stopAt: 4 });
    try {
        assert.ok(!saved().some(({ id, on }) => id === "1:item6" && on), "the later save doesn't send it");
    } finally {
        await picks.set("0:item1", { stopAt: null });
        await picks.set("1:item6", { on: false });
    }
});

test("local review: a stop-at too big to store exactly is refused at its field", async () => {
    const before = updates.length;
    const input = field("Royal Pebble");
    input.listeners.input({ target: { value: "9007199254740993" } });
    metric("Royal Pebble").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => /save-state--error/.test(saveState("Royal Pebble")), "the field to refuse it");
    assert.equal(updates.length, before, "nothing is saved");
    assert.match(text(pickRow("Royal Pebble")), /whole number/);
    metric("Royal Pebble").listeners.keydown({ key: "Escape", target: input, preventDefault() {} });
});

test("local review: an item row shows no check while a later save on it is still running", async () => {
    let releaseFirst;
    let releaseSecond;
    holdNextUpdate = new Promise((resolve) => (releaseFirst = resolve));
    const sent = updates.length;
    try {
        void checkbox(pickRow("Golden Bramble")).listeners.change({ target: { checked: true } });
        // Held: the update took the hold, so the next hold is the second save's.
        await until(() => updates.length > sent && !holdNextUpdate, "the first save to reach the game and be held");
        void checkbox(pickRow("Golden Bramble")).listeners.change({ target: { checked: false } });
        holdNextUpdate = new Promise((resolve) => (releaseSecond = resolve));
        releaseFirst();
        await until(() => updates.length > sent + 1, "the first save to end and the second to be held");
        await handled();
        assert.doesNotMatch(saveState("Golden Bramble"), /save-state--success/, "the second save hasn't ended");
        assert.match(saveState("Golden Bramble"), /save-state--loading/);
    } finally {
        releaseFirst();
        releaseSecond?.();
    }
    await until(() => /save-state--success/.test(saveState("Golden Bramble")), "the second save's outcome");
    await until(() => !saved().some(({ id, on }) => id === "1:item5" && on), "Golden Bramble off");
    await ui.switchAutomation("automation shops", false);
});

test("local review: Shops' Enable all stays available while Shops runs but isn't in the startup cheats", async () => {
    await ui.switchAutomation("automation shops", false);
    await until(() => button(shops, "Enable all"), "Enable all");
    await button(shops, "Enable all").listeners.click({ preventDefault() {} });
    const total = w1Items();
    await until(
        () => shopsOn() && saved().length === total && saved().every(({ on }) => on),
        "every item and Shops on"
    );
    await until(() => button(shops, "Refresh"), "Refresh, once the bulk save ends");
    fileStartup = []; // its startup save failed, say
    await button(shops, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => button(shops, "Enable all"), "Enable all, though every item and Shops run");
    await button(shops, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => fileStartup.includes("automation shops"), "Shops back in the startup cheats");
    await until(() => button(shops, "Disable all"), "Disable all, once the items' save after it ends");
    await button(shops, "Disable all").listeners.click({ preventDefault() {} });
    await answerYes(shops);
    await until(() => !saved().some(({ on }) => on), "everything off");
    await ui.switchAutomation("automation shops", false);
});

// CodeRabbit's last look at #105.
test("final: a pick the game applied before its save failed shows applied, and a later save keeps it", async () => {
    const picks = await freshPicks();
    const apply = game.page.updateCheatConfig;
    game.page.updateCheatConfig = (config) => {
        game.page.updateCheatConfig = apply; // only this once
        apply(config); // the game applies it, then its answer fails
        throw new Error("the answer was lost");
    };
    await assert.rejects(picks.set("1:item6", { on: true }), /lost/);
    try {
        assert.ok(
            (await gameShops()).some(({ id, on }) => id === "1:item6" && on),
            "the game runs it"
        );
        assert.equal(picks.get("1:item6").on.val, true, "so the row shows it on, as the game read back");
        await picks.set("0:item1", { stopAt: 4 });
        assert.ok(
            saved().some(({ id, on }) => id === "1:item6" && on),
            "and a later save doesn't switch it back off"
        );
    } finally {
        await picks.set("0:item1", { stopAt: null });
        await picks.set("1:item6", { on: false });
    }
});

test("final: after a stop-at the game applied but whose answer failed, Enter on it writes the file", async () => {
    const apply = game.page.updateCheatConfig;
    game.page.updateCheatConfig = (config) => {
        game.page.updateCheatConfig = apply; // only this once
        apply(config); // the game applies it, then its answer fails
        throw new Error("the answer was lost");
    };
    await typeStopAt("Velvet Stone", "12");
    await until(() => /lost/.test(text(pickRow("Velvet Stone"))), "the failure to be said");
    assert.ok(
        (await gameShops()).some(({ id, stopAt }) => id === "1:item7" && stopAt === 12),
        "the game has 12"
    );
    assert.ok(!fileShops()?.some(({ id, stopAt }) => id === "1:item7" && stopAt === 12), "the file doesn't");
    const before = saves.length;
    const input = field("Velvet Stone");
    metric("Velvet Stone").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(
        () => saves.length > before || !/save-state--error|save-state--loading/.test(saveState("Velvet Stone")),
        "Enter on the same value to end"
    );
    await queueIdle();
    assert.ok(
        fileShops()?.some(({ id, stopAt }) => id === "1:item7" && stopAt === 12),
        "Enter on the same value wrote the file"
    );
    await typeStopAt("Velvet Stone", "");
});

// On #108's shared row queue: a row's writes take turns in the order the player made them (#112).
const sentFor = (from, id) =>
    updates
        .slice(from)
        .map((body) => body.cheatConfig.automation.shops.find((item) => item.id === id))
        .map((item) => (item ? { on: item.on, stopAt: item.stopAt ?? null } : null));

test("row queue: Enter on stop-at 5, Enter on 6, then the switch reach the game in that order", async () => {
    await ui.switchAutomation("automation shops", false);
    const from = updates.length;
    let release;
    holdNextUpdate = new Promise((resolve) => (release = resolve));
    try {
        const input = field("Grand Drift");
        input.listeners.input({ target: { value: "5" } });
        metric("Grand Drift").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        await until(() => updates.length > from, "stop-at 5 to reach the game and be held");
        input.listeners.input({ target: { value: "6" } });
        metric("Grand Drift").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        void checkbox(pickRow("Grand Drift")).listeners.change({ target: { checked: true } });
        await handled();
    } finally {
        release();
    }
    await until(() => updates.length >= from + 3, "all three to reach the game");
    await until(() => /save-state--success/.test(saveState("Grand Drift")), "the row's last write to end");
    assert.deepEqual(sentFor(from, "0:item1"), [
        { on: false, stopAt: 5 },
        { on: false, stopAt: 6 },
        { on: true, stopAt: 6 },
    ]);
    await checkbox(pickRow("Grand Drift")).listeners.change({ target: { checked: false } });
    await typeStopAt("Grand Drift", "");
    await until(() => !saved().some(({ id }) => id === "0:item1"), "Grand Drift cleared");
    await ui.switchAutomation("automation shops", false);
});

test("row queue: a stop-at saves the value committed with Enter, not what was typed after it", async () => {
    const from = updates.length;
    let release;
    holdNextUpdate = new Promise((resolve) => (release = resolve));
    try {
        void checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: true } });
        await until(() => updates.length > from, "the switch's save to reach the game and be held");
        const input = field("Sleepy Fang");
        input.listeners.input({ target: { value: "6" } });
        metric("Sleepy Fang").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        input.listeners.input({ target: { value: "7" } }); // typed after Enter, not committed
        await handled();
    } finally {
        release();
    }
    await until(() => updates.length >= from + 2, "the stop-at's save to reach the game after the switch");
    assert.equal(sentFor(from, "1:item4")[1].stopAt, 6, "the committed 6, not the uncommitted 7");
    assert.equal(fieldText("Sleepy Fang"), "7", "the uncommitted 7 stays in the field");
    metric("Sleepy Fang").listeners.keydown({ key: "Escape", target: field("Sleepy Fang"), preventDefault() {} });
    await until(() => !/save-state--loading/.test(saveState("Sleepy Fang")), "the row's writes to end");
    await checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: false } });
    await typeStopAt("Sleepy Fang", "");
    await until(() => !saved().some(({ id }) => id === "1:item4"), "Sleepy Fang cleared");
    await ui.switchAutomation("automation shops", false);
});

test("row queue: a stop-at the field refused still shows after the item's switch saves", async () => {
    const input = field("Velvet Stone");
    input.listeners.input({ target: { value: "-5" } });
    metric("Velvet Stone").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => /whole number/.test(text(pickRow("Velvet Stone"))), "the field to refuse -5");
    const sent = updates.length;
    void checkbox(pickRow("Velvet Stone")).listeners.change({ target: { checked: true } });
    await until(() => updates.length > sent, "the switch's save to reach the game");
    await until(() => !/save-state--loading/.test(saveState("Velvet Stone")), "the switch's write to end");
    assert.match(saveState("Velvet Stone"), /save-state--error/, "the switch's ✓ doesn't hide the unsaved -5");
    assert.match(text(pickRow("Velvet Stone")), /whole number/);
    metric("Velvet Stone").listeners.keydown({ key: "Escape", target: input, preventDefault() {} });
    await checkbox(pickRow("Velvet Stone")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "1:item7" && on), "Velvet Stone off");
    await ui.switchAutomation("automation shops", false);
});

// #112 (#118): the switch's own failure is said, even while the field's refused -5 waits.
test("row queue: the item's switch failing says its own reason over the field's refused stop-at", async () => {
    const input = field("Velvet Stone");
    input.listeners.input({ target: { value: "-5" } });
    metric("Velvet Stone").listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => /whole number/.test(text(pickRow("Velvet Stone"))), "the field to refuse -5");
    refuseNextUpdates = 1;
    await checkbox(pickRow("Velvet Stone")).listeners.change({ target: { checked: true } });
    await until(() => !/save-state--loading/.test(saveState("Velvet Stone")), "the switch's write to end");
    refuseNextUpdates = 0;
    assert.match(saveState("Velvet Stone"), /save-state--error/);
    assert.match(text(pickRow("Velvet Stone")), /busy/, "the switch's own failure is said");
    metric("Velvet Stone").listeners.keydown({ key: "Escape", target: input, preventDefault() {} });
    // The refused list is the last one sent: send one without Velvet Stone on.
    await checkbox(pickRow("Velvet Stone")).listeners.change({ target: { checked: true } });
    await checkbox(pickRow("Velvet Stone")).listeners.change({ target: { checked: false } });
    await until(() => !saved().some(({ id, on }) => id === "1:item7" && on), "Velvet Stone off");
    await ui.switchAutomation("automation shops", false);
});

// #112 (#118): stop-at 6, Enter on 6 while the switch saves, then 7 typed: the queued Enter doesn't put 6 back.
test("row queue: a queued Enter on the saved stop-at leaves a newer typed one in the field", async () => {
    await typeStopAt("Sleepy Fang", "6");
    const from = updates.length;
    let release;
    holdNextUpdate = new Promise((resolve) => (release = resolve));
    try {
        void checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: true } });
        await until(() => updates.length > from, "the switch's save to reach the game and be held");
        const input = field("Sleepy Fang");
        metric("Sleepy Fang").listeners.keydown({ key: "Enter", target: input, preventDefault() {} }); // 6, as saved
        input.listeners.input({ target: { value: "7" } }); // typed after Enter, not committed
        await handled();
    } finally {
        release();
    }
    await until(() => !/save-state--loading/.test(saveState("Sleepy Fang")), "the row's writes to end");
    await queueIdle();
    assert.equal(fieldText("Sleepy Fang"), "7", "the uncommitted 7 stays in the field");
    assert.equal(sentFor(from, "1:item4").at(-1).stopAt, 6, "and isn't saved");
    metric("Sleepy Fang").listeners.keydown({ key: "Escape", target: field("Sleepy Fang"), preventDefault() {} });
    await checkbox(pickRow("Sleepy Fang")).listeners.change({ target: { checked: false } });
    await typeStopAt("Sleepy Fang", "");
    await until(() => !saved().some(({ id }) => id === "1:item4"), "Sleepy Fang cleared");
    await ui.switchAutomation("automation shops", false);
});

test("the overview reads again each time it is shown, so a switch made on a system's own tab shows", async () => {
    const { pageShown } = await importRepo("src/ui/menu/menuModel.js");
    const overviewStatus = () => text(byClass(row(overview, "Shops"), "automation-row__status")[0]);
    switchAutomation("account.automation.shops", false); // whatever the tests before left
    pageShown("automation.overview");
    await until(() => overviewStatus() === "Off", "the overview to start from Shops off");
    switchAutomation("account.automation.shops", true); // switched on a system's own tab, behind the overview's back
    await queueIdle();
    assert.equal(overviewStatus(), "Off", "while hidden it doesn't read");
    pageShown("automation.overview"); // the menu shows it again
    await until(
        () => overviewStatus() !== "Off",
        () => `the overview to read again: ${overviewStatus()}`
    );
    switchAutomation("account.automation.shops", false);
    pageShown("automation.overview");
    await until(() => overviewStatus() === "Off", "the overview to read the switch-off");
});

test("the menu tells a page each time it is shown again: picked, or the Pages view shown again", async () => {
    const store = (await importRepo("src/ui/state/store.js")).default;
    const { menuTree } = await importRepo("src/ui/menu/pageRegistry.js");
    const { buildMenuTree, whenShown } = await importRepo("src/ui/menu/menuModel.js");
    const pages = await Promise.all(
        ["src/ui/pages/automation/overview/overview.js", "src/ui/pages/automation/shops/shops.js"].map(
            async (file) => (await importRepo(file)).default
        )
    );
    menuTree.val = buildMenuTree(pages);
    const { Pages } = await importRepo("src/ui/components/views/Pages.js");
    const shown = [];
    whenShown("automation.shops", () => shown.push("shops"));
    Pages();
    store.openMenu({ world: "automation", page: "automation.overview" });
    await settle();
    store.openMenu({ world: "automation", page: "automation.shops" });
    await settle();
    assert.deepEqual(shown, [], "its first showing is its mount");
    store.openMenu({ world: "automation", page: "automation.overview" });
    await settle();
    store.openMenu({ world: "automation", page: "automation.shops" });
    await settle();
    assert.deepEqual(shown, ["shops"], "picked again");
    store.openMenu({ view: "CHEATS" });
    await settle();
    store.openMenu({ world: "automation", page: "automation.shops" });
    await settle();
    assert.deepEqual(shown, ["shops", "shops"], "back from another view");
});

// #92: the file's lag outlives a reload. The page's first read hears it from the server and says it on the page's line;
// Enter on a value as it is saves the file again, and the line goes.
test("after a reload, a change the config file lacks is said again until Enter saves it", async () => {
    fileLacks = ["shops"]; // a file save failed before the reload: the game holds a list the file doesn't
    const page = (await importRepo("src/ui/pages/automation/shops/shops.js")).default.component();
    const said = () => byClass(page, "said--line").map(text).join(" ");
    await until(
        () => /Not saved to the config file/.test(said()),
        () => `the page to say it, not "${said()}"`
    );
    byClass(page, "press-tile")
        .find((node) => text(byClass(node, "press-tile__name")[0]) === "Lucky Whisker")
        .listeners.click({ detail: 1 });
    await until(() => byClass(page, "press-field").length, "Lucky Whisker pressed");
    const line = byClass(page, "press-field")[0];
    const input = elements(line).find((node) => node.nodeName === "input" && node.attributes.type !== "checkbox");
    const since = saves.length;
    line.listeners.keydown({
        key: "Enter",
        target: input,
        preventDefault() {},
    });
    await until(() => saves.length > since, "Enter on the value as it is to save the file again");
    await until(
        () => !/Not saved to the config file/.test(said()),
        () => `the line to go, not "${said()}"`
    );
});

// #92: Sushi Auto Play sits on the overview. It starts only with the in-game Sushi board open (closed in the fake
// game), so its row says so while off, Enable all tries it and says why it couldn't, and it never goes in the startup
// cheats: at launch the board is never open.
test("Sushi Auto Play on the overview: off it says it needs the board, and Enable all leaves it out of the start", async () => {
    const { pageShown } = await importRepo("src/ui/menu/menuModel.js");
    const sushiLine = () => text(byClass(row(overview, "Sushi Auto Play"), "automation-row__status")[0]);
    pageShown("automation.overview");
    await until(
        () => sushiLine() === "Off. Starts only with the Sushi board open in game.",
        () => `the row to say what it needs, not "${sushiLine()}"`
    );
    await until(() => button(overview, "Enable all") && !button(overview, "Enable all").disabled, "Enable all");
    const since = commands.length;
    await button(overview, "Enable all").listeners.click({ preventDefault() {} });
    // Sushi's own refusal (the fake game's Sushi settings don't load, so it refuses before it looks for the board).
    const failed = () => byClass(overview, "said--failed").map(text).join(" ");
    await until(
        () => /target tier/.test(failed()),
        () => `the page to say why, not "${failed()}"`
    );
    assert.ok(
        commands.slice(since).some(([cheat, on]) => cheat === "w7 sushitools" && on),
        "Enable all tried Sushi"
    );
    assert.ok(shopsOn(), "the rest still switched on");
    assert.ok(!startup().includes("w7 sushitools"), "never in the startup cheats");
    for (const { id } of getAutomations()) switchAutomation(id, false);
});

// Last: its ✓ on Royal Pebble would still show in the tests that wait for one there.
test("a stop-at typed key by key as 1.2M is 1,200,000, and one with a point or letters never saves as another number", async () => {
    const input = field("Royal Pebble");
    const press = (key) => metric("Royal Pebble").listeners.keydown({ key, target: input, preventDefault() {} });
    const typeKeys = (word) => {
        const target = { value: "" };
        for (const key of word) {
            target.value += key;
            input.listeners.input({ target });
        }
    };
    for (const word of ["2.5", "abc", "1.2"]) {
        const before = updates.length;
        typeKeys(word);
        press("Enter");
        await until(() => /save-state--error/.test(saveState("Royal Pebble")), `${word} to be refused`);
        assert.equal(updates.length, before, word);
        press("Escape");
        await settle();
    }
    const before = updates.length;
    typeKeys("1.2M");
    press("Enter");
    await until(() => updates.length > before, "the save");
    assert.match(JSON.stringify(updates[updates.length - 1]), /"stopAt":1200000\b/);
    await until(() => /save-state--success/.test(saveState("Royal Pebble")), "the save to end");
    await typeStopAt("Royal Pebble", "");
});
