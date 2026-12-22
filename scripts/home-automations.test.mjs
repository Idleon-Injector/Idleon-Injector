// Home's automations: the ones that run, each with what it last did in one line, and a card with its switch, its last
// three things and what is in it. Waiting is grey, only one that fails now is red, and one switched off in its card stays
// until the player leaves Home.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

// Home reads the running automations every few seconds; that timer mustn't keep the test's process alive.
const setIntervalReal = globalThis.setInterval;
globalThis.setInterval = (...args) => setIntervalReal(...args).unref();
const { router } = await createFakeApi();
let list = [];
let failReads = false;
let reads = 0; // list reads the game answered
const readComputed = router.routes.POST.get("/api/game/computed/read");
router.routes.POST.set("/api/game/computed/read", async (req, res) => {
    const { name } = await req.json();
    if (name !== "list") return readComputed(req, res);
    if (failReads) return res.status(500).json({ error: "the game didn't answer" });
    res.json({ name, value: structuredClone(list) });
    reads++;
});
let refuse = false;
router.routes.POST.set("/api/toggle", async (req, res) => {
    const { action, on } = await req.json();
    if (refuse) return res.json({ ok: false, message: "the cheat broke" });
    Object.assign(
        list.find(({ cheat }) => cheat === action),
        { on }
    );
    return res.json({ ok: true, message: "" });
});
const { store } = await loadUi(router);
globalThis.window = { addEventListener() {}, removeEventListener() {}, innerHeight: 900, innerWidth: 1400 };
const { VIEWS } = await importRepo("src/ui/state/constants.js");
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { useCheatsConfig } = await importRepo("src/ui/components/SystemCheats.js");
const { AUTOMATIONS } = await importRepo("src/ui/menu/automations.js");
const { HomeAutomations } = await importRepo("src/ui/components/HomeAutomations.js");

const find = (node, test) => (test(node) ? [node] : (node.childNodes ?? []).flatMap((child) => find(child, test)));
const classOf = (node) => node.className ?? node.attributes?.class ?? "";
const byClass = (node, name) => find(node, (n) => classOf(n).split(" ").includes(name));
const text = (node) => (typeof node === "string" ? node : (node.data ?? (node.childNodes ?? []).map(text).join("")));

const HOUR = 3600e3;
const automation = (cheat, more = {}) => ({
    id: cheat.split(" ")[1],
    cheat,
    label: cheat,
    on: true,
    status: "",
    waiting: null,
    failed: null,
    did: [],
    picks: [],
    startup: true,
    ...more,
});
const connected = store.app.heartbeat;
store.app.heartbeat = true;
store.app.activeTab = VIEWS.HOME.id;
const cheats = useCheatsConfig();
await cheats.load();
const home = HomeAutomations(cheats);
const entries = () => byClass(home, "home-auto");
const entryOf = (cheat) => entries().find((node) => text(byClass(node, "home-auto__name")[0]) === cheat);
const lineOf = (cheat) => entryOf(cheat) && text(byClass(entryOf(cheat), "home-auto__line")[0]);
const empties = () => byClass(home, "home-list__empty").filter((node) => !node.attributes.hidden);
/** The game's automations change, and Home reads them. */
const holds = async (...now) => {
    list = now;
    const before = reads;
    store.data.activeCheatStates = { ...store.data.activeCheatStates };
    await until(() => reads > before, "Home's read");
    await new Promise((resolve) => setTimeout(resolve, 20)); // the entries follow it
};

test("every automation the pages list is known to Home, with its page and its words", () => {
    for (const { cheat, label } of getAutomations())
        if (label) assert.ok(AUTOMATIONS[cheat]?.does, `${cheat} isn't in AUTOMATIONS`);
});

test("each says what it last did and when; one that did nothing yet says what it does, never just On", async () => {
    await holds(
        automation("automation shops", { did: [{ what: "Bought Oil Barrel", time: Date.now() - 2 * HOUR }] }),
        automation("automation pets"),
        automation("automation bubba", { on: false })
    );
    assert.equal(lineOf("automation shops"), "Bought Oil Barrel, 2 h ago");
    assert.equal(lineOf("automation pets"), "Pulls the free pet once a day");
    assert.equal(lineOf("automation bubba"), undefined, "one that is off isn't listed");
    assert.equal(empties().length, 0);
});

test("waiting is grey, only one that fails now is red", async () => {
    await holds(
        automation("automation shops", { waiting: "Waiting for coins." }),
        automation("automation cooking", { failed: "the kitchen closed", waiting: "Waiting" })
    );
    assert.equal(lineOf("automation shops"), "Waiting for coins");
    assert.match(classOf(entryOf("automation shops")), /is-waiting/);
    assert.equal(lineOf("automation cooking"), "Problem: the kitchen closed");
    assert.match(classOf(entryOf("automation cooking")), /is-failed/);
});

// The card is placed by measured boxes, which the fake page doesn't have.
const box = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 });
const openCard = async (cheat) => {
    home.getBoundingClientRect = box;
    home.parentElement = { getBoundingClientRect: box };
    const node = entryOf(cheat);
    node.getBoundingClientRect = box;
    const append = home.append;
    home.append = function (card) {
        Object.assign(card, { style: {}, focus() {}, offsetWidth: 0, offsetHeight: 0, contains: () => false });
        return append.call(this, card);
    };
    Object.assign(globalThis.document, { addEventListener() {}, removeEventListener() {} });
    node.focus = () => {};
    node.listeners.click({ currentTarget: node });
    delete home.append;
    await until(() => byClass(home, "home-card").length === 1, "the card");
    return byClass(home, "home-card")[0];
};

test("the card shows the last three things and what is in it; its switch turns it off and the entry stays", async () => {
    const did = ["one", "two", "three"].map((what, i) => ({ what, time: Date.now() - (i + 1) * HOUR }));
    await holds(
        automation("automation shops", {
            did,
            picks: [
                { what: "item", on: 2, total: 9 },
                { what: "switch", on: 1, total: 2 },
            ],
        }),
        automation("automation pets")
    );
    const card = await openCard("automation shops");
    assert.deepEqual(find(card, (n) => n.nodeName === "li").map(text), [
        "one, 1 h ago",
        "two, 2 h ago",
        "three, 3 h ago",
    ]);
    assert.match(text(card), /2 of 9 items/);
    assert.match(text(card), /1 of 2 switches/);

    const flip = (checked) =>
        find(card, (n) => n.attributes?.role === "switch")[0].listeners.change({ target: { checked } });
    refuse = true;
    await flip(false);
    await until(() => /the cheat broke/.test(text(card)), "the failure in the card");
    assert.equal(lineOf("automation shops"), "one, 1 h ago", "still on");
    refuse = false;
    await flip(false);
    await until(() => lineOf("automation shops") === "Off", "the entry to say it is off");
    await flip(true);
    await until(() => lineOf("automation shops") === "one, 1 h ago", "on again from the same card");
    await flip(false);
    await until(() => lineOf("automation shops") === "Off", "off again");

    store.app.activeTab = VIEWS.CHEATS.id;
    await until(() => !byClass(home, "home-card").length, "the card to close with Home");
    store.app.activeTab = VIEWS.HOME.id;
    await until(() => !entryOf("automation shops"), "the switched-off one gone the next time");
});

test("Poppy's card counts what the Tar Pit saves for too", async () => {
    const read = automation("automation poppy", { picks: [{ what: "upgrade", on: 3, total: 20 }] });
    await holds(read);
    const settings = cheats.config.val.cheatConfig.automation;
    settings.poppy = [{ id: "0", on: true, save: true }];
    settings.poppyTarpit = [
        { id: "0", on: true, save: true },
        { id: "1", on: false, save: true },
    ];
    assert.match(text(await openCard("automation poppy")), /3 of 20 upgrades, saving for 2/);
});

test("none on, a read that fails and no game each say so", async () => {
    await holds();
    await until(() => /No automation is on yet\./.test(empties().map(text).join()), "none on");
    failReads = true;
    store.data.activeCheatStates = { ...store.data.activeCheatStates };
    await until(() => empties().map(text).join() === "Couldn't read the automations. Still trying.", "the failure");
    store.app.heartbeat = false;
    await until(() => empties().map(text).join() === "Not connected to the game.", "no game");
    failReads = false;
    store.app.heartbeat = true;
    await until(() => /No automation is on yet\./.test(empties().map(text).join()), "a read that works");
    store.app.heartbeat = connected;
});

test("a time over a day old is said in days", async () => {
    const { ago } = await importRepo("src/ui/components/views/copyShared.js");
    assert.equal(ago(Date.now() - 23 * HOUR), "23 h ago");
    assert.equal(ago(Date.now() - 25 * HOUR), "1 day ago");
    assert.equal(ago(Date.now() - 50 * HOUR), "2 days ago");
    assert.equal(ago(Date.now()), "just now");
});
