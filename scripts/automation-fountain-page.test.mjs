// Automation › Fountain (#443) on the fake game: the Fountain switch and the stacks full beside the title, then one tab
// per water (Lumi's pick 2026-12-07); in each, a group per coin with what it holds and does, its own saving % and its
// upgrades (level, next cost, a stop-at, "Save for it", a switch); locked ones say what unlocks them. A change saves
// cheatConfig.automation.fountain (a plain list) or that coin's place in fountainSaving; the page reads the game again after every save.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, note, sent, fileSent, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/fountain/fountain.js")).default.component();
const sections = (coin, root = tab) =>
    byClass(root, "press-part").filter((node) => text(byClass(node, "account-section__title")[0]) === `${coin} coins`);
const row = (name) => kit.thing(tab, name);
// What a coin's part says beside its name: what the automation does with it.
const statusOf = (coin) =>
    text(
        byClass(
            sections(coin).find((node) => !kit.isHidden(node)),
            "auto-doing"
        )[0]
    );
const UPGRADES = 60;
await until(() => kit.tile(tab, "Fountain Filling"), "the Fountain page to load");

test("the page shows the switch and the stacks, then a tab per water with a group per coin", async () => {
    const head = byClass(tab, "tabbed-list__head").at(-1);
    assert.deepEqual(byClass(head, "tabbed-list__tab").map(text), ["Blue Water", "Yellow Water", "Green Water"]);
    const panes = byClass(tab, "tabbed-list__body").at(-1).childNodes;
    assert.deepEqual(
        panes.map((pane) =>
            byClass(pane, "press-part")
                .filter((node) => !kit.isHidden(node))
                .map((node) => text(byClass(node, "account-section__title")[0]))
        ),
        [
            ["Bronze coins", "Silver coins", "Gold coins"],
            ["Gold coins", "Dollar coins", "Credit coins", "Treasury coins"],
            ["Treasury coins", "Moolah coins", "Shilling coins", "Greane coins"],
        ],
        "a water's own coins, and another water's coin where one of its upgrades costs that"
    );
    assert.ok(kit.tile(sections("Gold", panes[1])[0], "Marble Filling"), "Marble Filling costs gold");
    assert.equal(kit.tile(panes[0], "Marble Filling"), undefined);
    assert.equal(status(tab, "Fountain"), "Off");
    assert.match(text(tab), /1 \/ 6\s*stacks full/, "one stack holds 8 coins, the most one can");
    const tiles = byClass(tab, "press-tile").length;
    assert.equal(tiles - byClass(tab, "press-tile--small").length, UPGRADES);
    assert.match(note(tab, "Bronze"), /^[\d.,KMB]+$/, "a coin says what it holds");
    assert.equal(statusOf("Bronze"), "", "and nothing more while Fountain is off");
    assert.equal(String(kit.field(await row("Bronze")).attributes.value), "10");
    assert.match(text(await row("Bronze")), /Fountain is off\./);
    assert.ok(kit.tile(sections("Bronze")[0], "Fountain Filling"), "an upgrade sits in its coin's part");
    assert.match(
        text(await row("Fountain Filling")),
        /Level 10Next level 3 bronze/,
        "1.1^10 rounds up, as in the game"
    );
    assert.match(text(await row("Currency Booster I")), /\+\d+% more/, "the game's line with its bonus filled in");
    assert.match(
        text(await row("Extra Space")),
        /Coins can appear in 6 different areas on the ground\. This means your current max coin capacity is 48 coins/,
        "the line's $ and # filled in as the Fountain's menu does"
    );
    assert.match(text(await row("Yellow Water")), /Unlocks once .+ is level 10/);
    assert.match(
        text(await row("Red Water")),
        /Unlocks once Green Water has a level/,
        "Green Water waits for its unlock"
    );
});

test("switching an upgrade on saves it and leaves Fountain off; its own switch starts it, and its coin says what it does", async () => {
    await kit.flip(await row("Fountain Filling"), true);
    assert.deepEqual(sent("fountain"), [{ id: "9", on: true }]);
    assert.deepEqual(fileSent("fountain"), [{ id: "9", on: true }]);
    assert.equal(statusOf("Bronze"), "", "nothing while Fountain is off");
    assert.deepEqual([kit.running("automation fountain"), kit.fake.startup], [false, []]);
    await kit.flip(kit.row(tab, "Fountain"), true);
    assert.deepEqual([kit.running("automation fountain"), kit.fake.startup], [true, ["automation fountain"]]);
    await until(
        () => statusOf("Bronze") === "Buying cheapest first",
        () => `the bronze line, not "${statusOf("Bronze")}"`
    );
    assert.equal(statusOf("Silver"), "Nothing switched on");
});

test("Save for it saves with the upgrade, and the coin's line names the goal", async () => {
    await kit.flipSave(await row("Fountain Filling"), true);
    assert.deepEqual(sent("fountain"), [{ id: "9", on: true, save: true }]);
    await until(
        () => statusOf("Bronze") === "Saving for Fountain Filling, 3",
        () => statusOf("Bronze")
    );
    await kit.flipSave(await row("Fountain Filling"), false);
    await until(
        () => statusOf("Bronze") === "Buying cheapest first",
        () => statusOf("Bronze")
    );
});

test("a stop-at saves with the upgrade's switch, and a locked upgrade can be switched on ahead", async () => {
    await kit.type(await row("Fountain Filling"), "25");
    assert.deepEqual(
        sent("fountain").find(({ id }) => id === "9"),
        { id: "9", on: true, stopAt: 25 }
    );
    await kit.flip(await row("Red Water"), true);
    assert.ok(sent("fountain").some(({ id, on }) => id === "40" && on));
    assert.equal(statusOf("Greane"), "Waiting for an unlock", "a locked upgrade can't buy yet");
});

test("a coin whose switched-on upgrades are all at their stop-at says so, not that it buys", async () => {
    await kit.type(await row("Fountain Filling"), "10"); // its level
    await until(
        () => statusOf("Bronze") === "All at their stop-at",
        () => statusOf("Bronze")
    );
    await kit.type(await row("Fountain Filling"), "25");
    await until(
        () => statusOf("Bronze") === "Buying cheapest first",
        () => statusOf("Bronze")
    );
});

test("a coin's saving % saves its own place in the list and refuses what isn't 0 to 100", async () => {
    await kit.type(await row("Silver"), "30");
    assert.deepEqual(sent("fountainSaving"), [10, 30, 10, 10, 10, 10, 10, 10, 10]);
    // Gold is in Blue Water and in Yellow Water (Marble Filling): one % behind both fields.
    const [blue, yellow] = byClass(tab, "tabbed-list__body").at(-1).childNodes;
    await kit.type(await kit.thing(tab, "Gold", yellow), "40");
    assert.deepEqual(sent("fountainSaving"), [10, 30, 40, 10, 10, 10, 10, 10, 10]);
    const gold = kit.field(await kit.thing(tab, "Gold", blue));
    await until(() => String(gold.value ?? gold.attributes.value) === "40", "Blue Water's gold field to follow");
    const before = kit.updates.length;
    await kit.type(await row("Bronze"), "101");
    assert.equal(kit.updates.length, before);
    assert.match(text(await row("Bronze")), /0 to 100/);
});

test("Enable all switches every upgrade on in one save, keeping stop-ats; Disable all asks in the tray", async () => {
    await kit.button(tab, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => sent("fountain")?.filter(({ on }) => on).length === UPGRADES, "every upgrade to be sent");
    assert.equal(sent("fountain").find(({ id }) => id === "9").stopAt, 25);
    await kit.idle();
    await kit.askAndConfirm(tab, "Disable all", `Disable ${UPGRADES} Fountain upgrades?`);
    await until(() => !sent("fountain")?.some(({ on }) => on), "every upgrade switched off");
    assert.equal(sent("fountain").find(({ id }) => id === "9")?.stopAt, 25, "Disable all keeps the stop-at");
});

test("switched off, the switch row says Off", async () => {
    await kit.flip(await row("Fountain"), false);
    await until(() => status(tab, "Fountain") === "Off", "the switch row to say Off");
    assert.equal(kit.running("automation fountain"), false);
});
