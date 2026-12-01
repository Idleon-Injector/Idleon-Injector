// Home's two lists and the pins on every cheat row. Active holds what is on and what starts with the injector, Pinned the
// pins; a pinned cheat that is on is in both. A pin and an Autostart press are saved in the config file and read back,
// each list is A to Z, a row that loses its reason to be listed leaves once the pointer does, and a failed save is said
// on its row.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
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
const until = async (check, what) => {
    for (let tries = 0; tries < 100; tries++) {
        if (await check()) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`waited for ${what}`);
};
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
const rowIn = (list, cheat) => find(list, (node) => node.attributes?.["data-cheat"] === cheat)[0];
const tagOf = (cheat, kind) =>
    find(rowIn(kind === "pin" ? pinned : active, cheat), (node) => classOf(node).includes(`my-tag--${kind}`))[0];
const press = (node) => node.listeners.click({ currentTarget: node });
const said = (list, cheat) => text(find(rowIn(list, cheat), (node) => /system-cheats__said/.test(classOf(node)))[0]);
const emptyOf = (list) => find(list, (node) => /home-list__empty/.test(classOf(node)))[0];
// On in the fake game: godlike crit, godlike reach, w1 companion, wide attire. Off: godlike food, w1 anvil.
const ON = "godlike crit";
const OFF = "godlike food";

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

test("Active lists what is on and what autostarts; Pinned the pins; a pinned cheat that is on is in both", async () => {
    await reset();
    await saveConfigPart(() => ({ startupCheats: ["w1 anvil"] }));
    await setPinned(OFF, true);
    await setPinned(ON, true);
    store.app.menuPage = "again"; // Home reads the startup cheats again when the player moves on
    await until(() => listed(active).includes("w1 anvil"), "the autostart cheat that is off");
    assert.ok(listed(active).includes(ON), "on");
    assert.ok(!listed(active).includes(OFF), "off and not autostarting");
    await until(() => listed(pinned).includes(OFF), "the pins");
    assert.deepEqual(listed(pinned).sort(), [ON, OFF].sort());
    assert.match(classOf(rowIn(active, "w1 anvil")), /is-off/, "off, its name steps back");
    assert.equal(tagOf("w1 anvil", "auto").attributes["aria-pressed"], "true");
    assert.equal(emptyOf(pinned).attributes.hidden, true);
});

test("each list is A to Z by name", async () => {
    await reset();
    await setPinned("w1 anvil", true);
    await setPinned(OFF, true);
    await setPinned("multiply damage", true);
    await until(() => listed(pinned).includes("multiply damage"), "the pins to arrive");
    for (const list of [active, pinned]) {
        const names = find(list, (node) => /account-row__bonus/.test(classOf(node))).map(text);
        assert.ok(names.length >= 3, names.join(", "));
        assert.deepEqual(
            names,
            [...names].sort((a, b) => a.localeCompare(b)),
            names.join(", ")
        );
    }
});

test("an unpinned cheat stays in Pinned while the pointer is in the list, then leaves; on, it stays in Active", async () => {
    await reset();
    await setPinned(ON, true);
    await until(() => listed(pinned).includes(ON), "the pinned cheat to arrive");

    press(tagOf(ON, "pin"));
    await until(() => tagOf(ON, "pin").attributes["aria-pressed"] === "false", "the tag to show it unpinned");
    await until(async () => !(await file()).pins.length, "the unpin to be saved");
    assert.ok(listed(pinned).includes(ON), "nothing moves under the player's hand");

    pinned.listeners.pointerleave();
    await until(() => !listed(pinned).includes(ON), "the row to leave");
    assert.ok(listed(active).includes(ON), "it is still on");
    assert.equal(emptyOf(pinned).attributes.hidden, false, "Pinned says it is empty");
    assert.match(text(emptyOf(pinned)), /Nothing pinned yet\./);
});

test("Autostart saves the startup cheats, on and then off; an off cheat then leaves Active once the pointer does", async () => {
    await reset();
    await until(() => tagOf(ON, "auto").attributes.disabled === false, "the startup cheats to be read");
    press(tagOf(ON, "auto"));
    await until(() => tagOf(ON, "auto").attributes["aria-pressed"] === "true", "the tag to show it on");
    await until(async () => (await file()).startup.includes(ON), "the startup cheats to be saved");

    press(tagOf(ON, "auto"));
    await until(async () => !(await file()).startup.length, "it to be taken out");
    await until(() => tagOf(ON, "auto").attributes["aria-pressed"] === "false", "the tag to show it off");

    await saveConfigPart(() => ({ startupCheats: [OFF] }));
    store.app.menuPage = "again and again";
    await until(() => listed(active).includes(OFF), "the off cheat that autostarts");
    press(tagOf(OFF, "auto"));
    await until(async () => !(await file()).startup.length, "its autostart to be taken out");
    assert.ok(listed(active).includes(OFF), "nothing moves under the player's hand");
    active.listeners.pointerleave();
    await until(() => !listed(active).includes(OFF), "the row to leave");
});

test("an Autostart save that fails is said on its row, shows the file's state, and a retry that saves clears it", async () => {
    await reset();
    await until(() => tagOf(ON, "auto").attributes.disabled === false, "the startup cheats to be read");
    failSaves = 1;
    press(tagOf(ON, "auto"));
    await until(() => said(active, ON) === AUTOSTART_FAILED, "the failure on the row");
    await until(() => tagOf(ON, "auto").attributes["aria-pressed"] === "false", "back to what the file holds");
    assert.deepEqual((await file()).startup, []);

    press(tagOf(ON, "auto"));
    await until(() => tagOf(ON, "auto").attributes["aria-pressed"] === "true" && said(active, ON) === "", "the retry");
    assert.deepEqual((await file()).startup, [ON]);
});

test("a pin whose save fails goes back to the file's state and says so on its row; the next save that works clears it", async () => {
    await reset();
    await setPinned(OFF, true);
    await until(() => listed(pinned).includes(OFF), "the pinned cheat");
    failSaves = 1;
    press(tagOf(OFF, "pin"));
    await until(() => said(pinned, OFF) === PIN_FAILED, "the failure on the row");
    assert.equal(tagOf(OFF, "pin").attributes["aria-pressed"], "true", "back to what the file holds");
    assert.deepEqual((await file()).pins, [OFF]);

    press(tagOf(OFF, "pin"));
    await until(
        () => tagOf(OFF, "pin").attributes["aria-pressed"] === "false" && said(pinned, OFF) === "",
        "the retry to save and clear it"
    );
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

test("quick presses on a Pin tag end as the last press, in the file and on the tag", async () => {
    await reset();
    await setPinned(ON, true);
    await until(() => listed(pinned).includes(ON), "the pinned cheat");
    const tag = tagOf(ON, "pin");
    // Three presses before the first save answers: unpin, pin, unpin.
    const before = saves;
    press(tag);
    press(tag);
    press(tag);
    await until(() => saves === before + 3, "all three saves");
    await until(() => tag.attributes["aria-pressed"] === "false", "the tag to settle");
    assert.deepEqual((await file()).pins, [], "the file ends as the last press");
    pinned.listeners.pointerleave();
});

test("stacked, Active waits while the pointer is in Pinned, so a pinned cheat turned on doesn't move Pinned", async () => {
    await reset();
    await setPinned(OFF, true);
    await until(() => listed(pinned).includes(OFF), "the pinned cheat");
    // Stacked: Active's top above Pinned's.
    active.offsetTop = 0;
    pinned.offsetTop = 400;
    pinned.listeners.pointerenter();
    const before = listed(active);
    // Turned on (from its Pinned row): the game's states say so.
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
