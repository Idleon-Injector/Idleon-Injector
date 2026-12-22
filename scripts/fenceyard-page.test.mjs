// World 4 › Breeding › Fenceyard on the fake game: every change writes a slot as one, a move swaps two places in one go
// or changes nothing, so no mob is ever lost or doubled.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 0);
const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
const { fetchChanges } = await importRepo("src/ui/services/api.js");
const gga = game.gga;

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const value = (attr) => (typeof attr === "function" ? attr() : attr) ?? "";
const byClass = (root, name) =>
    elements(root).filter((node) => String(value(node.attributes?.class)).split(" ").includes(name));
const click = (node) =>
    node.listeners.click({
        detail: 1,
        preventDefault() {},
        stopPropagation() {},
        clientX: 0,
        clientY: 0,
        target: node,
    });
const hidden = (node) => Boolean(value(node.attributes.hidden));

const copy = (list) => JSON.parse(JSON.stringify(list));
const START = { yard: copy(gga.Pets), stored: copy(gga.PetsStored) };
const mobs = () =>
    [...gga.Pets, ...gga.PetsStored]
        .filter(([id]) => String(id) !== "none")
        .map(String)
        .sort();

beforeEach(() => {
    gga.Pets.splice(0, gga.Pets.length, ...copy(START.yard));
    gga.PetsStored.splice(0, gga.PetsStored.length, ...copy(START.stored));
});

const openYard = async () => {
    const root = (await importRepo("src/ui/pages/world-4/breeding/4-fenceyard.js")).default.component();
    await until(() => byClass(root, "is-filled").length > 0, "the yard to load");
    const slots = byClass(root, "yard-slot");
    return {
        root,
        slots,
        // Opens slot `n` and gives its row, buttons and words.
        open: async (n) => {
            click(slots[n]);
            const square = () => byClass(root, "board-editor__square").find((node) => !hidden(node));
            await until(square, "the slot's row");
            const at = square();
            return {
                at,
                says: () => text(at),
                pick: async (row, label) => {
                    const option = () =>
                        byClass(byClass(at, "account-row")[row], "pick-in-place__option").find((node) =>
                            text(node).startsWith(label)
                        );
                    if (!option()) click(byClass(at, "row-opener")[row]);
                    await until(option, `${label} in the list`);
                    click(option());
                },
                power: () => {
                    const input = elements(at)
                        .filter((node) => node.nodeName === "input")
                        .at(-1);
                    const row = byClass(at, "account-row").at(-1);
                    // The page's own listeners stand on the box around the row, before the row's.
                    const fire = (type, event) => {
                        const e = { type, target: input, preventDefault() {}, stopPropagation() {}, ...event };
                        for (const node of [row.parentNode, input, row]) node.listeners?.[type]?.(e);
                    };
                    return {
                        type: (value) => {
                            fire("focusin", {});
                            input.value = value;
                            fire("input", {});
                        },
                        enter: () => fire("keydown", { key: "Enter" }),
                        leave: () => fire("focusout", { relatedTarget: null }),
                    };
                },
                store: () => elements(at).find((node) => node.nodeName === "button" && /torage/.test(text(node))),
            };
        },
    };
};

test("it shows the open slots, the mobs in them and how much of the storage is used", async () => {
    const { root, slots } = await openYard();
    assert.equal(slots.filter((node) => !hidden(node)).length, 8);
    assert.match(text(root), /3 of 8 slots used · 2 of 36 in storage/);
    assert.match(value(slots[1].attributes["aria-label"]), /^Slot 2: Frog, Shiny, power 340$/);
    assert.equal(value(slots[4].attributes["aria-label"]), "Slot 5: Empty");
});

test("a mob in a slot the game has closed still shows, and can be changed", async () => {
    gga.Pets[12] = ["mushG", 5, 1, 60];
    const { slots } = await openYard();
    assert.equal(hidden(slots[12]), false);
    assert.equal(hidden(slots[13]), true);
    assert.equal(Boolean(value(slots[10].attributes.disabled)), true, "an empty closed slot can't be used");
    const slot = await (await openYard()).open(12);
    assert.match(slot.says(), /This slot isn't open in the game/);
});

test("picking a gene writes the whole slot; Shiny gets one of the game's colours, any other none", async () => {
    const slot = await (await openYard()).open(0);
    await slot.pick(1, "Shiny");
    await until(() => gga.Pets[0][1] === 5, "Shiny in the game");
    assert.ok([60, 120, 180, 240, 300].includes(gga.Pets[0][3]));
    await until(() => /Shiny/.test(slot.says()), "the row to say it");
    await slot.pick(1, "Breeder");
    await until(() => gga.Pets[0][1] === 4, "Breeder in the game");
    assert.deepEqual([...gga.Pets[0]], ["mushG", 4, 12, 0]);
    assert.doesNotMatch(slot.says(), /GeneName/);
});

test("moving to storage takes the first free place, and back again; nothing is lost or doubled", async () => {
    const before = mobs();
    const slot = await (await openYard()).open(0);
    click(slot.store());
    await until(() => gga.Pets[0][0] === "none", "the slot to empty");
    assert.deepEqual([...gga.PetsStored[0]], ["mushG", 4, 12, 0]);
    assert.deepEqual(mobs(), before);
    await slot.pick(0, "Squirrel");
    await until(() => gga.Pets[0][0] === "Pet0", "the mob from storage");
    assert.deepEqual([...gga.PetsStored[1]], ["none", 0, 0, 0]);
    assert.deepEqual(mobs(), before);
});

test("leaving the mob row's search field doesn't do its last pick again", async () => {
    const slot = await (await openYard()).open(0);
    await slot.pick(0, "Squirrel");
    await until(() => gga.Pets[0][0] === "Pet0", "the swap");
    click(slot.store());
    await until(() => gga.Pets[0][0] === "none", "the slot to empty");
    const before = mobs();
    for (const node of elements(slot.at)) node.listeners?.focusout?.({ target: node, relatedTarget: null });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(mobs(), before);
    assert.equal(gga.Pets[0][0], "none");
});

test("a move writes neither place when the game changed one, says so, and works on the next try", async () => {
    const slot = await (await openYard()).open(0);
    gga.PetsStored[0] = ["beanG", 4, 5, 0];
    const before = mobs();
    click(slot.store());
    await until(() => /The yard changed/.test(slot.says()), "the reason");
    assert.deepEqual(mobs(), before);
    assert.equal(gga.Pets[0][0], "mushG");
    click(slot.store());
    await until(() => gga.Pets[0][0] === "none", "the move to the next free place");
    assert.deepEqual([...gga.PetsStored[3]], ["mushG", 4, 12, 0]);
    assert.deepEqual(mobs(), before);
});

test("two moves asked for at once each take their own free place", async () => {
    const yard = await openYard();
    const before = mobs();
    const first = await yard.open(0);
    click(first.store());
    const second = await yard.open(1);
    click(second.store());
    await until(() => gga.Pets[0][0] === "none" && gga.Pets[1][0] === "none", "both slots to empty");
    assert.deepEqual(mobs(), before);
});

test("a gene picked while its mob is on its way to storage writes nothing into the empty slot", async () => {
    const slot = await (await openYard()).open(0);
    click(slot.store());
    await slot.pick(1, "Shiny");
    await until(() => gga.Pets[0][0] === "none", "the slot to empty");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual([...gga.Pets[0]], ["none", 0, 0, 0]);
    assert.deepEqual([...gga.PetsStored[0]], ["mushG", 4, 12, 0]);
});

test("a gene picked behind a swap doesn't land on the mob that came in", async () => {
    const slot = await (await openYard()).open(0);
    await slot.pick(0, "Squirrel");
    await slot.pick(1, "Shiny");
    await until(() => /The yard changed/.test(slot.says()), "the gene to be refused");
    assert.deepEqual([...gga.Pets[0]], ["Pet0", 4, 33, 0]);
    assert.deepEqual([...gga.PetsStored[1]], ["mushG", 4, 12, 0]);
});

test("a gene and then a power on the same mob both save", async () => {
    const slot = await (await openYard()).open(0);
    const power = slot.power();
    await slot.pick(1, "Shiny");
    power.type("500");
    power.enter();
    await until(() => gga.Pets[0][2] === 500, "the power");
    assert.deepEqual([...gga.Pets[0]].slice(0, 3), ["mushG", 5, 500]);
});

test("a power refused because another mob came isn't saved onto it as the player leaves the field", async () => {
    const slot = await (await openYard()).open(0);
    const power = slot.power();
    gga.Pets[0] = ["beanG", 4, 77, 0];
    power.type("500");
    power.enter();
    await until(() => /The yard changed/.test(slot.says()), "the reason");
    power.leave();
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual([...gga.Pets[0]], ["beanG", 4, 77, 0]);
    power.enter();
    await until(() => gga.Pets[0][2] === 500, "Enter once more, for the mob now shown");
});

test("a closed slot that was emptied takes no new mob", async () => {
    gga.Pets[12] = ["mushG", 5, 1, 60];
    const slot = await (await openYard()).open(12);
    click(slot.store());
    await until(() => gga.Pets[12][0] === "none", "the slot to empty");
    await until(() => /EmptyThis slot isn't open in the game/.test(slot.says()), "the words");
    assert.doesNotMatch(slot.says(), /still works/);
    assert.equal(byClass(slot.at, "pick-in-place__option").length > 0 && /New, World/.test(slot.says()), false);
});

test("a full storage says so and takes nothing", async () => {
    for (let i = 0; i < 36; i++) gga.PetsStored[i] = ["beanG", 4, 1, 0];
    const slot = await (await openYard()).open(0);
    assert.equal(text(slot.store()).trim(), "Storage is full");
    assert.ok(value(slot.store().attributes.disabled) || value(slot.store().attributes["aria-disabled"]) === "true");
    assert.equal(gga.PetsStored[36][0], "none", "places the game hasn't opened stay empty");
});

test("an empty slot takes a new mob, a Breeder of power 1", async () => {
    const slot = await (await openYard()).open(5);
    await slot.pick(0, "Bored Bean");
    await until(() => gga.Pets[5][0] === "beanG", "the new mob");
    assert.deepEqual([...gga.Pets[5]], ["beanG", 4, 1, 0]);
});

test("undoing a move puts both back, or neither once one of them changed", async () => {
    const slot = await (await openYard()).open(0);
    click(slot.store());
    await until(() => gga.Pets[0][0] === "none", "the move");
    const newest = async () => (await fetchChanges()).actions[0];
    await until(async () => (await newest())?.entries.length === 2, "the log");
    const { id } = await newest();
    const kept = copy(gga.PetsStored[0]);
    gga.PetsStored[0] = ["frogG", 4, 9, 0];
    const before = mobs();
    await assert.rejects(undoAction(id));
    assert.deepEqual(mobs(), before);
    gga.PetsStored[0] = kept;
    await undoAction(id);
    assert.deepEqual([...gga.Pets[0]], ["mushG", 4, 12, 0]);
    assert.equal(gga.PetsStored[0][0], "none");
});
