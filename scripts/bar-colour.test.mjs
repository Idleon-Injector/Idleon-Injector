// The game's bar takes the player's colour with the menu in the game off too, and follows the setting.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";

const classes = new Set();
const vars = {};
const head = [];
globalThis.document = {
    documentElement: {
        classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
        style: { setProperty: (name, value) => (vars[name] = value) },
    },
    head: { appendChild: (node) => head.push(node) },
    createElement: () => ({}),
};
const { setCheatConfig, updateCheatConfig } = await importRepo("src/cheats/core/state.js");
const { keepBarColour } = await importRepo("src/cheats/ui/overlay.js");
const { barColours } = await importRepo("src/cheats/ui/strip.js");
const shown = () => [vars["--cheat-bar-from"], vars["--cheat-bar-base"]];

test("without the menu the bar has the picked colour, and a new pick shows at once", () => {
    setCheatConfig({ barColor: "lavender" });
    keepBarColour();
    assert.match(head[0].textContent, /#menuBarBg/);
    assert.doesNotMatch(head[0].textContent, /cheat-ui-container/, "nothing of the menu comes along");
    assert.ok(classes.has("cheat-ui-bar-colour"));
    assert.deepEqual(shown(), barColours(null));
    const before = shown();

    updateCheatConfig({ barColor: "red" });
    assert.deepEqual(shown(), barColours(null));
    assert.notDeepEqual(shown(), before);
});

test("the game's own colour leaves the bar alone", () => {
    updateCheatConfig({ barColor: "game" });
    assert.equal(classes.has("cheat-ui-bar-colour"), false);
    updateCheatConfig({ barColor: "blue" });
    assert.equal(classes.has("cheat-ui-bar-colour"), true);
});
