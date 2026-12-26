// Account › Clickers › Bubba on the fake game: his things as pictures, a pressed one's numbers, switches or gifts on the
// right, and with none pressed a whole group at once. Every write of an upgrade clears the game's cached level total.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
const { requests } = await loadUi(router);
const { gga } = game;
globalThis.requestAnimationFrame = () => {};

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const classes = (node) => String(typeof node.attributes.class === "function" ? "" : (node.attributes.class ?? ""));
const byClass = (root, name) => elements(root).filter((node) => classes(node).split(" ").includes(name));
const press = (node) => node.listeners.click({ preventDefault() {}, currentTarget: node, detail: 1 });
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const inputs = (root) => elements(root).filter((node) => node.nodeName === "input");

const start = structuredClone(gga.Bubba);
beforeEach(() => {
    gga.Bubba.splice(0, gga.Bubba.length, ...structuredClone(start));
    gga.Bubba[2].fill(0);
});
const refuseWrites = (list, at) => {
    const kept = list[at];
    Object.defineProperty(list, at, { get: () => kept, set() {}, configurable: true, enumerable: true });
    return () => Object.defineProperty(list, at, { value: kept, writable: true, configurable: true, enumerable: true });
};
const open = async () => {
    const root = (await importRepo("src/ui/pages/account/clickers/3-bubba.js")).default.component();
    await until(() => byClass(root, "press-tile").length > 40, "Bubba to load");
    return root;
};
const nameOf = (tile) => text(byClass(tile, "press-tile__name")[0]);
const noteOf = (tile) => text(byClass(tile, "press-tile__note")[0]);
const part = (root, id) => byClass(byClass(root, `bubba-part--${id}`)[0], "press-tile");
/** The right side of the pressed thing. */
const pressed = async (root, node) => {
    press(node);
    const shown = () => byClass(root, "press-side__one").filter((one) => one.attributes.hidden === false);
    await until(() => shown().length === 1 && byClass(shown()[0], "press-lines").length > 0, "the right side");
    return shown()[0];
};
const line = (side, word) =>
    byClass(side, "press-field").find((row) => text(byClass(row, "press-field__word")[0]) === word);
const said = (row) => text(byClass(row, "save-state__label")[0]);
const save = async (row, value) => {
    const [input] = inputs(row);
    input.value = String(value);
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => /save-state--(success|error)/.test(classes(byClass(row, "save-state")[0])), "the save to end");
};
const rest = (root) => byClass(root, "press-values--all")[0];
const group = (root, label) => press(byClass(rest(root), "press-choice").find((node) => text(node).trim() === label));
const setAll = (root, value) => {
    const [input] = inputs(rest(root));
    input.value = String(value);
    input.listeners.input({ target: input });
    press(button(rest(root), "Set all"));
};
const cacheClears = (since) => requests.slice(since).filter((entry) => /gga\/delete/.test(entry)).length;

test("everything he has stands on one page, with its number under its name", async () => {
    gga.Bubba[2][15] = 215;
    gga.Bubba[1][15] = 99;
    const root = await open();
    assert.equal(part(root, "level").length, 28);
    assert.equal(part(root, "charisma").length, 6);
    assert.equal(part(root, "slots").length, 2);
    assert.equal(part(root, "dice").length, 8);
    assert.equal(part(root, "smoked").length, 6);
    assert.equal(noteOf(part(root, "level")[15]), "Lv 99 + 215", "free levels stand beside the paid ones");
});

test("an upgrade's level saves, and the game's cached level total goes after it; a refused one says why", async () => {
    const root = await open();
    const first = part(root, "level")[0];
    const side = await pressed(root, first);
    const since = requests.length;
    await save(line(side, "Level"), 3);
    assert.equal(gga.Bubba[1][0], 3);
    await until(() => noteOf(first) === "Lv 3", "the tile's level");
    assert.equal(cacheClears(since), 1);
    const restore = refuseWrites(gga.Bubba[1], 0);
    try {
        const again = requests.length;
        await save(line(side, "Level"), 5);
        assert.ok(said(line(side, "Level")));
        await until(() => noteOf(first) === "Not saved", "the tile to say it");
        assert.equal(cacheClears(again), 1, "a refused save clears the total too");
    } finally {
        restore();
    }
    await save(line(side, "Level"), 4);
    await until(() => noteOf(first) === "Lv 4", "the next save to clear the word");
});

test("only what the game gives free levels has a field for them, the Smoker among them", async () => {
    const root = await open();
    const words = async (i) =>
        byClass(await pressed(root, part(root, "level")[i]), "press-field__word").map((node) => text(node));
    assert.deepEqual(await words(15), ["Level", "Free levels"]);
    assert.deepEqual(await words(3), ["Level"]);
});

test("an attribute's two switches each pick one of the six; off takes the pick back", async () => {
    gga.Bubba[0][6] = 2;
    gga.Bubba[0][15] = 0;
    const root = await open();
    const [first, second] = part(root, "charisma");
    assert.match(noteOf(second), /levelling$/);
    const side = await pressed(root, first);
    const [levelling, emulsified] = byClass(side, "press-switch").map((row) => inputs(row)[0]);
    const flip = async (box, on, at, value) => {
        box.checked = on;
        box.listeners.change({ target: box, currentTarget: box });
        await until(() => gga.Bubba[0][at] === value, "the switch to save");
    };
    await flip(levelling, true, 6, 1);
    await until(() => /levelling$/.test(noteOf(first)) && !/levelling/.test(noteOf(second)), "the mark to move over");
    await flip(emulsified, true, 15, 1);
    await flip(emulsified, false, 15, 0);
    assert.equal(gga.Bubba[0][6], 1, "the other switch stays as it was");
});

test("a gift slot takes a gift the other hasn't, asks the game first, and can be empty", async () => {
    gga.Bubba[0][2] = 3;
    gga.Bubba[0][3] = 5;
    const root = await open();
    const [slot] = part(root, "slots");
    const side = await pressed(root, slot);
    const gifts = () => byClass(side, "press-choice");
    assert.equal(nameOf(slot), text(gifts()[2]).trim());
    assert.ok(gifts()[4].attributes.disabled, "the other slot's gift can't be picked");
    press(gifts()[0]);
    await until(() => gga.Bubba[0][2] === 1, "the pick to save");
    // The game gave the other slot this one meanwhile.
    gga.Bubba[0][3] = 2;
    press(gifts()[1]);
    await until(() => /The other slot has it/.test(text(byClass(side, "bubba-gifts__said")[0])), "the reason");
    assert.equal(gga.Bubba[0][2], 1);
    await until(() => noteOf(slot) === "Not saved", "the tile to say it");
    press(button(side, "No gift"));
    await until(() => gga.Bubba[0][2] === 0 && nameOf(slot) === "No gift", "the empty slot");
    assert.equal(text(byClass(side, "bubba-gifts__said")[0]), "");
});

// ---- What the review of #699 found ----

const flipBox = async (side, at, on) => {
    const [box] = inputs(byClass(side, "press-switch")[at]);
    box.checked = on;
    await box.listeners.change({ target: box, currentTarget: box });
};

test("turning a role off never turns off the attribute the game has by then", async () => {
    gga.Bubba[0][6] = 2;
    const root = await open();
    const [first, second, , , fifth] = part(root, "charisma");
    let side = await pressed(root, second);
    gga.Bubba[0][6] = 5; // picked in the game meanwhile
    await flipBox(side, 0, false);
    assert.equal(gga.Bubba[0][6], 5);
    await until(() => /levelling/.test(noteOf(fifth)), "what the game holds");
    assert.doesNotMatch(noteOf(second), /levelling|Not saved/);
    // One turned on while the one before it is turned off: the newer one stays.
    const one = await pressed(root, first);
    const five = await pressed(root, fifth);
    const on = flipBox(one, 0, true);
    const off = flipBox(five, 0, false);
    await Promise.all([on, off]);
    assert.equal(gga.Bubba[0][6], 1);
    side = one;
    await flipBox(side, 0, false);
    assert.equal(gga.Bubba[0][6], 0, "its own goes");
});

test("a Progress save that failed is said at the attribute levelling, and stays with it", async () => {
    gga.Bubba[0][6] = 1;
    const root = await open();
    const charisma = part(root, "charisma");
    const side = await pressed(root, charisma[0]);
    const restore = refuseWrites(gga.Bubba[0], 8);
    try {
        await save(line(side, "Progress"), 77);
    } finally {
        restore();
    }
    await until(() => noteOf(charisma[0]) === "Not saved", "the tile to say it");
    for (const other of charisma.slice(1)) assert.notEqual(noteOf(other), "Not saved");
    await pressed(root, charisma[3]);
    assert.equal(noteOf(charisma[0]), "Not saved", "pressing another keeps it");
    assert.ok(said(line(side, "Progress")));
});

test("the newest press on a gift decides, whatever the ones before it came to", async () => {
    gga.Bubba[0][2] = 1;
    gga.Bubba[0][3] = 0;
    const root = await open();
    const [slot] = part(root, "slots");
    const side = await pressed(root, slot);
    const gifts = byClass(side, "press-choice");
    const reason = () => text(byClass(side, "bubba-gifts__said")[0]);
    // The one it had, right after another: it ends where it was.
    press(gifts[3]);
    press(gifts[0]);
    await until(() => nameOf(slot) === text(gifts[0]).trim() && gga.Bubba[0][2] === 1, "the gift it had");
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(gga.Bubba[0][2], 1);
    // The first is refused after the second was pressed.
    gga.Bubba[0][3] = 2;
    press(gifts[1]);
    press(gifts[2]);
    await until(() => gga.Bubba[0][2] === 3 && nameOf(slot) === text(gifts[2]).trim(), "the second");
    await until(() => reason() === "", "no reason left");
    assert.equal(noteOf(slot), "Slot 1");
    // An empty slot can be emptied again while its first gift saves.
    press(button(side, "No gift"));
    await until(() => gga.Bubba[0][2] === 0 && nameOf(slot) === "No gift", "the empty slot");
    press(gifts[4]);
    await until(() => !button(side, "No gift").attributes.disabled, "No gift while it saves");
    press(button(side, "No gift"));
    await new Promise((resolve) => setTimeout(resolve, 60));
    await until(() => gga.Bubba[0][2] === 0 && nameOf(slot) === "No gift", "empty again");
});

test("Undo of No gift doesn't put a gift in both slots", async () => {
    gga.Bubba[0][2] = 3;
    gga.Bubba[0][3] = 0;
    const root = await open();
    const side = await pressed(root, part(root, "slots")[0]);
    press(button(side, "No gift"));
    await until(() => gga.Bubba[0][2] === 0 && nameOf(part(root, "slots")[0]) === "No gift", "the empty slot");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { actions } = await fetchChanges();
    gga.Bubba[0][3] = 3;
    await assert.rejects(Promise.resolve(undoAction(actions[0].id)), /The other slot has it/);
    assert.deepEqual(gga.Bubba[0].slice(2, 4), [0, 3]);
});

test("the search finds a number by the word beside it", async () => {
    const root = await open();
    const found = (word) =>
        byClass(root, "press-tile").filter((tile) =>
            String(tile.attributes["data-search"]).toLowerCase().includes(word.toLowerCase())
        ).length;
    const counts = { Pennies: 1, Dollars: 1, Progress: 6, "Made this run": 1, "Free levels": 21 };
    for (const [word, n] of Object.entries({ ...counts, "Levelling now": 6, Emulsified: 6, "Smoked Meat 5": 1 }))
        assert.equal(found(word), n, word);
});

test("why Set all failed goes with another group picked", async () => {
    const root = await open();
    const title = () => text(byClass(rest(root), "tabbed-list__tools-label")[0]);
    group(root, "Meats");
    const restore = refuseWrites(gga.Bubba[5], 0);
    try {
        setAll(root, 999999);
        await until(() => /old value/i.test(title()), "the reason");
    } finally {
        restore();
    }
    group(root, "Dice");
    await until(() => /^All 8 dice/.test(title()), "the dice's own title", 1000);
});

test("a whole group at once: free levels skip who gets none, and the total goes with another group picked", async () => {
    gga.Bubba[2].fill(1);
    const root = await open();
    group(root, "Free levels");
    await until(() => /^All 21 upgrades/.test(text(byClass(rest(root), "tabbed-list__tools-label")[0])), "its line");
    const since = requests.length;
    setAll(root, 7);
    group(root, "Dice");
    await until(() => gga.Bubba[2][0] === 7 && cacheClears(since) > 0, "the free levels");
    assert.equal(gga.Bubba[2][3], 1, "one the game gives none stays");
    assert.deepEqual(gga.Bubba[4], start[4], "the dice stay");
});

test("Max all puts each at its own max; a group without one can't", async () => {
    gga.Bubba[4].fill(0);
    const root = await open();
    assert.ok(button(rest(root), "Max all").attributes.disabled === false, "some upgrades have a max");
    group(root, "Meats");
    await until(() => button(rest(root), "Max all").attributes.disabled, "no max");
    group(root, "Dice");
    await until(() => !button(rest(root), "Max all").attributes.disabled, "the dice's 20");
    press(button(rest(root), "Max all"));
    await until(() => gga.Bubba[4].every((roll) => roll === 20), "every die on 20");
});

test("a pick opened and left saves nothing", async () => {
    const root = await open();
    const since = requests.length;
    for (const node of [...part(root, "slots"), ...part(root, "charisma")]) await pressed(root, node);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(requests.slice(since).filter((entry) => /write|delete/.test(entry)).length, 0);
});
