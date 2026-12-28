// Automation › Masterclasses on the fake game, one tab per masterclass. The Grimoire tab (first): what each bone type
// owns beside the title, a line per bone type while the automation runs (what it is doing), the saving %, and every
// upgrade with its level, next cost, a stop-at, "Save for it" and a switch. A change saves
// cheatConfig.automation.grimoire (a plain list) or grimoireSaving; the page reads the game again after every save. The other tabs work the same way with their own
// currencies; the Compass marks the upgrades it doesn't show yet, and the Royal Armory adds its statues.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, sent, fileSent, status, until } = kit;
const { readComputed } = await importRepo("src/ui/services/api.js");
const game = await readComputed("automation", "grimoire");
const page = (await importRepo("src/ui/pages/automation/masterclasses/masterclasses.js")).default.component();
// The game's name before its marks ("Knockout!_(#)_製"), as its tile shows it.
const cleanUpgrade = (name) =>
    name
        .replace(/(_\(#\))?_?製.*$/, "")
        .replace(/_/g, " ")
        .replace(/[{}]/g, "")
        .trim();
const nameOf = (id) => cleanUpgrade(game.upgrades.find((upgrade) => upgrade.id === id).name);
const press = (name, tab = pane(0)) => kit.thing(page, name, tab);
const pick = (id) => press(nameOf(id));
// The quiet lines under a pressed thing's name.
const lines = (node) => byClass(node, "press-head__line").map(text).filter(Boolean);
// Each tab's part of the list, open or not.
const pane = (i) => byClass(page, "account-page-pane")[i];
const parts = (i) => byClass(pane(i), "press-part");
const doing = (currency) =>
    text(
        byClass(
            parts(0).find((part) => text(byClass(part, "account-section__title")[0]) === currency),
            "auto-doing"
        )[0]
    );
const settings = (i) => byClass(page, "auto-settings")[i];
const saved = (node) => kit.saveSwitch(node).attributes.checked;
await until(
    () => byClass(page, "press-tile").length && kit.row(page, "Grimoire"),
    "the Grimoire automation tab to load"
);
const femurUpgrade = game.upgrades.find(
    ({ open, level, max, currency }) => currency === "femur" && open && level < (max ?? Infinity)
);

test("the tab shows the switch, the bones over the upgrades, the saving %, and every upgrade with its level", async () => {
    assert.equal(status(page, "Grimoire"), "Off");
    assert.deepEqual(
        ["Femur", "Ribcage", "Cranium", "Bovinae"].map((name) => kit.note(pane(0), name)),
        ["48.2K", "9.1K", "650", "0"]
    );
    assert.deepEqual(
        ["Femur", "Ribcage", "Cranium", "Bovinae"].map(doing),
        ["", "", "", ""],
        "switched off, the bone lines say nothing"
    );
    assert.equal(parts(0).flatMap((part) => byClass(part, "press-tile")).length, game.upgrades.length);
    assert.match(text(settings(0)), /^Saving %/);
    assert.match(lines(await pick(femurUpgrade.id)).at(-1), /^Next level [\d.,KMB]+ femur$/);
    const locked = game.upgrades.find(({ open }) => !open);
    assert.match(lines(await pick(locked.id)).at(-1), /^Unlocks at [\d.,K]+ total levels$/);
    const maxed = game.upgrades.find(({ level, max }) => max !== null && level >= max);
    assert.equal(
        lines(await pick(maxed.id)).at(-1),
        `Level ${maxed.level} of ${maxed.max}`,
        "no next level at its max"
    );
    await press("Femur");
    assert.match(text(byClass(page, "press-side")[0]), /48\.2K owned/);
});

test("small amounts show whole, like the game: a cost rounded up, the bones held rounded down", async () => {
    const block = kit.fixture.computed._customBlock_Summoning;
    const cost = block.GrimoireUpgCost;
    const femur = kit.gga.OptionsListAccount[330];
    block.GrimoireUpgCost = (i, ...rest) => (i === femurUpgrade.id ? 99.2 : cost(i, ...rest));
    kit.gga.OptionsListAccount[330] = 149.36;
    try {
        await kit.button(page, "Refresh").listeners.click({ preventDefault() {} });
        await kit.idle();
        assert.equal(lines(await pick(femurUpgrade.id)).at(-1), "Next level 100 femur");
        assert.equal(kit.note(pane(0), "Femur"), "149");
    } finally {
        block.GrimoireUpgCost = cost;
        kit.gga.OptionsListAccount[330] = femur;
        await kit.button(page, "Refresh").listeners.click({ preventDefault() {} });
        await kit.idle();
    }
});

test("switching an upgrade on saves the list and leaves the Grimoire automation off; its own switch starts it", async () => {
    await kit.flip(await pick(femurUpgrade.id), true);
    assert.deepEqual(sent("grimoire"), [{ id: String(femurUpgrade.id), on: true }]);
    assert.deepEqual(fileSent("grimoire"), sent("grimoire"));
    assert.deepEqual([kit.running("automation grimoire"), kit.fake.startup], [false, []]);
    await kit.flip(kit.row(page, "Grimoire"), true);
    assert.deepEqual([kit.running("automation grimoire"), kit.fake.startup], [true, ["automation grimoire"]]);
    await until(
        () => doing("Femur") === "Buying cheapest first",
        () => `the femur line: ${doing("Femur")}`
    );
});

test("Save for it saves, and the bone line reads what it now saves for from the game", async () => {
    await kit.flipSave(await pick(femurUpgrade.id), true);
    assert.equal(sent("grimoire")[0].save, true);
    assert.equal(saved(await pick(femurUpgrade.id)), true);
    await until(
        () => /^Saving for /.test(doing("Femur")),
        () => `the femur goal: ${doing("Femur")}`
    );
});

test("the saving % saves on Enter to its own key, and a value over 100 is refused at its field", async () => {
    await kit.type(settings(0), "40");
    assert.equal(sent("grimoireSaving"), 40);
    const before = kit.updates.length;
    await kit.type(settings(0), "101");
    assert.equal(kit.updates.length, before);
    assert.match(text(settings(0)), /0 to 100/);
});

test("a refused save puts the game's choice back and says why at the row", async () => {
    kit.fake.refuseNextUpdates = 1;
    await kit.flipSave(await pick(femurUpgrade.id), false);
    assert.equal(saved(await pick(femurUpgrade.id)), true);
    assert.match(text(await pick(femurUpgrade.id)), /the game is busy/);
});

test("Enable all switches every upgrade on; Disable all asks in the tray and keeps Save for it", async () => {
    await kit.button(page, "Enable all").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.equal(sent("grimoire").filter(({ on }) => on).length, game.upgrades.length);
    await kit.askAndConfirm(page, "Disable all", `Disable ${game.upgrades.length} Grimoire upgrades?`);
    assert.ok(sent("grimoire").every(({ on }) => !on));
    assert.equal(sent("grimoire").find(({ id }) => id === String(femurUpgrade.id)).save, true);
});

// ---- The other tabs ----------------------------------------------------------------------------------------------

const openTab = async (label) => {
    const tab = kit.byTag(page, "button").find((node) => node.attributes.role === "tab" && text(node) === label);
    await tab.listeners.click({});
    await kit.idle();
};
test("each masterclass has its own tab, switch and saving %, and its currencies stand over its upgrades", async () => {
    for (const name of ["Grimoire", "Compass", "Tesseract", "Royal Armory"])
        assert.ok(kit.row(page, name), `${name}'s switch`);
    assert.equal(byClass(page, "auto-settings").length, 4, "one saving % per tab");
    const held = (i, names) => names.map((name) => kit.note(pane(i), name));
    assert.deepEqual(held(1, ["Stardust", "Moondust", "Solardust", "Cooldust", "Novadust"]), [
        "182K",
        "41.5K",
        "7.3K",
        "980",
        "12",
    ]);
    assert.deepEqual(held(2, ["Purple", "Brown"]), ["820K", "155K"]);
});

test("a currency says and switches its own tab's automation, not the Grimoire's", async () => {
    const grimoire = kit.running("automation grimoire");
    await openTab("Compass");
    const stardust = await press("Stardust", pane(1));
    assert.match(text(stardust), /Compass is off\./);
    await kit.button(stardust, "Turn on").listeners.click({ preventDefault() {} });
    await until(() => kit.running("automation compass"), "the Compass automation to start");
    await kit.idle();
    assert.equal(kit.running("automation grimoire"), grimoire, "the Grimoire's stays as it was");
    assert.doesNotMatch(text(await press("Stardust", pane(1))), /is off\./);
});

test("the Compass tab marks what it doesn't show yet; those can still be switched on", async () => {
    const compass = await readComputed("automation", "compass");
    const hidden = compass.upgrades.find(({ open, level, max }) => !open && level < (max ?? Infinity));
    const shown = compass.upgrades.find(({ open }) => open);
    await openTab("Compass");
    assert.ok(!lines(await press(cleanUpgrade(shown.name), pane(1))).includes("Not shown in the Compass yet"));
    const detail = await press(cleanUpgrade(hidden.name), pane(1));
    assert.equal(lines(detail).at(-1), "Not shown in the Compass yet");
    await kit.flip(detail, true);
    assert.deepEqual(
        sent("compass").find(({ id }) => id === String(hidden.id)),
        { id: String(hidden.id), on: true }
    );
    assert.equal(kit.note(pane(1), cleanUpgrade(hidden.name)), "Locked");
});

test("the Tesseract tab names the tachyon colour in the cost, and its saving % saves to its own key", async () => {
    const tesseract = await readComputed("automation", "tesseract");
    const buyable = tesseract.upgrades.find(({ open, level, max }) => open && level < (max ?? Infinity));
    await openTab("Tesseract");
    assert.match(
        lines(await press(cleanUpgrade(buyable.name), pane(2))).at(-1),
        new RegExp(`^Next level [0-9.,KMB]+ ${buyable.currency}$`)
    );
    await kit.type(settings(2), "30");
    assert.equal(sent("tesseractSaving"), 30);
});

test("the Royal Armory tab has the statues with their odds; Enable all covers upgrades and statues", async () => {
    const armory = await readComputed("automation", "armory");
    await openTab("Royal Armory");
    const statues = parts(3).find((part) => text(byClass(part, "account-section__title")[0]) === "Royal Statues");
    const tiles = byClass(statues, "press-tile");
    assert.equal(tiles.length, armory.statues.length);
    const at = (statue) => text(byClass(tiles[armory.statues.indexOf(statue)], "press-tile__name")[0]);
    const known = await press(at(armory.statues.find(({ level }) => level > 0)), statues);
    assert.match(lines(known).at(-1), /^Next level 1 in [0-9,]+$/);
    const locked = at(armory.statues.find(({ level }) => level === 0));
    assert.equal(lines(await press(locked, statues))[0], "Not unlocked yet");

    const total = armory.upgrades.length + armory.statues.length;
    // The open tab's; the others' stay hidden.
    const rest = byClass(page, "auto-rest")[3];
    await kit.button(rest, "Enable all").listeners.click({ preventDefault() {} });
    await kit.idle();
    const on = (key) => sent(key).filter((entry) => entry.on);
    assert.deepEqual(
        on("armory").map(({ id }) => id),
        armory.upgrades.map(({ id }) => String(id)),
        "in the game's order"
    );
    assert.equal(on("statues").length, armory.statues.length);
    assert.equal(kit.running("automation armory"), false, "the Royal Armory stays off");
    assert.match(
        text(byClass(page, "automation-stats")[0]),
        /parchments/,
        "with a statue on, the parchments held show"
    );
    await kit.askAndConfirm(rest, "Disable all", `Disable ${total} upgrades and statues?`);
    assert.ok(sent("statues").every((entry) => !entry.on));
    await openTab("Grimoire");
});

test("a read that finds nothing new leaves the rows as they are", async () => {
    const detail = await pick(femurUpgrade.id);
    const nodes = () => [
        ...byClass(page, "press-tile"),
        ...byClass(detail, "press-head__line").map((line) => line.childNodes[0]),
    ];
    const before = nodes();
    assert.ok(before.length && before.every(Boolean));
    await kit.button(page, "Refresh").listeners.click({ preventDefault() {} });
    await kit.idle();
    nodes().forEach((node, i) => assert.ok(node === before[i], `value ${i} was drawn again`));
});

test("once every tab was read, a read asks for the open tab only, and a tab opened again is read again", async () => {
    const reads = [];
    const fetch = globalThis.fetch;
    globalThis.fetch = (url, options) => {
        // "list" is every automation's state, asked for with each read.
        const name = /computed\/read$/.test(url) && JSON.parse(options.body).name;
        if (name && name !== "list") reads.push(name);
        return fetch(url, options);
    };
    try {
        await openTab("Grimoire");
        reads.length = 0;
        await kit.button(page, "Refresh").listeners.click({ preventDefault() {} });
        await kit.idle();
        assert.deepEqual(reads, ["grimoire"]);
        reads.length = 0;
        await openTab("Compass");
        await until(() => reads.length, "the Compass tab's read");
        await kit.idle();
        assert.deepEqual(reads, ["compass"]);
    } finally {
        globalThis.fetch = fetch;
        await openTab("Grimoire");
    }
});
