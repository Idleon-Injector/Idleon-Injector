// Automation › Farming (#792) on the fake game: the farm's plots as its field has them, a press leaves one out or takes it
// back in (cheatConfig.automation.farmingSkipPlots, plain plot numbers), and the crop, Instagrow and bean settings.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, sent, status, until, note } = kit;
// The Exotic Market is open and rolls rows 0 to 7 this week.
const { gameContext } = await importRepo("src/cheats/core/globals.js");
gameContext.Rand = function (seed) {
    this.rand = () => ((seed % 100) + 0.5) / 60;
};
kit.gga.TimeAway.h.GlobalTime = 10 * 604800;
kit.fixture.computed._customBlock_Spelunk.DoWeHaveLoreN1 = 1;
Object.assign(kit.fixture.computed._customBlock_FarmingStuffs, { ExoticPurchasesAllowed: 21 });
const PLOTS = kit.gga.FarmPlot.length;
const tab = (await importRepo("src/ui/pages/automation/farming/farming.js")).default.component();
await until(() => kit.tile(tab, "Plot 1"), "the page to load");
const press = (number) => kit.tile(tab, `Plot ${number}`).click();
const isIn = (number) => kit.tile(tab, `Plot ${number}`).attributes["aria-pressed"];

test("the page shows every plot in the field's order, how far each has grown, and the settings", () => {
    assert.equal(status(tab, "Farming"), "Off");
    const names = kit
        .byClass(tab, "press-tile__name")
        .map(text)
        .filter((name) => name.startsWith("Plot "));
    assert.equal(names.length, PLOTS);
    assert.deepEqual([names[0], names.at(-9), names.at(-1)], ["Plot 28", "Plot 1", "Plot 9"], "the top line first");
    assert.equal(note(tab, "Plot 1"), "Ripe");
    assert.match(note(tab, "Plot 4"), /^\d+%$/);
    assert.equal(isIn(1), "true");
    assert.match(text(tab), new RegExp(`All ${PLOTS} plots\\s*${PLOTS} in use`));
    assert.match(text(tab), /Then grow\s*Orange Glassy Corn/);
});

test("a press leaves a plot out, another takes it back in, and quick ones all count", async () => {
    press(3);
    press(12);
    press(1);
    await until(() => isIn(3) === "false", "the plot to show it");
    await until(() => sent("farmingSkipPlots")?.length === 3, "the saves");
    assert.deepEqual(sent("farmingSkipPlots"), [1, 3, 12]);
    assert.match(note(tab, "Plot 3"), /out/i);
    assert.equal(kit.running("automation farming"), false, "leaving plots out doesn't switch Farming on");
    press(3);
    await until(() => sent("farmingSkipPlots").length === 2, "the save");
    assert.deepEqual(sent("farmingSkipPlots"), [1, 12]);
    await kit.idle();
    assert.deepEqual(kit.fileSent("farmingSkipPlots"), [1, 12]);
    assert.match(text(tab), new RegExp(`${PLOTS - 2} in use`));
});

test("a press the game refuses says so on its plot and puts it back", async () => {
    kit.fake.refuseUpdates = true;
    press(5);
    await until(() => note(tab, "Plot 5") === "Not saved", "the failure");
    assert.equal(isIn(5), "true");
    assert.match(text(tab), /Plot 5: \S+/, "and why, in the page's line");
    kit.fake.refuseUpdates = false;
    press(5);
    await until(() => sent("farmingSkipPlots").includes(5), "the save");
    await kit.idle();
    assert.match(note(tab, "Plot 5"), /out/i);
});

test("Enable all takes every plot back in, and Disable all asks first", async () => {
    kit.button(tab, "Enable all").click();
    await until(() => sent("farmingSkipPlots").length === 0, "the save");
    await kit.idle();
    kit.button(tab, "Disable all").click();
    await until(() => text(tab).includes(`Disable ${PLOTS} plots?`), "the question");
    assert.equal(sent("farmingSkipPlots").length, 0, "only asked");
});

test("the crop is picked by its name, and Nothing leaves the plots", async () => {
    const opener = kit.byClass(tab, "pick-in-place__opener")[0];
    opener.click();
    const options = () => kit.byClass(tab, "pick-in-place__option");
    await until(() => options().length > 200, "the list");
    options()
        .find((option) => /^Apple/.test(text(option)))
        .click();
    await until(() => sent("farmingFinalCrop") === 0, "crop 0 saved");
    await kit.idle();
    assert.match(text(opener), /Apple/);
    opener.click();
    options()[0].click();
    await until(() => sent("farmingFinalCrop") === -1, "no crop saved");
    await kit.idle();
    assert.match(text(opener), /Nothing/);
});

// The game side of the Exotic Market comes in a PR of its own (#858): the tab's own test runs once it is there.
const buying = existsSync(new URL("../src/cheats/helpers/automation/exotic.js", import.meta.url));

test("Exotic Market: without its game side, the tab says so and the plots still load", { skip: buying }, () => {
    const said = kit.byClass(tab, "press-switch__note").filter((line) => !line.hidden);
    assert.ok(said.some((line) => text(line) === "This version can't buy from the Exotic Market yet"));
    assert.ok(kit.tile(tab, "Plot 1"));
});

const offered =
    "Exotic Market: what is on offer stands first, and a press and a stop-at save its mark, not starting Farming";
test(offered, { skip: !buying && "needs the game side (#858)" }, async () => {
    const parts = kit
        .byClass(tab, "press-part")
        .map((part) => kit.byClass(part, "press-tile__name").map((name) => text(name).replace(/\u00a0/g, " ")));
    assert.deepEqual([parts[0].length, parts[0][0], parts[0].at(-1)], [8, "Sproutluck I", "Geneology IV"], "on offer");
    assert.deepEqual([parts.at(-1).length, parts.at(-1).at(-1)], [52, "Pommelion Seed"]);
    assert.equal(note(tab, "Sproutluck III"), "On offer");
    const side = await kit.thing(tab, "Sproutluck III");
    assert.match(text(side), /On offer now, then again .+, in 1 week/);
    await kit.type(side, "12000");
    await until(() => sent("farmingExotic")?.length === 1, "the goal saved");
    const box = kit.byClass(side, "press-switch")[0];
    kit.checkbox(box).listeners.change({ target: { checked: true } });
    await until(() => sent("farmingExotic")[0].on, "the mark saved");
    assert.deepEqual(sent("farmingExotic"), [{ id: "2", on: true, stopAt: 12000 }]);
    await kit.idle();
    assert.deepEqual(kit.fileSent("farmingExotic"), [{ id: "2", on: true, stopAt: 12000 }]);
    assert.equal(kit.running("automation farming"), false);
    // With Farming on, it says what it grows for the next buy.
    gameContext["com.stencyl.Engine"].engine.scene = { name: "Town" };
    kit.gga.CustomLists.h.MapName = ["Town"];
    Object.assign(kit.gga, { CurrentMap: 0 });
    kit.fixture.computed._customBlock_FarmingStuffs.ExoticLVQTY = 390;
    kit.gga.FarmCrop.h[6] = 5e10;
    const { buyExotic, forgetExotic } = await importRepo("src/cheats/helpers/automation/exotic.js");
    buyExotic({ canGrow: () => true, on: () => false, gather() {} });
    await kit.button(tab, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => /Growing .+ for Sproutluck III: \+.+ levels now, measuring/.test(text(tab)), "what it grows for");
    forgetExotic();
});

test("Exotic Market: changing a switch keeps marks and goals edited in the game", { skip: !buying }, async () => {
    const { cheatConfig } = await importRepo("src/cheats/core/state.js");
    const other = { id: "4", on: true, stopAt: 700 };
    cheatConfig.automation.farmingExotic = [{ id: "2", on: true, stopAt: 900 }, other];
    const side = await kit.thing(tab, "Sproutluck III");
    const box = kit.byClass(side, "press-switch")[0];
    await kit.flip(box, false);
    assert.deepEqual(kit.fileSent("farmingExotic"), [{ id: "2", on: false, stopAt: 900 }, other]);
    kit.fake.serverCopyOnly = true;
    const before = kit.updates.length;
    await kit.flip(box, true);
    assert.equal(kit.updates.length, before, "don't overwrite the game from a stale server copy");
    kit.fake.serverCopyOnly = false;
});
