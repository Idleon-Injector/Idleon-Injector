// Home's two lists and the pins on every cheat row. Each cheat shows once: Pinned holds the pins, Active every other
// cheat that is on, then the Autostart ones that are off. A pin and an Autostart press are saved in the config file and
// read back, each part is A to Z by command, a row that loses its reason to be where it is stays until the pointer
// leaves, and a failed save is said on its row.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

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
// Pin a cheat's search takes focus a frame after it opens.
globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 0);
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { fetchConfig, saveConfigPart } = await importRepo("src/ui/services/api.js");
const { isPinned, setPinned, takePins } = await importRepo("src/ui/menu/pins.js");
const { CheatRow, PIN_FAILED } = await importRepo("src/ui/components/SystemCheats.js");
const { HomeLists, AUTOSTART_FAILED } = await importRepo("src/ui/components/HomeLists.js");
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

const home = HomeLists();
const listOf = (id) => find(home, (node) => node.attributes?.id === id)[0];
const active = listOf("home-active");
const pinned = listOf("home-pinned");
const listed = (list) =>
    find(list, (node) => node.attributes?.["data-cheat"]).map((row) => row.attributes["data-cheat"]);
/** Each part of a list (Active: on, then "Autostart, off now") with the cheats it shows. */
const partsOf = (list) => find(list, (node) => /home-list__part/.test(classOf(node))).map(listed);
const rowIn = (list, cheat) => find(list, (node) => node.attributes?.["data-cheat"] === cheat)[0];
const autoOf = (cheat) => find(rowIn(active, cheat), (node) => /my-auto/.test(classOf(node)))[0];
const isAuto = (cheat) => /\bchecked\b/.test(classOf(autoOf(cheat)));
const boxOf = (cheat) => rowIn(active, cheat) && find(autoOf(cheat), (node) => node.attributes?.type === "checkbox")[0];
const tick = (cheat, on) => boxOf(cheat).listeners.change({ target: { checked: on } });
const pinOf = (cheat) => find(rowIn(pinned, cheat), (node) => /cheat-pin/.test(classOf(node)))[0];
const pinShows = (cheat) => pinOf(cheat).attributes["aria-pressed"];
const press = (node) => node.listeners.click({ currentTarget: node });
const said = (list, cheat) => text(find(rowIn(list, cheat), (node) => /system-cheats__said/.test(classOf(node)))[0]);
const emptyOf = (list) => find(list, (node) => /home-list__empty/.test(classOf(node)))[0];
const countOf = (list) => text(find(list, (node) => /system-cheats__count/.test(classOf(node)))[0] ?? "");
// On in the fake game: godlike crit, godlike reach, w1 companion, wide attire. Off: godlike food, w1 anvil.
const ON = "godlike crit";
const OFF = "godlike food";
// Home reads the startup cheats again when the player moves on.
let moves = 0;
const moveOn = () => (store.app.menuPage = `again ${++moves}`);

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

test("each cheat shows once: Pinned its pins, Active the rest that are on, then the Autostart ones that are off", async () => {
    await reset();
    await saveConfigPart(() => ({ startupCheats: ["w1 anvil", ON, "godlike reach"] }));
    await setPinned(OFF, true);
    await setPinned(ON, true);
    moveOn();
    await until(() => listed(active).includes("w1 anvil"), "the autostart cheat that is off");
    await until(() => !listed(active).includes(ON), "the pinned cheat to leave Active");
    assert.deepEqual(partsOf(active), [["godlike reach", "w1 companion", "wide attire"], ["w1 anvil"]]);
    assert.match(text(active), /Autostart, off now/);
    assert.equal(countOf(active), "3 on", "the cheats on in Active, the pinned one left out");
    assert.deepEqual(listed(pinned), [ON, OFF], "on or off, by command");
    assert.match(classOf(rowIn(active, "w1 anvil")), /is-off/, "off, its name steps back");
    assert.equal(isAuto("w1 anvil"), true);
    assert.equal(isAuto("w1 companion"), false);
    assert.equal(emptyOf(pinned).attributes.hidden, true);
});

test("each part is A to Z by command, not by name", async () => {
    await reset();
    for (const cheat of ["w1 anvil", OFF, "multiply damage", "w4 chips"]) await setPinned(cheat, true);
    await until(() => listed(pinned).includes("w4 chips"), "the pins to arrive");
    assert.deepEqual(listed(pinned), [OFF, "multiply damage", "w1 anvil", "w4 chips"]);
    for (const part of partsOf(active))
        assert.deepEqual(
            part,
            [...part].sort((a, b) => a.localeCompare(b))
        );
});

test("unpinned, a cheat stays in Pinned while the pointer is there, then shows in Active, as it is on", async () => {
    await reset();
    await setPinned(ON, true);
    await until(() => listed(pinned).includes(ON) && !listed(active).includes(ON), "the pin to arrive");

    pinned.listeners.pointerenter();
    press(pinOf(ON));
    await until(() => pinShows(ON) === "false", "the pin to show it unpinned");
    await until(async () => !(await file()).pins.length, "the unpin to be saved");
    assert.ok(listed(pinned).includes(ON), "nothing moves under the player's hand");
    assert.ok(!listed(active).includes(ON), "and it shows once");

    pinned.listeners.pointerleave();
    await until(() => !listed(pinned).includes(ON), "the row to leave Pinned");
    await until(() => listed(active).includes(ON), "Active to list it");
    assert.equal(emptyOf(pinned).attributes.hidden, false, "Pinned says it is empty");
    assert.match(text(emptyOf(pinned)), /Nothing pinned yet\./);
});

// #344: a row with keyboard focus moved to another part when its cheat was turned on elsewhere, and the focus dropped.
test("a row with keyboard focus keeps its part when its cheat turns on elsewhere, until focus leaves the list", async () => {
    await reset();
    await saveConfigPart(() => ({ startupCheats: [OFF] }));
    moveOn();
    await until(() => partsOf(active)[1]?.includes(OFF), "the off cheat that autostarts, under its line");
    // Tabbed onto a control in the row (no pointer in the list).
    active.listeners.focusin({ target: { closest: () => ({ dataset: { cheat: OFF } }) } });
    const states = store.data.activeCheatStates;
    try {
        const before = countOf(active);
        store.data.activeCheatStates = { ...states, godlike: { ...states.godlike, food: true } };
        await until(() => countOf(active) !== before, "Active's count to see it on");
        assert.deepEqual(partsOf(active)[1], [OFF], "it stays under its line while it has focus");
        // Tabbed out of the list.
        active.matches = () => false;
        globalThis.document.hasFocus = () => true;
        active.listeners.focusout({ relatedTarget: null });
        await until(() => partsOf(active)[0].includes(OFF), "the row to move up once focus left");
    } finally {
        store.data.activeCheatStates = states;
        delete active.matches;
        delete globalThis.document.hasFocus;
    }
});

// CodeRabbit on #413: focus that enters a row while Active waits (stacked, the pointer in Pinned) keeps the part the
// row shows, not its cheat's part now.
test("a row focused while Active waits keeps the part it shows once the wait ends", async () => {
    await reset();
    await saveConfigPart(() => ({ startupCheats: [OFF] }));
    moveOn();
    await until(() => partsOf(active)[1]?.includes(OFF), "the off cheat that autostarts, under its line");
    const states = store.data.activeCheatStates;
    active.offsetTop = 0;
    pinned.offsetTop = 400;
    try {
        pinned.listeners.pointerenter();
        // Turned on elsewhere while Active waits, with another cheat whose arrival shows when Active places again.
        store.data.activeCheatStates = {
            ...states,
            godlike: { ...states.godlike, food: true },
            w1: { ...states.w1, anvil: true },
        };
        assert.deepEqual(partsOf(active)[1], [OFF], "held while the pointer is in Pinned");
        active.listeners.focusin({ target: { closest: () => ({ dataset: { cheat: OFF } }) } });
        pinned.listeners.pointerleave();
        await until(() => partsOf(active)[0].includes("w1 anvil"), "Active to place its rows again");
        assert.deepEqual(partsOf(active)[1], [OFF], "the focused row stays where it was shown");
        active.matches = () => false;
        globalThis.document.hasFocus = () => true;
        active.listeners.focusout({ relatedTarget: null });
        await until(() => partsOf(active)[0].includes(OFF), "the row to move up once focus left");
    } finally {
        store.data.activeCheatStates = states;
        delete active.matches;
        delete globalThis.document.hasFocus;
        delete active.offsetTop;
        delete pinned.offsetTop;
    }
});

test("Autostart saves the startup cheats, on and then off; an off cheat then leaves Active once the pointer does", async () => {
    await reset();
    moveOn();
    await until(() => boxOf(ON) && boxOf(ON).attributes.disabled === false, "the startup cheats to be read");
    tick(ON, true);
    await until(() => isAuto(ON), "the box to show it on");
    await until(async () => (await file()).startup.includes(ON), "the startup cheats to be saved");

    tick(ON, false);
    await until(async () => !(await file()).startup.length, "it to be taken out");
    await until(() => !isAuto(ON), "the box to show it off");

    await saveConfigPart(() => ({ startupCheats: [OFF] }));
    moveOn();
    await until(() => partsOf(active)[1]?.includes(OFF), "the off cheat that autostarts, under its line");
    active.listeners.pointerenter();
    tick(OFF, false);
    await until(async () => !(await file()).startup.length, "its autostart to be taken out");
    assert.ok(listed(active).includes(OFF), "nothing moves under the player's hand");
    active.listeners.pointerleave();
    await until(() => !listed(active).includes(OFF), "the row to leave");
});

test("an Autostart save that fails is said on its row, shows the file's state, and a retry that saves clears it", async () => {
    await reset();
    moveOn();
    await until(() => boxOf(ON) && boxOf(ON).attributes.disabled === false, "the startup cheats to be read");
    failSaves = 1;
    tick(ON, true);
    await until(() => said(active, ON) === AUTOSTART_FAILED, "the failure on the row");
    await until(() => !isAuto(ON), "back to what the file holds");
    assert.deepEqual((await file()).startup, []);

    tick(ON, true);
    await until(() => isAuto(ON) && said(active, ON) === "", "the retry");
    assert.deepEqual((await file()).startup, [ON]);
});

test("an unpin whose save fails goes back to the file's state and says so on its row; a retry that saves clears it", async () => {
    await reset();
    await setPinned(OFF, true);
    await until(() => listed(pinned).includes(OFF), "the pinned cheat");
    pinned.listeners.pointerenter();
    failSaves = 1;
    press(pinOf(OFF));
    await until(() => said(pinned, OFF) === PIN_FAILED, "the failure on the row");
    assert.equal(pinShows(OFF), "true", "back to what the file holds");
    assert.deepEqual((await file()).pins, [OFF]);

    press(pinOf(OFF));
    await until(() => pinShows(OFF) === "false" && said(pinned, OFF) === "", "the retry to save and clear it");
    assert.deepEqual((await file()).pins, []);
    pinned.listeners.pointerleave();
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
    pinned.listeners.pointerleave();
});

test("Pin a cheat searches every cheat that isn't pinned, and a pick pins it; a pin that can't be saved says so", async () => {
    await reset();
    await setPinned(ON, true);
    const opener = find(pinned, (node) => /home-pin-add__opener/.test(classOf(node)))[0];
    const options = () =>
        find(pinned, (node) => node.attributes?.role === "option").map((node) => node.attributes["data-id"]);
    const optionOf = (cheat) => find(pinned, (node) => node.attributes?.["data-id"] === cheat)[0];
    const line = () => text(find(pinned, (node) => /said--line/.test(classOf(node)))[0] ?? "");
    const search = (words) =>
        find(pinned, (node) => /pick-in-place__search/.test(classOf(node)))[0].listeners.input({
            target: { value: words },
        });
    press(opener);
    search("godlike");
    await until(() => options().includes(OFF), "the cheats to pick from");
    assert.ok(!options().includes(ON), "a pinned cheat isn't offered");

    failSaves = 1;
    press(optionOf(OFF));
    await until(() => line() === PIN_FAILED, "the failure under Pin a cheat");
    press(opener);
    search("food");
    await until(() => options().includes(OFF), "the search open again");
    press(optionOf(OFF));
    await until(() => listed(pinned).includes(OFF) && line() === "", "the pick pinned, the failure gone");
    assert.deepEqual((await file()).pins.sort(), [ON, OFF].sort());
    // The pick gave focus back to Pin a cheat; the next test starts with nothing focused.
    globalThis.document.activeElement = null;
});

test("stacked, Active waits while the pointer is in Pinned, so a cheat turned on elsewhere doesn't move Pinned", async () => {
    await reset();
    await setPinned("w1 anvil", true);
    await until(() => listed(pinned).includes("w1 anvil"), "the pinned cheat");
    // Stacked: Active's top above Pinned's.
    active.offsetTop = 0;
    pinned.offsetTop = 400;
    pinned.listeners.pointerenter();
    const before = listed(active);
    const states = store.data.activeCheatStates;
    store.data.activeCheatStates = { ...states, godlike: { ...states.godlike, food: true } };
    assert.ok(store.getActiveCheats().includes(OFF), "on in the game");
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(listed(active), before, "Active held");

    pinned.listeners.pointerleave();
    await until(() => listed(active).includes(OFF), "Active to list it once the pointer left Pinned");
    store.data.activeCheatStates = states;
    delete active.offsetTop;
    delete pinned.offsetTop;
});

test("a new read of the config keeps a cheat's settings rows, so a focused field stays, and shows the new number", async () => {
    const config = van.state(await fetchConfig());
    const row = CheatRow(
        { cheat: "w3 buildspd", label: "Build speed" },
        { openId: van.state("w3 buildspd"), config }
    );
    const settingRow = () => find(row, (node) => /system-cheats__setting/.test(classOf(node)))[0];
    await until(settingRow, "the setting's row");
    const before = settingRow();
    const field = find(before, (node) => node.nodeName === "input")[0];
    const shown = () => String(field.value ?? field.attributes.value);
    await until(() => shown() === "10", "the number from the file");
    const next = structuredClone(config.val);
    next.cheatConfig.w3.buildspd = "(t) => t * 25";
    config.val = next;
    await until(() => shown() === "25", "the new number in the same field");
    assert.equal(settingRow(), before, "the same row, not a new one");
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

test("a read of the settings that fails is said at the top of Active, and Try again reads them again", async () => {
    await reset();
    const line = find(active, (node) => /system-cheats__failed/.test(classOf(node)))[0];
    failReads = 1;
    moveOn();
    await until(() => line.attributes.hidden === false, "the failure at the top of Active");
    assert.match(text(line), /Couldn't read the settings\./);
    press(find(line, (node) => node.attributes?.type === "button")[0]);
    await until(() => line.attributes.hidden === true, "the read again to clear it");
});

test("an unpin that fails after the pointer left keeps its row, and the failure is said on it", async () => {
    await reset();
    await setPinned(OFF, true);
    await until(() => listed(pinned).includes(OFF), "the pinned cheat");
    const row = rowIn(pinned, OFF);
    pinned.listeners.pointerenter();
    failSaves = 1;
    press(pinOf(OFF));
    pinned.listeners.pointerleave(); // gone before the save answers
    await until(() => said(pinned, OFF) === PIN_FAILED, "the failure on the row");
    assert.equal(rowIn(pinned, OFF), row, "the same row, not a new one");
    assert.equal(pinShows(OFF), "true", "still pinned, as the file says");
});
