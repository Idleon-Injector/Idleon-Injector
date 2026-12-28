// Automation › Refinery on the fake game: the Refinery switch, then one row per salt under the refinery's three tabs,
// each with its rank, its bar (charge out of cap), a stop-at rank (issue #444) and a switch; locked salts say so. A
// switch saves cheatConfig.automation.refinery (a plain list of { id, on, stopAt }, like Shops'). Enable all and Disable all act on every salt. The page sits in World 3's place in the Automation
// section, after Construction.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/refinery/refinery.js")).default.component();
const row = (name) => kit.thing(tab, name);
await until(() => kit.tile(tab, "Redox Salts"), "the Refinery page to load");
// The fake game's salts: [3 + i] is [charge, rank], the first five unlocked.
const refinery = kit.gga.Refinery;

test("the page shows the switch, then each salt under its tab with its rank and bar; locked salts say so", async () => {
    assert.equal(status(tab, "Refinery"), "Off");
    assert.deepEqual(byClass(tab, "account-section__title").map(text), ["Combustion", "Synthesis", "Polymerization"]);
    assert.deepEqual(
        byClass(tab, "account-section").map((section) => byClass(section, "press-tile__name").map(text)),
        [
            ["Redox Salts", "Explosive Salts", "Spontaneity Salts"],
            ["Dioxide Synthesis", "Purple Salt", "Nullo Salt"],
            ["Crosslink Salt", "Propagated Salt", "Anionic Salt"],
        ]
    );
    assert.match(text(await row("Redox Salts")), new RegExp(`Rank ${refinery[3][1]}Bar [\\d.KM]+ of [\\d.KM]+`));
    assert.doesNotMatch(text(await row("Purple Salt")), /Not unlocked yet/, "the fifth salt is unlocked");
    assert.match(text(await row("Nullo Salt")), /Not unlocked yet/);
    assert.doesNotMatch(text(await row("Nullo Salt")), /Rank \d|Bar/);
    assert.equal(kit.checkbox(await row("Redox Salts")).attributes["aria-label"], "Redox Salts: Claim it");
    assert.equal(kit.field(await row("Redox Salts")).attributes["aria-label"], "Redox Salts stop at rank");
});

test("switching a salt on saves the list like Shops' and leaves Refinery off; its own switch starts it", async () => {
    await kit.flip(await row("Explosive Salts"), true);
    assert.deepEqual(sent("refinery"), [{ id: "Refinery2", on: true }]);
    assert.deepEqual(fileSent("refinery"), [{ id: "Refinery2", on: true }]);
    assert.deepEqual([kit.running("automation refinery"), kit.fake.startup], [false, []]);
    await kit.flip(kit.row(tab, "Refinery"), true);
    assert.deepEqual([kit.running("automation refinery"), kit.fake.startup], [true, ["automation refinery"]]);
    assert.equal(kit.checkbox(await row("Explosive Salts")).checked, true);
    await until(
        () => status(tab, "Refinery") === "Waiting for a full bar",
        () => `the status line, not ${status(tab, "Refinery")}`
    );
});

test("a stop-at rank saves on Enter; emptied, it saves no stop-at", async () => {
    await kit.flip(await row("Spontaneity Salts"), true);
    await kit.type(await row("Spontaneity Salts"), "12");
    assert.deepEqual(
        sent("refinery").find(({ id }) => id === "Refinery3"),
        { id: "Refinery3", on: true, stopAt: 12 }
    );
    await kit.type(await row("Spontaneity Salts"), "");
    assert.deepEqual(
        sent("refinery").find(({ id }) => id === "Refinery3"),
        { id: "Refinery3", on: true }
    );
    await kit.flip(await row("Spontaneity Salts"), false);
});

test("switching a salt off takes it out of the list; the page reads the saved picks back", async () => {
    await kit.flip(await row("Redox Salts"), true);
    await kit.flip(await row("Explosive Salts"), false);
    assert.deepEqual(sent("refinery"), [{ id: "Refinery1", on: true }]);
    await kit.button(tab, "Refresh").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.equal(kit.checkbox(await row("Redox Salts")).checked, true);
    assert.equal(kit.checkbox(await row("Explosive Salts")).checked, false);
});

test("a save the game refuses puts the switch back and says why at the row", async () => {
    kit.fake.refuseNextUpdates = 1;
    await kit.flip(await row("Anionic Salt"), true);
    assert.equal(kit.checkbox(await row("Anionic Salt")).checked, false);
    assert.match(text(await row("Anionic Salt")), /the game is busy/);
});

test("Enable all switches every salt on in one save; Disable all asks in the tray", async () => {
    await kit.button(tab, "Enable all").listeners.click({ preventDefault() {} });
    await until(() => sent("refinery")?.length === 9, "every salt to be sent");
    assert.deepEqual(
        sent("refinery").map(({ id }) => id),
        Array.from({ length: 9 }, (_, i) => `Refinery${i + 1}`)
    );
    await kit.idle();
    await kit.askAndConfirm(tab, "Disable all", "Disable 9 salts?");
    await until(() => sent("refinery")?.length === 0, "every salt switched off");
});

test("switched off, the switch row says Off", async () => {
    await kit.flip(await row("Refinery"), false);
    await until(() => status(tab, "Refinery") === "Off", "the switch row to say Off");
    assert.equal(kit.running("automation refinery"), false);
});

test("it is listed on the Automation overview and in World 3's place in the Automation section", async () => {
    const overview = (await importRepo("src/ui/pages/automation/overview/overview.js")).default.component();
    await until(() => kit.row(overview, "Refinery"), "the overview to list Refinery");

    const { buildMenuTree } = await importRepo("src/ui/menu/menuModel.js");
    const folder = "src/ui/pages/automation";
    const pages = [];
    for (const name of readdirSync(folder))
        for (const file of readdirSync(`${folder}/${name}`).filter((entry) => entry.endsWith(".js")))
            pages.push((await importRepo(`${folder}/${name}/${file}`)).default);
    const systems = buildMenuTree(pages)
        .find((world) => world.id === "automation")
        .systems.map((system) => system.name);
    assert.deepEqual(systems.slice(systems.indexOf("Alchemy"), systems.indexOf("Cooking") + 1), [
        "Alchemy",
        "Construction",
        "Refinery",
        "Critter Traps",
        "Cooking",
    ]);
});
