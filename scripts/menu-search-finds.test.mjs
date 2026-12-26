// The menu's search finds what players look for (menu-search-finds.json): the answer in the first five rows, typos and
// their own words included, and nothing for what the injector doesn't have.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { finds, nameOf, placeOf, wholeMenu } from "./menu-search-finds.mjs";
import { pagePartsSource, partsFile } from "./page-parts.mjs";

const { searchMenu } = await importRepo("src/ui/menu/menuModel.js");
const { entryKey } = await importRepo("src/ui/menu/menuSearch.js");
const { PLAYER_WORDS } = await importRepo("src/ui/menu/playerWords.js");
const { findPart } = await importRepo("src/ui/menu/pageSearch.js");
const { tabRequest } = await importRepo("src/ui/menu/pageRegistry.js");
const entries = await wholeMenu();
const listed = (query) => searchMenu(entries, query).map(nameOf);

for (const part of ["asked", "typed", "fresh"])
    test(`${part}: 95 of 100 searches have the answer in the first five rows`, () => {
        const missed = finds[part].filter((ask) => {
            const at = placeOf(searchMenu, entries, ask);
            return at < 0 || at > 4;
        });
        const list = missed.map(({ type, want }) => `"${type}" -> ${want[0]}, got ${listed(type).join("; ")}`);
        assert.ok(missed.length <= finds[part].length * 0.05, `missed:\n${list.join("\n")}`);
    });

test("a page or cheat searched by its own name comes first", () => {
    for (const ask of finds.easy)
        assert.equal(placeOf(searchMenu, entries, ask), 0, `"${ask.type}" got ${listed(ask.type).join("; ")}`);
});

test("pets are World 1's, and World 4's are mobs, still found by their old name next to another word", () => {
    for (const type of ["pets", "pet", "pets not showing", "companion", "companions"]) {
        assert.equal(listed(type)[0], "World 1 › Pets", type);
        assert.ok(
            !listed(type)
                .slice(0, 5)
                .some((name) => /^(World 4 |w4 |cheatConfig.w4.)/.test(name)),
            type
        );
    }
    for (const [type, page] of Object.entries({
        mobs: "Mobs",
        "breeding pets": "Mobs",
        "shiny pets": "Mobs",
        "shiny mobs": "Mobs",
        "pet arena": "Arena",
        "mob arena": "Arena",
        "pet eggs": "Eggs",
        "mob eggs": "Eggs",
    }))
        assert.equal(listed(type)[0], `World 4 › Breeding › ${page}`, type);
    assert.equal(listed("breeding")[0], "World 4 › Breeding");
});

test("what is wrong with a thing doesn't hide it, and on its own finds Support", () => {
    assert.equal(listed("stamps not working")[0], listed("stamps")[0]);
    for (const type of ["not working", "cheats not working", "a cheat is not working"])
        assert.equal(listed(type)[0], "Support", type);
});

test("exp is more of it before the reset of a broken one", () => {
    for (const type of ["xp", "exp"])
        assert.deepEqual(
            listed(type).slice(0, 4),
            ["Account › Player › Levels", "multiply classexp", "multiply skillexp", "wipe exp"],
            type
        );
});

test("what the injector doesn't have finds nothing, not the nearest rows", () => {
    for (const type of finds.nothing) assert.deepEqual(listed(type), [], type);
});

test("every answer in the set is in the menu, and so is everything a player word stands for", () => {
    const names = new Set(entries.map(nameOf));
    for (const part of ["asked", "typed", "fresh", "easy"])
        for (const { type, want } of finds[part])
            for (const name of want) assert.ok(names.has(name), `"${type}": no ${name} in the menu`);
    const keys = new Set(entries.map(entryKey));
    for (const key of Object.keys(PLAYER_WORDS)) assert.ok(keys.has(key), `playerWords.js: no "${key}" in the menu`);
});

test("pageParts.js is what the pages declare now", async () => {
    assert.equal(
        readFileSync(partsFile, "utf8").replace(/\r\n/g, "\n"),
        await pagePartsSource(),
        "run npm run search:generate"
    );
});

test("odd input finds nothing or something, and never throws", () => {
    for (const query of [
        "",
        "   ",
        "???",
        "'",
        "’",
        "(",
        "[a-z]+",
        ".*",
        "\\",
        "__proto__",
        "constructor",
        "💎",
        "日本",
    ])
        assert.ok(Array.isArray(searchMenu(entries, query)), query);
    for (const query of ["", "   ", "???"]) assert.deepEqual(searchMenu(entries, query), []);
    assert.equal(listed("constructor")[0], "World 3 › Construction");
    assert.deepEqual(listed("x".repeat(5000)), []);
    assert.equal(listed("  STAMPS  ")[0], listed("stamps")[0]);
    assert.equal(listed("the stamps?")[0], listed("stamps")[0]);
    // Only what to do, or only small words: still a search.
    assert.ok(listed("unlock").length);
    for (const letter of "abcdefghijklmnopqrstuvwxyz") assert.ok(searchMenu(entries, letter).length <= 8, letter);
});

test("a command typed out in full comes first, small words included", () => {
    for (const command of ["bags on", "chests on", "bags off"]) assert.equal(listed(command)[0], command);
});

test("an item code or a setting's key is found in lower case too", () => {
    const [code] = Object.keys(finds.items).filter((item) => /[a-z][A-Z]/.test(item));
    assert.ok(listed(code.toLowerCase()).includes(`drop ${code}`), code);
    assert.ok(listed(`drop ${code.toLowerCase()}`).includes(`drop ${code}`), code);
    assert.equal(listed("webuionnetwork")[0], "injectorConfig.webUiOnNetwork");
});

test("a search of one page's settings takes a word of the menu as it is, not as a typo", () => {
    const boats = (entry) => entry.kind === "Setting" && entry.target.setting.startsWith("cheatConfig.w5.sailing.");
    assert.deepEqual(searchMenu(entries, "gaming", boats), []);
    assert.ok(searchMenu(entries, "chests", boats).length);
});

test("a key stays quick with the whole menu to search", () => {
    const keys = finds.asked.flatMap(({ type }) => [...type].map((_, i) => type.slice(0, i + 1)));
    searchMenu(entries, "a");
    const start = performance.now();
    for (const query of keys) searchMenu(entries, query);
    const each = (performance.now() - start) / keys.length;
    assert.ok(each < 40, `${each.toFixed(1)} ms a key`);
});

test("a found part is its row on the open page, its tab opened first, and nothing once the player left", (t) => {
    const clicked = [];
    const row = { offsetParent: {} };
    const node = (text, on, closest) => ({
        textContent: text,
        firstElementChild: null,
        offsetParent: on ? {} : null,
        closest: (what) => closest[what.includes("pane--hidden") ? "pane" : "row"] ?? null,
    });
    const hiddenPane = { getAttribute: () => "tab-2", dataset: { tab: "well" } };
    const pane = {
        offsetParent: {},
        getAttribute: () => "account.bubba",
        querySelectorAll: (what) =>
            what === ".press-tile"
                ? []
                : [
                      node("Free levels", true, { row }),
                      node("Kill (count)", false, { pane: hiddenPane }),
                      node("Heading", true, {}),
                  ],
    };
    globalThis.document = {
        querySelector: () => ({ children: [pane] }),
        getElementById: (id) => ({ click: () => clicked.push(id) }),
    };
    t.after(() => delete globalThis.document);
    assert.equal(findPart("account.bubba", "Free Levels"), row);
    assert.equal(findPart("account.bubba", "Heading").textContent, "Heading");
    assert.equal(findPart("account.bubba", "Not there"), null);
    assert.deepEqual(clicked, []);
    assert.equal(findPart("account.bubba", "Kill (count)"), null);
    assert.deepEqual(clicked, ["tab-2"]);
    assert.deepEqual(tabRequest.val, { page: "account.bubba", tab: "well" });
    pane.offsetParent = null;
    assert.equal(findPart("account.bubba", "Free levels"), null);
});

test("a line the game names is its own row, not a picture slot that holds it further up the page", (t) => {
    const row = (kind, search) => {
        const node = {
            textContent: "Grounded Nanochip",
            firstElementChild: null,
            dataset: { search },
            offsetParent: {},
        };
        node.matches = (what) => what === kind;
        node.closest = () => node;
        node.querySelector = () => null;
        node.querySelectorAll = () => [node];
        return node;
    };
    const slot = row(".item-slot", "1_Fiona Slot 1 +10% Total Defence · Grounded Nanochip");
    const owned = row(".account-row", "Grounded Nanochip +10% Total Defence");
    const pane = { offsetParent: {}, getAttribute: () => "w4.lab.chips", querySelectorAll: () => [slot, owned] };
    globalThis.document = {
        querySelector: () => ({ children: [pane] }),
        createTreeWalker: () => ({ nextNode: () => null }),
    };
    globalThis.NodeFilter = { SHOW_TEXT: 4 };
    t.after(() => {
        delete globalThis.document;
        delete globalThis.NodeFilter;
    });
    const line = { bonus: "+10% Total Defence" };
    assert.equal(findPart("w4.lab.chips", "Grounded Nanochip", line), owned);
});

// Review of #740: 41 of World 2's answers opened the page and showed nothing.
test("a number that shows only once its picture is pressed is found by that picture", (t) => {
    const tile = (search) => {
        const node = { dataset: { search }, offsetParent: {}, querySelector: () => null };
        return Object.assign(node, { closest: () => node });
    };
    const [shop, records] = [tile("Shop Timer Respawn"), tile("Records Best on a warrior")];
    const pane = {
        offsetParent: {},
        getAttribute: () => "w2.killroy",
        querySelectorAll: (what) => (what === ".press-tile" ? [shop, records] : []),
    };
    globalThis.document = {
        querySelector: () => ({ children: [pane] }),
        createTreeWalker: () => ({ nextNode: () => null }),
    };
    globalThis.NodeFilter = { SHOW_TEXT: 4 };
    t.after(() => {
        delete globalThis.document;
        delete globalThis.NodeFilter;
    });
    assert.equal(findPart("w2.killroy", "Best on a warrior"), records);
    assert.equal(findPart("w2.killroy", "Not there"), null);
});

// Review of #638: a crop's plot, on another tab, was lit while the Crop Depot's rows were still being made.
test("a line that names its tab waits for that tab's rows, and never opens another tab that says the same", (t) => {
    const row = (offsetParent, closest) => ({
        textContent: "Carrot",
        firstElementChild: null,
        dataset: { search: "Carrot" },
        offsetParent,
        matches: (what) => what === ".account-row",
        querySelector: () => null,
        querySelectorAll() {
            return [this];
        },
        closest,
    });
    const clicked = [];
    const plots = { getAttribute: () => "tab-plots", dataset: { tab: "plots" } };
    const plot = row({}, () => plot);
    const depotRows = [];
    const depot = { querySelectorAll: () => depotRows };
    const pane = {
        offsetParent: {},
        getAttribute: () => "w6.farming",
        querySelector: (what) => (what.includes('data-tab="depot"') ? depot : null),
        querySelectorAll: () => [plot, ...depotRows],
    };
    globalThis.document = {
        querySelector: () => ({ children: [pane] }),
        createTreeWalker: () => ({ nextNode: () => null }),
        getElementById: (id) => ({ click: () => clicked.push(id) }),
    };
    globalThis.NodeFilter = { SHOW_TEXT: 4 };
    t.after(() => {
        delete globalThis.document;
        delete globalThis.NodeFilter;
    });
    const line = { bonus: "", tab: "depot" };
    assert.equal(findPart("w6.farming", "Carrot", line), null, "the plot on the open tab isn't the crop's row");
    plot.offsetParent = null;
    plot.closest = () => plots;
    assert.equal(findPart("w6.farming", "Carrot", line), null);
    assert.deepEqual(clicked, [], "the plots' tab isn't opened for it");
    const crop = row({}, () => crop);
    depotRows.push(crop);
    assert.equal(findPart("w6.farming", "Carrot", line), crop);
});

// Review of #632: these stand in the card of a slot or sushi, so lighting them on the page led nowhere.
test("what stands on the right of a pressed thing only is found as its tab", () => {
    for (const [query, tab] of [
        ["rarity", "Sailing › Captains"],
        ["recruitment pool", "Sailing › Captains"],
        ["black stars", "Gaming › Palette"],
        ["forms found", "Gaming › Garden"],
        ["gold nuggets dug", "Gaming › Imports"],
    ])
        assert.equal(listed(query)[0], `World 5 › ${tab}`, `${query}: ${listed(query).join("; ")}`);
});

test("what stands only in a card is found as its tab, whose line says to press one", async () => {
    const { default: page } = await importRepo("src/ui/pages/world-7/sushi-station/sushi.js");
    const { PAGE_PARTS } = await importRepo("src/ui/menu/pageParts.js");
    for (const [query, tab, first] of [
        ["sushi empty", "Station", 1],
        ["sushi state", "Collection", 1],
        // After the setting and the command of that name.
        ["knowledge xp", "Collection", 3],
        ["add knowledge xp", "Collection", 3],
    ])
        assert.ok(
            listed(query).slice(0, first).includes(`World 7 › Sushi Station › ${tab}`),
            `${query}: ${listed(query).join("; ")}`
        );
    for (const word of page.tabs.flatMap((tab) => tab.inCards))
        assert.ok(!PAGE_PARTS[page.id].some(([name]) => name === word), word);
});
