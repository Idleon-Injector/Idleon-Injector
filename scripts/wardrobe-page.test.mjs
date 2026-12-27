// The Wardrobe page (#101, from VoidKitten's #2) on the fake game with the mage of scripts/wardrobe-fixture.mjs: each
// goal is a picture with what it brings, read one at a time; the pressed one shows on the right, where Equip asks at its
// button, then saves the plan as one action the change log can undo (after which the page works the stats out again); a
// write the game refuses is said on the line under the button; saved loadouts, the parts left out and the largest golden
// food stack are saved to the config file from a fresh read, as Pets saves its pets.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi, saveToSession } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";
import {
    savedLoadout,
    wardrobeComputed,
    wardrobeDefinitions,
    wardrobeGga,
    wardrobeLists,
} from "./wardrobe-fixture.mjs";

const fixture = fakeGameData();
Object.assign(fixture.gga, wardrobeGga("Lumi_Main", "Lumi_Alt"));
Object.assign(fixture.gga.ItemDefinitionsGET.h, wardrobeDefinitions());
Object.assign(fixture.gga.CustomLists.h, wardrobeLists());
Object.assign(fixture.computed, wardrobeComputed());
const { router, game } = await createFakeApi(fixture);
// The cheats the page runs, and what it hands the config file save (the fake API's own save writes nothing).
const commands = [];
const saves = [];
// Run once at the next wide wardrobestats (a player switching characters) and at the next config file save.
let onStats = null;
// How many of the next wide wardrobestats runs the game refuses.
// While set, every wide wardrobestats waits until the release it is handed to `holdStats(release)` is called.
let holdStats = null;
let onSave = null;
let refuseStats = 0;
// Every cheat the game runs: the stat update comes from the injector with a change or its undo, or from the page.
const cheat = game.page.cheat;
game.page.cheat = async (action, ...rest) => {
    commands.push(action);
    log.push(action);
    if (action === "wide wardrobestats") {
        const run = onStats;
        onStats = null;
        run?.();
        if (holdStats) await new Promise((release) => holdStats(release));
        if (refuseStats > 0) {
            refuseStats--;
            return { ok: false, message: "The game didn't answer" };
        }
    }
    return cheat(action, ...rest);
};
// How many of the next config file saves fail, and what runs before the next one fails (another tab saving).
let failSaves = 0;
let onFail = null;
router.routes.POST.set("/api/config/save", async (req, res) => {
    if (failSaves > 0) {
        failSaves--;
        const run = onFail;
        onFail = null;
        await run?.();
        return res.status(500).json({ error: "The config file is locked" });
    }
    const body = await req.json();
    saves.push(body);
    if (onSave) {
        const run = onSave;
        onSave = null;
        run();
    }
    // As the server's save does once the file is written: the session takes it.
    res.json(await saveToSession(router, body));
});
// What the page asks the game, in order: its Wardrobe reads ("wardrobe.preview"), the cheats it runs, and its writes.
// `holdPreview`: a promise the next preview read waits on. `holdPreviewAnswer`: the same, but the game works the plan
// out first, so it answers with the plan from before; `previewWorkedOut` turns true once it has. `failPreviews`: how
// many of the next preview reads fail.
const log = [];
let holdPreview = null;
let holdPreviewAnswer = null;
let previewWorkedOut = false;
let failPreviews = 0;
// How many of the next comparison reads fail.
let failCompares = 0;
// `holdGain`: a promise every gain read waits on before the game answers it.
let holdGain = null;
const computed = router.routes.POST.get("/api/game/computed/read");
router.routes.POST.set("/api/game/computed/read", async (req, res) => {
    const { namespace, name } = await req.json();
    log.push(`${namespace}.${name}`);
    if (name === "gain") await holdGain;
    if (name === "preview" && holdPreview) {
        const held = holdPreview;
        holdPreview = null;
        await held;
    }
    if (name === "preview" && holdPreviewAnswer) {
        const held = holdPreviewAnswer;
        holdPreviewAnswer = null;
        const read = Object.create(res);
        read.json = (body) => {
            read.answer = body;
            previewWorkedOut = true;
            return read;
        };
        await computed(req, read);
        await held;
        return res.status(read.statusCode).json(read.answer);
    }
    if (name === "compare" && failCompares > 0) {
        failCompares--;
        return res.status(500).json({ error: "The game didn't answer" });
    }
    if (name === "preview" && failPreviews > 0) {
        failPreviews--;
        return res.status(500).json({ error: "The game didn't answer" });
    }
    return computed(req, res);
});
const writeMany = router.routes.POST.get("/api/game/gga/write-many");
router.routes.POST.set("/api/game/gga/write-many", async (req, res) => {
    log.push("write-many");
    return writeMany(req, res);
});
// How many of the next session config reads fail.
let failConfigReads = 0;
const readConfig = router.routes.GET.get("/api/config");
router.routes.GET.set("/api/config", async (req, res) => {
    if (failConfigReads > 0) {
        failConfigReads--;
        return res.status(500).json({ error: "The config can't be read" });
    }
    return readConfig(req, res);
});
const { requests } = await loadUi(router);
// The page's pause between two gains (60 ms, 22 goals) is the only wait of that length: none of it here.
const later = globalThis.setTimeout;
globalThis.setTimeout = (run, ms, ...args) => later(run, ms === 60 ? 0 : ms, ...args);
// clickAgain shows its question in the menu's tooltip and reads it out from a live region on the page.
globalThis.requestAnimationFrame = () => {};
globalThis.document.body = globalThis.document.createElement("body");
globalThis.document.body.appendChild = (child) => globalThis.document.body.append(child);

const gga = game.gga;
const { fetchChanges, fetchConfig, updateSessionConfig } = await importRepo("src/ui/services/api.js");
const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
const PAGE = "src/ui/pages/account/player/3-wardrobe.js";

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
// An attribute as it is now (VanJS keeps one that changes as a function).
const attrOf = (node, name) =>
    typeof node.attributes[name] === "function" ? node.attributes[name]() : node.attributes[name];
const isOff = (value) => value === undefined || value === null || value === false || value === "false";
const byClass = (root, name) =>
    elements(root).filter((node) =>
        String(attrOf(node, "class") ?? "")
            .split(" ")
            .includes(name)
    );

// The goals: a tile per loadout, with its name and what it says under it.
const tiles = (root) => byClass(byClass(root, "wardrobe-goals")[0], "press-tile");
const nameOf = (tile) => text(byClass(tile, "press-tile__name")[0]);
const tileOf = (root, name) => tiles(root).find((tile) => nameOf(tile) === name);
const noteOf = (root, name) => text(byClass(tileOf(root, name), "press-tile__note")[0]).trim();
const press = (root, name) => tileOf(root, name).listeners.click({ detail: 1 });
// What is open on the right: its detail, and the buttons that stand on it.
const doing = (root) => byClass(root, "wardrobe-do")[0];
const detail = (root) => {
    let node = doing(root);
    while (!String(attrOf(node, "class")).includes("wardrobe-goal")) node = node.parentNode;
    return node;
};
const tool = (root, words) =>
    elements(doing(root)).find(
        (node) => node.nodeName === "button" && isOff(attrOf(node, "hidden")) && words.test(text(node))
    );
const line = (root) => text(byClass(doing(root), "tabbed-list__tools-label")[0]);
const asking = (root) => isOff(attrOf(byClass(doing(root), "tabbed-list__answer")[0], "hidden"));
const answer = (root) => byClass(doing(root), "tabbed-list__yes")[0].listeners.click({});
const usable = (node) => isOff(attrOf(node, "disabled")) && isOff(attrOf(node, "aria-disabled"));
// A browser doesn't click a disabled button: wait until it can be pressed.
const click = async (root, words) => {
    await until(() => tool(root, words) && usable(tool(root, words)), `${words} to be pressable`);
    const node = tool(root, words);
    return node.listeners.click({ currentTarget: node, target: node, preventDefault() {} });
};
const EQUIP = /^Equip on /;
const PERFECT = /^Perfect /;
const part = (root, name) =>
    byClass(byClass(detail(root), "wardrobe-choices")[0], "press-choice").find((node) =>
        String(attrOf(node, "aria-label") ?? text(node)).includes(name)
    );
const flip = (root, name) => part(root, name).listeners.click({ detail: 1, currentTarget: part(root, name) });
const partOn = (root, name) =>
    String(attrOf(part(root, name), "class"))
        .split(" ")
        .includes("is-on");
const nameField = (root) => elements(doing(root)).find((node) => node.attributes["aria-label"] === "Name of the set");
const typeName = (root, value) => nameField(root).listeners.input({ target: { value } });
const refresh = (root) => elements(root).find((node) => node.nodeName === "button" && text(node) === "Refresh");
const readOut = () => byClass(globalThis.document.body, "sr-only").at(-1)?.textContent ?? "";
const after = (since, kind) => requests.slice(since).filter((entry) => entry.includes(kind));
const wardrobeConfig = async () => (await fetchConfig()).cheatConfig.wide.wardrobe;
const setWardrobe = (wardrobe) => updateSessionConfig({ cheatConfig: { wide: { wardrobe } } });
const writes = () => log.filter((entry) => entry === "write-many").length;

// The page's requests still waiting on the fake API: a refusal's catch-up and an undo's reload end with none.
let waiting = 0;
const answerFetch = globalThis.fetch;
globalThis.fetch = async (...args) => {
    waiting++;
    try {
        return await answerFetch(...args);
    } finally {
        waiting--;
    }
};
// Nothing is read or saved any more, the gains included (the page pauses between two of them).
const settle = async () => {
    for (let quiet = 0, seen = -1; quiet < 8; quiet++) {
        if (waiting || seen !== requests.length) quiet = 0;
        seen = requests.length;
        await pause(12);
    }
};
let openPages = 0;
const open = async () => {
    openPages++;
    const root = (await importRepo(PAGE)).default.component();
    await until(() => tiles(root).length > 2, "the goals");
    await settle();
    return root;
};
const askedPictures = [];
const { getGamePictures } = game.page;
let picturesHeld = null;
game.page.getGamePictures = async (kind, names) => {
    askedPictures.push([kind, ...names]);
    await picturesHeld;
    return getGamePictures(kind, names);
};
// The other character has everything the first one has, so its loadouts can be planned too.
gga.PlayerDATABASE.h.Lumi_Alt = structuredClone(gga.PlayerDATABASE.h.Lumi_Main);
gga.Lab[2] = [...gga.Lab[1]];
const page = await open();
const show = async (name, root = page) => {
    if (!String(attrOf(tileOf(root, name), "class")).includes("is-open")) press(root, name);
    await until(() => /[+−x]\d|wears this|Changes \d|Same /.test(text(detail(root))), `what ${name} brings`);
    await settle();
};
const refreshed = async (root = page) => {
    await refresh(root).listeners.click({ currentTarget: refresh(root), preventDefault() {} });
    await settle();
};
const undoLast = async () => {
    await undoAction((await fetchChanges()).actions[0].id);
    await settle();
};
const save = async (name, root = page) => {
    if (!String(attrOf(tileOf(root, "Save as a set"), "class")).includes("is-open")) press(root, "Save as a set");
    await pause(10);
    typeName(root, name);
    await click(root, /^Save it$/);
    await settle();
};
/** The second answer of a question: "Keep both". */
const keepBoth = async (root = page) => {
    byClass(doing(root), "tabbed-list__other")[0].listeners.click({});
    await settle();
};
/** The own sets as a version before 3.1 saved them: without the items' rolls and the food's amounts. */
const asOldSets = async () => {
    const { loadouts } = await wardrobeConfig();
    await setWardrobe({ loadouts: loadouts.map(({ rolls, amounts, ...old }) => (assert.ok(rolls && amounts), old)) });
};
const equip = async (root = page) => {
    await click(root, EQUIP);
    if (asking(root)) answer(root);
};
const FAILED = /is-failed/;
const failedLine = (root = page) => FAILED.test(attrOf(doing(root), "class"));

test("the goals stand as pictures with what each brings, and reading them changes nothing", () => {
    const titles = byClass(byClass(page, "wardrobe-goals")[0], "account-section__title").map(text);
    assert.deepEqual(titles, ["Fighting and drops", "Skills", "What Lumi_Main wears now"]);
    const names = tiles(page).map(nameOf);
    assert.equal(names[0], "Rare Drops");
    assert.ok(names.indexOf("Mining Efficiency") < names.indexOf("Mining EXP"));
    assert.deepEqual(names.slice(-2), ["Make it perfect", "Save as a set"]);
    assert.match(noteOf(page, "Rare Drops"), /^([+−]\d|x\d|Same as now)/);
    assert.equal(gga.EquipmentOrder[0][1], "EquipmentSword5");
    assert.deepEqual(after(0, "write"), []);
    // The game's own words for old names stay found by the search.
    assert.match(tileOf(page, "Make it perfect").attributes["data-search"], /Perfect equipped/);
});

test("no goal carries a class list in brackets", () => {
    for (const name of tiles(page).map(nameOf)) assert.doesNotMatch(name, /[()]/);
});

test("the largest golden food stack seen is saved to the config file on open, from a fresh read", async () => {
    assert.deepEqual((await wardrobeConfig()).goldenfood, { Lumi_Main: 25000 });
    assert.deepEqual(saves.at(-1).cheatConfig.wide.wardrobe.goldenfood, { Lumi_Main: 25000 });
});

test("a pressed goal shows what gets better and worse, its parts and, asked for, every slot", async () => {
    await show("Rare Drops");
    const side = text(detail(page));
    assert.match(side, /Also better/);
    assert.match(side, /Gets worse/);
    assert.match(side, /Made for Divine Knights and Royal Guardians\./);
    assert.ok(!byClass(page, "wardrobe-every").length, "the slots wait until they are asked for");
    const more = elements(detail(page)).find((node) => text(node) === "See every slot" && node.nodeName === "button");
    more.listeners.click({});
    await until(() => byClass(page, "wardrobe-every").length, "the slots");
    const every = text(byClass(page, "wardrobe-every")[0]);
    for (const title of ["Before and after", "Gear", "Tools", "Food", "Not available"])
        assert.ok(every.includes(title));
    assert.match(every, /Diabolical Wand/);
    assert.match(every, /Prehistoric Battlehair requires Character level 650/);
    // #336: the stacks the loadout's food gets.
    assert.match(every, /× 25(\.0)?K|× 25,000/);
    assert.ok(attrOf(byClass(page, "wardrobe-goals")[0], "hidden"), "they stand where the goals stood");
    await until(() => text(more) === "Back to all goals", "the way back");
    more.listeners.click({});
    await until(() => !byClass(page, "wardrobe-every").length, "the goals again");
});

test("Equip asks at its button, then saves the loadout as one action, and Undo puts everything back", async () => {
    await show("Rare Drops");
    const since = requests.length;
    const ran = commands.length;
    await click(page, EQUIP);
    assert.ok(asking(page));
    assert.equal(line(page), "Replaces what Lumi_Main wears now.");
    assert.deepEqual(after(since, "write"), [], "the first press changes nothing");
    answer(page);
    await until(() => line(page) === "Equipped on Lumi_Main.", "the result to be said");
    assert.equal(gga.EquipmentOrder[0][1], "EquipmentWands9");
    assert.equal(gga.EquipmentQuantity[2][0], 25000, "golden food keeps its largest stack");
    assert.equal(gga.PlayerDATABASE.h.Lumi_Main.h.Prayers[0], gga.PrayersActive[0]);
    assert.deepEqual(after(since, "write"), ["POST /api/game/gga/write-many"], "the food goes along with it");
    assert.deepEqual(commands.slice(ran), ["wide wardrobestats", "wide wardrobestats"]);
    assert.ok(tool(page, /^Worn now$/), "the button says it is on");
    assert.equal(noteOf(page, "Rare Drops"), "Worn now");
    assert.match(text(detail(page)), /Lumi_Main wears this now\..*Gets worse/, "what it brought stays in its place");
    const [action] = (await fetchChanges()).actions;
    // What History calls it: the set above the button's words.
    assert.equal(attrOf(doing(page), "data-change-label"), "Rare Drops");
    assert.ok(action.entries.some(({ path }) => path === "EquipmentOrder[0][1]"));
    assert.ok(
        action.entries.some(({ path }) => path === "EquipmentQuantity[2][0]"),
        "the food sizes join it"
    );

    // Undo puts every value back, and the page works the stats out again.
    await settle();
    const before = commands.length;
    await undoLast();
    assert.equal(gga.EquipmentOrder[0][1], "EquipmentSword5");
    assert.equal(gga.EquipmentOrder[0][0], "EquipmentHats1");
    assert.deepEqual(gga.PrayersActive.slice(0, 2), [1, 2]);
    assert.ok(commands.slice(before).includes("wide wardrobestats"), "the stats after the undo");
    assert.equal(line(page), "", "it isn't equipped any more");
    assert.ok(tool(page, EQUIP));
    assert.notEqual(noteOf(page, "Rare Drops"), "Worn now");
});

test("the gains come one read each, are read again after Equip, and an answer from before it is dropped", async () => {
    const counted = (since) => log.slice(since).filter((entry) => entry === "wardrobe.gain").length;
    const goals = tiles(page).length - 2;
    const since = log.length;
    await refreshed();
    // The open goal's own comparison gives its tile the number.
    assert.ok(counted(since) >= goals - 1 && counted(since) <= goals, `${counted(since)} reads for ${goals} goals`);
    let release;
    holdGain = new Promise((resolve) => (release = resolve));
    try {
        const held = log.length;
        const kept = noteOf(page, "Mining Efficiency");
        void refresh(page).listeners.click({ currentTarget: refresh(page), preventDefault() {} });
        await until(() => counted(held) === 1, "the first gain read to wait");
        assert.equal(noteOf(page, "Mining Efficiency"), kept, "the number stays until the new one is in");
        await pause(100);
        assert.equal(counted(held), 1, "one read at a time");
        await equip();
        await until(() => line(page) === "Equipped on Lumi_Main.", "the loadout to land");
    } finally {
        holdGain = null;
        release();
    }
    await settle();
    await undoLast();
});

test("a game that changed since shows the new plan instead of putting the old one on", async () => {
    await show("Rare Drops");
    gga.Lv0[0] = 700;
    const since = requests.length;
    try {
        await equip();
        await until(() => /The game changed\. This is the new plan; equip again\./.test(line(page)), "the refusal");
        assert.deepEqual(after(since, "write"), []);
        assert.equal(gga.EquipmentOrder[0][0], "EquipmentHats1");
        assert.equal(readOut(), "The game changed. This is the new plan; equip again.");
    } finally {
        gga.Lv0[0] = 500;
        await refreshed();
    }
});

test("a write the game refuses is said at the button and on its picture, and what landed can be undone", async () => {
    await show("Rare Drops");
    const row = gga.EquipmentOrder[0];
    const kept = row[1];
    Object.defineProperty(row, 1, { get: () => kept, set() {}, configurable: true });
    const ran = commands.length;
    try {
        await equip();
        await until(() => /Game kept old value/i.test(line(page)), "the failure to be said");
        assert.ok(failedLine());
        await settle();
        // What landed before the refusal counts: the stats are worked out again and the plan read again.
        assert.ok(commands.slice(ran).includes("wide wardrobestats"));
        assert.match(line(page), /Game kept old value/i, "the failure stays said");
        assert.equal(noteOf(page, "Rare Drops"), "Not equipped");
        assert.equal(row[1], kept);
    } finally {
        Object.defineProperty(row, 1, { value: kept, writable: true, configurable: true });
    }
    await undoLast();
    assert.equal(gga.EquipmentOrder[0][0], "EquipmentHats1");
    await refreshed();
    assert.notEqual(noteOf(page, "Rare Drops"), "Not equipped", "Refresh clears it");
});

test("Save as a set keeps what the character wears under its own tile, which can be equipped and deleted", async () => {
    press(page, "Save as a set");
    await pause(10);
    await click(page, /^Save it$/);
    assert.equal(line(page), "Give the set a name first.");
    const count = saves.length;
    await save("Drop farm");
    assert.equal(line(page), "Saved under Your sets.");
    const [loadout] = (await wardrobeConfig()).loadouts;
    assert.equal(loadout.name, "Drop farm");
    assert.equal(loadout.equipment[1], "EquipmentSword5");
    assert.ok(saves.length > count);
    assert.deepEqual(saves.at(-1).cheatConfig.wide.wardrobe.loadouts, [loadout], "the whole list goes to the file");
    // Only the wardrobe settings: a whole config read before another page's change would put that change back.
    assert.deepEqual(Object.keys(saves.at(-1)), ["cheatConfig"]);
    assert.deepEqual(Object.keys(saves.at(-1).cheatConfig), ["wide"]);
    assert.deepEqual(Object.keys(saves.at(-1).cheatConfig.wide), ["wardrobe"]);
    // It is what the character wears: it says so, and there is nothing to press.
    assert.equal(noteOf(page, "Drop farm"), "Worn now");
    assert.ok(tileOf(await open(), "Drop farm"), "a page opened later has it");
    await show("Drop farm");
    assert.ok(!usable(tool(page, /^Worn now$/)));

    // With other gear on, it puts the old one back on.
    await show("Rare Drops");
    await equip();
    await until(() => line(page) === "Equipped on Lumi_Main.", "Rare Drops to land");
    await settle();
    assert.match(noteOf(page, "Drop farm"), /^\d+ changes$/);
    await show("Drop farm");
    assert.match(text(detail(page)), /Gets better/);
    await equip();
    await until(() => line(page) === "Equipped on Lumi_Main.", "the own set to land");
    // The sword is a warrior's: the planner leaves it out for a mage.
    assert.equal(gga.EquipmentOrder[0][0], "EquipmentHats1");
    await settle();
    await undoLast();
    await undoAction((await fetchChanges()).actions.find((action) => !action.undoneAt).id);
    await settle();

    await show("Drop farm");
    await click(page, /^Delete$/);
    assert.equal(line(page), "Delete Drop farm?");
    assert.equal((await wardrobeConfig()).loadouts.length, 1, "the first press deletes nothing");
    answer(page);
    await until(() => !tileOf(page, "Drop farm"), "its tile to go");
    await settle();
    assert.deepEqual((await wardrobeConfig()).loadouts, []);
    assert.ok(!byClass(page, "account-section__title").some((node) => text(node) === "Your sets"));
});

test("a name typed while a set saves stays in the field for the next one", async () => {
    press(page, "Save as a set");
    await pause(10);
    typeName(page, "First");
    onSave = () => typeName(page, "Second");
    await click(page, /^Save it$/);
    await settle();
    assert.equal(attrOf(nameField(page), "value"), "Second");
    typeName(page, "");
    await setWardrobe({ loadouts: [] });
    await refreshed();
});

test("a name of 80 letters is taken, a longer one is refused", async () => {
    await save("x".repeat(81));
    assert.equal(line(page), "A name has 80 characters at most.");
    await save("x".repeat(80));
    assert.equal(line(page), "Saved under Your sets.");
    await setWardrobe({ loadouts: [] });
    await refreshed();
});

test("Make it perfect asks, rebuilds the gear as one action, and Undo puts the old rolls back", async () => {
    gga.EquipmentMap[0][0].h = { STR: 3 };
    await refreshed();
    press(page, "Make it perfect");
    await pause(10);
    const since = requests.length;
    await click(page, PERFECT);
    assert.equal(line(page), "Replaces the upgrades Lumi_Main's gear has now.");
    assert.deepEqual(after(since, "write"), []);
    answer(page);
    await until(() => /^Rebuilt 2 items for WIS\. 1 food stack raised\./.test(line(page)), "the result");
    assert.equal(gga.EquipmentMap[0][0].h.Defence, 10);
    assert.equal(gga.EquipmentQuantity[2][1], 1500);
    await settle();
    // #336: History names the gear worn, not a loadout.
    assert.equal(attrOf(doing(page), "data-change-label"), "Worn gear");
    await undoLast();
    assert.equal(JSON.stringify(gga.EquipmentMap[0][0].h), JSON.stringify({ STR: 3 }));
    assert.equal(gga.EquipmentQuantity[2][1], 800);
});

const withCapacity = async (cFood, run) => {
    const capacity = fixture.computed._customBlock_MaxCapacity;
    fixture.computed._customBlock_MaxCapacity = { cFood };
    try {
        await run();
    } finally {
        fixture.computed._customBlock_MaxCapacity = capacity;
    }
};
// What a loadout's golden food stack would be, as Equip's plan has it.
const goldenPlanned = async (root) => {
    await show("Rare Drops", root);
    elements(detail(root))
        .find((node) => node.nodeName === "button" && text(node) === "See every slot")
        .listeners.click({});
    await until(() => byClass(root, "wardrobe-every").length, "the slots");
    return byClass(byClass(root, "wardrobe-every")[0], "press-tile__note")
        .map(text)
        .filter((note) => note.startsWith("×"));
};

// #415: the first plan used the golden stack recorded before the gear worn now was seen. Review of #480: and a save of
// it that failed put the smaller one back.
test("the first plan uses the golden stack of the gear worn, also when saving that failed", async () => {
    const recorded = (await wardrobeConfig()).goldenfood.Lumi_Main;
    const larger = recorded + 15000;
    await withCapacity(
        () => (gga.EquipmentOrder[0][1] === "EquipmentWands9" ? 2270 : larger),
        async () => {
            failSaves = 1;
            const failed = await open();
            assert.ok((await goldenPlanned(failed)).some((note) => /× 40/.test(note)));
            assert.equal((await wardrobeConfig()).goldenfood.Lumi_Main, recorded, "nothing saved");
            const root = await open();
            assert.ok((await goldenPlanned(root)).some((note) => /× 40/.test(note)));
            assert.equal((await wardrobeConfig()).goldenfood.Lumi_Main, larger);
        }
    );
    await setWardrobe({ goldenfood: { Lumi_Main: recorded } });
});

test("a larger golden stack saved meanwhile (another tab, Raw settings) is kept, not lowered", async () => {
    // Behind the page's back: 90,000 is saved; the page still remembers 25,000.
    await setWardrobe({ goldenfood: { Lumi_Main: 90000 } });
    gga.EquipmentQuantity[2][0] = 30000;
    await show("Rare Drops");
    await equip();
    await until(() => /Equipped on|new plan/.test(line(page)), "an answer");
    if (/new plan/.test(line(page))) {
        await settle();
        await equip();
        await until(() => line(page) === "Equipped on Lumi_Main.", "the loadout to land");
    }
    await settle();
    assert.equal((await wardrobeConfig()).goldenfood.Lumi_Main, 90000);
    await undoLast();
    gga.EquipmentQuantity[2][0] = 25000;
    await setWardrobe({ goldenfood: { Lumi_Main: 25000 } });
    await refreshed();
});

test("a loadout never lands on another character than the one shown", async () => {
    await show("Rare Drops");
    const since = requests.length;
    const kept = JSON.stringify(gga.EquipmentOrder);
    gga.UserInfo[0] = "Lumi_Alt";
    try {
        await equip();
        await until(() => line(page) === "Now showing Lumi_Alt. Nothing changed.", "the refusal");
        assert.deepEqual(after(since, "write"), []);
        assert.equal(JSON.stringify(gga.EquipmentOrder), kept);
        // The page turns to the one in play now: its name stands wherever the old one did.
        await until(() => text(page).includes("What Lumi_Alt wears now"), "the other character");
        await settle();
        assert.doesNotMatch(text(page), /Lumi_Main/);
    } finally {
        gga.UserInfo[0] = "Lumi_Main";
        await refreshed();
    }
    assert.match(text(page), /What Lumi_Main wears now/);
});

test("Make it perfect and Save as a set refuse another character than the one shown", async () => {
    for (const [tile, words] of [
        ["Make it perfect", PERFECT],
        ["Save as a set", /^Save it$/],
    ]) {
        press(page, tile);
        await pause(10);
        if (tile === "Save as a set") typeName(page, "Whose?");
        const since = requests.length;
        gga.UserInfo[0] = "Lumi_Alt";
        try {
            await click(page, words);
            if (asking(page)) answer(page);
            await until(() => /^Now showing Lumi_(Alt|Main)\. Nothing changed\.$/.test(line(page)), tile);
            assert.deepEqual(after(since, "write"), []);
            assert.equal(((await wardrobeConfig()).loadouts ?? []).length, 0);
            await settle();
        } finally {
            gga.UserInfo[0] = "Lumi_Main";
            await refreshed();
        }
    }
    typeName(page, "");
});

// The player is on Lumi_Alt just as a save reaches the game: after the page planned for Lumi_Main and the change log
// read the old values. The game checks who is in play in the same call as the writes. `skip`: writes that land first
// (1 lets the gear land and switches at the food).
const switchAtNextWrite = (skip = 0) => {
    const { evaluate } = game.runtime;
    game.runtime.evaluate = async (request) => {
        const run = () => evaluate.call(game.runtime, request);
        if (!request.expression.startsWith("writeGamePaths(") || skip-- > 0) return run();
        game.runtime.evaluate = evaluate;
        gga.UserInfo[0] = "Lumi_Alt";
        try {
            return await run();
        } finally {
            gga.UserInfo[0] = "Lumi_Main";
        }
    };
};

test("a player who switches characters as Equip or Make it perfect writes gets nothing put on the new one", async () => {
    gga.EquipmentMap[0][0].h = { STR: 3 };
    await refreshed();
    const actions = (await fetchChanges()).actions.length;
    for (const [tile, words] of [
        ["Rare Drops", EQUIP],
        ["Make it perfect", PERFECT],
    ]) {
        press(page, tile);
        await settle();
        switchAtNextWrite();
        await click(page, words);
        answer(page);
        await until(() => /^Now showing Lumi_(Alt|Main)\. Nothing changed\.$/.test(line(page)), tile);
        await settle();
    }
    assert.equal(gga.EquipmentOrder[0][1], "EquipmentSword5");
    assert.equal(gga.EquipmentOrder[0][0], "EquipmentHats1");
    assert.equal(JSON.stringify(gga.EquipmentMap[0][0].h), JSON.stringify({ STR: 3 }));
    assert.equal((await fetchChanges()).actions.length, actions, "nothing logged");
});

test("a player who switches characters between the gear and the food is told so, and no food is set", async () => {
    gga.EquipmentQuantity[2][0] = 30000;
    for (const [step, start] of [
        ["as the stats are worked out", () => (onStats = () => (gga.UserInfo[0] = "Lumi_Alt"))],
        ["as the food is written", () => switchAtNextWrite(1)],
    ]) {
        await refreshed();
        await show("Rare Drops");
        start();
        await equip();
        const said = "Rare Drops landed on Lumi_Main, but its food stacks weren't set: Character changed. Refresh.";
        await until(() => line(page) === said, step);
        gga.UserInfo[0] = "Lumi_Main";
        assert.equal(gga.EquipmentOrder[0][1], "EquipmentWands9", "the gear landed on Lumi_Main");
        assert.equal(gga.EquipmentQuantity[2][0], 30000, "no food stack set");
        await settle();
        await undoLast();
    }
    gga.EquipmentQuantity[2][0] = 25000;
    await refreshed();
});

// The next stats update (`wide wardrobestats`) fails once, as a game that doesn't answer.
const failNextStats = () => (refuseStats = 1);

// CodeRabbit on #328: the gear landed, so the loadout matches what's worn; Equip still sets the food stacks.
test("an Equip whose food stacks weren't set finishes them on the next Equip, without asking again", async () => {
    await save("Worn");
    await asOldSets();
    for (const [step, fail, said] of [
        ["food save", () => switchAtNextWrite(1), /^Worn landed on Lumi_Main, but its food stacks weren't set/],
        ["stats update", failNextStats, /didn't answer/i],
    ]) {
        gga.EquipmentOrder[0][0] = "Blank";
        await refreshed();
        await show("Worn");
        fail();
        await equip();
        await until(() => said.test(line(page)), `${step}: the stop`);
        await settle();
        assert.equal(gga.EquipmentOrder[0][0], "EquipmentHats1", `${step}: the helmet landed`);
        assert.equal(gga.EquipmentQuantity[2][1], 800, `${step}: no food stack set`);

        const since = requests.length;
        await click(page, EQUIP);
        assert.ok(!asking(page), `${step}: nothing is replaced, so nothing is asked`);
        await until(() => line(page) === "Equipped on Lumi_Main.", `${step}: the food step to finish`);
        assert.equal(gga.EquipmentQuantity[2][1], 1500, step);
        assert.equal(after(since, "write").length, 1, `${step}: only the food stacks are written`);
        await settle();
        assert.ok(tool(page, /^Worn now$/), `${step}: nothing left`);
        gga.EquipmentQuantity[2][1] = 800;
    }
    await setWardrobe({ loadouts: [] });
    await refreshed();
});

// CodeRabbit on #103: two saved loadouts can share a name, so a question is about the one it was asked on.
test("a question goes when another set is pressed", async () => {
    await save("Farm");
    await save("Farm");
    await keepBoth();
    gga.EquipmentOrder[0][0] = "Blank";
    try {
        await refreshed();
        const farms = tiles(page).filter((tile) => nameOf(tile) === "Farm");
        assert.equal(farms.length, 2);
        farms[0].listeners.click({ detail: 1 });
        await settle();
        await click(page, EQUIP);
        assert.ok(asking(page));
        farms[1].listeners.click({ detail: 1 });
        await settle();
        assert.ok(!asking(page));
        assert.equal(writes(), writes());
    } finally {
        gga.EquipmentOrder[0][0] = "EquipmentHats1";
        await setWardrobe({ loadouts: [] });
        await refreshed();
    }
});

test("another goal pressed while Equip runs: the one asked about lands, and it says so on its own side", async () => {
    await show("Rare Drops");
    let release;
    holdPreview = new Promise((resolve) => (release = resolve));
    await click(page, EQUIP);
    answer(page);
    await until(() => holdPreview === null, "the recheck to wait");
    press(page, "Chopping Sampling");
    await pause(20);
    release();
    await until(() => gga.EquipmentOrder[0][1] === "EquipmentWands9", "Rare Drops to land");
    await settle();
    assert.doesNotMatch(line(page), /Equipped/, "the other goal's side doesn't claim it");
    assert.equal(noteOf(page, "Rare Drops"), "Worn now");
    await undoLast();
});

const changeLevel = async () => {
    const { withAction } = await importRepo("src/ui/services/changeLog.js");
    const { writeManyVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
    await withAction({ label: "level" }, () => writeManyVerified([{ path: "Lv0[0]", value: 700 }]));
    await refreshed();
    await show("Rare Drops");
    return (await fetchChanges()).actions[0].id;
};

// #113 (CodeRabbit on #110): the recheck read the game before an undo landed, so its plan matched the one shown.
test("an Equip whose recheck read the game before an undo writes nothing", async () => {
    const id = await changeLevel();
    let release;
    try {
        previewWorkedOut = false;
        holdPreviewAnswer = new Promise((resolve) => (release = resolve));
        await click(page, EQUIP);
        answer(page);
        await until(() => previewWorkedOut, "the recheck to work the plan out before the undo, and wait");
        const count = writes();
        await undoAction(id);
        const undone = writes();
        assert.equal(undone, count + 1);
        release();
        await until(() => /The game changed\. This is the new plan/.test(line(page)), "the refusal");
        await settle();
        assert.equal(writes(), undone, "nothing written");
    } finally {
        release?.();
        gga.Lv0[0] = 500;
        await refreshed();
    }
});

// CodeRabbit on #110: with the newer plan's read failed there is no plan to equip again.
test("a newer read that failed during an Equip's recheck keeps its failure said", async () => {
    const id = await changeLevel();
    let release;
    try {
        holdPreview = new Promise((resolve) => (release = resolve));
        await click(page, EQUIP);
        answer(page);
        await until(() => holdPreview === null, "the recheck to wait");
        failPreviews = 50;
        await undoAction(id);
        await until(() => failPreviews < 50, "the newer read to fail");
        await pause(20);
        failPreviews = 0;
        release();
        await settle();
        assert.match(line(page), /The game didn't answer/);
    } finally {
        release?.();
        failPreviews = 0;
        gga.Lv0[0] = 500;
        await refreshed();
    }
});

const others = Array.from({ length: 100 }, (_, i) => ({ id: `other-${i}`, name: `Other ${i}`, classes: [] }));

// CodeRabbit on #103 and #110: the limit is counted on the list read just before the save.
test("Save counts the list as it is now, not as the page read it", async () => {
    await setWardrobe({ loadouts: others });
    const count = saves.length;
    try {
        await save("One more");
        assert.equal(line(page), "100 sets saved. Delete one first.");
        assert.equal(saves.length, count, "nothing went to the file");
        await setWardrobe({ loadouts: others.slice(1) }); // another tab
        await click(page, /^Save it$/);
        await settle();
        assert.equal(line(page), "Saved under Your sets.");
        assert.equal((await wardrobeConfig()).loadouts.length, 100);
    } finally {
        await setWardrobe({ loadouts: [] });
        await refreshed();
    }
});

// CodeRabbit on #103 and #110: a file save that failed leaves nothing in the session, and a list another tab saved
// meanwhile stays as it is.
test("a set whose file save failed is said and read out, and saved once when Save is pressed again", async () => {
    failSaves = 1;
    onFail = async () => {
        const { loadouts } = await wardrobeConfig();
        const theirs = { ...savedLoadout(), id: "other-tab", name: "Theirs" };
        await setWardrobe({ loadouts: [...(loadouts ?? []), theirs] });
    };
    try {
        await save("Mine");
        assert.match(line(page), /config file is locked/);
        assert.ok(failedLine());
        assert.match(readOut(), /config file is locked/);
        assert.deepEqual(
            (await wardrobeConfig()).loadouts.map((loadout) => loadout.name),
            ["Theirs"]
        );
        await click(page, /^Save it$/);
        await settle();
        const written = saves.at(-1).cheatConfig.wide.wardrobe.loadouts.map((loadout) => loadout.name);
        assert.deepEqual(written.sort(), ["Mine", "Theirs"], "the file gets one Mine");
        assert.ok(tileOf(page, "Mine") && tileOf(page, "Theirs"));
    } finally {
        failSaves = 0;
        onFail = null;
        await setWardrobe({ loadouts: [] });
        await refreshed();
    }
});

test("a save that failed isn't in the session, though the read after it failed too", async () => {
    const before = (await wardrobeConfig()).loadouts;
    failSaves = 1;
    onFail = () => (failConfigReads = 1);
    try {
        await save("Unchecked");
        assert.match(line(page), /config file is locked/);
        assert.deepEqual((await wardrobeConfig()).loadouts, before);
    } finally {
        failSaves = 0;
        failConfigReads = 0;
        onFail = null;
        typeName(page, "");
        await refreshed();
    }
});

// CodeRabbit on #147: a save the running game kept its old settings for would be undone by the next read.
test("a set the running game kept its old settings for is said as a failure", async () => {
    const now = router.routes.POST.get("/api/config/save");
    router.routes.POST.set("/api/config/save", async (req, res) => {
        await now(req, { status: () => ({ json() {} }), json() {} });
        res.json({
            message:
                "Configuration saved to config.custom.js. The running game kept its old settings (The game is busy)",
        });
    });
    try {
        await save("Kept old");
        assert.match(line(page), /The game is busy/);
    } finally {
        router.routes.POST.set("/api/config/save", now);
        typeName(page, "");
        await setWardrobe({ loadouts: [] });
        await refreshed();
    }
});

// #321: with 100 saved, every one of them has its tile.
test("every saved set has its tile and its own picture where it can, and only sets of this class show", async () => {
    const many = Array.from({ length: 70 }, (_, i) => ({ ...savedLoadout(), id: `saved-farm${i}`, name: "Farm" }));
    await setWardrobe({ loadouts: [...many, { ...savedLoadout(), id: "bow", name: "Bow", classes: ["Archer"] }] });
    try {
        const root = await open();
        assert.equal(tiles(root).filter((tile) => nameOf(tile) === "Farm").length, 70);
        assert.ok(!tileOf(root, "Bow"));
    } finally {
        await setWardrobe({ loadouts: [] });
        await refreshed();
    }
});

test("after an undo the page reads its status once, after the undo's stat update", async () => {
    await show("Rare Drops");
    await equip();
    await until(() => line(page) === "Equipped on Lumi_Main.", "the loadout to land");
    await settle();
    const since = log.length;
    const count = (entry) => log.slice(since).filter((logged) => logged === entry).length;
    const held = [];
    holdStats = (release) => held.push(release);
    try {
        const undone = undoAction((await fetchChanges()).actions[0].id);
        await until(() => held.length > 0, "the undo's stat update");
        await pause(60);
        assert.equal(count("wardrobe.status"), 0, "no status read before the stat update answered");
        holdStats = null;
        for (const release of held.splice(0)) release();
        await undone;
        await settle();
        assert.equal(count("wide wardrobestats"), 1, "the page doesn't run it a second time");
        assert.equal(count("wardrobe.status"), openPages, "one status read per open page");
    } finally {
        holdStats = null;
        for (const release of held) release();
    }
});

test("a part pressed is left out: saved, dimmed, gone from the question and the plan, and back with a press", async () => {
    await show("Rare Drops");
    const before = gga.PrayersActive.slice();
    flip(page, "Prayers");
    await pause(1);
    assert.ok(!partOn(page, "Prayers"), "it answers at once");
    await settle();
    assert.equal((await wardrobeConfig()).parts.prayers, false);
    assert.match(text(part(page, "Prayers")), /Left out/);
    await click(page, EQUIP);
    assert.equal(line(page), "Replaces Lumi_Main's gear, tools, food, chips, cards and obols.");
    answer(page);
    await until(() => line(page) === "Equipped on Lumi_Main.", "the loadout to land");
    assert.deepEqual(gga.PrayersActive, before, "the prayers stay");
    await settle();
    await undoLast();
    assert.ok(!partOn(await openOn("Rare Drops"), "Prayers"), "a page opened later remembers it");
    flip(page, "Prayers");
    await settle();
    assert.equal((await wardrobeConfig()).parts.prayers, true);
    assert.ok(partOn(page, "Prayers"));
});
const openOn = async (name) => {
    const root = await open();
    await show(name, root);
    return root;
};

test("two parts pressed in a row are both kept, and a part's failed save puts it back and says so", async () => {
    await show("Rare Drops");
    flip(page, "Cards");
    flip(page, "Obols");
    await settle();
    const { parts } = await wardrobeConfig();
    assert.deepEqual([parts.cards, parts.obols], [false, false]);
    failSaves = 1;
    flip(page, "Cards");
    await settle();
    assert.match(line(page), /config file is locked/);
    assert.ok(!partOn(page, "Cards"));
    flip(page, "Cards");
    flip(page, "Obols");
    await settle();
    assert.equal(line(page), "", "a save that works clears the failure");
    assert.ok(partOn(page, "Cards") && partOn(page, "Obols"));
});

test("a part pressed takes an open question away, and Equip waits for the new plan", async () => {
    await show("Rare Drops");
    await click(page, EQUIP);
    assert.ok(asking(page));
    const count = writes();
    flip(page, "Cards");
    await pause(1);
    assert.ok(!asking(page));
    const node = tool(page, EQUIP);
    node?.listeners.click({ currentTarget: node, target: node, preventDefault() {} });
    await pause(1);
    assert.ok(!asking(page), "nothing is asked about the plan from before");
    await settle();
    assert.equal(writes(), count);
    flip(page, "Cards");
    await settle();
});

test("with every part left out there is nothing to equip, and it says why", async () => {
    await show("Rare Drops");
    const all = ["gear", "tools", "food", "prayers", "chips", "cards", "obols"];
    await setWardrobe({ parts: Object.fromEntries(all.map((id) => [id, false])) });
    try {
        await refreshed();
        assert.equal(line(page), "Every part is left out.");
        assert.ok(!usable(tool(page, EQUIP)));
        assert.equal(noteOf(page, "Rare Drops"), "");
    } finally {
        await setWardrobe({ parts: Object.fromEntries(all.map((id) => [id, true])) });
        await refreshed();
    }
});

test("a comparison the game can't work out says so at the button, and the loadout can still be equipped", async () => {
    failCompares = 1;
    await refreshed();
    assert.equal(line(page), "Couldn't compare. Refresh to try again.");
    assert.ok(usable(tool(page, EQUIP)));
    await refreshed();
    assert.equal(line(page), "");
});

test("a loadout that changes only some parts locks the others, and the player's own choice stays", async () => {
    const { CharacterClass } = gga;
    gga.CharacterClass = 40;
    const item = (typeGen) => ({
        h: { displayName: "Arc", typeGen, Class: "MAGE", lvReqToEquip: 1, Upgrade_Slots_Left: 0 },
    });
    const added = { EquipmentWandsArc0: item("aWeapon"), EquipmentRingsArc0: item("aRing") };
    Object.assign(gga.ItemDefinitionsGET.h, added);
    try {
        await refreshed();
        press(page, "Arcane Cultist");
        await settle();
        assert.ok(partOn(page, "Gear") && usable(part(page, "Gear")));
        assert.ok(!partOn(page, "Cards") && !usable(part(page, "Cards")));
        assert.match(text(detail(page)), /The rest stays on/);
        assert.notEqual((await wardrobeConfig()).parts?.cards, false);
    } finally {
        gga.CharacterClass = CharacterClass;
        for (const id of Object.keys(added)) delete gga.ItemDefinitionsGET.h[id];
        await refreshed();
    }
});

test("a class change shows its own goals, and the right side doesn't keep one that is gone", async () => {
    const { CharacterClass } = gga;
    press(page, "Chopping Sampling");
    await settle();
    gga.CharacterClass = 7;
    try {
        await refreshed();
        assert.ok(!tileOf(page, "Chopping Sampling"));
        assert.ok(tiles(page).every((tile) => String(attrOf(tile, "aria-pressed")) === "false"));
        assert.match(text(page), /What should Lumi_Main be good at\?/);
    } finally {
        gga.CharacterClass = CharacterClass;
        await refreshed();
    }
});

test("each slot asks for the picture of what the loadout puts there, of its own kind; without pictures no box shows", () => {
    const of = (wanted) => askedPictures.filter(([kind]) => kind === wanted).flatMap(([, ...names]) => names);
    assert.ok(of("item").some((name) => name.startsWith("Equipment")));
    assert.ok(of("item").some((name) => name.startsWith("Food")));
    const prayers = of("prayer");
    assert.ok(prayers.length > 0 && prayers.every((id) => gga.CustomLists.h.PrayerInfo[id]), prayers.join());
    assert.ok(!of("item").includes("") && !of("item").includes("Blank"), "an empty slot asks for nothing");
    assert.ok(byClass(page, "wardrobe-page")[0] && byClass(page, "no-pictures").length === 1);
});

test("Equip never waits for pictures between its last look at the game and its save", async () => {
    await show("Rare Drops");
    let release;
    const count = writes();
    picturesHeld = new Promise((resolve) => (release = resolve));
    try {
        await equip();
        await until(() => writes() > count, "the gear to be saved");
        assert.equal(gga.EquipmentOrder[0][1], "EquipmentWands9");
    } finally {
        picturesHeld = null;
        release();
    }
    await settle();
    await undoLast();
});

test("no game: the page says why, and a Refresh once it is back shows the goals", async () => {
    const answers = router.routes.POST.get("/api/game/computed/read");
    router.routes.POST.set("/api/game/computed/read", (req, res) =>
        res.status(500).json({ error: "The game isn't running" })
    );
    let root;
    try {
        root = (await importRepo(PAGE)).default.component();
        await until(() => /Couldn't read the wardrobe.*The game isn't running/.test(text(root)), "the reason");
    } finally {
        router.routes.POST.set("/api/game/computed/read", answers);
    }
    await refreshed(root);
    assert.ok(tileOf(root, "Rare Drops"));
});

// The review of #671.
test("a goal pressed while the page reads again gets its own plan", async () => {
    await setWardrobe({ loadouts: [savedLoadout()] });
    await refreshed();
    await show("Rare Drops");
    let release;
    holdPreview = new Promise((resolve) => (release = resolve));
    const done = refresh(page).listeners.click({ currentTarget: refresh(page), preventDefault() {} });
    await until(() => holdPreview === null, "the open goal's plan to wait");
    press(page, "Drop farm");
    await pause(20);
    release();
    await done;
    await settle();
    assert.match(text(detail(page)), /Drop farm/);
    await until(() => usable(tool(page, EQUIP)), "its Equip to be ready");
    const since = log.length;
    await click(page, EQUIP);
    assert.ok(asking(page), "a press asks");
    assert.equal(log.slice(since).length, 0);
    press(page, "Drop farm");
    await setWardrobe({ loadouts: [] });
    await refreshed();
});

test("the buttons stay where they are when the page reads again, so the focus in them stays", async () => {
    await show("Rare Drops");
    const spot = doing(page).parentNode;
    const { append } = spot;
    let moved = 0;
    spot.append = (...nodes) => {
        moved++;
        return append.apply(spot, nodes);
    };
    await refreshed();
    spot.append = append;
    assert.equal(doing(page).parentNode, spot);
    assert.equal(moved, 0);
});

test("a set that closes as another character comes into play says so where nothing is pressed", async () => {
    await setWardrobe({ loadouts: [savedLoadout()] });
    await refreshed();
    await show("Drop farm");
    const { CharacterClass } = gga;
    try {
        gga.UserInfo[0] = "Lumi_Alt";
        gga.CharacterClass = 7;
        await equip();
        await until(() => /What Lumi_Alt wears now/.test(text(page)), "the other character");
        await settle();
        assert.equal(tileOf(page, "Drop farm"), undefined);
        const rest = byClass(page, "wardrobe-rest")[0];
        assert.match(text(byClass(rest, "press-head__line")[0]), /^Now showing Lumi_\w+\. Nothing changed\.$/);
    } finally {
        gga.UserInfo[0] = "Lumi_Main";
        gga.CharacterClass = CharacterClass;
        await setWardrobe({ loadouts: [] });
        await refreshed();
    }
});

test("a set saved again on another character is a second one, though the first save was said to have failed", async () => {
    const now = router.routes.POST.get("/api/config/save");
    router.routes.POST.set("/api/config/save", async (req, res) => {
        router.routes.POST.set("/api/config/save", now);
        await now(req, { status: () => ({ json() {} }), json() {} });
        res.status(500).json({ error: "The answer was lost" });
    });
    try {
        await save("Bossing");
        assert.ok(failedLine());
        gga.UserInfo[0] = "Lumi_Alt";
        await refreshed();
        await save("Bossing");
        assert.ok(asking(page), "the first one was saved after all");
        await keepBoth();
        assert.equal(line(page), "Saved under Your sets.");
        assert.deepEqual(
            (await wardrobeConfig()).loadouts.map((loadout) => loadout.name),
            ["Bossing", "Bossing"]
        );
    } finally {
        router.routes.POST.set("/api/config/save", now);
        gga.UserInfo[0] = "Lumi_Main";
        await setWardrobe({ loadouts: [] });
        await refreshed();
    }
});

// The server's answer is lost: the page asks for it again and finishes. The game's own is lost: nobody knows, so the
// page says so, reads again and leaves the food to the next press. Undo puts the old gear back either way.
test("an Equip whose answer is lost on the way is finished, and Undo puts the old gear back", async () => {
    await show("Rare Drops");
    const worn = gga.EquipmentOrder[0][1];
    const sent = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        const response = await sent(url, options);
        if (!String(url).endsWith("/write-many")) return response;
        globalThis.fetch = sent;
        throw new TypeError("Failed to fetch");
    };
    await equip();
    await until(() => line(page) === "Equipped on Lumi_Main.", "the set to land");
    await settle();
    assert.equal(gga.EquipmentOrder[0][1], "EquipmentWands9");
    await undoLast();
    assert.equal(gga.EquipmentOrder[0][1], worn);
});

test("an Equip nobody knows the end of says so, leaves its food to the next press, and Undo puts the old gear back", async () => {
    await show("Rare Drops");
    const worn = gga.EquipmentOrder[0][1];
    const quantity = structuredClone(gga.EquipmentQuantity);
    const { evaluate } = game.runtime;
    const loseNext = () => {
        game.runtime.evaluate = async (request) => {
            if (!/^writeGamePaths\(/.test(request.expression)) return evaluate.call(game.runtime, request);
            game.runtime.evaluate = evaluate;
            await evaluate.call(game.runtime, request);
            throw new Error("Target closed");
        };
    };
    const NO_ANSWER = "No answer from the game. It may have saved.";
    loseNext();
    await equip();
    await until(() => failedLine(), "the failure to be said");
    await settle();
    assert.equal(line(page), NO_ANSWER, "still said after the page read again");
    assert.equal(gga.EquipmentOrder[0][1], "EquipmentWands9", "the gear landed");
    assert.equal(noteOf(page, "Rare Drops"), "Food not set");
    assert.ok(usable(tool(page, EQUIP)), "Equip finishes it");
    await undoLast();
    assert.equal(gga.EquipmentOrder[0][1], worn);

    loseNext();
    await equip();
    await until(() => failedLine(), "the failure to be said");
    await settle();
    await click(page, EQUIP);
    assert.ok(!asking(page), "nothing is replaced, so nothing is asked");
    await until(() => line(page) === "Equipped on Lumi_Main.", "the food to be set");
    await settle();
    assert.ok(!usable(tool(page, /^Worn now$/)));
    assert.ok(gga.EquipmentQuantity[2].some((amount) => amount > 1));
    const [food, gear] = (await fetchChanges()).actions;
    await undoAction(food.id);
    await undoAction(gear.id);
    await settle();
    assert.equal(gga.EquipmentOrder[0][1], worn);
    assert.deepEqual(gga.EquipmentQuantity, quantity);
});

// Equip puts the food on at 1 and then sets its size, so its action saves those stacks twice.
test("an Undo of an Equip whose answer gets lost is finished by the next press", async () => {
    await show("Rare Drops");
    const kept = JSON.stringify([gga.EquipmentOrder, gga.EquipmentMap, gga.EquipmentQuantity]);
    const { evaluate } = game.runtime;
    for (const runs of [true, false]) {
        await equip();
        await until(() => line(page) === "Equipped on Lumi_Main.", "the set to land");
        await settle();
        const { id } = (await fetchChanges()).actions[0];
        game.runtime.evaluate = async (request) => {
            if (!/^writeGamePaths\(/.test(request.expression)) return evaluate.call(game.runtime, request);
            game.runtime.evaluate = evaluate;
            if (runs) await evaluate.call(game.runtime, request);
            throw new Error("Target closed");
        };
        await assert.rejects(undoAction(id), /It may be undone/);
        await undoAction(id);
        await settle();
        assert.equal(JSON.stringify([gga.EquipmentOrder, gga.EquipmentMap, gga.EquipmentQuantity]), kept);
        assert.ok((await fetchChanges()).actions.find((action) => action.id === id).entries.every((e) => e.undone));
    }
});

test("a failed Equip isn't said of the next character", async () => {
    await show("Rare Drops");
    switchAtNextWrite(1); // the gear lands, the food doesn't
    await equip();
    await until(() => /food stacks weren't set/.test(line(page)), "the failure to be said");
    await settle();
    try {
        gga.UserInfo[0] = "Lumi_Alt";
        await refreshed();
        assert.doesNotMatch(noteOf(page, "Rare Drops"), /Not equipped|Food not set/);
    } finally {
        gga.UserInfo[0] = "Lumi_Main";
        await undoLast();
        await refreshed();
    }
});

test("a part whose save failed is said, though another part pressed right after it was saved", async () => {
    await show("Rare Drops");
    failSaves = 1;
    try {
        flip(page, "Gear");
        flip(page, "Cards");
        await settle();
        assert.ok(partOn(page, "Gear"), "Gear is on again");
        assert.ok(!partOn(page, "Cards"));
        assert.match(line(page), /config file is locked/);
        // The next one that works takes it away.
        flip(page, "Cards");
        await settle();
        assert.equal(line(page), "");
    } finally {
        failSaves = 0;
        await setWardrobe({ loadouts: [], parts: {} });
        await refreshed();
    }
});

// The live test of 2026-12-23.
test("an own set comes back with its rolls and leaves the food as it is; the same name brings an old one up to date", async () => {
    const kept = structuredClone([gga.EquipmentMap, gga.EquipmentOrder, gga.EquipmentQuantity]);
    try {
        gga.EquipmentMap[0][9].h = { UQ1txt: "%_ALL_STATS", UQ1val: 10 };
        await refreshed();
        await save("Mine");
        assert.equal(line(page), "Saved under Your sets.");
        await asOldSets();
        const [{ id }] = (await wardrobeConfig()).loadouts;
        await refreshed();
        await save("Mine");
        assert.match(text(byClass(doing(page), "tabbed-list__tools-label")[0]), /^Replaces your set Mine\.$/);
        assert.equal((await wardrobeConfig()).loadouts[0].rolls, undefined, "nothing saved before the answer");
        answer(page);
        await until(() => line(page) === "Mine is up to date.", "the set");
        const { loadouts } = await wardrobeConfig();
        assert.deepEqual([loadouts.length, loadouts[0].id], [1, id]);
        assert.equal(loadouts[0].rolls.equipment[9].UQ1val, 10);

        gga.EquipmentMap[0][9].h = { UQ1txt: "%_ALL_STATS", UQ1val: 6 };
        gga.EquipmentQuantity[2][1] = 12;
        await refreshed();
        await show("Mine");
        await equip();
        await until(() => line(page) === "Equipped on Lumi_Main.", "the set to land");
        assert.equal(gga.EquipmentMap[0][9].h.UQ1val, 10);
        assert.equal(gga.EquipmentQuantity[2][1], 12, "never refilled");
    } finally {
        [gga.EquipmentMap, gga.EquipmentOrder, gga.EquipmentQuantity] = kept;
        await setWardrobe({ loadouts: [] });
        await refreshed();
    }
});

test("the second press of a double press is no answer, a press after it is", async () => {
    await show("Rare Drops");
    const now = () => performance.now();
    const pressed = now();
    await click(page, EQUIP);
    const yes = byClass(doing(page), "tabbed-list__yes")[0];
    const since = requests.length;
    yes.listeners.click({ isTrusted: true, timeStamp: now() });
    await settle();
    assert.ok(asking(page), "still asked");
    await pause(450);
    // A busy page hears of the second press late: it was made before the question stood there.
    yes.listeners.click({ isTrusted: true, timeStamp: pressed + 200 });
    await settle();
    assert.ok(asking(page), "still asked");
    // Enter still held from the press that asked: the browser clicks for each repeat, unless that is prevented.
    let prevented = 0;
    const key = (repeat) => ({ key: "Enter", repeat, preventDefault: () => prevented++ });
    for (const name of ["tabbed-list__yes", "tabbed-list__other"]) {
        byClass(doing(page), name)[0].listeners.keydown(key(true));
        byClass(doing(page), name)[0].listeners.keydown(key(false));
    }
    assert.equal(prevented, 2, "its repeats press nothing, a new Enter does");
    assert.deepEqual(after(since, "write"), []);
    yes.listeners.click({ isTrusted: true, timeStamp: now() });
    await until(() => line(page) === "Equipped on Lumi_Main.", "the set to land");
    await undoLast();
});

// Edited by hand or written half: such a set doesn't keep the page from opening, stays in the config, and can go.
test("damaged own sets don't keep the page from opening, stay in the config, and can be deleted", async () => {
    const whole = { ...savedLoadout(), id: "whole", name: "Whole" };
    const damaged = [
        null,
        "text",
        { id: "no-name" },
        { name: "No id", classes: whole.classes },
        { ...whole, id: "no-gear", name: "No gear", equipment: null },
        { ...whole, id: "odd-tools", name: "Odd tools", tools: "EquipmentTools1" },
        { ...whole, id: "odd-class", name: "Odd class", classes: {} },
    ];
    await setWardrobe({ loadouts: [...damaged, whole] });
    let root;
    try {
        root = await open();
        const own = tiles(root)
            .map(nameOf)
            .filter((name) => ["Whole", "No gear", "Odd tools", "Odd class", "No id"].includes(name));
        assert.deepEqual(own, ["No gear", "Odd tools", "Odd class", "Whole"]);
        for (const name of own.slice(0, 3)) assert.equal(noteOf(root, name), "Damaged");
        assert.deepEqual((await wardrobeConfig()).loadouts, [...damaged, whole], "reading changes nothing");

        press(root, "No gear");
        await settle();
        assert.match(line(root), /^Invalid saved loadout/);
        assert.ok(!usable(tool(root, EQUIP)));
        await click(root, /^Delete$/);
        assert.equal(line(root), "Delete No gear?");
        answer(root);
        await settle();
        const left = damaged.filter((set) => set?.id !== "no-gear");
        assert.deepEqual((await wardrobeConfig()).loadouts, [...left, whole], "only that one is gone");

        await save("One more", root);
        assert.equal(line(root), "Saved under Your sets.");
        assert.deepEqual((await wardrobeConfig()).loadouts.slice(0, -1), [...left, whole]);
    } finally {
        await setWardrobe({ loadouts: [] });
        await refreshed();
    }
});

// The menu's connection drops as the next write arrives and stays away until `back()`: the page hears nothing more.
const dropAtNextWrite = () => {
    const sent = globalThis.fetch;
    let dead = false;
    globalThis.fetch = async (url, options) => {
        if (!dead && /\/gga\/write/.test(String(url))) {
            dead = true;
            await sent(url, options);
        }
        if (dead) throw new TypeError("Failed to fetch");
        return sent(url, options);
    };
    return () => (globalThis.fetch = sent);
};
const MAYBE_SAVED = "No answer from the game. It may have saved.";

test("an Equip the page never hears about is finished all the same: stats, food, and an Undo with its own stats", async (t) => {
    const stack = gga.EquipmentQuantity[2][0];
    t.after(() => (gga.EquipmentQuantity[2][0] = stack));
    const food = (gga.EquipmentQuantity[2][0] = 10);
    await refreshed();
    await show("Rare Drops");
    const wand = gga.EquipmentOrder[0][1];
    let back = dropAtNextWrite();
    t.after(() => back());
    const ran = commands.length;
    await equip();
    await until(() => line(page).includes("may have saved"), "the words");
    await settle();
    assert.equal(line(page), MAYBE_SAVED, "said once, and what failed after it doesn't take its place");
    assert.notEqual(noteOf(page, "Rare Drops"), "Not equipped", "nobody can say that");
    assert.equal(gga.EquipmentOrder[0][1], "EquipmentWands9");
    assert.ok(gga.EquipmentQuantity[2][0] > food, "the food stacks are set without the page");
    assert.deepEqual(commands.slice(ran), ["wide wardrobestats", "wide wardrobestats"], "and the stats worked out");

    back();
    await refreshed();
    assert.ok(tool(page, /^Worn now$/), "nothing is left to do");
    assert.equal(noteOf(page, "Rare Drops"), "Worn now");
    assert.equal(line(page), "", "the words go with the Refresh");

    const undone = commands.length;
    back = dropAtNextWrite();
    const [action] = (await fetchChanges()).actions;
    await assert.rejects(undoAction(action.id), /may be undone/);
    assert.equal(gga.EquipmentOrder[0][1], wand);
    assert.equal(gga.EquipmentQuantity[2][0], food, "the food with it");
    assert.deepEqual(commands.slice(undone), ["wide wardrobestats"], "the stats follow without the page");
    back();
    await refreshed();
    assert.notEqual(noteOf(page, "Rare Drops"), "Worn now");
});

test("an Equip that never reached the injector leaves nothing half done to finish", async (t) => {
    await show("Rare Drops");
    const sent = globalThis.fetch;
    t.after(() => (globalThis.fetch = sent));
    globalThis.fetch = async () => {
        throw new TypeError("Failed to fetch");
    };
    await equip();
    await until(() => failedLine(), "the failure");
    await settle();
    assert.doesNotMatch(line(page), /Failed to fetch/);
    globalThis.fetch = sent;
    await refreshed();
    assert.notEqual(noteOf(page, "Rare Drops"), "Worn now");
    await equip();
    await until(() => line(page) === "Equipped on Lumi_Main.", "the next Equip");
    await undoLast();
});

test("Make it perfect the page never hears about raises the food stacks too", async (t) => {
    press(page, "Make it perfect");
    await settle();
    const quantity = gga.EquipmentQuantity[2].slice();
    const back = dropAtNextWrite();
    t.after(back);
    const ran = commands.length;
    await click(page, /perfect/i);
    if (asking(page)) answer(page);
    await until(() => line(page).includes("may have saved"), "the words");
    await settle();
    assert.equal(line(page), MAYBE_SAVED);
    assert.notDeepEqual([...gga.EquipmentQuantity[2]], quantity, "the food");
    assert.equal(commands.slice(ran).length, 2, "the stats before and after it");
    back();
    await undoLast();
    assert.deepEqual([...gga.EquipmentQuantity[2]], quantity, "one Undo puts all of it back");
    assert.equal(line(page), "", "the words go once it is undone");
});

test("the buttons stay with the goal while the right side builds others unseen to measure them", async () => {
    // The first one: the side measures that.
    await show(nameOf(tiles(page)[0]));
    // The last test here, so these stay. What a browser lays out: the side measures its things only on a page it sees.
    globalThis.requestAnimationFrame = (run) => later(run, 0);
    Object.defineProperties(Object.getPrototypeOf(doing(page)), {
        clientHeight: { configurable: true, get: () => 1000 },
        getClientRects: { configurable: true, value: () => [1] },
        classList: { configurable: true, value: { add() {}, toggle() {}, remove() {} } },
    });
    let measured = 0;
    const stage = byClass(page, "press-side__stage")[0];
    const { append } = stage;
    stage.append = (...nodes) => {
        measured += nodes.filter((node) => attrOf(node, "class") === "press-side__trial").length;
        return append.apply(stage, nodes);
    };
    // Another character's goals are others: made again, and measured again.
    const { CharacterClass } = gga;
    gga.CharacterClass = CharacterClass + 1;
    await refreshed();
    gga.CharacterClass = CharacterClass;
    await refreshed();
    await until(() => measured, "the side to measure", 3000);
    await settle();
    assert.ok(stage.contains(doing(page)), "on the goal that is open");
    assert.ok(tool(page, EQUIP));
});
