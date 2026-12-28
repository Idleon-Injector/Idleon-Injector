// Automation › Daily Gifts on the fake game: the automation's switch, whose line says what it is doing as the Overview
// does, then the Claim and Open switches, saved in cheatConfig.automation.dailygifts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, status, until } = kit;
const page = (await importRepo("src/ui/pages/automation/daily-gifts/daily-gifts.js")).default;
const tab = page.component();
await until(() => kit.row(tab, "Daily Gifts"), "the tab to load");

const box = () => kit.thing(tab, "Today's box");
const presents = () => kit.thing(tab, "Unopened boxes");

test("the automation's switch, off at first; then today's box and the unopened ones, both on, with no stop-at", async () => {
    assert.deepEqual(byClass(tab, "press-tile__name").map(text), ["Today's box", "Unopened boxes"]);
    for (const [name, thing] of [
        ["today's box", box],
        ["the unopened boxes", presents],
    ])
        assert.equal(kit.checkbox(await thing()).attributes.checked, true, `${name} on, as config.js has it`);
    assert.match(text(await box()), /08:00 UTC/);
    assert.equal(byClass(tab, "number-input").length, 0, "no stop-at");
    assert.equal(kit.running("automation dailygifts"), false);
    assert.equal(status(tab, "Daily Gifts"), "Off. 2 picked, turn it on to start.");
});

test("switching it on runs the automation and shows its status; off stops it", async () => {
    await kit.flip(kit.row(tab, "Daily Gifts"), true);
    assert.deepEqual(kit.commands.at(-1), ["automation dailygifts", true]);
    assert.equal(kit.running("automation dailygifts"), true);
    // The fake game has no character in a map.
    await until(() => status(tab, "Daily Gifts") === "Waiting for a character to be in game", "its status");
    await kit.flip(kit.row(tab, "Daily Gifts"), false);
    assert.equal(kit.running("automation dailygifts"), false);
    await until(() => /^Off\./.test(status(tab, "Daily Gifts")), "Off again");
});

test("it's in the Automation section with the account ones, and on the Overview", async () => {
    assert.equal(page.world, "automation");
    assert.equal(page.system, "Daily Gifts");
    const overview = (await importRepo("src/ui/pages/automation/overview/overview.js")).default.component();
    await until(() => kit.row(overview, "Daily Gifts"), "the Overview to list Daily Gifts");
});

test("each has their own switch; switching one on leaves Daily Gifts off", async () => {
    await kit.flip(await presents(), false);
    // Off is left out of the list, as on the other automation pages.
    assert.deepEqual(
        kit.sent("dailygifts").map(({ id, on }) => [id, on]),
        [["claim", true]]
    );
    await kit.flip(await box(), false);
    assert.deepEqual(kit.sent("dailygifts"), []);
    assert.equal(kit.running("automation dailygifts"), false);
    await kit.flip(await presents(), true);
    assert.deepEqual(
        kit.sent("dailygifts").map(({ id, on }) => [id, on]),
        [["open", true]]
    );
    assert.deepEqual([kit.running("automation dailygifts"), kit.fake.startup], [false, []]);
    assert.equal(status(tab, "Daily Gifts"), "Off. 1 picked, turn it on to start.");
});
