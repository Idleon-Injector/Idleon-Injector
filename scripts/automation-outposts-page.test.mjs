// Automation › Outposts (#767) on the fake game: the resource nodes, on from the start, with what is left of each world's,
// and the three outpost upgrades with their levels across the outposts, a stop-at, "Save for it" and a switch. A change
// saves cheatConfig.automation.outposts (a plain list) and switches Outposts on.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, sent, status, until, note } = kit;
kit.gga.RoyalMaps[1][10] = 0; // a depot, so World 1's nodes are collected
const tab = (await importRepo("src/ui/pages/automation/outposts/outposts.js")).default.component();
const row = (name) => kit.thing(tab, name);
await until(() => kit.tile(tab, "Resource nodes"), "the page to load");

test("the page shows the outposts, their points, the nodes left and each upgrade's levels", async () => {
    assert.equal(status(tab, "Outposts"), "Off");
    assert.match(text(tab), /4\s*outposts/);
    assert.match(text(tab), /4\s*points left/);
    assert.match(
        text(await row("Resource nodes")),
        /Unlocks with the Armory's Collect Resources Tool.*World 1: 4 of 16 nodes empty, 13 out of reach/
    );
    assert.match(text(await row("Expanded Barracks")), /Level 2 to 3.*Next level 12 points/);
    assert.match(text(await row("Greater Education")), /Unlocks with the Armory's \S+/, "locked in the Armory");
    assert.equal(note(tab, "Resource nodes"), "On", "on from the start");
    assert.equal(note(tab, "Expanded Barracks"), "Off", "points are only spent when asked");
});

test("a switch, a stop-at and Save for it save on the upgrade, and the first one switches Outposts on", async () => {
    await kit.flip(await row("Expanded Barracks"), true);
    assert.equal(kit.running("automation outposts"), true);
    assert.deepEqual(kit.fake.startup, ["automation outposts"]);
    await kit.type(await row("Expanded Barracks"), "6");
    await kit.flipSave(await row("Expanded Barracks"), true);
    assert.deepEqual(
        sent("outposts").find(({ id }) => id === "0"),
        { id: "0", on: true, stopAt: 6, save: true }
    );
    assert.equal(sent("outposts").find(({ id }) => id === "collect").on, true, "the nodes stay on");
    await until(() => note(tab, "Expanded Barracks") === "Lv 2 to 3", "the tile to say its levels");
});

// Live test of the new pages: "Settings" opened an empty sheet where the page is narrow.
test("on a narrow page the button names what is behind it", () => {
    assert.deepEqual(kit.byClass(tab, "press-all").map(text), ["Last done"]);
});
