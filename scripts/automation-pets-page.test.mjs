// Automation › Pets on the fake game: the automation's switch, whose line says what it is doing as the Overview does
// (what is picked while off, the next free pull while it waits for the timer); then the free pet's switch and its box (the current
// set or Legacy), saved in cheatConfig.automation.pets. An old config's event wish entry is neither shown nor in the way.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, status, until } = kit;
// The game's free pull is 5 hours away.
Object.assign(kit.game.firebase, {
    getFreeCompanionRemainingTime: () => 5 * 3600e3,
    getStorage: () => 0,
});
kit.gga.TimeAway = { h: { GlobalTime: 1e9 } };
// A config from before the event wish went still holds its entry.
await fetch("/api/config/update", {
    method: "POST",
    body: JSON.stringify({
        cheatConfig: {
            automation: {
                pets: [
                    { id: "daily", on: true },
                    { id: "wish", on: true },
                ],
            },
        },
    }),
});
const page = (await importRepo("src/ui/pages/automation/pets/pets.js")).default;
const tab = page.component();
await until(() => kit.row(tab, "Pets"), "the tab to load");

const freePet = () => kit.thing(tab, "Free pet");
// The page has one thing, so the automation's own switch stands over the free pet's.
const pullIt = async () => byClass(await freePet(), "press-switch").find((node) => /Pull it/.test(text(node)));

test("the automation's switch, off at first and saying Off; then the free pet, and no event wish", async () => {
    assert.deepEqual(byClass(tab, "press-tile__name").map(text), ["Free pet"]);
    assert.equal(byClass(await freePet(), "step-picker").length, 1, "the free pet has the box pick");
    assert.equal(byClass(tab, "number-input").length, 0, "no stop-at");
    assert.equal(kit.running("automation pets"), false);
    assert.equal(status(tab, "Pets"), "Off. 1 picked, turn it on to start.");
    assert.equal(kit.button(tab, "Enable all"), undefined, "nothing to enable but the switch");
});

test("switching it on runs the automation and shows its status; off stops it", async () => {
    await kit.flip(kit.row(tab, "Pets"), true);
    assert.deepEqual(kit.commands.at(-1), ["automation pets", true]);
    assert.equal(kit.running("automation pets"), true);
    await until(() => status(tab, "Pets") === "Next free pull in 5h 0m", "the automation's status");
    await kit.flip(kit.row(tab, "Pets"), false);
    assert.deepEqual(kit.commands.at(-1), ["automation pets", false]);
    assert.equal(kit.running("automation pets"), false);
    await until(() => /^Off\./.test(status(tab, "Pets")), "Off again");
});

test("it's in the Automation section in World 1's place, and on the Overview", async () => {
    assert.equal(page.world, "automation");
    assert.equal(page.system, "Pets");
    const overview = (await importRepo("src/ui/pages/automation/overview/overview.js")).default.component();
    await until(() => kit.row(overview, "Pets"), "the Overview to list Pets");
});

test("the box pick saves Legacy, and the current set as no box", async () => {
    await kit.choose(await freePet(), "box", 1);
    assert.equal(kit.sent("pets").find(({ id }) => id === "daily").box, "legacy");
    await kit.choose(await freePet(), "box", 0);
    assert.equal(kit.sent("pets").find(({ id }) => id === "daily").box, undefined);
});

test("a box pick the game keeps waiting says so at the pick, though the free pet's own switch is hidden", async () => {
    const { steps } = await importRepo("src/ui/components/views/account/automation.js");
    const timeout = steps.timeoutMs;
    let release;
    kit.fake.holdUpdates = new Promise((resolve) => (release = resolve));
    steps.timeoutMs = 50;
    const line = byClass(byClass(await freePet(), "auto-pick")[0], "press-switch__line")[0];
    try {
        const saved = kit.choose(await freePet(), "box", 1);
        await until(
            () => !line.attributes.hidden && /still waiting/i.test(text(line)),
            "the pick to say it still waits"
        );
        assert.equal((await pullIt()).hidden, true);
        assert.doesNotMatch(text(await pullIt()), /still waiting/i, "said once");
        kit.fake.holdUpdates = null;
        release();
        await saved;
    } finally {
        steps.timeoutMs = timeout;
        kit.fake.holdUpdates = null;
        release();
    }
    await until(() => line.attributes.hidden && text(line) === "", "the line to go once it saved");
    await kit.choose(await freePet(), "box", 0);
});

test("the free pet has its own switch; switching it on leaves Pets off, which is said once", async () => {
    assert.equal(kit.running("automation pets"), false);
    await kit.flip(await pullIt(), false);
    // Off is left out of the list, as on the other automation pages; the old wish entry rides along untouched.
    assert.deepEqual(
        kit.sent("pets").map(({ id, on }) => [id, on]),
        [["wish", true]]
    );
    await kit.flip(await pullIt(), true);
    assert.equal(kit.sent("pets").find(({ id }) => id === "daily").on, true);
    assert.deepEqual([kit.running("automation pets"), kit.fake.startup], [false, []]);
    assert.equal(status(tab, "Pets"), "Off. 1 picked, turn it on to start.");
    assert.doesNotMatch(text(await pullIt()), /is off/, "Pets' own switch stands right over it");
});
