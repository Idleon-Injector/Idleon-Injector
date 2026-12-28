// Account pages on the fake game: a row keeps its node through a reload, so a save's or an undo's result is said
// where the player acted, and what a row shows follows each read of the game.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressedRow, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
const { requests } = await loadUi(router);
const gga = game.gga;
// A "Click again" tooltip places itself on the next frame, and its question is read out from a live region on the page.
globalThis.requestAnimationFrame = () => {};
globalThis.document.body = globalThis.document.createElement("body");
globalThis.document.body.appendChild = (child) => globalThis.document.body.append(child);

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

const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );
async function openPage(file, thing = "account-row") {
    const root = (await importRepo(file)).default.component();
    await until(() => byClass(root, thing).length > 0 && pageRead(root), `${file} to load`);
    return root;
}
const saveState = (row) => classes(byClass(row, "save-state")[0]);
const words = (row) => text(byClass(row, "save-state__label")[0]);
const field = (row) => elements(row).find((node) => node.nodeName === "input");
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);

async function saveRow(row, value) {
    const input = field(row);
    input.value = String(value);
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => /save-state--(success|error)/.test(saveState(row)), "the save to finish");
}

// Holds the first write until released, and counts how many writes were in flight at once.
const holdFirstWrite = () => {
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const realFetch = globalThis.fetch;
    let held = false;
    let inFlight = 0;
    let most = 0;
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("write")) return realFetch(url, options);
        most = Math.max(most, ++inFlight);
        try {
            if (!held) {
                held = true;
                await gate;
            }
            return await realFetch(url, options);
        } finally {
            inFlight--;
        }
    };
    return {
        held: () => held,
        release: () => release(),
        mostAtOnce: () => most,
        restore: () => {
            globalThis.fetch = realFetch;
            release();
        },
    };
};

const VAULT = "src/ui/pages/account/upgrade-vault/upgrade-vault.js";
const tiles = (root) => byClass(root, "press-tile");
const shownRow = async (root) => {
    const shown = () => byClass(root, "press-side__one").filter((node) => node.attributes.hidden === false);
    await until(() => shown().length === 1 && byClass(shown()[0], "press-values").length > 0, "the right side");
    return byClass(shown()[0], "press-values")[0];
};
const openTile = async (root, tile) => {
    await press(tile);
    return shownRow(root);
};
// The vault's upgrades are pictures in a grid; what a pressed one says and changes is on the right.
const openVault = () => openPage(VAULT, "press-tile");

test("upgrade vault: a refused undo says why on the row the player clicked, through the reload", async () => {
    const root = await openVault();
    const row = await openTile(root, tiles(root)[0]);
    await saveRow(row, 7);
    assert.match(saveState(row), /save-state--success/);
    gga.UpgVault[0] = 3; // the game moved on
    await byClass(row, "save-state__undo")[0].listeners.click({});
    await until(() => String(field(row).attributes.value) === "3", "the reload to show 3");
    assert.equal(await shownRow(root), row, "the row kept its node");
    assert.equal(words(row), "changed since: now 3");
});

test("upgrade vault: Refresh while a save runs keeps that save's result on the row", async () => {
    const root = await openVault();
    const row = await openTile(root, tiles(root)[1]);
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const realFetch = globalThis.fetch;
    let held = false;
    let reread = false;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write")) {
            held = true;
            await gate;
        }
        const response = await realFetch(url, options);
        // The Refresh's last read: the real maxes.
        if (held && String(url).includes("/computed/read-many")) reread = true;
        return response;
    };
    try {
        const input = field(row);
        input.value = "15";
        input.listeners.input({ target: input });
        row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        await until(() => held, "the write to start");
        await button(root, "Refresh").listeners.click({});
        await until(() => reread, "the Refresh to read the game");
    } finally {
        globalThis.fetch = realFetch;
        release();
    }
    await until(() => /save-state--(success|error)/.test(saveState(row)), "the save to finish");
    assert.equal(await shownRow(root), row, "the row kept its node");
    assert.match(saveState(row), /save-state--success/);
    assert.equal(gga.UpgVault[1], 15);
});

const TASK_BOARD = "src/ui/pages/account/task-board/tasks.js";
// A tab's things, as pictures: every tab's are there, the open tab's shows.
const tilesOf = (root, tab) => tiles(byClass(root, `is-${tab}`)[0]);
const headLines = (row) =>
    byClass(row, "press-head__line")
        .filter(
            (node) =>
                !(typeof node.attributes.hidden === "function" ? node.attributes.hidden() : node.attributes.hidden)
        )
        .map(text);
const openTasks = async () => {
    const root = await openPage(TASK_BOARD, "press-tile");
    await button(root, "Tasks").listeners.click({});
    return root;
};

test("task board: Refresh shows the game's new progress, and the target follows the stages saved", async () => {
    const root = await openTasks();
    const tile = tilesOf(root, "tasks")[0];
    gga.Tasks[1][0][0] = 0;
    gga.Tasks[0][0][0] = 77777;
    const row = await openTile(root, tile);
    await button(root, "Refresh").listeners.click({});
    // The fake game's stage targets are 10, 100, 1000, 5000 and on.
    await until(() => headLines(row)[1] === "77,777 of 10", "Refresh to show the new progress");
    assert.equal(headLines(row)[0], "Do the thing 10 times.", "what the next stage asks, without the game's joke");
    await saveRow(row, 2);
    assert.match(saveState(row), /save-state--success/);
    assert.equal(headLines(row)[0], "Do the thing 1,000 times.");
    assert.equal(note(tile), "2 / 10");
    gga.Tasks[0][0][0] = 392557762295956.44;
    await button(root, "Refresh").listeners.click({});
    await until(() => headLines(row)[1] === "393T of 1,000", "a long number to show short");
    await saveRow(row, 10);
    await until(() => headLines(row)[1] === "All 10 stages done", "the last stage to save");
    assert.equal(headLines(row)[0], "Do the thing 500K times.", "the last stage's words stay");
});

// World 1's Achievement Hunter: the game's row lacks a field, so its list has nine stages. With free tasks on, the game
// went one further, which a normal player never can: the coordinator's pick on #696 is to leave that save alone.
test("task board: a task goes as far as the game's list, and one above it is done", async () => {
    const targets = gga.CustomLists.h.TaskDescriptions[0][0];
    const last = targets.pop();
    gga.Tasks[1][0][0] = 10;
    try {
        const root = await openTasks();
        const tile = tilesOf(root, "tasks")[0];
        assert.equal(note(tile), "9 / 9");
        const row = await openTile(root, tile);
        assert.equal(headLines(row)[1], "All 9 stages done");
        assert.ok(!/above|over/.test(classes(row)), "no warning about it");
        await press(button(row, "Max"));
        assert.equal(gga.Tasks[1][0][0], 10, "nothing written over it");
        gga.Tasks[1][0][0] = 8;
        await button(root, "Refresh").listeners.click({});
        await until(() => note(tile) === "8 / 9", "Refresh to show a stage open");
        await press(button(row, "Max"));
        await until(() => gga.Tasks[1][0][0] === 9 && note(tile) === "9 / 9", "Max to give the last stage and no more");
    } finally {
        targets.push(last);
        gga.Tasks[1][0][0] = 4;
    }
});

test("task board: the search finds a task by what it asks for and what its stages name", async () => {
    const root = await openTasks();
    const words = (n) => {
        const said = tilesOf(root, "tasks")[n].attributes["data-search"];
        return typeof said === "function" ? said() : said;
    };
    assert.match(words(0), /Do the thing\b/);
    assert.doesNotMatch(words(0), /420|[{}_]/, "the game's stand-ins aren't words");
    assert.match(words(3), /Collect .*Leaf Stick Rock Log/);
});

test("task board: a stage the game didn't take says so under its badge, and Max all takes that back", async () => {
    gga.Tasks[1][0][1] = 1;
    const root = await openTasks();
    const tile = tilesOf(root, "tasks")[1];
    const row = await openTile(root, tile);
    const restore = refuseWrites(gga.Tasks[1][0], 1);
    try {
        await saveRow(row, 5);
        assert.match(saveState(row), /save-state--error/);
        assert.equal(note(tile), "Not saved");
    } finally {
        restore();
    }
    await press(tile);
    const rest = byClass(root, "press-values--all").find((node) => /tasks/.test(text(node)));
    await press(button(rest, "Max all"));
    await until(() => gga.Tasks[1][0][1] === 10 && note(tile) === "10 / 10", "Max all to save it");
});

const CARDS = "src/ui/pages/account/cards/cards.js";
const press = (node) => node.listeners.click({ preventDefault() {}, currentTarget: node });
const cardWrites = () => requests.filter((entry) => /write/.test(entry)).length;
const refuseWrites = (object, key) => {
    const kept = object[key];
    Object.defineProperty(object, key, { get: () => kept, set() {}, configurable: true, enumerable: true });
    return () =>
        Object.defineProperty(object, key, { value: kept, writable: true, configurable: true, enumerable: true });
};
// Cards are pictures in a grid; a pressed one shows on the right (PressPage.js), nothing pressed the tools for all.
const openCards = () => openPage(CARDS, "press-tile");
const note = (tile) => text(byClass(tile, "press-tile__note")[0]);
const tierOf = (row, n) =>
    byClass(row, "press-choice").find((node) => node.attributes["aria-label"].startsWith(`Tier ${n},`));
// The All to: its step buttons after the "All to" label, and the line over them (what it acts on, or its question).
const allTo = (root, tier) => {
    const group = elements(root).find(
        (node) => classes(node).includes("tabbed-list__tool-group") && /^All to/.test(text(node))
    );
    return elements(group).find((node) => node.nodeName === "button" && text(node).trim() === String(tier));
};
const trayLine = (root) => text(byClass(root, "tabbed-list__tools-label")[0]);
const answer = (root) => byClass(root, "tabbed-list__yes")[0];

test("cards: a press shows a card on the right, another switches, the same one closes; the list keeps its nodes", async () => {
    const root = await openCards();
    const before = tiles(root);
    const [first, second] = before;
    assert.ok(byClass(root, "press-values--all").length, "nothing pressed: all of them at once");
    const row = await openTile(root, first);
    assert.equal(first.attributes["aria-pressed"], "true");
    assert.equal(text(byClass(row, "press-head__name")[0]), text(byClass(first, "press-tile__name")[0]));
    await openTile(root, second);
    await until(() => first.attributes["aria-pressed"] === "false", "the first to close");
    assert.equal(byClass(root, "press-values").filter((node) => classes(node).includes("account-row")).length, 2);
    await press(first);
    await until(() => first.attributes["aria-pressed"] === "true", "the first again");
    assert.equal(await shownRow(root), row, "what it shows is kept, with its Undo and its failure");
    await press(first);
    await until(() => first.attributes["aria-pressed"] === "false", "it to close");
    assert.ok(classes(await shownRow(root)).includes("press-values--all"));
    assert.deepEqual(tiles(root), before, "the grid is the same");
});

test("cards: a card found in the menu's search opens", async () => {
    const root = await openCards();
    const last = tiles(root).at(-1);
    last.listeners.searchfound({});
    await until(() => last.attributes["aria-pressed"] === "true", "it to open");
    last.listeners.searchfound({});
    await until(() => last.attributes["aria-pressed"] === "true", "it to stay open when found again");
});

test("cards: the bonus shows its number from the game's own level, and its name alone without one", async () => {
    gga.Cards[0].h.mob0 = 9;
    const root = await openCards();
    const row = await openTile(root, tiles(root)[0]);
    // The fake game answers 5 for every level; a level of this card adds 2.
    await until(() => text(byClass(row, "press-head__line")[0]) === "+10 Base WIS", "the number");
    assert.equal(text(byClass(row, "press-head__line")[1]), "Next tier at 21");
});

test("cards: a save that failed is said under its picture too, after another card was pressed", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 7;
    const root = await openCards();
    const [first, second] = tiles(root);
    const row = await openTile(root, first);
    const restore = refuseWrites(cards, "mob0");
    try {
        await saveRow(row, 8);
        await openTile(root, second);
        assert.equal(note(first), "Not saved");
    } finally {
        restore();
    }
    await openTile(root, first);
    assert.match(saveState(row), /save-state--error/, "the reason is still there");
    await saveRow(row, 9);
    await until(() => note(first) === "9", "the next try to clear it");
});

test("cards: a card that didn't save says so until All to saves it, or a Refresh reads it", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 0;
    cards.mob1 = 0;
    const root = await openCards();
    const [first] = tiles(root);
    const row = await openTile(root, first);
    const fail = async () => {
        const restore = refuseWrites(cards, "mob0");
        await saveRow(row, 8).finally(restore);
        await until(() => note(first) === "Not saved", "the refusal under its picture");
    };
    await fail();
    await press(allTo(root, 2));
    await until(() => cards.mob0 === 21 && note(first) === "21", "All to to take it back");
    assert.doesNotMatch(saveState(row), /save-state--error/, "in its row too");
    await fail();
    await button(root, "Refresh").listeners.click({});
    await until(() => note(first) === "21", "Refresh to take it back");
    assert.equal(field(row).value, "21", "the field shows what the game holds");
});

// An undo reads the page again, and that read took the card's reason back with the others'.
test("cards: an undo the game refused still says why after the page read again", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 3;
    const root = await openCards();
    const row = await openTile(root, tiles(root)[0]);
    await saveRow(row, 5);
    cards.mob0 = 77; // the game moved on
    await byClass(row, "save-state__undo")[0].listeners.click({});
    await until(() => field(row).value === "77", "the read after it");
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(words(row), "changed since: now 77");
    assert.equal(note(tiles(root)[0]), "77", "the value was saved: its picture shows what the game holds");
});

test("cards: after Set all and its undo an opened card shows what the game holds, and leaving it writes nothing", async () => {
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const cards = gga.Cards[0].h;
    Object.assign(cards, { mob0: 3, mob1: 4 });
    const root = await openCards();
    const rows = [];
    for (const tile of tiles(root).slice(0, 2)) rows.push(await openTile(root, tile));
    const showsTheGame = async (when) => {
        for (const [i, row] of rows.entries()) {
            await until(() => field(row).value === String(cards[`mob${i}`]), `card ${i}'s field, ${when}`);
            assert.equal(note(tiles(root)[i]), String(cards[`mob${i}`]));
            const writes = cardWrites();
            const stops = elements(row).filter((node) => ["button", "input"].includes(node.nodeName));
            for (const [at, target] of stops.entries())
                row.listeners.focusout({ target, currentTarget: row, relatedTarget: stops[at + 1] ?? null });
            await new Promise((resolve) => setTimeout(resolve, 60));
            assert.equal(cardWrites(), writes, `the keys wrote nothing, ${when}`);
        }
    };
    const tool = byClass(root, "account-setall-row")[0];
    const input = field(tool);
    input.value = "50";
    input.listeners.input({ target: input });
    await press(button(tool, "Set all"));
    await until(() => cards.mob0 === 50 && cards.mob1 === 50, "both cards");
    await showsTheGame("after Set all");
    await undoAction((await fetchChanges()).actions[0].id);
    await until(() => cards.mob0 === 3 && cards.mob1 === 4, "the old amounts");
    await showsTheGame("after its undo");
});

test("cards: Set all does nothing while the search shows no card", async () => {
    const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
    const root = await openCards();
    const tool = byClass(root, "account-setall-row")[0];
    const input = field(tool);
    input.value = "50";
    input.listeners.input({ target: input });
    const setAll = button(tool, "Set all");
    searchHits.val = new Set();
    try {
        await until(() => setAll.attributes["aria-disabled"] === "true", "Set all to be off");
        const before = cardWrites();
        await press(setAll);
        assert.equal(cardWrites(), before, "nothing written");
        assert.doesNotMatch(classes(setAll), /success/, "and no ✓ for it");
    } finally {
        searchHits.val = null;
    }
    await until(() => setAll.attributes["aria-disabled"] === "false", "Set all to be on again");
});

test("card search: All to a tier that would lower cards asks in the tray, and lowers them on the answer", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 37;
    cards.mob1 = 74;
    const root = await openCards();
    const before = cardWrites();
    await press(allTo(root, 1));
    assert.equal(trayLine(root), "Lower 2 cards to tier 1?", "it asks");
    assert.equal(cardWrites(), before, "nothing written");

    await press(answer(root));
    await until(() => cards.mob0 === 6 && cards.mob1 === 6, "the cards to come down to tier 1");
    assert.equal(trayLine(root), "All 2 cards");
});

test("card search: All to a tier that only raises runs on one press", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 0;
    cards.mob1 = 0;
    const root = await openCards();
    await press(allTo(root, 2));
    await until(() => cards.mob0 === 21 && cards.mob1 === 21, "the cards to reach tier 2");
    assert.equal(trayLine(root), "All 2 cards", "it didn't ask");
});

test("card search: a card's tier pick sets its amount to the tier's least", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 0;
    const root = await openCards();
    const row = await openTile(root, tiles(root)[0]);
    await press(tierOf(row, 3));
    await until(() => cards.mob0 === 46, "the amount to become tier 3's least");
    await until(() => text(byClass(row, "press-head__line")[1]) === "Next tier at 126", "what the next tier needs");
    assert.ok(classes(tierOf(row, 3)).includes("is-picked"));
    assert.equal(note(tiles(root)[0]), "46");
});

test("cards: the field counts every card of a big amount, its picture a short one; typed short works too", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 99999;
    const root = await openCards();
    const [tile] = tiles(root);
    const row = await openTile(root, tile);
    const step = (way) => elements(row).find((node) => node.attributes?.["aria-label"] === way);
    assert.deepEqual([field(row).value, note(tile)], ["99,999", "99,999"]);

    await saveRow(row, "5M");
    assert.deepEqual([words(row), cards.mob0, field(row).value, note(tile)], ["saved", 5e6, "5,000,000", "5M"]);
    await press(step("Raise"));
    assert.equal(field(row).value, "5,000,001");
    await saveRow(row, "1,234,567");
    await until(() => cards.mob0 === 1234567, "a number with commas to save");
    await saveRow(row, "41");
    await press(step("Lower"));
    assert.equal(field(row).value, "40");
});

test("cards: Set all sets every card of the region on Enter, and asks when that lowers one", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 10;
    cards.mob1 = 30;
    const root = await openCards();
    const tool = byClass(root, "account-setall-row")[0];
    const type = (value) => {
        const input = field(tool);
        input.value = value;
        input.listeners.input({ target: input });
    };
    type("50");
    await press(button(tool, "Set all"));
    await until(() => cards.mob0 === 50 && cards.mob1 === 50, "both cards");
    type("20");
    await press(button(tool, "Set all"));
    await until(() => trayLine(root) === "Lower 2 cards to 20?", "the question");
    await press(answer(root));
    await until(() => cards.mob0 === 20 && cards.mob1 === 20, "the answer to lower them");
});

test("card search: a refused All to says why on the tray's line, and the next press clears it", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 0;
    cards.mob1 = 0;
    const root = await openCards();
    const restore = refuseWrites(cards, "mob0");
    try {
        await press(allTo(root, 4));
        await until(() => trayLine(root) === "Game kept old value.", "the reason");
    } finally {
        restore();
    }
    await press(allTo(root, 4));
    await until(() => trayLine(root) === "All 2 cards", "the retry to clear it");
});

test("cards: Set all stands there before a number is typed, and writes nothing until one is", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 10;
    const root = await openCards();
    const tool = byClass(root, "account-setall-row")[0];
    assert.ok(button(tool, "Set all"), "it's there");
    assert.ok(!classes(tool).includes("is-typed"), "quiet");
    const before = cardWrites();
    await press(button(tool, "Set all"));
    assert.equal(cardWrites(), before, "nothing written");
    assert.equal(cards.mob0, 10);
    const input = field(tool);
    input.value = "50";
    input.listeners.input({ target: input });
    await until(() => classes(tool).includes("is-typed"), "the button to wake up");
});

const pickRegion = async (root, name) => {
    const options = () => byClass(root, "picture-row__item");
    await until(() => options().length > 1, "the regions");
    const names = options().map((node) => text(byClass(node, "picture-row__name")[0]));
    await press(options()[names.indexOf(name)]);
    return names;
};

test("cards: All regions stands first in the row, and the right side then changes every card", async () => {
    const cards = gga.Cards[0].h;
    const root = await openCards();
    await openTile(root, tiles(root)[0]);
    const names = await pickRegion(root, "All regions");
    assert.deepEqual(names.slice(0, 2), ["All regions", "Blunder Hills"]);
    const n = tiles(root).length;
    assert.ok(n > 2, "more than one region's cards, all made");
    await until(() => trayLine(root) === `All ${n} cards`, "every card on the tray");
    assert.ok(!byClass(root, "press-tile").some((node) => classes(node).includes("is-open")), "nothing pressed");

    const tool = byClass(root, "account-setall-row")[0];
    const type = async (value) => {
        const input = field(tool);
        input.value = value;
        input.listeners.input({ target: input });
        await press(button(tool, "Set all"));
    };
    const amounts = () => new Set(tiles(root).map(note));
    await type("50000");
    if (/^Lower/.test(trayLine(root))) await press(answer(root));
    await until(() => amounts().size === 1 && amounts().has("50,000"), "every card");
    assert.equal(cards.mob0, 50000);
    await type("20");
    await until(() => trayLine(root) === `Lower ${n} cards to 20?`, "the question to name them all");
    // Another region is another question.
    await pickRegion(root, "Blunder Hills");
    await until(() => trayLine(root) === "All 2 cards", "that region's cards again");
    assert.equal(cards.mob0, 50000, "nothing lowered");
});

// A card from a later update isn't in the account's list until it drops: one such card held back the whole Undo all.
test("cards: a bulk change with a card the account never had can be undone", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 7;
    delete cards.mob1;
    const root = await openCards();
    await press(allTo(root, 3));
    await until(() => cards.mob0 === 46 && cards.mob1 === 46, "both cards at tier 3");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    let action;
    await until(async () => {
        [action] = (await fetchChanges()).actions;
        return action.entries.length === 2 && action.entries[0].after === 46;
    }, "the change in History");
    await undoAction(action.id);
    assert.equal(cards.mob0, 7);
    assert.equal("mob1" in cards, false, "a card nobody has isn't in the game's list");
});

test("cards: the right side keeps the last cards pressed, not every one there was", async () => {
    gga.Cards[0].h.mob0 = 1;
    const root = await openCards();
    await pickRegion(root, "All regions");
    const all = tiles(root);
    assert.ok(all.length > 14, "enough cards to press");
    for (const tile of all) await openTile(root, tile);
    const kept = byClass(root, "press-side__one").length;
    assert.ok(kept <= 13, `the tools for all and 12 cards, not ${kept}`);
    const row = await openTile(root, all[0]);
    await saveRow(row, 7);
    await until(() => note(all[0]) === "7", "a card made anew to save");
});

test("cards: with many failed saves kept on the right side, the card pressed next still opens", async () => {
    gga.Cards[0].h.mob0 = 1;
    const root = await openCards();
    await pickRegion(root, "All regions");
    const all = tiles(root);
    assert.ok(all.length > 14, "enough cards to press");
    for (const tile of all.slice(0, 13)) {
        const row = await openTile(root, tile);
        // As a save that failed marks it.
        row.setAttribute("class", `${row.attributes.class ?? row.className} is-save-failed`);
    }
    await openTile(root, all[13]);
    assert.equal(byClass(root, "is-save-failed").length, 13, "the failed ones keep saying why");
});

// Game v145 put Extreme Resources in at region 10 (#491): a region goes by its first card picture's letter, not its place.
test("card regions: a region the game puts in shifts no names, and one the page doesn't know shows in Other cards", async () => {
    const lists = gga.CustomLists.h;
    const stuff = lists.CardStuff;
    lists.CardStuff = [
        [
            ["mob90", "Q0", "5"],
            ["mob91", "Q1", "5"],
            ["mob92", "Q2", "5"],
        ],
        ...stuff,
    ];
    gga.Cards[0].h.mob90 = 3;
    try {
        const root = await openCards();
        const parts = byClass(root, "press-part").filter((node) => node.attributes.hidden === false);
        const nameOf = (part) => text(byClass(part, "account-section__title")[0]);
        assert.deepEqual(parts.map(nameOf), [
            ...["Blunder Hills", "Yum-Yum Desert", "Easy Resources", "Medium Resources", "Frostbite Tundra"],
            ...["Hard Resources", "Hyperion Nebula", "Smolderin' Plateau", "Spirited Valley", "Shimmerfin Deep"],
            ...["Extreme Resources", "Dungeons", "Bosses and Nightmares", "Events", "Other cards"],
        ]);
        assert.equal(trayLine(root), "All 2 cards", "not the unknown region's 3");
        const part = (name) => parts.find((node) => nameOf(node) === name);
        assert.equal(byClass(part("Events"), "press-tile").length, 2, "the last region's cards under Events");
        assert.match(text(part("Other cards")), /mob90/, "the unknown region's card the account has");
    } finally {
        lists.CardStuff = stuff;
        delete gga.Cards[0].h.mob90;
    }
});

// Card pictures come from the player's running game; the fake game has none, so names and numbers stand alone.
const bigArt = (row) =>
    String(elements(byClass(row, "press-head__art")[0]).find((node) => node.nodeName === "img").attributes.src);

test("card pictures: without pictures from the game the page keeps no room for them", async () => {
    const root = await openCards();
    assert.ok(
        requests.some((entry) => entry.includes("/game/pictures")),
        "it asked the game"
    );
    assert.ok(byClass(root, "cards-page")[0].classList.contains("no-pictures"));
});

// Stand-ins for the game's strips and the browser's canvas, so a test can read what a row painted: each strip's "PNG"
// names its pictures, and a canvas's data URL lists the pictures drawn into it, in order (a lightened blank card ends
// in "light"). The pictures stay in the page's memory for the menu's session: these tests come after the other card
// tests.
const strips = new Map();
const standInPictures = () => {
    const realCreate = globalThis.document.createElement;
    const realImage = globalThis.Image;
    const realHelper = game.page.getGamePictures;
    game.page.getGamePictures = (kind, names) => {
        const png = `data:image/png;base64,${Buffer.from(`${kind}:${names.join(",")}`).toString("base64")}`;
        strips.set(png, { kind, names });
        // The game has no picture of card Q9.
        return { png, pictures: names.map((name, i) => (name === "Q9" ? null : { x: i * 10, width: 10, height: 10 })) };
    };
    globalThis.Image = class {
        decode() {
            return Promise.resolve();
        }
    };
    globalThis.document.createElement = (name) => {
        const node = realCreate(name);
        if (name !== "canvas") return node;
        // Its width set, the next picture's too, empties a canvas.
        let width = 0;
        Object.defineProperty(node, "width", {
            get: () => width,
            set: (to) => {
                width = to;
                node.drawn = [];
            },
        });
        node.width = 0;
        node.getContext = () => ({
            drawImage: (source, sx) =>
                node.drawn.push(
                    ...(source.drawn ??
                        (() => {
                            const { kind, names } = strips.get(source.src);
                            return [`${kind}:${names[sx / 10]}`];
                        })())
                ),
            getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            putImageData: () => node.drawn.push("light"),
            clearRect: () => {},
        });
        node.toDataURL = () => `painted:${node.drawn.join("+")}`;
        return node;
    };
    return () => {
        globalThis.document.createElement = realCreate;
        globalThis.Image = realImage;
        game.page.getGamePictures = realHelper;
    };
};

// First of the tests with pictures: the frames aren't in the page's memory yet.
test("card pictures: frames that failed to load come in with Refresh, on the cards already on screen", async () => {
    gga.Cards[0].h.mob0 = 37;
    const restore = standInPictures();
    const give = game.page.getGamePictures;
    game.page.getGamePictures = (kind, names) => {
        if (kind === "card-frame") throw new Error("the frames didn't come");
        return give(kind, names);
    };
    try {
        const { loadArt } = await importRepo("src/ui/services/gamePictures.js");
        const root = await openCards();
        await loadArt("card", ["A0"]);
        const row = await openTile(root, tiles(root)[0]);
        assert.doesNotMatch(bigArt(row), /^painted/, "no card without its frame");
        game.page.getGamePictures = give;
        await button(root, "Refresh").listeners.click({});
        await until(() => bigArt(row) === "painted:card:A0+card-frame:3", "the card in its frame");
    } finally {
        restore();
    }
});

test("card pictures: the card in its tier's frame, the blank card at 0, and a tier pick changes only the picture", async () => {
    const cards = gga.Cards[0].h;
    cards.mob0 = 37; // tier 2 (6, 21, 46, ... for a base of 5)
    cards.mob1 = 0;
    const restore = standInPictures();
    try {
        const { loadArt } = await importRepo("src/ui/services/gamePictures.js");
        const root = await openCards();
        await loadArt("card", ["A0", "A1"]); // as the tiles near the screen do
        assert.ok(!byClass(root, "cards-page")[0].classList.contains("no-pictures"));
        const [first, second] = tiles(root);
        const none = await openTile(root, second);
        await until(
            () => bigArt(none) === "painted:card:Blank+light",
            "none owned: the blank card, lightened, no frame"
        );
        const row = await openTile(root, first);
        await until(() => bigArt(row) === "painted:card:A0+card-frame:3", "card A0 in tier 2's frame (CardsBorder3)");
        assert.deepEqual(
            byClass(row, "press-choice").map(
                (choice) => elements(choice).find(({ nodeName }) => nodeName === "img").attributes.src
            ),
            [2, 3, 4, 5, 6, 7].map((frame) => `painted:card:A0+card-frame:${frame}`),
            "its tiers are the card in the six frames"
        );
        for (const n of [1, 6, 3]) {
            await press(tierOf(row, n));
            await until(() => bigArt(row) === `painted:card:A0+card-frame:${n + 1}`, `tier ${n}'s frame`);
        }
        // Typed amounts (the row still shows the tier pick's ✓, so wait for the picture).
        await saveRow(row, 0);
        await until(() => bigArt(row) === "painted:card:Blank+light", "down to 0: the blank card");
        assert.equal(cards.mob0, 0);
        await saveRow(row, 5);
        await until(() => bigArt(row) === "painted:card:A0", "owned, below tier 1: the card without a frame");
    } finally {
        restore();
    }
});

test("press page: a tile's picture is asked for and painted once it comes near the screen, and only then", async () => {
    const { PressTile, usePress } = await importRepo("src/ui/components/views/account/components/PressPage.js");
    const wanted = [];
    let see;
    const realObserver = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class {
        constructor(callback) {
            see = callback;
        }
        observe() {}
        disconnect() {}
    };
    try {
        const page = usePress({ want: (names) => wanted.push(...names) });
        const tile = (id) => PressTile({ press: page, id, name: id, picture: `${id}.png`, art: () => `art:${id}` });
        const [near, far] = [tile("near"), tile("far")];
        page.lookIn({ contains: () => true });
        const src = (node) => String(elements(node).find(({ nodeName }) => nodeName === "img").attributes.src);
        see([
            { target: near, isIntersecting: true },
            { target: far, isIntersecting: false },
        ]);
        await until(() => src(near) === "art:near", "the near one's picture");
        assert.notEqual(src(far), "art:far");
        see([{ target: near, isIntersecting: true }]);
        assert.deepEqual(wanted, ["near.png"], "asked once");
    } finally {
        globalThis.IntersectionObserver = realObserver;
    }
});

const BUNDLES = "src/ui/pages/account/bundles/bundles.js";
// A pack is a picture in the grid; pressed, the right side has its switch: on is owned. A flip buys it (on) or marks it not
// received (off).
const switchOf = (row) => elements(row).find((node) => node.attributes.role === "switch");
const isOn = (row) => {
    const checked = switchOf(row).attributes.checked;
    return Boolean(typeof checked === "function" ? checked() : checked);
};
const flip = (row, on) => switchOf(row).listeners.change({ target: { checked: on } });
// The line under the switch, and only why a flip failed.
const switchNote = (row) => text(byClass(row, "press-switch__note")[0]);
const flipReason = (row) =>
    text(byClass(row, "press-switch__note").find((node) => classes(node).includes("is-failed")));
const ownedFlag = (node) => node.attributes["data-code"] ?? /\bb[a-z]n_[a-z]\b/.exec(node.attributes["data-search"])[0];
const packTiles = (root) => byClass(root, "press-tile");
const packTile = (root, code) => packTiles(root).find((node) => ownedFlag(node) === code);
const tileNote = (root, row) => text(byClass(packTile(root, ownedFlag(row)), "press-tile__note")[0]);
const shownOwned = (tile) => !classes(tile).split(" ").includes("is-bare");
// A pack's right side, pressed first unless it is there already.
const openPack = async (root, code) => {
    const side = () => byClass(root, "bundle-pack").find((node) => ownedFlag(node) === code);
    if (!side()) {
        await until(() => packTile(root, code), `the ${code} pack`);
        packTile(root, code).listeners.click({ detail: 1 });
        await until(side, `${code} on the right`);
    }
    return side();
};
// A pack owned ("Unbuy" could take it away) or not ("Buy" could buy it).
const rowWith = async (root, label) => {
    const found = () => packTiles(root).find((tile) => shownOwned(tile) === (label === "Unbuy"));
    await until(found, "a pack");
    return openPack(root, ownedFlag(found()));
};
// The right side with nothing pressed, for the open tab: how many packs it acts on, how many are owned, or its question.
const restOf = (root) =>
    byClass(root, "bundle-all").find(
        ({ attributes: { hidden } }) => !(typeof hidden === "function" ? hidden() : hidden)
    );
const packLine = (root) => {
    const [label] = byClass(restOf(root), "tabbed-list__tools-label");
    if (/is-question|is-failure/.test(classes(label))) return text(label);
    return `${text(label)} · ${text(byClass(restOf(root), "press-values__where")[0])}`;
};
const buyAllOf = (root) => button(byClass(root, "bundle-all")[0], "Buy all");
const buyable = (root) => {
    const [, total, owned] = /(\d+) (?:matching )?packs? · (\d+) owned/.exec(packLine(root)) ?? [];
    return Number(total) - Number(owned);
};
const pressBuyAll = (root) => buyAllOf(root).listeners.click({ preventDefault() {}, currentTarget: buyAllOf(root) });
const answerYes = (root) => byClass(root, "tabbed-list__yes")[0].listeners.click({});

const STARTER_PACKS = ["bon_w", "bon_x", "bon_y"];
const showTab = (root, label) =>
    byClass(root, "tabbed-list__tab")
        .find((node) => text(node).trim() === label)
        .listeners.click({ preventDefault() {} });

// A switch-off asks the game's unbuy (the cheat), which takes the pack's slots back as if it was never bought.
const isUnbuy = (url, options) => String(url).includes("/toggle") && /^unbuy /.test(JSON.parse(options.body).action);
const failedAnswer = (error) =>
    new Response(JSON.stringify({ error }), { status: 500, headers: { "content-type": "application/json" } });

test("bundles: a refused switch-off says why on its switch, once, and the next try clears it", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const row = await rowWith(root, "Unbuy");
    const received = gga.BundlesReceived.h;
    const realFetch = globalThis.fetch;
    // The game refuses when an inventory's items would fit nowhere (it would delete them).
    globalThis.fetch = async (url, options) =>
        isUnbuy(url, options)
            ? new Response(JSON.stringify({ ok: false, message: "Needs room for 2 items first." }), {
                  headers: { "content-type": "application/json" },
              })
            : realFetch(url, options);
    try {
        await flip(row, false);
        assert.equal(flipReason(row), "Needs room for 2 items first.");
        assert.equal(tileNote(root, row), "Not saved", "and under its picture");
        assert.ok(isOn(row), "still bought");
    } finally {
        globalThis.fetch = realFetch;
    }
    await flip(row, false);
    assert.equal(flipReason(row), "", "the retry cleared it");
    assert.equal(tileNote(root, row), "Not owned");
    assert.ok(!isOn(row));
    received[ownedFlag(row)] = 1;
});

const failCatalogOnce = () => {
    const realFetch = globalThis.fetch;
    let failed = false;
    globalThis.fetch = async (url, options) => {
        if (!failed && String(url).includes("/game/bundles")) {
            failed = true;
            return new Response(JSON.stringify({ error: "the game is busy" }), {
                status: 500,
                headers: { "content-type": "application/json" },
            });
        }
        return realFetch(url, options);
    };
    return () => (globalThis.fetch = realFetch);
};

test("bundles: a Buy whose first ownership read fails reads the game again, so the row shows it owned", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const row = await rowWith(root, "Buy");
    const code = ownedFlag(row);
    const received = gga.BundlesReceived.h;
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("/toggle")) return realFetch(url, options);
        received[code] = 1; // the game took the purchase
        return new Response(JSON.stringify({ ok: true, message: "bought" }), {
            headers: { "content-type": "application/json" },
        });
    };
    const restore = failCatalogOnce();
    try {
        await flip(row, true);
        // Its switch says why (until the read after the failure shows it owned, which takes the reason away).
        assert.ok(["the game is busy", ""].includes(flipReason(row)));
        await until(() => isOn(row), "the row to show the bundle owned");
    } finally {
        restore();
        globalThis.fetch = realFetch;
        delete received[code]; // never received again: the game has no key for it
    }
});

test("bundles: a failed Unbuy reads the game again, so the row shows what the game holds", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const row = await rowWith(root, "Unbuy");
    const code = ownedFlag(row);
    const received = gga.BundlesReceived.h;
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        if (!isUnbuy(url, options)) return realFetch(url, options);
        received[code] = 0; // it landed, but the answer was lost
        return failedAnswer("the connection dropped");
    };
    try {
        await flip(row, false);
        await until(() => !isOn(row), "the row to show the bundle not owned");
    } finally {
        globalThis.fetch = realFetch;
        received[code] = 1;
    }
});

// Lumi: un-buy leaves the account as if the pack was never bought. The game moves the items in the slots it gave into
// free ones; chest items without room wait in its slots (the catalog's `waiting`), said on its switch's line.
test("bundles: an Unbuy reads the game again, and says on its switch what waits in the pack's slots", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const row = await rowWith(root, "Unbuy");
    const code = ownedFlag(row);
    const received = gga.BundlesReceived.h;
    const shown = () => /wait/.test(switchNote(row));
    const catalog = game.page.getBundleCatalog;
    let waiting = 3;
    game.page.getBundleCatalog = () =>
        catalog().map((bundle) => ({ ...bundle, waiting: bundle.code === code && !bundle.owned ? waiting : 0 }));
    const realFetch = globalThis.fetch;
    const asked = [];
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/toggle")) asked.push(JSON.parse(options.body).action);
        else if (/\/write/.test(String(url))) asked.push("a direct write");
        return realFetch(url, options);
    };
    try {
        assert.equal(shown(), false, "nothing waits while it's bought");
        await flip(row, false);
        assert.deepEqual(asked, [`unbuy ${code}`], "through the game's unbuy, nothing else");
        await until(shown, "the read after it to show what waits");
        assert.equal(switchNote(row), "3 items wait in its slots. Buy it again to get them.");
        assert.equal(flipReason(row), "", "no failure: the un-buy went through");

        waiting = 1;
        await button(root, "Refresh").listeners.click({});
        await until(() => switchNote(row).startsWith("1 item waits"), "one");
        received[code] = 1; // bought again: they're back in its slots
        await button(root, "Refresh").listeners.click({});
        await until(() => !shown(), "the line to go");
    } finally {
        globalThis.fetch = realFetch;
        game.page.getBundleCatalog = catalog;
        received[code] = 1;
    }
});

test("bundles: the read after a failed Unbuy that answers after a newer Refresh doesn't put old ownership back", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const row = await rowWith(root, "Unbuy");
    const code = ownedFlag(row);
    const received = gga.BundlesReceived.h;
    const realFetch = globalThis.fetch;
    let release;
    const answer = new Promise((resolve) => (release = resolve));
    let held = false;
    globalThis.fetch = async (url, options) => {
        if (isUnbuy(url, options)) return failedAnswer("the game refused");
        const response = await realFetch(url, options);
        if (String(url).includes("/game/bundles") && !held) {
            held = true; // the read after the failure: the game still holds the bundle then
            await answer;
        }
        return response;
    };
    try {
        await flip(row, false);
        await until(() => held, "the read after the failure");
        received[code] = 0; // the player gives it back in game
        await button(root, "Refresh").listeners.click({});
        await until(() => !isOn(row), "the Refresh to show it not owned");
        release();
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.ok(!isOn(row), "the older read didn't put Unbuy back");
    } finally {
        globalThis.fetch = realFetch;
        release();
        received[code] = 1;
    }
});

test("bundles: an Unbuy that fails while the read after another failure runs gets a read of its own", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const received = gga.BundlesReceived.h;
    const first = await rowWith(root, "Unbuy");
    const second = await rowWith(root, "Buy");
    const code = ownedFlag(second);
    received[code] = 1; // a second owned bundle
    await button(root, "Refresh").listeners.click({});
    await until(() => isOn(second), "the second bundle to show owned");
    const realFetch = globalThis.fetch;
    let release;
    const answer = new Promise((resolve) => (release = resolve));
    let held = false;
    let writes = 0;
    globalThis.fetch = async (url, options) => {
        if (isUnbuy(url, options)) {
            if (++writes === 2) received[code] = 0; // the second Unbuy lands, but its answer is lost
            return failedAnswer("the connection dropped");
        }
        const response = await realFetch(url, options);
        if (String(url).includes("/game/bundles") && !held) {
            held = true; // the read after the first failure: the second bundle is still owned then
            await answer;
        }
        return response;
    };
    try {
        await flip(first, false);
        await until(() => held, "the read after the first failure");
        await flip(second, false);
        release();
        await until(() => !isOn(second), "the second bundle to show not owned");
    } finally {
        globalThis.fetch = realFetch;
        release();
        delete received[code];
        received[ownedFlag(first)] = 1;
    }
});

test("bundles: the read after a failure that answers after another bundle's Unbuy landed doesn't show it owned again", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const received = gga.BundlesReceived.h;
    const first = await rowWith(root, "Unbuy");
    const second = await rowWith(root, "Buy");
    const code = ownedFlag(second);
    received[code] = 1; // a second owned bundle
    await button(root, "Refresh").listeners.click({});
    await until(() => isOn(second), "the second bundle to show owned");
    const realFetch = globalThis.fetch;
    let release;
    const answer = new Promise((resolve) => (release = resolve));
    let held = false;
    let writes = 0;
    globalThis.fetch = async (url, options) => {
        if (isUnbuy(url, options) && ++writes === 1) return failedAnswer("the game refused");
        const response = await realFetch(url, options);
        if (String(url).includes("/game/bundles") && !held) {
            held = true; // the read after the first failure: the second bundle is still owned then
            await answer;
        }
        return response;
    };
    try {
        await flip(first, false);
        await until(() => held, "the read after the failure");
        await flip(second, false); // lands
        assert.ok(!isOn(second));
        release();
        await new Promise((resolve) => setTimeout(resolve, 100));
        assert.ok(!isOn(second), "the older read didn't put Unbuy back");
    } finally {
        globalThis.fetch = realFetch;
        release();
        delete received[code];
        received[ownedFlag(first)] = 1;
    }
});

test("bundles: Buy all ends when its ownership poll fails after another read showed a bundle owned", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const count = buyable(root) - 1; // Robot Pack isn't out yet, so Buy all leaves it out
    const received = gga.BundlesReceived.h;
    const before = { ...received };
    const realFetch = globalThis.fetch;
    let toggles = 0;
    let catalogReads = 0;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/toggle")) {
            const code = JSON.parse(options.body).action.split(" ")[1];
            // The last buy fails (its failure reads the catalog, which shows the others owned); the rest land.
            if (++toggles === count)
                return new Response(JSON.stringify({ error: "the cheat didn't run" }), {
                    status: 500,
                    headers: { "content-type": "application/json" },
                });
            received[code] = 1;
            return new Response(JSON.stringify({ ok: true, message: "bought" }), {
                headers: { "content-type": "application/json" },
            });
        }
        // The ownership poll's read (the second catalog read after the press) fails.
        if (String(url).includes("/game/bundles") && toggles > 0 && ++catalogReads === 2)
            return new Response(JSON.stringify({ error: "the game is busy" }), {
                status: 500,
                headers: { "content-type": "application/json" },
            });
        return realFetch(url, options);
    };
    try {
        await pressBuyAll(root); // asks in the tray first
        void answerYes(root);
        await until(() => /Some packs didn't arrive/.test(packLine(root)), "Buy all to end and say why");
    } finally {
        globalThis.fetch = realFetch;
        // Every bundle back as it was, the ones this test bought first included.
        for (const code of Object.keys(received)) if (!(code in before)) delete received[code];
    }
});

test("bundles: a flip whose buy fails says why on its switch; Buy all says why there too, and under each picture", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const row = await rowWith(root, "Buy");
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) =>
        String(url).includes("/toggle")
            ? new Response(JSON.stringify({ error: "the cheat didn't run" }), {
                  status: 500,
                  headers: { "content-type": "application/json" },
              })
            : realFetch(url, options);
    try {
        await flip(row, true);
        assert.equal(flipReason(row), "the cheat didn't run");
        assert.equal(tileNote(root, row), "Not bought");
        await button(root, "Refresh").listeners.click({});
        await until(() => flipReason(row) === "" && tileNote(root, row) === "Not owned", "Refresh to take it back");

        await pressBuyAll(root); // asks in the tray first
        await answerYes(root);
        await until(() => /Some packs didn't arrive/.test(packLine(root)), "Buy all to say why");
        assert.equal(flipReason(row), "the cheat didn't run");
        assert.equal(tileNote(root, row), "Not bought");
        await button(root, "Refresh").listeners.click({});
        await until(() => /^All \d+ packs · /.test(packLine(root)), "Refresh to take Buy all's back too");
    } finally {
        globalThis.fetch = realFetch;
    }
});

test("bundles: a pack that was or may be paid for stays on, and its switch says why", async () => {
    const received = gga.BundlesReceived.h;
    const kept = { ...received };
    const { firebase } = await importRepo("src/cheats/core/globals.js");
    const { getLoad, loadStatus } = firebase;
    Object.assign(received, { bun_a: 1, bun_b: 1 });
    const off = (row) => {
        const { disabled } = switchOf(row).attributes;
        return typeof disabled === "function" ? disabled() : disabled;
    };
    try {
        firebase.getLoad = (code) => (code === "bun_a" ? 1 : -1);
        const root = await openPage(BUNDLES, "press-tile");
        const paid = await openPack(root, "bun_a");
        await until(() => off(paid), "the paid pack's switch to stay");
        assert.equal(switchNote(paid), "Paid for. The game would hand its items out again.");
        const free = await openPack(root, "bun_b");
        assert.equal(Boolean(off(free)), false);
        firebase.loadStatus = () => 2;
        await button(root, "Refresh").listeners.click({});
        await until(() => off(free), "every pack to stay without the server's save");
        assert.equal(switchNote(free), "The game didn't load its server save. Restart the game first.");
    } finally {
        Object.assign(firebase, { getLoad, loadStatus });
        for (const code of Object.keys(received)) delete received[code];
        Object.assign(received, kept);
    }
});

test("bundles: before it is bought, a starter pack says what it puts on, and a new pack that nothing is known of it", async () => {
    const received = gga.BundlesReceived.h;
    const kept = { ...received };
    for (const code of ["bon_w", "bon_x"]) delete received[code];
    const { gameContext } = await importRepo("src/cheats/core/globals.js");
    const messages = gameContext["scripts.CustomMapsREAL"].GemPopupBundleMessages().h;
    messages.ban_z = "A pack from a later game update.";
    try {
        const root = await openPage(BUNDLES, "press-tile");
        assert.match(switchNote(await openPack(root, "bon_w")), /^Puts its cape on\./);
        assert.match(
            switchNote(await openPack(root, "bon_x")),
            /^Puts its cape and outfit on: take a worn outfit off first\./
        );
        const fresh = await openPack(root, "ban_z");
        assert.match(text(fresh), /What it gives isn't known yet|Not out yet/);
        assert.equal(byClass(fresh, "bundle-gives__part").length, 0, "and nothing is made up");
    } finally {
        delete messages.ban_z;
        Object.assign(received, kept);
    }
});

test("bundles: a pack whose picture doesn't load says Owned or Not owned in sight", async () => {
    const catalog = game.page.getBundleCatalog;
    game.page.getBundleCatalog = () => catalog().map((bundle) => ({ ...bundle, picture: true }));
    const root = await openPage(BUNDLES, "press-tile").finally(() => (game.page.getBundleCatalog = catalog));
    const [tile] = packTiles(root);
    const word = () => byClass(tile, "press-tile__note")[0].childNodes.find((node) => node.nodeType === 1);
    assert.equal(classes(word()), "sr-only");
    elements(tile)
        .find(({ nodeName }) => nodeName === "img")
        .onerror();
    await until(() => classes(word()) === "", "the word in the picture's stead");
});

// Robot Pack (bon_q) isn't sold yet: the game has no picture for it and buying gives nothing.
test("bundles: Robot Pack says Not out yet, can't be switched on, and Buy all leaves it out", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const robot = await openPack(root, "bon_q");
    assert.equal(isOn(robot), false);
    assert.equal(switchNote(robot), "Not out yet.");
    assert.equal(tileNote(root, robot), "Not out yet");
    const locked = switchOf(robot).attributes.disabled;
    assert.ok(typeof locked === "function" ? locked() : locked, "its switch is locked");

    const notOwned = buyable(root);
    pressBuyAll(root);
    await until(() => /^Buy \d+ packs?\?/.test(packLine(root)), "Buy all to ask");
    assert.equal(Number(/^Buy (\d+)/.exec(packLine(root))[1]), notOwned - 1, "Buy all asks for every pack but Robot");
});

// A pack's picture comes from the player's running game, the name under it; the fake game has none.
const pictureOf = (row) => elements(row).find((node) => node.nodeName === "img");

// Lumi: packs in release order, as the game has them (bun_a..bun_z, bon_a.., ban_a..), not by name.
test("bundles: the packs keep the game's order, not the names' order", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const catalog = game.page.getBundleCatalog().map(({ code }) => code);
    await until(() => packTiles(root).length, "the packs");
    const rows = packTiles(root).map(ownedFlag);
    const gemShop = (codes) => codes.filter((code) => !STARTER_PACKS.includes(code));
    assert.deepEqual(gemShop(rows), gemShop(catalog));
    assert.equal(rows[0], "bun_a", "Lava Supporter Pack first, not 5th Birthday Bundle");
});

test("bundles: without pictures from the game every pack shows just its name, and says whether it is owned", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    const lava = await openPack(root, "bun_a");
    assert.equal(packTiles(root).filter(pictureOf).length, 0, "none asks for a picture");
    assert.equal(text(byClass(packTile(root, "bun_a"), "press-tile__name")[0]), "Lava Supporter Pack");
    assert.equal(byClass(packTile(root, "bun_a"), "sr-only").length, 0, "dim says nothing without one");
    assert.equal(byClass(lava, "press-head__art")[0].hidden, true, "nothing kept for it on the right");
});

test("bundles: a pack the game has a picture of shows it above its name; one that doesn't load leaves the name", async () => {
    const catalog = game.page.getBundleCatalog;
    // The real game's catalog: every pack's picture is loaded, but Robot Pack's, which the game hasn't got.
    game.page.getBundleCatalog = () => catalog().map((bundle) => ({ ...bundle, picture: !bundle.notOutYet }));
    try {
        const root = await openPage(BUNDLES, "press-tile");
        const side = await openPack(root, "bun_a");
        const lava = packTile(root, "bun_a");
        const picture = pictureOf(side);
        assert.equal(picture.attributes.src, "/api/game/bundle-picture?code=bun_a");
        assert.equal(picture.attributes.alt, "", "the name says it, so the picture stays quiet for screen readers");
        assert.ok(pictureOf(lava), "in the grid too");
        assert.equal(classes(lava.childNodes[0]), "press-tile__art", "the picture comes first");
        assert.equal(text(byClass(lava, "sr-only")[0]), shownOwned(lava) ? "Owned" : "Not owned");
        assert.equal(pictureOf(packTile(root, "bon_q")), undefined, "Robot Pack has no picture to ask for");

        picture.onerror(); // the game closed, or wouldn't hand it over: a 404
        assert.equal(byClass(side, "press-head__art")[0].hidden, true);
        pictureOf(lava).onerror();
        assert.equal(lava.childNodes[0].hidden, true);
        assert.equal(text(byClass(lava, "press-tile__name")[0]), "Lava Supporter Pack");
    } finally {
        game.page.getBundleCatalog = catalog;
    }
});

// #197: 33 packs need free inventory slots. Without them the game drops the pack: no items, and never received.
test("bundles: a buy is refused without the free inventory slots the game needs", async () => {
    const { firebase } = await importRepo("src/cheats/core/globals.js");
    await importRepo("src/cheats/cheats/standalone.js");
    const { cheats } = await importRepo("src/cheats/core/registration.js");
    const sent = [];
    // As the game's: the message waits in its queue until its next frame (#346).
    firebase.addToMessageQueue = (a, b, c) => {
        sent.push([a, b, c]);
        firebase.messageQueue.push([a, b, c]);
    };
    const keys = ["InventorySlotsOwned", "InventoryOrder", "ItemQuantity"];
    const saved = keys.map((key) => [key, gga[key]]);
    gga.InventorySlotsOwned = 4;
    gga.InventoryOrder = ["Copper", "Blank", "Blank", "Blank", "Blank"]; // the fifth slot isn't owned
    gga.ItemQuantity = [5, 0, 0, 0, 0];
    try {
        assert.throws(() => cheats.buy.fn(["bun_d"]), { message: "Needs 4 free inventory slots." });
        assert.deepEqual(sent, [], "nothing was sent");
        cheats.buy.fn(["bun_e"]); // needs 3
        assert.deepEqual(sent, [["SERVER_CODE", "SERVER_ITEM_BUNDLE", "bun_e"]]);
    } finally {
        firebase.messageQueue.length = 0;
        for (const [key, value] of saved) value === undefined ? delete gga[key] : (gga[key] = value);
        delete firebase.addToMessageQueue;
    }
});

// Lumi: the starter packs go in a second tab of their own, with its own count. Buy all stays on the gem shop's tab
// only: each starter pack puts its cape and outfit on, so they are bought one at a time, and that tab says so where
// Buy all would be.
test("bundles: the starter packs are their own tab, with their own count and no Buy all", async () => {
    const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
    const root = await openPage(BUNDLES, "press-tile");
    const cards = () => packTiles(byClass(root, "bundle-grid").find((node) => classes(node).includes("is-cards")));
    await until(() => cards().length === 3, "the three starter packs");
    assert.deepEqual(cards().map(ownedFlag).sort(), STARTER_PACKS, "only the starter packs are in their tab");
    const tabs = byClass(root, "tabbed-list__tab").map((node) => text(node).trim());
    assert.deepEqual(tabs, ["Gem shop packs", "Starter packs"]);
    assert.match(packLine(root), /^All \d+ packs · \d+ owned$/, "the gem shop tab counts its own packs");
    const gemTotal = Number(/^All (\d+)/.exec(packLine(root))[1]);
    assert.equal(gemTotal, packTiles(root).length - 3, "and leaves the starter packs out");
    // Buy all is the gem shop tab's tool: shown there, out of sight on the starter tab.
    const buyAllShown = () => elements(restOf(root)).includes(buyAllOf(root));
    assert.ok(buyAllShown(), "the gem shop tab has Buy all");
    try {
        showTab(root, "Starter packs");
        await until(() => packLine(root) === "All 3 packs · 0 owned", "the starter tab's own count");
        assert.equal(buyAllShown(), false, "the starter tab has no Buy all");
        assert.equal(
            text(byClass(restOf(root), "bundle-about")[0]),
            "Bought one at a time: each puts its cape and outfit on."
        );

        // The top bar's search finds a starter pack in its tab too.
        searchHits.val = new Set(cards().filter((row) => ownedFlag(row) === "bon_y"));
        await until(() => packLine(root) === "1 matching pack · 0 owned", "the search's one card counted");
    } finally {
        searchHits.val = null;
        showTab(root, "Gem shop packs"); // the page comes back on the tab it was left on
    }
    await until(() => buyAllShown(), "back on the gem shop tab, Buy all to show again");
});

// CodeRabbit on #342: Buy all checks who is in play before it asks; a tab opened meanwhile isn't asked in.
test("bundles: a Buy all whose character check answers after another tab opened asks nothing", async () => {
    const root = await openPage(BUNDLES, "press-tile");
    await until(() => buyable(root) > 0, "a gem shop pack to buy");
    const realFetch = globalThis.fetch;
    let release;
    const held = new Promise((resolve) => (release = resolve));
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/game/computed/read")) await held;
        return realFetch(url, options);
    };
    try {
        const pressed = pressBuyAll(root);
        showTab(root, "Starter packs");
        release();
        await pressed;
        await until(() => packLine(root) === "All 3 packs · 0 owned", "the starter tab's own line");
        assert.equal(byClass(root, "tabbed-list__yes").filter((node) => text(node).trim()).length, 0, "no question");
        showTab(root, "Gem shop packs");
        await until(() => /^All \d+ packs · \d+ owned$/.test(packLine(root)), "the gem shop tab's line");
        assert.doesNotMatch(packLine(root), /^Buy /, "and none waits on the gem shop tab either");
    } finally {
        globalThis.fetch = realFetch;
        showTab(root, "Gem shop packs");
    }
});

// The gem shop's starter packs (Baby Troll, Balloonfish, Bubba the Seal) weren't listed. Two of them put an outfit on
// over the worn one, and with the cape slot taken and no free slot the cape replaces inventory slot 16's item.
test("bundles: the starter packs are listed; a buy is refused over a worn outfit or without a free slot", async () => {
    const { getBundleCatalog } = await importRepo("src/cheats/helpers/bundles.js");
    const { firebase } = await importRepo("src/cheats/core/globals.js");
    await importRepo("src/cheats/cheats/standalone.js");
    const { cheats } = await importRepo("src/cheats/core/registration.js");
    const listed = getBundleCatalog().filter(({ code }) => ["bon_w", "bon_x", "bon_y"].includes(code));
    assert.deepEqual(
        listed.map(({ code, name, slots, notOutYet }) => [code, name, slots, notOutYet]),
        [
            // No banner: the offers menu card is its picture, so it is on sale.
            ["bon_w", "Baby Troll Pack", 1, false],
            ["bon_x", "Balloonfish Pack", 1, false],
            ["bon_y", "Bubba the Seal Pack", 1, false],
        ]
    );
    const sent = [];
    firebase.addToMessageQueue = (a, b, c) => {
        sent.push([a, b, c]);
        firebase.messageQueue.push([a, b, c]);
    };
    const keys = ["InventorySlotsOwned", "InventoryOrder", "ItemQuantity", "EquipmentOrder"];
    const saved = keys.map((key) => [key, gga[key]]);
    const equipment = Array(16).fill("Blank");
    gga.EquipmentOrder = [equipment];
    gga.InventorySlotsOwned = 2;
    gga.InventoryOrder = ["Copper", "Copper"];
    gga.ItemQuantity = [5, 5];
    try {
        assert.throws(() => cheats.buy.fn(["bon_w"]), { message: "Needs 1 free inventory slot." });
        gga.InventoryOrder = ["Copper", "Blank"];
        gga.ItemQuantity = [5, 0];
        equipment[15] = "EquipmentGown2";
        assert.throws(() => cheats.buy.fn(["bon_x"]), { message: "Take off the outfit first, or it's lost." });
        assert.throws(() => cheats.buy.fn(["bon_y"]), { message: "Take off the outfit first, or it's lost." });
        assert.deepEqual(sent, [], "nothing was sent");
        cheats.buy.fn(["bon_w"]); // no outfit in it
        equipment[15] = "Blank";
        // Baby Troll sent, not given yet (the game paused): it takes the free slot first.
        assert.throws(() => cheats.buy.fn(["bon_y"]), { message: "Needs 2 free inventory slots." });
        // The game takes its queue on its next frame, and the player makes room.
        firebase.messageQueue.length = 0;
        gga.InventoryOrder = ["Blank", "Blank"];
        gga.ItemQuantity = [0, 0];
        cheats.buy.fn(["bon_y"]);
        assert.deepEqual(sent, [
            ["SERVER_CODE", "SERVER_ITEM_BUNDLE", "bon_w"],
            ["SERVER_CODE", "SERVER_ITEM_BUNDLE", "bon_y"],
        ]);
        // Bubba sent, not given yet: it puts its outfit on first, and takes one of the two free slots.
        assert.throws(() => cheats.buy.fn(["bon_x"]), { message: "Take off the outfit first, or it's lost." });
        cheats.buy.fn(["bon_w"]);
        assert.throws(() => cheats.buy.fn(["bon_w"]), { message: "Needs 3 free inventory slots." });
        assert.equal(sent.length, 3);
    } finally {
        firebase.messageQueue.length = 0;
        for (const [key, value] of saved) value === undefined ? delete gga[key] : (gga[key] = value);
        delete firebase.addToMessageQueue;
    }
});

// A player missed the Halloween Pack and Cathie's Big Day Pack: the page listed only the packs in a list kept by hand.
// The game's gem shop popup list has every pack in release order (bun_a..bun_z, bon_a.., ban_a..); a pack it adds
// later shows up without anyone editing a list.
test("bundles: every pack the game lists is in the catalog, in the game's order, a new one too", async () => {
    const { getAllBundles, getBundleCatalog } = await importRepo("src/cheats/helpers/bundles.js");
    const { gameContext } = await importRepo("src/cheats/core/globals.js");
    const messages = gameContext["scripts.CustomMapsREAL"].GemPopupBundleMessages().h;
    const codes = () => getBundleCatalog().map(({ code }) => code);
    const gameOrder = () => [...Object.keys(messages).filter((code) => code !== "Blank"), ...STARTER_PACKS];
    assert.deepEqual(codes(), gameOrder(), "the game's own order, then the starter packs it leaves out");
    const at = (code) => codes().indexOf(code);
    assert.ok(at("bun_z") < at("bon_a") && at("bon_v") < at("ban_a"), "bun_, then bon_, then ban_");
    assert.ok(at("bon_h") < at("bon_i"), "Squirrel Pack came out before World 7 Pack");
    const pack = (code) => getBundleCatalog().find((bundle) => bundle.code === code);
    assert.deepEqual(
        ["ban_n", "ban_o", "ban_p", "ban_q", "ban_r"].map((code) => [
            pack(code).name,
            pack(code).slots,
            pack(code).notOutYet,
        ]),
        [
            ["Halloween Pack", 2, false],
            ["Cathie's Big Day Pack", 1, false],
            // v145's mining update packs and v146's Giftmas pack: names read off the pack pictures.
            ["Dig Dug Pack", 2, false],
            ["Ore Muncher Pack", 1, false],
            ["Cozy Giftmas Pack", 2, false],
        ]
    );

    messages.ban_z = "A pack from a later game update.";
    try {
        assert.deepEqual(codes(), gameOrder(), "it comes after the packs before it");
        assert.equal(at("ban_z"), at("ban_r") + 1);
        assert.equal(pack("ban_z").name, "New pack (ban_z)", "named by its code until it has a name");
        assert.ok(
            getAllBundles().some(([, code]) => code === "ban_z"),
            "the buy cheat's suggestions have it too"
        );
    } finally {
        delete messages.ban_z;
    }
});

test("bundles: a pack the game didn't give says the free slots it needs, not a time-out", async () => {
    const received = gga.BundlesReceived.h;
    delete received.bun_b; // an earlier test's Buy all bought it
    const root = await openPage(BUNDLES, "press-tile");
    const row = await openPack(root, "bun_b");
    assert.equal(switchNote(row), "Needs 3 free inventory slots.", "said before the flip too");
    const realFetch = globalThis.fetch;
    const realTimeout = globalThis.setTimeout;
    // The game takes the buy but drops the pack, so it is never received.
    globalThis.fetch = async (url, options) =>
        String(url).includes("/toggle")
            ? new Response(JSON.stringify({ ok: true, message: "bun_b has been sent!" }), {
                  headers: { "content-type": "application/json" },
              })
            : realFetch(url, options);
    globalThis.setTimeout = (fn, ms, ...args) => realTimeout(fn, ms >= 1000 ? 0 : ms, ...args); // the poll's waits
    try {
        await flip(row, true);
        assert.equal(flipReason(row), "Needs 3 free inventory slots.");
    } finally {
        globalThis.fetch = realFetch;
        globalThis.setTimeout = realTimeout;
        delete received.bun_b;
    }
});

// #28: the count and Buy all covered every bundle, whatever the top bar's search showed.
test("bundles: the count and Buy all follow the top bar's search, and a search changed while it asks drops the question", async () => {
    const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
    const root = await openPage(BUNDLES, "press-tile");
    const received = gga.BundlesReceived.h;
    // The top bar's search leaves the rows whose code matches (null: not searching).
    const typeSearch = (value) =>
        (searchHits.val = value ? new Set(packTiles(root).filter((row) => ownedFlag(row).includes(value))) : null);
    // The gem shop tab's packs: the one open, which Buy all acts on.
    await until(() => packTiles(root).length, "the packs");
    const codes = packTiles(root)
        .map(ownedFlag)
        .filter((code) => !STARTER_PACKS.includes(code));
    const notOwned = codes.filter((code) => !received[code]);
    assert.ok(notOwned.length >= 2, "the fixture has two bundles to buy");
    const [first, second] = notOwned;
    const allBuyable = buyable(root);

    // The game takes a buy as its cheat would: the bundle is received.
    const bought = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("/toggle")) return realFetch(url, options);
        const code = JSON.parse(options.body).action.replace(/^buy /, "");
        bought.push(code);
        received[code] = 1;
        return new Response(JSON.stringify({ ok: true, message: "bought" }), {
            headers: { "content-type": "application/json" },
        });
    };
    try {
        typeSearch(first);
        await until(() => packLine(root) === "1 matching pack · 0 owned", "the tray to count the one bundle shown");

        typeSearch("no bundle is called this");
        await until(() => buyable(root) === 0, "the tray to count nothing");
        assert.equal(buyAllOf(root).attributes["aria-disabled"], "true", "nothing shown, nothing to buy");

        typeSearch("");
        await until(() => buyable(root) === allBuyable, "a cleared search to count every bundle again");

        // Asked about the first, then the search moved on: the question goes, and the next press asks about the second.
        typeSearch(first);
        await until(() => buyable(root) === 1, "the first bundle alone");
        await pressBuyAll(root);
        assert.match(packLine(root), /^Buy 1 pack\?/);
        typeSearch(second);
        await until(() => packLine(root) === "1 matching pack · 0 owned", "the question to go with the search");
        assert.deepEqual(bought, [], "a changed search buys nothing");
        await pressBuyAll(root);
        await answerYes(root);
        await until(() => bought.length === 1 && buyable(root) === 0, "the second bundle bought");
        assert.deepEqual(bought, [second], "only the bundle shown when it was asked");
        assert.equal(received[first] ?? 0, 0, "the first one stays not owned");
        // #321: a Buy all that worked is read out, as its failures are.
        const spoken = () => byClass(globalThis.document.body, "sr-only").at(-1)?.textContent;
        await until(() => spoken() === "Buy all: done", "the done read out");
    } finally {
        globalThis.fetch = realFetch;
        for (const code of bought) delete received[code];
        typeSearch("");
    }
});

// What a pack gives is said on the right, with a pack that can't be taken back, and one that comes back without its items.
test("bundles: a pack says what it gives, that a paid one stays, and that one received before brings no items", async () => {
    const catalog = game.page.getBundleCatalog;
    const xp = [{ key: "%_XP_FROM_MONSTERS", value: 20 }];
    const with_ = {
        bun_a: {
            owned: 1,
            locked: "Paid for.",
            items: [
                { item: "Trophy8", name: "Trailblazer", amount: 1, bonuses: xp },
                { item: "Timecandy3", name: "4 HR Time Candy", amount: 7 },
            ],
        },
        bun_b: { owned: 0, returns: true, slots: 0 },
        bon_c: { owned: 0, returns: true },
        bon_x: { owned: 1 },
    };
    game.page.getBundleCatalog = () => [
        ...catalog().map((bundle) => ({ ...bundle, ...with_[bundle.code] })),
        { ...catalog()[0], code: "ban_z", name: "New pack (ban_z)", unknown: true, items: [], notOutYet: false },
    ];
    const gives = (detail) => byClass(detail, "bundle-gives__part").map((part) => part.childNodes.map(text));
    try {
        const root = await openPage(BUNDLES, "press-tile");
        const paid = await openPack(root, "bun_a");
        assert.deepEqual(byClass(paid, "bundle-item__amount").map(text), ["+20% XP From Monsters", "7"]);
        assert.deepEqual(gives(paid), [["Not given", "Gems"]]);
        assert.match(switchNote(paid), /^Paid for/);
        const locked = switchOf(paid).attributes.disabled;
        assert.ok(typeof locked === "function" ? locked() : locked, "its switch is locked");

        const before = await openPack(root, "bun_b");
        assert.match(switchNote(before), /^Its items were given before/);
        const free = switchOf(before).attributes.disabled;
        assert.ok(!(typeof free === "function" ? free() : free));

        const bonuses = await openPack(root, "bun_i");
        assert.equal(byClass(bonuses, "bundle-item").length, 0);
        assert.deepEqual(gives(bonuses), [
            ["Always on", "Auto Loot+5 inventory slots+8 storage slots"],
            ["Not given", "Gems"],
        ]);
        assert.deepEqual(gives(await openPack(root, "bon_d")), [
            ["Also", "15 event plays"],
            ["Not given", "Gems, pet crystals and the Axolotl pet (+50% AFK gains)"],
        ]);
        // Bought again, a pack brings none of what the game adds once, so that isn't said; a new one says it.
        const once = (detail) =>
            byClass(detail, "bundle-gives__part").find((part) => text(part.childNodes[0]) === "Also").attributes.hidden;
        const again = await openPack(root, "bon_c");
        assert.equal(once(again), true);
        assert.equal(once(await openPack(root, "bon_d")), false);
        // Auto Loot and its slots hang on Auto Loot Pack, which comes along with a starter pack.
        assert.deepEqual(gives(await openPack(root, "bon_x")).slice(0, 2), [
            ["Always on", "+15 inventory slots+22 storage slotsMore carry cap"],
            ["Also", "Auto Loot Pack: Auto Loot, +5 inventory and +8 storage slots"],
        ]);
        assert.equal(text(byClass(await openPack(root, "ban_z"), "bundle-about")[0]), "Its bonuses aren't known yet.");

        // The search finds a pack by what it gives and by its pet's name, not by a bonus that doesn't come with it.
        const found = (words) => {
            const hits = packTiles(root).filter((tile) =>
                words.every((word) => tile.attributes["data-search"].toLowerCase().includes(word))
            );
            return hits.map(ownedFlag);
        };
        assert.deepEqual(found(["ribbons"]), ["bun_v", "ban_a", "ban_f"]);
        assert.ok(found(["xp from monsters"]).includes("bun_a"));
        assert.deepEqual(found(["axolotl"]), ["bon_d"]);
        assert.deepEqual(found(["refinery"]), []);
    } finally {
        game.page.getBundleCatalog = catalog;
    }
});

// A tile pressed: the line on the right, which stays its own while others are pressed.
const opened = async (root, name) => {
    await until(() => pressedRow(root, name), `${name} on the right`);
    return pressedRow(root, name);
};

test("levels: 0 in Main level says its lowest is 1 and saves nothing", async () => {
    const root = await openPage("src/ui/pages/account/player/1-levels.js", "press-tile");
    const main = await opened(root, "Main level");
    const before = gga.Lv0[0];
    const input = field(main);
    input.value = "0";
    input.listeners.input({ target: input });
    main.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => words(main) !== "", "the row's reason");
    assert.equal(words(main), "Lowest is 1.");
    assert.equal(gga.Lv0[0], before, "nothing saved");
});

// The save tests found 198.82 in a whole-number field: it showed what it never saves.
test("levels: a whole-number field shows the stored 198.82 as 199, saves nothing when left, and + saves 200", async () => {
    const before = gga.Lv0[2];
    gga.Lv0[2] = 198.82;
    try {
        const root = await openPage("src/ui/pages/account/player/1-levels.js", "press-tile");
        const mining = await opened(root, "Mining level");
        const input = field(mining);
        assert.equal(input.attributes.value, "199");
        const start = requests.length;
        mining.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        mining.listeners.focusout({ target: input, currentTarget: mining, relatedTarget: null });
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.deepEqual(
            requests.slice(start).filter((entry) => entry.includes("/write")),
            [],
            "left as shown, nothing saves"
        );
        assert.equal(gga.Lv0[2], 198.82);
        elements(mining)
            .find((node) => node.nodeName === "button" && node.attributes["aria-label"] === "Raise")
            .listeners.click({ preventDefault() {}, currentTarget: null });
        mining.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        await until(() => /save-state--(success|error)/.test(saveState(mining)), "the + to save");
        assert.equal(gga.Lv0[2], 200);
        assert.equal(input.attributes.value, "200");
    } finally {
        gga.Lv0[2] = before;
    }
});

test("levels: fields stay enabled while a save runs, and a second field's save waits its turn", async () => {
    const root = await openPage("src/ui/pages/account/player/1-levels.js", "press-tile");
    const money = await opened(root, "Money");
    const mining = await opened(root, "Mining level");
    const writes = holdFirstWrite();
    const level = gga.Lv0[2] + 3;
    try {
        const moneyInput = field(money);
        moneyInput.value = "1234";
        moneyInput.listeners.input({ target: moneyInput });
        money.listeners.keydown({ key: "Enter", target: moneyInput, preventDefault() {} });
        await until(writes.held, "the Money write to start");
        assert.notEqual(moneyInput.attributes.disabled, true, "the field being saved stays enabled");
        assert.notEqual(field(mining).attributes.disabled, true, "the next field stays enabled");
        const miningInput = field(mining);
        miningInput.value = String(level);
        miningInput.listeners.input({ target: miningInput });
        mining.listeners.keydown({ key: "Enter", target: miningInput, preventDefault() {} });
        writes.release();
        await until(() => /save-state--(success|error)/.test(saveState(money)), "Money to save");
        await until(() => /save-state--(success|error)/.test(saveState(mining)), "Mining to save");
    } finally {
        writes.restore();
    }
    assert.equal(writes.mostAtOnce(), 1, "Mining's write started after Money's answered");
    assert.match(saveState(money), /save-state--success/);
    assert.match(saveState(mining), /save-state--success/);
    assert.equal(gga.Money, 1234);
    assert.equal(gga.Lv0[2], level);
});

test("levels: a second number typed while the first one saves is saved before another character shows", async () => {
    const root = await openPage("src/ui/pages/account/player/1-levels.js", "press-tile");
    const mining = await opened(root, "Mining level");
    const people = () => byClass(root, "picture-row__item");
    const picked = () => people().find((node) => classes(node).includes("is-picked"));
    await until(() => people().length > 1 && picked(), "the characters");
    const first = picked();
    const other = people().find((node) => node !== first);
    const writes = holdFirstWrite();
    const level = gga.Lv0[2];
    const type = (value) => {
        const input = field(mining);
        input.value = String(value);
        input.listeners.input({ target: input });
        mining.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    };
    try {
        type(level + 3);
        await until(writes.held, "the first number's write to start");
        type(level + 7);
        press(other);
        await until(() => classes(other).includes("is-next"), "the press to wait");
        writes.release();
        await until(() => picked() === other, "the other character");
    } finally {
        writes.restore();
    }
    assert.equal(gga.Lv0[2], level + 7, "the second number is saved, and for the character it was typed for");
});

test("levels: a save that waited its turn keeps the warning of the failed save before it", async () => {
    const root = await openPage("src/ui/pages/account/player/1-levels.js", "press-tile");
    const money = await opened(root, "Money");
    const mining = await opened(root, "Mining level");
    const warning = () => text(byClass(root, "write-status")[0]);
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const realFetch = globalThis.fetch;
    let held = false;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("write") && !held) {
            held = true;
            await gate;
        }
        return realFetch(url, options);
    };
    const restore = refuseWrites(gga.Lv0, 2);
    try {
        const miningInput = field(mining);
        miningInput.value = String(gga.Lv0[2] + 3);
        miningInput.listeners.input({ target: miningInput });
        mining.listeners.keydown({ key: "Enter", target: miningInput, preventDefault() {} });
        await until(() => held, "the Mining write to start");
        const moneyInput = field(money);
        moneyInput.value = "4321";
        moneyInput.listeners.input({ target: moneyInput });
        money.listeners.keydown({ key: "Enter", target: moneyInput, preventDefault() {} });
        release();
        await until(() => /save-state--(success|error)/.test(saveState(mining)), "Mining to fail");
        await until(() => /save-state--(success|error)/.test(saveState(money)), "Money to save");
    } finally {
        globalThis.fetch = realFetch;
        release();
        restore();
    }
    assert.match(saveState(mining), /save-state--error/);
    assert.match(saveState(money), /save-state--success/);
    assert.match(warning(), /Some values may have saved/);
});

test("levels: what is risky about the main level shows before it is pressed, and Set all is for the skills", async () => {
    const root = await openPage("src/ui/pages/account/player/1-levels.js", "press-tile");
    const tile = (name) => byClass(root, "press-tile").find((node) => text(node).includes(name));
    assert.match(text(byClass(tile("Main level"), "press-tile__warning")[0]), /Over 2,999 .* shadowbans/);
    assert.equal(byClass(root, "press-tile__warning").length, 1);
    assert.match(text(byClass(root, "tabbed-list__tools-label")[0]), /^All \d+ skill levels$/);
    const row = await opened(root, "Main level");
    assert.match(text(byClass(row, "is-warning")[0]), /Over 2,999 .* shadowbans/);
});

test("levels: a number typed for one character never lands on another picked before it saved", async () => {
    const [first, other] = gga.GetPlayersUsernames;
    const db = gga.PlayerDATABASE.h;
    const before = [gga.Lv0[2], db[other].h.Lv0[2]];
    const root = await openPage("src/ui/pages/account/player/1-levels.js", "press-tile");
    const row = await opened(root, "Mining level");
    const input = field(row);
    input.value = "77";
    input.listeners.input({ target: input });
    const pick = byClass(root, "picture-row__item").find((node) => text(node).includes(other));
    pick.listeners.click({ preventDefault() {}, currentTarget: pick });
    await until(() => {
        const now = pressedRow(root, "Mining level");
        return now !== row && String(field(now).attributes.value) === String(before[1]);
    }, `${other}'s own level in a new field`);
    // The old field is left as it goes: its number is still for the first character, or nowhere.
    row.listeners.focusout({ target: input, currentTarget: row, relatedTarget: null });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(db[other].h.Lv0[2], before[1], `${other} keeps their level`);
    assert.ok([before[0], 77].includes(gga.Lv0[2]), `${first}'s own level at most`);
    gga.Lv0[2] = before[0];
});

test("levels: Refresh takes back a save that failed, and its old number never lands on the game's newer level", async () => {
    const before = gga.Lv0[2];
    const root = await openPage("src/ui/pages/account/player/1-levels.js", "press-tile");
    const tile = () => text(byClass(root, "press-tile").find((node) => text(node).includes("Mining level")));
    const row = await opened(root, "Mining level");
    const restore = refuseWrites(gga.Lv0, 2);
    try {
        const input = field(row);
        input.value = "90";
        input.listeners.input({ target: input });
        row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        await until(() => /save-state--error/.test(saveState(row)) && /Not saved/.test(tile()), "Mining to fail");
    } finally {
        restore();
    }
    gga.Lv0[2] = 40;
    try {
        await button(root, "Refresh").listeners.click({});
        await until(() => /40/.test(tile()), "the game's level on the tile");
        const now = pressedRow(root, "Mining level");
        assert.equal(String(field(now).attributes.value), "40");
        now.listeners.focusout({ target: field(now), currentTarget: now, relatedTarget: null });
        await new Promise((resolve) => setTimeout(resolve, 100));
        assert.equal(gga.Lv0[2], 40);
    } finally {
        gga.Lv0[2] = before;
    }
});

test("levels: a tile pressed after another character couldn't be read saves again once its own is back", async () => {
    const [first, other] = gga.GetPlayersUsernames;
    const before = gga.Lv0[2];
    const root = await openPage("src/ui/pages/account/player/1-levels.js", "press-tile");
    const pick = (name) => {
        const item = byClass(root, "picture-row__item").find((node) => text(node).includes(name));
        item.listeners.click({ preventDefault() {}, currentTarget: item });
    };
    const kept = gga.PlayerDATABASE.h[other];
    delete gga.PlayerDATABASE.h[other];
    try {
        pick(other);
        await until(() => /Player data is incomplete/.test(text(root)), `${other} to fail`);
        await opened(root, "Mining level");
        pick(first);
        await until(() => !/Player data is incomplete/.test(text(root)), `${first} back`);
        const row = await opened(root, "Mining level");
        const input = field(row);
        input.value = "50";
        input.listeners.input({ target: input });
        row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        await until(() => /save-state--(success|error)/.test(saveState(row)), "Mining to save");
        assert.equal(gga.Lv0[2], 50);
    } finally {
        gga.PlayerDATABASE.h[other] = kept;
        gga.Lv0[2] = before;
    }
});

test("upgrade vault: a failed Max all says why on the tray's line until the next press", async () => {
    const root = await openVault();
    const maxAll = button(root, "Max all");
    const line = () => text(byClass(root, "tabbed-list__tools-label")[0]);
    gga.UpgVault[0] = 0;
    const restore = refuseWrites(gga.UpgVault, 0);
    try {
        await maxAll.listeners.click({ preventDefault() {}, currentTarget: maxAll });
        await until(() => line() === "Game kept old value.", "Max all to fail");
        await until(() => classes(maxAll).includes("account-btn--error"), "the button to show the failure");
        await until(() => !classes(maxAll).includes("account-btn--error"), "the button's failure to fade");
        assert.equal(line(), "Game kept old value.", "it stays");
    } finally {
        restore();
    }
    await maxAll.listeners.click({ preventDefault() {}, currentTarget: maxAll });
    await until(() => line() === "All 30 vault upgrades", "the retry to save");
});

// #28: a vault level is typed up to its real max (the max was only a note before).
test("upgrade vault: a level typed above its real max is refused beside the field and writes nothing", async () => {
    const root = await openVault();
    const row = await openTile(root, tiles(root)[1]); // its real max is 20 on the fake game
    const before = gga.UpgVault[1];
    const writesBefore = requests.filter((entry) => /write/.test(entry)).length;
    await saveRow(row, 21);
    assert.match(saveState(row), /save-state--error/);
    assert.equal(words(row), "max 20");
    assert.equal(gga.UpgVault[1], before);
    assert.equal(requests.filter((entry) => /write/.test(entry)).length, writesBefore, "nothing written");
});

// The game breaks a line where it ran full, so the first line alone was "Higher bonuses from Sword, Heart,".
test("upgrade vault: what an upgrade gives is whole, with its number, and leaves out what the game counts live", async () => {
    // Dirty Money's: no full stop before the line that counts live.
    const slice = gga.CustomLists.h.UpgradeVault.find(([name]) => name.startsWith("Slice_N_Dice"));
    slice[9] = slice[9].replace(/\.$/, "");
    slice[10] = "$%_Coins";
    const root = await openVault();
    const linesOf = async (name) => {
        const row = await openTile(
            root,
            tiles(root).find((tile) => text(byClass(tile, "press-tile__name")[0]) === name)
        );
        await until(() => /\d|^Boosts/.test(text(byClass(row, "press-head__line")[0])), "the bonus");
        return byClass(row, "press-head__line").map(text);
    };
    const [stamps] = await linesOf("Stamp Bonanza");
    assert.match(stamps, /^1\.\d+x higher bonuses from Sword, Heart, Target, and Shield Stamps$/);
    assert.deepEqual(await linesOf("Mining Payday"), [
        "Boosts Coins based on total ores mined",
        "Go do the mining on your 2nd player!",
    ]);
    const beans = await linesOf("Bored to Death");
    assert.equal(beans.length, 1, "its live total is left out");
    assert.match(beans[0], /^\+\d+% Coins from Monsters per POW 10 Bean Kills$/);
    assert.match((await linesOf("Slice N Dice"))[0], /^\+\d+ Base Damage per POW 10 Carrot Kills$/);
    // Its number is worked out from the bonus: 100 of it halves the price.
    assert.match((await linesOf("Major Discount"))[0], /^All upgrades in the Vault are \d+(\.\d+)?% cheaper$/);
});

test("upgrade vault: one that didn't save says so under its picture until Max all saves it, or a Refresh reads it", async () => {
    const root = await openVault();
    const [first] = tiles(root);
    const kept = gga.UpgVault[0];
    gga.UpgVault[0] = 1;
    await button(root, "Refresh").listeners.click({});
    await until(() => note(first).startsWith("1 /"), "the level to be read");
    const row = await openTile(root, first);
    const failOnce = async () => {
        const allow = refuseWrites(gga.UpgVault, 0);
        await saveRow(row, 2);
        allow();
        assert.equal(note(first), "Not saved");
    };
    await failOnce();
    await button(root, "Refresh").listeners.click({});
    await until(() => note(first).startsWith("1 /"), "Refresh to take it back");
    await failOnce();
    await press(first);
    await press(button(root, "Max all"));
    await until(() => note(first) !== "Not saved", "Max all to save it");
    assert.ok(gga.UpgVault[0] > 1);
    gga.UpgVault[0] = kept;
});

test("upgrade vault: a level at its max is quiet, one that can go up isn't; a failed save is said under the picture", async () => {
    gga.UpgVault[0] = 10;
    gga.UpgVault[1] = 5;
    const root = await openVault();
    const [first, second] = tiles(root);
    const short = (tile) => byClass(tile, "is-short").length > 0;
    assert.deepEqual([note(first), short(first)], ["10 / 10", false]);
    assert.deepEqual([note(second), short(second)], ["5 / 20", true]);
    const row = await openTile(root, second);
    const restore = refuseWrites(gga.UpgVault, 1);
    try {
        await saveRow(row, 6);
        assert.equal(note(second), "Not saved");
    } finally {
        restore();
    }
    await saveRow(row, 7);
    await until(() => note(second) === "7 / 20", "the next try to clear it");
});

// A change undone elsewhere (History, Undo all): the open page reads the game again by itself.
const readAgain = async () => {
    const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
    reloadPlace.val = { view: "", page: "" };
};

test("upgrade vault: after a Refresh, an undo elsewhere leaves why a level wasn't saved and the typed number", async () => {
    gga.UpgVault[0] = 10;
    gga.UpgVault[1] = 5;
    const root = await openVault();
    const [first, second] = tiles(root);
    gga.UpgVault[0] = 9;
    await button(root, "Refresh").listeners.click({});
    await until(() => note(first) === "9 / 10", "the Refresh");
    const row = await openTile(root, second);
    const restore = refuseWrites(gga.UpgVault, 1);
    try {
        await saveRow(row, 6);
        const why = words(row);
        gga.UpgVault[0] = 10;
        await readAgain();
        await until(() => note(first) === "10 / 10", "the page to read the game again");
        assert.deepEqual([note(second), words(row), String(field(row).value)], ["Not saved", why, "6"]);
        gga.UpgVault[0] = 9;
        await button(root, "Refresh").listeners.click({});
        await until(() => note(first) === "9 / 10", "the next Refresh");
        assert.equal(note(second), "5 / 20", "the player's own Refresh takes it back");
    } finally {
        restore();
    }
});

test("upgrade vault: a search that finds nothing doesn't make the page hide its upgrades from the next search", async () => {
    const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
    const root = await openVault();
    searchHits.val = new Set();
    try {
        await until(() => /^0 matching/.test(trayLine(root)), "the search");
        const parts = byClass(root, "press-part");
        assert.ok(parts.length > 0);
        // The search reads no row in a box the page hides (pageSearch.js), and hides empty parts itself.
        assert.ok(parts.every((part) => !part.attributes.hidden));
    } finally {
        searchHits.val = null;
    }
});

test("task board: picking a world shows that world's tasks, achievements and merit shop", async () => {
    const root = await openTasks();
    const line = () => text(byClass(root, "press-values__where").at(-1));
    assert.match(line(), /^World 1 · /);
    const option = elements(byClass(root, "account-page-toolbar")[0]).find(
        (node) => node.attributes["data-id"] === "2"
    );
    option.listeners.click({});
    await until(() => /^World 3 · /.test(line()), "the right side to follow the world");
    const row = await openTile(root, tilesOf(root, "tasks")[0]);
    const before = gga.Tasks[1][2][0];
    const next = before === 3 ? 1 : 3;
    await saveRow(row, next);
    assert.equal(gga.Tasks[1][2][0], next, "the third world's task saved");
    gga.Tasks[1][2][0] = before;
});

test("task board: a task found by the search shows what the game holds, not what was read before", async () => {
    const root = await openTasks();
    const { tabRequest } = await importRepo("src/ui/menu/pageRegistry.js");
    const before = gga.Tasks[1][0][0];
    const saved = before === 3 ? 1 : 3;
    gga.Tasks[1][0][0] = saved;
    tabRequest.val = { page: "account.taskboard", tab: "tasks", pick: "0" };
    await until(() => note(tilesOf(root, "tasks")[0]) === `${saved} / 10`, "the task to show what the game holds");
    tabRequest.val = null;
    gga.Tasks[1][0][0] = before;
});

// The game's own lists: World 7 only repeats another world's there, and each order ends with a place that isn't one.
const openAchievements = async () => {
    const root = await openPage(TASK_BOARD, "press-tile");
    await button(root, "Achievements").listeners.click({});
    return root;
};
const pickWorld = (root, index) =>
    elements(byClass(root, "account-page-toolbar")[0])
        .find((node) => node.attributes["data-id"] === String(index))
        .listeners.click({});

test("achievements: each stands once, in the game's order; a world without any says so", async () => {
    const root = await openAchievements();
    const names = () => tilesOf(root, "achievements").map((tile) => text(byClass(tile, "press-tile__name")[0]));
    const nameOf = (i) => gga.CustomLists.h.RegAchieves[i][0].replace(/_/g, " ");
    // The fake order has the first two the other way round, then the rest.
    const inWorld = (w) => [1, 0, ...Array.from({ length: 18 }, (_, i) => i + 2)].map((i) => nameOf(w * 70 + i));
    assert.deepEqual(names(), inWorld(0));
    pickWorld(root, 1);
    await until(() => names()[0] === nameOf(71), "World 2");
    assert.deepEqual(names(), inWorld(1), "the next world's first isn't there again");
    pickWorld(root, 6);
    await until(() => names().length === 0, "World 7");
    assert.match(text(root), /World 7 has no achievements yet/);
});

test("achievements: after a Refresh, an undo elsewhere leaves why one wasn't saved", async () => {
    Object.assign(gga.AchieveReg, { 2: 0, 3: 0 });
    const root = await openAchievements();
    const [, , tile, other] = tilesOf(root, "achievements");
    gga.AchieveReg[3] = -1;
    await button(root, "Refresh").listeners.click({});
    await until(() => note(other) === "Done", "the Refresh");
    const row = await openTile(root, tile);
    const restore = refuseWrites(gga.AchieveReg, 2);
    try {
        await button(row, "Mark as done").listeners.click({ preventDefault() {} });
        await until(() => note(tile) === "Not saved", "the save to fail");
        gga.AchieveReg[3] = 0;
        await readAgain();
        await until(() => note(other) !== "Done", "the page to read the game again");
        assert.equal(note(tile), "Not saved");
    } finally {
        restore();
    }
});

test("achievements: one done at once has a button: it completes it, then takes that back, also after a Refresh", async () => {
    gga.AchieveReg[2] = 0;
    const root = await openAchievements();
    const tile = tilesOf(root, "achievements")[2];
    assert.equal(note(tile), "Not done");
    const row = await openTile(root, tile);
    const [asks, gives] = byClass(row, "press-head__line").map(text);
    assert.deepEqual([asks, gives], ["Do the thing well.", "Reward on Steam: 2x 1hr time candy"]);
    assert.match(row.attributes.class, /is-numberless/, "no number for something done at once");
    await press(button(row, "Mark as done"));
    await until(() => gga.AchieveReg[2] === -1 && note(tile) === "Done", "it to be done");
    // Undo puts back what was there.
    await byClass(row, "save-state__undo")[0].listeners.click({});
    await until(() => gga.AchieveReg[2] === 0 && note(tile) === "Not done", "the undo");
    // One the game completed itself.
    gga.AchieveReg[2] = -1;
    await button(root, "Refresh").listeners.click({});
    await until(() => note(tile) === "Done", "the game's own");
    await press(button(row, "Mark as not done"));
    await until(() => gga.AchieveReg[2] === 0 && note(tile) === "Not done", "it to be taken back");
    const restore = refuseWrites(gga.AchieveReg, 2);
    try {
        await press(button(row, "Mark as done"));
        await until(() => note(tile) === "Not saved", "the failure under its picture");
    } finally {
        restore();
    }
});

test("achievements: one that takes more has its number up to what it needs, which completes it", async () => {
    gga.AchieveReg[6] = 7;
    const root = await openAchievements();
    const tile = tilesOf(root, "achievements")[6];
    assert.equal(note(tile), "7 / 50");
    const row = await openTile(root, tile);
    assert.equal(text(byClass(row, "press-head__line")[1]), "Reward on Steam: 2x 1hr time candy");
    await saveRow(row, 51);
    assert.equal(words(row), "max 50");
    await saveRow(row, 12);
    await until(() => gga.AchieveReg[6] === 12 && note(tile) === "12 / 50", "12 to save");
    await saveRow(row, 50);
    // The game keeps -1 for a complete one.
    await until(() => gga.AchieveReg[6] === -1 && note(tile) === "Done", "it to be complete");
    assert.match(row.attributes.class, /is-numberless/, "a done one has only the way back");
    await press(button(row, "Mark as not done"));
    await until(() => gga.AchieveReg[6] === 0 && note(tile) === "0 / 50", "it to be taken back");
    assert.doesNotMatch(row.attributes.class, /is-numberless/);
    assert.equal(String(field(row).attributes.value), "0");
    // Undo makes it complete again, as the game keeps it.
    await byClass(row, "save-state__undo")[0].listeners.click({});
    await until(() => gga.AchieveReg[6] === -1 && note(tile) === "Done", "the undo");
});

test("achievements: one that has all it needs but isn't marked done yet can be, once or many", async () => {
    gga.AchieveReg[2] = 1;
    gga.AchieveReg[6] = 50;
    const root = await openAchievements();
    for (const [i, said] of [
        [2, "Not done"],
        [6, "50 / 50"],
    ]) {
        const tile = tilesOf(root, "achievements")[i];
        assert.equal(note(tile), said);
        const row = await openTile(root, tile);
        await press(button(row, "Mark as done"));
        await until(() => gga.AchieveReg[i] === -1 && note(tile) === "Done", `${i} to be done`);
        await byClass(row, "save-state__undo")[0].listeners.click({});
        await until(() => gga.AchieveReg[i] === (i === 2 ? 1 : 50) && note(tile) === said, "the undo");
        await button(root, "Refresh").listeners.click({});
    }
});

test("achievements: Complete all completes the world's unfinished ones and leaves the done ones", async () => {
    const root = await openAchievements();
    for (let i = 0; i < 20; i++) gga.AchieveReg[i] = i % 2 ? -1 : 3;
    await button(root, "Refresh").listeners.click({});
    const side = () => byClass(root, "press-side")[0];
    const line = () => text(byClass(side(), "tabbed-list__tools-label")[0]);
    await until(() => line() === "All 10 unfinished achievements", "what it acts on");
    assert.equal(text(byClass(side(), "press-values__where")[0]), "World 1 · 10 of 20 done");
    const all = button(side(), "Complete all");
    await all.listeners.click({ preventDefault() {}, currentTarget: all });
    await until(() => line() === "Every achievement is done", "them to be done");
    assert.ok(gga.AchieveReg.slice(0, 20).every((value) => value === -1));
    assert.notEqual(gga.AchieveReg[71], undefined);
});

test("task board: every tab changes all of its things on the right, only the open tab's shows", async () => {
    gga.Tasks[1][0] = gga.Tasks[1][0].map(() => 0);
    const root = await openAchievements();
    const side = byClass(root, "press-side")[0];
    const rests = byClass(side, "press-values--all");
    const shown = () => rests.filter((node) => !node.hidden && !node.attributes.hidden);
    assert.equal(rests.length, 3);
    const tab = (name) => elements(root).find((node) => node.attributes.role === "tab" && text(node).includes(name));
    await tab("Tasks").listeners.click({ currentTarget: tab("Tasks") });
    await until(
        () => shown().length === 1 && /^All \d+ tasks/.test(text(byClass(shown()[0], "tabbed-list__tools-label")[0])),
        "the tasks'"
    );
    await press(button(shown()[0], "Max all"));
    await until(() => gga.Tasks[1][0][0] > 0, "the tasks to be done");
    assert.match(text(byClass(shown()[0], "press-values__where")[0]), /^World 1 · (\d+) of \1 done$/);
});

test("merit shop: a merit says what it gives now; rows the game doesn't sell yet aren't there", async () => {
    gga.Tasks[2][0][0] = 0;
    gga.Tasks[2][0][1] = 3;
    const root = await openPage(TASK_BOARD, "press-tile");
    await button(root, "Merit Shop").listeners.click({});
    const merits = tilesOf(root, "merit-shop");
    assert.equal(merits.length, 6);
    assert.ok(!/IDK|Descline/.test(merits.map((tile) => text(tile) + tile.attributes["data-search"]).join()));
    const none = headLines(await openTile(root, merits[0]));
    assert.ok(!/[{}]|\d/.test(none[0]), "none bought: no number");
    assert.equal(none[1], "So handy!");
    const row = await openTile(root, merits[1]);
    assert.match(headLines(row)[0], /^\+6% .* for all characters$/);
    await saveRow(row, 4);
    assert.equal(gga.Tasks[2][0][1], 4);
    assert.match(headLines(row)[0], /^\+8% /);
    // The menu's search finds it by its second sentence too, and lands on its tile.
    const { default: page } = await importRepo(TASK_BOARD);
    const lines = (await page.lines()).filter(([, , tab]) => tab === "merit-shop");
    assert.ok(lines.some(([, says]) => /So handy!$/.test(says)));
    assert.ok(merits.every((tile, i) => tile.attributes["data-search"].startsWith(lines[i][0])));
});

// The game has only sentences for its merits; ours are found by their picture, so a new one or a moved one is never
// called something else.
test("merit shop: a merit has its short name, one we have no name for its sentence", async () => {
    const shop = gga.CustomLists.h.TaskShopDesc[0];
    const kept = [shop[0][10], shop[1][10]];
    shop[0][10] = "TaskSb4";
    shop[1][10] = "TaskSnew";
    try {
        const root = await openPage(TASK_BOARD, "press-tile");
        const names = tilesOf(root, "merit-shop").map((tile) => text(byClass(tile, "press-tile__name")[0]));
        assert.equal(names[0], "Boss Keys");
        assert.match(names[1], /for all characters/);
    } finally {
        [shop[0][10], shop[1][10]] = kept;
    }
});

test("bundles: every pack of the game says in words what it gives, but Robot Pack, which isn't sold", async () => {
    const { givesOf } = await importRepo("src/ui/components/views/account/packWords.js");
    const { knownBundles } = await importRepo("src/cheats/constants.js");
    assert.deepEqual(
        knownBundles.map(([, code]) => code).filter((code) => !givesOf(code)),
        ["bon_q"]
    );
});
