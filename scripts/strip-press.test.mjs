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
        style: { setProperty() {}, removeProperty() {} },
        classList: {
            add: (name) => classes.add(name),
            remove: (...names) => names.forEach((name) => classes.delete(name)),
            toggle: (name, on = !classes.has(name)) => (on ? classes.add(name) : classes.delete(name)),
            contains: (name) => classes.has(name),
        },
        get className() {
            return [...classes].join(" ");
        },
        set className(names) {
            classes.clear();
            for (const name of names.split(" ").filter(Boolean)) classes.add(name);
        },
        append: (...nodes) => node.children.push(...nodes),
        appendChild: (child) => node.children.push(child),
        remove() {},
        focus() {},
        blur() {},
        replaceChildren: (...nodes) => (node.children = nodes),
        setAttribute() {},
        addEventListener: (type, listener) => (node.listeners[type] = listener),
        getBoundingClientRect: () => ({ left: 0, width: 40 }),
        querySelectorAll: () => [],
        matches: (names) => names.startsWith(".") && classes.has(names.slice(1)),
        contains: (other) => other === node,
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
    const opened = [];
    const { place, sayFailed } = createStrip(container, {
        tellSwitched: (...said) => asked.push(said),
        openAt: (command) => opened.push(command),
    });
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
    click("update");
    assert.deepEqual(opened, ["update"], "the game bar opens the menu's update check");

    // The menu's word that it failed, also once the pin is gone.
    sayFailed("automation vault", "It's on, but nothing in it is: no character");
    const said = container.children[2];
    assert.equal(said.textContent, "It's on, but nothing in it is: no character");
    assert.match(said.className, /is-shown is-failed is-late/);

    // It goes by itself, at once when something else is pointed at, and stays while its place is.
    said.listeners.animationend();
    assert.equal(said.className, "cheat-said is-failed", "faded: the next one starts anew");
    sayFailed("automation vault", "no character");
    const elsewhere = element();
    elsewhere.closest = () => null;
    strip.listeners.pointerover({ target: elsewhere });
    assert.equal(said.className, "cheat-said is-failed");
    sayFailed("automation vault", "no character");
    strip.children[0].closest = () => null;
    strip.listeners.pointerover({ target: strip.children[0] });
    assert.equal(said.className, "cheat-said is-shown is-failed");
});

test("a pin pressed while no menu can start says at the pin that it wasn't saved, and the next press tries again", async () => {
    const loads = [];
    const posted = [];
    const frame = Object.defineProperty(element(), "src", {
        set(url) {
            loads.push(url);
        },
        configurable: true,
    });
    frame.hasAttribute = () => loads.length > 0;
    frame.contentWindow = { postMessage: (data) => posted.push(data) };
    const page = { root: element(), body: element() };
    globalThis.document = {
        querySelectorAll: () => [],
        createElement: (tag) => (tag === "iframe" ? frame : element()),
        querySelector: () => null,
        getElementById: () => null,
        documentElement: page.root,
        head: element(),
        body: page.body,
        activeElement: null,
    };
    globalThis.ResizeObserver = globalThis.MutationObserver = class {
        observe() {}
    };
    setCheatConfig({});
    const { setWebPort } = await importRepo("src/cheats/core/state.js");
    const { injectWebUI, onMenuMessage } = await importRepo("src/cheats/ui/overlay.js");
    setWebPort(8080, "key");
    injectWebUI();
    const container = page.body.children[0];
    const all = (node) => [node, ...node.children.flatMap(all)];
    const byClass = (name) => all(container).find((node) => node.classList.contains(name));
    const press = (command) => {
        const pin = Object.assign(element(), { dataset: { cheat: command } });
        byClass("cheat-strip").listeners.click({ target: { closest: () => pin } });
    };
    const says = () => byClass("cheat-said").textContent;
    // The frame loaded, and five seconds went by without the menu's word.
    const loadsNoMenu = () => {
        frame.listeners.load();
        byClass("cheat-wait").listeners.animationend();
    };
    const SWITCHED = "idleon-injector:switched:";
    const told = () => posted.filter((data) => data.startsWith(SWITCHED)).map((data) => data.slice(SWITCHED.length));

    press("automation vault");
    assert.equal(loads.length, 1);
    press("automation vault");
    assert.equal(loads.length, 1, "it is starting already");
    press("automation vault");
    loadsNoMenu();
    assert.equal(says(), "It's on now, but couldn't be saved.");
    press("automation vault");
    assert.equal(loads.length, 2);
    frame.listeners.load();
    onMenuMessage({ source: frame.contentWindow, data: "idleon-injector:ready" });
    assert.deepEqual(told(), ["off:automation vault"], "not what was said not to be saved");
    press("automation vault");
    assert.equal(loads.length, 2);
    assert.deepEqual(told(), ["off:automation vault", "on:automation vault"]);
    press("automation vault");
});
