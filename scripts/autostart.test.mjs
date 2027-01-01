// Autostart on a cheat row (menu/autostart.js, SystemCheats.js): every cheat row can have its cheat turned on each time
// the injector starts. It changes the config file's startup list, and only its own
// entry in it; one that starts by itself but is off now stays in sight; a dangerous cheat isn't offered it, but can be
// taken out; and a save that fails is said on its row.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
// The next `failSaves` file saves fail, as a locked config.custom.js does.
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
const { store } = await loadUi(router);
globalThis.window = { addEventListener() {} };
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { fetchConfig, saveConfigPart } = await importRepo("src/ui/services/api.js");
const { autostarts, setAutostart, startValueOf, takeStartup } = await importRepo("src/ui/menu/autostart.js");
const { AUTOSTART_FAILED, CheatRow } = await importRepo("src/ui/components/SystemCheats.js");
await store.loadCheats();
await store.loadCheatStates();

const find = (node, test) => (test(node) ? [node] : (node.childNodes ?? []).flatMap((child) => find(child, test)));
const classOf = (node) => node.className ?? node.attributes?.class ?? "";
const text = (node) => (typeof node === "string" ? node : (node.data ?? (node.childNodes ?? []).map(text).join("")));
const startup = async () => (await fetchConfig()).startupCheats;
const hold = async (...list) => {
    await saveConfigPart(() => ({ startupCheats: list }));
    takeStartup(await fetchConfig());
};
const rowFor = (cheat, more = {}) =>
    CheatRow({ cheat, label: cheat, ...more }, { openId: van.state(null), config: van.state(null) });
const autoOf = (row) => find(row, (node) => /\bauto-start\b/.test(classOf(node)))[0];
const isOn = (row) => autoOf(row).attributes["aria-pressed"] === "true";
const press = (row, detail = 1) => autoOf(row).listeners.click({ currentTarget: autoOf(row), detail });
const said = (row) => text(find(row, (node) => /system-cheats__said/.test(classOf(node)))[0]);
const waits = (row) => /\bis-waiting\b/.test(classOf(row));
// On in the fake game: godlike crit. Off: godlike food.
const ON = "godlike crit";
const OFF = "godlike food";

test("Autostart on and off changes only that cheat's entry in the file's startup list", async () => {
    await hold("w1 anvil", "multiply damage 3");
    const row = rowFor(ON);
    assert.equal(isOn(row), false);
    press(row);
    await until(() => isOn(row), "the box to show it");
    await until(async () => (await startup()).includes(ON), "the save");
    assert.deepEqual((await startup()).sort(), [ON, "multiply damage 3", "w1 anvil"].sort());
    press(row);
    await until(async () => !(await startup()).includes(ON), "it to be taken out");
    assert.deepEqual((await startup()).sort(), ["multiply damage 3", "w1 anvil"]);
    assert.equal(isOn(row), false);
});

test("Autostart is a sign with its words as a hover label, before the pin; what is on is marked on the row", async () => {
    await hold(ON);
    const row = rowFor(ON);
    const [auto, pin] = [autoOf(row), find(row, (node) => /\bcheat-pin\b/.test(classOf(node)))[0]];
    assert.equal(text(auto), "", "a sign, no word: a touch screen shows its data-word");
    assert.equal(auto.attributes["data-word"], "Autostart");
    assert.equal(auto.attributes["aria-label"], `Autostart ${ON}`);
    assert.equal(auto.attributes["aria-pressed"], "true");
    assert.equal(pin.attributes["aria-label"], `Pin ${ON} to Home and the game bar`);
    assert.match(classOf(row), /\bhas-auto\b/, "a long name ends before a sign that stays in sight");
    assert.doesNotMatch(classOf(rowFor(OFF)), /\bhas-(auto|pin)\b/);
    const order = find(row, (node) => node === auto || node === pin || node.attributes?.role === "switch");
    assert.deepEqual(order.slice(0, 2), [auto, pin]);
    const css = await readFile(new URL("../src/ui/styles/system-cheats.css", import.meta.url), "utf8");
    assert.match(
        css,
        /\.auto-start\.is-auto,\n\.cheat-pin\.is-pinned \{\s+opacity: 1;/,
        "on: in sight without pointing"
    );
});

test("one that starts by itself but is off now says so in sight; one that is on, or off for good, doesn't", async () => {
    await hold(ON, OFF);
    const [on, off, other] = [ON, OFF, "w1 anvil"].map((cheat) => rowFor(cheat));
    assert.equal(waits(off), true);
    assert.equal(waits(on), false, "it runs: nothing to point out");
    assert.equal(waits(other), false);
    press(off);
    await until(() => !waits(off), "taken out");
});

test("a pinned automation's switch changes its Autostart as its page's does; an ordinary cheat's doesn't", async () => {
    await hold();
    const { getAutomations, switchAutomation } = await importRepo("src/cheats/core/automations.js");
    const { id } = getAutomations().find(({ cheat }) => cheat === "automation vault");
    const flip = async (row, on) => {
        if (row === vault) switchAutomation(id, on); // the fake game only notes that the cheat ran
        const node = find(row, ({ attributes }) => attributes?.role === "switch")[0];
        await node.listeners.change({ target: { checked: on } });
        await store.loadCheatStates(); // the game's own news of it
    };
    const vault = rowFor("automation vault");
    await flip(vault, true);
    await until(() => isOn(vault), "its box to show it");
    assert.deepEqual(await startup(), ["automation vault"]);
    press(vault);
    await until(async () => !(await startup()).length, "taken out by hand");
    await flip(vault, false);
    await flip(vault, true);
    await until(() => isOn(vault), "in again");
    await flip(vault, false);
    await until(() => !isOn(vault), "out with it");
    assert.deepEqual(await startup(), []);

    // It doesn't wait for the automation pages' queue either.
    const { inTurn } = await importRepo("src/ui/components/views/account/automation.js");
    let release;
    const ahead = inTurn(() => new Promise((resolve) => (release = resolve)));
    await flip(rowFor(OFF), true);
    release();
    await ahead;
    assert.deepEqual(await startup(), []);
    await flip(rowFor(OFF), false);

    // One whose save failed isn't read out as saved beside the reason.
    failSaves = 1;
    await flip(vault, true);
    assert.equal(said(vault), "It's on now, but couldn't be saved.");
    const status = find(vault, ({ attributes }) => attributes?.role === "status").map(text);
    assert.ok(!status.some((words) => /saved$/i.test(words)), status.join(" | "));
    await flip(vault, false);
});

test("a cheat that takes a value starts with the one in its field, keeps it, and refuses without one", async () => {
    await hold();
    const row = rowFor("multiply damage", { hint: "number" });
    const field = find(row, (node) => /system-cheats__value/.test(classOf(node)))[0];
    field.value = "";
    press(row);
    await until(() => said(row) === "Needs a number", "the reason on the row");
    assert.deepEqual(await startup(), []);

    field.value = "3";
    press(row);
    await until(async () => (await startup())[0] === "multiply damage 3", "its value with it");
    assert.equal(startValueOf("multiply damage"), "3");
    press(row);
    await until(async () => !(await startup()).length, "taken out with its value");
    press(row);
    await until(async () => (await startup())[0] === "multiply damage 3", "started the same again");

    const again = rowFor("multiply damage", { hint: "number" });
    assert.equal(find(again, (node) => /system-cheats__value/.test(classOf(node)))[0].value, "3", "its field shows it");
});

test("what is typed is never swapped for the value it started with before: a refused one says why", async () => {
    await hold("multiply damage 3");
    const row = rowFor("multiply damage", { hint: "number" });
    const field = find(row, (node) => /system-cheats__value/.test(classOf(node)))[0];
    press(row);
    await until(async () => !(await startup()).length, "taken out");
    field.value = "abc";
    press(row);
    await until(() => said(row) === "Not a number.", "the reason on the row");
    assert.deepEqual(await startup(), []);
});

test("a command that takes its value from a list starts with several: only the one in its fields comes or goes", async () => {
    await hold("drop item1 5", "drop item2 5");
    const row = rowFor("drop");
    const [choice, amount] = ["choice", "amount"].map(
        (name) => find(row, (node) => classOf(node).includes(`value-fields__${name}`))[0]
    );
    const type = (chip, count) => {
        choice.listeners.input({ target: { value: chip } });
        amount.listeners.input({ target: { value: count } });
    };
    assert.equal(isOn(row), true);
    press(row);
    await until(() => said(row) === "Which one? Grand Drift 5, Tiny Spark 5", "asked which");
    assert.equal((await startup()).length, 2, "nothing is taken out unasked");

    type("item0", "5");
    await until(() => !isOn(row), "the box to be about the typed one");
    press(row);
    await until(async () => (await startup()).length === 3, "added beside the others");
    type("Grand Drift", "5");
    await until(() => isOn(row), "the box to follow the fields");
    press(row);
    await until(async () => (await startup()).length === 2, "only that one taken out");
    assert.deepEqual(await startup(), ["drop item2 5", "drop item0 5"]);
});

test("a group in the list starts every cheat of it, which only the group's own row changes", async () => {
    await hold("godlike");
    const row = rowFor(ON);
    assert.equal(autostarts(ON), true);
    assert.equal(isOn(row), true);
    assert.equal(autoOf(row).attributes.disabled, true);
    assert.equal(autoOf(row).attributes.title, "Starts with godlike");
});

test("a dangerous cheat isn't offered Autostart, but one in the list can be taken out", async () => {
    await hold("w1 anvil");
    const kept = rowFor("w1 anvil", { dangerous: true });
    const other = rowFor(OFF, { dangerous: true });
    assert.equal(autoOf(other).attributes.hidden, true);
    assert.equal(autoOf(kept).attributes.hidden, false);
    press(kept);
    await until(async () => !(await startup()).length, "taken out");
    await until(() => autoOf(kept).attributes.hidden === true, "and not offered again");
});

test("Update already checks at startup, so the only Autostart action is removing an old entry", async () => {
    await hold("update");
    const row = rowFor("update");
    assert.equal(autoOf(row).attributes.hidden, false);
    press(row);
    await until(async () => !(await startup()).length, "old entry removed");
    await until(() => autoOf(row).attributes.hidden === true, "no second check offered");
});

test("an old depth cancellation can be removed but cannot be restored from an empty field", async () => {
    await hold("w7 spelunkdepth 0");
    const row = rowFor("w7 spelunkdepth", { hint: "depth" });
    press(row);
    await until(async () => !(await startup()).length, "old cancellation removed");
    row.querySelector(".system-cheats__value").value = "";
    press(row);
    await until(() => said(row).includes("above 0"), "a cancellation isn't kept for re-enabling");
    assert.deepEqual(await startup(), []);
});

test("a save that fails goes back to what the file holds and says so on its row; the next that works clears it", async () => {
    await hold();
    const row = rowFor(ON);
    failSaves = 1;
    press(row);
    await until(() => said(row) === AUTOSTART_FAILED, "the failure on the row");
    await until(() => !isOn(row), "back to what the file holds");
    assert.deepEqual(await startup(), []);
    press(row);
    await until(() => isOn(row) && said(row) === "", "the retry");
    assert.deepEqual(await startup(), [ON]);
});

test("quick presses end as the last one, in the file and on the box", async () => {
    await hold();
    const row = rowFor(ON);
    const before = saves;
    press(row);
    press(row);
    press(row);
    await until(() => saves === before + 3, "all three saves");
    await until(async () => (await startup()).length === 1, "the last press in the file");
    await until(() => isOn(row), "and on the box");
});

test("two cheats' Autostart pressed at once both land", async () => {
    await hold();
    await Promise.all([setAutostart(ON, true), setAutostart(OFF, true)]);
    assert.deepEqual((await startup()).sort(), [ON, OFF].sort());
});
