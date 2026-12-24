// Account › Clickers › Automation › Orion and Account › Clickers › Automation › Poppy (#92) on the fake game. Each upgrade row shows its
// level, next cost or what unlocks it, a stop-at level, "Save for it" and a switch; the saving % has its own row.
// Every change saves cheatConfig.automation.<clicker> (and <clicker>Saving) to the game and the config file;
// switching an upgrade on switches its automation on; a save the game refuses puts the row back, says why at the row,
// and the next save that works clears it. Enable all covers every clicker on the tab; Disable all asks in the tray.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const {
    fake,
    gga,
    commands,
    updates,
    running,
    sent,
    fileSent,
    saveState,
    text,
    byClass,
    field,
    button,
    settle,
    until,
} = kit;
// The list the last save sent, once a save after `since` (updates.length before the change) has gone out.
const sentSince = (since, key) =>
    updates.slice(since).findLast((body) => key in body.cheatConfig.automation)?.cheatConfig.automation[key];

// The page: a tab per clicker, every tab mounted (0 Orion, 1 Poppy, 2 Bubba); Orion's is open first.
const page = (await importRepo("src/ui/pages/automation/clickers/clickers.js")).default.component();
const pane = (i) => byClass(page, "account-page-pane")[i];
const settings = (i) => byClass(page, "auto-settings")[i];
const tools = (i) => byClass(page, "auto-rest")[i];
const openTab = (label) =>
    byClass(page, "tabbed-list__tab")
        .find((node) => text(node).trim() === label)
        .listeners.click({ preventDefault() {} });
await until(() => kit.tile(page, "The Great Mega Reset"), "the Clickers page to load");
const orion = (name) => kit.thing(page, name, pane(0));
const poppy = (name) => kit.thing(page, name, pane(1));
const checkbox = async (thing) => kit.checkbox(await thing);
const saveBox = async (thing) => kit.saveSwitch(await thing);
const lines = async (thing) =>
    byClass(await thing, "press-head__line")
        .map(text)
        .filter(Boolean);
// What a pressed upgrade's switch says went wrong.
const refusal = (node) => byClass(node, "press-switch__note").map(text).join("");

test("the Owl tab has Orion's switch, feathers, the saving % and every upgrade with its level and cost", async () => {
    assert.equal(kit.status(page, "Orion"), "Off");
    assert.match(text(page), /4\.2B feathers · 3\.1M per second/);
    assert.equal(byClass(pane(0), "press-tile").length, 9);
    assert.equal(kit.note(pane(0), "Feather Generation"), "Off");
    assert.deepEqual((await lines(orion("Feather Generation"))).slice(-2), ["Level 14", "Next level 2.78K feathers"]);
    assert.equal(
        (await lines(orion("The Great Mega Reset"))).at(-1),
        "Unlocks at 100B feathers produced",
        "locked stays listed"
    );
    assert.equal(field(settings(0)).attributes.value, "10", "the saving % the game holds");
    assert.match(text(tools(0)), /All 9 Orion upgrades/, "the right side says what its buttons act on");
});

test("the preset shows: The Great Mega Reset and Feather Restart are saved for, both off", async () => {
    assert.equal((await saveBox(orion("The Great Mega Reset"))).attributes.checked, true);
    assert.equal((await checkbox(orion("The Great Mega Reset"))).attributes.checked, false);
    assert.equal((await saveBox(orion("Feather Restart"))).attributes.checked, true);
    assert.equal((await saveBox(orion("Feather Generation"))).attributes.checked, false);
});

test("switching an upgrade on keeps the preset, saves it, and switches Orion on now and at start", async () => {
    const since = commands.length;
    await (await checkbox(orion("Feather Generation"))).listeners.change({ target: { checked: true } });
    await until(() => running("automation orion") && fileSent("orion"), "Orion to go on");
    await kit.idle();
    assert.deepEqual(sent("orion"), [
        { id: "8", on: false, save: true },
        { id: "4", on: false, save: true },
        { id: "0", on: true },
    ]);
    assert.deepEqual(fileSent("orion"), sent("orion"), "the config file got the same list");
    assert.equal(sent("orionSaving"), undefined, "the saving % saves on its own, not with the list");
    assert.deepEqual(commands.slice(since), [["automation orion", true]]);
    assert.deepEqual(fake.startup, ["automation orion"]);
});

test("Save for it saves on flip; switched off, it leaves nothing in the list", async () => {
    let since = updates.length;
    await (await saveBox(orion("Feather Cheapener"))).listeners.change({ target: { checked: true } });
    await until(() => sentSince(since, "orion")?.some(({ id, save }) => id === "3" && save), "Save for it to save");
    assert.equal((await saveBox(orion("Feather Cheapener"))).attributes.checked, true);

    since = updates.length;
    await (await saveBox(orion("Feather Restart"))).listeners.change({ target: { checked: false } });
    await until(() => sentSince(since, "orion")?.every(({ id }) => id !== "4"), "off to drop the off, plain row");
    assert.equal((await saveBox(orion("Feather Restart"))).attributes.checked, false);
});

test("two quick Save for it flips save in order, and the last one stands", async () => {
    fake.holdUpdates = settle(40);
    const box = await saveBox(orion("Shiny Feathers"));
    const since = updates.length;
    const first = box.listeners.change({ target: { checked: true } });
    const second = box.listeners.change({ target: { checked: false } });
    await Promise.all([first, second]);
    await until(() => updates.length >= since + 2, "both flips to save");
    await settle(100);
    fake.holdUpdates = null;
    assert.equal(
        sent("orion").find(({ id }) => id === "6"),
        undefined,
        "the second flip (off) saved last"
    );
    assert.equal((await saveBox(orion("Shiny Feathers"))).attributes.checked, false);
});

test("the saving % saves on Enter; a value out of range is refused at the row and nothing is sent", async () => {
    const saving = settings(0);
    await kit.type(saving, "25");
    assert.equal(sent("orionSaving"), 25);
    assert.equal(fileSent("orionSaving"), 25);

    const before = updates.length;
    await kit.type(saving, "150");
    assert.equal(updates.length, before, "nothing is sent");
    assert.match(saveState(saving), /save-state--error/);
    assert.match(text(saving), /a whole number from 0 to 100/);

    await kit.type(saving, "30");
    assert.equal(sent("orionSaving"), 30);
    assert.doesNotMatch(saveState(saving), /error/, "the next save that works clears the failure");
});

test("a save the game refuses puts the switch back, says why at the row, and a retry works", async () => {
    const node = await orion("Bonuses of Orion");
    fake.refuseNextUpdates = 1;
    await kit.flip(node, true);
    await until(() => /the game is busy/.test(refusal(node)), "the refusal to show");
    assert.equal(kit.checkbox(node).checked, false, "the switch reads the game again");

    await kit.flip(node, true);
    await until(() => sent("orion").some(({ id, on }) => id === "1" && on), "the retry to save");
    await until(() => !/busy/.test(refusal(node)) && kit.checkbox(node).checked, "the retry to clear the failure");
});

test("a stop-at level saves on Enter, empty is no limit", async () => {
    const node = await orion("Feather Generation");
    const stopAt = () => sent("orion").find(({ id }) => id === "0")?.stopAt;
    await kit.type(node, "40");
    assert.equal(stopAt(), 40);
    const since = updates.length;
    await kit.type(node, "");
    await until(() => updates.length > since, "the empty field to save");
    assert.equal(stopAt(), undefined);
});

test("after a save the tab reads the game again, so the level and cost follow", async () => {
    const node = await orion("Feather Generation");
    const before = gga.OptionsListAccount[254];
    gga.OptionsListAccount[254] = before + 3; // the game moved on since the tab read it
    await kit.type(node, "90");
    await until(() => text(node).includes(`Level ${before + 3}`), "the level the game holds now");
    gga.OptionsListAccount[254] = before;
});

test("Disable all asks in the tray, then switches every upgrade off and keeps Save for it", async () => {
    // Feather Generation is on; Feather Cheapener and the Mega Reset are saved for.
    assert.ok(sent("orion").some(({ on }) => on));
    const before = updates.length;
    await button(tools(0), "Disable all").listeners.click({ preventDefault() {} });
    await settle();
    assert.match(text(tools(0)), /Disable \d+ Orion upgrades?\?/, "the tray's line asks");
    assert.equal(updates.length, before, "asking saves nothing");

    await byClass(tools(0), "tabbed-list__yes")[0].listeners.click({});
    await until(() => sent("orion").every(({ on }) => !on), "every upgrade to switch off");
    assert.equal(sent("orion").find(({ id }) => id === "8").save, true, "Save for it stays");
    assert.equal(sent("orion").find(({ id }) => id === "3").save, true, "Save for it stays");
});

test("the Poppy tab has one switch, and Poppy and the Tar Pit each with a heading and a saving %", async () => {
    await openTab("Poppy"); // the title's stats follow the open tab
    assert.ok(kit.row(page, "Poppy") && !kit.row(page, "Tar Pit"));
    assert.deepEqual(
        byClass(pane(1), "press-part").map((part) => [
            text(byClass(part, "account-section__title")[0]),
            byClass(part, "press-tile").length,
        ]),
        [
            ["Poppy", 12],
            ["Tar Pit", 8],
        ]
    );
    assert.match(text(page), /3\.4M fish/);
    assert.match(text(page), /8\.4K tartar fish/);
    assert.equal(byClass(settings(1), "press-field").length, 2);
    assert.match((await lines(poppy("Oily Worm"))).join(), /Needs more megafish/);
    assert.match((await lines(poppy("Greatest Catch"))).join(), /Unlocks at 2\.1B fish caught/);
});

test("a Tar Pit upgrade switches Poppy on, and saves in the Tar Pit's own list", async () => {
    await (await checkbox(poppy("Sticky Reel"))).listeners.change({ target: { checked: true } });
    await until(() => running("automation poppy") && fake.startup.includes("automation poppy"), "Poppy to go on");
    assert.deepEqual(
        sent("poppyTarpit").map(({ id, on }) => [id, on]),
        [["1", true]]
    );
    assert.equal(sent("poppy"), undefined, "Poppy's own list isn't touched");
});

test("Enable all on the Poppy tab switches every upgrade of both on, and Poppy with them", async () => {
    await button(tools(1), "Enable all").listeners.click({ preventDefault() {} });
    await until(() => running("automation poppy"), "the automation to go on");
    await until(
        () => sent("poppyTarpit")?.length === 8 && sent("poppyTarpit").every(({ on }) => on),
        "the Tar Pit list"
    );
    const poppy = updates.findLast((body) => body.cheatConfig.automation.poppy)?.cheatConfig.automation.poppy;
    assert.equal(poppy.length, 12);
    assert.ok(poppy.every(({ on }) => on));
    assert.deepEqual(
        fake.startup.filter((command) => /poppy|tarpit/.test(command)),
        ["automation poppy"]
    );
    // Enable all saves the lists only; each saving % stays as it was.
    assert.equal(sent("poppyTarpitSaving"), undefined);
    assert.equal(sent("poppySaving"), undefined);
});
