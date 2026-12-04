// Automation › Upgrade Vault on the fake game: the Upgrade Vault switch, the character's coins and the vault total, then
// one row per upgrade with its bonus, level out of max, next cost, stop-at (empty: its max) and switch; locked upgrades
// say at which vault total they unlock and can be switched on ahead. A switch or stop-at saves
// cheatConfig.automation.vault (a plain list of { id, on, stopAt }, like Shops'); switching an upgrade on switches
// Upgrade Vault on, now and at start. Enable all and Disable all act on every upgrade. The page sits after Gem shop.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/upgrade-vault/upgrade-vault.js")).default.component();
const row = (name) => kit.row(tab, name);
await until(() => row("Bigger Damage"), "the Upgrade Vault page to load");
// A read-only value of a row, by its column ("Level", "Next level").
const value = (node, column) =>
    kit.shown(
        byClass(node, "value-cell")
            .find((cell) => text(byClass(cell, "value-cell__label")[0]) === column)
            ?.childNodes.at(-1)
    );
const UPGRADES = kit.gga.CustomLists.h.UpgradeVault.length;

test("the page shows the switch, the coins and total, then every upgrade; locked ones say when they unlock", () => {
    assert.equal(status(tab, "Upgrade Vault"), "Off");
    assert.match(text(tab), /48\.3M\s*coins/);
    assert.match(text(tab), /712\s*total levels/);
    assert.equal(byClass(tab, "automation-pick").length, UPGRADES);
    assert.match(value(row("Natural Talent"), "Level"), /^14\s*\/\s*20/);
    assert.equal(value(row("Bigger Damage"), "Next level"), "Max", "level 10 of 10");
    assert.match(value(row("Natural Talent"), "Next level"), /^1[.,]08K?|1,080/);
    assert.match(text(row("Bigger Damage")), /\+20 Damage/, "the vault's own line with the bonus filled in");
    assert.doesNotMatch(text(row("Sleepy Time")), /Unlocks/, "row 23 is unlocked");
    assert.match(text(row("Production Revolution")), /Unlocks at 750 total levels/);
    assert.equal(value(row("Production Revolution"), "Next level"), "Locked");
    const placeholder = kit.field(row("Natural Talent")).attributes.placeholder;
    assert.equal(typeof placeholder === "function" ? placeholder() : placeholder, "20", "empty means its max");
});

test("switching an upgrade on saves the list like Shops' and switches Upgrade Vault on, now and at start", async () => {
    await kit.flip(row("Natural Talent"), true);
    assert.deepEqual(sent("vault"), [{ id: "1", on: true }]);
    assert.deepEqual(fileSent("vault"), [{ id: "1", on: true }]);
    assert.equal(kit.running("automation vault"), true);
    assert.deepEqual(kit.fake.startup, ["automation vault"]);
    await until(
        () => /^On, since an upgrade was switched on\./.test(status(tab, "Upgrade Vault")),
        () => `the status line, not ${status(tab, "Upgrade Vault")}`
    );
});

test("a locked upgrade can be switched on ahead", async () => {
    await kit.flip(row("Production Revolution"), true);
    assert.deepEqual(
        sent("vault").map(({ id }) => id),
        ["1", "24"]
    );
});

test("a stop-at saves with the upgrade's switch", async () => {
    await kit.type(row("Natural Talent"), "18");
    assert.deepEqual(
        sent("vault").find(({ id }) => id === "1"),
        { id: "1", on: true, stopAt: 18 }
    );
});

test("Enable all switches every upgrade on in one save, keeping stop-ats; Disable all asks in the tray", async () => {
    await kit.button(tab, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => sent("vault")?.filter(({ on }) => on).length === UPGRADES, "every upgrade to be sent");
    assert.equal(sent("vault").find(({ id }) => id === "1").stopAt, 18);
    await kit.idle();
    await kit.askAndConfirm(tab, "Disable all", `Disable ${UPGRADES} vault upgrades?`);
    await until(() => !sent("vault")?.some(({ on }) => on), "every upgrade switched off");
    assert.equal(sent("vault").find(({ id }) => id === "1")?.stopAt, 18, "Disable all keeps the stop-at");
});

test("switched off, the switch row says Off", async () => {
    await kit.flip(row("Upgrade Vault"), false);
    await until(() => status(tab, "Upgrade Vault") === "Off", "the switch row to say Off");
    assert.equal(kit.running("automation vault"), false);
});
