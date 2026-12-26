// What History says of a saved value: its thing, its picture, and what it was and is in words, never the save's own path,
// code or -1.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store } = await loadUi(router);

const { listsFor, saysOf, tellPath, wordsOf } = await importRepo("src/ui/services/changeWords.js");
const { labelOf } = await importRepo("src/ui/services/changeLog.js");
const { keysText, placeName } = await importRepo("src/ui/components/views/saveKeyNames.js");

const cheats = [
    { value: "drop GoldBar", message: "Gold Bar" },
    { value: "drop StampA2", message: "Heart Stamp" },
    { value: "drop EquipmentStatues3", message: "Speed Statue" },
    { value: "spawn mushG", message: "Green Mushroom" },
];
const lists = {
    cheats,
    ChipDesc: [["Grounded_Nanochip"], ["Grounded_Motherboard"], ["Poker_Chip"]],
    PrayerInfo: [["Big_Brain_Time"], ["Skilled_Dimwit"]],
};
const words = (path, before, after, more = {}) => wordsOf({ path, before, hasBefore: true, after, ...more }, lists);

test("a chip slot says the slot, the chip that went in and the chip's picture", () => {
    assert.deepEqual(listsFor([{ path: "Lab[4][1]" }, { path: "Gems" }]), ["ChipDesc"]);
    assert.deepEqual(words("Lab[4][1]", -1, 2), {
        name: "Chip slot 2",
        picture: "chip:2",
        before: "Empty",
        after: "Poker Chip",
    });
    assert.equal(words("Lab[4][1]", 2, -1).picture, "chip:2", "an emptied slot shows what was in it");
    assert.equal(wordsOf({ path: "Lab[4][1]", before: -1, hasBefore: true, after: 2 }, { cheats }).after, "Chip 3");
});

test("prayers, stamps, statues, cards, mobs and items go by the game's names", () => {
    assert.equal(words("PrayersActive[0]", -1, 1).after, "Skilled Dimwit");
    assert.equal(words("StampLevel[0][1]", 8, 1250).name, "Heart Stamp");
    assert.equal(words("StampLevel[0][1]", 8, 1250).after, (1250).toLocaleString("en-US"));
    assert.equal(words("StatueLevels[2][0]", 1, 2).name, "Speed Statue");
    assert.deepEqual(words("Cards[0].h.mushG", 1, 2), {
        name: "Green Mushroom",
        picture: "mob:mushG",
        before: "1",
        after: "2",
    });
    assert.equal(words("Pets[3]", ["none"], ["mushG", 5]).after, "Green Mushroom");
    assert.deepEqual(words("ChestOrder[4]", "Blank", "GoldBar"), {
        name: "",
        picture: "item:GoldBar",
        before: "Empty",
        after: "Gold Bar",
    });
});

test("what a page told and what its switch said go with the value", () => {
    tellPath("Research[2][3]", { name: "Bucketlyte", picture: "observation:3" });
    const says = saysOf("Research[2][3]", { turn: ["Off", "On"], before: 0, after: 1 });
    assert.deepEqual(says, {
        name: "Bucketlyte",
        picture: "observation:3",
        words: [
            [0, "Off"],
            [1, "On"],
        ],
    });
    assert.deepEqual(words("Research[2][3]", 0, 1, { says }), {
        name: "Bucketlyte",
        picture: "observation:3",
        before: "Off",
        after: "On",
    });
    assert.equal(saysOf("Gems", { before: 1, after: 2 }), undefined, "a plain number needs no words");
});

test("a value nobody has words for says that it changed, never its path or code", () => {
    for (const [before, after] of [
        [{ h: { a: 1 } }, { h: {} }],
        ["_a4b2", "_9"],
        ["CogA12", "CogB7"],
        [-1, { x: 1 }],
    ]) {
        const said = words("SomeNewKey[3].h.x", before, after);
        assert.doesNotMatch(JSON.stringify(said), /_a4b2|_9|CogA|SomeNewKey|-1/);
        assert.equal(said.after, null);
    }
    assert.doesNotMatch(placeName("SomeNewKey[3].h.x"), /[[\].]/);
    assert.doesNotMatch(placeName("OptionsListAccount[254]"), /OptionsList|[[\]]/);
});

test("a backup's line names what changed in plain words, the small things only when nothing else did", () => {
    assert.equal(keysText(["Cards"]), "Cards");
    assert.equal(keysText(["Cards", "StampLevel", "Lab", "Refinery"]), "Cards, Stamps and 2 more");
    assert.equal(keysText(["KillsLeft2Advance"]), "Kills to open the next map");
    assert.equal(keysText(["OptionsListAccount", "KillsLeft2Advance"]), "Kills to open the next map");
});

test("a number left for a switch keeps its own words: Off and On are the switch's", async () => {
    const { startChangeLog } = await importRepo("src/ui/services/changeLog.js");
    const { useAutoSave } = await importRepo("src/ui/components/views/account/autoSave.js");
    const { writeVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
    const root = globalThis.document.createElement("div");
    startChangeLog(store.app, root);
    const toggle = {
        closest: (selector) => (selector.includes(".toggle-switch") ? toggle : null),
        getAttribute: () => null,
        querySelector: (selector) => (selector === "input" ? { checked: false } : null),
    };
    const field = { nodeName: "INPUT", closest: () => null };
    const row = useAutoSave({ prepare: () => ({ write: () => writeVerified("OptionsListAccount[2]", 700) }) });
    const sent = [];
    const { fetch } = globalThis;
    globalThis.fetch = (url, options) => {
        const { change } = JSON.parse(options?.body ?? "{}");
        if (change) sent.push(...change.entries);
        return fetch(url, options);
    };
    // Pressing the switch leaves the field, which saves under that press.
    root.listeners.pointerdown({ target: toggle });
    try {
        await row.save(field);
        await row.run(() => writeVerified("OptionsListAccount[3]", 1), "switch");
    } finally {
        globalThis.fetch = fetch;
    }
    const saysAt = (path) => sent.find((entry) => entry.path === path).says;
    assert.equal(saysAt("OptionsListAccount[2]"), undefined);
    assert.deepEqual(
        saysAt("OptionsListAccount[3]").words.map(([, word]) => word),
        ["Off", "On"]
    );
});

test("a page that counts the other way round says its values itself", () => {
    const path = "KillsLeft2Advance[3][0]";
    tellPath(path, { name: "Frog · Fiona", words: (left) => `${1000 - left} kills` });
    const says = saysOf(path, { before: -250.4, after: 400 });
    assert.deepEqual(says.words, [
        [-250.4, "1250.4 kills"],
        [400, "600 kills"],
    ]);
    assert.equal(words(path, -250.4, 400, { says }).after, "600 kills");
});

test("a picked option is called by its picker and its name, without its note", () => {
    const option = {
        classList: { contains: () => false },
        getAttribute: () => null,
        querySelector: (selector) =>
            selector.includes(".pick-in-place__option-label") ? { textContent: "Trasher" } : null,
        textContent: "Trasher+25 daily spice claims",
        closest: (selector) =>
            selector === "button"
                ? option
                : selector === ".pick-in-place__list"
                  ? { getAttribute: () => "Slot 1 gene" }
                  : null,
    };
    assert.equal(labelOf(option), "Slot 1 gene: Trasher");
});
