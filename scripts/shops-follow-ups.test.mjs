// Account › Automation › Shops review follow-ups (#112) on the fake game: Enable all goes grey once it has nothing
// left to do, and a stop-at entered twice and then the item's switch reach the game in that order.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { fake, updates, until, settle } = kit;
const shops = (await importRepo("src/ui/pages/automation/shops/shops.js")).default.component();
await until(() => kit.tile(shops, "Lucky Whisker"), "the Shops page to load");
const shopsOn = () => kit.running("automation shops");
const press = (label) => kit.button(shops, label).listeners.click({ preventDefault() {} });

test("Shops: Enable all goes grey once every item and Shops are on, now and at start", async () => {
    assert.equal(shopsOn(), false);
    assert.deepEqual(fake.startup, [], "Shops isn't in the startup cheats when the page reads them");
    await press("Enable all");
    await until(() => shopsOn() && fake.startup.includes("automation shops"), "Shops to go on, now and at start");
    await until(() => !kit.button(shops, "Enable all"), "Enable all to have nothing left to do");

    await press("Disable all");
    await kit.byClass(shops, "tabbed-list__yes")[0].listeners.click({}); // it asks in the tray first
    await until(() => kit.sent("shops")?.every(({ on }) => !on), "every item to go off");
    await until(() => kit.button(shops, "Enable all"), "Enable all to have work again");
});

// #105 review: stop-at 5, then 6, then the switch reached the game as 5, switch on, 6.
test("Shops: a stop-at entered twice and then the item's switch reach the game in that order", async () => {
    const thing = await kit.thing(shops, "Grand Drift");
    const field = kit.field(thing);
    const metric = kit.byClass(thing, "press-field")[0];
    const box = kit.checkbox(thing);
    const enterStopAt = (value) => {
        field.listeners.input({ target: { value } });
        metric.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
    };
    const since = updates.length;
    let release;
    fake.holdUpdates = new Promise((resolve) => (release = resolve));
    enterStopAt("5");
    await settle();
    enterStopAt("6");
    await settle();
    box.listeners.change({ target: { checked: true } });
    await settle();
    fake.holdUpdates = null;
    release();
    await until(() => updates.length >= since + 3, "the three saves");
    await settle();
    // Every other item is off with no stop-at, so Grand Drift is the only one each list keeps.
    const steps = updates
        .slice(since)
        .map(({ cheatConfig }) => cheatConfig.automation.shops[0])
        .map((entry) => `${entry.on ? "on" : "off"} ${entry.stopAt}`);
    assert.deepEqual(steps, ["off 5", "off 6", "on 6"]);
});
