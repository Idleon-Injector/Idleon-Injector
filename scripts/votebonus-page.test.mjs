// Account › Ballot & Meritocracy on the fake game (#5): both lists' bonuses as pictures under two headings, each with its
// short name and what it gives; the week's one is named beside its heading. A pressed bonus shows on the right with its
// own switch; with none pressed wide votebonus's switch ("Weekly bonuses") and Enable all and Disable all stand there.
// The bonus switches save cheatConfig.wide.votebonus, a list of { id, on }. Its default, { id: "all", on: true }, shows
// every switch on; switching a bonus on switches wide votebonus on, now and at start. The cheat has no row in the page's
// Cheats panel: its switch is the page's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, shown, byClass, checkbox, until, updates, saves, fake, commands } = kit;
const definition = (await importRepo("src/ui/pages/account/ballot-meritocracy/ballot-meritocracy.js")).default;
const page = definition.component();
const tiles = () => byClass(page, "press-tile");
const nameOf = (tile) => text(byClass(tile, "press-tile__name")[0]);
const noteOf = (tile) => text(byClass(tile, "press-tile__note")[0]);
await until(() => tiles().length > 0, "the page to load");
const BALLOT = 35;
const ALL = BALLOT + 28;
const GP = "Guild GP";
const SHINY = "Shiny Critters";
const tile = (name) => tiles().find((node) => nameOf(node) === name);
// Press a bonus: its right side, made on the first press.
const press = async (name) => {
    if (!/is-open/.test(tile(name).attributes.class)) await tile(name).listeners.click({ detail: 1 });
    const side = () => byClass(page, "press-lines").find((node) => text(byClass(node, "press-head__name")[0]) === name);
    await until(() => side() && !side().parentNode.attributes.hidden, `${name} on the right`);
    return byClass(side(), "press-switch")[0];
};
// The picks the newest update (or file save) sent.
const sent = () => updates.findLast((body) => body.cheatConfig.wide)?.cheatConfig.wide.votebonus;
const fileSent = () => saves.findLast((body) => body.cheatConfig?.wide)?.cheatConfig.wide.votebonus;
const main = () => byClass(page, "automation-row")[0];
const mainLine = () => text(byClass(main(), "automation-row__status")[0]);
const isOn = async (name) => Boolean(checkbox(await press(name)).attributes.checked);
const counting = () =>
    tiles()
        .filter((node) => !/is-bare/.test(node.attributes.class))
        .map(nameOf);
const note = async (name) => text(byClass(await press(name), "press-switch__note")[0]);

test("both lists stand under each other: a picture for every bonus, its short name and what it gives", async () => {
    assert.equal(tiles().length, ALL);
    assert.equal(nameOf(tiles()[0]), "Damage");
    assert.match(noteOf(tiles()[0]), /^1\.31x/);
    assert.match(noteOf(tile(GP)), /^\+37\.5/);
    assert.ok(
        tiles().every((node) => nameOf(node).length <= 20),
        "each of the game's bonuses has a short name"
    );
    const row = await press(GP);
    assert.equal(checkbox(row).attributes["aria-label"], "Guild GP: Count every week");
    assert.equal(row.attributes["data-change-label"], "Guild GP · Count every week");
    assert.match(
        text(row.parentNode),
        /Logging in each day gives \+37\.5 more GP to your guild/,
        "the game's sentence"
    );
});

test("the two alike are told apart, and the pressed one says so", async () => {
    assert.match(text((await press("Damage 2")).parentNode), /The game lists this one twice/);
});

test("nothing picked yet shows every switch on; while the cheat is off only the week's two count", async () => {
    assert.equal(await isOn(GP), true);
    assert.equal(mainLine(), "Off. Only this week's bonuses count.");
    assert.equal(Boolean(checkbox(main()).attributes.checked), false);
    assert.deepEqual(counting(), ["All Stats", SHINY]);
    assert.match(noteOf(tile(GP)), /Doesn't count/, "in words too, for a screen reader");
    assert.equal(await note(GP), "Weekly bonuses are off: nothing here counts.");
    assert.match(await note(SHINY), /^This week's bonus/);
    assert.deepEqual(byClass(page, "votes-now").map(shown), ["This week All Stats", "This week Shiny Critters"]);
});

test("the main switch turns wide votebonus on and off, now and at start", async () => {
    await kit.flip(main(), true);
    assert.deepEqual(commands.at(-1), ["wide votebonus", true]);
    assert.equal(fake.cheats["wide votebonus"], true, "on now");
    assert.ok(fake.startup.includes("wide votebonus"), "and at start");
    assert.equal(mainLine(), "Every bonus that is on counts every week.");
    assert.equal(counting().length, ALL);
    assert.equal(await note(GP), "");
    await kit.flip(main(), false);
    assert.deepEqual(commands.at(-1), ["wide votebonus", false]);
    assert.ok(!fake.startup.includes("wide votebonus"), "and at start");
    assert.match(mainLine(), /^Off/);
});

test("while the cheat is off a pressed bonus offers to turn it on; a refusal is said there", async () => {
    const row = await press(GP);
    const turnOn = kit.button(row, "Turn on");
    assert.match(row.parentNode.attributes.class, /is-paused/);
    assert.equal(kit.button(await press(SHINY), "Turn on").attributes.hidden, true, "the week's own counts anyway");
    fake.refuseToggle = true;
    await turnOn.listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.match(await note(GP), /The game didn't run wide votebonus/);
    await turnOn.listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.equal(fake.cheats["wide votebonus"], true, "on now");
    assert.ok(fake.startup.includes("wide votebonus"), "and at start");
    assert.deepEqual([await note(GP), turnOn.attributes.hidden], ["", true]);
    assert.doesNotMatch(row.parentNode.attributes.class, /is-paused/);
    assert.equal(counting().length, ALL);
    await kit.flip(main(), false);
});

test("a main switch the game refuses goes back and says why at its row; the next try works", async () => {
    fake.refuseToggle = true;
    await kit.flip(main(), true);
    assert.equal(fake.cheats["wide votebonus"], false);
    assert.equal(Boolean(checkbox(main()).checked), false);
    assert.match(text(main()), /The game didn't run wide votebonus/);
    await kit.flip(main(), true);
    assert.equal(fake.cheats["wide votebonus"], true);
    assert.doesNotMatch(text(main()), /didn't run/);
    await kit.flip(main(), false);
});

test("a refused save while nothing is picked yet puts every switch back on, and says why there and on its tile", async () => {
    // The page's own read after the save fails too, so only the save's read-back of the picks puts them back.
    const ninjaInfo = kit.gga.CustomLists.h.NinjaInfo;
    const ballot = ninjaInfo[38];
    ninjaInfo[38] = undefined;
    fake.refuseNextUpdates = 1;
    await kit.flip(await press(GP), false);
    ninjaInfo[38] = ballot;
    assert.match(await note(GP), /the game is busy/i);
    assert.equal(noteOf(tile(GP)), "Not saved");
    assert.equal(await isOn(GP), true);
    assert.equal(await isOn(SHINY), true);
    await kit.button(page, "Refresh").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.doesNotMatch(noteOf(tile(GP)), /Not saved/, "the player's own Refresh takes it back");
});

test("switching the GP bonus off saves every other bonus on, one by one; the cheat stays off", async () => {
    await kit.flip(await press(GP), false);
    const list = sent();
    assert.equal(list.length, ALL - 1);
    assert.ok(list.every((pick) => pick.on && pick.id !== "ballot4"));
    assert.deepEqual(fileSent(), list);
    assert.equal(await isOn(GP), false);
    assert.equal(await isOn(SHINY), true);
    assert.equal(fake.cheats["wide votebonus"], false);
});

test("Disable all asks, then saves an empty list: none picked", async () => {
    await kit.askAndConfirm(page, "Disable all", `Disable ${ALL - 1} bonuses?`);
    await until(() => sent().length === 0, "every bonus switched off");
    assert.equal(await isOn(SHINY), false);
});

test("one bonus switched on saves just it and switches the cheat on, now and at start", async () => {
    await kit.flip(await press(SHINY), true);
    assert.deepEqual(sent(), [{ id: "meritocracy4", on: true }]);
    assert.equal(fake.cheats["wide votebonus"], true, "on now");
    assert.ok(fake.startup.includes("wide votebonus"), "and at start");
    assert.ok(checkbox(main()).attributes.checked, "the main switch shows it");
    assert.match(mainLine(), /^On, since a bonus was switched on/);
    await kit.button(page, "Refresh").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.equal(await isOn(SHINY), true);
    assert.equal(await isOn(GP), false);
});

test("Enable all switches every bonus on in one save", async () => {
    const before = updates.length;
    await kit.button(page, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => sent().length === ALL, "every bonus switched on");
    await kit.idle();
    assert.equal(updates.length, before + 1);
    assert.equal(await isOn(GP), true);
    assert.equal(kit.button(page, "Enable all"), undefined, "nothing left to switch on");
});

test("the main switch's read-back waits its turn behind a bonus save asked for after it", async () => {
    await kit.flip(main(), false);
    const shiny = checkbox(await press(SHINY));
    let release;
    fake.holdUpdates = new Promise((resolve) => (release = resolve));
    const reads = fake.stateReads;
    const before = updates.length;
    checkbox(main()).listeners.change({ target: { checked: true } });
    shiny.listeners.change({ target: { checked: false } });
    await until(() => updates.length > before, "the bonus save");
    await kit.settle(50);
    assert.equal(fake.stateReads, reads, "no read of the page while the save it queued behind waits");
    fake.holdUpdates = null;
    release();
    await kit.idle();
    await kit.idle();
    assert.equal(await isOn(SHINY), false);
    assert.equal(mainLine(), "Every bonus that is on counts every week.");
    assert.ok(!sent().some(({ id, on }) => id === "meritocracy4" && on));
});

test("a bonus without a short name, or another one in a known one's place, shows the game's sentence", async () => {
    const list = kit.gga.CustomLists.h.NinjaInfo[41];
    const was = [...list];
    list[12] = "Makes_every_Mushroom_{%_bigger";
    list.push("A_brand_new_bonus_of_{%", 5, 0);
    await kit.button(page, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => tiles().length === ALL + 1, "the new bonus");
    assert.ok(tiles().some((node) => /^Makes every Mushroom/.test(nameOf(node))));
    assert.match(nameOf(tiles().at(-1)), /^A brand new bonus of/);
    assert.equal(tile(SHINY), undefined);
    list.splice(0, Infinity, ...was);
    await kit.button(page, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => tiles().length === ALL, "the list as it was");
});

test("the menu's search finds a bonus by its short name and by the game's words", async () => {
    const lines = await definition.lines();
    assert.equal(lines.length, ALL);
    assert.deepEqual(lines[4], [GP, "Logging in each day gives +37.5 more GP to your guild than you normally do"]);
    assert.ok(lines.every(([name, words], i) => tiles()[i].attributes["data-search"] === `${name} ${words}`));
});

// ---- What the review of #695 found ----

const click = async (label, root = page) => {
    await kit.button(root, label).listeners.click({ preventDefault() {} });
    await kit.idle();
    await kit.idle();
};
const where = () => text(byClass(page, "press-values__where")[0]);
// Beside the list the pressed bonus says it, on a phone the list's head.
const noticeOf = async (name) => byClass((await press(name)).parentNode, "votes-notice")[0];
const notice = async (name) => {
    const node = await noticeOf(name);
    return node.attributes.hidden ? "" : text(node);
};
const turnOn = (row) => byClass(row, "account-btn").find((node) => /Turn on/.test(text(node)));
/** Every bonus on, the cheat off, nothing left from before. */
const startOver = async () => {
    await kit.flip(main(), false);
    if (kit.button(page, "Enable all")) await click("Enable all");
    await kit.flip(main(), false);
    await click("Refresh");
};

test("a save the file lacks can be sent again as it is, wherever the page stands", async () => {
    await startOver();
    fake.failSave = true;
    await kit.flip(await press(GP), false);
    fake.failSave = false;
    assert.match(
        await notice(GP),
        /Not saved to the config file\. It's lost at the next start\..*Save again/,
        "over a pressed one"
    );
    assert.doesNotMatch(await notice(GP), /Enable all/);
    assert.match(await notice(SHINY), /Save again/, "with another pressed too");
    const before = commands.length;
    await click("Save again", await noticeOf(GP));
    assert.equal(fileSent().length, ALL - 1, "the picks as they are");
    assert.equal(fake.cheats["wide votebonus"], false, "the cheat stays off");
    assert.equal(commands.length, before);
    assert.equal(await notice(GP), "");
    assert.equal(await isOn(GP), false);
    assert.doesNotMatch(noteOf(tile(GP)), /Not saved/);
    assert.equal(await note(GP), "Weekly bonuses are off: nothing here counts.");
});

test("a bulk save the file lacks goes once it is sent again", async () => {
    await startOver();
    fake.failSave = true;
    await kit.askAndConfirm(page, "Disable all", `Disable ${ALL} bonuses?`);
    fake.failSave = false;
    await kit.idle();
    assert.match(where(), /not saved to the file/i);
    await click("Save again", byClass(page, "press-values__where")[0]);
    assert.deepEqual(fileSent(), []);
    assert.doesNotMatch(where(), /not saved|Save again.*Save again/i);
    assert.match(where(), /^2 count now/);
});

test("Turn on says when it only worked until the next start, and Refresh takes it back", async () => {
    await startOver();
    const row = await press(GP);
    fake.failSave = true;
    await turnOn(row).listeners.click({ preventDefault() {} });
    await kit.idle();
    fake.failSave = false;
    assert.equal(fake.cheats["wide votebonus"], true);
    assert.ok(!fake.startup.includes("wide votebonus"));
    assert.match(await note(GP), /^On now, but not at the next start: /);
    await click("Refresh");
    assert.equal(await note(GP), "");
});

test("Turn on shows what the game answered, also when the page can't read the game after it", async () => {
    await startOver();
    const row = await press(GP);
    fake.serverCopyOnly = true;
    await turnOn(row).listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.deepEqual([await note(GP), turnOn(row).attributes.hidden], ["", true]);
    assert.equal(Boolean(checkbox(main()).attributes.checked), true);
    fake.serverCopyOnly = false;
    await click("Refresh");
});

test("a held Enter doesn't press Turn on", async () => {
    await startOver();
    let stopped = false;
    turnOn(await press(GP)).listeners.keydown({ key: "Enter", repeat: true, preventDefault: () => (stopped = true) });
    assert.ok(stopped);
});

test("a bonus stops saying Not saved once a save for all of them has it", async () => {
    await startOver();
    fake.refuseNextUpdates = 1;
    await kit.flip(await press(GP), false);
    assert.equal(noteOf(tile(GP)), "Not saved");
    await click("Enable all");
    assert.doesNotMatch(noteOf(tile(GP)), /Not saved/);
    assert.equal(await note(GP), "");
});

test("before the Ballot's menu is made its week is said to be unknown, not counted out", async () => {
    await startOver();
    const actors = kit.gga.PixelHelperActor;
    const menu = actors[25];
    actors[25] = 0;
    await click("Refresh");
    assert.equal(shown(byClass(page, "votes-now")[0]), "This week isn't known yet");
    assert.match(noteOf(tile("All Stats")), /Not known if it counts/);
    assert.match(where(), /^At least 1 counts now/);
    assert.equal(await note("All Stats"), "Weekly bonuses are off. This week's one isn't known yet.");
    assert.ok(!turnOn(await press("All Stats")).attributes.hidden);
    actors[25] = menu;
    await click("Refresh");
    assert.match(where(), /^2 count now/);
    assert.match(await note("All Stats"), /^This week's bonus/);
});

test("the Ballot's second bonus counts while it stands in for a winner out of reach", async () => {
    await startOver();
    const actors = kit.gga.PixelHelperActor;
    const player = actors[3];
    const needs = kit.gga.CustomLists.h.NinjaInfo[38];
    const was = needs[8];
    needs[8] = 4;
    actors[3] = { behaviors: { getBehavior: () => ({ _GenINFO: Array(59).fill(3) }) } };
    await click("Refresh");
    const second = nameOf(tiles()[1]);
    assert.doesNotMatch(noteOf(tiles()[1]), /Doesn't count/);
    assert.match(where(), /^3 count now/);
    assert.equal(await note(second), "It counts now: this week's one needs a world you haven't reached.");
    assert.equal(shown(byClass(page, "votes-now")[0]), "This week All Stats", "the winner stays the week's one");
    needs[8] = was;
    actors[3] = player;
    await click("Refresh");
    assert.match(noteOf(tiles()[1]), /Doesn't count/);
});

test("not knowing whether the cheat runs is said, never as off", async () => {
    await startOver();
    await kit.flip(main(), true);
    const ninjaInfo = kit.gga.CustomLists.h.NinjaInfo;
    const ballot = ninjaInfo[38];
    ninjaInfo[38] = undefined; // the read after it fails too
    fake.refuseToggle = true;
    await kit.flip(main(), false);
    ninjaInfo[38] = ballot;
    assert.match(mainLine(), /^Unknown/);
    const row = await press(GP);
    assert.equal(await note(GP), "Not known if weekly bonuses are on: press Refresh.");
    assert.equal(turnOn(row).attributes.hidden, true);
    assert.match(noteOf(tile(GP)), /Not known if it counts/);
    await click("Refresh");
    assert.equal(await note(GP), "");
});

test("Change all stands over both lists, so a search never takes it away", () => {
    const change = byClass(page, "press-all");
    assert.equal(change.length, 1);
    assert.ok(byClass(byClass(page, "tabbed-list__head")[0], "press-all").includes(change[0]));
    assert.equal(text(change[0]), `Change all ${ALL} bonuses`);
});

test("it is in the Account section, after Event Shop; its cheat runs from the page, not its Cheats panel", async () => {
    const { PAGE_CHEATS, PAGE_RUNS, cheatsOfPage, isPageCheat } = await importRepo("src/ui/menu/pageCheats.js");
    assert.equal(PAGE_CHEATS["account:Ballot & Meritocracy"], undefined);
    assert.deepEqual(cheatsOfPage({ world: "account", system: "Ballot & Meritocracy" }), []);
    assert.equal(PAGE_RUNS["wide votebonus"], "Ballot & Meritocracy");
    assert.equal(isPageCheat("wide votebonus"), true, "out of the Cheats area too; it stays a command");
    const { WORLDS } = await importRepo("src/ui/menu/menuModel.js");
    const systems = WORLDS.find(({ id }) => id === "account").systems;
    assert.equal(systems[systems.indexOf("Event Shop") + 1], "Ballot & Meritocracy");
});
