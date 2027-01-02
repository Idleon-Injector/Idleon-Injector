// Automation › Alchemy (#92, moved there in #249) on the fake game: Bubbles' switch, the page-wide target and level and
// the tray above the tabs, then one tab per cauldron (Lumi, 2026-12-04), each bubble with its bonus, level, % of max,
// next cost, what it pays with, a stop-at and a switch. A change saves cheatConfig.automation.bubbles (a plain list),
// bubblesTarget or bubblesLinearLevel; the tab reads the game again after
// every save.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, selected, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/alchemy/alchemy.js")).default.component();
const row = (name) => kit.thing(tab, name);
// The quiet lines under a pressed bubble's name: its level, the next one's cost, what it lacks.
const notes = async (name) =>
    byClass(await kit.thing(tab, name), "is-quiet")
        .map(text)
        .filter(Boolean);
const waits = async (name) => text(byClass(await kit.thing(tab, name), "press-switch__note")[0]);
await until(() => kit.tile(tab, "Copper Spark"), "the tab to load");

test("Alchemy's tabs are Bubbles, Cauldrons, Vials and Sigils; its automation is in the Automation section", async () => {
    const { listPageFiles } = createRequire(import.meta.url)("../src/modules/server/routes/pages.js");
    const pagesDir = join(fileURLToPath(new URL("../", import.meta.url)), "src/ui/pages");
    const { modules } = await listPageFiles(pagesDir);
    const files = modules.filter((file) => file.startsWith("world-2/alchemy/") || file.startsWith("automation/"));
    const pages = await Promise.all(files.map(async (file) => (await importRepo(`src/ui/pages/${file}`)).default));
    const { buildMenuTree, pageTitle } = await importRepo("src/ui/menu/menuModel.js");
    const tree = buildMenuTree(pages);
    const system = tree.find(({ id }) => id === 2).systems.find(({ name }) => name === "Alchemy");
    assert.deepEqual(
        system.pages.map((entry) => [entry.id, pageTitle(entry, system)]),
        [
            ["w2.bubbles", "Bubbles"],
            ["w2.cauldrons", "Cauldrons"],
            ["w2.vials", "Vials"],
            ["w2.sigils", "Sigils"],
        ]
    );
    // Lumi's order (#249): the Overview as its home, then by world, then the account ones.
    assert.deepEqual(
        tree.find(({ id }) => id === "automation").systems.map(({ name, pages: [page] }) => [name, page.id]),
        [
            ["Overview", "automation.overview"],
            ["Pets", "automation.pets"],
            ["Resource Fund", "automation.resfund"],
            ["Alchemy", "automation.alchemy"],
            ["Construction", "automation.construction"],
            ["Refinery", "automation.refinery"],
            ["Critter Traps", "automation.traps"],
            ["Cooking", "automation.cooking"],
            ["Gaming", "automation.gaming"],
            ["Fountain", "automation.fountain"],
            ["Farming", "automation.farming"],
            ["Sneaking", "automation.sneaking"],
            ["Summoning", "automation.summoning"],
            ["Jelly Operator", "automation.jelly"],
            ["Sushi Station", "automation.sushi"],
            ["Advice Fish", "automation.advicefish"],
            ["Clickers", "automation.clickers"],
            ["Masterclasses", "automation.masterclasses"],
            ["Outposts", "automation.outposts"],
            ["Talents", "automation.talents"],
            ["Shops", "automation.shops"],
            ["Gem shop", "automation.gemshop"],
            ["Upgrade Vault", "automation.vault"],
            ["Daily Gifts", "automation.dailygifts"],
        ]
    );
});

test("one tab per cauldron, each bubble with its bonus, level and % of max, and next cost", async () => {
    const panes = byClass(tab, "tabbed-list__body").at(-1);
    assert.deepEqual(byClass(tab, "tabbed-list__tab").map(text), ["Power", "Quicc", "High-IQ", "Kazam"]);
    assert.ok(
        panes.childNodes.every((pane) => byClass(pane, "press-tile").length),
        "a cauldron's bubbles in each"
    );
    // The settings and the tray are beside the tabs and cover every cauldron's bubbles.
    assert.equal(
        text(byClass(tab, "tabbed-list__tools-label")[0]),
        `All ${byClass(panes, "press-tile").length} bubbles`
    );
    assert.equal(status(tab, "Bubbles"), "Off");
    assert.match(text(tab), /9 particles · 5 charges/, "beside the title");
    assert.match(text(await row("Mossy Pebble")), /\+3\.5% Frost Fang bonusLevel 14, 18\.9% of its max/, "bonus first");
    assert.deepEqual((await notes("Mossy Pebble")).slice(1), ["Next level 122 Grand Drift, 5 Water Droplets"]);
    assert.equal((await notes("Copper Spark"))[0], "Level 200, 76.9% of its max");
    assert.equal((await notes("Copper Spark"))[2], "Not enough Lucky Whisker");
    assert.equal((await notes("Frost Fang"))[0], "Level 27", "one without a max says no %");
    assert.equal(String(kit.field(await row("Level")).attributes.value ?? ""), "", "no level: empty");
    assert.equal((await notes("Ember Bramble"))[0], "Not discovered yet");
    assert.equal(String(kit.field(await row("% of max")).attributes.value), "90");
    assert.equal(selected(await row("Copper Spark")), "Materials");
});

test("pay with saves at once, shows the particle cost line, and Materials leaves nothing to keep", async () => {
    await kit.choose(await row("Copper Spark"), "pay with", 1);
    assert.deepEqual(sent("bubbles"), [{ id: "0:0", on: false, pay: "particles" }]);
    assert.deepEqual(fileSent("bubbles"), sent("bubbles"), "the config file too");
    assert.deepEqual((await notes("Copper Spark")).slice(1), ["Not enough particles"]);
    await kit.choose(await row("Copper Spark"), "pay with", 0);
    assert.deepEqual(sent("bubbles"), []);
    assert.match((await notes("Copper Spark"))[1], /^Next level .*Lucky Whisker/);
});

test("switching a bubble on saves it and leaves Bubbles off; its own switch starts it", async () => {
    await kit.flip(await row("Mossy Pebble"), true);
    assert.deepEqual(sent("bubbles"), [{ id: "0:1", on: true }]);
    assert.deepEqual([kit.running("automation bubbles"), kit.fake.startup], [false, []]);
    await kit.flip(kit.row(tab, "Bubbles"), true);
    assert.deepEqual([kit.running("automation bubbles"), kit.fake.startup], [true, ["automation bubbles"]]);
});

test("the target saves on Enter with one decimal; one out of range is refused at its field", async () => {
    await kit.type(await row("% of max"), "95.5");
    assert.equal(sent("bubblesTarget"), 95.5);
    assert.equal(fileSent("bubblesTarget"), 95.5);
    for (const typed of ["100", "95.55"]) {
        const before = kit.updates.length;
        await kit.type(await row("% of max"), typed);
        assert.equal(kit.updates.length, before, `${typed} isn't sent`);
        assert.match(text(await row("% of max")), /0 to 99\.9/);
    }
});

test("the level saves on Enter as a whole number, and empty saves none", async () => {
    const none = "It has no max: set a level here, or one for all of them.";
    await kit.flip(await row("Frost Fang"), true);
    assert.equal(await waits("Frost Fang"), none);
    await kit.type(await row("Level"), "300");
    assert.equal(sent("bubblesLinearLevel"), 300);
    assert.equal(fileSent("bubblesLinearLevel"), 300);
    assert.equal(await waits("Frost Fang"), "", "a bubble without a max now has a goal");
    assert.equal(kit.note(tab, "Frost Fang"), "27 to 300");
    const before = kit.updates.length;
    await kit.type(await row("Level"), "99999999999999999999");
    assert.equal(kit.updates.length, before, "a level too big to store isn't sent");
    assert.match(text(await row("Level")), /a whole number, or empty/);
    await kit.type(await row("Level"), "");
    assert.equal(sent("bubblesLinearLevel"), null);
    assert.equal(await waits("Frost Fang"), none);
});

test("a pay choice the game refuses reads back what the game holds and says why at the row", async () => {
    kit.fake.refuseNextUpdates = 1;
    await kit.choose(await row("Mossy Pebble"), "pay with", 1);
    assert.equal(selected(await row("Mossy Pebble")), "Materials");
    assert.match(text(await row("Mossy Pebble")), /the game is busy/);
});

test("Enable all switches every bubble on in one save; Disable all asks in the tray and keeps the rest", async () => {
    await kit.type(await row("Frost Fang"), "40");
    await kit.button(tab, "Enable all").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.ok(sent("bubbles").length > 3 && sent("bubbles").every(({ on }) => on));
    assert.equal(new Set(sent("bubbles").map(({ id }) => id.split(":")[0])).size, 4, "every cauldron's bubbles");
    await kit.askAndConfirm(tab, "Disable all", `Disable ${sent("bubbles").length} bubbles?`);
    assert.ok(sent("bubbles").every(({ on }) => !on));
    assert.ok(
        sent("bubbles").some(({ stopAt }) => stopAt === 40),
        "the stop-at stays"
    );
});

// #236: every bubble had to be switched to Particles by hand. All to switches the shown bubbles in one save, with no
// question (Materials and Particles have no order), and Materials leaves nothing to keep.
test("All to Particles and back to Materials, one save each", async () => {
    const [rest] = byClass(tab, "auto-rest");
    await kit.button(rest, "Particles").listeners.click({ preventDefault() {} });
    await kit.idle();
    const all = sent("bubbles");
    assert.ok(all.length > 3 && all.every(({ pay }) => pay === "particles"), "every bubble pays with particles");
    assert.equal(selected(await row("Copper Spark")), "Particles", "the rows show it");
    assert.ok(!byClass(tab, "tabbed-list__tools-label").some((node) => /\?$/.test(text(node))), "no question");
    await kit.button(rest, "Materials").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.ok(
        sent("bubbles").every(({ pay }) => pay === undefined),
        "materials is the default: nothing left to keep"
    );
    assert.equal(selected(await row("Copper Spark")), "Materials");
});
