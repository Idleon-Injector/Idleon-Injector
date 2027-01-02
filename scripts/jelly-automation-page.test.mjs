// Automation › Jelly Operator on the fake game: its switch, the Bloodcells and operations left, and every Jelly upgrade
// with its bonus or lock, level, next cost, a stop-at and a switch. A change saves cheatConfig.automation.jelly.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, sent, status, until } = kit;
const answers = (kit.fixture.computed._customBlock_JellyOperation ??= {});
Object.assign(answers, { UpgCost: 1234, UpgLvREQ: (place) => (place > 40 ? 999 : 0) });
const tab = (await importRepo("src/ui/pages/automation/jelly-operator/jelly-operator.js")).default.component();
await until(() => kit.tile(tab, "Amoeba Cell"), "the tab to load");

test("it shows the switch, what there is to spend, and every upgrade", async () => {
    assert.equal(status(tab, "Jelly Operator"), "Off");
    assert.match(text(tab), /45K Bloodcells/);
    assert.match(text(tab), /3 operations left/);
    assert.equal(kit.tile(tab, "The Rift Guy"), undefined, "the game never gives the joke one a level");
    const shown = (await kit.thing(tab, "Amoeba Cell")) && text(await kit.thing(tab, "Amoeba Cell"));
    assert.match(shown, /Level \d+ of 1/);
    assert.doesNotMatch(text(tab), /NaN|undefined|null|_/);
});

test("a switch and a stop-at save on the upgrade and start nothing by themselves", async () => {
    await kit.flip(await kit.thing(tab, "Amoeba Cell"), true);
    assert.equal(kit.running("automation jelly"), false);
    assert.deepEqual(sent("jelly").filter(({ on }) => on).length, 1);
    await kit.type(await kit.thing(tab, "Amoeba Cell"), "1");
    assert.equal(sent("jelly").find(({ on }) => on).stopAt, 1);
});

test("the two that need a new layout say that autoplay leaves them", async () => {
    assert.match(text(await kit.thing(tab, "Another Unlock")), /buy more levels yourself/);
    assert.match(text(await kit.thing(tab, "Viral Injection")), /buy more levels yourself/);
    assert.doesNotMatch(text(await kit.thing(tab, "Feverizer")), /yourself/);
});
