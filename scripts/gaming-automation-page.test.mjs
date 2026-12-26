// Automation › Gaming on the fake game: how long the Gaming Loop pauses after a press is set in its Settings, in ms.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const tab = (await importRepo("src/ui/pages/automation/gaming/gaming.js")).default.component();

test("the Gaming Loop's pauses save as numbers, and refuse what is none", async () => {
    await kit.until(() => kit.tile(tab, "Gaming Loop"), "the Gaming Loop");
    const loop = await kit.thing(tab, "Gaming Loop");
    const shortest = kit.lineOf(loop, "Shortest pause");
    await kit.type(shortest, "250");
    assert.equal(kit.sent("gamingLoopDelayMin"), 250);
    assert.equal(kit.fileSent("gamingLoopDelayMin"), 250);
    const longest = kit.lineOf(loop, "Longest pause");
    await kit.type(longest, "900");
    assert.equal(kit.sent("gamingLoopDelayMax"), 900);
    const count = kit.updates.length;
    for (const typed of ["", "abc"]) await kit.type(longest, typed);
    assert.equal(kit.updates.length, count, "nothing sent");
});
