// What History says of a saved value: its thing, its picture, and what it was and is in words, never the save's own path,
// code or -1.
import assert from "node:assert/strict";
import { test } from "node:test";
import { holdsControls, importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store } = await loadUi(router);

const { labelWith, lineOf, listsFor, optionAt, saysOf, tellPath, turnOf, wordsOf } = await importRepo(
    "src/ui/services/changeWords.js"
);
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

test("a pick out of a list goes by the option's name, without its quiet line, clicked or typed key by key", async () => {
    holdsControls();
    const { PickInPlace } = await importRepo("src/ui/components/views/account/components/PickInPlace.js");
    const { labelOf } = await importRepo("src/ui/services/changeLog.js");
    const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
    const picked = van.state("lava");
    const { panel } = PickInPlace({
        name: "Bored Bean skull",
        opener: "Lava",
        options: () => [
            { id: "gold", label: "Gold", note: "100K" },
            { id: "lava", label: "Lava", note: "100M" },
            { id: "eclipse", label: "Eclipse", note: "1B" },
        ],
        picked: () => picked.val,
        onPick: (id) => (picked.val = id),
        search: true,
    });
    van.tags.div(panel); // on its page
    const option = (id) => panel.querySelector(`[data-id="${id}"]`);
    assert.deepEqual(turnOf(option("eclipse")), ["Lava", "Eclipse"]);
    assert.equal(turnOf(option("lava")), null, "the picked one again turns nothing");
    assert.equal(optionAt(option("eclipse")).name, "Eclipse");
    assert.equal(labelOf(option("eclipse")), "Bored Bean skull");

    const field = panel.querySelector(".pick-in-place__search");
    for (const typed of ["e", "ec", "ecl"]) {
        field.value = typed;
        field.listeners.input({ target: field });
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(optionAt(field).name, "Eclipse", "Enter in the search picks the first match");
});

const logged = (label, entries) => ({
    label,
    page: "Death Note",
    entries: entries.map((entry) => ({ hasBefore: true, character: null, slot: entry.path, ...entry })),
});

test("a pick on many says from what to what once, and each character's own values under it", () => {
    const says = (before, after) =>
        saysOf(
            "KillsLeft2Advance[3][0]",
            { before, after },
            { name: "Bored Bean", picture: "mob:beanG", word: (left) => String(1000 - left) }
        );
    const entry = (character, before, after, path = "") => ({
        path: `${path}KillsLeft2Advance[3][0]`,
        slot: "KillsLeft2Advance[3][0]",
        character,
        before,
        after,
        says: says(before, after),
    });
    const label = labelWith("Bored Bean", ["Lava", "Eclipse"]);
    const line = lineOf(
        logged(label, [
            entry("Lumi_Main", 1000, -1000),
            entry("Lumi_Main", 1000, -1000, "PlayerDATABASE.h[Lumi_Main].h."),
            entry("Lumi_Alt", 400, -1000),
        ]),
        lists
    );
    assert.equal(line.title, "Bored Bean");
    assert.equal(line.picture, "mob:beanG");
    assert.deepEqual(line.change, { before: "Lava", after: "Eclipse" });
    assert.deepEqual(
        line.values.map(({ name, before, after }) => [name, before, after]),
        [
            ["Lumi_Main", "0", "2000"],
            ["Lumi_Alt", "600", "2000"],
        ],
        "a character's two copies are one, and no counter below 0 shows"
    );
});

test("a value that only goes along isn't listed, and one that was the same already isn't either", () => {
    const beside = saysOf("OptionsListAccount[671]", { before: 2, after: 0 }, { beside: true });
    const line = lineOf(
        logged("Celestial Skulls", [
            { path: "OptionsListAccount[670]", before: 3, after: 12, says: { name: "Celestial Skulls" } },
            { path: "OptionsListAccount[671]", before: 2, after: 0, says: beside },
            { path: "OptionsListAccount[672]", before: 5, after: 5 },
        ]),
        lists
    );
    assert.equal(line.several, false);
    assert.deepEqual(line.change, { before: "3", after: "12" });
});

test("a press on many says which and what they have now; one from an older version still says something", () => {
    const stamp = (n, before, after) => ({ path: `StampLevel[0][${n}]`, before, after, says: { name: `Stamp ${n}` } });
    const all = lineOf(logged("Set all to", [stamp(1, 1, 50), stamp(2, 5, 50), stamp(3, 7, 50)]), lists);
    assert.deepEqual(all.change, { things: "Stamp 1, Stamp 2 and Stamp 3", after: "50" });
    const some = [stamp(1, 1, 50), stamp(2, 5, 50), { path: "SomeNewKey[1]", before: 1, after: 50 }];
    assert.equal(lineOf(logged("Set all", some), lists).change.things, "Stamp 1, Stamp 2 and 1 more");
    const flip = { path: "Territory[0]", before: 3, after: 26, says: { name: "Territories unlocked" } };
    assert.equal(
        lineOf(logged(labelWith("Seabed · Unlocked", ["Off", "On"]), [flip]), lists).title,
        "Seabed · Unlocked"
    );
    const old = lineOf(
        logged("All to: Eclipse1B", [
            { path: "SomeNewKey[1]", before: 1, after: 2 },
            { path: "SomeNewKey[2]", before: 1, after: 3 },
        ]),
        lists
    );
    assert.deepEqual([old.title, old.change.things], ["All to: Eclipse1B", "2 changes"]);
});

test("numbers are in full up to 100,000 and short from there, unless both would read the same", () => {
    assert.deepEqual([words("Gems", 99999, 1.5e9).before, words("Gems", 99999, 1.5e9).after], ["99,999", "1.5B"]);
    const { before, after } = words("Gems", 1500000001, 1500000002);
    assert.deepEqual([before, after], ["1,500,000,001", "1,500,000,002"]);
});
