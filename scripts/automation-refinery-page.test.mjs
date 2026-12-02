// Automation › Refinery on the fake game: one switch, whose row says what the refinery automation did last ("Off"
// while off). Switching it saves the cheat now and at start, as every automation's switch does. The page sits in
// World 3's place in the Automation section, after Construction.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { byClass, status, until } = kit;
const page = (await importRepo("src/ui/pages/automation/refinery/refinery.js")).default;
const tab = page.component();
await until(() => kit.row(tab, "Refinery"), "the Refinery page to load");
const line = () => status(tab, "Refinery");

test("the page has one switch, and its row says Off while off", () => {
    assert.equal(kit.byTag(tab, "input").filter((node) => node.attributes.type === "checkbox").length, 1);
    assert.equal(line(), "Off");
    assert.equal(kit.button(tab, "Enable all"), undefined, "nothing to pick, so no Enable all");
});

test("switching it on runs the cheat now and at start, and the row shows the automation's status", async () => {
    await kit.flip(kit.row(tab, "Refinery"), true);
    assert.deepEqual(kit.commands.at(-1), ["automation refinery", true]);
    assert.equal(kit.running("automation refinery"), true);
    assert.deepEqual(kit.fake.startup, ["automation refinery"]);
    await until(
        () => line() === "Waiting for a full bar.",
        () => `the status line, not ${line()}`
    );
});

test("switching it off stops it now and at start, and the row says Off", async () => {
    await kit.flip(kit.row(tab, "Refinery"), false);
    assert.deepEqual(kit.commands.at(-1), ["automation refinery", false]);
    assert.equal(kit.running("automation refinery"), false);
    assert.deepEqual(kit.fake.startup, []);
    await until(
        () => line() === "Off",
        () => `Off, not ${line()}`
    );
});

test("it is listed on the Automation overview and in World 3's place in the Automation section", async () => {
    const overview = (await importRepo("src/ui/pages/automation/overview/overview.js")).default.component();
    await until(() => kit.row(overview, "Refinery"), "the overview to list Refinery");
    assert.equal(status(overview, "Refinery"), "Off");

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
        "Cooking",
    ]);
    assert.equal(byClass(tab, "account-section__title").length, 1, "only the Settings section");
});
