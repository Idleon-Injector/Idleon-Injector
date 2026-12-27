// Account › Storage's bags and storage chests on the fake game: a switch per bag (the picked character's) and per chest
// (shared), saving what the real "bags" and "chests" commands would write, and Use all for a whole tab.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
fixture.computed._customBlock_Thingies = { ExtraInventory: 0, ExtraStorage: 0 };
const { router, game } = await createFakeApi(fixture);
await loadUi(router);
const { gga } = game;
const { bEngine } = await importRepo("src/cheats/core/globals.js");
const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
const { fetchChanges, requestLimit } = await importRepo("src/ui/services/api.js");
const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
const { lineOf } = await importRepo("src/ui/services/changeWords.js");
const page = (await importRepo("src/ui/pages/account/storage/storage.js")).default;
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
const tileOf = (root, item) =>
    byClass(root, "press-tile").find((tile) => tile.attributes["data-search"].endsWith(` ${item}`));
/** Whether its tile is in colour, as it is while it's used. */
const inColour = (root, item) => !classes(tileOf(root, item)).split(" ").includes("is-bare");
const tileNote = (root, item) => text(byClass(tileOf(root, item), "press-tile__note")[0]);
/** Presses a bag or a chest; gives its right side. */
const rowOf = async (root, item) => {
    const tile = tileOf(root, item);
    if (!tile) return null;
    if (!classes(tile).split(" ").includes("is-open"))
        tile.listeners.click({ preventDefault() {}, currentTarget: tile, detail: 1 });
    const name = text(byClass(tile, "press-tile__name")[0]).replaceAll("\u00ad", ""); // where a long one breaks
    const shown = () =>
        byClass(root, "press-side__one").find(
            (side) => side.attributes.hidden === false && text(byClass(side, "press-head__name")[0]) === name
        );
    await until(shown, `${item} on the right`);
    return shown();
};
const switchOf = (row) => elements(row).find((node) => node.attributes.role === "switch");
const switchNote = (row) => byClass(row, "press-switch__note")[0];
/** Why its last flip failed, "" for nothing. */
const failOf = (row) => (classes(switchNote(row)).split(" ").includes("is-failed") ? text(switchNote(row)) : "");
const noteOf = (row) => [...byClass(row, "press-head__line").map(text), text(switchNote(row))].join(" · ");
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
/** What stands on the right with nothing pressed: the bags' (0) and the storage chests' (1). */
const restOf = (root, index) =>
    byClass(root, "press-lines").filter((node) => byClass(node, "press-stack").length)[index + 2];
const tray = (root, index = 0) =>
    [byClass(restOf(root, index), "press-head__name"), byClass(restOf(root, index), "press-head__line")]
        .map(([node]) => text(node))
        .join(" · ");
const useAll = (root, index) => elements(restOf(root, index)).find((node) => node.nodeName === "button");
const noteBeside = (root, index) => text(byClass(restOf(root, index), "storage-said")[0]);
const press = (button) => shows(button.listeners.click({ preventDefault() {}, currentTarget: button }));
const refresh = (root) => elements(root).find((node) => node.nodeName === "button" && text(node) === "Refresh");
const who = (root, name) => byClass(root, "picture-row__item").find((node) => node.attributes["data-id"] === name);
const chosen = (root) => byClass(root, "is-picked")[0]?.attributes["data-id"];
const pick = (root, name) => press(who(root, name));
// Mine again, once the page shows them.
const pickBack = async (root) => {
    await pick(root, ME);
    await until(() => inColour(root, "InvBag6") && !inTurnBusy(root), "my bags to show");
};
const inTurnBusy = (root) => refresh(root).attributes.disabled === true;
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) => classes(node).includes("is-hidden-until-ready"));

const open = async () => {
    const root = page.component();
    await until(() => pageRead(root) && tileOf(root, "InvBag1"), "the bags to load");
    return root;
};
// The changes the page asked the game for, in order ("on bags InvBag7 Name").
const ran = [];
const readFromGame = game.page.readComputedValue;
game.page.readComputedValue = (ns, name, args) => {
    if (name === "plan") ran.push(args.join(" "));
    return readFromGame(ns, name, args);
};
/** The next change the page asks for gets `answer`'s answer. */
const answerPlan = (t, answer) => {
    const { readComputedValue } = game.page;
    t.after(() => (game.page.readComputedValue = readComputedValue));
    game.page.readComputedValue = (...asked) => {
        if (asked[1] !== "plan") return readComputedValue(...asked);
        game.page.readComputedValue = readComputedValue;
        return answer(() => readComputedValue(...asked));
    };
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
    const bag = await rowOf(root, "InvBag4");
    assert.equal(text(byClass(bag, "press-head__name")[0]), "Inventory Bag D");
    assert.equal(noteOf(bag), `+2 slots · Only for ${ME} · Off moves its items to free slots or the chest.`);
    assert.equal(tileNote(root, "InvBag1"), "+1 slot");
    assert.deepEqual([isOn(bag), failOf(bag)], [true, ""]);
    const off = await rowOf(root, "InvBag8");
    assert.deepEqual([isOn(off), failOf(off)], [false, ""]);
    assert.equal(tray(root), "All 30 bags · 8 used · 33 slots");
    assert.match(text(restOf(root, 0)), /Use all\s*on every character/);
    await openTab(root, "Storage chests");
    assert.equal(tray(root, 1), "All 48 chests · 12 used · 115 slots");
    await openTab(root, "Bags");
    assert.equal(chosen(root), ME, "the one in play at first");
});

test("a bag switches on and off for the character in play only, with its slots", async () => {
    const row = await rowOf(root, "InvBag8");
    await flip(row, true);
    assert.deepEqual([isOn(row), failOf(row)], [true, ""]);
    assert.equal(gga.InvBagsUsed.h[7], "2", "the number the game writes");
    assert.equal(bagsOf(OTHER)[7], undefined);
    assert.equal(tray(root), "All 30 bags · 9 used · 35 slots");
    await flip(row, false);
    assert.deepEqual([isOn(row), 7 in gga.InvBagsUsed.h], [false, false]);
    assert.equal(tray(root), "All 30 bags · 8 used · 33 slots");
});

test("a bag switched off takes its slots from the Inventory tab too, without a Refresh", async () => {
    const slots = () => text(restOf(root, -1)).match(/of (\d+) slots full/)[1];
    const row = await rowOf(root, "InvBag8");
    await flip(row, true);
    await until(() => slots() === "35", "the inventory to follow");
    await flip(row, false);
    await until(() => slots() === "33", "the inventory to follow back");
});

test("a chest switches on and off", async () => {
    const row = await rowOf(root, "InvStorage42");
    await flip(row, true);
    assert.deepEqual([isOn(row), gga.InvStorageUsed.h[41]], [true, "9"]);
    await flip(row, false);
    assert.deepEqual([isOn(row), 41 in gga.InvStorageUsed.h], [false, false]);
});

test("a bag every character shares says so, and goes on for all of them", async () => {
    const row = await rowOf(root, "InvBag112");
    assert.equal(noteOf(row), "+8 slots · For every character · On gives the slots, without the item.");
    await flip(row, true);
    assert.ok([ME, OTHER, THIRD].every((name) => 112 in bagsOf(name)));
    await flip(row, false);
    assert.ok([ME, OTHER, THIRD].every((name) => !(112 in bagsOf(name))));
});

test("a used bag the game would give back is locked, its reason under its name", async () => {
    const row = await rowOf(root, "InvBag21");
    assert.equal(text(switchNote(row)), "Bought in the gem shop. The game adds it back.");
    assert.deepEqual([isOn(row), failOf(row), switchOf(row).attributes.disabled], [true, "", true]);
    const free = await rowOf(root, "InvBag5");
    assert.deepEqual(
        [switchOf(free).attributes.disabled, noteOf(free)],
        [false, `+2 slots · Only for ${ME} · Off moves its items to free slots or the chest.`]
    );
    // The third gem shop bag: free to switch on, locked once it is.
    const third = await rowOf(root, "InvBag23");
    assert.equal(noteOf(third), "+4 slots · For every character · On gives the slots, without the item.");
    assert.equal(switchOf(third).attributes.disabled, false);
    await flip(third, true);
    assert.equal(switchOf(third).attributes.disabled, true);
    for (const name of [ME, OTHER, THIRD]) delete bagsOf(name)[22];
    delete gga.InvBagsUsed.h[22];
    await press(refresh(root));
    await until(() => !isOn(third), "the row to follow the game");
});

test("a refusal says why on its switch, changes nothing, and goes with the next flip that works", async () => {
    const row = await rowOf(root, "InvBag6");
    const { InventoryOrder } = gga;
    const chest = gga.ChestOrder;
    gga.InventoryOrder = InventoryOrder.map((item, slot) => (slot < 33 ? "Copper" : item));
    gga.ChestOrder = Array(120).fill("Copper");
    await flip(row, false);
    assert.equal(failOf(row), "Needs room for 2 items first.");
    assert.deepEqual([isOn(row), gga.InvBagsUsed.h[5]], [true, 2]);
    gga.InventoryOrder = InventoryOrder;
    gga.ChestOrder = chest;
    await flip(row, false);
    assert.deepEqual([isOn(row), failOf(row)], [false, ""]);
    await flip(row, true);
});

test("one switch flipped back and forth quickly ends as last asked", async (t) => {
    const held = holdRequests(t, (url) => url.includes("/write-many"));
    const row = await rowOf(root, "InvBag7");
    ran.length = 0;
    const first = flip(row, true);
    await until(() => held.count === 1, "the first command to leave");
    flip(row, false);
    flip(row, true);
    await flip(row, false);
    assert.equal(switchOf(row).attributes.checked, false, "the switch shows the newest flip");
    held.release();
    await first;
    assert.deepEqual(ran, [`on bags InvBag7 ${ME}`, `off bags InvBag7 ${ME}`], "for the character shown");
    assert.deepEqual([isOn(row), 6 in gga.InvBagsUsed.h, failOf(row)], [false, false, ""]);
});

test("switches flipped on several rows at once run one after the other, and none is lost", async () => {
    ran.length = 0;
    const items = ["InvBag7", "InvBag8", "InvBag100", "InvStorage20"];
    const rows = [];
    for (const item of items) rows.push(await rowOf(root, item));
    await Promise.all(rows.map((row) => flip(row, true)));
    const bags = ["InvBag7", "InvBag8", "InvBag100"].map((item) => `on bags ${item} ${ME}`);
    assert.deepEqual(ran, [...bags, "on chests InvStorage20"]);
    for (const item of items) assert.equal(isOn(await rowOf(root, item)), true, item);
    await Promise.all(rows.map((row) => flip(row, false)));
    for (const item of items) assert.equal(isOn(await rowOf(root, item)), false, item);
});

test("a read asked for before a flip that answers late doesn't put the old state back", async (t) => {
    const held = holdRequests(
        t,
        (url, options) => url.includes("computed/read") && options.body.includes("storage") && held.count === 0
    );
    const row = await rowOf(root, "InvBag8");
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
    const held = holdRequests(t, (url) => url.includes("/write-many"));
    requestLimit.timeoutMs = 300;
    const row = (await rowOf(root, "InvStorage30")) ?? (await rowOf(root, "InvStorage31"));
    await flip(row, true);
    assert.deepEqual([held.count, isOn(row), failOf(row)], [1, true, ""]);
    requestLimit.timeoutMs = timeoutMs;
    held.release();
    await flip(row, false);
});

test("a change that can't be read back says so, and the next try works", async (t) => {
    const read = game.page.readComputedValue;
    t.after(() => (game.page.readComputedValue = read));
    const row = await rowOf(root, "InvStorage32");
    game.page.readComputedValue = (ns, ...rest) =>
        ns === "storage" && rest[0] !== "plan" ? { error: "gone" } : read(ns, ...rest);
    await flip(row, true);
    assert.equal(failOf(row), "Couldn't read it back. Refresh.");
    game.page.readComputedValue = read;
    await flip(row, true);
    assert.deepEqual([isOn(row), failOf(row)], [true, ""], "it was on already, which isn't a failure");
    await flip(row, false);
});

// The other character goes in play; the page gets mine back after the test.
const playOther = (t) => {
    const mine = gga.InvBagsUsed;
    t.after(async () => {
        gga.UserInfo[0] = ME;
        gga.InvBagsUsed = mine;
        await press(refresh(root));
        await until(() => inColour(root, "InvBag6"), "my bags to show");
    });
    gga.UserInfo[0] = OTHER;
    gga.InvBagsUsed = gga.PlayerDATABASE.h[OTHER].h.InvBagsUsed;
};

test("another character in play: the bag shown still switches for the character shown, and Refresh keeps them", async (t) => {
    const row = await rowOf(root, "InvBag8");
    playOther(t);
    await flip(row, true);
    assert.deepEqual([isOn(row), failOf(row)], [true, ""]);
    assert.deepEqual([7 in bagsOf(ME), 7 in bagsOf(OTHER)], [true, false], "my saved bags, not the one in play's");
    await press(refresh(root));
    await until(() => pageRead(root), "Refresh");
    assert.deepEqual([chosen(root), isOn(await rowOf(root, "InvBag6"))], [ME, true], "still mine");
    await flip(await rowOf(root, "InvBag8"), false);
    assert.equal(7 in bagsOf(ME), false);
});

test("the character in play changes just before the game runs a flip: it still goes on the character shown", async (t) => {
    const row = await rowOf(root, "InvBag8");
    answerPlan(t, (run) => {
        playOther(t);
        return run();
    });
    await flip(row, true);
    assert.deepEqual([7 in bagsOf(ME), 7 in bagsOf(OTHER)], [true, false]);
    assert.deepEqual([failOf(row), isOn(row)], ["", true]);
    await flip(row, false);
});

test("another character picked: their bags show, and a switch changes theirs only, its items kept", async (t) => {
    t.after(() => pickBack(root));
    await pick(root, OTHER);
    await until(() => chosen(root) === OTHER && !inColour(root, "InvBag6"), "their bags");
    assert.equal(isOn(await rowOf(root, "InvBag4")), true, "the four bags they use");
    assert.equal(tray(root), "All 30 bags · 6 used · 29 slots");
    ran.length = 0;
    const row = await rowOf(root, "InvBag4");
    await flip(row, false);
    assert.deepEqual(ran, [`off bags InvBag4 ${OTHER}`]);
    assert.deepEqual([isOn(row), 3 in bagsOf(OTHER), 3 in gga.InvBagsUsed.h], [false, false, true]);
    assert.equal(tray(root), "All 30 bags · 5 used · 27 slots");
    await flip(row, true);
    assert.deepEqual([isOn(row), bagsOf(OTHER)[3]], [true, "2"]);
});

test("a flip pressed on one character's rows, run once another's show, changes nothing and says so", async (t) => {
    t.after(() => pickBack(root));
    const held = holdRequests(
        t,
        (url, options) => url.includes("computed/read") && options.body.includes("storage") && held.count === 0
    );
    const row = await rowOf(root, "InvBag8");
    await pick(root, OTHER);
    await until(() => held.count === 1, "the read for them to leave");
    const bag = flip(row, true);
    held.release();
    await bag;
    assert.equal(chosen(root), OTHER);
    assert.equal(failOf(await rowOf(root, "InvBag8")), "Character changed. Refresh.", "said on the row now shown");
    assert.deepEqual([7 in bagsOf(OTHER), 7 in bagsOf(ME)], [false, false]);
});

test("a pick whose read fails leaves the picker on the rows shown, so a switch changes the character it names", async (t) => {
    const { readComputedValue } = game.page;
    t.after(async () => {
        game.page.readComputedValue = readComputedValue;
        delete gga.InvBagsUsed.h[7];
        await press(refresh(root)); // still mine
    });
    game.page.readComputedValue = (ns, ...rest) => {
        if (ns !== "storage") return readComputedValue(ns, ...rest);
        game.page.readComputedValue = readComputedValue;
        return { error: "gone" };
    };
    await pick(root, OTHER);
    await until(() => !inTurnBusy(root), "the failed read to end");
    assert.equal(chosen(root), ME, "still the one whose rows show");
    ran.length = 0;
    await flip(await rowOf(root, "InvBag8"), true);
    assert.deepEqual(ran, [`on bags InvBag8 ${ME}`]);
    assert.deepEqual([7 in gga.InvBagsUsed.h, 7 in bagsOf(OTHER)], [true, false]);
});

test("a character pressed while a switch runs shows once it ended, and the switch stays the first one's", async (t) => {
    const held = holdRequests(t, (url) => url.includes("/write-many") && held.count === 0);
    const row = await rowOf(root, "InvBag8");
    const saving = flip(row, true);
    await until(() => held.count === 1, "the command to leave");
    await pick(root, OTHER);
    assert.deepEqual([chosen(root), refresh(root).attributes.disabled], [ME, true]);
    assert.ok(classes(who(root, OTHER)).includes("is-next"), "the pressed one shows it's on its way");
    held.release();
    await saving;
    await until(() => chosen(root) === OTHER && !inTurnBusy(root), "the pressed one");
    assert.deepEqual([7 in gga.InvBagsUsed.h, 7 in bagsOf(OTHER)], [true, false]);
    await pickBack(root);
    await flip(await rowOf(root, "InvBag8"), false);
});

test("a flip without an answer isn't called done because the next character has that bag", async (t) => {
    t.after(() => delete bagsOf(OTHER)[7]);
    bagsOf(OTHER)[7] = "2";
    answerPlan(t, () => {
        playOther(t);
        return { error: "No answer." };
    });
    await flip(await rowOf(root, "InvBag8"), true);
    assert.equal(failOf(await rowOf(root, "InvBag8")), "No answer.");
});

test("a shared bag refused after the character changed says why on the row now shown", async (t) => {
    await flip(await rowOf(root, "InvBag112"), true);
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
        await flip(await rowOf(root, "InvBag112"), false);
    });
    gga.InventoryOrder = Array(112).fill("Copper");
    gga.ChestOrder = Array(gga.ChestOrder.length).fill("Copper");
    for (const [player] of others) player.InventoryOrder = Array(112).fill("Copper");
    await flip(await rowOf(root, "InvBag112"), false);
    assert.match(failOf(await rowOf(root, "InvBag112")), /^Needs room for \d+ items first\.$/);
    assert.equal(isOn(await rowOf(root, "InvBag112")), true);
    await press(refresh(root));
    await until(() => tileNote(root, "InvBag112") === "+8 slots", "Refresh to take the old reason away");
});

test("a bag flipped while a chest saves, the character in play changed: both land", async (t) => {
    const held = holdRequests(t, (url) => url.includes("/write-many") && held.count === 0);
    const chest = flip(await rowOf(root, "InvStorage42"), true);
    await until(() => held.count === 1, "the chest's command to leave");
    const bag = flip(await rowOf(root, "InvBag8"), true);
    playOther(t);
    held.release();
    await Promise.all([chest, bag]);
    assert.equal(isOn(await rowOf(root, "InvStorage42")), true);
    assert.deepEqual([isOn(await rowOf(root, "InvBag8")), 7 in bagsOf(OTHER), 7 in bagsOf(ME)], [true, false, true]);
    await flip(await rowOf(root, "InvStorage42"), false);
    await flip(await rowOf(root, "InvBag8"), false);
});

// The read after the next change fails, `lost` the change's own answer too (it lands all the same).
const failNext = (t, { lost = false } = {}) => {
    const { readComputedValue, writeGamePaths } = game.page;
    t.after(() => Object.assign(game.page, { readComputedValue, writeGamePaths }));
    game.page.writeGamePaths = (...args) => {
        game.page.writeGamePaths = writeGamePaths;
        game.page.readComputedValue = (ns, ...rest) => {
            if (ns !== "storage") return readComputedValue(ns, ...rest);
            game.page.readComputedValue = readComputedValue;
            return { error: "gone" };
        };
        const answer = writeGamePaths(...args);
        if (lost) throw new Error("No answer.");
        return answer;
    };
};

for (const lost of [false, true])
    test(`a bag switched off while its "on" saves is off, though ${lost ? "neither answer" : "no read"} came back`, async (t) => {
        failNext(t, { lost });
        const row = await rowOf(root, "InvBag8");
        ran.length = 0;
        const saving = flip(row, true);
        await flip(row, false);
        await saving;
        assert.deepEqual(ran, [`on bags InvBag8 ${ME}`, `off bags InvBag8 ${ME}`]);
        assert.deepEqual([isOn(row), 7 in gga.InvBagsUsed.h, failOf(row)], [false, false, ""]);
    });

test("a bag switched on that can't be read back shows as on, with the reason", async (t) => {
    failNext(t);
    const row = await rowOf(root, "InvBag8");
    await flip(row, true);
    assert.deepEqual([isOn(row), failOf(row)], [true, "Couldn't read it back. Refresh."]);
    await flip(row, false);
    assert.deepEqual([isOn(row), 7 in gga.InvBagsUsed.h, failOf(row)], [false, false, ""]);
});

test("no character in play: the page says so, and a chest's switch too", async (t) => {
    const { name } = bEngine.scene;
    t.after(() => (bEngine.scene.name = name));
    const other = await open();
    bEngine.scene.name = "PlayerSelect";
    const row = await rowOf(root, "InvStorage42");
    await flip(row, true);
    assert.equal(failOf(row), "No character in play.");
    await press(useAll(other, 0));
    assert.equal(noteBeside(other, 0), "No character in play.");
    await openTab(other, "Storage chests");
    assert.equal(noteBeside(other, 1), "", "said on the tab it was pressed on only");
    await openTab(other, "Bags");
    assert.equal(noteBeside(other, 0), "No character in play.", "until that Use all is tried again");
    const empty = page.component();
    await until(() => text(empty).includes("No character in play."), "the page to say why");
    assert.equal(pageRead(empty), false, "no rows");
    bEngine.scene.name = name;
    await press(refresh(empty));
    await until(() => pageRead(empty) && tileOf(empty, "InvBag1"), "Refresh to read it");
});

const newest = async () => (await fetchChanges()).actions[0];
/**
 * All the slots and what gives them, with the sizes the game works with now. A chest that grew stays as long, its new
 * slots locked: only the slots that are the player's count.
 */
const everything = () =>
    JSON.stringify([
        ...[gga.ChestOrder, gga.ChestQuantity, gga.ChestMap].map((list) => list.slice(0, gga.ChestSlotsOwned)),
        gga.ChestOrder.slice(gga.ChestSlotsOwned).filter((item) => item !== "LockedInvSpace"),
        [gga.InvStorageUsed, gga.ChestSlotsOwned],
        [gga.InventoryOrder, gga.ItemQuantity, gga.ItemMap, gga.InvBagsUsed, gga.InventorySlotsOwned],
        [OTHER, THIRD].map((name) => {
            const { InventoryOrder, ItemQuantity, ItemMap, InvBagsUsed } = gga.PlayerDATABASE.h[name].h;
            return [InventoryOrder, ItemQuantity, ItemMap, InvBagsUsed];
        }),
    ]);

test("a bag's switch stands in History, and its Undo takes the bag, its slots and the size back", async () => {
    const row = await rowOf(root, "InvBag8");
    // The sizes as the game has them once a character loaded.
    await flip(row, true);
    await flip(row, false);
    const before = everything();
    await flip(row, true);
    const { id, entries } = await newest();
    const line = lineOf(await newest(), { cheats: [] });
    assert.deepEqual(
        line.values.map(({ name, who, entry }) => [name, who, entry.slot]),
        [["Bags", ME, "InvBagsUsed"]]
    );
    assert.ok(entries.length > 1, "the slots it opened go with it");
    assert.notEqual(everything(), before);
    await undoAction(id);
    assert.equal(everything(), before);
    await press(refresh(root));
    await until(() => !isOn(row), "the switch to follow");
});

test("a bag's Undo is refused while something lies in a slot it gave", async () => {
    const row = await rowOf(root, "InvBag8");
    await flip(row, true);
    const { id, entries } = await newest();
    const { path } = entries.find(({ slot }) => slot.startsWith("InventoryOrder["));
    const slot = Number(path.match(/\d+/)[0]);
    gga.InventoryOrder[slot] = "Copper";
    gga.ItemQuantity[slot] = 3;
    await assert.rejects(undoAction(id), /changed since/);
    assert.deepEqual([gga.InventoryOrder[slot], 7 in gga.InvBagsUsed.h], ["Copper", true]);
    gga.InventoryOrder[slot] = "Blank";
    gga.ItemQuantity[slot] = 0;
    await undoAction(id);
    assert.equal(7 in gga.InvBagsUsed.h, false);
});

test("one bag undone, then another, with no game save between: both go back", async () => {
    // Undo puts back the live bags; the saved ones stay behind until the game saves.
    for (const item of ["InvBag103", "InvBag104"]) {
        const row = await rowOf(root, item);
        const wasOn = isOn(row);
        const before = everything();
        await flip(row, !wasOn);
        await undoAction((await newest()).id);
        assert.equal(everything(), before, item);
        await press(refresh(root));
        await until(() => isOn(row) === wasOn, "the switch to follow");
    }
});

test("a chest switched off with an item in its last slot: Undo brings the item back there", async () => {
    const row = await rowOf(root, "InvStorage42");
    await flip(row, true);
    const last = gga.ChestSlotsOwned - 1;
    const stats = { STR: 5 };
    gga.ChestOrder[last] = "EquipmentHats1";
    gga.ChestQuantity[last] = 1;
    gga.ChestMap[last] = { h: { ...stats } };
    const before = everything();
    await flip(row, false);
    assert.equal(gga.ChestOrder[last], "LockedInvSpace");
    await undoAction((await newest()).id);
    assert.equal(everything(), before);
    gga.ChestOrder[last] = "Blank";
    gga.ChestQuantity[last] = 0;
    gga.ChestMap[last] = { h: {} };
    await press(refresh(root));
    await until(() => isOn(row), "the switch to follow");
    await flip(row, false);
});

for (const [tab, index, name] of [
    ["Bags", 0, "Bags"],
    ["Storage chests", 1, "Storage chests"],
])
    test(`Use all on ${tab} is one line in History, and its Undo takes all of it back`, async () => {
        await openTab(root, tab);
        const before = everything();
        await press(useAll(root, index));
        await until(() => everything() !== before && !inTurnBusy(root), "all of them to be used");
        const { id, entries } = await newest();
        const { values } = lineOf(await newest(), { cheats: [] });
        const all = new Set(entries.map(({ path }) => path));
        assert.equal(all.size, entries.length, "each value once");
        assert.ok(values.every((value) => entries.length > 1 && value.entry.says.name === name));
        assert.deepEqual(
            values.map(({ after }) => after),
            index ? ["48 chests"] : gga.GetPlayersUsernames.map(() => "30 bags")
        );
        await undoAction(id);
        assert.equal(everything(), before);
        await press(refresh(root));
        await until(() => !inTurnBusy(root) && !/ (30|48) used/.test(tray(root, index)), "the page to follow");
        await openTab(root, "Bags");
    });

test("the search: the tray counts what it shows, and Use all waits, since it takes every one", (t) => {
    t.after(() => (searchHits.val = null));
    searchHits.val = new Set([tileOf(root, "InvBag1"), tileOf(root, "InvBag8")]);
    return until(() => tray(root).startsWith("2 matching"), "the tray to follow").then(() => {
        assert.equal(tray(root), "2 matching bags · 1 used · 33 slots");
        assert.equal(useAll(root, 0).attributes.disabled, true);
        assert.equal(noteBeside(root, 0), "Clear the search to use all.");
    });
});

test("Use all on Chests uses every chest, then has nothing left to do", async () => {
    await openTab(root, "Storage chests");
    const button = useAll(root, 1);
    assert.equal(button.attributes.disabled, false);
    await press(button);
    assert.equal(Object.keys(gga.InvStorageUsed.h).length, 48);
    assert.ok([41, 100, 107].every((id) => id in gga.InvStorageUsed.h));
    assert.match(tray(root, 1), /^All 48 chests · 48 used · \d+ slots$/);
    await until(() => useAll(root, 1).attributes["aria-disabled"] === "true", "Use all to rest");
    await openTab(root, "Bags");
});

test("Use all on Bags runs once on a double press, uses every bag on every character and says so", async (t) => {
    const held = holdRequests(t, (url) => url.includes("/write-many"));
    const button = useAll(root, 0);
    ran.length = 0;
    const first = press(button);
    press(button);
    // A bag switched on while it runs is on already when its turn comes.
    const flipped = flip(await rowOf(root, "InvBag115"), true);
    await until(() => held.count === 1, "the command to leave");
    held.release();
    await Promise.all([first, flipped]);
    assert.deepEqual(ran, ["all bags"]);
    for (const name of [ME, OTHER, THIRD]) assert.equal(Object.keys(bagsOf(name)).length, 30, name);
    assert.equal(failOf(await rowOf(root, "InvBag115")), "");
    assert.equal(noteBeside(root, 0), "Every character uses every bag now.");
    assert.equal(useAll(root, 0).attributes["aria-disabled"], "false", "another character may miss one later");
});

test("Use all with every bag used still opens the slots that are locked, and History says which", async () => {
    gga.ChestOrder[5] = "LockedInvSpace";
    await press(useAll(root, 0));
    await until(() => !inTurnBusy(root), "Use all to end");
    assert.equal(gga.ChestOrder[5], "Blank");
    const { title, change } = lineOf(await newest(), { cheats: [] });
    assert.deepEqual([title, change], ["Chest slot 6", { before: "Not yours yet", after: "Empty" }]);
    // One the game refuses doesn't count as done because the bags are used.
    gga.ChestOrder[5] = "LockedInvSpace";
    const { writeGamePaths } = game.page;
    game.page.writeGamePaths = (...asked) => {
        gga.ChestOrder[5] = "Copper";
        return writeGamePaths(...asked);
    };
    try {
        await press(useAll(root, 0));
    } finally {
        game.page.writeGamePaths = writeGamePaths;
    }
    assert.equal(noteBeside(root, 0), "It changed in the game. Look again.");
    gga.ChestOrder[5] = "Blank";
});

test("what Use all said goes once its Undo made it untrue", async () => {
    delete bagsOf(OTHER)[7];
    await press(useAll(root, 0));
    assert.equal(noteBeside(root, 0), "Every character uses every bag now.");
    await undoAction((await newest()).id);
    assert.equal(7 in bagsOf(OTHER), false);
    // Any change reads the switches again.
    const chest = await rowOf(root, "InvStorage42");
    await flip(chest, false);
    await until(() => noteBeside(root, 0) === "", "the line to go");
    await flip(chest, true);
    await press(useAll(root, 0));
});

test("Use all on Bags that landed without an answer in time isn't a failure, one that missed a character is", async (t) => {
    const { timeoutMs } = requestLimit;
    t.after(() => (requestLimit.timeoutMs = timeoutMs));
    delete bagsOf(OTHER)[7];
    const held = holdRequests(t, (url) => url.includes("/write-many"));
    requestLimit.timeoutMs = 300;
    await press(useAll(root, 0));
    assert.equal(7 in bagsOf(OTHER), true);
    assert.equal(noteBeside(root, 0), "Every character uses every bag now.");
    held.release();

    answerPlan(t, () => ({ error: "No answer." }));
    delete bagsOf(OTHER)[7];
    await press(useAll(root, 0));
    assert.equal(noteBeside(root, 0), "No answer.", "every bag shown is used, but another character misses one");
    await press(useAll(root, 0));
});

test("the cap line shows only once the inventory is at the game's 112 slots", async (t) => {
    t.after(() => (fixture.computed._customBlock_Thingies.ExtraInventory = 0));
    await press(refresh(root)); // takes back what the last Use all said
    await until(() => noteBeside(root, 0) === "", "no line at 89 slots");
    fixture.computed._customBlock_Thingies.ExtraInventory = 30;
    await press(refresh(root));
    await until(() => noteBeside(root, 0).includes("Past"), "the cap line");
    assert.equal(noteBeside(root, 0), "Past 112 inventory slots, more bags add nothing.");
    const again = await open();
    assert.equal(tray(again), "All 30 bags · 30 used · 112 slots");
});

test("a merit's bag is locked on the others while the first character has it", async () => {
    gga.Tasks[2][0][0] = 5;
    gga.UserInfo[0] = OTHER;
    gga.InvBagsUsed = gga.PlayerDATABASE.h[OTHER].h.InvBagsUsed;
    const theirs = await open();
    const row = await rowOf(theirs, "InvBag1");
    assert.equal(text(switchNote(row)), `A merit gives it to everyone while ${ME} has it. Switch it off there first.`);
    assert.equal(switchOf(row).attributes.disabled, true);
});

test("the two pages it was lead to their own tab", async () => {
    const { default: store } = await importRepo("src/ui/state/store.js");
    const { tabRequest } = await importRepo("src/ui/menu/pageRegistry.js");
    for (const [old, tab] of [
        ["account.storage-items", "chest"],
        ["account.storage", "bags"],
    ]) {
        // As the search kept it before the pages became one.
        store.openMenu({ world: "account", page: old });
        assert.deepEqual([store.app.menuPage, tabRequest.val?.tab], [page.id, tab]);
        assert.ok(page.tabs.some(({ id }) => id === tab));
    }
    store.openMenu({ world: "account", page: "account.storage", tab: "chests" });
    assert.equal(tabRequest.val.tab, "chests", "a tab of its own stays that tab");
});

test("the menu: Storage follows Bundles, is found by the old words, and its commands leave the Cheats area", async () => {
    const { WORLDS, buildMenuTree, searchEntries, searchMenu } = await importRepo("src/ui/menu/menuModel.js");
    const { isPageCheat } = await importRepo("src/ui/menu/pageCheats.js");
    const { systems } = WORLDS.find((world) => world.id === "account");
    assert.equal(systems[systems.indexOf("Bundles") + 1], "Storage");
    const entries = searchEntries(buildMenuTree([page]));
    for (const query of ["storage", "inventory", "bags", "chests", "slots"])
        assert.ok(searchMenu(entries, query)[0]?.target.page === "account.storage-tabs", query);
    assert.ok(isPageCheat("bags all") && isPageCheat("chests on InvStorage1"));
});
