// Automation › Advice Fish (#766) on the fake game: its switch, the character's coins, the saving %, and every Advice
// Fish upgrade with its bonus or lock, level, next cost, stop-at, "Save for it" and switch. A change saves
// cheatConfig.automation.advicefish (a plain list) or advicefishSaving; switching an upgrade on switches it on too.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, sent, fileSent, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/advice-fish/advice-fish.js")).default.component();
const row = (name) => kit.thing(tab, name);
await until(() => kit.tile(tab, "Sleeping"), "the page to load");

test("the page shows the switch, the coins, the saving % and every upgrade; a locked one says what unlocks it", async () => {
    assert.equal(status(tab, "Advice Fish"), "Off");
    assert.match(text(tab), /48\.3M\s*coins/);
    assert.match(text(await row("Sleeping")), /\+\S+% Spelunking AFK Gains.*Next level \S+ coins/);
    assert.match(text(await row("Settlement")), /Unlocks over 7,000 levels, all characters together/);
    assert.ok(await row("Saving %"));
});

test("a switch, a stop-at and Save for it save on the item; switching one on switches Advice Fish on", async () => {
    await kit.flip(await row("Sleeping"), true);
    assert.equal(kit.running("automation advicefish"), true);
    assert.deepEqual(kit.fake.startup, ["automation advicefish"]);
    await kit.flipSave(await row("Sleeping"), true);
    await kit.type(await row("Sleeping"), "60");
    assert.deepEqual(
        sent("advicefish").find(({ on }) => on),
        { id: "2", on: true, save: true, stopAt: 60 }
    );
    await kit.type(await row("Saving %"), "25");
    assert.equal(fileSent("advicefishSaving"), 25);
});
