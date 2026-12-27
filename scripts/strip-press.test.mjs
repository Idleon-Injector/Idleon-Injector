// What a pin in the game's top bar knows of its cheat: whether it is on, and what one that ran once answered.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";

const { cheats, defineCheat, runCheat } = await importRepo("src/cheats/core/registration.js");
const { cheatState, setCheatConfig } = await importRepo("src/cheats/core/state.js");
const { answerOf, createStrip, isOn } = await importRepo("src/cheats/ui/strip.js");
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

/** A bare element, what strip.js uses of one. */
const element = () => {
    const classes = new Set();
    const node = {
        children: [],
        dataset: {},
        listeners: {},
        offsetWidth: 40,
        offsetLeft: 0,
        lastChild: {},
        style: { setProperty() {} },
        classList: {
            add: (name) => classes.add(name),
            remove: (name) => classes.delete(name),
            toggle: (name, on = !classes.has(name)) => (on ? classes.add(name) : classes.delete(name)),
        },
        append: (...nodes) => node.children.push(...nodes),
        replaceChildren: (...nodes) => (node.children = nodes),
        setAttribute() {},
        addEventListener: (type, listener) => (node.listeners[type] = listener),
        getBoundingClientRect: () => ({ left: 0, width: 40 }),
        querySelectorAll: () => [],
        matches: () => false,
        contains: () => false,
    };
    return node;
};

test("only a press on an automation's pin has the menu do the rest of its switch", () => {
    defineCheat({
        name: "automation",
        message: "",
        subcheats: ["vault", "refinery"].map((name) => ({ name, message: "" })),
    });
    globalThis.document = { createElement: element, activeElement: null };
    globalThis.devicePixelRatio = 1;
    setCheatConfig({});
    const asked = [];
    const container = element();
    const { place, sayFailed } = createStrip(container, { tellSwitched: (...said) => asked.push(said) });
    place({ width: 960, height: 572, inBar: true, top: 28, left: 100, right: 800, colours: ["#000000", "#000000"] });
    const strip = container.children[1];
    const click = (command) => {
        const pin = Object.assign(element(), { dataset: { cheat: command } });
        strip.listeners.click({ target: { closest: () => pin } });
    };

    runCheat("automation refinery", {}, true); // the game's own start, or the menu: no press on a pin
    assert.deepEqual(asked, []);
    click("automation vault");
    assert.equal(isOn("automation vault"), true, "on at once, whatever the menu then says");
    assert.deepEqual(asked, [["automation vault", true]]);
    click("automation vault");
    assert.equal(isOn("automation vault"), false);
    assert.deepEqual(asked[1], ["automation vault", false]);
    click("stripparent");
    assert.equal(asked.length, 2, "an ordinary cheat is done with its press");

    // The menu's word that it failed, also once the pin is gone.
    sayFailed("automation vault", "It's on, but nothing in it is: no character");
    const said = container.children[2];
    assert.equal(said.textContent, "It's on, but nothing in it is: no character");
    assert.match(said.className, /is-shown is-failed is-late/);
});
