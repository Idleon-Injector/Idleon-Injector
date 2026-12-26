// Automation › Critter Traps on the fake game: the title says how many placed traps are done ("5 / 30 done"), Settings
// hold the switch and "Claim at" (cheatConfig.automation.trapsMinReady), then one line per character: its done and
// placed traps and when its next one is done ("In 1h", "All done", "None placed"). Nothing is picked per character.
// The page sits in World 3's place in the Automation section, after Refinery.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, status, until } = kit;
const tab = (await importRepo("src/ui/pages/automation/critter-traps/critter-traps.js")).default.component();
const loadingText = text(tab);
const row = (name) => kit.thing(tab, name);
const { note } = kit;
await until(() => kit.tile(tab, "Lumi_Main"), "the Critter Traps page to load");
const stats = () => text(byClass(tab, "automation-stats")[0]);
const refresh = async (change) => {
    change();
    const before = stats();
    await kit.button(tab, "Refresh").listeners.click({});
    await kit.idle();
    await until(() => stats() !== before, "the page to read the game again");
};
// The fake game: every character's traps 1 to 3 placed (2 h each), every other character's third done, the last
// character's none; the character in play's live traps are PlacedTraps.
const characters = () => kit.gga.GetPlayersUsernames;
const trapsOf = (name) =>
    name === kit.gga.UserInfo[0] ? kit.gga.PlacedTraps : kit.gga.PlayerDATABASE.h[name].h.PldTraps;

test("while it reads, the page says so", () => {
    assert.match(loadingText, /Reading the traps/);
});

test("the title says how many placed traps are done; each character has its traps", async () => {
    assert.equal(stats(), "5 / 30 done");
    assert.equal(status(tab, "Critter Traps"), "Off");
    assert.deepEqual(byClass(tab, "press-tile__name").map(text), characters());
    assert.equal(note(tab, "Lumi_Main"), "1 of 3 done");
    assert.match(text(await row("Lumi_Main")), /1 of 3 traps doneNext one in 1h 0m/);
    assert.match(text(await row("Lumi_Main")), /Critter Traps is off\./);
    assert.match(text(await row("Lumi_Alt")), /0 of 3 traps doneNext one in 30m/);
    assert.equal(note(tab, "Lumi_Beasty"), "No traps");
    assert.match(text(await row("Lumi_Beasty")), /No traps placed/);
    assert.equal(kit.checkbox(await row("Lumi_Main")), undefined, "a character has no switch");
    assert.equal(kit.button(tab, "Enable all"), undefined, "nothing to switch per character");
});

test("a character whose traps are all done says so, and the page follows the game on Refresh", async () => {
    await refresh(() => {
        for (const trap of trapsOf("Lumi_Main")) if (trap[0] !== -1) trap[2] = trap[6];
    });
    assert.equal(note(tab, "Lumi_Main"), "3 of 3 done");
    assert.match(text(await row("Lumi_Main")), /3 of 3 traps done/);
    assert.doesNotMatch(text(await row("Lumi_Main")), /Next one/);
    assert.equal(stats(), "7 / 30 done");
});

test("with no traps placed, every character says No traps and the title 0 / 0 done", async () => {
    await refresh(() => {
        for (const name of characters()) for (const trap of trapsOf(name)) trap[0] = -1;
    });
    assert.equal(stats(), "0 / 0 done");
    for (const name of characters()) assert.equal(note(tab, name), "No traps", name);
});

test("Claim at saves on Enter as a whole number; one out of range is refused at its field", async () => {
    await kit.type(await row("Claim at"), "4");
    assert.equal(sent("trapsMinReady"), 4);
    assert.equal(fileSent("trapsMinReady"), 4);
    assert.equal(kit.field(await row("Claim at")).attributes["aria-label"], "Critter Traps claim at");
    for (const typed of ["0", "101", "-1"]) {
        const before = kit.updates.length;
        await kit.type(await row("Claim at"), typed);
        assert.equal(kit.updates.length, before, `${typed} isn't sent`);
        assert.match(text(await row("Claim at")), /from 1 to 100/);
    }
});

test("a Claim at the game refuses says why at its row, and the next try saves", async () => {
    kit.fake.refuseNextUpdates = 1;
    await kit.type(await row("Claim at"), "6");
    assert.match(text(await row("Claim at")), /the game is busy/);
    await kit.type(await row("Claim at"), "6");
    assert.equal(sent("trapsMinReady"), 6);
    assert.doesNotMatch(text(await row("Claim at")), /the game is busy/);
});

test("the switch turns the automation on now and at start, and says what it waits for", async () => {
    await kit.flip(await row("Critter Traps"), true);
    assert.equal(kit.running("automation traps"), true);
    assert.deepEqual(kit.fake.startup, ["automation traps"]);
    await until(
        () => /^Waiting for /.test(status(tab, "Critter Traps")),
        () => `a waiting status line, not ${status(tab, "Critter Traps")}`
    );
    await kit.flip(await row("Critter Traps"), false);
    await until(() => status(tab, "Critter Traps") === "Off", "the switch row to say Off");
});

test("it is listed on the Automation overview and in World 3's place in the Automation section", async () => {
    const overview = (await importRepo("src/ui/pages/automation/overview/overview.js")).default.component();
    await until(() => kit.row(overview, "Critter Traps"), "the overview to list Critter Traps");

    const { buildMenuTree } = await importRepo("src/ui/menu/menuModel.js");
    const folder = "src/ui/pages/automation";
    const pages = [];
    for (const name of readdirSync(folder))
        for (const file of readdirSync(`${folder}/${name}`).filter((entry) => entry.endsWith(".js")))
            pages.push((await importRepo(`${folder}/${name}/${file}`)).default);
    const systems = buildMenuTree(pages)
        .find((world) => world.id === "automation")
        .systems.map((system) => system.name);
    assert.deepEqual(systems.slice(systems.indexOf("Refinery"), systems.indexOf("Cooking") + 1), [
        "Refinery",
        "Critter Traps",
        "Cooking",
    ]);
});
