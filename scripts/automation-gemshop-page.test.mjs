// Automation › Gem shop on the fake game: the gems, and a tab per group of the game's own gem shop (Cavern, Time skips,
// Time candy, Resets, Worlds), each led by Gem shop's switch, with today's or this week's buys out of the limit, the
// next cost, an amount and a switch per item. A change saves cheatConfig.automation.gemshop (a plain list); switching an
// item on switches Gem shop on. No Enable all or Disable all here (Lumi's pick, 2026-12-02), so no click spends a pile
// of gems.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { text, byClass, elements, sent, fileSent, status, until } = kit;
const page = await importRepo("src/ui/pages/automation/gem-shop/gem-shop.js");
const tab = page.default.component();
const row = (name) => kit.row(tab, name);
await until(() => row("2 Hour Lantern"), "the page to load");
// A read-only value of a row, by its column ("Bought", "Cost").
const value = (node, column) =>
    text(
        byClass(node, "value-cell")
            .find((cell) => text(byClass(cell, "value-cell__label")[0]) === column)
            ?.childNodes.at(-1)
    );
const heads = () => byClass(tab, "value-head").map((head) => text(head));
const refresh = async () => {
    await kit.button(tab, "Refresh").listeners.click({ preventDefault() {} });
    await kit.idle();
};
const tabButtons = () => elements(tab).filter((node) => node.attributes.role === "tab");
const panes = () => byClass(tab, "account-page-pane");
const itemNames = (node) => byClass(node, "automation-pick").map((pick) => text(byClass(pick, "account-row__name")[0]));

// Each tab's items, in the shop's order; the Worlds tab has a section per world.
const TABS = {
    Cavern: ["2 Hour Lantern", "Opal"],
    "Time skips": [
        "Bottled Wind",
        "Gaming Fertilizer",
        "Sand Of Time",
        "Compost Bag",
        "Summoner Stone",
        "Stamina Battery",
    ],
    "Time candy": ["Just One, Please", "Baby's First Lolly", "Kid In A Candy Store", "Absolute Sugar Maniac"],
    Resets: ["Regular Talent Reset", "Star Talent Reset", "Pandoras Office Box"],
    Worlds: ["Console Chip", "Mainframe Jewel", "Miracle Chest", "Ancient Artifact", "Pristine Charm", "Life Refill"],
};

test("the page shows Gem shop's switch, the gems, and a tab per gem shop group, Cavern open", () => {
    assert.equal(status(tab, "Gem shop"), "Off");
    assert.match(text(tab), /Gems: 12,450/);
    assert.deepEqual(tabButtons().map(text), Object.keys(TABS));
    assert.equal(tabButtons()[0].attributes["aria-selected"], "true");
    assert.equal(heads().length, 5, "a column head per tab");
    for (const head of heads()) assert.match(head, /^Item.*Bought.*Cost.*Amount.*On$/);
    assert.doesNotMatch(text(tab), /Daily|Weekly/, "no Daily or Weekly heading");
});

test("every item the game lists sits in its tab, once, in the shop's order", async () => {
    assert.deepEqual(panes().map(itemNames), Object.values(TABS));
    const { getAutomationGemShop } = await importRepo("src/cheats/helpers/automation/gemshop.js");
    const listed = getAutomationGemShop().items.map(({ id }) => id);
    assert.equal(listed.length, 21);
    assert.equal(byClass(tab, "automation-pick").length, listed.length, "no item left out of the tabs");
});

test("the Worlds tab parts its items by world, as the shop's pages do", () => {
    const worlds = panes()[4];
    assert.deepEqual(
        byClass(worlds, "account-section")
            .slice(1) // Settings
            .map((section) => [text(byClass(section, "account-section__title")[0]), itemNames(section)]),
        [
            ["World 4", ["Console Chip", "Mainframe Jewel"]],
            ["World 5", ["Miracle Chest", "Ancient Artifact"]],
            ["World 6", ["Pristine Charm", "Life Refill"]],
        ]
    );
});

test("every tab starts with Gem shop's switch, and each one switches it", async () => {
    for (const pane of panes()) assert.ok(kit.row(pane, "Gem shop"), "the switch row");
    await kit.flip(kit.row(panes()[3], "Gem shop"), true);
    assert.equal(kit.running("automation gemshop"), true);
    await until(() => panes().every((pane) => status(pane, "Gem shop") !== "Off"), "every copy to show it on");
    await kit.flip(kit.row(panes()[1], "Gem shop"), false);
    assert.equal(kit.running("automation gemshop"), false);
    await until(() => panes().every((pane) => status(pane, "Gem shop") === "Off"), "every copy to show it off");
});

test("a copy of the switch reads only the switches after its click, as the first tab's does", async () => {
    // A lantern bought in the game meanwhile shows only at the next read of the items, so an Off pressed right after a
    // copy's click never waits behind that read.
    kit.gga.GemItemsPurchased[0] = 5;
    try {
        await kit.flip(kit.row(panes()[4], "Gem shop"), true);
        await until(() => status(tab, "Gem shop") !== "Off", "the switch to show it on");
        assert.equal(value(row("2 Hour Lantern"), "Bought"), "today 0/8", "the items weren't read again");
        await kit.flip(kit.row(panes()[4], "Gem shop"), false);
        assert.equal(kit.running("automation gemshop"), false);
        await refresh();
        assert.equal(value(row("2 Hour Lantern"), "Bought"), "today 5/8", "Refresh reads them");
    } finally {
        kit.gga.GemItemsPurchased[0] = 0;
        await refresh();
    }
});

test("a tabbed automation page shows the tray only on the tabs that have bulk switches", async () => {
    const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
    const { AutomationPage } = await importRepo("src/ui/components/views/account/automation.js");
    const activeId = van.state("with");
    const bulk = { tools: () => van.tags.button({ type: "button" }, "Enable all"), label: () => "All rows" };
    const mixed = AutomationPage({
        title: "Mixed",
        what: "the mixed page",
        tabs: [
            { id: "with", label: "With", columns: null, bulk, body: [] },
            { id: "without", label: "Without", columns: null, body: [] },
        ],
        activeId,
        state: { loading: van.state(false), error: van.state(null) },
        load: () => {},
        busy: () => false,
    });
    const tray = () => byClass(mixed, "tabbed-list__tools")[0];
    await kit.idle();
    assert.equal(tray().hidden, false);
    activeId.val = "without";
    await kit.idle();
    assert.equal(tray().hidden, true, "no empty tray on the tab without bulk switches");
});

test("each row shows today's or this week's buys out of the limit, and its next cost", () => {
    assert.equal(value(row("Just One, Please"), "Bought"), "today 3/4");
    assert.equal(value(row("2 Hour Lantern"), "Cost"), "160");
    assert.equal(value(row("2 Hour Lantern"), "Bought"), "today 0/8");
    assert.equal(value(row("Opal"), "Bought"), "today 1/4");
    assert.equal(value(row("Regular Talent Reset"), "Bought"), "week 1/10");
    assert.equal(value(row("Pandoras Office Box"), "Bought"), "week 0/1");
    assert.equal(value(row("Life Refill"), "Bought"), "today 0/15");
});

test("the amount's own label says per day or per week, for a folded row and screen readers", () => {
    const label = (name) => text(byClass(byClass(row(name), "column--field")[0], "value-cell__label")[0]);
    assert.equal(label("Miracle Chest"), "Per day");
    assert.equal(label("Ancient Artifact"), "Per week");
    assert.equal(kit.field(row("Ancient Artifact")).attributes["aria-label"], "Ancient Artifact per week");
    // The head says "Amount", so a folded row keeps this name on show (tabbed-list.css).
    assert.equal(byClass(row("Miracle Chest"), "value-cell--named").length, 1);
});

test("a row on a page whose world isn't reached shows Locked instead of its cost", () => {
    assert.equal(value(row("Life Refill"), "Cost"), "Locked", "tab 2 page 4 needs map 200's kills");
    assert.equal(value(row("Pristine Charm"), "Cost"), "Locked");
    assert.equal(value(row("Miracle Chest"), "Cost"), "275");
});

test("a tab whose items are all locked still lists them, as Locked", async () => {
    const kills = kit.gga.KillsLeft2Advance[150];
    kit.gga.KillsLeft2Advance[150] = [5, 0]; // the shop's first tab (Cavern, Time skips) needs map 150's kills
    try {
        await refresh();
        assert.deepEqual(itemNames(panes()[0]), TABS.Cavern);
        for (const name of [...TABS.Cavern, ...TABS["Time skips"]]) assert.equal(value(row(name), "Cost"), "Locked");
    } finally {
        kit.gga.KillsLeft2Advance[150] = kills;
        await refresh();
    }
});

test("there is no Enable all or Disable all", () => {
    assert.equal(kit.button(tab, "Enable all"), undefined);
    assert.equal(kit.button(tab, "Disable all"), undefined);
    assert.equal(byClass(tab, "tabbed-list__tools").length, 0, "no tray");
});

test("the page search finds an item on a tab that isn't open, and its tab says so", async () => {
    // The few DOM pieces the search reads that the fake DOM lacks: parents, a text walker and computed display.
    const restore = { querySelector: globalThis.document.querySelector };
    const proto = Object.getPrototypeOf(tab);
    const textProto = globalThis.Text.prototype;
    const parent = {
        configurable: true,
        get() {
            return this.parentNode?.nodeType === 1 ? this.parentNode : null;
        },
    };
    Object.defineProperty(proto, "parentElement", parent);
    Object.defineProperty(textProto, "parentElement", parent);
    Object.defineProperty(proto, "textContent", {
        configurable: true,
        get() {
            return text(this);
        },
        set(words) {
            this.replaceChildren(new globalThis.Text(words)); // a "Nothing here matches" note
        },
    });
    // The fake DOM reads one selector, an attribute's value only quoted ([role="tab"]) and no ">" or :scope; on this
    // page a list's own pane is also its only one, so "a > b" can read as "a b".
    const querySelectorAll = proto.querySelectorAll;
    proto.querySelectorAll = function (selectors) {
        const found = selectors.split(",").flatMap((selector) =>
            querySelectorAll.call(
                this,
                selector
                    .replace(/\[([\w-]+)=(\w+)\]/g, '[$1="$2"]')
                    .replace(/:scope\s*>/g, "")
                    .replace(/>/g, " ")
            )
        );
        return [...new Set(found)];
    };
    proto.closest = function () {
        for (let at = this; at?.nodeType === 1; at = at.parentNode)
            if (at.attributes.role === "status" || at.attributes.hidden === true) return at;
        return null;
    };
    globalThis.NodeFilter = { SHOW_TEXT: 4 };
    globalThis.document.createTreeWalker = (root) => {
        const texts = [];
        // Words here are Text nodes or plain strings (as VanJS hands them to this fake DOM).
        const walk = (node) =>
            (node.childNodes ?? []).forEach((child) =>
                typeof child === "string"
                    ? texts.push({ data: child, parentElement: node })
                    : child?.nodeType === 3
                      ? texts.push(child)
                      : walk(child)
            );
        walk(root);
        return { nextNode: () => texts.shift() ?? null };
    };
    globalThis.getComputedStyle = (node) => ({ display: node.attributes?.hidden === true ? "none" : "block" });
    tab.setAttribute("data-page", "automation.gemshop");
    globalThis.document.querySelector = () => ({ children: [tab] });
    const { createPageSearch, searchHits } = await importRepo("src/ui/menu/pageSearch.js");
    const search = createPageSearch();
    try {
        search.follow("automation.gemshop");
        search.search("console chip");
        assert.equal(tabButtons()[0].attributes["aria-selected"], "true", "Cavern stays open");
        assert.match(String(panes()[4].attributes.class), /account-page-pane--hidden/, "Worlds isn't open");
        assert.deepEqual(
            [...searchHits.val].map((hit) => text(byClass(hit, "account-row__name")[0])),
            ["Console Chip"]
        );
        assert.deepEqual(
            tabButtons().map((button) => button.attributes["data-search-count"]),
            ["0", "0", "0", "0", "1"],
            "the Worlds tab says it has a match"
        );
        assert.equal(row("Opal").attributes["data-search-miss"], "");
        assert.equal(row("Console Chip").attributes["data-search-miss"], undefined);
        // Every item is found by its name, whichever tab holds it.
        for (const name of Object.values(TABS).flat()) {
            search.search(name.toLowerCase());
            assert.ok(searchHits.val.has(row(name)), name);
        }
    } finally {
        search.follow("");
        delete proto.parentElement;
        delete proto.textContent;
        delete textProto.parentElement;
        delete proto.closest;
        proto.querySelectorAll = querySelectorAll;
        globalThis.document.querySelector = restore.querySelector;
    }
});

// The field's placeholder, bound to the last read (a function in this fake DOM).
const hint = (name) => {
    const placeholder = kit.field(row(name)).attributes.placeholder;
    return typeof placeholder === "function" ? placeholder() : placeholder;
};

test("an empty amount shows the game's limit, the amount the automation buys up to", () => {
    assert.equal(hint("2 Hour Lantern"), "8");
    assert.equal(hint("Regular Talent Reset"), "10");
});

test("the limit an empty amount shows follows the game, as Opal's shrinks near its 60 in total", async () => {
    const opals = kit.gga.GemItemsPurchased[5];
    kit.gga.GemItemsPurchased[5] = 58; // 2 left in all, 1 bought today
    try {
        await refresh();
        assert.equal(value(row("Opal"), "Bought"), "today 1/3");
        assert.equal(hint("Opal"), "3");
    } finally {
        kit.gga.GemItemsPurchased[5] = opals;
        await refresh();
    }
});

test("switching an item on while Gem shop is off switches Gem shop on too, now and at start", async () => {
    await kit.flip(row("Just One, Please"), true);
    assert.equal(kit.running("automation gemshop"), true);
    assert.ok(kit.fake.startup.includes("automation gemshop"));
    assert.deepEqual(sent("gemshop"), [{ id: "JUST_ONE,_PLEASE", on: true }]);
    await until(() => status(tab, "Gem shop") !== "Off", "the switch row to show it on");
});

test("the amount saves as the item's stopAt, and an empty amount saves none (the game's limit)", async () => {
    await kit.type(row("Just One, Please"), "2");
    assert.deepEqual(sent("gemshop"), [{ id: "JUST_ONE,_PLEASE", on: true, stopAt: 2 }]);
    assert.deepEqual(fileSent("gemshop"), sent("gemshop"));
    await kit.type(row("Just One, Please"), "");
    assert.deepEqual(sent("gemshop"), [{ id: "JUST_ONE,_PLEASE", on: true }]);
});

test("the switch saves on, and off again", async () => {
    await kit.flip(row("Console Chip"), true);
    assert.deepEqual(
        sent("gemshop").find(({ id }) => id === "CONSOLE_CHIP"),
        { id: "CONSOLE_CHIP", on: true }
    );
    await kit.flip(row("Console Chip"), false);
    assert.equal(sent("gemshop").find(({ id }) => id === "CONSOLE_CHIP")?.on ?? false, false);
});

test("the page is the Automation section's, next to Shops, and search Everywhere knows its tabs", async () => {
    const { WORLDS } = await importRepo("src/ui/menu/menuModel.js");
    const systems = WORLDS.find(({ id }) => id === "automation").systems;
    assert.equal(systems[systems.indexOf("Shops") + 1], "Gem shop");
    assert.equal(page.default.id, "automation.gemshop");
    assert.deepEqual(
        page.default.tabs.map(({ label }) => label),
        Object.keys(TABS)
    );
});
