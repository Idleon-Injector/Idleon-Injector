// nomore with an item code (the menu's pick sends `nomore <code>`) blocks only that item; other text stays a pattern.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";

const game = await loadGame();
const { cheatConfig, nomoreBlocks } = game.state;
Object.assign(game.gga.ItemDefinitionsGET.h, { Copper: { h: {} }, CopperBar: { h: {} }, CopperOre: { h: {} } });

test("nomore Copper blocks Copper and still lets Copper Bar drop", async () => {
    assert.deepEqual(await game.cheat("nomore Copper"), { ok: true, message: "Copper will not drop." });
    assert.deepEqual(cheatConfig.nomore.items.map(String), ["/^Copper$/"]);
    assert.equal(nomoreBlocks("Copper"), true);
    assert.equal(nomoreBlocks("CopperBar"), false);
    assert.deepEqual(await game.cheat("nomore Copper"), { ok: true, message: "Copper will drop." });
    assert.equal(nomoreBlocks("Copper"), false);
});

test("typed text that isn't an item code is still a pattern", async () => {
    assert.deepEqual(await game.cheat("nomore ^Copper.+"), { ok: true, message: "^Copper.+ will not drop." });
    assert.equal(nomoreBlocks("Copper"), false);
    assert.equal(nomoreBlocks("CopperBar"), true);
    assert.equal(nomoreBlocks("CopperOre"), true);
    await game.cheat("nomore ^Copper.+");
    assert.deepEqual(cheatConfig.nomore.items, []);
});

test("startup replay ends with the rule on, however many startup commands or saved settings make it", async () => {
    const { runStartupCheats } = await importRepo("src/cheats/core/setup.js");
    game.state.setStartupCheats(["nomore Copper", "nomore ^Copper$"]);
    runStartupCheats();
    assert.deepEqual(cheatConfig.nomore.items.map(String), ["/^Copper$/"]);
    runStartupCheats(); // a saved setting already holds the rule, or the cheats are injected again
    assert.deepEqual(cheatConfig.nomore.items.map(String), ["/^Copper$/"]);
    assert.equal(nomoreBlocks("Copper"), true);
    game.state.setStartupCheats([]);
    assert.deepEqual(await game.cheat("nomore Copper", false), { ok: true, message: "Copper will drop." });
    assert.deepEqual(await game.cheat("nomore Copper", false), { ok: true, message: "Copper will drop." });
    assert.deepEqual(cheatConfig.nomore.items, []);
});

test("startup nomore Copper swaps a saved loose rule from before item codes were exact for the exact one", async () => {
    const { runStartupCheats } = await importRepo("src/cheats/core/setup.js");
    cheatConfig.nomore.items.push(/Copper/);
    game.state.setStartupCheats(["nomore Copper"]);
    runStartupCheats();
    game.state.setStartupCheats([]);
    assert.deepEqual(cheatConfig.nomore.items.map(String), ["/^Copper$/"]);
    assert.equal(nomoreBlocks("Copper"), true);
    assert.equal(nomoreBlocks("CopperBar"), false);
    assert.equal(nomoreBlocks("CopperOre"), false);
    await game.cheat("nomore Copper");
    assert.deepEqual(cheatConfig.nomore.items, []);
});

test("nomore Copper turns off a saved rule from before item codes were exact", async () => {
    cheatConfig.nomore.items.push(/Copper/);
    assert.deepEqual(await game.cheat("nomore Copper"), { ok: true, message: "Copper will drop." });
    assert.deepEqual(cheatConfig.nomore.items, []);
});
