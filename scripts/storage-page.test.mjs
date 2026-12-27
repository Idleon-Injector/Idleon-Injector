// Account > Storage on the fake game, whose real commands make every change: the chest's and an inventory's slots, and
// what the pressed one on the right does to it. The bags and the storage chests: scripts/storage-bags.test.mjs.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const map = (stats = {}) => ({ h: { ...stats } });
const fixture = fakeGameData();
const DEFINITIONS = {
    Copper: ["Copper_Ore", "bOre"],
    OakTree: ["Oak_Logs", "bLog"],
    EquipmentRings13: ["Silver_Stopwatch", "aRing"],
    EquipmentNametag10: ["Cake_Nametag", "aNametag"],
    EquipmentNametagReplica10: ["Cake_Nametag", "aNametag"],
    Brimstone1: ["Brimstone_Sword", "aWeapon"],
};
fixture.gga.ItemDefinitionsGET = map({
    ...fixture.gga.ItemDefinitionsGET.h,
    ...Object.fromEntries(
        Object.entries(DEFINITIONS).map(([item, [displayName, typeGen]]) => [item, map({ displayName, typeGen })])
    ),
});
fixture.gga.CustomLists.h.ItemToCraftNAME = [["EquipmentRings13", "Brimstone1"]];
fixture.gga.CustomLists.h.ItemToCraftEXP = [["5"]];
fixture.computed._customBlock_MaxCapacity = { bOre: 100, bLog: 5000 };

const { router, game } = await createFakeApi(fixture);
const { store } = await loadUi(router);
const { gga } = game;
const [ME, OTHER] = gga.GetPlayersUsernames;

// What the page asks a browser for beyond the fake document: nothing is laid out, and no key is pressed page-wide.
const Element = globalThis.document.createElement("div").constructor;
Object.defineProperty(Element.prototype, "dataset", {
    get() {
        return (this.data ??= {});
    },
});
const { get: classListOf } = Object.getOwnPropertyDescriptor(Element.prototype, "classList");
Object.defineProperty(Element.prototype, "classList", {
    get() {
        const list = classListOf.call(this);
        return { ...list, toggle: (name, on) => (on ? list.add(name) : list.remove(name)) };
    },
});
Object.assign(Element.prototype, {
    getClientRects: () => [1],
    closest: () => null,
    // Leaving a field says so to everything around it, as a browser does.
    blur() {
        if (globalThis.document.activeElement !== this) return;
        globalThis.document.activeElement = null;
        this.listeners.blur?.({ target: this });
        for (let at = this; at; at = at.parentNode)
            at.listeners?.focusout?.({ target: this, currentTarget: at, relatedTarget: null });
    },
});
// The page's keys anywhere on the document (Escape).
const onDocument = { keydown: [] };
globalThis.document.addEventListener = (type, listener) => onDocument[type]?.push(listener);
const escape = async () => {
    const event = { key: "Escape", target: globalThis.document.body, preventDefault() {}, stopPropagation() {} };
    onDocument.keydown.forEach((listener) => listener(event));
    await settle();
};
globalThis.requestAnimationFrame = (frame) => setTimeout(frame);
globalThis.window.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.getComputedStyle ??= () => ({ gridTemplateColumns: "1px 1px 1px 1px" });

const { gameContext } = await importRepo("src/cheats/core/globals.js");
gameContext["haxe.ds.StringMap"] = function StringMap() {
    this.h = {};
};
const page = (await importRepo("src/ui/pages/account/storage/storage.js")).default;
const { fetchChanges } = await importRepo("src/ui/services/api.js");
const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
const { lineOf } = await importRepo("src/ui/services/changeWords.js");

const RING = { STR: 12, Upgrade_Slots_Left: 1, UQ1txt: "+%_COINS", UQ1val: 4 };
const CHEST = [["Copper", 7], ["EquipmentRings13", 1, RING], null, ["OakTree", 12500], null]; // prettier-ignore
const holder = (length, open, items) => {
    const at = (i) => (i < open ? items[i] : null);
    return {
        order: Array.from({ length }, (_, i) => (i >= open ? "LockedInvSpace" : (at(i)?.[0] ?? "Blank"))),
        quantity: Array.from({ length }, (_, i) => at(i)?.[1] ?? 0),
        maps: Array.from({ length }, (_, i) => map(at(i)?.[2])),
    };
};
const seed = () => {
    const chest = holder(24, 8, CHEST);
    Object.assign(gga, {
        ChestOrder: chest.order,
        ChestQuantity: chest.quantity,
        ChestMap: chest.maps,
        ChestSlotsOwned: 8,
    });
    const mine = holder(112, 6, [["Copper", 5], ["OakTree", 9]]); // prettier-ignore
    Object.assign(gga, { InventoryOrder: mine.order, ItemQuantity: mine.quantity, ItemMap: mine.maps });
    gga.InventorySlotsOwned = 6;
    gga.LockedSlots = Array.from({ length: 112 }, (_, i) => Number(i === 1));
    gga.UserInfo[0] = ME;
    const theirs = holder(112, 6, [["EquipmentRings13", 1, RING]]);
    Object.assign(gga.PlayerDATABASE.h[OTHER].h, {
        InventoryOrder: theirs.order,
        ItemQuantity: theirs.quantity,
        ItemMap: theirs.maps,
        LockedSlots: Array(112).fill(0),
    });
};

const elements = (node, out = []) => {
    if (node?.nodeType === 1) out.push(node);
    for (const child of node?.childNodes ?? []) elements(child, out);
    return out;
};
const hidden = (node) => {
    for (let at = node; at; at = at.parentNode) if (at.hidden ?? at.attributes?.hidden) return true;
    return false;
};
const text = (node) => {
    if (typeof node !== "object") return String(node);
    if (node.nodeType === 3) return node.data;
    return hidden(node) ? "" : (node.childNodes ?? []).map(text).filter(Boolean).join(" ");
};
const classes = (node) => String(node.attributes.class ?? node.className ?? "").split(" ");
const byClass = (root, name) => elements(root).filter((node) => classes(node).includes(name));
const settle = () => new Promise((resolve) => setTimeout(resolve));
const click = (node) =>
    Promise.resolve(node.listeners.click({ preventDefault() {}, currentTarget: node, target: node })).then(settle);

const open = async () => {
    const root = page.component();
    await until(() => byClass(root, "item-slot").length === 24 + 112, "the slots to load");
    const grids = byClass(root, "item-slots");
    // The pressed slot's side; one side serves every tab.
    const card = () => byClass(root, "storage-slot").find((node) => !hidden(node));
    const at = (index) => ({
        slot: (n) => byClass(grids[index], "item-slot")[n - 1],
        label: (n) => byClass(grids[index], "item-slot")[n - 1].attributes["aria-label"],
        failed: (n) => classes(byClass(grids[index], "item-slot")[n - 1]).includes("is-failed"),
        card,
        words: () => (card() ? text(card()) : ""),
        button: (words) =>
            elements(card()).find(
                (node) => node.nodeName === "button" && !hidden(node) && text(node).startsWith(words)
            ),
    });
    return { root, chest: at(0), bags: at(1) };
};
// The option for an item in the open slot's list, once its name is typed.
const optionOf = async (part, item) => {
    const search = byClass(part.card(), "pick-in-place__search")[0];
    search.listeners.input({ target: { value: DEFINITIONS[item][0].replaceAll("_", " ") } });
    const found = () =>
        byClass(part.card(), "pick-in-place__option").find((node) => node.attributes["data-id"] === item);
    await until(found, `${item} in the item list`);
    return found();
};
const addTo = async (part, slot, item, amount) => {
    await click(part.slot(slot));
    await click(await optionOf(part, item));
    if (amount !== undefined) {
        const input = elements(byClass(part.card(), "storage-new")[0]).find((node) => node.nodeName === "input");
        input.value = String(amount);
        input.listeners.input?.({ target: input });
        input.listeners.change?.({ target: input });
    }
    await click(part.button("Add"));
};
/** Types an amount in the right side's field and stays in it. */
const typeOnly = (part, amount) => {
    const field = byClass(part.card(), "press-field").pop();
    const input = elements(field).find((node) => node.nodeName === "input");
    input.focus();
    input.listeners.focus?.({ target: input });
    input.value = String(amount);
    input.listeners.input?.({ target: input });
    return { field, input };
};
const typeAmount = async (part, amount) => {
    const { field, input } = typeOnly(part, amount);
    const enter = { key: "Enter", target: input, preventDefault() {}, stopPropagation() {} };
    input.listeners.keydown?.(enter);
    field.listeners.keydown?.(enter);
    await settle();
};
const chestIs = (slot) => [gga.ChestOrder[slot - 1], gga.ChestQuantity[slot - 1], gga.ChestMap[slot - 1].h];

seed();
afterEach(seed);

test("the slots show each item with its amount, the player's own locks, and what isn't theirs yet", async () => {
    const { root, chest, bags } = await open();
    assert.equal(chest.label(1), "Copper Ore, 7, slot 1");
    assert.equal(chest.label(3), "Empty, slot 3");
    assert.equal(chest.label(9), "Empty, slot 9, Not yours yet");
    assert.equal(text(chest.slot(4)).includes("12,500"), true);
    assert.equal(bags.label(2), "Oak Logs, 9, slot 2, Locked in the game");
    assert.match(text(root), /3 of 8 slots full/);
});

test("without pictures a slot shows its item's name, not an empty box", async () => {
    const { chest } = await open();
    await until(() => text(chest.slot(1)).includes("Copper Ore"), "the name in the slot");
});

test("Remove takes the item with its stats, and Undo brings back every one of them", async () => {
    const { chest } = await open();
    await click(chest.slot(2));
    assert.match(chest.words(), /Silver Stopwatch.*Slot 2.*One per slot.*Remove/s);
    await click(chest.button("Remove"));
    assert.deepEqual(chestIs(2), ["Blank", 0, {}]);
    assert.equal(chest.label(2), "Empty, slot 2");
    assert.match(chest.words(), /removed.*Undo/s);
    await click(chest.button("Undo"));
    assert.deepEqual(chestIs(2), ["EquipmentRings13", 1, RING]);
    assert.match(chest.words(), /Silver Stopwatch.*Slot 2.*Remove/s);
});

test("a slot left after Remove still offers its Undo when the slot is opened again", async () => {
    const { chest } = await open();
    await click(chest.slot(2));
    await click(chest.button("Remove"));
    await click(chest.slot(1));
    assert.match(chest.words(), /Copper Ore/);
    await click(chest.slot(2));
    assert.match(chest.words(), /Empty slot.*Slot 2.*Silver Stopwatch removed.*Undo/s);
    await click(chest.button("Undo"));
    assert.deepEqual(chestIs(2), ["EquipmentRings13", 1, RING]);
});

test("Undo with its slot taken meanwhile puts the item in the first free one, and shows it there", async () => {
    const { chest } = await open();
    await click(chest.slot(2));
    await click(chest.button("Remove"));
    gga.ChestOrder[1] = "OakTree";
    gga.ChestQuantity[1] = 3;
    await click(chest.button("Undo"));
    assert.deepEqual(chestIs(3), ["EquipmentRings13", 1, RING]);
    assert.deepEqual(chestIs(2).slice(0, 2), ["OakTree", 3]);
    assert.match(chest.words(), /Silver Stopwatch.*Back in slot 3\. Slot 2 was taken\./s);
});

test("an item back in another slot is the Remove undone, with no Undo of its own to lose it by", async () => {
    const { chest } = await open();
    await click(chest.slot(2));
    await click(chest.button("Remove"));
    const { id } = await newest();
    [gga.ChestOrder[1], gga.ChestQuantity[1]] = ["OakTree", 3];
    await click(chest.button("Undo"));
    const { actions } = await fetchChanges();
    assert.equal(actions[0].id, id, "no new line in History");
    assert.ok(actions[0].entries.every(({ undone, undo }) => undone && !undo));
    await assert.rejects(undoAction(id), /already undone/);
    assert.deepEqual(chestIs(3), ["EquipmentRings13", 1, RING]);
    // What was said goes with the item.
    [gga.ChestOrder[2], gga.ChestMap[2]] = ["Blank", map()];
    await click(chest.slot(4));
    await typeAmount(chest, 12000);
    await click(chest.slot(3));
    assert.doesNotMatch(chest.words(), /Back in slot/);
});

test("Undo pressed twice at once, or after its answer failed, never makes a second item", async (t) => {
    const count = () => gga.ChestOrder.filter((item) => item === "EquipmentRings13").length;
    const { chest } = await open();
    const other = await open();
    await click(chest.slot(2));
    await click(chest.button("Remove"));
    await click(other.chest.slot(1));
    await typeAmount(other.chest, 8); // the second window reads the slots again
    await click(other.chest.slot(2));
    [gga.ChestOrder[1], gga.ChestQuantity[1]] = ["OakTree", 3];
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    globalThis.fetch = (url, options) =>
        String(url).includes("/changes/undone") ? Promise.reject(new Error("gone")) : realFetch(url, options);
    await Promise.all([click(chest.button("Undo")), click(other.chest.button("Undo"))]);
    await until(() => count() === 1, "the item back");
    await settle();
    if (chest.button("Undo")) await click(chest.button("Undo"));
    if (other.chest.button("Undo")) await click(other.chest.button("Undo"));
    assert.equal(count(), 1);
});

test("Undo brings the item back also when the slot was used and emptied again in between", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    await click(chest.button("Remove"));
    await click(await optionOf(chest, "OakTree"));
    typeOnly(chest, 4);
    await click(chest.button("Add"));
    assert.deepEqual(chestIs(1), ["OakTree", 4, {}]);
    // The player drags it to another slot in the game.
    [gga.ChestOrder[0], gga.ChestQuantity[0]] = ["Blank", 0];
    [gga.ChestOrder[6], gga.ChestQuantity[6]] = ["OakTree", 4];
    await click(chest.slot(4));
    await click(chest.slot(1));
    await click(chest.button("Undo"));
    assert.deepEqual(chestIs(1), ["Copper", 7, {}]);
    assert.doesNotMatch(chest.words(), /changed since/i);
});

test("Undo beside a slot never puts the item in an account signed into since", async () => {
    const { chest } = await open();
    await click(chest.slot(2));
    await click(chest.button("Remove"));
    const names = [...gga.GetPlayersUsernames];
    gga.GetPlayersUsernames.reverse();
    try {
        await click(chest.button("Undo"));
        assert.equal(gga.ChestOrder.includes("EquipmentRings13"), false);
        assert.match(chest.words(), /It changed in the game\. Look again\./);
    } finally {
        Object.assign(gga.GetPlayersUsernames, names);
    }
});

test("another item in the slot since the page read it: Remove changes nothing, says so and shows it", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    gga.ChestOrder[0] = "EquipmentRings13";
    gga.ChestQuantity[0] = 1;
    gga.ChestMap[0] = map({ STR: 3 });
    await click(chest.button("Remove"));
    assert.deepEqual(chestIs(1), ["EquipmentRings13", 1, { STR: 3 }]);
    assert.match(chest.words(), /Silver Stopwatch.*It changed in the game\. Look again\./s);
    // The next one, on what it shows now, works.
    await click(chest.button("Remove"));
    assert.deepEqual(chestIs(1), ["Blank", 0, {}]);
});

test("the same item with other stats is another item to Remove", async () => {
    const { chest } = await open();
    await click(chest.slot(2));
    gga.ChestMap[1] = map({ ...RING, STR: 13 });
    await click(chest.button("Remove"));
    assert.deepEqual(chestIs(2), ["EquipmentRings13", 1, { ...RING, STR: 13 }]);
    assert.match(chest.words(), /It changed in the game\. Look again\./);
});

test("an amount saves on Enter with its Undo, and only from 1 to what the slot holds", async () => {
    const { bags } = await open();
    await click(bags.slot(1));
    await typeAmount(bags, 40);
    await until(() => gga.ItemQuantity[0] === 40, "the amount to save");
    await until(() => bags.label(1) === "Copper Ore, 40, slot 1", "the slot to show it");
    for (const wrong of ["0", "-3", "abc", "101", "NaN", "Infinity"]) {
        await typeAmount(bags, wrong);
        assert.equal(gga.ItemQuantity[0], 40, `${wrong} was saved`);
    }
    await typeAmount(bags, 100);
    await until(() => gga.ItemQuantity[0] === 100, "the most a slot holds to save");
});

test("an amount typed for an item that moved meanwhile isn't given to the one there now", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    gga.ChestOrder[0] = "OakTree";
    gga.ChestQuantity[0] = 2;
    await typeAmount(chest, 50);
    await until(() => chest.words().includes("It changed in the game. Look again."), "the reason");
    assert.deepEqual(chestIs(1).slice(0, 2), ["OakTree", 2]);
    assert.match(chest.words(), /Oak Logs/);
});

test("an amount isn't saved on a slot the player locked in the game meanwhile", async () => {
    const { bags } = await open();
    await click(bags.slot(1));
    gga.LockedSlots[0] = 1;
    await typeAmount(bags, 50);
    await until(() => bags.label(1).includes("Locked in the game"), "the lock to show");
    assert.equal(gga.ItemQuantity[0], 5);
    assert.match(bags.words(), /Locked in the game\. Unlock it there first\./);
});

test("an item goes in the chosen slot with its amount and stats of its own, none of the old one's", async () => {
    const { chest } = await open();
    await click(chest.slot(2));
    await click(chest.button("Remove"));
    await click(chest.slot(1));
    await addTo(chest, 2, "EquipmentRings13");
    assert.equal(gga.ChestOrder[1], "EquipmentRings13");
    assert.equal(gga.ChestQuantity[1], 1);
    assert.equal(gga.ChestMap[1].h.UQ1val, undefined);
    assert.equal(gga.ChestMap[1].h.Upgrade_Slots_Left, undefined);
    await click(chest.slot(1));
    await addTo(chest, 5, "Copper", 250);
    assert.deepEqual(chestIs(5).slice(0, 2), ["Copper", 250]);
    assert.match(chest.words(), /Copper Ore.*Slot 5.*Remove/s);
});

test("adding refuses no amount and too much, and nothing lands", async () => {
    const { bags } = await open();
    await addTo(bags, 3, "Copper", "x");
    assert.match(bags.words(), /Type an amount, 1 or more\./);
    await click(bags.slot(3)); // closes it
    await addTo(bags, 3, "Copper", 101);
    assert.match(bags.words(), /A slot holds 100 at most\./);
    assert.equal(gga.InventoryOrder[2], "Blank");
});

test("a slot filled by loot while it was pressed isn't overwritten", async () => {
    const { bags } = await open();
    await click(bags.slot(3));
    gga.InventoryOrder[2] = "OakTree";
    gga.ItemQuantity[2] = 8;
    await click(await optionOf(bags, "Copper"));
    await click(bags.button("Add"));
    assert.equal(gga.InventoryOrder[2], "OakTree");
    assert.match(bags.words(), /Oak Logs.*That slot isn't empty any more\./s);
});

test("the item list marks what isn't out and tells two items of one name apart", async () => {
    const { chest } = await open();
    await click(chest.slot(3));
    const notOut = await optionOf(chest, "Brimstone1");
    assert.match(text(notOut), /Not out yet/);
    assert.equal(notOut.attributes.disabled ?? notOut.disabled, true);
    assert.match(text(await optionOf(chest, "EquipmentNametagReplica10")), /EquipmentNametagReplica10/);
    assert.equal(text(await optionOf(chest, "Copper")), "Copper Ore");
});

test("a slot the player locked and one that isn't theirs only say so", async () => {
    const { bags } = await open();
    await click(bags.slot(2));
    assert.match(bags.words(), /Oak Logs.*Locked in the game\. Unlock it there first\./s);
    assert.equal(bags.button("Remove"), undefined);
    await click(bags.slot(50));
    assert.match(bags.words(), /Slot 50.*Not yours yet|Not yours yet.*Slot 50/s);
    assert.equal(bags.button("Add"), undefined);
});

test("another character's inventory: Remove and Undo on the saved lists, never on the one in play", async () => {
    const { root, bags } = await open();
    const theirs = () => gga.PlayerDATABASE.h[OTHER].h;
    const mine = JSON.stringify([gga.InventoryOrder, gga.ItemQuantity, gga.ItemMap]);
    const them = () =>
        byClass(root, "picture-row__item").find(
            (node) => text(byClass(node, "picture-row__name")[0]).replace(/\s/g, "") === OTHER
        );
    await until(them, "the characters");
    await click(them());
    await until(() => bags.label(1).startsWith("Silver Stopwatch"), "the other character's slots");
    await click(bags.slot(1));
    await click(bags.button("Remove"));
    assert.deepEqual([theirs().InventoryOrder[0], theirs().ItemQuantity[0], theirs().ItemMap[0].h], ["Blank", 0, {}]);
    await click(bags.button("Undo"));
    assert.deepEqual(
        [theirs().InventoryOrder[0], theirs().ItemQuantity[0], theirs().ItemMap[0].h],
        ["EquipmentRings13", 1, RING]
    );
    assert.equal(JSON.stringify([gga.InventoryOrder, gga.ItemQuantity, gga.ItemMap]), mine);
});

test("Remove pressed twice at once takes one item, the one it was pressed on", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    const button = chest.button("Remove");
    await Promise.all([click(button), click(button)]);
    assert.deepEqual(chestIs(1), ["Blank", 0, {}]);
    assert.deepEqual(chestIs(2), ["EquipmentRings13", 1, RING]);
    assert.match(chest.words(), /removed.*Undo/s);
});

test("a Remove whose answer is lost but that landed isn't called a failure", async (t) => {
    const { chest } = await open();
    await click(chest.slot(1));
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    globalThis.fetch = async (url, options) => {
        const answer = await realFetch(url, options);
        if (String(url).includes("/write-many")) throw new Error("network");
        return answer;
    };
    await click(chest.button("Remove"));
    assert.match(chest.words(), /Copper Ore removed.*Undo/s);
    assert.deepEqual(chestIs(1), ["Blank", 0, {}]);
});

test("a change that can't be read back says so on the right", async (t) => {
    const { chest } = await open();
    await click(chest.slot(1));
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    let isWritten = false;
    globalThis.fetch = async (url, options) => {
        if (isWritten) throw new Error("network");
        const answer = await realFetch(url, options);
        isWritten = String(url).includes("/write-many");
        return answer;
    };
    await click(chest.button("Remove"));
    assert.match(chest.words(), /Couldn't read it back\. Refresh\./);
});

test("a full holder has no room for Add item", async () => {
    for (let i = 0; i < 8; i++)
        if (gga.ChestOrder[i] === "Blank") [gga.ChestOrder[i], gga.ChestQuantity[i]] = ["OakTree", 1];
    const { root } = await open();
    const add = elements(root).find((node) => node.nodeName === "button" && text(node) === "Add item");
    await until(() => add.attributes["aria-disabled"] === "true", "Add item to switch off");
});

test("Escape closes the pressed slot", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    await escape();
    assert.equal(chest.card(), undefined);
    assert.deepEqual(chestIs(1), ["Copper", 7, {}]);
});

/** The player goes from the amount's field to another slot. */
const leaveFor = async (part, slot) => {
    globalThis.document.activeElement.blur();
    await click(part.slot(slot));
};

test("a typed amount saves as the player goes to another slot, on the one it was typed for", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    typeOnly(chest, 55);
    await leaveFor(chest, 4);
    await until(() => gga.ChestQuantity[0] === 55, "the amount to save");
    assert.equal(gga.ChestQuantity[3], 12500);
    assert.match(chest.words(), /Oak Logs.*Slot 4/s);
    assert.equal(chest.failed(1), false);
});

test("a typed amount that couldn't be saved marks the slot left behind, which says why when it's pressed again", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    typeOnly(chest, 55);
    gga.ChestOrder[0] = "OakTree";
    await leaveFor(chest, 4);
    await until(() => chest.failed(1), "the mark on the slot");
    assert.match(chest.label(1), /^Oak Logs, 7, slot 1, not saved$/);
    assert.equal(gga.ChestQuantity[0], 7);
    await click(chest.slot(1));
    assert.match(chest.words(), /Oak Logs.*It changed in the game\. Look again\./s);
});

test("a typed amount stays with its item when the game sorted the slots meanwhile", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    typeOnly(chest, 55);
    // The game's own Sort: the ore and the logs swap places.
    [gga.ChestOrder[0], gga.ChestOrder[3]] = ["OakTree", "Copper"];
    [gga.ChestQuantity[0], gga.ChestQuantity[3]] = [12500, 7];
    await leaveFor(chest, 5);
    await until(() => chest.failed(1), "the mark on the slot");
    assert.deepEqual([gga.ChestQuantity[0], gga.ChestQuantity[3]], [12500, 7], "nothing was saved anywhere");
});

test("an amount past what fits keeps its reason, and nothing is saved", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    typeOnly(chest, 3e9);
    await leaveFor(chest, 4);
    await until(() => chest.failed(1), "the mark on the slot");
    await click(chest.slot(1));
    assert.match(chest.words(), /Copper Ore.*max 2\.?0*B/s);
    assert.equal(gga.ChestQuantity[0], 7);
});

test("Change item puts another in its place, and Undo brings the first back with its stats", async () => {
    const { chest } = await open();
    await click(chest.slot(2));
    await click(chest.button("Change item"));
    assert.match(chest.words(), /Silver Stopwatch.*Slot 2.*Pick what goes in instead\./s);
    await click(await optionOf(chest, "Copper"));
    typeOnly(chest, 30);
    await click(chest.button("Change"));
    assert.deepEqual(chestIs(2), ["Copper", 30, {}]);
    assert.match(chest.words(), /Copper Ore.*Slot 2.*Was Silver Stopwatch.*Undo/s);
    await click(chest.button("Undo"));
    assert.deepEqual(chestIs(2), ["EquipmentRings13", 1, RING]);
    assert.match(chest.words(), /Silver Stopwatch.*Slot 2/s);
});

test("Change item on a stack starts from its amount, and saves nothing typed before it", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    typeOnly(chest, 55);
    await click(chest.button("Change item"));
    assert.equal(gga.ChestQuantity[0], 7, "what was typed went with it");
    await click(await optionOf(chest, "OakTree"));
    const field = byClass(chest.card(), "press-field").pop();
    assert.equal(elements(field).find((node) => node.nodeName === "input").value, "7");
    await click(chest.button("Another item"));
    assert.ok(await optionOf(chest, "Copper"), "the list stands open again");
    await click(byClass(chest.card(), "pick-in-place__close").pop());
    assert.match(chest.words(), /Copper Ore.*Slot 1.*Remove/s);
    assert.deepEqual(chestIs(1), ["Copper", 7, {}]);
});

test("Change item on a slot that holds something else by then changes nothing and says so", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    await click(chest.button("Change item"));
    await click(await optionOf(chest, "OakTree"));
    [gga.ChestOrder[0], gga.ChestQuantity[0]] = ["EquipmentRings13", 1];
    await click(chest.button("Change"));
    assert.deepEqual(chestIs(1).slice(0, 2), ["EquipmentRings13", 1]);
    assert.match(chest.words(), /Silver Stopwatch.*It changed in the game\. Look again\./s);
});

test("Remove with an amount still typed takes the item and says nothing else", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    typeOnly(chest, 55);
    await click(chest.button("Remove"));
    globalThis.document.activeElement?.blur();
    await settle();
    assert.deepEqual(chestIs(1), ["Blank", 0, {}]);
    assert.match(chest.words(), /Slot 1.*Copper Ore removed.*Undo/s);
    await click(chest.button("Undo"));
    assert.deepEqual(chestIs(1), ["Copper", 7, {}]);
});

test("every removed item keeps its own Undo, whatever is removed after it", async () => {
    const { chest, bags } = await open();
    await click(chest.slot(2));
    await click(chest.button("Remove"));
    await click(chest.slot(1));
    await click(chest.button("Remove"));
    await click(bags.slot(1));
    await click(bags.button("Remove"));
    await click(chest.slot(2));
    assert.match(chest.words(), /Silver Stopwatch removed.*Undo/s);
    await click(chest.button("Undo"));
    assert.deepEqual(chestIs(2), ["EquipmentRings13", 1, RING]);
    assert.deepEqual([gga.ChestOrder[0], gga.InventoryOrder[0]], ["Blank", "Blank"], "nothing else came back");
});

test("an Undo for what the game no longer has says so and offers nothing more", async () => {
    const { chest } = await open();
    await click(chest.slot(4));
    await click(chest.button("Remove"));
    // Put back elsewhere (History in another window).
    await undoAction((await newest()).id);
    assert.equal(gga.ChestOrder[3], "OakTree");
    const was = JSON.stringify(gga.ChestOrder);
    await click(chest.button("Undo"));
    assert.match(chest.words(), /Oak Logs.*Slot 4.*Already undone\./s);
    assert.equal(Boolean(chest.button("Undo")), false);
    assert.equal(JSON.stringify(gga.ChestOrder), was, "no copy in a free slot");
});

const newest = async () => (await fetchChanges()).actions[0];
const lineOfNewest = async () => lineOf(await newest(), { cheats: [] });

test("Add, Change item and Remove each stand in History as what the slot held and holds", async () => {
    const { chest, bags } = await open();
    await addTo(chest, 3, "Copper", 250);
    const added = await lineOfNewest();
    assert.deepEqual(
        [added.title, added.change, added.values.length],
        ["Chest slot 3", { before: "Empty", after: "250 Copper Ore" }, 1]
    );
    await click(chest.slot(2));
    await click(chest.button("Change item"));
    await click(await optionOf(chest, "OakTree"));
    typeOnly(chest, 9);
    await click(chest.button("Change"));
    assert.deepEqual((await lineOfNewest()).change, { before: "Silver Stopwatch", after: "9 Oak Logs" });
    await click(bags.slot(1));
    await click(bags.button("Remove"));
    const removed = await lineOfNewest();
    assert.deepEqual([removed.title, removed.change], ["Inventory slot 1", { before: "5 Copper Ore", after: "Empty" }]);
    assert.equal(removed.values[0].who, ME);
});

test("History's Undo puts an item back with its amount and stats, and the slot offers none any more", async () => {
    // A slot no test before this one changed: the log keeps theirs.
    [gga.ChestOrder[5], gga.ChestQuantity[5], gga.ChestMap[5]] = ["EquipmentRings13", 1, map(RING)];
    const { chest } = await open();
    await click(chest.slot(6));
    await click(chest.button("Remove"));
    await undoAction((await newest()).id);
    assert.deepEqual(chestIs(6), ["EquipmentRings13", 1, RING]);
    assert.equal(
        (await newest()).entries.every(({ undone }) => undone),
        true
    );
    const again = await open();
    await click(again.chest.slot(6));
    assert.doesNotMatch(again.chest.words(), /removed|Was/);
});

test("the game numbers its maps as it plays: Undo still knows them, and puts back a map of the game's own kind", async () => {
    const StringMap = gameContext["haxe.ds.StringMap"];
    const numbered = Object.assign(new StringMap(), { h: { ...RING }, __id__: 18519 });
    [gga.ChestOrder[6], gga.ChestQuantity[6], gga.ChestMap[6]] = ["EquipmentRings13", 1, numbered];
    const { chest } = await open();
    await click(chest.slot(7));
    await click(chest.button("Remove"));
    assert.ok(gga.ChestMap[6] instanceof StringMap);
    gga.ChestMap[6].__id__ = 20001;
    await undoAction((await newest()).id);
    assert.deepEqual(chestIs(7), ["EquipmentRings13", 1, RING]);
    assert.ok(gga.ChestMap[6] instanceof StringMap);
});

test("a slot changed twice goes back step by step, never the older change over the newer one", async () => {
    const { chest } = await open();
    const swapTo = async (item, amount) => {
        await click(chest.button("Change item"));
        await click(await optionOf(chest, item));
        typeOnly(chest, amount);
        await click(chest.button("Change"));
        return (await newest()).id;
    };
    await click(chest.slot(2));
    const first = await swapTo("Copper", 30);
    const second = await swapTo("OakTree", 40);
    await assert.rejects(undoAction(first), /changed since/);
    assert.deepEqual(chestIs(2), ["OakTree", 40, {}], "a refused Undo changes nothing");
    await undoAction(second);
    assert.deepEqual(chestIs(2), ["Copper", 30, {}]);
    await undoAction(first);
    assert.deepEqual(chestIs(2), ["EquipmentRings13", 1, RING]);
});

test("History's Undo refuses, and says so, once the slot holds something else", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    await click(chest.button("Remove"));
    const { id } = await newest();
    [gga.ChestOrder[0], gga.ChestQuantity[0]] = ["OakTree", 3];
    await assert.rejects(undoAction(id), /changed since/);
    assert.deepEqual(chestIs(1), ["OakTree", 3, {}]);
    assert.equal(
        (await newest()).entries.some(({ undone }) => undone),
        false,
        "still not undone"
    );
});

test("another account never gets what was removed on the one before it", async () => {
    const { chest } = await open();
    await click(chest.slot(1));
    await click(chest.button("Remove"));
    const { id } = await newest();
    const names = [...gga.GetPlayersUsernames];
    // An account is told by its first character.
    gga.GetPlayersUsernames.reverse();
    try {
        await assert.rejects(undoAction(id), /changed since/);
        const theirs = await open();
        await click(theirs.chest.slot(1));
        assert.doesNotMatch(theirs.chest.words(), /removed/);
    } finally {
        Object.assign(gga.GetPlayersUsernames, names);
    }
    assert.equal(gga.ChestOrder[0], "Blank");
});

test("an amount to add takes 1.5k as 1,500, and Enter twice adds once", async () => {
    const { chest } = await open();
    await click(chest.slot(3));
    await click(await optionOf(chest, "Copper"));
    const { field, input } = typeOnly(chest, "1.5k");
    const enter = { key: "Enter", target: { tagName: "INPUT" }, preventDefault() {} };
    field.listeners.keydown(enter);
    field.listeners.keydown(enter);
    assert.equal(input.value, "1.5k");
    await until(() => gga.ChestOrder[2] === "Copper", "the item in its slot");
    await settle();
    assert.deepEqual(chestIs(3), ["Copper", 1500, {}]);
    assert.doesNotMatch(chest.words(), /changed|didn't/);
});

test("the pressed slot stays when its own change takes it out of the search", async (t) => {
    const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
    t.after(() => (searchHits.val = null));
    const { chest } = await open();
    searchHits.val = new Set([chest.slot(2)]);
    await click(chest.slot(2));
    await click(chest.button("Remove"));
    searchHits.val = new Set();
    await settle();
    await settle();
    assert.match(chest.words(), /removed.*Undo/s);
});

test("shown again, the page reads the slots as they are by then", async () => {
    const { VIEWS } = await importRepo("src/ui/state/constants.js");
    const { startChangeLog } = await importRepo("src/ui/services/changeLog.js");
    const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
    store.app.activeTab = VIEWS.PAGES.id;
    startChangeLog(store.app, globalThis.document.createElement("div"));
    const { chest } = await open();
    let seen = "";
    van.derive(() => (seen = store.app.activeTab));
    for (const view of [VIEWS.HISTORY.id, VIEWS.PAGES.id]) {
        gga.ChestQuantity[0] = 71;
        store.app.activeTab = view;
        await until(() => seen === view, `the menu to show ${view}`);
    }
    await until(() => chest.label(1) === "Copper Ore, 71, slot 1", "the new amount");
});

test("an amount's Undo the game refuses says why", async () => {
    const { chest } = await open();
    const amountUndo = () => byClass(chest.card(), "save-state__undo").find((node) => !hidden(node));
    await click(chest.slot(1));
    await typeAmount(chest, 40);
    await until(() => amountUndo(), "the amount's Undo");
    gga.ChestQuantity[0] = 41;
    await click(amountUndo());
    await until(() => /41/.test(chest.words()), "why it couldn't be undone");
    assert.equal(gga.ChestQuantity[0], 41);
});

test("a stack past the limit goes down when asked, and + leaves it as it is", async () => {
    gga.ItemQuantity[0] = 150;
    const { bags } = await open();
    await click(bags.slot(1));
    const field = byClass(bags.card(), "press-field")[0];
    const input = elements(field).find((node) => node.nodeName === "input");
    const press = async (sign) => {
        await click(byClass(field, "number-input-btn")[sign === "+" ? 1 : 0]);
        // The field saves on the same click once the button changed its amount.
        field.listeners.click({ target: { closest: () => field, getAttribute: () => null } });
        await settle();
    };
    await press("+");
    assert.deepEqual([gga.ItemQuantity[0], input.value], [150, "150"]);
    await typeAmount(bags, 160);
    assert.match(bags.words(), /max 150/);
    await typeAmount(bags, 120);
    await until(() => gga.ItemQuantity[0] === 120, "the smaller amount");
});

test("the same item landing in the slot first isn't the one added", async () => {
    const { chest } = await open();
    await click(chest.slot(3));
    await click(await optionOf(chest, "Copper"));
    typeOnly(chest, 5);
    [gga.ChestOrder[2], gga.ChestQuantity[2]] = ["Copper", 8];
    await click(chest.button("Add"));
    assert.match(chest.words(), /Copper Ore.*That slot isn't empty any more\./s);
    assert.equal(gga.ChestQuantity[2], 8);
});
