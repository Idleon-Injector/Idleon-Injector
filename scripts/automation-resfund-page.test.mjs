// Automation › Resource Fund on the fake game: one switch under Settings, with its line, and how many of the live
// upgrades are owned beside the title ("4 / 9 owned"; Choppin's stand-ins don't count). Nothing is picked per upgrade.
// The page sits in World 1's place in the Automation section, after Pets, and World 1 › Resource Fund links to it.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/resource-fund/resource-fund.js")).default.component();
const loadingText = text(tab);
const row = (name) => kit.row(tab, name);
await until(() => row("Resource Fund"), "the Resource Fund automation page to load");
const stats = () => text(byClass(tab, "automation-stats")[0]);

test("while it reads, the page says so", () => {
    assert.match(loadingText, /Reading the Resource Fund/);
});

test("one switch under Settings, and the live upgrades owned beside the title", async () => {
    await until(() => stats() !== "", "the owned count");
    assert.equal(stats(), "4 / 9 owned");
    assert.equal(status(tab, "Resource Fund"), "Off");
    assert.deepEqual(byClass(tab, "account-section__title").map(text), ["Settings"]);
    assert.equal(byClass(tab, "account-row").length, 1, "nothing to pick per upgrade");
    assert.equal(kit.button(tab, "Enable all"), undefined);
});

test("the switch turns the automation on now and at start, and says what it does", async () => {
    await kit.flip(row("Resource Fund"), true);
    assert.equal(kit.running("automation resfund"), true);
    assert.deepEqual(kit.fake.startup, ["automation resfund"]);
    await until(
        () => status(tab, "Resource Fund") !== "Off",
        () => `a status line, not ${status(tab, "Resource Fund")}`
    );
    await kit.flip(row("Resource Fund"), false);
    await until(() => status(tab, "Resource Fund") === "Off", "the switch row to say Off");
});

test("it is listed on the overview, in World 1's place after Pets, and linked from World 1 › Resource Fund", async () => {
    const overview = (await importRepo("src/ui/pages/automation/overview/overview.js")).default.component();
    await until(() => kit.row(overview, "Resource Fund"), "the overview to list Resource Fund");

    const { buildMenuTree } = await importRepo("src/ui/menu/menuModel.js");
    const folder = "src/ui/pages/automation";
    const pages = [];
    for (const name of readdirSync(folder))
        for (const file of readdirSync(`${folder}/${name}`).filter((entry) => entry.endsWith(".js")))
            pages.push((await importRepo(`${folder}/${name}/${file}`)).default);
    const systems = buildMenuTree(pages)
        .find((world) => world.id === "automation")
        .systems.map((system) => system.name);
    assert.deepEqual(systems.slice(systems.indexOf("Pets"), systems.indexOf("Pets") + 3), [
        "Pets",
        "Resource Fund",
        "Alchemy",
    ]);

    const page = (await importRepo("src/ui/pages/world-1/resource-fund/resource-fund.js")).default.component();
    const link = byClass(page, "automation-link")[0];
    assert.ok(link, "the page links to its automation beside its title");
});
