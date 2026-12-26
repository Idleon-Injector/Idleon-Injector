// Automation › Farming (#792) on the fake game: the farm's plots as its field has them, a press leaves one out or takes it
// back in (cheatConfig.automation.farmingSkipPlots, plain plot numbers), and the crop, Instagrow and bean settings.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, sent, status, until, note } = kit;
const PLOTS = kit.gga.FarmPlot.length;
const tab = (await importRepo("src/ui/pages/automation/farming/farming.js")).default.component();
await until(() => kit.tile(tab, "Plot 1"), "the page to load");
const press = (number) => kit.tile(tab, `Plot ${number}`).click();
const isIn = (number) => kit.tile(tab, `Plot ${number}`).attributes["aria-pressed"];

test("the page shows every plot in the field's order, how far each has grown, and the settings", () => {
    assert.equal(status(tab, "Farming"), "Off");
    const names = kit.byClass(tab, "press-tile__name").map(text);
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
