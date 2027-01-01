// Home's two lists and the pins on every cheat row. Each cheat shows once: Pinned holds the pins, Cheats every other one
// that is on, but no automation (they have their own list, home-automations.test.mjs). A pin is saved in the config file
// and read back, each list is A to Z by command, a row that loses its reason to be where it is stays until the pointer
// leaves, and a failed save is said on its row. Autostart on the rows: autostart.test.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

// Home reads the running automations every few seconds; that timer mustn't keep the test's process alive.
const setIntervalReal = globalThis.setInterval;
globalThis.setInterval = (...args) => setIntervalReal(...args).unref();
const { router } = await createFakeApi();
// The next `failSaves` file saves fail, as a locked config.custom.js does; the rest save as the server does.
let failSaves = 0;
let saves = 0;
const save = router.routes.POST.get("/api/config/save");
router.routes.POST.set("/api/config/save", async (req, res) => {
    saves++;
    if (failSaves > 0) {
        failSaves--;
        return res.status(500).json({ error: "The config file is locked" });
    }
    return save(req, res);
});
// The next `failReads` reads of the config fail, as when the injector can't be reached.
let failReads = 0;
const read = router.routes.GET.get("/api/config");
router.routes.GET.set("/api/config", async (req, res) => {
    if (failReads > 0) {
        failReads--;
        return res.status(500).json({ error: "The injector can't be reached" });
    }
    return read(req, res);
});
const { store } = await loadUi(router);
// The pins and Home read the config again when the window comes back.
globalThis.window = { addEventListener() {} };
const onPage = {}; // what listens to the whole page
globalThis.document.addEventListener = (type, listener) => (onPage[type] ??= []).push(listener);
// Pin a cheat's search takes focus a frame after it opens.
globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 0);
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { fetchConfig, saveConfigPart } = await importRepo("src/ui/services/api.js");
const { isPinned, setPinned, takePins } = await importRepo("src/ui/menu/pins.js");
const { CheatRow, PIN_FAILED, useCheatsConfig } = await importRepo("src/ui/components/SystemCheats.js");
const { HomeLists } = await importRepo("src/ui/components/HomeLists.js");
await store.loadCheats();
await store.loadCheatStates();

const find = (node, test) => (test(node) ? [node] : (node.childNodes ?? []).flatMap((child) => find(child, test)));
const classOf = (node) => node.className ?? node.attributes?.class ?? "";
const text = (node) => (typeof node === "string" ? node : (node.data ?? (node.childNodes ?? []).map(text).join("")));
const file = async () => {
    const config = await fetchConfig();
    return { pins: config.injectorConfig.pinnedCheats, startup: config.startupCheats };
};
const reset = async () => {
    await saveConfigPart(() => ({ injectorConfig: { pinnedCheats: [] }, startupCheats: [] }));
    takePins(await fetchConfig());
};

const cheats = useCheatsConfig();
await cheats.load();
const resting = van.state(true); // no pointer on Home
const [active, pinned] = HomeLists(cheats, resting);
const listed = (list) =>
    find(list, (node) => node.attributes?.["data-cheat"]).map((row) => row.attributes["data-cheat"]);
const rowIn = (list, cheat) => find(list, (node) => node.attributes?.["data-cheat"] === cheat)[0];
const pinOf = (cheat) => find(rowIn(pinned, cheat), (node) => /cheat-pin/.test(classOf(node)))[0];
const pinShows = (cheat) => pinOf(cheat).attributes["aria-pressed"];
const press = (node) => node.listeners.click({ currentTarget: node });
const said = (list, cheat) => text(find(rowIn(list, cheat), (node) => /system-cheats__said/.test(classOf(node)))[0]);
const emptyOf = (list) => find(list, (node) => /home-list__empty/.test(classOf(node)))[0];
const countOf = (list) => text(find(list, (node) => /system-cheats__count/.test(classOf(node)))[0] ?? "");
// On in the fake game: godlike crit, godlike reach, w1 companion, wide attire. Off: godlike food, w1 anvil.
const ON = "godlike crit";
const OFF = "godlike food";
const states = store.data.activeCheatStates;
/** `cheats` ("w1 anvil") turned on in the game too, by the game or another window. */
const turnOn = (...commands) => {
    const next = { ...states };
    for (const command of commands) {
        const [group, name] = command.split(" ");
        next[group] = { ...next[group], [name]: true };
    }
    store.data.activeCheatStates = next;
};

test("a pin is saved in the config file, read back, and an unpin takes it out", async () => {
    await reset();
    await setPinned(OFF, true);
    assert.deepEqual((await file()).pins, [OFF]);
    takePins(await fetchConfig());
    assert.equal(isPinned(OFF), true, "read back from the file");

    await setPinned(OFF, false);
    assert.deepEqual((await file()).pins, []);
    assert.equal(isPinned(OFF), false);
});

test("each cheat shows once: Pinned its pins, On the rest that are on, without the automations", async () => {
    await reset();
    try {
        turnOn("automation shops");
        assert.ok(store.getActiveCheats().includes("automation shops"), "on in the game");
        await setPinned(OFF, true);
        await setPinned(ON, true);
        await until(() => !listed(active).includes(ON), "the pinned cheat to leave On");
        assert.deepEqual(listed(active), ["godlike reach", "w1 companion", "wide attire"]);
        assert.equal(countOf(active), "3 on", "the cheats in On, the pinned one left out");
        assert.deepEqual(listed(pinned), [ON, OFF], "on or off, by command");
        assert.match(classOf(rowIn(pinned, OFF)), /is-off/, "off, its picture steps back");
        assert.doesNotMatch(classOf(rowIn(pinned, ON)), /is-off/);
        assert.equal(emptyOf(pinned).attributes.hidden, true);
    } finally {
        store.data.activeCheatStates = states;
    }
});

test("a pinned command the list has only by its values keeps its danger", async () => {
    await reset();
    await setPinned("class", true);
    await until(() => rowIn(pinned, "class"), "its row");
    const row = rowIn(pinned, "class");
    assert.equal(find(row, (n) => /\bauto-start\b/.test(classOf(n)))[0].attributes.hidden, true, "no Autostart");
    assert.equal(find(row, (n) => /\bbtn-danger\b/.test(classOf(n))).length, 1, "its Run asks first");
});

test("an empty Cheats says why: nothing on or only pinned ones on; without a game it is not there", async () => {
    await reset();
    const says = () =>
        emptyOf(active).attributes.hidden ? "" : text(find(emptyOf(active), (n) => n.nodeName === "p")[0]);
    const connected = store.app.heartbeat;
    try {
        store.app.heartbeat = true;
        await setPinned(ON, true);
        store.data.activeCheatStates = { godlike: { crit: true } };
        await until(() => says() === "No other cheat is on.", "the one that is on, pinned");
        store.data.activeCheatStates = {};
        await until(() => says() === "No cheat is on.", "none on");
        store.app.heartbeat = false;
        await until(() => active.attributes.hidden === true, "no game, which the automations over it say");
    } finally {
        store.app.heartbeat = connected;
        store.data.activeCheatStates = states;
    }
});

test("each list is A to Z by command, not by name", async () => {
    await reset();
    for (const cheat of ["w1 anvil", OFF, "multiply damage", "w4 chips"]) await setPinned(cheat, true);
    await until(() => listed(pinned).includes("w4 chips"), "the pins to arrive");
    assert.deepEqual(listed(pinned), [OFF, "multiply damage", "w1 anvil", "w4 chips"]);
    const on = listed(active);
    assert.deepEqual(
        on,
        [...on].sort((a, b) => a.localeCompare(b))
    );
});

test("unpinned, a cheat stays in Pinned while the pointer is on Home, then shows in On", async () => {
    await reset();
    await setPinned(ON, true);
    await until(() => listed(pinned).includes(ON) && !listed(active).includes(ON), "the pin to arrive");

    resting.val = false;
    press(pinOf(ON));
    await until(() => pinShows(ON) === "false", "the pin to show it unpinned");
    await until(async () => !(await file()).pins.length, "the unpin to be saved");
    assert.ok(listed(pinned).includes(ON), "nothing moves under the player's hand");
    assert.ok(!listed(active).includes(ON), "and it shows once");

    resting.val = true;
    await until(() => !listed(pinned).includes(ON), "the row to leave Pinned");
    await until(() => listed(active).includes(ON), "On to list it");
    assert.equal(emptyOf(pinned).attributes.hidden, false, "Pinned says it is empty");
    assert.match(text(emptyOf(pinned)), /Nothing pinned yet\./);
});

// #344: a row with keyboard focus left its list when its cheat was turned off elsewhere, and the focus dropped.
test("a row with keyboard focus stays when its cheat turns off elsewhere, until focus leaves the list", async () => {
    await reset();
    try {
        turnOn(OFF);
        await until(() => listed(active).includes(OFF), "the cheat that is on");
        const row = rowIn(active, OFF);
        // Tabbed onto a control in the row (no pointer in the list).
        active.listeners.focusin({ target: { closest: () => ({ dataset: { cheat: OFF } }) } });
        const before = countOf(active);
        store.data.activeCheatStates = states;
        await until(() => countOf(active) !== before, "the count to see it off");
        assert.equal(rowIn(active, OFF), row, "the same row, in its place while it has focus");
        // Tabbed out of the list.
        active.matches = () => false;
        globalThis.document.hasFocus = () => true;
        active.listeners.focusout({ relatedTarget: null });
        await until(() => !listed(active).includes(OFF), "the row to go once focus left");
    } finally {
        store.data.activeCheatStates = states;
        delete active.matches;
        delete globalThis.document.hasFocus;
    }
});

test("an unpin whose save fails goes back to the file's state and says so on its row; a retry that saves clears it", async () => {
    await reset();
    await setPinned(OFF, true);
    await until(() => listed(pinned).includes(OFF), "the pinned cheat");
    resting.val = false;
    failSaves = 1;
    press(pinOf(OFF));
    await until(() => said(pinned, OFF) === PIN_FAILED, "the failure on the row");
    assert.equal(pinShows(OFF), "true", "back to what the file holds");
    assert.deepEqual((await file()).pins, [OFF]);

    press(pinOf(OFF));
    await until(() => pinShows(OFF) === "false" && said(pinned, OFF) === "", "the retry to save and clear it");
    assert.deepEqual((await file()).pins, []);
    resting.val = true;
});

test("a pin that can't be saved or read back goes back to what the file last said", async () => {
    await reset();
    failReads = 10; // the save's own read fails, and so does the read after it
    const saved = setPinned(OFF, true).then(
        () => "saved",
        () => "failed"
    );
    assert.equal(isPinned(OFF), true, "the press shows at once");
    assert.equal(await saved, "failed");
    assert.equal(isPinned(OFF), false, "back to the file's pins");
    failReads = 0;
});

test("quick presses on a pinned row's pin end as the last press, in the file and on the pin", async () => {
    await reset();
    await setPinned(ON, true);
    await until(() => listed(pinned).includes(ON), "the pinned cheat");
    const pin = pinOf(ON);
    // Three presses before the first save answers: unpin, pin, unpin.
    const before = saves;
    press(pin);
    press(pin);
    press(pin);
    await until(() => saves === before + 3, "all three saves");
    await until(() => pin.attributes["aria-pressed"] === "false", "the pin to settle");
    assert.deepEqual((await file()).pins, [], "the file ends as the last press");
    resting.val = true;
});

test("Pin a cheat searches every cheat that isn't pinned, and a pick pins it; a pin that can't be saved says so", async () => {
    await reset();
    await setPinned(ON, true);
    const opener = find(pinned, (node) => /home-pin-add__opener/.test(classOf(node)))[0];
    const options = () =>
        find(pinned, (node) => node.attributes?.role === "option").map((node) => node.attributes["data-id"]);
    const optionOf = (cheat) => find(pinned, (node) => node.attributes?.["data-id"] === cheat)[0];
    const line = () => text(find(pinned, (node) => /\bsaid\b/.test(classOf(node)))[0] ?? "");
    const search = (words) =>
        find(pinned, (node) => /pick-in-place__search/.test(classOf(node)))[0].listeners.input({
            target: { value: words },
        });
    assert.deepEqual(options(), [], "no cheats listed before it first opens");
    press(opener);
    search("godlike");
    await until(() => options().includes(OFF), "the cheats to pick from");
    assert.ok(!options().includes(ON), "a pinned cheat isn't offered");
    search("using a serving");
    await until(() => options().length === 1 && options()[0] === OFF, "the cheat's description");

    failSaves = 1;
    press(optionOf(OFF));
    await until(() => line() === PIN_FAILED, "the failure beside Pin a cheat");
    press(opener);
    search("food");
    await until(() => options().includes(OFF), "the search open again");
    press(optionOf(OFF));
    await until(() => listed(pinned).includes(OFF) && line() === "", "the pick pinned, the failure gone");
    assert.deepEqual((await file()).pins.sort(), [ON, OFF].sort());
    // The pick gave focus back to Pin a cheat; the next test starts with nothing focused.
    globalThis.document.activeElement = null;
});

test("a new read of the config keeps a cheat's settings rows, so a focused field stays, and shows the new number", async () => {
    const config = van.state(await fetchConfig());
    const row = CheatRow({ cheat: "w3 buildspd", label: "Build speed" }, { openId: van.state("w3 buildspd"), config });
    const settingRow = () => find(row, (node) => /strength__row/.test(classOf(node)))[0];
    await until(settingRow, "the setting's row");
    const before = settingRow();
    const field = find(before, (node) => node.nodeName === "input")[0];
    const shown = () =>
        text(field.parentNode.parentNode).replace(/^.*(?=× )/, String(field.value ?? field.attributes.value));
    await until(() => shown() === "10× faster", "the number from the file");
    const next = structuredClone(config.val);
    next.cheatConfig.w3.buildspd = "(t) => t * 25";
    config.val = next;
    await until(() => shown() === "25× faster", "the new number in the same field");
    assert.ok(settingRow() === before, "the same row, not a new one");
});

test("a press outside a cheat's settings saves what was typed first; refused or not saved, they stay and say why", async () => {
    const cheat = "w3 buildspd";
    await reset();
    await setPinned(cheat, true);
    await until(() => listed(pinned).includes(cheat), "the pinned cheat");
    const row = rowIn(pinned, cheat);
    const opener = find(row, (node) => /row-opener/.test(classOf(node)))[0];
    const isOpen = () => !find(row, (node) => classOf(node) === "row-detail")[0].attributes.hidden;
    const outside = () => onPage.pointerdown.forEach((listener) => listener({ target: pinned }));
    const why = () => text(find(row, (node) => /save-state__label/.test(classOf(node)))[0]);
    /** The player types it and presses outside; a browser tells the row as its field is left. */
    const type = (value) => {
        const setting = find(row, (node) => /strength__row/.test(classOf(node)))[0];
        const field = find(setting, (node) => node.nodeName === "input")[0];
        field.focus();
        field.listeners.focus?.({ target: field, currentTarget: field });
        field.value = value;
        field.listeners.input({ target: field, currentTarget: field });
        field.blur = () => {
            delete field.blur;
            field.blur();
            for (let at = field; at !== row; at = at.parentNode)
                at.listeners?.focusout?.({ target: field, currentTarget: at, relatedTarget: null });
        };
        outside();
    };
    press(opener);
    await until(() => isOpen() && find(row, (node) => /strength__row/.test(classOf(node))).length, "the settings");

    type("0");
    await until(() => why() === "Above 0", "the reason");
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.ok(isOpen(), "open with the reason");
    outside();
    await until(() => !isOpen(), "the next press to close them");

    press(opener);
    await until(isOpen, "the settings again");
    failSaves = 1;
    type("30");
    await until(() => /locked/.test(why()), "the failed save");
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.ok(isOpen(), "open with the failure");

    const before = saves;
    type("30");
    await until(() => !isOpen(), "closed once it's saved");
    assert.ok(saves > before);
    assert.match(String((await fetchConfig()).cheatConfig.w3.buildspd), /30/);
});

test("on a touch screen and in a narrow window an opened pinned row keeps its pin in sight", async () => {
    const css = await readFile(new URL("../src/ui/styles/home.css", import.meta.url), "utf8");
    const start = css.indexOf("@media (hover: hover) and (min-width: 601px) {");
    const end = css.indexOf("\n}\n", start);
    const hides = /\.cheat-pin\.is-pinned \{\s*opacity: 0;/;
    assert.match(css.slice(start, end), hides);
    assert.doesNotMatch(css.slice(0, start) + css.slice(end), hides);
});

test("a page's cheat row pins from its own pin, and a failed pin is said on that row", async () => {
    await reset();
    const row = CheatRow(
        { cheat: OFF, label: "Food never runs out" },
        { openId: van.state(null), config: van.state(null) }
    );
    const pin = find(row, (node) => /cheat-pin/.test(classOf(node)))[0];
    const line = () => text(find(row, (node) => /system-cheats__said/.test(classOf(node)))[0]);

    failSaves = 1;
    press(pin);
    await until(() => line() === PIN_FAILED, "the failure on the row");
    assert.equal(pin.attributes["aria-pressed"], "false");

    press(pin);
    await until(() => pin.attributes["aria-pressed"] === "true" && line() === "", "the retry to save and clear it");
    assert.deepEqual((await file()).pins, [OFF]);
    await until(() => listed(pinned).includes(OFF), "Home's Pinned list to list it");
});

test("a read of the settings that fails is said at the top of Pinned, and Try again reads them again", async () => {
    await reset();
    const line = find(pinned, (node) => /system-cheats__failed/.test(classOf(node)))[0];
    failReads = 1;
    await cheats.load();
    await until(() => line.attributes.hidden === false, "the failure at the top of Pinned");
    assert.match(text(line), /Couldn't read the settings\./);
    press(find(line, (node) => node.attributes?.type === "button")[0]);
    await until(() => line.attributes.hidden === true, "the read again to clear it");
});

test("an unpin that fails after the pointer left keeps its row, and the failure is said on it", async () => {
    await reset();
    await setPinned(OFF, true);
    await until(() => listed(pinned).includes(OFF), "the pinned cheat");
    const row = rowIn(pinned, OFF);
    resting.val = false;
    failSaves = 1;
    press(pinOf(OFF));
    resting.val = true; // gone before the save answers
    await until(() => said(pinned, OFF) === PIN_FAILED, "the failure on the row");
    assert.equal(rowIn(pinned, OFF), row, "the same row, not a new one");
    assert.equal(pinShows(OFF), "true", "still pinned, as the file says");
});

test("the save line shows only while the save has problems, never under the pointer, and Show opens Support", async () => {
    let problems = [];
    let total = 0;
    router.routes.GET.set("/api/account-check", (req, res) => res.json({ check: { problems, total } }));
    const { Home } = await importRepo("src/ui/components/views/Home.js");
    const { VIEWS } = await importRepo("src/ui/state/constants.js");
    const connected = store.app.heartbeat;
    store.app.heartbeat = true;
    store.app.activeTab = VIEWS.HOME.id;
    const onOpen = [];
    const { addEventListener } = globalThis.window;
    globalThis.window.addEventListener = (type, listener) => type === "focus" && onOpen.push(listener);
    const page = Home();
    globalThis.window.addEventListener = addEventListener;
    const line = find(page, (node) => /home-save/.test(classOf(node)))[0];
    const lists = find(page, (node) => /\bhome-lists\b/.test(classOf(node)))[0];
    const shown = () => (line.attributes.hidden ? "" : text(line));
    const news = () => (store.app.saveBroken = !store.app.saveBroken);
    assert.equal(shown(), "");
    const outpost = (n) => ({
        path: `RoyalMaps[${n - 1}][8]`,
        place: { kind: "outpost", n, name: "Spore_Meadows" },
        what: "is empty",
        limit: "",
        count: 1,
    });
    const research = { path: "Research[3]", place: null, what: "is NaN", limit: "", count: 1 };
    problems = [outpost(2), research];
    lists.listeners.pointerenter();
    news();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(shown(), "", "nothing moves under the pointer");
    lists.listeners.pointerleave();
    await until(() => shown() === "Your save has 2 problemsShow", "the line");
    // Said again when the menu opens on Home, also with the check's own word the same: some damage comes later.
    problems = [outpost(2), outpost(3), outpost(4)];
    for (const listener of onOpen) listener();
    await until(() => shown() === "3 outposts are brokenShow", "what is broken");
    total = 9;
    for (const listener of onOpen) listener();
    await until(() => shown() === "3+ outposts are brokenShow", "more than the check lists");
    total = 0;
    problems = [research];
    for (const listener of onOpen) listener();
    await until(() => /^Research.*brokenShow$/.test(shown()), "one problem in Support's words");
    press(find(line, (node) => node.nodeName === "button")[0]);
    assert.equal(store.app.activeTab, VIEWS.SUPPORT.id);
    await new Promise((resolve) => setTimeout(resolve, 20)); // Home sees the player go
    store.app.activeTab = VIEWS.HOME.id;
    problems = [];
    news();
    await until(() => shown() === "", "gone once fixed");
    store.app.heartbeat = connected;
});

test("the cloud save line comes and goes only as Home opens, never under the pointer, and says why", async () => {
    let trouble = null;
    let reads = 0;
    const real = router.routes.POST.get("/api/game/computed/read");
    router.routes.POST.set("/api/game/computed/read", async (req, res) => {
        const body = await req.json();
        if (body.namespace !== "cloudSave") return real({ json: async () => body }, res);
        reads++;
        return trouble === "gone" ? res.status(500).json({ error: "No such value" }) : res.json({ value: trouble });
    });
    router.routes.GET.set("/api/account-check", (req, res) => res.json({ check: { problems: [{}, {}] } }));
    const { Home } = await importRepo("src/ui/components/views/Home.js");
    const { VIEWS } = await importRepo("src/ui/state/constants.js");
    const connected = store.app.heartbeat;
    const { addEventListener } = globalThis.window;
    const onFocus = [];
    globalThis.window.addEventListener = (type, listener) => type === "focus" && onFocus.push(listener);
    store.app.heartbeat = true;
    store.app.activeTab = VIEWS.HOME.id;
    const page = Home();
    globalThis.window.addEventListener = addEventListener;
    const [, line] = find(page, (node) => /home-save/.test(classOf(node)) && node.nodeName === "div");
    const lists = find(page, (node) => /\bhome-lists\b/.test(classOf(node)))[0];
    const shown = () => (line.attributes.hidden ? "" : text(line).trim());
    const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
    const leave = async () => {
        store.app.activeTab = VIEWS.SUPPORT.id;
        await settle();
    };
    /** Home opened from the sidebar, or the menu opened in the game with Home still on it (a focus). */
    const open = async (how) => {
        const before = reads;
        if (how === "sidebar") {
            await leave();
            store.app.activeTab = VIEWS.HOME.id;
        } else for (const listener of onFocus) listener();
        await until(() => reads > before, "a read");
        await settle();
    };
    await until(() => reads > 0, "the first read");
    await settle();
    assert.equal(shown(), "", "saves get through: no line");

    trouble = { minutes: 12, why: "internet" };
    await settle();
    assert.equal(shown(), "", "nothing comes while Home stays open");
    await open("focus");
    assert.equal(shown(), "No cloud save for 12 min. Check your internet.");
    assert.equal(find(line, (node) => node.nodeName === "button").length, 0);

    trouble = null;
    lists.listeners.pointerenter();
    await open("focus");
    assert.match(shown(), /12 min/, "nothing goes under the pointer");
    lists.listeners.pointerleave();
    await until(() => shown() === "", "gone once a save got through");

    for (const [why, minutes, words] of [
        ["cheat", 12, 'No cloud save for 12 min. "Stop cloud saving" is on.'],
        ["account", 59, "No cloud save for 59 min. Another account signed in."],
        ["refused", 60, "No cloud save for 1 h. The server refused it."],
        ["", 150, "No cloud save for 2 h."],
        ["a later word", 10, "No cloud save for 10 min."],
    ]) {
        trouble = { minutes, why };
        await open("sidebar");
        assert.equal(shown(), words);
    }

    trouble = "gone"; // an older game side, or the game closed
    await open("sidebar");
    assert.equal(shown(), "");
    trouble = { minutes: 12, why: "internet" };
    await open("sidebar");
    store.app.heartbeat = false;
    await until(() => shown() === "", "no line without the game");
    const before = reads;
    for (const listener of onFocus) listener();
    await leave();
    for (const listener of onFocus) listener();
    await settle();
    assert.equal(reads, before, "asked only on Home and with the game there");
    router.routes.POST.set("/api/game/computed/read", real);
    store.app.heartbeat = connected;
});

test("the pin takes presses in 36 px or more each way, over the command that fades out before it", async () => {
    const css = async (file) => readFile(new URL(`../src/ui/styles/${file}`, import.meta.url), "utf8");
    const [home, rows] = [await css("home.css"), await css("system-cheats.css")];
    const blockOf = (text, selector) => {
        const at = text.indexOf(`\n${selector} {`) + 1 || text.indexOf(`    ${selector} {`) + 1;
        assert.ok(at, selector);
        return text.slice(at, text.indexOf("}", at));
    };
    // Its button is 30 by 28 px everywhere; `inset` is how far its room goes past that.
    for (const [text, selector, width, height] of [
        [rows, ".cheat-pin::before", 30, 28],
        [home, ".home-list .my-cheat .cheat-pin::before", 30, 28],
    ]) {
        const inset = /inset: ([^;]+);/
            .exec(blockOf(text, selector))[1]
            .split(" ")
            .map((side) => -parseFloat(side));
        const [top, right, bottom = top, left = right] = inset;
        assert.ok(width + left + right >= 36, `${selector}: ${width + left + right} px wide`);
        assert.ok(height + top + bottom >= 36, `${selector}: ${height + top + bottom} px high`);
    }
    assert.match(blockOf(rows, ".cheat-pin"), /position: relative/);
});
