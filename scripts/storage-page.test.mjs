// Account › Storage on the fake game: a switch per inventory bag (the picked character's) and storage chest (shared),
// running the real "bags" and "chests" commands, and Use all in each tab's tray.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
fixture.computed._customBlock_Thingies = { ExtraInventory: 0, ExtraStorage: 0 };
// Items to add (Brimstone1 has a recipe but no crafting level: not out yet), and the carry capacity of the one in play.
Object.assign(fixture.gga.ItemDefinitionsGET.h, {
    StoneW1: { h: { displayName: "Weapon_Upgrade|Stone_I", typeGen: "dStone" } },
    Quest77: { h: { displayName: "Gold|Pocketwatch", typeGen: "dQuest" } },
    EquipmentRings13: { h: { displayName: "Silver_Stopwatch", typeGen: "aRing", UQ1txt: "0", UQ2txt: "0" } },
    Brimstone1: { h: { displayName: "Brimstone_Sword", typeGen: "aWeapon" } },
});
fixture.gga.CustomLists.h.ItemToCraftNAME = [["EquipmentShirts36", "EquipmentPants27", "Brimstone1"]];
fixture.gga.CustomLists.h.ItemToCraftEXP = [["5", "5"]];
fixture.computed._customBlock_MaxCapacity = { dStone: 999999999, dQuest: 999999999 };
const { router, game } = await createFakeApi(fixture);
await loadUi(router);
const { gga } = game;
const { bEngine } = await importRepo("src/cheats/core/globals.js");
const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
const { requestLimit } = await importRepo("src/ui/services/api.js");
const page = (await importRepo("src/ui/pages/account/storage/storage.js")).default;
const { art } = await importRepo("src/ui/services/gamePictures.js");
const [ME, OTHER] = gga.GetPlayersUsernames;
const THIRD = gga.GetPlayersUsernames[2];
const bagsOf = (name) => gga.PlayerDATABASE.h[name].h.InvBagsUsed.h;

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const classes = (node) => String(typeof node.attributes.class === "function" ? "" : node.attributes.class);
const byClass = (root, name) => elements(root).filter((node) => classes(node).split(" ").includes(name));
const rowOf = (root, item) => byClass(root, "account-row").find((row) => row.attributes["data-code"] === item);
const switchOf = (row) => elements(row).find((node) => node.attributes.role === "switch");
const wordsOf = (row) => text(byClass(row, "state-switch__words")[0]);
const noteOf = (row) => byClass(row, "account-row__note")[0];
const isOn = (row) => switchOf(row).attributes.checked;
// VanJS shows a change on the next turn of the event loop.
const shows = (work) => Promise.resolve(work).then(() => new Promise((resolve) => setTimeout(resolve)));
const flip = (row, on) => shows(switchOf(row).listeners.change({ target: { checked: on } }));
const openTab = (root, label) =>
    shows(
        elements(root)
            .find((node) => node.attributes.role === "tab" && text(node) === label)
            .listeners.click()
    );
const tray = (root) => text(byClass(root, "tabbed-list__tools-label")[0]);
const toolsOf = (root, index) => byClass(root, "tabbed-list__tab-tools")[index];
const useAll = (root, index) => elements(toolsOf(root, index)).find((node) => node.nodeName === "button");
const noteBeside = (root, index) => text(byClass(toolsOf(root, index), "tabbed-list__tools-note")[0]);
const press = (button) => shows(button.listeners.click({ preventDefault() {}, currentTarget: button }));
const refresh = (root) => elements(root).find((node) => node.nodeName === "button" && text(node) === "Refresh");
const opener = (root) => byClass(root, "character-picker__opener")[0];
const pickerOff = (root) => Boolean(opener(root).disabled ?? opener(root).attributes.disabled);
// The picker waits while a read or change runs, so a pick waits for it too.
const pick = async (root, name) => {
    await until(() => !pickerOff(root), "the picker to take a pick");
    await press(opener(root));
    await press(
        byClass(root, "pick-in-place__option").find(
            (node) => text(byClass(node, "pick-in-place__option-label")[0]) === name
        )
    );
};
// Mine again, once the page shows them.
const pickBack = async (root) => {
    await pick(root, ME);
    await until(() => isOn(rowOf(root, "InvBag6")) && !inTurnBusy(root), "my bags to show");
};
const inTurnBusy = (root) => refresh(root).attributes.disabled === true;
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) => classes(node).includes("is-hidden-until-ready"));

const open = async () => {
    const root = page.component();
    await until(() => pageRead(root) && rowOf(root, "InvBag1"), "the bags to load");
    return root;
};
// The commands the game ran, in order.
const ran = [];
const runCheat = game.page.cheat;
game.page.cheat = (action, on) => {
    ran.push(action);
    return runCheat(action, on);
};
// Answers the requests `match` picks only once `release()` is called; `count` says how many came.
const holdRequests = (t, match) => {
    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const held = { count: 0, release };
    globalThis.fetch = async (url, options) => {
        if (!match(String(url), options)) return realFetch(url, options);
        held.count++;
        const answer = await realFetch(url, options);
        await gate;
        return answer;
    };
    t.after(() => {
        release();
        globalThis.fetch = realFetch;
    });
    return held;
};

const root = await open();

test("each bag and chest is a row with its slots and a switch; the tray counts them and the slots", async () => {
    const bag = rowOf(root, "InvBag4");
    assert.equal(text(byClass(bag, "account-row__name")[0]), "Inventory Bag D");
    assert.equal(text(noteOf(bag)), "+2 slots");
    assert.equal(text(noteOf(rowOf(root, "InvBag1"))), "+1 slot");
    assert.deepEqual([isOn(bag), wordsOf(bag)], [true, "Used"]);
    const off = rowOf(root, "InvBag8");
    assert.deepEqual([isOn(off), wordsOf(off)], [false, ""]);
    assert.equal(tray(root), "All 30 bags · 8 used · 33 inventory slots");
    assert.equal(noteBeside(root, 0), "Uses every bag on every character.");
    await openTab(root, "Chests");
    assert.equal(tray(root), "All 48 chests · 12 used · 115 chest slots");
    assert.equal(byClass(toolsOf(root, 1), "tabbed-list__tools-note")[0].attributes.hidden, true, "nothing to add");
    await openTab(root, "Bags");
    assert.match(
        text(byClass(root, "account-tab-header__desc")[0]),
        /^Each character's inventory bags, and the storage chests every character shares\./
    );
    assert.equal(text(opener(root)), ME, "the one in play at first");
});

test("a bag switches on and off for the character in play only, with its slots", async () => {
    const row = rowOf(root, "InvBag8");
    await flip(row, true);
    assert.deepEqual([isOn(row), wordsOf(row)], [true, "Used"]);
    assert.equal(gga.InvBagsUsed.h[7], "2", "the number the game writes");
    assert.equal(bagsOf(OTHER)[7], undefined);
    assert.equal(tray(root), "All 30 bags · 9 used · 35 inventory slots");
    await flip(row, false);
    assert.deepEqual([isOn(row), 7 in gga.InvBagsUsed.h], [false, false]);
    assert.equal(tray(root), "All 30 bags · 8 used · 33 inventory slots");
});

test("a chest switches on and off", async () => {
    const row = rowOf(root, "InvStorage42");
    await flip(row, true);
    assert.deepEqual([isOn(row), gga.InvStorageUsed.h[41]], [true, "9"]);
    await flip(row, false);
    assert.deepEqual([isOn(row), 41 in gga.InvStorageUsed.h], [false, false]);
});

test("a bag every character shares says so, and goes on for all of them", async () => {
    const row = rowOf(root, "InvBag112");
    assert.equal(text(noteOf(row)), "+8 slots · Shared by every character.");
    await flip(row, true);
    assert.ok([ME, OTHER, THIRD].every((name) => 112 in bagsOf(name)));
    await flip(row, false);
    assert.ok([ME, OTHER, THIRD].every((name) => !(112 in bagsOf(name))));
});

test("a used bag the game would give back is locked, its reason under its name", async () => {
    const row = rowOf(root, "InvBag21");
    assert.equal(text(noteOf(row)), "+4 slots · Bought in the gem shop. The game adds it back.");
    assert.deepEqual([isOn(row), wordsOf(row), switchOf(row).attributes.disabled], [true, "Used", true]);
    const free = rowOf(root, "InvBag5");
    assert.deepEqual([switchOf(free).attributes.disabled, text(noteOf(free))], [false, "+2 slots"]);
    // The third gem shop bag: free to switch on, locked once it is.
    const third = rowOf(root, "InvBag23");
    assert.equal(text(noteOf(third)), "+4 slots · Shared by every character.");
    assert.equal(switchOf(third).attributes.disabled, false);
    await flip(third, true);
    assert.equal(switchOf(third).attributes.disabled, true);
    for (const name of [ME, OTHER, THIRD]) delete bagsOf(name)[22];
    delete gga.InvBagsUsed.h[22];
    await press(refresh(root));
    await until(() => !isOn(third), "the row to follow the game");
});

test("a refusal says why on its switch, changes nothing, and goes with the next flip that works", async () => {
    const row = rowOf(root, "InvBag6");
    const { InventoryOrder } = gga;
    const chest = gga.ChestOrder;
    gga.InventoryOrder = InventoryOrder.map((item, slot) => (slot < 33 ? "Copper" : item));
    gga.ChestOrder = Array(120).fill("Copper");
    await flip(row, false);
    assert.equal(wordsOf(row), "Needs room for 2 items first.");
    assert.deepEqual([isOn(row), gga.InvBagsUsed.h[5]], [true, 2]);
    gga.InventoryOrder = InventoryOrder;
    gga.ChestOrder = chest;
    await flip(row, false);
    assert.deepEqual([isOn(row), wordsOf(row)], [false, ""]);
    await flip(row, true);
});

test("one switch flipped back and forth quickly ends as last asked", async (t) => {
    const held = holdRequests(t, (url) => url.includes("/toggle"));
    const row = rowOf(root, "InvBag7");
    ran.length = 0;
    const first = flip(row, true);
    await until(() => held.count === 1, "the first command to leave");
    flip(row, false);
    flip(row, true);
    await flip(row, false);
    assert.equal(switchOf(row).attributes.checked, false, "the switch shows the newest flip");
    held.release();
    await first;
    assert.deepEqual(ran, [`bags on InvBag7 ${ME}`, `bags off InvBag7 ${ME}`], "for the character shown");
    assert.deepEqual([isOn(row), 6 in gga.InvBagsUsed.h, wordsOf(row)], [false, false, ""]);
});

test("switches flipped on several rows at once run one after the other, and none is lost", async () => {
    ran.length = 0;
    const items = ["InvBag7", "InvBag8", "InvBag100", "InvStorage20"];
    await Promise.all(items.map((item) => flip(rowOf(root, item), true)));
    const bags = ["InvBag7", "InvBag8", "InvBag100"].map((item) => `bags on ${item} ${ME}`);
    assert.deepEqual(ran, [...bags, "chests on InvStorage20"]);
    for (const item of items) assert.equal(isOn(rowOf(root, item)), true, item);
    await Promise.all(items.map((item) => flip(rowOf(root, item), false)));
    for (const item of items) assert.equal(isOn(rowOf(root, item)), false, item);
});

test("a read asked for before a flip that answers late doesn't put the old state back", async (t) => {
    const held = holdRequests(
        t,
        (url, options) => url.includes("computed/read") && options.body.includes("storage") && held.count === 0
    );
    const row = rowOf(root, "InvBag8");
    ran.length = 0;
    press(refresh(root));
    await until(() => held.count === 1, "the read to leave");
    const saving = flip(row, true);
    assert.deepEqual(ran, [], "the flip waits for the read");
    held.release();
    await saving;
    assert.deepEqual([isOn(row), 7 in gga.InvBagsUsed.h], [true, true]);
    await flip(row, false);
});

test("a command with no answer in time that landed anyway isn't called a failure", async (t) => {
    const { timeoutMs } = requestLimit;
    t.after(() => (requestLimit.timeoutMs = timeoutMs));
    const held = holdRequests(t, (url) => url.includes("/toggle"));
    requestLimit.timeoutMs = 300;
    const row = rowOf(root, "InvStorage30") ?? rowOf(root, "InvStorage31");
    await flip(row, true);
    assert.deepEqual([held.count, isOn(row), wordsOf(row)], [1, true, "Used"]);
    requestLimit.timeoutMs = timeoutMs;
    held.release();
    await flip(row, false);
});

test("a change that can't be read back says so, and the next try works", async (t) => {
    const read = game.page.readComputedValue;
    t.after(() => (game.page.readComputedValue = read));
    const row = rowOf(root, "InvStorage32");
    game.page.readComputedValue = (ns, ...rest) => (ns === "storage" ? { error: "gone" } : read(ns, ...rest));
    await flip(row, true);
    assert.equal(wordsOf(row), "Couldn't read it back. Refresh.");
    game.page.readComputedValue = read;
    await flip(row, true);
    assert.deepEqual([isOn(row), wordsOf(row)], [true, "Used"], "it was on already, which isn't a failure");
    await flip(row, false);
});

// The other character goes in play; the page gets mine back after the test.
const playOther = (t) => {
    const mine = gga.InvBagsUsed;
    t.after(async () => {
        gga.UserInfo[0] = ME;
        gga.InvBagsUsed = mine;
        await press(refresh(root));
        await until(() => isOn(rowOf(root, "InvBag6")), "my bags to show");
    });
    gga.UserInfo[0] = OTHER;
    gga.InvBagsUsed = gga.PlayerDATABASE.h[OTHER].h.InvBagsUsed;
};

test("another character in play: the bag shown still switches for the character shown, and Refresh keeps them", async (t) => {
    const row = rowOf(root, "InvBag8");
    playOther(t);
    await flip(row, true);
    assert.deepEqual([isOn(row), wordsOf(row)], [true, "Used"]);
    assert.deepEqual([7 in bagsOf(ME), 7 in bagsOf(OTHER)], [true, false], "my saved bags, not the one in play's");
    await press(refresh(root));
    await until(() => pageRead(root), "Refresh");
    assert.deepEqual([text(opener(root)), isOn(rowOf(root, "InvBag6"))], [ME, true], "still mine");
    await flip(rowOf(root, "InvBag8"), false);
    assert.equal(7 in bagsOf(ME), false);
});

test("the character in play changes just before the game runs a flip: it still goes on the character shown", async (t) => {
    const row = rowOf(root, "InvBag8");
    const run = game.page.cheat;
    t.after(() => (game.page.cheat = run));
    game.page.cheat = (...args) => {
        playOther(t);
        game.page.cheat = run;
        return run(...args);
    };
    await flip(row, true);
    assert.deepEqual([7 in bagsOf(ME), 7 in bagsOf(OTHER)], [true, false]);
    assert.deepEqual([wordsOf(row), isOn(row)], ["Used", true]);
    await flip(row, false);
});

test("another character picked: their bags show, and a switch changes theirs only, its items kept", async (t) => {
    t.after(() => pickBack(root));
    await pick(root, OTHER);
    await until(() => text(opener(root)) === OTHER && !isOn(rowOf(root, "InvBag6")), "their bags");
    assert.equal(isOn(rowOf(root, "InvBag4")), true, "the four bags they use");
    assert.equal(tray(root), "All 30 bags · 6 used · 29 inventory slots");
    ran.length = 0;
    const row = rowOf(root, "InvBag4");
    await flip(row, false);
    assert.deepEqual(ran, [`bags off InvBag4 ${OTHER}`]);
    assert.deepEqual([isOn(row), 3 in bagsOf(OTHER), 3 in gga.InvBagsUsed.h], [false, false, true]);
    assert.equal(tray(root), "All 30 bags · 5 used · 27 inventory slots");
    await flip(row, true);
    assert.deepEqual([isOn(row), bagsOf(OTHER)[3]], [true, "2"]);
});

test("a flip pressed on one character's rows, run once another's show, changes nothing and says so", async (t) => {
    t.after(() => pickBack(root));
    const held = holdRequests(
        t,
        (url, options) => url.includes("computed/read") && options.body.includes("storage") && held.count === 0
    );
    const row = rowOf(root, "InvBag8");
    await pick(root, OTHER);
    await until(() => held.count === 1, "the read for them to leave");
    const bag = flip(row, true);
    held.release();
    await bag;
    assert.equal(text(opener(root)), OTHER);
    assert.equal(wordsOf(rowOf(root, "InvBag8")), "Character changed. Refresh.", "said on the row now shown");
    assert.deepEqual([7 in bagsOf(OTHER), 7 in bagsOf(ME)], [false, false]);
});

test("a pick whose read fails leaves the picker on the rows shown, so a switch changes the character it names", async (t) => {
    const { readComputedValue } = game.page;
    t.after(async () => {
        game.page.readComputedValue = readComputedValue;
        delete gga.InvBagsUsed.h[7];
        await pickBack(root);
    });
    game.page.readComputedValue = (ns, ...rest) => {
        if (ns !== "storage") return readComputedValue(ns, ...rest);
        game.page.readComputedValue = readComputedValue;
        return { error: "gone" };
    };
    await pick(root, OTHER);
    await until(() => !pickerOff(root), "the failed read to end");
    assert.equal(text(opener(root)), ME, "still the one whose rows show");
    ran.length = 0;
    await flip(rowOf(root, "InvBag8"), true);
    assert.deepEqual(ran, [`bags on InvBag8 ${ME}`]);
    assert.deepEqual([7 in gga.InvBagsUsed.h, 7 in bagsOf(OTHER)], [true, false]);
});

test("the picker waits while a switch runs, as Refresh does", async (t) => {
    const held = holdRequests(t, (url) => url.includes("/toggle") && held.count === 0);
    const row = rowOf(root, "InvBag8");
    const saving = flip(row, true);
    await until(() => held.count === 1, "the command to leave");
    assert.deepEqual([pickerOff(root), refresh(root).attributes.disabled], [true, true]);
    held.release();
    await saving;
    await until(() => !pickerOff(root), "the picker to take picks again");
    await flip(row, false);
});

test("a flip without an answer isn't called done because the next character has that bag", async (t) => {
    const run = game.page.cheat;
    t.after(() => {
        game.page.cheat = run;
        delete bagsOf(OTHER)[7];
    });
    bagsOf(OTHER)[7] = "2";
    game.page.cheat = () => {
        playOther(t);
        return { ok: false, message: "No answer." };
    };
    await flip(rowOf(root, "InvBag8"), true);
    assert.equal(wordsOf(rowOf(root, "InvBag8")), "No answer.");
});

test("a shared bag refused after the character changed says why on the row now shown", async (t) => {
    await flip(rowOf(root, "InvBag112"), true);
    playOther(t); // its clean-up runs first, so the bag comes off with me in play
    const { InventoryOrder, ChestOrder } = gga;
    const others = [OTHER, THIRD].map((name) => [
        gga.PlayerDATABASE.h[name].h,
        gga.PlayerDATABASE.h[name].h.InventoryOrder,
    ]);
    const makeRoom = () => {
        Object.assign(gga, { InventoryOrder, ChestOrder });
        for (const [player, order] of others) player.InventoryOrder = order;
    };
    t.after(async () => {
        makeRoom();
        await flip(rowOf(root, "InvBag112"), false);
    });
    gga.InventoryOrder = Array(112).fill("Copper");
    gga.ChestOrder = Array(gga.ChestOrder.length).fill("Copper");
    for (const [player] of others) player.InventoryOrder = Array(112).fill("Copper");
    await flip(rowOf(root, "InvBag112"), false);
    assert.match(wordsOf(rowOf(root, "InvBag112")), /^Needs room for \d+ items first\.$/);
    assert.equal(isOn(rowOf(root, "InvBag112")), true);
    await press(refresh(root));
    await until(() => wordsOf(rowOf(root, "InvBag112")) === "Used", "Refresh to take the old reason away");
});

test("a bag flipped while a chest saves, the character in play changed: both land", async (t) => {
    const held = holdRequests(t, (url) => url.includes("/toggle") && held.count === 0);
    const chest = flip(rowOf(root, "InvStorage42"), true);
    await until(() => held.count === 1, "the chest's command to leave");
    const bag = flip(rowOf(root, "InvBag8"), true);
    playOther(t);
    held.release();
    await Promise.all([chest, bag]);
    assert.equal(isOn(rowOf(root, "InvStorage42")), true);
    assert.deepEqual([isOn(rowOf(root, "InvBag8")), 7 in bagsOf(OTHER), 7 in bagsOf(ME)], [true, false, true]);
    await flip(rowOf(root, "InvStorage42"), false);
    await flip(rowOf(root, "InvBag8"), false);
});

// The next command's read fails, `lost` the command's own answer too (it lands all the same).
const failNext = (t, { lost = false } = {}) => {
    const { readComputedValue, cheat } = game.page;
    t.after(() => Object.assign(game.page, { readComputedValue, cheat }));
    game.page.cheat = async (...args) => {
        game.page.cheat = cheat;
        game.page.readComputedValue = (ns, ...rest) => {
            if (ns !== "storage") return readComputedValue(ns, ...rest);
            game.page.readComputedValue = readComputedValue;
            return { error: "gone" };
        };
        const answer = await cheat(...args);
        return lost ? { ok: false, message: "No answer." } : answer;
    };
};

for (const lost of [false, true])
    test(`a bag switched off while its "on" saves is off, though ${lost ? "neither answer" : "no read"} came back`, async (t) => {
        failNext(t, { lost });
        const row = rowOf(root, "InvBag8");
        ran.length = 0;
        const saving = flip(row, true);
        await flip(row, false);
        await saving;
        assert.deepEqual(ran, [`bags on InvBag8 ${ME}`, `bags off InvBag8 ${ME}`]);
        assert.deepEqual([isOn(row), 7 in gga.InvBagsUsed.h, wordsOf(row)], [false, false, ""]);
    });

test("a bag switched on that can't be read back shows as on, with the reason", async (t) => {
    failNext(t);
    const row = rowOf(root, "InvBag8");
    await flip(row, true);
    assert.deepEqual([isOn(row), wordsOf(row)], [true, "Couldn't read it back. Refresh."]);
    await flip(row, false);
    assert.deepEqual([isOn(row), 7 in gga.InvBagsUsed.h, wordsOf(row)], [false, false, ""]);
});

test("no character in play: the page says so, and a chest's switch too", async (t) => {
    const { name } = bEngine.scene;
    t.after(() => (bEngine.scene.name = name));
    const other = await open();
    bEngine.scene.name = "PlayerSelect";
    const row = rowOf(root, "InvStorage42");
    await flip(row, true);
    assert.equal(wordsOf(row), "No character in play.");
    await press(useAll(other, 0));
    assert.equal(tray(other), "No character in play.");
    await openTab(other, "Chests");
    assert.match(tray(other), /^All 48 chests/, "said on the tab it was pressed on only");
    await openTab(other, "Bags");
    assert.equal(tray(other), "No character in play.", "until that Use all is tried again");
    const empty = page.component();
    await until(() => text(empty).includes("No character in play."), "the page to say why");
    assert.equal(pageRead(empty), false, "no rows");
    bEngine.scene.name = name;
    await press(refresh(empty));
    await until(() => pageRead(empty) && rowOf(empty, "InvBag1"), "Refresh to read it");
});

test("the search: the tray counts what it shows, and Use all waits, since it takes every one", (t) => {
    t.after(() => (searchHits.val = null));
    searchHits.val = new Set([rowOf(root, "InvBag1"), rowOf(root, "InvBag8")]);
    return until(() => tray(root).startsWith("2 matching"), "the tray to follow").then(() => {
        assert.equal(tray(root), "2 matching bags · 1 used · 33 inventory slots");
        assert.equal(useAll(root, 0).attributes.disabled, true);
        assert.equal(noteBeside(root, 0), "Clear the search to use all.");
    });
});

test("Use all on Chests uses every chest, then has nothing left to do", async () => {
    await openTab(root, "Chests");
    const button = useAll(root, 1);
    assert.equal(button.attributes.disabled, false);
    await press(button);
    assert.equal(Object.keys(gga.InvStorageUsed.h).length, 48);
    assert.ok([41, 100, 107].every((id) => id in gga.InvStorageUsed.h));
    assert.match(tray(root), /^All 48 chests · 48 used · \d+ chest slots$/);
    await until(() => useAll(root, 1).attributes["aria-disabled"] === "true", "Use all to rest");
    await openTab(root, "Bags");
});

test("Use all on Bags runs once on a double press, uses every bag on every character and says so", async (t) => {
    const held = holdRequests(t, (url) => url.includes("/toggle"));
    const button = useAll(root, 0);
    ran.length = 0;
    const first = press(button);
    press(button);
    // A bag switched on while it runs is on already when its turn comes.
    const flipped = flip(rowOf(root, "InvBag115"), true);
    await until(() => held.count === 1, "the command to leave");
    held.release();
    await Promise.all([first, flipped]);
    assert.deepEqual(ran, ["bags all"]);
    for (const name of [ME, OTHER, THIRD]) assert.equal(Object.keys(bagsOf(name)).length, 30, name);
    assert.equal(wordsOf(rowOf(root, "InvBag115")), "Used");
    assert.equal(tray(root), "Every character uses every bag now.");
    assert.equal(useAll(root, 0).attributes["aria-disabled"], "false", "another character may miss one later");
});

test("Use all on Bags that landed without an answer in time isn't a failure, one that missed a character is", async (t) => {
    const { timeoutMs } = requestLimit;
    t.after(() => (requestLimit.timeoutMs = timeoutMs));
    delete bagsOf(OTHER)[7];
    const held = holdRequests(t, (url) => url.includes("/toggle"));
    requestLimit.timeoutMs = 300;
    await press(useAll(root, 0));
    assert.equal(7 in bagsOf(OTHER), true);
    assert.equal(tray(root), "Every character uses every bag now.");
    held.release();

    const { cheat } = game.page;
    t.after(() => (game.page.cheat = cheat));
    game.page.cheat = () => ({ ok: false, message: "No answer." });
    delete bagsOf(OTHER)[7];
    await press(useAll(root, 0));
    assert.equal(tray(root), "No answer.", "every bag shown is used, but another character misses one");
    game.page.cheat = cheat;
    await press(useAll(root, 0));
});

test("the cap line shows only once the inventory is at the game's 112 slots", async (t) => {
    t.after(() => (fixture.computed._customBlock_Thingies.ExtraInventory = 0));
    assert.equal(noteBeside(root, 0), "Uses every bag on every character.", "89 slots");
    fixture.computed._customBlock_Thingies.ExtraInventory = 30;
    await press(refresh(root));
    await until(() => noteBeside(root, 0).includes("Past"), "the cap line");
    assert.equal(
        noteBeside(root, 0),
        "Uses every bag on every character. Past 112 inventory slots, more bags add nothing."
    );
    const again = await open();
    assert.equal(tray(again), "All 30 bags · 30 used · 112 inventory slots");
});

// Add, in each tray: the item pick, its amount and Add.
const addTool = (root, index) => byClass(toolsOf(root, index), "storage-add")[0];
const addButton = (root, index) =>
    elements(addTool(root, index)).find((node) => node.nodeName === "button" && text(node) === "Add");
const addField = (root, index) => elements(addTool(root, index)).find((node) => node.nodeName === "input");
const addList = (root, index) => byClass(toolsOf(root, index), "storage-add__list")[0];
const options = (root, index) => byClass(addList(root, index), "pick-in-place__option");
const searchItems = (root, index, words) =>
    shows(byClass(addList(root, index), "pick-in-place__search")[0].listeners.input({ target: { value: words } }));
// The list shows the first matches only, so the pick searches the item's name first.
const NAMES = { StoneW1: "Weapon Upgrade Stone I", Quest77: "Gold Pocketwatch", EquipmentRings13: "Silver Stopwatch", Brimstone1: "Brimstone Sword" }; // prettier-ignore
const pickItem = async (root, index, item) => {
    await press(byClass(addTool(root, index), "storage-add__item")[0]);
    await searchItems(root, index, NAMES[item]);
    await press(options(root, index).find((node) => node.attributes["data-id"] === item));
};
const typeAmount = (root, index, value) => shows(addField(root, index).listeners.input({ target: { value } }));
const addOff = (root, index) => addButton(root, index).attributes["aria-disabled"];
const chestHolds = (item) =>
    gga.ChestOrder.reduce((sum, name, slot) => sum + (name === item ? Number(gga.ChestQuantity[slot]) : 0), 0);
const inventoryHolds = (name, item) => {
    const { InventoryOrder: order, ItemQuantity: quantity } = gga.PlayerDATABASE.h[name].h;
    return order.reduce((sum, at, slot) => sum + (at === item ? Number(quantity[slot]) : 0), 0);
};
const trayFailed = (root) => classes(byClass(root, "tabbed-list__tools-label")[0]);

test("Add: an item picked by its game name, with its picture, goes in the chest in the amount typed", async () => {
    await openTab(root, "Chests");
    assert.equal(text(byClass(addTool(root, 1), "storage-add__item")[0]), "Item");
    assert.equal(addOff(root, 1), "true", "nothing to add before a pick");
    await press(byClass(addTool(root, 1), "storage-add__item")[0]);
    await searchItems(root, 1, "upgrade stone");
    const shown = options(root, 1).find((node) => node.attributes["data-id"] === "StoneW1");
    assert.equal(text(shown), "Weapon Upgrade Stone I");
    assert.equal(byClass(shown, "storage-item-icon").length, 1, "its picture's box");
    assert.ok(
        options(root, 1).every((node) => /upgrade stone/i.test(text(node))),
        "only what the search names"
    );
    // Pictures only for the options each draw shows (at most 60), never for each of the game's items.
    assert.ok(art.size <= 120, `${art.size} pictures asked for`);
    await searchItems(root, 1, "brimstone");
    assert.equal(text(options(root, 1)[0]), "Brimstone SwordNot out yet");
    await press(byClass(addTool(root, 1), "storage-add__item")[0]); // closes it
    await pickItem(root, 1, "StoneW1");
    assert.match(text(byClass(addTool(root, 1), "storage-add__item")[0]), /Weapon Upgrade Stone I$/);
    ran.length = 0;
    await typeAmount(root, 1, "1,500");
    await press(addButton(root, 1));
    await until(() => tray(root).startsWith("Added"), "the tray to say it");
    assert.deepEqual(ran, ["chests add StoneW1 1500"]);
    assert.equal(chestHolds("StoneW1"), 1500);
    assert.equal(tray(root), "Added 1,500 Weapon Upgrade Stone I to the chest.");
    await openTab(root, "Bags");
});

test("Add on Bags goes in the inventory of the character shown, named in the command", async () => {
    await pick(root, OTHER);
    await until(() => !inTurnBusy(root), "their bags to show");
    await pickItem(root, 0, "Quest77");
    await typeAmount(root, 0, "2");
    ran.length = 0;
    await press(addButton(root, 0));
    await until(() => tray(root).startsWith("Added"), "the add");
    assert.deepEqual(ran, [`bags add Quest77 2 ${OTHER}`]);
    assert.equal(inventoryHolds(OTHER, "Quest77"), 2);
    assert.equal(tray(root), `Added 2 Gold Pocketwatch to ${OTHER}'s inventory.`);
    await pickBack(root);
});

test("Add without room says so on the tray's line, changes nothing, and the next add that fits clears it", async (t) => {
    const order = gga.ChestOrder.slice();
    t.after(() => gga.ChestOrder.splice(0, order.length, ...order));
    gga.ChestOrder.fill("Copper", 0, gga.ChestSlotsOwned);
    await openTab(root, "Chests");
    await pickItem(root, 1, "EquipmentRings13");
    await typeAmount(root, 1, "1");
    await press(addButton(root, 1));
    await until(() => tray(root) === "No room in the chest.", "the reason");
    assert.match(trayFailed(root), /is-failure/);
    gga.ChestOrder.splice(0, order.length, ...order);
    await press(addButton(root, 1));
    await until(() => tray(root).startsWith("Added 1 Silver Stopwatch"), "the next add");
    assert.doesNotMatch(trayFailed(root), /is-failure/);
    await openTab(root, "Bags");
});

test("Add of an item that isn't out yet is refused with the game's reason, and an empty amount at the field", async () => {
    await openTab(root, "Chests");
    await pickItem(root, 1, "Brimstone1");
    await typeAmount(root, 1, "1");
    ran.length = 0;
    await press(addButton(root, 1));
    await until(() => tray(root) === "Brimstone Sword isn't out yet.", "the reason");
    assert.equal(chestHolds("Brimstone1"), 0);
    await pickItem(root, 1, "StoneW1");
    await typeAmount(root, 1, "");
    ran.length = 0;
    await press(addButton(root, 1));
    assert.deepEqual(ran, [], "nothing ran");
    await typeAmount(root, 1, "0");
    await press(addButton(root, 1));
    await until(() => tray(root) === "Add a whole number, 1 or more.", "the reason");
    await openTab(root, "Bags");
});

test("Add on a double press runs once; each press after it adds again", async (t) => {
    const held = holdRequests(t, (url) => url.includes("/toggle"));
    await openTab(root, "Chests");
    await pickItem(root, 1, "StoneW1");
    await typeAmount(root, 1, "3");
    const before = chestHolds("StoneW1");
    ran.length = 0;
    const first = press(addButton(root, 1));
    press(addButton(root, 1));
    await until(() => held.count === 1, "the command to leave");
    held.release();
    await first;
    await until(() => tray(root).startsWith("Added 3"), "the add");
    await press(addButton(root, 1));
    await until(() => ran.length === 2 && chestHolds("StoneW1") === before + 6, "the second add");
    assert.deepEqual(ran, ["chests add StoneW1 3", "chests add StoneW1 3"]);
    await openTab(root, "Bags");
});

test("Add that worked is done though the game changes the same count meanwhile", async (t) => {
    const { cheat } = game.page;
    t.after(() => (game.page.cheat = cheat));
    await openTab(root, "Chests");
    await pickItem(root, 1, "StoneW1");
    // The player takes or gets some between the counts: the add still went in.
    for (const [amount, meanwhile] of [
        ["5", -2],
        ["6", 3],
    ]) {
        game.page.cheat = async (...args) => {
            const answer = await cheat(...args);
            gga.ChestQuantity[gga.ChestOrder.indexOf("StoneW1")] += meanwhile;
            return answer;
        };
        await typeAmount(root, 1, amount);
        await press(addButton(root, 1));
        await until(() => tray(root).startsWith(`Added ${amount} `), "the add, called done");
        assert.doesNotMatch(trayFailed(root), /is-failure/);
    }
    await openTab(root, "Bags");
});

test("the item list can't be read: bags and chests still show, Add says so, and Refresh reads it", async (t) => {
    const read = game.page.readComputedValue;
    t.after(() => (game.page.readComputedValue = read));
    game.page.readComputedValue = (ns, name, ...rest) =>
        ns === "storage" && name === "items" ? { error: "gone" } : read(ns, name, ...rest);
    const again = await open();
    const opener = byClass(addTool(again, 0), "storage-add__item")[0];
    await until(() => text(opener) === "Couldn't read items. Refresh.", "Add to say it");
    assert.ok(rowOf(again, "InvBag4") && rowOf(again, "InvStorage42"));
    assert.equal(opener.attributes.disabled, true);
    game.page.readComputedValue = read;
    await press(refresh(again));
    await until(() => text(opener) === "Item", "Add to have its items");
    assert.equal(opener.attributes.disabled, false);
    await pickItem(again, 0, "StoneW1");
});

test("item pictures that came back empty are asked for again on Refresh", async (t) => {
    const { getGamePictures } = game.page;
    t.after(() => (game.page.getGamePictures = getGamePictures));
    await until(() => art.get("item:StoneW1") === null, "the picture the fake game doesn't have");
    const asked = [];
    game.page.getGamePictures = (kind, names) => {
        asked.push(...names);
        return getGamePictures(kind, names);
    };
    await press(refresh(root));
    await until(() => asked.includes("StoneW1"), "it to be asked again");
    assert.equal(new Set(asked).size, asked.length, "each once");
});

test("Add with no answer in time that landed isn't a failure; one that can't be read back says why", async (t) => {
    const { timeoutMs } = requestLimit;
    const read = game.page.readComputedValue;
    t.after(() => {
        requestLimit.timeoutMs = timeoutMs;
        game.page.readComputedValue = read;
    });
    const held = holdRequests(t, (url) => url.includes("/toggle"));
    requestLimit.timeoutMs = 300;
    await openTab(root, "Chests");
    await pickItem(root, 1, "StoneW1");
    await typeAmount(root, 1, "4");
    const before = chestHolds("StoneW1");
    await press(addButton(root, 1));
    await until(() => tray(root).startsWith("Added 4"), "the add, called done");
    assert.equal(chestHolds("StoneW1"), before + 4);
    let reads = 0;
    game.page.readComputedValue = (ns, name, ...rest) =>
        ns === "storage" && name === "held" && ++reads === 2 ? { error: "gone" } : read(ns, name, ...rest);
    await press(addButton(root, 1));
    await until(() => /is-failure/.test(trayFailed(root)), "the reason");
    assert.doesNotMatch(tray(root), /^Added/);
    held.release();
    await openTab(root, "Bags");
});

test("a merit's bag is locked on the others while the first character has it", async () => {
    gga.Tasks[2][0][0] = 5;
    gga.UserInfo[0] = OTHER;
    gga.InvBagsUsed = gga.PlayerDATABASE.h[OTHER].h.InvBagsUsed;
    const theirs = await open();
    const row = rowOf(theirs, "InvBag1");
    assert.equal(
        text(noteOf(row)),
        `+1 slot · A merit gives it to everyone while ${ME} has it. Switch it off there first.`
    );
    assert.equal(switchOf(row).attributes.disabled, true);
});

test("the menu: Storage follows Bundles, is found by the old words, and its commands leave the Cheats area", async () => {
    const { WORLDS, buildMenuTree, searchEntries, searchMenu } = await importRepo("src/ui/menu/menuModel.js");
    const { isPageCheat } = await importRepo("src/ui/menu/pageCheats.js");
    const { systems } = WORLDS.find((world) => world.id === "account");
    assert.equal(systems[systems.indexOf("Bundles") + 1], "Storage");
    const entries = searchEntries(buildMenuTree([page]));
    for (const query of ["storage", "inventory", "bags", "chests", "slots"])
        assert.ok(searchMenu(entries, query)[0]?.target.page === "account.storage", query);
    assert.ok(isPageCheat("bags all") && isPageCheat("chests on InvStorage1"));
});
