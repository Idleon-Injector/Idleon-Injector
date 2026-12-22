// The console's cheat line: Enter takes the list's first row, so a command typed in full has to be that row.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCommonJs, until } from "./known-bugs/index.mjs";
import { createFakeGame } from "./page-shots/fake-game.mjs";

test("a command typed in full runs itself, not another one that matches it", async () => {
    const { runtime } = await createFakeGame();
    let line = null;
    class Enquirer {
        prompt(options) {
            line = options;
            return new Promise(() => {}); // open, with no Enter
        }
    }
    const { startCliInterface } = loadCommonJs("src/modules/cli/cliInterface.js", { enquirer: Enquirer });
    void startCliInterface("window", { Runtime: runtime }, {});
    await until(() => line, "the cheat line opens");
    const first = (typed) => line.suggest(typed, line.choices)[0]?.value;

    assert.ok(line.choices.length > 2000);
    const commands = line.choices.map(({ value }) => value);
    assert.deepEqual(
        commands.filter((command) => first(command) !== command),
        []
    );
    assert.equal(first("Unlock Portals "), "unlock portals");
    // With a value behind it, nothing else comes up: Enter runs the text as typed.
    const taking = line.choices.filter(({ needsParam }) => needsParam).map(({ value }) => value);
    const other = (command) => first(`${command} 1`) && !first(`${command} 1`).startsWith(`${command} `);
    assert.deepEqual(taking.filter(other), []);
    assert.equal(first("reach"), "godlike reach"); // part of a command still finds it
});
