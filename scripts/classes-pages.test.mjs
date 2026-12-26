// The Classes section: each masterclass is one sidebar entry, with the game's screens as tabs. What the pages do is in
// class-upgrades.test.mjs and royal-armory.test.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const GRIMOIRE = "src/ui/pages/classes/grimoire/1-grimoire.js";
const MASTERCLASS_AUTOMATION = "src/ui/pages/automation/masterclasses/masterclasses.js";
const COMPASS = "src/ui/pages/classes/compass/compass.js";
const TESSERACT = "src/ui/pages/classes/tesseract/tesseract.js";
const ROYAL_ARMORY = "src/ui/pages/classes/royal-armory/royal-armory.js";

const { router } = await createFakeApi(fakeGameData());
await loadUi(router);

test("Classes is four systems, each with the game's screens as tabs; their automation is in Automation", async () => {
    const { buildMenuTree } = await importRepo("src/ui/menu/menuModel.js");
    const pages = await Promise.all(
        [GRIMOIRE, MASTERCLASS_AUTOMATION, COMPASS, TESSERACT, ROYAL_ARMORY].map(
            async (file) => (await importRepo(file)).default
        )
    );
    const classesEntry = buildMenuTree(pages).find((entry) => entry.id === "classes");
    assert.deepEqual(
        classesEntry.systems.map((system) => [system.name, system.pages.length]),
        [
            ["Grimoire", 1],
            ["Compass", 1],
            ["Tesseract", 1],
            ["Royal Armory", 1],
        ]
    );
    const tabsOf = (id) => pages.find((page) => page.id === id).tabs.map((tab) => tab.label);
    assert.equal(pages.find((page) => page.id === "classes.grimoire").tabs, undefined, "one page, no tabs");
    const automation = pages.find((page) => page.id === "automation.masterclasses");
    assert.equal(automation.world, "automation", "the masterclass automation lives in the Automation section");
    assert.deepEqual(tabsOf("classes.compass"), [
        "Elemental",
        "Fighter",
        "Survival",
        "Nomadic",
        "Abominations",
        "Medallions",
    ]);
    assert.deepEqual(tabsOf("classes.tesseract"), ["Upgrades", "Map Bonuses"]);
    assert.deepEqual(tabsOf("classes.royalarmory"), [
        "Upgrades",
        "Resources",
        "Royal Statues",
        "Outposts",
        "Lil' Orblet Shop",
    ]);
    // The old page names still find the tab that holds them now.
    const words = (id, label) => pages.find((page) => page.id === id).tabs.find((tab) => tab.label === label).keywords;
    assert.ok(words("classes.tesseract", "Map Bonuses").includes("Map Crystals"));
    assert.ok(words("classes.royalarmory", "Resources").includes("Resource nodes"));
    assert.ok(words("classes.royalarmory", "Lil' Orblet Shop").includes("Orblet Market"));
});
