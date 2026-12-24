// What a pin in the game's top bar knows of its cheat: whether it is on, and what one that ran once answered.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";

const { cheats, defineCheat, runCheat } = await importRepo("src/cheats/core/registration.js");
const { cheatState } = await importRepo("src/cheats/core/state.js");
const { answerOf, isOn } = await importRepo("src/cheats/ui/strip.js");
const { PINS } = await importRepo("src/cheats/ui/stripPins.js");
await importRepo("src/cheats/cheats/wide.js");
await importRepo("src/cheats/cheats/sushi.js");

/** A press on a switch's pin asks for the opposite of what the pin shows. */
const press = (command) => runCheat(command, {}, !isOn(command));

test("a cheat with subcheats is on by its own flag, and a second press turns it off", () => {
    defineCheat({ name: "stripparent", message: "", subcheats: [{ name: "one", message: "" }] });
    assert.equal(isOn("stripparent"), false);
    press("stripparent");
    assert.equal(isOn("stripparent"), true);
    assert.equal(isOn("stripparent one"), false);
    press("stripparent");
    assert.equal(isOn("stripparent"), false);
});

test("cheats that turn on and off with a function of their own are switches", () => {
    assert.equal(cheats["wide perfectobols"].toggle, true);
    assert.equal(cheats["w7 sushitools"].toggle, true);
    // Commands stay commands, also one whose state is a plain true or false.
    for (const command of ["wide guildpoints", "w7 sushitools status", "w7 sushitools sort"])
        assert.equal(cheats[command].toggle, undefined, command);
});

test("perfect obols takes the on or off it is asked for", () => {
    cheatState.wide.perfectobols = true;
    assert.match(runCheat("wide perfectobols", {}, false).message, /^Deactivated/);
    assert.equal(runCheat("wide perfectobols", {}, false).ok, true);
    assert.equal(isOn("wide perfectobols"), false, "asked twice, still off");
    // No character in play here: the roll fails, so it isn't on either.
    assert.equal(runCheat("wide perfectobols", {}, true).ok, false);
    assert.equal(isOn("wide perfectobols"), false);
});

test("a cheat that ran once shows what it answered", () => {
    assert.equal(
        answerOf("Every bag is already used. SchiKrom1: 60 slots."),
        "Every bag is already used. SchiKrom1: 60 slots."
    );
    assert.equal(answerOf('{"enabled":false,"message":"Sorted."}'), "Sorted.", "the Sushi commands answer as data");
    assert.equal(answerOf("Done"), "", "nothing more than its name's Done");
    assert.equal(answerOf("null"), "null");
    assert.equal(answerOf("5"), "5");
});

test("an answer of many lines is read in the menu", () => {
    for (const command of ["bags status", "chests status"]) assert.match(PINS[command][3], /\?/, command);
    assert.doesNotMatch(PINS["bags all"][3], /\?/);
});
