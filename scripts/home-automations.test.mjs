// Home's automations: the ones that run, each with its switch and what it last did, and when. Waiting is grey, only one
// that fails now is red, and one switched off here stays in its place until the player leaves Home.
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
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { AUTOMATIONS } = await importRepo("src/ui/menu/automations.js");
const { takeStartup } = await importRepo("src/ui/menu/autostart.js");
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
const settled = van.state(false);
const home = HomeAutomations({ load() {}, settled });
const entries = () => byClass(home, "home-auto");
const entryOf = (cheat) => entries().find((node) => text(byClass(node, "home-auto__name")[0]) === cheat);
const lineOf = (cheat) => entryOf(cheat) && text(byClass(entryOf(cheat), "home-auto__line")[0]);
const empties = () => byClass(home, "home-list__empty").filter((node) => !node.attributes.hidden);
/** The game's automations change, and Home reads them. */
const holds = async (...now) => {
    list = now;
    const before = reads;
    // As the game sends them; the one more is news to Home whatever it showed.
    const automation = Object.fromEntries(now.filter(({ on }) => on).map(({ cheat }) => [cheat.split(" ")[1], true]));
    store.data.activeCheatStates = { automation: { ...automation, [`news${before}`]: true } };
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
    assert.equal(lineOf("automation shops"), "Bought Oil Barrel2\u00a0h\u00a0ago");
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

const switchOf = (cheat) => find(entryOf(cheat), (n) => n.attributes?.role === "switch")[0];
const flip = (cheat, checked) => switchOf(cheat).listeners.change({ target: { checked } });
const saidAt = (cheat) => text(byClass(entryOf(cheat), "home-auto__said")[0]);
const countNow = () => text(byClass(home, "account-section__meta")[0]);

test("the title says that they start with the game, but not of one that can't, or that Autostart left out", async () => {
    takeStartup({ startupCheats: ["automation shops", "automation pets"] });
    const sushi = automation("w7 sushitools", { startup: false });
    await holds(automation("automation shops"), automation("automation pets"));
    assert.equal(countNow(), "2 on, start with the game");
    await holds(automation("automation shops"), automation("automation pets"), sushi);
    assert.equal(countNow(), "3 on, 2 start with the game");
    await holds(automation("automation shops"), sushi);
    assert.equal(countNow(), "2 on, 1 starts with the game");
    await holds(sushi);
    takeStartup({ startupCheats: ["w7 sushitools", "automation shops", "automation pets"] }); // ticked in Pinned
    assert.equal(countNow(), "1 on");
    await holds(automation("automation shops"), automation("automation pets"));
    takeStartup({ startupCheats: ["automation pets"] });
    await until(() => countNow() === "2 on, 1 starts with the game", "the one unticked by hand to be counted out");
    takeStartup({ startupCheats: ["automation shops", "automation pets"] });
    await holds();
    assert.equal(countNow(), "");
});

test("its switch turns it off and on in its place; a failure is said there, and it goes once the player leaves Home", async () => {
    await holds(
        automation("automation shops", { did: [{ what: "Bought Oil Barrel", time: Date.now() - HOUR }] }),
        automation("automation pets")
    );
    assert.equal(countNow(), "2 on, start with the game");
    refuse = true;
    await flip("automation shops", false);
    await until(() => saidAt("automation shops") === "the cheat broke", "the failure at the entry");
    assert.match(classOf(entryOf("automation shops")), /is-said/);
    assert.equal(lineOf("automation shops"), "Bought Oil Barrel1\u00a0h\u00a0ago", "still on");
    refuse = false;
    await flip("automation shops", false);
    await until(() => /is-off/.test(classOf(entryOf("automation shops"))), "the entry to step back");
    assert.equal(lineOf("automation shops"), "Buys the shop items you picked");
    assert.equal(saidAt("automation shops"), "");
    assert.equal(countNow(), "1 on, starts with the game");
    assert.equal(entries().indexOf(entryOf("automation shops")), 1, "in its place, after Pets as in the sidebar");
    await flip("automation shops", true);
    await until(() => !/is-off/.test(classOf(entryOf("automation shops"))), "on again from the same switch");
    await flip("automation shops", false);
    await until(() => /is-off/.test(classOf(entryOf("automation shops"))), "off again");

    store.app.activeTab = VIEWS.CHEATS.id;
    await until(() => !entryOf("automation shops"), "the switched-off one gone with Home");
    store.app.activeTab = VIEWS.HOME.id;
});

test("a switch's failure goes with Home, or once the game has something newer to say; a read that says the same leaves it", async () => {
    const shops = automation("automation shops", { did: [{ what: "Bought Oil Barrel", time: Date.now() - HOUR }] });
    const fails = async () => {
        refuse = true;
        await flip("automation shops", false);
        refuse = false;
        await until(() => saidAt("automation shops") === "the cheat broke", "the failure at the entry");
    };
    await holds(shops);
    await fails();
    await holds(structuredClone(shops));
    assert.equal(saidAt("automation shops"), "the cheat broke", "nothing newer yet");
    await holds({ ...shops, failed: "the shop closed" });
    await until(() => saidAt("automation shops") === "", "the newer problem in its place");
    assert.equal(lineOf("automation shops"), "Problem: the shop closed");
    assert.doesNotMatch(classOf(entryOf("automation shops")), /is-said/);

    await holds(shops);
    await fails();
    store.app.activeTab = VIEWS.CHEATS.id;
    await until(() => saidAt("automation shops") === "", "the failure gone with Home");
    store.app.activeTab = VIEWS.HOME.id;
});

test("a read that says the same again draws nothing", async () => {
    const read = automation("automation shops", { did: [{ what: "Bought Oil Barrel", time: Date.now() - HOUR }] });
    await holds(read);
    const lineNodes = () => find(byClass(entryOf("automation shops"), "home-auto__line")[0], () => true);
    const [node, before] = [entryOf("automation shops"), lineNodes()];
    await holds(structuredClone(read), automation("automation pets"));
    assert.equal(entryOf("automation shops"), node);
    assert.ok(lineNodes().every((one, i) => one === before[i]));
});

test("the name leads to its page", async () => {
    await holds(automation("automation orion"));
    byClass(entryOf("automation orion"), "home-auto__name")[0].listeners.click({});
    assert.equal(store.app.menuPage, "automation.clickers");
    store.app.activeTab = VIEWS.HOME.id;
});

test("opened with automations running, Home reads them once", async () => {
    list = [automation("automation shops")];
    const before = reads;
    HomeAutomations({ load() {}, settled: van.state(false) });
    store.app.heartbeat = !store.app.heartbeat;
    store.data.activeCheatStates = { automation: { shops: true } };
    store.app.heartbeat = true;
    await until(() => reads > before, "the first read");
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.ok(reads - before <= 2, `one read for each of the two Homes here, not ${reads - before}`);
});

test("none on, a read that fails and no game each say so", async () => {
    await holds();
    await until(() => /No automation is on yet\./.test(empties().map(text).join()), "none on");
    failReads = true;
    store.data.activeCheatStates = { automation: { shops: true } };
    await until(() => empties().map(text).join() === "Couldn't read the automations. Still trying.", "the failure");
    store.app.heartbeat = false;
    await until(() => empties().map(text).join() === "Not connected to the game.", "no game");
    failReads = false;
    store.app.heartbeat = true;
    await until(() => /No automation is on yet\./.test(empties().map(text).join()), "a read that works");
    store.app.heartbeat = connected;
});

test("a time over a day old is said in days", async () => {
    const { ago } = await importRepo("src/ui/utils/numberFormat.js");
    assert.equal(ago(Date.now() - 23 * HOUR), "23 h ago");
    assert.equal(ago(Date.now() - 25 * HOUR), "1 day ago");
    assert.equal(ago(Date.now() - 50 * HOUR), "2 days ago");
    assert.equal(ago(Date.now()), "just now");
});

test("a game that closes while no automation is on is said, though the reads worked until then", async () => {
    store.app.heartbeat = true;
    await holds();
    await until(() => /No automation is on yet\./.test(empties().map(text).join()), "none on");
    // The game's word and Home's agree that nothing runs, so the game's going is the only news.
    store.data.activeCheatStates = {};
    await new Promise((resolve) => setTimeout(resolve, 60));
    failReads = true;
    store.app.heartbeat = false;
    await until(() => empties().map(text).join() === "Not connected to the game.", "no game");
    failReads = false;
    store.app.heartbeat = connected;
});
