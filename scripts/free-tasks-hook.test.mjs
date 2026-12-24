// Free tasks makes the stages a task has cost nothing. World 1's Achievement Hunter has nine, one fewer than the hook's
// places: with a tenth made up there, the game took the task to a stage no normal player can have.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { createFakeGame } from "./page-shots/fake-game.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
const { gga } = await createFakeGame(fixture);
const row = (stages) => ["Task", "Do_it", "5", "1|0|Hi", "0", ...Array(stages).fill("10")];
gga.CustomLists.h.TaskDescriptions = [[row(10), row(9)]];
await importRepo("src/cheats/hooks/clist.js");
const { installHooks } = await importRepo("src/cheats/core/hooks.js");
const { cheatState } = await importRepo("src/cheats/core/state.js");

test("free tasks: every stage a task has is free, and none is added", () => {
    installHooks();
    const [ten, nine] = gga.CustomLists.h.TaskDescriptions[0];
    cheatState.wide.task = true;
    assert.deepEqual(ten.slice(5), Array(10).fill("0"));
    assert.deepEqual([...nine.slice(5, 14)], Array(9).fill("0"));
    assert.equal(nine[14], undefined, "no tenth");
    cheatState.wide.task = false;
    assert.equal(nine[13], "10", "off, it asks what it asked");
});
