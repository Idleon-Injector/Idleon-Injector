// The Chips page on the fake game, driven through the listeners a player triggers: the lab's columns for however many
// characters there are, a chip put in or taken out of a slot, and what happens when a save fails or the game moves on.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { holdsControls, importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
const { gga } = game;
// The page's own box, as wide and as high as a test says.
let resize = () => {};
globalThis.ResizeObserver = class {
    constructor(changed) {
        resize = changed;
    }
    observe() {}
    disconnect() {}
};
const pageKeys = new Set();
globalThis.document.addEventListener = (type, listener) => type === "keydown" && pageKeys.add(listener);
globalThis.document.removeEventListener = (type, listener) => pageKeys.delete(listener);

const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
const FILE = "src/ui/pages/world-4/laboratory/chips.js";
const [POTATO, PROCESSOR, WOOD, POKER, SOFTWARE] = [4, 3, 14, 19, 12];

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const byClass = (root, name) =>
    elements(root).filter((node) =>
        String(typeof node.attributes.class === "function" ? "" : node.attributes.class)
            .split(" ")
            .includes(name)
    );
// An event as the browser sends it: to the node, then to everything around it.
const fire = (node, type, more = {}) => {
    for (let at = node; at; at = at.parentNode)
        at.listeners?.[type]?.({ target: node, currentTarget: at, preventDefault() {}, stopPropagation() {}, ...more });
};
const click = (node, more = {}) =>
    node.listeners.click({ preventDefault() {}, currentTarget: node, target: node, detail: 1, ...more });
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const quiet = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

/** The game's lab for one test: `slots` a list of seven for each character, `levels` their lab levels. */
const setLab = (t, slots, { levels = [], names = null, owned = null } = {}) => {
    const kept = { Lab: gga.Lab, names: gga.GetPlayersUsernames, saves: gga.PlayerDATABASE, mine: gga.Lv0 };
    const who = gga.UserInfo[0];
    t.after(() => {
        Object.assign(gga, {
            Lab: kept.Lab,
            GetPlayersUsernames: kept.names,
            PlayerDATABASE: kept.saves,
            Lv0: kept.mine,
        });
        gga.UserInfo[0] = who;
    });
    gga.Lab = Array.from({ length: 16 }, (_, i) => [...(kept.Lab[i] ?? [])]);
    slots.forEach((row, c) => (gga.Lab[1 + c] = [...row]));
    if (owned) gga.Lab[15] = [...owned];
    if (names) gga.GetPlayersUsernames = [...names];
    const everyone = gga.GetPlayersUsernames;
    const level = (c) => Array.from({ length: 25 }, (_, i) => (i === 12 ? (levels[c] ?? 100) : 1));
    gga.UserInfo[0] = everyone[0];
    gga.Lv0 = level(0);
    gga.PlayerDATABASE = { h: Object.fromEntries(everyone.map((name, c) => [name, { h: { Lv0: level(c) } }])) };
};
const NONE = Array(7).fill(-1);
const openChips = async () => {
    const root = (await importRepo(FILE)).default.component();
    await until(
        () =>
            byClass(root, "chip-person").length > 0 &&
            !byClass(root, "account-page-shell__body").some((node) =>
                String(node.attributes.class).includes("is-hidden-until-ready")
            ),
        "the page to load"
    );
    return root;
};
const slotNode = (root, character, slot) =>
    byClass(byClass(byClass(root, "chip-person")[character], "chip-person__slots")[0], "item-slot")[slot - 1];
const labelOf = (node) => node.attributes["aria-label"];
/** The slot pressed so it's open; its line. */
const openSlot = async (root, character, slot) => {
    click(slotNode(root, character, slot));
    await quiet(0); // VanJS draws on the next turn
    return byClass(root, "chip-row").find((row) => !(row.hidden ?? row.attributes.hidden));
};
const ownedPick = (root, chip) => byClass(byClass(root, "chip-tile")[chip], "item-slot")[0];
const stateOf = (row) => /save-state--(\w+)/.exec(byClass(row, "save-state")[0].attributes.class)?.[1] ?? null;
const reasonOf = (row) => text(byClass(row, "save-state__label")[0]);
const undoOf = (row) => byClass(row, "save-state__undo")[0];
const undoOffered = (row) => undoOf(row)?.attributes.hidden === false;
const saved = (row) => until(() => stateOf(row) === "success", "the ✓");

/** Every write the page sends, and a way to hold or fail them. */
const watchWrites = (t) => {
    const realFetch = globalThis.fetch;
    const watched = { sent: [], fail: false, hold: null };
    t.after(() => (globalThis.fetch = realFetch));
    globalThis.fetch = async (url, options) => {
        if (!/write/.test(String(url))) return realFetch(url, options);
        watched.sent.push(String(options?.body));
        if (watched.hold) await watched.hold;
        if (watched.fail)
            return new Response(JSON.stringify({ error: "game threw" }), {
                status: 500,
                headers: { "content-type": "application/json" },
            });
        return realFetch(url, options);
    };
    return watched;
};
const gate = () => {
    let open;
    const promise = new Promise((resolve) => (open = resolve));
    return { promise, open };
};

for (const count of [1, 5, 10, 11, 12]) {
    test(`${count} character${count === 1 ? " has its" : "s have their"} column, seven slots each`, async (t) => {
        const names = Array.from({ length: count }, (_, i) => `Fiona_${i + 1}`);
        setLab(
            t,
            names.map((_, c) => [c % 22, ...NONE.slice(1)]),
            { names }
        );
        const root = await openChips();
        assert.deepEqual(
            byClass(root, "chip-person").map((node) => node.attributes["aria-label"]),
            names
        );
        assert.deepEqual(
            byClass(root, "chip-person__name").map((node) => text(node)),
            names
        );
        for (const slots of byClass(root, "chip-person__slots")) assert.equal(byClass(slots, "item-slot").length, 7);
        // The last one's slot is that character's own.
        const row = await openSlot(root, count - 1, 2);
        click(ownedPick(root, WOOD));
        await until(() => gga.Lab[count][1] === WOOD, "the last character's chip");
        await saved(row);
    });
}

test("A Refresh takes up a character made since, and keeps the page otherwise", async (t) => {
    setLab(t, [NONE, NONE], { names: ["One", "Two"] });
    const root = await openChips();
    const [first] = byClass(root, "chip-person");
    gga.Lab[1][0] = POTATO;
    click(button(root, "Refresh"));
    await until(() => /Potato Chip/.test(labelOf(slotNode(root, 0, 1))), "the chip put in in the game");
    assert.equal(byClass(root, "chip-person")[0], first, "the same slots, with the new chip");

    gga.GetPlayersUsernames = ["One", "Two", "Three"];
    gga.PlayerDATABASE.h.Three = { h: { Lv0: gga.Lv0 } };
    gga.Lab[3] = [POKER, ...NONE.slice(1)];
    await until(() => !button(root, "Refresh").attributes.disabled, "Refresh");
    click(button(root, "Refresh"));
    await until(() => byClass(root, "chip-person").length === 3, "the third character");
    assert.match(
        labelOf(slotNode(root, 2, 1)),
        /^Three, Slot 1, Your weapon gives 1\.25x more Weapon Power · Poker Chip$/
    );
});

test("A chip pressed goes into the open slot only, with its number, and Undo puts the old one back", async (t) => {
    setLab(t, [[SOFTWARE, PROCESSOR, ...NONE.slice(2)], [...NONE]]);
    const root = await openChips();
    const writes = watchWrites(t);
    assert.equal(
        labelOf(slotNode(root, 0, 1)),
        `${gga.GetPlayersUsernames[0]}, Slot 1, +10% Total Damage · Galvanic Software`
    );
    const row = await openSlot(root, 0, 1);
    assert.match(text(row), /\+10% Total Damage/);
    assert.match(text(row), /Slot 1 · Galvanic Software/);
    gga.Lab[1][1] = -1; // taken out in the game since the page read it
    click(ownedPick(root, WOOD));
    await saved(row);
    assert.deepEqual(gga.Lab[1], [WOOD, ...NONE.slice(1)]);
    assert.equal(writes.sent.length, 1);
    assert.match(labelOf(slotNode(root, 0, 1)), /\+15% Multikill/i);
    assert.match(labelOf(slotNode(root, 0, 2)), /Empty$/, "the other slot shows what the game has");
    assert.ok(undoOffered(row));
    click(undoOf(row));
    await until(() => gga.Lab[1][0] === SOFTWARE, "the old chip");
    await until(() => /Galvanic Software/.test(labelOf(slotNode(root, 0, 1))), "the slot to show it");
});

test("Take out empties the slot, and is off while there is nothing in it", async (t) => {
    setLab(t, [[SOFTWARE, ...NONE.slice(1)]]);
    const root = await openChips();
    const writes = watchWrites(t);
    const row = await openSlot(root, 0, 1);
    click(button(row, "Take out"));
    await saved(row);
    assert.equal(gga.Lab[1][0], -1);
    assert.equal(writes.sent.length, 1);
    assert.match(labelOf(slotNode(root, 0, 1)), /Empty$/);
    assert.ok(undoOffered(row));
    assert.ok(button(row, "Take out").attributes.disabled);
});

test("Leaving a slot without a pick saves nothing, whatever the game holds by then (#613)", async (t) => {
    setLab(t, [[SOFTWARE, ...NONE.slice(1)]]);
    const root = await openChips();
    const writes = watchWrites(t);
    const row = await openSlot(root, 0, 1);
    gga.Lab[1][0] = WOOD;
    const inside = button(row, "Take out");
    fire(inside, "focusout", { relatedTarget: null });
    fire(row, "keydown", { key: "Enter" });
    fire(row, "keydown", { key: "Escape" });
    click(slotNode(root, 0, 1));
    await openSlot(root, 0, 2);
    await quiet();
    assert.equal(gga.Lab[1][0], WOOD);
    assert.deepEqual(writes.sent, []);
    // Nor after one: the pick is saved once.
    const other = await openSlot(root, 0, 1);
    click(ownedPick(root, POTATO));
    await saved(other);
    gga.Lab[1][0] = WOOD;
    fire(button(other, "Take out"), "focusout", { relatedTarget: null });
    click(slotNode(root, 0, 1));
    await quiet();
    assert.equal(writes.sent.length, 1);
    assert.equal(gga.Lab[1][0], WOOD, "the game's newer chip stays");
});

test("Pressing the chip that is already in the slot writes nothing", async (t) => {
    setLab(t, [[SOFTWARE, ...NONE.slice(1)]]);
    const root = await openChips();
    const writes = watchWrites(t);
    await openSlot(root, 0, 1);
    click(ownedPick(root, SOFTWARE));
    await quiet();
    assert.deepEqual(writes.sent, []);
});

test("Chips pressed one after the other: the last one stays, also when it is the first one again", async (t) => {
    setLab(t, [[SOFTWARE, ...NONE.slice(1)]]);
    const root = await openChips();
    const writes = watchWrites(t);
    const held = gate();
    writes.hold = held.promise;
    const row = await openSlot(root, 0, 1);
    click(ownedPick(root, WOOD));
    await until(() => writes.sent.length === 1, "the first save to reach the game");
    click(ownedPick(root, PROCESSOR));
    click(ownedPick(root, SOFTWARE));
    held.open();
    await until(() => writes.sent.length === 2 && gga.Lab[1][0] === SOFTWARE, "the last pick");
    await saved(row);
    assert.match(labelOf(slotNode(root, 0, 1)), /Galvanic Software/);
});

test("A pick in another slot while one saves waits its turn, and both keep their Undo", async (t) => {
    setLab(t, [[...NONE], [...NONE]]);
    const root = await openChips();
    const writes = watchWrites(t);
    const held = gate();
    writes.hold = held.promise;
    const first = await openSlot(root, 0, 1);
    click(ownedPick(root, WOOD));
    await until(() => writes.sent.length === 1, "the first save to reach the game");
    const second = await openSlot(root, 1, 3);
    click(ownedPick(root, PROCESSOR));
    await quiet(20);
    assert.equal(writes.sent.length, 1, "one write at a time");
    assert.ok(button(root, "Refresh").attributes.disabled, "no Refresh meanwhile");
    held.open();
    await saved(second);
    assert.deepEqual([gga.Lab[1][0], gga.Lab[2][2]], [WOOD, PROCESSOR]);
    assert.ok(undoOffered(first) && undoOffered(second));
    click(undoOf(first));
    await until(() => gga.Lab[1][0] === -1, "the first one's Undo");
    assert.equal(gga.Lab[2][2], PROCESSOR);
});

test("A chip a character may have only once is refused for a second slot, with the reason", async (t) => {
    setLab(t, [[POTATO, ...NONE.slice(1)], [...NONE]]);
    const root = await openChips();
    const writes = watchWrites(t);
    assert.equal(ownedPick(root, POTATO).attributes["aria-disabled"], "false", "nothing is open yet");
    const row = await openSlot(root, 0, 2);
    const pick = ownedPick(root, POTATO);
    assert.equal(pick.attributes["aria-disabled"], "true");
    assert.match(labelOf(pick), /one per character$/);
    click(pick);
    await quiet();
    assert.deepEqual(writes.sent, []);
    assert.equal(text(byClass(row, "chip-row__hint")[0]), "One per character");
    click(ownedPick(root, WOOD));
    await saved(row);
    assert.equal(text(byClass(row, "chip-row__hint")[0]), "Pick a chip below", "the next pick clears it");
    // Its own slot has it, and another character may.
    await openSlot(root, 0, 1);
    assert.equal(ownedPick(root, POTATO).attributes["aria-disabled"], "false");
    const other = await openSlot(root, 1, 1);
    click(ownedPick(root, POTATO));
    await saved(other);
    assert.equal(gga.Lab[2][0], POTATO);
});

test("A chip put in in the game since the page read it is not put in twice", async (t) => {
    setLab(t, [[...NONE]]);
    const root = await openChips();
    const row = await openSlot(root, 0, 2);
    gga.Lab[1][0] = POTATO;
    click(ownedPick(root, POTATO));
    await until(() => stateOf(row) === "error", "the refusal");
    assert.equal(reasonOf(row), "one per character");
    assert.equal(gga.Lab[1][1], -1);
    await until(() => /Potato Chip/.test(labelOf(slotNode(root, 0, 1))), "the slot that has it to show it");
});

test("A slot not open yet has its padlock and its lab level, and can be filled all the same", async (t) => {
    setLab(t, [[...NONE], [...NONE], [...NONE]], { levels: [100, 34, 4] });
    const root = await openChips();
    const levelOf = (c) =>
        [1, 2, 3, 4, 5, 6, 7].map(
            (slot) => /Opens at lab level (\d+)/.exec(labelOf(slotNode(root, c, slot)))?.[1] ?? null
        );
    assert.deepEqual(levelOf(0), Array(7).fill(null));
    assert.deepEqual(levelOf(1), [null, null, null, null, "35", "50", "75"]);
    assert.deepEqual(levelOf(2), ["5", "10", "15", "25", "35", "50", "75"]);
    assert.ok(byClass(byClass(root, "chip-person")[1], "is-closed").length === 3);
    const row = await openSlot(root, 1, 7);
    assert.match(text(row), /Slot 7 · Locked until lab level 75/);
    click(ownedPick(root, WOOD));
    await saved(row);
    assert.equal(gga.Lab[2][6], WOOD);
    assert.match(labelOf(slotNode(root, 1, 7)), /Wood Chip · Opens at lab level 75$/);
});

test("A character whose lab level the game doesn't have has no padlocks", async (t) => {
    setLab(t, [[...NONE], [...NONE]]);
    delete gga.PlayerDATABASE.h[gga.GetPlayersUsernames[1]];
    const root = await openChips();
    for (const slot of [1, 7]) assert.match(labelOf(slotNode(root, 1, slot)), /Empty$/);
});

test("A chip nobody owns can be put in, and one the list doesn't know still shows", async (t) => {
    setLab(t, [[40, ...NONE.slice(1)]], { owned: Array(22).fill(0) });
    const root = await openChips();
    assert.match(labelOf(slotNode(root, 0, 1)), /Slot 1, Chip 41$/);
    const row = await openSlot(root, 0, 1);
    click(ownedPick(root, POKER));
    await saved(row);
    assert.equal(gga.Lab[1][0], POKER);
});

test("A lab the save has too little of reads as empty slots", async (t) => {
    setLab(t, [[SOFTWARE], []]);
    const root = await openChips();
    assert.match(labelOf(slotNode(root, 0, 1)), /Galvanic Software/);
    assert.match(labelOf(slotNode(root, 0, 7)), /Empty$/);
    assert.match(labelOf(slotNode(root, 1, 1)), /Empty$/);
});

test("A save that fails says so in the line and on the closed slot, and the next one clears it", async (t) => {
    setLab(t, [[SOFTWARE, ...NONE.slice(1)]]);
    const root = await openChips();
    const writes = watchWrites(t);
    const row = await openSlot(root, 0, 1);
    writes.fail = true;
    click(ownedPick(root, WOOD));
    await until(() => stateOf(row) === "error", "the failure");
    const reason = reasonOf(row);
    assert.match(reason, /game threw/);
    assert.ok(!undoOffered(row), "nothing to undo");
    assert.equal(gga.Lab[1][0], SOFTWARE);
    await until(() => /Galvanic Software/.test(labelOf(slotNode(root, 0, 1))), "the slot to show what the game has");
    click(slotNode(root, 0, 1));
    assert.equal(slotNode(root, 0, 1).attributes["data-failed"], "true");
    assert.ok(labelOf(slotNode(root, 0, 1)).endsWith(reason));

    writes.fail = false;
    await until(() => !button(root, "Refresh").attributes.disabled, "the read after it");
    assert.equal(await openSlot(root, 0, 1), row);
    click(ownedPick(root, WOOD));
    await saved(row);
    assert.equal(gga.Lab[1][0], WOOD);
    assert.equal(slotNode(root, 0, 1).attributes["data-failed"], "false");
});

test("Another account in the game: nothing is written, and the page reads the new characters", async (t) => {
    setLab(t, [[...NONE], [...NONE]], { names: ["One", "Two"] });
    const root = await openChips();
    const writes = watchWrites(t);
    await openSlot(root, 1, 1);
    gga.GetPlayersUsernames = ["One", "Else"];
    gga.PlayerDATABASE.h.Else = { h: { Lv0: gga.Lv0 } };
    click(ownedPick(root, WOOD));
    await until(() => byClass(root, "chip-person").at(-1).attributes["aria-label"] === "Else", "the new characters");
    assert.deepEqual(writes.sent, []);
    assert.equal(gga.Lab[2][0], -1);
    // The slot's line went with its character, so the page says it, until a slot is pressed.
    const said = () => text(byClass(root, "chip-said")[0]);
    await quiet();
    assert.equal(said(), "Not saved, the characters changed");
    await openSlot(root, 0, 1);
    assert.equal(said(), "");
});

test("Opened for the first time while a value on another page saves, it still reads the chips", async (t) => {
    setLab(t, [[SOFTWARE, ...NONE.slice(1)]]);
    const { useAutoSave, rowSaving } = await importRepo("src/ui/components/views/account/autoSave.js");
    const held = gate();
    const elsewhere = useAutoSave({ prepare: () => ({ write: () => held.promise }) }).save();
    assert.ok(rowSaving());
    const root = await openChips();
    assert.match(labelOf(slotNode(root, 0, 1)), /Galvanic Software/);
    held.open(1);
    await elsewhere;
    await until(() => !button(root, "Refresh").attributes.disabled, "Refresh");
});

test("Undo doesn't give a character a once-only chip twice, and says why", async (t) => {
    setLab(t, [[POTATO, ...NONE.slice(1)], [...NONE]]);
    const root = await openChips();
    const row = await openSlot(root, 0, 1);
    click(ownedPick(root, WOOD));
    await saved(row);
    const other = await openSlot(root, 0, 2);
    click(ownedPick(root, POTATO));
    await saved(other);
    await openSlot(root, 0, 1);
    click(undoOf(row));
    await until(() => reasonOf(row) === "one per character", "the reason");
    assert.deepEqual(gga.Lab[1].slice(0, 2), [WOOD, POTATO]);
    // The same from History, which has no page to ask.
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const { actions } = await fetchChanges();
    const swap = actions.findLast(({ entries }) => entries.some((e) => e.unless.length && !e.undone));
    await assert.rejects(undoAction(swap.id), /^Error: one per character$/);
    // Out of slot 2 again, slot 1's Undo works.
    gga.Lab[1][1] = PROCESSOR;
    await undoAction(swap.id);
    assert.deepEqual(gga.Lab[1].slice(0, 2), [POTATO, PROCESSOR]);
});

test("An Undo elsewhere while a slot saves waits for it, so it can't put the older chip back", async (t) => {
    setLab(t, [[SOFTWARE, ...NONE.slice(1)]]);
    const root = await openChips();
    const writes = watchWrites(t);
    const held = gate();
    writes.hold = held.promise;
    const row = await openSlot(root, 0, 1);
    click(ownedPick(root, WOOD));
    await until(() => writes.sent.length === 1, "the save to reach the game");
    reloadPlace.val = { view: "", page: "" };
    await quiet(20);
    held.open();
    await saved(row);
    await until(() => !button(root, "Refresh").attributes.disabled, "the reload");
    assert.match(labelOf(slotNode(root, 0, 1)), /Wood Chip/);
});

test("Set all sets every chip's amount and asks before it lowers one", async (t) => {
    setLab(t, [[...NONE]], { owned: Array.from({ length: 22 }, (_, i) => (i === 3 ? 50 : 2)) });
    const root = await openChips();
    const setAll = async (value) => {
        const tool = byClass(root, "account-setall-row")[0];
        const field = elements(tool).find((node) => node.nodeName === "input");
        field.value = String(value);
        field.listeners.input({ target: field });
        await click(button(tool, "Set all"));
    };
    await setAll(9);
    await quiet(20);
    assert.deepEqual([gga.Lab[15][0], gga.Lab[15][3]], [2, 50], "one of them would go down: nothing yet");
    const keep = elements(root).filter(
        (node) => node.nodeName === "button" && /Raise|Lower|Set all|Keep/i.test(text(node))
    );
    assert.ok(keep.length > 1, "it asks");
    await setAll(60);
    await until(() => gga.Lab[15].every((amount) => amount === 60), "every amount");
});

test("An owned amount saves on its own, and a word in it doesn't", async (t) => {
    setLab(t, [[...NONE]], { owned: Array(22).fill(2) });
    const root = await openChips();
    const tile = byClass(root, "chip-tile")[POKER];
    const input = elements(tile).find((node) => node.nodeName === "input");
    const type = (value) => {
        input.listeners.focus?.({ target: input });
        input.value = value;
        input.listeners.input({ target: input });
        fire(input, "keydown", { key: "Enter" });
    };
    type("nine");
    await until(() => stateOf(tile) === "error", "the reason");
    assert.equal(gga.Lab[15][POKER], 2);
    type("9");
    await saved(tile);
    assert.equal(gga.Lab[15][POKER], 9);
    assert.equal(gga.Lab[15][POKER - 1], 2);
});

test("The arrow keys move down a character's slots and across to the same slot of the next one", async (t) => {
    setLab(t, [[...NONE], [...NONE]]);
    const root = await openChips();
    const key = (name) => fire(globalThis.document.activeElement, "keydown", { key: name });
    const at = (character, slot, why) =>
        assert.equal(labelOf(globalThis.document.activeElement), labelOf(slotNode(root, character, slot)), why);
    slotNode(root, 0, 1).focus();
    key("ArrowDown");
    at(0, 2);
    key("ArrowRight");
    at(1, 2);
    key("ArrowUp");
    at(1, 1);
    key("ArrowUp");
    at(1, 1, "it stops at the first slot");
    slotNode(root, 0, 7).focus();
    key("ArrowDown");
    at(0, 7, "and at the last one, never into the next character");
    key("ArrowLeft");
    at(0, 7, "and at the first character");
});

test("Escape closes the open slot and goes back to it, except in a field", async (t) => {
    setLab(t, [[SOFTWARE, ...NONE.slice(1)]]);
    const root = await openChips();
    root.offsetParent = {};
    pageKeys.clear(); // slots the tests before this one left open
    await openSlot(root, 0, 1);
    assert.equal(pageKeys.size, 1, "it listens while a slot is open");
    const escape = (target) => pageKeys.forEach((listener) => listener({ key: "Escape", target }));
    const isOpen = () => slotNode(root, 0, 1).attributes["aria-expanded"] === "true";
    escape({ tagName: "INPUT" });
    escape({ tagName: "BUTTON" }); // somewhere else in the menu
    holdsControls();
    const panel = globalThis.document.createElement("div"); // the page's cheats, folded under the title
    panel.className = "system-cheats";
    const inPanel = globalThis.document.createElement("button");
    panel.append(inPanel);
    root.append(panel);
    escape(inPanel);
    panel.remove();
    assert.ok(isOpen());
    globalThis.document.activeElement = globalThis.document.body;
    escape(globalThis.document.body); // where the focus is once an Undo is gone
    await quiet(0);
    assert.ok(!isOpen());
    assert.equal(globalThis.document.activeElement, slotNode(root, 0, 1));
    assert.equal(pageKeys.size, 0, "and only then");
});

test("On a phone the open slot's line and the chips to pick lie under its character, and the arrows follow", async (t) => {
    setLab(t, [[...NONE], [...NONE], [...NONE]]);
    const root = await openChips();
    const [page] = byClass(root, "chips");
    page.clientWidth = 326;
    page.getBoundingClientRect = () => ({ top: 0 });
    resize();
    await until(() => page.attributes["data-fit"] === "phone", "the phone's lines");
    const row = await openSlot(root, 1, 2);
    assert.ok(byClass(byClass(root, "chip-person")[1], "chip-row").includes(row));
    const picks = byClass(root, "chip-picks")[0];
    assert.ok(!picks.attributes.hidden && !picks.hidden);
    click(byClass(picks, "item-slot")[WOOD]);
    await saved(row);
    assert.equal(gga.Lab[2][1], WOOD);
    slotNode(root, 1, 2).focus();
    fire(globalThis.document.activeElement, "keydown", { key: "ArrowRight" });
    assert.equal(labelOf(globalThis.document.activeElement), labelOf(slotNode(root, 1, 3)));
    // Wider again: the line goes back over the owned chips.
    page.clientWidth = 1184;
    resize();
    await until(() => page.attributes["data-fit"] === "lab", "the lab's columns");
    assert.ok(byClass(byClass(root, "chip-under")[0], "chip-row").includes(row));
});

test("A read that fails says so, and Refresh brings the page back", async (t) => {
    setLab(t, [[SOFTWARE, ...NONE.slice(1)]]);
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    globalThis.fetch = async () => {
        throw new Error("Failed to fetch");
    };
    const root = (await importRepo(FILE)).default.component();
    await until(() => /Couldn't read the chips/.test(text(root)), "the failure");
    globalThis.fetch = realFetch;
    click(button(root, "Refresh"));
    await until(() => byClass(root, "chip-person").length > 0, "the page");
    assert.match(labelOf(slotNode(root, 0, 1)), /Galvanic Software/);
});

test("The menu's search finds a chip by what it gives, with its number", async () => {
    const lines = await (await importRepo(FILE)).default.lines();
    assert.equal(lines.length, 22);
    assert.deepEqual(lines[POKER], ["Poker Chip", "Your weapon gives 1.25x more Weapon Power"]);
    assert.deepEqual(lines[PROCESSOR], ["Grounded Processor", "+60% Drop Rate if total is less than 5.00x"]);
    for (const [name, bonus] of lines) assert.ok(bonus && !/[{}*_]/.test(bonus), `${name}: ${bonus}`);
});

test("The scrollbar a layout needs doesn't change the layout", async (t) => {
    setLab(t, [[...NONE], [...NONE]], { names: ["One", "Two"] });
    const root = await openChips();
    const [page] = byClass(root, "chips");
    globalThis.getComputedStyle = () => ({ overflowY: "auto" });
    t.after(() => delete globalThis.getComputedStyle);
    page.getBoundingClientRect = () => ({ top: 0 });
    const at = async (inner, outer) => {
        Object.assign(page, { clientWidth: inner, offsetWidth: outer });
        resize();
        await quiet();
        return page.attributes["data-fit"];
    };
    assert.equal(await at(724, 724), "lab");
    assert.equal(await at(716, 724), "lab", "the columns brought a scrollbar");
    assert.equal(await at(719, 719), "line");
});

test("Why an amount wasn't saved stays inside its chip's tile", () => {
    const css = readFileSync(new URL("../src/ui/pages/world-4/laboratory/chips.css", import.meta.url), "utf8");
    const rule = (selector) => css.split(`${selector} {`)[1].split("}")[0];
    assert.match(rule(".chip-tile .save-state--said"), /left: 0;\s+width: auto;/);
    const label = rule(".viewport .chip-tile .save-state--said .save-state__label");
    assert.match(label, /right: 0;\s+bottom: 0;\s+left: 0;\s+width: auto;\s+max-width: none;/);
});
