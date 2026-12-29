// World 6 pages on the fake game (the game's real names and bonuses, world-6-game.mjs), driven the way the player drives
// them: each page is one sidebar entry with the game's screens as tabs, and every save lands where the game keeps it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressOne, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const FARMING = "src/ui/pages/world-6/farming/farming.js";
const SNEAKING = "src/ui/pages/world-6/sneaking/1-sneaking.js";
const SUMMONING = "src/ui/pages/world-6/summoning/1-summoning.js";
const SNEAKING_AUTOMATION = "src/ui/pages/automation/sneaking/sneaking.js";
const SUMMONING_AUTOMATION = "src/ui/pages/automation/summoning/summoning.js";
const BEANSTALK = "src/ui/pages/world-6/beanstalk/beanstalk.js";
const EMPEROR = "src/ui/pages/world-6/emperor/emperor.js";

// The automation tabs read the game again every few seconds while one runs; that timer mustn't keep the file running.
const setIntervalReal = globalThis.setInterval;
globalThis.setInterval = (...args) => setIntervalReal(...args).unref();
const fixture = fakeGameData();
const { router, game } = await createFakeApi(fixture);
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
globalThis.document.body = globalThis.document.createElement("body");
globalThis.document.body.appendChild = (child) => globalThis.document.body.append(child);
const gga = game.gga;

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
const byTag = (root, tag) => elements(root).filter((node) => node.nodeName === tag);
// An attribute as the page shows it now (VanJS binds a function for one that changes).
const attr = (node, name) =>
    typeof node.attributes[name] === "function" ? node.attributes[name]() : node.attributes[name];
const disabled = (node) => attr(node, "disabled") === true;

const pageRead = (root) =>
    byClass(root, "press-tile").length > 0 &&
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );
async function openPage(file) {
    const root = (await importRepo(file)).default.component();
    await until(() => pageRead(root), `${file} to load`);
    return root;
}
const tabNamed = (root, label) =>
    elements(root).find((node) => node.attributes.role === "tab" && text(node).trim().startsWith(label));
// The tab is found once, not once per node the search passes.
const paneOf = (root, label) => {
    const id = tabNamed(root, label).attributes["aria-controls"];
    return elements(root).find((node) => node.attributes.id === id);
};
const tilesIn = (pane) => byClass(pane, "press-tile");
const nameOf = (tile) => text(byClass(tile, "press-tile__name")[0]).replace(/\u00a0/g, " ");
const noteOf = (tile) => text(byClass(tile, "press-tile__note")[0]);
const names = (pane) => tilesIn(pane).map(nameOf);
const headings = (pane) => byClass(pane, "account-section__title").map(text);
// A page opened on one of its tabs: the tab's own pictures are its pane's. `put(name)` presses one of them.
const openPane = async (file, label) => {
    const root = await openPage(file);
    tabNamed(root, label).listeners.click({});
    await until(() => tilesIn(paneOf(root, label)).length > 0, `the ${label} tab`);
    return { root, pane: paneOf(root, label), put: (name) => pressOne(root, name) };
};
const click = (node) =>
    (node.listeners.click ?? node.onclick)({ preventDefault() {}, currentTarget: node, target: node, detail: 1 });
const buttonNamed = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const flip = ({ box }, on) => box.listeners.change({ target: { checked: on } });
const restOf = (root) => byClass(root, "press-values--all")[0];
const failWrites = () => {
    const real = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write")) throw new Error("Connection lost");
        return real(url, options);
    };
    return () => (globalThis.fetch = real);
};
const yes = (root) => click(byClass(root, "tabbed-list__yes")[0]);

const stateOf = (row) => /save-state--(\w+)/.exec(classes(byClass(row, "save-state")[0] ?? { attributes: {} }))?.[1];
const settled = (row) => until(() => ["success", "error"].includes(stateOf(row)), "the save to finish");
const fieldOf = (row) => byTag(row, "input").find((node) => node.attributes.role !== "switch");
const shown = (row) => String(fieldOf(row).attributes.value);
const capOf = (row) => {
    const cap = byClass(row, "number-input__cap")[0];
    return cap && !attr(cap, "hidden") ? text(cap.childNodes[0]) : "";
};
const focus = (input) => input.listeners.focus?.({ target: input });
const type = (input, value) => {
    input.value = String(value);
    input.listeners.input({ target: input });
};
const press = (row, input, key) => row.listeners.keydown({ key, target: input, preventDefault() {} });
const leave = (row, input, to = null) => {
    input.listeners.blur?.({ target: input, relatedTarget: to });
    row.listeners.focusout({ target: input, currentTarget: row, relatedTarget: to });
};
const typeAndEnter = (row, value, input = fieldOf(row)) => {
    focus(input);
    type(input, value);
    press(row, input, "Enter");
};

// Hold the requests to one route until released; `reached` says one arrived.
const hold = (route) => {
    const realFetch = globalThis.fetch;
    let release;
    let reached = false;
    const gate = new Promise((resolve) => (release = resolve));
    globalThis.fetch = async (url, options) => {
        if (String(url).includes(route)) {
            reached = true;
            await gate;
        }
        return realFetch(url, options);
    };
    return {
        reached: () => reached,
        release: () => {
            globalThis.fetch = realFetch;
            release();
        },
    };
};

// ---- The menu ----------------------------------------------------------------------------------------------------

test("World 6 has five systems; Sneaking's and Summoning's automation are in the Automation section", async () => {
    const { buildMenuTree, pageTitle } = await importRepo("src/ui/menu/menuModel.js");
    const pages = await Promise.all(
        [FARMING, SNEAKING, SNEAKING_AUTOMATION, SUMMONING, SUMMONING_AUTOMATION, BEANSTALK, EMPEROR].map(
            async (file) => (await importRepo(file)).default
        )
    );
    const tree = buildMenuTree(pages);
    const world = tree.find((entry) => entry.id === 6);
    assert.deepEqual(
        world.systems.map((system) => [system.name, system.pages.map((page) => pageTitle(page, system))]),
        [
            ["Farming", ["Farming"]],
            ["Sneaking", ["Sneaking"]],
            ["Summoning", ["Summoning"]],
            ["Beanstalk", ["Beanstalk"]],
            ["Emperor", ["Emperor"]],
        ]
    );
    assert.deepEqual(
        tree.find((entry) => entry.id === "automation").systems.map((system) => system.name),
        ["Sneaking", "Summoning"]
    );
    const tabsOf = (file) => pages.find((page) => page.id === file).tabs.map((tab) => tab.label);
    assert.deepEqual(tabsOf("w6.farming"), ["Plots", "Crop Depot", "Market", "Exotic Market", "Stickers"]);
    assert.deepEqual(tabsOf("w6.sneaking"), ["Ninja Knowledge", "Inventory", "Symbols", "Jade Emporium", "Charms"]);
    assert.deepEqual(tabsOf("w6.summoning"), ["Upgrades", "Essence", "Battles"]);
});

test("search finds each tab by its name and the old page names, and a hit opens the page on that tab", async () => {
    const { buildMenuTree, searchEntries, searchMenu } = await importRepo("src/ui/menu/menuModel.js");
    const pages = await Promise.all(
        [FARMING, SNEAKING, SUMMONING].map(async (file) => (await importRepo(file)).default)
    );
    const entries = searchEntries(buildMenuTree(pages));
    for (const [query, label, page, tab] of [
        ["depo", "Crop Depot", "w6.farming", "depot"],
        ["night market", "Market", "w6.farming", "market"],
        ["organic labels", "Exotic Market", "w6.farming", "exotic"],
        ["land rank database", "Plots", "w6.farming", "plots"],
        ["sneaking upgrades", "Ninja Knowledge", "w6.sneaking", "knowledge"],
        ["pristine charms", "Charms", "w6.sneaking", "charms"],
        ["omnijade", "Ninja Knowledge", "w6.sneaking", "knowledge"],
        ["symbols", "Symbols", "w6.sneaking", "symbols"],
        ["charm slots", "Symbols", "w6.sneaking", "symbols"],
        ["gold charms", "Inventory", "w6.sneaking", "items"],
        ["endless", "Battles", "w6.summoning", "battles"],
    ]) {
        const hit = searchMenu(entries, query)[0];
        assert.equal(hit.label, label, `"${query}" finds ${label}`);
        assert.deepEqual(hit.target, { world: 6, page, tab }, `"${query}" opens ${label}`);
    }
});

test("names keep the game's Roman numerals and short words; a bonus loses its number with its by, to and x", async () => {
    const { bonusText, normalCase } = await importRepo("src/ui/components/views/account/accountShared.js");
    assert.equal(normalCase("SPROUTLUCK_III"), "Sproutluck III");
    assert.equal(normalCase("GENEOLOGY_IV"), "Geneology IV");
    assert.equal(normalCase("Grand_Stone"), "Grand Stone");
    assert.equal(
        bonusText("Increases_next_crop_chance_by_+{%_per_rank_of_the_land_plot"),
        "Increases next crop chance per rank of the land plot"
    );
    assert.equal(
        bonusText("Each_Ninja_Knowledge_upgrade_costs_}x_less_every_100th_level_it_has!"),
        "Each Ninja Knowledge upgrade costs less every 100th level it has!"
    );
    assert.equal(
        bonusText("Raise_the_max_LV_of_Kunai_found_to_+{,_also_increases_rarity_of_Kunai_found."),
        "Raise the max LV of Kunai found, also increases rarity of Kunai found"
    );
    // A number half written before its place goes whole ("gives 1.x more" was left of it).
    assert.equal(bonusText("Your_weapon_gives_1.{x_more_Weapon_Power."), "Your weapon gives more Weapon Power");
    assert.equal(bonusText("All_players_deal_1.}x_more_damage._A_joke."), "All players deal more damage");
    assert.equal(
        bonusText("boosts_adjacent_cell_SPD_by_+0.{x_more_than_before"),
        "Boosts adjacent cell SPD more than before"
    );
    // With the number the game writes there, it is the game's own sentence.
    assert.equal(
        bonusText("Your_weapon_gives_1.{x_more_Weapon_Power._A_joke.", "25"),
        "Your weapon gives 1.25x more Weapon Power"
    );
    assert.equal(bonusText("All_players_deal_1.}x_more_damage.", 5), "All players deal 1.5x more damage");
    assert.equal(bonusText("+{%_Total_Defence", 10), "+10% Total Defence");
    assert.equal(bonusText("Doubles_all_bonuses.", "1"), "Doubles all bonuses");
});

// ---- Farming -----------------------------------------------------------------------------------------------------

test("Crop Depot: crops sit under their seed's group, and an amount saves to the depot", async () => {
    const { pane, put } = await openPane(FARMING, "Crop Depot");
    assert.deepEqual(
        headings(pane),
        ["Basic", "Earthy", "Bulbo", "Sushi", "Mushie", "Glassy", "Medal"],
        "the game's seeds, in its order"
    );
    const { one, rows } = await put("Carrot");
    assert.match(text(one), /Earthy 1/, "the wiki's name, its seed and place under it");
    assert.ok(names(pane).includes("Sushi 9"), "a crop the wiki only numbers keeps its seed and place");
    typeAndEnter(rows[0], 4321);
    await settled(rows[0]);
    assert.equal(gga.FarmCrop.h[21], 4321, "Earthy's first crop is crop 21");
});

test("Crop Depot: Undo of a crop the depot never held, typed or by Set all, takes it out again", async (t) => {
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const held = { ...gga.FarmCrop.h };
    t.after(() => (gga.FarmCrop.h = held));
    gga.FarmCrop.h = { 1: 3 };
    const { put } = await openPane(FARMING, "Crop Depot");
    const latest = async () => (await fetchChanges()).actions[0];
    const known = (await latest())?.id;
    const { rows } = await put("Carrot");
    typeAndEnter(rows[0], 12);
    await until(async () => (await latest())?.id !== known && gga.FarmCrop.h[21] === 12, "the crop saved");
    await undoAction((await latest()).id);
    assert.deepEqual({ ...gga.FarmCrop.h }, { 1: 3 }, "typed");
    const rest = restOf((await openPane(FARMING, "Crop Depot")).root);
    type(byTag(rest, "input")[0], 20); // raises all, so nothing asks
    click(buttonNamed(rest, "Set all"));
    await until(() => gga.FarmCrop.h[0] === 20, "all set");
    await undoAction((await latest()).id);
    assert.deepEqual({ ...gga.FarmCrop.h }, { 1: 3 }, "Set all: the game counts the crops in it");
});

test("Market: the Day and Night Market are groups; a pressed upgrade says the game's bonus", async () => {
    const { pane, put } = await openPane(FARMING, "Market");
    assert.deepEqual(headings(pane), ["Day Market", "Night Market"]);
    assert.match(text((await put("Land Plots")).one), /extra plots of land to plant crops in/);
    assert.ok(names(pane).includes("Evolution GMO"), "the game's GMO keeps its capitals");
});

test("Market: a level above its cap shows as the game holds it, and Max brings it down to the cap", async () => {
    gga.FarmUpg[2] = 99;
    const { put } = await openPane(FARMING, "Market");
    const { rows, tile } = await put("Land Plots");
    const row = rows[0];
    assert.equal(shown(row), "99");
    assert.equal(capOf(row), "/ 20");
    click(buttonNamed(row, "Max"));
    await settled(row);
    assert.equal(stateOf(row), "success");
    assert.equal(gga.FarmUpg[2], 20);
    assert.match(noteOf(tile), /20/, "its picture follows");
});

test("Exotic Market: the game's placeholders stay out; a level saves", async () => {
    const { pane, put } = await openPane(FARMING, "Exotic Market");
    assert.equal(names(pane).length, 60, "60 upgrades, without the 20 NAME_MAGNI placeholders");
    assert.ok(!names(pane).some((name) => /Name Magni/i.test(name)));
    const { rows } = await put("Sproutluck III");
    typeAndEnter(rows[0], 44);
    await settled(rows[0]);
    assert.equal(gga.FarmUpg[22], 44);
});

test("Exotic Market: Organic puts a label on and takes it off, and says how many are used", async (t) => {
    const before = [...gga.Spelunk[50]];
    t.after(() => (gga.Spelunk[50] = before));
    const { put } = await openPane(FARMING, "Exotic Market");
    const { one, tile, switches } = await put("Sproutluck I");
    await flip(switches.Organic, true);
    await until(() => gga.Spelunk[50].includes(0), "the label to save");
    await until(() => /4 of 4 Organic Labels used/.test(text(one)), "the count");
    assert.match(noteOf(tile), /Organic/, "its picture says it");
    await flip(switches.Organic, false);
    await until(() => !gga.Spelunk[50].includes(0), "the label to come off");
    await until(() => !/Organic/.test(noteOf(tile)), "its picture to follow");
});

test("Exotic Market: two labels put on at once both land (the labels are one list in the game)", async (t) => {
    const before = [...gga.Spelunk[50]];
    t.after(() => (gga.Spelunk[50] = before));
    const { put } = await openPane(FARMING, "Exotic Market");
    const first = (await put("Sproutluck I")).switches.Organic;
    const second = (await put("Sproutluck IV")).switches.Organic;
    const writes = hold("/write");
    const flips = [flip(first, true), flip(second, true)];
    await until(writes.reached, "the first label's write");
    writes.release();
    await Promise.all(flips);
    await until(() => gga.Spelunk[50].includes(0) && gga.Spelunk[50].includes(3), "both labels");
    assert.equal(gga.Spelunk[50].length, before.length + 2);
});

test("Exotic Market: a label the game refuses is said on the right and on its picture, until it saves", async (t) => {
    const before = [...gga.Spelunk[50]];
    t.after(() => (gga.Spelunk[50] = before));
    const { put } = await openPane(FARMING, "Exotic Market");
    const { tile, switches } = await put("Sproutluck II");
    const works = failWrites();
    try {
        await flip(switches.Organic, true);
        await until(() => /Not saved|May have saved/.test(noteOf(tile)), "the picture to say it");
        assert.match(switches.Organic.note(), /Connection lost/);
    } finally {
        works();
    }
    assert.deepEqual(gga.Spelunk[50], before);
    await flip(switches.Organic, true);
    await until(() => gga.Spelunk[50].includes(1), "the label on a second try");
    await until(() => !/saved/i.test(noteOf(tile)), "the next success to clear it");
});

test("Stickers: the game's stickers without its placeholders, and an amount saves", async () => {
    const { pane, put } = await openPane(FARMING, "Stickers");
    assert.equal(names(pane).length, 7);
    const { rows } = await put("Mega Mongo Sticker");
    typeAndEnter(rows[0], 9);
    await settled(rows[0]);
    assert.equal(gga.Research[9][0], 9);
});

// ---- Sneaking ----------------------------------------------------------------------------------------------------

test("Ninja Knowledge: the placeholder stays out, a pressed one says its bonus, and a level saves", async () => {
    const { pane, put } = await openPane(SNEAKING, "Ninja Knowledge");
    assert.ok(!names(pane).includes("Name"), "row 9 is the game's placeholder");
    const { one, rows } = await put("Way of Haste");
    assert.match(text(one), /Action speed/i);
    typeAndEnter(rows.Level, 7);
    await settled(rows.Level);
    assert.equal(gga.Ninja[103][4], 7);
});

test("Funeral Flowers has the flowers on each floor", async (t) => {
    const { put } = await openPane(SNEAKING, "Ninja Knowledge");
    const { rows } = await put("Funeral Flowers");
    t.after(() => (gga.Spelunk[15] = []));
    typeAndEnter(rows["Floor 3"], 250);
    await settled(rows["Floor 3"]);
    assert.equal(gga.Spelunk[15][2], 250);
    assert.equal(rows["Floor 13"], undefined, "the game has 12 floors");
});

test("Inventory: a level saves, an item goes and comes back, and one is put into an empty slot", async (t) => {
    const slots = structuredClone(gga.Ninja.slice(60, 100));
    t.after(() => slots.forEach((slot, i) => (gga.Ninja[60 + i] = slot)));
    const { root, pane, put } = await openPane(SNEAKING, "Inventory");
    assert.deepEqual(names(pane), ["Ninja Log", "Gold Coin", "Aquamarine", "Wig Bandana", "Empty slot"]);
    assert.match(text(root), /All 3 items with a level/, "what a number for all changes, not every slot");
    const { one, rows } = await put("Gold Coin");
    assert.match(text(one), /all ninjas find 1\.\d+x Jade Coins/, "its bonus at that level");
    typeAndEnter(rows.Level, 60);
    await settled(rows.Level);
    assert.deepEqual(gga.Ninja[61], ["NjTr9", 60]);
    const press = async (label) => {
        await until(() => buttonNamed(root, label), `the ${label} button`);
        click(buttonNamed(root, label));
    };
    await press("Remove");
    await until(() => gga.Ninja[61][0] === "Blank" && /Gold Coin removed/.test(text(root)), "the slot to be empty");
    assert.deepEqual(gga.Ninja[61], ["Blank", 0]);
    await press("Undo");
    await until(() => gga.Ninja[61][0] === "NjTr9", "the item to be back");
    assert.deepEqual(gga.Ninja[61], ["NjTr9", 60]);
    await until(() => buttonNamed(root, "Remove"), "the page to show it again");
    // The player swaps two items in the game while the page is open: neither the level nor Remove lands on the other one.
    const { rows: stale } = await put("Gold Coin");
    gga.Ninja[61] = ["NjGem0", 5];
    typeAndEnter(stale.Level, 99);
    await until(() => /It changed in the game\. Refresh\./.test(text(root)), "the level to be refused");
    assert.deepEqual(gga.Ninja[61], ["NjGem0", 5]);
    await press("Remove");
    await until(() => /The slot changed\. Look again\./.test(text(root)), "Remove to be refused");
    assert.deepEqual(gga.Ninja[61], ["NjGem0", 5]);
    // Nor does Undo of a level, on another item that is at the level it saved.
    gga.Ninja[61] = ["NjTr9", 60];
    await click(buttonNamed(root, "Refresh"));
    const { rows: again } = await put("Gold Coin");
    typeAndEnter(again.Level, 75);
    await settled(again.Level);
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const saved75 = ({ entries }) => entries.some(({ path, after }) => /Ninja\[61\]\[1\]$/.test(path) && after === 75);
    let typed;
    await until(async () => (typed = (await fetchChanges()).actions.find(saved75)), "the change in History");
    gga.Ninja[61] = ["NjGem0", 75];
    await assert.rejects(undoAction(typed.id), /changed since/);
    assert.deepEqual(gga.Ninja[61], ["NjGem0", 75]);
    gga.Ninja[61] = ["NjTr9", 75];
    await undoAction(typed.id);
    assert.deepEqual(gga.Ninja[61], ["NjTr9", 60]);
    gga.Ninja[61] = ["NjTr9", 60];
    await put("Empty slot");
    assert.doesNotMatch(text(root), /Straw Hat|Nothing/, "only what the game has and drops");
    await press("Wood NunchakuWeapons");
    await until(() => gga.Ninja[64][0] !== "Blank", "the item to be in the slot");
    assert.deepEqual(gga.Ninja[64], ["NjWep0", 60], "at the best level the ninjas find one at");
});

const symbolsTab = async (t) => {
    const before = structuredClone(gga.Spelunk[14]);
    t.after(() => (gga.Spelunk[14] = before));
    const open = await openPane(SNEAKING, "Symbols");
    return { ...open, before };
};

test("Symbols: a tile for each charm slot of a freed ninja, each at its own place in the game's list", async (t) => {
    const { pane, put, before } = await symbolsTab(t);
    const tiles = names(pane);
    assert.equal(tiles.length, 20, "ten freed ninjas, two charm slots each");
    assert.deepEqual(tiles.slice(0, 3), ["Lumi_Main, slot 1", "Lumi_Main, slot 2", "Lumi_Alt, slot 1"]);
    assert.ok(!tiles.some((name) => /Beasty/.test(name)), "not the one still tied up");
    assert.deepEqual(tilesIn(pane).slice(0, 5).map(noteOf), ["3 / 7", "1 / 7", "2 / 7", "0 / 7", "7 / 7"]);
    const { one } = await put("Lumi_Main, slot 2");
    assert.match(text(one), /Charms here give 1\.5x their bonus/);
    assert.match(text(one), /Gold Coin is in it/);
    assert.match(text((await put("Lumi_Alt, slot 2")).one), /their normal bonus.*No charm in it/);
    // Every number lands at 2 * ninja + slot, by the game's own sum (ItemIDtoSymbolLVID), and nowhere else.
    const idOf = (slot) => Math.round(slot - 14) - 2 * Math.floor((slot - 14) / 4);
    const wanted = [...before];
    for (const [i, name] of tiles.entries()) {
        const { rows } = await put(name);
        const value = (i * 3 + 1) % 8;
        typeAndEnter(rows.Level, value);
        await until(() => shown(rows.Level) === String(value) && stateOf(rows.Level) !== "saving", name);
        wanted[idOf(14 + 4 * Math.floor(i / 2) + (i % 2))] = value;
        await until(() => gga.Spelunk[14][i] === value, `${name} in the game`);
    }
    assert.deepEqual(gga.Spelunk[14], wanted);
});

test("Symbols: 0 and 7 save, 8 and text don't, a failed save says why, and the ninja's bonuses are counted again", async (t) => {
    const { root, put } = await symbolsTab(t);
    const { rows } = await put("Lumi_Alt, slot 1");
    const maps = gga.DNSM.h;
    Object.assign(maps, { NJbonusMap0: 1, NJbonusMap1: 1 });
    t.after(() => [delete maps.NJbonusMap0, delete maps.NJbonusMap1]);
    for (const value of [7, 0]) {
        typeAndEnter(rows.Level, value);
        await until(() => gga.Spelunk[14][2] === value && stateOf(rows.Level) === "success", `${value} to save`);
    }
    assert.deepEqual([maps.NJbonusMap0, "NJbonusMap1" in maps], [1, false], "only this ninja's are cleared");
    for (const value of ["8", "abc", "-1"]) {
        typeAndEnter(rows.Level, value);
        await new Promise((resolve) => setTimeout(resolve, 30));
        assert.equal(gga.Spelunk[14][2], 0, `${value} isn't saved`);
    }
    typeAndEnter(rows.Level, "2.6");
    await until(() => gga.Spelunk[14][2] === 3 && stateOf(rows.Level) === "success", "a whole level");
    const works = failWrites();
    try {
        typeAndEnter(rows.Level, 5);
        await until(() => /Connection lost/.test(text(root)), "the reason");
    } finally {
        works();
    }
    assert.equal(gga.Spelunk[14][2], 3);
});

test("Symbols: Max all raises every freed ninja's slots and nothing else; Undo puts them back", async (t) => {
    const { root, before } = await symbolsTab(t);
    const rest = restOf(root);
    assert.match(text(rest), /All 20 charm slots/);
    click(buttonNamed(rest, "Max all"));
    await until(() => gga.Spelunk[14].slice(0, 20).every((level) => level === 7), "every slot at 7");
    assert.deepEqual(gga.Spelunk[14].slice(20), before.slice(20));
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const isMax = ({ entries }) => entries.filter(({ path }) => /Spelunk\[14\]/.test(path)).length > 1;
    let maxed;
    await until(async () => (maxed = (await fetchChanges()).actions.find(isMax)), "Max all in History");
    gga.DNSM.h.NJbonusMap0 = 1;
    await undoAction(maxed.id);
    assert.deepEqual(gga.Spelunk[14], before);
    assert.ok(!("NJbonusMap0" in gga.DNSM.h), "Undo counts the bonuses again too");
});

test("Inventory: a charm has its slot's symbol level, which its bonus counts and Remove leaves with the slot", async (t) => {
    const before = structuredClone([gga.Ninja.slice(60, 100), gga.Spelunk[14]]);
    t.after(() => {
        before[0].forEach((slot, i) => (gga.Ninja[60 + i] = slot));
        gga.Spelunk[14] = before[1];
        delete gga.DNSM.h.NJbonusPerms;
    });
    const { root, pane, put } = await openPane(SNEAKING, "Inventory");
    const noteNow = (name) => noteOf(tilesIn(pane).find((tile) => nameOf(tile) === name)).replace(/\u00a0/g, " ");
    assert.deepEqual(["Ninja Log", "Gold Coin", "Aquamarine"].map(noteNow), ["Lv 30", "Lv 12 · Symbol 3", "Lv 5"]);
    assert.deepEqual(
        Object.keys((await put("Aquamarine")).rows).filter((key) => /Symbol/.test(key)),
        []
    );
    assert.match(text((await put("Ninja Log")).one), /Only Gold charms use it here/);
    const { one, rows } = await put("Gold Coin");
    assert.match(text(one), /The symbol level stays with the slot\.(?! Only)/);
    // Gold Coin at level 12: 5 + 100 * 12 / 62 + 100 * 12 / 912, and half of that more for each symbol level.
    const gives = (symbol) => (1 + ((5 + 1200 / 62 + 1200 / 912) * (1 + symbol / 2)) / 100).toFixed(2);
    assert.ok(text(one).includes(`find ${gives(3)}x Jade Coins`), text(one));
    gga.DNSM.h.NJbonusPerms = 1;
    typeAndEnter(rows["Symbol level"], 7);
    await until(() => gga.Spelunk[14][25] === 7 && stateOf(rows["Symbol level"]) === "success", "the symbol level");
    assert.ok(!("NJbonusPerms" in gga.DNSM.h), "the Gold charms are counted again");
    assert.ok(text(one).includes(`find ${gives(7)}x Jade Coins`), text(one));
    assert.deepEqual([noteNow("Gold Coin"), gga.Ninja[61]], ["Lv 12 · Symbol 7", ["NjTr9", 12]]);
    // As in the game, the level is the slot's: Remove and Undo leave it.
    click(buttonNamed(one, "Remove"));
    await until(() => gga.Ninja[61][0] === "Blank" && byClass(root, "ninja-removed")[0], "the slot to be empty");
    assert.equal(gga.Spelunk[14][25], 7);
    click(buttonNamed(byClass(root, "ninja-removed")[0], "Undo"));
    await until(() => gga.Ninja[61][0] === "NjTr9" && noteNow("Gold Coin") === "Lv 12 · Symbol 7", "both to be back");
    const { rows: stale } = await put("Gold Coin");
    typeAndEnter(stale["Symbol level"], 8);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(gga.Spelunk[14][25], 7);
    // Swapped in the game meanwhile: the save isn't for the charm the player sees.
    gga.Ninja[61] = ["NjTr0", 1];
    typeAndEnter(stale["Symbol level"], 2);
    await until(() => /It changed in the game\. Refresh\./.test(text(root)), "it to be refused");
    assert.equal(gga.Spelunk[14][25], 7);
});

test("Inventory: symbol levels have their own Max all, for the charms alone", async (t) => {
    const before = structuredClone([gga.Ninja.slice(60, 100), gga.Spelunk[14]]);
    t.after(() => {
        before[0].forEach((slot, i) => (gga.Ninja[60 + i] = slot));
        gga.Spelunk[14] = before[1];
    });
    const { root } = await openPane(SNEAKING, "Inventory");
    const rest = restOf(root);
    const pick = byTag(rest, "button").find((node) => text(node).trim() === "Symbol level");
    click(pick);
    await until(() => /All 2 charms/.test(text(rest)), "the symbol levels to be picked");
    click(buttonNamed(rest, "Max all"));
    const wanted = [...before[1]];
    [wanted[24], wanted[25]] = [7, 7];
    await until(() => gga.Spelunk[14][24] === 7, "the charms' slots");
    assert.deepEqual([gga.Spelunk[14], gga.Ninja.slice(60, 100)], [wanted, before[0]]);
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const isMax = ({ entries }) =>
        entries.length === 2 && entries.every(({ path }) => /Spelunk\[14\]\[2[45]\]/.test(path));
    let maxed;
    await until(async () => (maxed = (await fetchChanges()).actions.find(isMax)), "Max all in History");
    await undoAction(maxed.id);
    assert.deepEqual(gga.Spelunk[14], before[1]);
});

test("Symbols: an empty list counts as 0, a missing one says the save didn't work", async (t) => {
    const before = gga.Spelunk[14];
    t.after(() => (gga.Spelunk[14] = before));
    gga.Spelunk[14] = [];
    const { root, pane } = await openPane(SNEAKING, "Symbols");
    assert.ok(tilesIn(pane).every((tile) => noteOf(tile) === "0 / 7"));
    click(buttonNamed(restOf(root), "Max all"));
    await until(() => gga.Spelunk[14].length === 20, "the slots to fill");
    assert.ok(gga.Spelunk[14].every((level) => level === 7));
    delete gga.Spelunk[14];
    const gone = await openPane(SNEAKING, "Symbols");
    assert.ok(tilesIn(gone.pane).every((tile) => noteOf(tile) === "0 / 7"));
    const { rows } = await gone.put("Lumi_Main, slot 1");
    typeAndEnter(rows.Level, 4);
    await settled(rows.Level);
    assert.deepEqual([stateOf(rows.Level), gga.Spelunk[14]], ["error", undefined]);
});

test("Jade Emporium: in the emporium's order, without what's still to come; two flips both stay bought", async (t) => {
    const before = String(gga.Ninja[102][9]);
    t.after(() => (gga.Ninja[102][9] = before));
    const { pane, put } = await openPane(SNEAKING, "Jade Emporium");
    assert.equal(names(pane)[0], "Quick Ref Access");
    assert.equal(names(pane)[1], "MSA Expander I", "the emporium's order (NinjaInfo[24])");
    assert.ok(!names(pane).includes("UNDER CONSTRUCTION"));
    const [first, second] = tilesIn(pane).filter((tile) => /Not Bought/i.test(noteOf(tile)));
    const boxes = [(await put(nameOf(first))).switches.Bought, (await put(nameOf(second))).switches.Bought];
    const writes = hold("/write");
    const flips = boxes.map((box) => flip(box, true));
    await until(writes.reached, "the first write");
    writes.release();
    await Promise.all(flips);
    await until(() => ![first, second].some((tile) => /Not Bought/i.test(noteOf(tile))), "both to save");
    assert.equal(String(gga.Ninja[102][9]).length, before.length + 2, "the game holds both letters");
});

test("Jade Emporium: Buy all buys what the emporium sells and leaves out what's still to come", async (t) => {
    const before = String(gga.Ninja[102][9]);
    t.after(() => (gga.Ninja[102][9] = before));
    const { root, pane } = await openPane(SNEAKING, "Jade Emporium");
    click(buttonNamed(restOf(root), "Buy all"));
    await until(() => !tilesIn(pane).some((tile) => /Not Bought/i.test(noteOf(tile))), "all of them");
    const held = String(gga.Ninja[102][9]);
    assert.equal(new Set(held).size, held.length, "no letter twice");
    assert.ok(held.startsWith(before), "what was bought stays");
    assert.equal(held.length, tilesIn(pane).length, "one letter for each upgrade on the page");
});

test("Charms: a switch unlocks one; Lock all asks first, Unlock all runs on one press", async (t) => {
    const before = [...gga.Ninja[107]];
    t.after(() => (gga.Ninja[107] = before));
    const { root, put } = await openPane(SNEAKING, "Charms");
    const { one, switches } = await put("Fruit Rolle");
    assert.match(text(one), /AGI/);
    await flip(switches.Unlocked, true);
    await until(() => gga.Ninja[107][1] === 1, "Fruit Rolle to unlock");
    const rest = restOf(root);
    assert.match(text(rest), /All 23 charms/);
    click(buttonNamed(rest, "Lock all"));
    await until(() => /Lock \d+ charms\?/.test(text(rest)), "the question");
    assert.equal(gga.Ninja[107][1], 1, "nothing locked before the answer");
    yes(root);
    await until(() => gga.Ninja[107].every((on) => on === 0), "every charm locked");
    click(buttonNamed(rest, "Unlock all"));
    await until(() => gga.Ninja[107].every((on) => on === 1), "every charm unlocked");
});

test("Ninja Knowledge: Omni Jade and its levels stand with the upgrades that can have them, and nowhere else", async (t) => {
    const before = structuredClone(gga.Menagerie);
    t.after(() => gga.Menagerie.splice(0, gga.Menagerie.length, ...before));
    const { root, put } = await openPane(SNEAKING, "Ninja Knowledge");
    assert.ok(!tabNamed(root, "Omni Jade"), "no Omni Jade tab");
    const { rows, switches } = await put("Way of Bargain");
    const was = Number(gga.Menagerie[6][1]) >= 1;
    await flip(switches["Omni Jade"], !was);
    await until(() => Number(gga.Menagerie[6][1]) >= 1 === !was, "the switch to save");
    typeAndEnter(rows["Omni levels"], 33);
    await until(() => gga.Menagerie[7][1] === 33 && stateOf(rows["Omni levels"]) === "success", "the Omni levels");
    // Upgrades past the first 17 can't have Omni Jade.
    const late = await put("Strange Symbols");
    assert.deepEqual([Object.keys(late.switches).length, late.rows.length], [0, 1]);
});

test("Ninja Knowledge: an Omni Jade the game refuses is said beside its switch, and the next one clears it", async (t) => {
    const before = structuredClone(gga.Menagerie);
    t.after(() => gga.Menagerie.splice(0, gga.Menagerie.length, ...before));
    const { put } = await openPane(SNEAKING, "Ninja Knowledge");
    const omni = (await put("Centurion Lineage")).switches["Omni Jade"];
    const was = Number(gga.Menagerie[6][0]) >= 1;
    const works = failWrites();
    try {
        await flip(omni, !was);
        await until(() => /Connection lost/.test(omni.note()), "the reason");
    } finally {
        works();
    }
    assert.equal(Number(gga.Menagerie[6][0]) >= 1, was);
    await flip(omni, !was);
    await until(() => Number(gga.Menagerie[6][0]) >= 1 === !was, "the second press to save");
    await until(() => !/Connection lost/.test(omni.note()), "the reason to go");
});

// ---- Summoning ---------------------------------------------------------------------------------------------------

test("Summoning: the board's upgrades are groups per colour; a capped one refuses over its max", async () => {
    const { pane, put } = await openPane(SUMMONING, "Upgrades");
    assert.deepEqual(headings(pane).slice(0, 2), ["White", "Green"]);
    const [row] = (await put("Familiar")).rows;
    assert.equal(capOf(row), "/ 50");
    typeAndEnter(row, 51);
    await until(() => stateOf(row) === "error", "51 to be refused");
    typeAndEnter(row, 30);
    await until(() => gga.Summon[0][2] === 30 && stateOf(row) === "success", "30 to save");
});

test("Summoning: an essence saves where the game keeps it", async () => {
    const { pane, put } = await openPane(SUMMONING, "Essence");
    assert.deepEqual(names(pane), [
        "White Essence",
        "Green Essence",
        "Yellow Essence",
        "Blue Essence",
        "Purple Essence",
        "Red Essence",
        "Cyan Essence",
        "Teal Essence",
    ]);
    const [row] = (await put("Blue Essence")).rows;
    typeAndEnter(row, 1234);
    await settled(row);
    assert.equal(gga.Summon[2][3], 1234);
});

test("Battles: Endless wins save and clear the game's win bonuses, so they follow at once", async (t) => {
    const before = gga.OptionsListAccount[319];
    t.after(() => (gga.OptionsListAccount[319] = before));
    gga.DNSM.h.SummWinBonus = [8, 7, 6];
    const { put } = await openPane(SUMMONING, "Battles");
    const [endless] = (await put("Endless wins")).rows;
    typeAndEnter(endless, 200);
    await settled(endless);
    assert.equal(stateOf(endless), "success");
    assert.equal(gga.OptionsListAccount[319], 200);
    assert.equal("SummWinBonus" in gga.DNSM.h, false, "the cache is cleared");
});

test("Battles: the opponents are grouped by colour, and a win's switch saves it and clears the win bonuses", async (t) => {
    const before = [...gga.Summon[1]];
    t.after(() => (gga.Summon[1] = before));
    const { pane, put } = await openPane(SUMMONING, "Battles");
    const groups = byClass(pane, "press-part")
        .map((part) => [headings(part)[0], tilesIn(part).length])
        .filter(([name]) => name);
    assert.deepEqual(groups, [
        ["White", 9],
        ["Green", 15],
        ["Yellow", 11],
        ["Blue", 14],
        ["Purple", 13],
        ["Red", 13],
        ["Cyan", 14],
        ["Teal", 18],
    ]);
    const jonesy = await put("Jonesy");
    assert.match(text(jonesy.one), /Jonesy and his Lil Mushies/, "the whole name on the right");
    assert.ok(!classes(jonesy.tile).includes("is-bare"), "mushG is beaten on the practice data");
    const walter = await put("Walter");
    gga.DNSM.h.SummWinBonus = [8, 7, 6];
    await flip(walter.switches.Won, true);
    await until(() => gga.Summon[1].includes("mushR"), "the win to save");
    assert.equal("SummWinBonus" in gga.DNSM.h, false, "the cache is cleared");
    await flip(jonesy.switches.Won, false);
    await until(() => !gga.Summon[1].includes("mushG"), "the win to come off");
});

test("Battles: two wins switched on at once both land (the wins are one list in the game)", async (t) => {
    const before = [...gga.Summon[1]];
    t.after(() => (gga.Summon[1] = before));
    gga.Summon[1] = [];
    const { put } = await openPane(SUMMONING, "Battles");
    const [first, second] = [(await put("Jonesy")).switches.Won, (await put("Walter")).switches.Won];
    const writes = hold("/write");
    const flips = [flip(first, true), flip(second, true)];
    await until(writes.reached, "the first write");
    writes.release();
    await Promise.all(flips);
    await until(() => gga.Summon[1].length === 2, "both to save");
    assert.deepEqual([...gga.Summon[1]].sort(), ["mushG", "mushR"]);
});

test("Battles: Win all wins every opponent of the picked colour once, and clears the win bonuses", async (t) => {
    const before = [...gga.Summon[1]];
    t.after(() => (gga.Summon[1] = before));
    const { root } = await openPane(SUMMONING, "Battles");
    gga.DNSM.h.SummWinBonus = [8, 7, 6];
    click(buttonNamed(restOf(root), "Win all"));
    await until(() => gga.Summon[1].length >= 107, "every win");
    assert.equal(new Set(gga.Summon[1]).size, 107, "each once");
    assert.equal("SummWinBonus" in gga.DNSM.h, false, "the cache is cleared");
});

test("Undo of an Endless wins save clears the game's win bonuses too", async () => {
    const { withAction } = await importRepo("src/ui/services/changeLog.js");
    const { writeVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const old = Number(gga.OptionsListAccount[319]);
    await withAction({ label: "endless" }, () => writeVerified("OptionsListAccount[319]", old + 5));
    const { actions } = await fetchChanges();
    const action = actions.find((entry) => entry.entries.some((change) => change.path === "OptionsListAccount[319]"));
    gga.DNSM.h.SummWinBonus = [1, 2, 3];
    await undoAction(action.id);
    assert.equal(Number(gga.OptionsListAccount[319]), old);
    assert.equal("SummWinBonus" in gga.DNSM.h, false, "the bonuses are cleared");
});

test("Win all and Buy all are one step each in History, and one Undo puts everything back", async (t) => {
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const won = [...gga.Summon[1]];
    const bought = String(gga.Ninja[102][9]);
    t.after(() => ((gga.Summon[1] = won), (gga.Ninja[102][9] = bought)));
    for (const { page, tab, label, holds, before } of [
        { page: SUMMONING, tab: "Battles", label: "Win all", holds: () => [...gga.Summon[1]], before: won },
        {
            page: SNEAKING,
            tab: "Jade Emporium",
            label: "Buy all",
            holds: () => String(gga.Ninja[102][9]),
            before: bought,
        },
    ]) {
        const known = new Set((await fetchChanges()).actions.map(({ id }) => id));
        const { root } = await openPane(page, tab);
        click(buttonNamed(restOf(root), label));
        await until(() => holds().length > before.length, label);
        const steps = async () => (await fetchChanges()).actions.filter(({ id }) => !known.has(id));
        await until(async () => (await steps()).length > 0, "its entry in History");
        const made = await steps();
        assert.equal(made.length, 1, `${label}: one step`);
        if (label === "Buy all")
            assert.deepEqual(
                made[0].entries[0].says.words.map(([, words]) => words),
                [before, holds()].map((letters) => `${letters.length} bought`),
                "History counts the letters"
            );
        gga.DNSM.h.SummWinBonus = [1, 2, 3];
        await undoAction(made[0].id);
        assert.deepEqual(holds(), before, `${label}: all back`);
        if (label === "Win all") assert.equal("SummWinBonus" in gga.DNSM.h, false, "the win bonuses follow");
    }
});

// ---- Beanstalk ---------------------------------------------------------------------------------------------------

test("Beanstalk: a Refresh that read the game before a save landed doesn't put the old level back", async () => {
    const levels = gga.Ninja[104];
    levels[0] = 0;
    const root = await openPage(BEANSTALK);
    const [row] = (await pressOne(root, "Golden Peanut")).rows;
    const refresh = buttonNamed(root, "Refresh");
    const itemNames = hold("/read-entries");
    const writes = hold("/write");
    typeAndEnter(row, 3);
    await until(writes.reached, "the save's write to reach the game");
    click(refresh);
    // The refresh has read the level (still 0) and waits on the names.
    await until(itemNames.reached, "the refresh to read the level");
    writes.release();
    await settled(row);
    assert.equal(stateOf(row), "success");
    itemNames.release();
    await until(
        () => shown(row) === "3" && capOf(row) === "/ 3" && !disabled(refresh),
        "the refresh to show what the game holds"
    );
    assert.equal(levels[0], 3);
});

test("Beanstalk: Max fills a food to 3", async () => {
    gga.Ninja[104][1] = 1;
    const root = await openPage(BEANSTALK);
    const [row] = (await pressOne(root, "Butter Bar")).rows;
    click(buttonNamed(row, "Max"));
    await settled(row);
    assert.equal(gga.Ninja[104][1], 3);
});

// ---- Emperor -----------------------------------------------------------------------------------------------------

const fieldNamed = (root, word) =>
    byClass(root, "press-field").find((row) => text(byClass(row, "press-field__word")[0]) === word);

test("Emperor: the rewards are pictures with what the showdowns won so far add up to; a pressed one says the next", async () => {
    gga.OptionsListAccount[369] = 0;
    const root = await openPage(EMPEROR);
    assert.equal(tilesIn(root).length, 10, "the game's two placeholders stay out");
    const { tile, one } = await pressOne(root, "Drop Rate");
    assert.match(noteOf(tile), /^\+0%$/);
    assert.match(text(one), /each\. The next ones come from showdowns \d+, \d+ and \d+\./);
    const [next] = text(one).match(/(?<=showdowns )\d+/);
    const row = fieldNamed(root, "Showdowns won");
    typeAndEnter(row, next);
    await settled(row);
    assert.equal(gga.OptionsListAccount[369], Number(next));
    assert.match(noteOf(tile), /^\+[1-9]\d*%$/, "that showdown gave it");
    gga.OptionsListAccount[369] = 37;
});

test("Emperor: leaving the showdowns field untouched with a count above the limit saves nothing", async () => {
    const ola = gga.OptionsListAccount;
    ola[369] = 2000;
    const root = await openPage(EMPEROR);
    const row = fieldNamed(root, "Showdowns won");
    const field = fieldOf(row);
    // Tab from the field to Reset, typing nothing.
    focus(field);
    leave(row, field, buttonNamed(row, "Reset"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.notEqual(stateOf(row), "error");
    assert.equal(ola[369], 2000);
    assert.match(text(root), /Showdowns won can be set to 1617 at most/);
    ola[369] = 37;
});

test("Emperor: fewer showdowns ask first, and Reset asks on its button; both take the rewards along", async () => {
    const ola = gga.OptionsListAccount;
    ola[369] = 37;
    const root = await openPage(EMPEROR);
    const row = fieldNamed(root, "Showdowns won");
    typeAndEnter(row, 12);
    await until(() => stateOf(row) === "error", "the question");
    assert.equal(ola[369], 37, "nothing is saved yet");
    press(row, fieldOf(row), "Escape");
    const reset = buttonNamed(row, "Reset");
    click(reset);
    assert.equal(ola[369], 37);
    click(reset);
    await until(() => ola[369] === 0, "the reset");
    await until(() => [...gga.DNSM.h.EmperorBon].every((bonus) => bonus === 0), "the rewards to go too");
    ola[369] = 37;
});

test("Emperor: rewards that don't fit the showdowns are said, and Fix makes them fit", async () => {
    gga.OptionsListAccount[369] = 37;
    gga.DNSM.h.EmperorBon = gga.DNSM.h.EmperorBon.map(() => 1);
    const root = await openPage(EMPEROR);
    assert.match(text(root), /rewards don't fit the showdowns won/);
    click(buttonNamed(root, "Fix"));
    await until(() => !/rewards don't fit/.test(text(root)), "the line to go");
    assert.ok(gga.DNSM.h.EmperorBon.some((bonus) => bonus > 1));
});

test("Emperor: a Fix that fails says why beside it; the next one fixes for the showdowns the game holds by then", async () => {
    gga.OptionsListAccount[369] = 37;
    gga.DNSM.h.EmperorBon = gga.DNSM.h.EmperorBon.map(() => 1);
    const root = await openPage(EMPEROR);
    const works = failWrites();
    try {
        click(buttonNamed(root, "Fix"));
        await until(() => /Connection lost/.test(text(byClass(root, "emperor-not-fixed")[0])), "the reason");
    } finally {
        works();
    }
    gga.OptionsListAccount[369] = 40; // won in the game since the page read it
    click(buttonNamed(root, "Fix"));
    await until(() => !/rewards don't fit/.test(text(root)), "the line to go");
    assert.equal(gga.OptionsListAccount[369], 40);
    gga.OptionsListAccount[369] = 37;
});

test("Battles: a win that saved shows as won, with no second request that could fail after it", async (t) => {
    const before = [...gga.Summon[1]];
    const real = globalThis.fetch;
    t.after(() => ((gga.Summon[1] = before), (globalThis.fetch = real)));
    const { put } = await openPane(SUMMONING, "Battles");
    const { switches } = await put("Walter");
    globalThis.fetch = async (url, options) => {
        if (/delete/i.test(`${url} ${options?.method ?? ""}`)) throw new Error("Connection lost");
        return real(url, options);
    };
    gga.DNSM.h.SummWinBonus = [8, 7, 6];
    await flip(switches.Won, true);
    await until(() => gga.Summon[1].includes("mushR"), "the win to save");
    assert.equal(attr(switches.Won.box, "checked"), true);
    assert.equal(switches.Won.note(), "");
    assert.equal("SummWinBonus" in gga.DNSM.h, false, "the cache is cleared with it");
});

test("Emperor: Max fills the entries to what the game holds at most", async () => {
    const root = await openPage(EMPEROR);
    const row = fieldNamed(root, "Entries");
    click(buttonNamed(row, "Max"));
    await settled(row);
    assert.equal(1 - gga.OptionsListAccount[370], 4, "full is the natural capacity (3 + 1)");
});

test("Emperor: the gem shop's Emperor tries save, and the entries follow the game's new cap", async (t) => {
    const ola = gga.OptionsListAccount;
    const thingies = fixture.computed._customBlock_Thingies;
    const before = { tries: ola[382], stack: thingies.MaxEmperorAttemptStack };
    t.after(() => {
        ola[382] = before.tries;
        thingies.MaxEmperorAttemptStack = before.stack;
    });
    const root = await openPage(EMPEROR);
    const row = fieldNamed(root, "Emperor tries");
    assert.match(text(root), /\+1 entry a day each/);
    assert.equal(shown(row), "2");
    // Each try raises the saved-up cap by 6 in the game: a save reads the game again, so the entries' cap follows.
    thingies.MaxEmperorAttemptStack = 9;
    typeAndEnter(row, 3);
    await settled(row);
    assert.equal(stateOf(row), "success");
    assert.equal(ola[382], 3);
    await until(() => capOf(fieldNamed(root, "Entries")) === "/ 10", "the entries' new cap");
});

test("search finds the Emperor's gem shop tries by limited, gem shop, fomo and its name", async () => {
    const { buildMenuTree, searchEntries, searchMenu } = await importRepo("src/ui/menu/menuModel.js");
    const entries = searchEntries(buildMenuTree([(await importRepo(EMPEROR)).default]));
    for (const query of ["limited", "gem shop", "fomo", "emperor tries"])
        assert.deepEqual(searchMenu(entries, query)[0]?.target, { world: 6, page: "w6.emperor" }, `"${query}"`);
});
