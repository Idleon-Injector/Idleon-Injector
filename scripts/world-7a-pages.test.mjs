// W7 pages from Gallery to Legend Talents on the fake game: what they show after a save stops part-way or a cap
// changes, the game caches an Undo must clear, and fields that stay open while another one saves.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressOne, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
const { router, game } = await createFakeApi(fixture);
const { requests, store } = await loadUi(router);
globalThis.requestAnimationFrame = () => {};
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
const input = (row) => elements(row).find((node) => node.nodeName === "input" && node.attributes.type !== "checkbox");
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const stateOf = (row) => /save-state--(\w+)/.exec(classes(byClass(row, "save-state")[0]))?.[1] ?? null;
const isDisabled = (node) => {
    const value = node.attributes.disabled;
    return Boolean(typeof value === "function" ? value() : value);
};

// The page shows its rows once it has read the game; until then its body is hidden.
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );
async function openPage(file, ready) {
    const root = (await importRepo(file)).default.component();
    await until(() => ready(root) && pageRead(root), `${file} to load`);
    return root;
}

const type = (field, value) => {
    field.value = String(value);
    field.listeners.input({ target: field });
};
async function saveRow(row, value) {
    const field = input(row);
    type(field, value);
    row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
    await until(() => ["success", "error"].includes(stateOf(row)), "the save to finish");
}

// Fail chosen game writes (by their number from now) the way a dropped connection does.
const failWrites = (...failing) => {
    const realFetch = globalThis.fetch;
    let count = 0;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write") && failing.includes(++count)) throw new TypeError("Failed to fetch");
        return realFetch(url, options);
    };
    return () => (globalThis.fetch = realFetch);
};

// Hold the game's writes until released, to act while a save runs.
const holdWrites = () => {
    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write")) await gate;
        return realFetch(url, options);
    };
    return () => {
        globalThis.fetch = realFetch;
        release();
    };
};

// The game's lazy totals (as in its code): rebuilt from the levels only when the key is missing.
const gameCache = (key, sum) => () => {
    const dnsm = gga.DNSM.h;
    if (!Object.prototype.hasOwnProperty.call(dnsm, key)) dnsm[key] = sum();
    return dnsm[key];
};

// The gallery shows every trophy as a picture, clear while it is in it; a pressed one has its In gallery switch.
const tilesOf = (root) => byClass(root, "press-tile");
const openGallery = () => openPage("src/ui/pages/world-7/gallery/1-trophy.js", (root) => tilesOf(root).length >= 10);
// A flip is a click: the change log hears it first, so its save is its own action (as in the menu).
const { startChangeLog } = await importRepo("src/ui/services/changeLog.js");
const clicks = globalThis.document.createElement("div");
startChangeLog(store.app, clicks);
const flip = ({ box }, on) => {
    clicks.listeners.pointerdown({ target: box });
    return box.listeners.change({ target: { checked: on } });
};
const isOn = ({ box }) => Boolean(box.attributes.checked);
const isBare = (tile) => classes(tile).includes("is-bare");
const nameOfTile = (tile) => text(byClass(tile, "press-tile__name")[0]);
const noteOf = (tile) => text(byClass(tile, "press-tile__note")[0]);
const trophy = async (page, i) => (await pressOne(page, nameOfTile(tilesOf(page)[i]))).switches["In gallery"];

test("Trophy Add all that stops part-way shows the trophies that landed, and a switch fills the next empty slot", async (t) => {
    gga.Spelunk[16] = [1, -1, -1, -1, -1, -1];
    const page = await openGallery();
    const inGallery = () => tilesOf(page).filter((tile) => !isBare(tile)).length;
    assert.equal(inGallery(), 1);

    const restore = failWrites(2); // Trophy2 lands in slot 1, Trophy3 fails for slot 2
    t.after(restore);
    await button(page, "Add all").listeners.click({ preventDefault() {} });
    await until(() => inGallery() === 2, "the page to show the trophy that landed");
    restore();
    assert.deepEqual(gga.Spelunk[16], [1, 2, -1, -1, -1, -1]);

    await flip(await trophy(page, 2), true);
    await until(() => inGallery() === 3, "the switched-on trophy");
    assert.deepEqual(gga.Spelunk[16], [1, 2, 3, -1, -1, -1], "the switch keeps Trophy2 and fills the next empty slot");
});

test("Trophy: switching one off empties its slot at once, and the other slots stay", async () => {
    gga.Spelunk[16] = [1, 2, -1, -1, -1, -1];
    const page = await openGallery();
    const first = await trophy(page, 0);
    await flip(first, false);
    await until(() => gga.Spelunk[16][0] === -1, "the slot to empty");
    assert.deepEqual(gga.Spelunk[16], [-1, 2, -1, -1, -1, -1]);
    await until(() => !isOn(first) && isBare(tilesOf(page)[0]), "the switch and its picture to show it out");
    assert.equal(isBare(tilesOf(page)[1]), false);
});

test("a refused Trophy switch goes back and says why, on the right and on its picture", async () => {
    gga.Spelunk[16] = [1, 2, -1, -1, -1, -1];
    const page = await openGallery();
    const first = await trophy(page, 0);
    const words = first.note();
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) =>
        String(url).includes("/write")
            ? new Response(JSON.stringify({ error: "the game refused" }), {
                  status: 500,
                  headers: { "content-type": "application/json" },
              })
            : realFetch(url, options);
    const realError = console.error;
    console.error = () => {};
    try {
        await flip(first, false);
        await until(() => first.note() !== words, "the refusal to show");
    } finally {
        globalThis.fetch = realFetch;
        console.error = realError;
    }
    assert.match(text(tilesOf(page)[0]), /Not saved/);
    assert.ok(isOn(first), "it is still in the gallery");
    assert.deepEqual(gga.Spelunk[16], [1, 2, -1, -1, -1, -1]);
});

test("Trophy: with no empty slot none can be added, by its switch or by Add all, and it says why", async () => {
    gga.Spelunk[16] = [1, 2];
    const page = await openGallery();
    const third = await trophy(page, 2);
    assert.equal(third.note(), "No empty slot left");
    assert.ok(isDisabled(third.box) && isDisabled(button(page, "Add all")));
    // One filled in the game since the page read it: the write finds none either.
    gga.Spelunk[16] = [1, -1];
    await button(page, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => !isDisabled(third.box), "the empty slot to show");
    gga.Spelunk[16] = [1, 9];
    await flip(third, true);
    await until(() => /No empty slot/.test(third.note()), "the reason to show");
    assert.deepEqual(gga.Spelunk[16], [1, 9], "nothing was written");
});

test("Nametag 6 (the game's EquipmentNametag6b) has its picture and saves to its own slot", async () => {
    gga.Spelunk[17][6] = 3;
    // Its name is the game's EquipmentNametag6b's.
    const name = gga.ItemDefinitionsGET.h.EquipmentNametag6b.h.displayName.replace(/_/g, " ").replace(/ Nametag$/, "");
    const page = await openPage("src/ui/pages/world-7/gallery/2-nametag.js", (root) => tilesOf(root).length > 5);
    const { rows } = await pressOne(page, name);
    assert.equal(input(rows[0]).value, "3");
    await saveRow(rows[0], 4);
    assert.equal(gga.Spelunk[17][6], 4);
});

// Every item the game has is most of a megabyte: a page asks for its own.
const readsWholeItemTable = async (task) => {
    const realFetch = globalThis.fetch;
    const bodies = [];
    globalThis.fetch = (url, options) => (bodies.push(String(options?.body ?? "")), realFetch(url, options));
    try {
        await task();
    } finally {
        globalThis.fetch = realFetch;
    }
    assert.ok(
        bodies.some((body) => body.includes("ItemDefinitionsGET.h")),
        "the page reads its items"
    );
    return bodies.some((body) => /"path":"gga\.ItemDefinitionsGET\.h"/.test(body));
};

for (const page of ["1-trophy.js", "2-nametag.js"])
    test(`Gallery reads only its own items (${page})`, async () => {
        const open = () => openPage(`src/ui/pages/world-7/gallery/${page}`, (root) => tilesOf(root).length);
        assert.equal(await readsWholeItemTable(open), false);
    });

test("Legend Talents Refresh picks up a raised max level", async (t) => {
    const thingies = fixture.computed._customBlock_Thingies;
    const maxLevel = thingies.LegendTalent_MaxLV;
    t.after(() => (thingies.LegendTalent_MaxLV = maxLevel));
    thingies.LegendTalent_MaxLV = () => 10;
    const page = await openPage(
        "src/ui/pages/world-7/legend-talents/legend-talents.js",
        (root) => tilesOf(root).length
    );
    const index = Number(gga.CustomLists.h.Spelunky[26][0]); // the first tile's talent
    const [first] = tilesOf(page);
    gga.Spelunk[18][index] = 10;
    await button(page, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => noteOf(first) === "10 / 10", "the tile at the old max");

    thingies.LegendTalent_MaxLV = () => 15; // a Research grid bonus raised it
    await button(page, "Refresh").listeners.click({ preventDefault() {} });
    await until(() => noteOf(first) === "10 / 15", "the tile to show the new max");

    const { rows } = await pressOne(page, nameOfTile(first));
    await saveRow(rows[0], 15);
    assert.equal(stateOf(rows[0]), "success");
    assert.equal(gga.Spelunk[18][index], 15);
    assert.equal(noteOf(first), "15 / 15");
});

test("the two white Legend Talents a Menagerie unlock brings show only once it is owned, by the game's names", async (t) => {
    const talents = gga.CustomLists.h.LegendTalents;
    const order = gga.CustomLists.h.Spelunky[26];
    const was = [talents[40], talents[41], order[40], gga.Menagerie[2][14]];
    t.after(() => ([talents[40], talents[41], order[40], gga.Menagerie[2][14]] = was));
    talents[40] = [
        "filler",
        "6",
        "50",
        "filler",
        "}x_Minehead_Currency_and_DMG",
        "}x_Minehead_Currency_Gain_and_Damage.",
    ];
    if (!order.map(Number).includes(40)) order[40] = "40";
    const names = async () => {
        const page = await openPage(
            "src/ui/pages/world-7/legend-talents/legend-talents.js",
            (root) => tilesOf(root).length
        );
        return tilesOf(page).map(nameOfTile);
    };
    gga.Menagerie[2][14] = 0;
    const before = await names();
    assert.ok(!before.some((name) => /Minehead/.test(name)), "not owned");
    gga.Menagerie[2][14] = 1;
    const after = await names();
    assert.ok(after.includes("Minehead My Beloved"));
    assert.ok(!after.includes("filler"));
});

test("an observation says the Research level it needs, not the roll a search has to reach", async (t) => {
    const observation = gga.CustomLists.h.Occurrences[1];
    const was = [observation[1], observation[6]];
    t.after(() => ([observation[1], observation[6]] = was));
    [observation[1], observation[6]] = ["3", "30"];
    const page = await openPage("src/ui/pages/world-7/research/observations.js", (root) => tilesOf(root).length > 3);
    const { one } = await pressOne(page, String(observation[0]).replace(/_/g, " "));
    assert.match(text(one), /opens it at Research LV 3\./);
});

// Bubba is a page of pictures: the level's row stands on the right once its upgrade is pressed.
const bubbaRow = async () => {
    const name = String(gga.CustomLists.h.BubbaUpg[1][0]).replace(/_/g, " ");
    const tileOf = (root) =>
        byClass(root, "press-tile").find((tile) => text(byClass(tile, "press-tile__name")[0]) === name);
    const page = await openPage("src/ui/pages/account/clickers/3-bubba.js", (root) => Boolean(tileOf(root)));
    const tile = tileOf(page);
    tile.listeners.click({ preventDefault() {}, currentTarget: tile, detail: 1 });
    const rows = () =>
        byClass(page, "press-side__one")
            .filter((side) => side.attributes.hidden === false)
            .flatMap((side) => byClass(side, "press-field"));
    await until(() => rows().length === 2, "the upgrade's level and free levels");
    return rows()[0];
};

const openTab = (page, label) =>
    elements(page)
        .find((node) => node.attributes.role === "tab" && text(node) === label)
        .listeners.click();

test("Undo of a Bubba upgrade level clears the game's cached upgrade total", async () => {
    const total = gameCache("Bubba_LVzAll", () =>
        gga.Bubba[1].reduce((sum, level, i) => sum + Number(level) + Number(gga.Bubba[2][i]), 0)
    );
    const row = await bubbaRow();
    const before = gga.Bubba[1][1];

    await saveRow(row, before + 1);
    assert.equal(stateOf(row), "success");
    const saved = total(); // the game reads the total built from the saved level

    await byClass(row, "save-state__undo")[0].listeners.click({});
    await until(() => gga.Bubba[1][1] === before && !("Bubba_LVzAll" in gga.DNSM.h), "the undo to clear the cache");
    assert.equal(total(), saved - 1);
});

test("Undo of a Jelly cell level clears the game's cached cell total", async () => {
    gga.Research[15] = [5, 5, 5, 5, 5, 5, 5, 5, 5];
    gga.Research[16] = [0, 2, 0, 0, 0, 0, 0, 0, 0];
    delete gga.DNSM.h.CellLV_tot;
    const total = gameCache("CellLV_tot", () => gga.Research[16].slice(0, 9).reduce((a, b) => a + Number(b), 0));
    const page = await openPage(
        "src/ui/pages/world-7/jelly-operator/jelly-operator.js",
        (root) => tilesOf(root).length
    );
    openTab(page, "Cells");
    const {
        rows: [row],
    } = await pressOne(page, "Amoeba");
    await until(() => input(row).value === "0", "the Amoeba level");

    await saveRow(row, 1);
    assert.equal(stateOf(row), "success");
    assert.equal(total(), 3);

    await byClass(row, "save-state__undo")[0].listeners.click({});
    await until(() => gga.Research[16][0] === 0 && !("CellLV_tot" in gga.DNSM.h), "the undo to clear the cache");
    assert.equal(total(), 2);
});

const trayLine = (page) => text(byClass(page, "press-side__one")[0]);
const setAll = (page, value) => {
    const tool = byClass(page, "account-setall-row")[0];
    type(
        elements(tool).find((node) => node.nodeName === "input"),
        value
    );
    const apply = button(tool, "Set all");
    return apply.listeners.click({ preventDefault() {}, currentTarget: apply });
};

test("Jelly Operator: a Set all refused at once says why, and another tab's goes without it", async (t) => {
    const before = [7, 15, 16, 17].map((i) => [i, [...gga.Research[i]]]);
    t.after(() => before.forEach(([i, levels]) => (gga.Research[i] = levels)));
    const page = await openPage(
        "src/ui/pages/world-7/jelly-operator/jelly-operator.js",
        (root) => tilesOf(root).length
    );
    openTab(page, "Cells");
    await until(() => /All \d+ cells/.test(trayLine(page)), "the Cells tab");
    await setAll(page, 300);
    await until(() => gga.Research[16].slice(0, 8).every((level) => level === 300), "the cell levels to save");
    openTab(page, "Upgrades");
    await until(() => /All \d+ upgrades/.test(trayLine(page)), "the Upgrades tab");
    const stats = [...gga.Research[7]];
    await setAll(page, 999999999);
    await until(() => button(page, "Stop at max"), "the question about the upgrades with a max");
    await button(page, "Stop at max").listeners.click({ preventDefault() {} });
    await until(() => /Max \d+\./.test(trayLine(page)), "the reason on the Upgrades tab");
    openTab(page, "Cells");
    await until(() => /All \d+ cells/.test(trayLine(page)) && !/Max \d+\./.test(trayLine(page)), "the Cells tab's own");
    assert.deepEqual([...gga.Research[7]], stats, "Bloodcells and Operations left are no upgrades");
});

test("Undo from History clears the Bubba and Jelly cached totals with neither page open", async () => {
    const { writeManyVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const writes = [
        { path: "Bubba[1][1]", value: Number(gga.Bubba[1][1]) + 1 },
        { path: "Research[16][0]", value: Number(gga.Research[16][0]) + 1 },
        { path: "Research[17][8]", value: Number(gga.Research[17][8]) + 1 },
    ];
    const before = writes.map(({ value }) => value - 1);
    await writeManyVerified(writes);
    // The game rebuilt its totals from the saved levels (WebUI reloaded since; another page is open).
    Object.assign(gga.DNSM.h, { Bubba_LVzAll: 73, CellLV_tot: 9, JellySlotz: 4 });
    const { actions } = await fetchChanges();
    const action = actions.find((entry) => entry.entries.some((change) => change.path === "Research[17][8]"));

    await undoAction(action.id);
    assert.deepEqual([gga.Bubba[1][1], gga.Research[16][0], gga.Research[17][8]], before);
    for (const key of ["Bubba_LVzAll", "CellLV_tot", "JellySlotz"]) assert.equal(key in gga.DNSM.h, false, key);
});

// #126 (from #124): the values are back and marked undone before the cached totals are cleared, so a clean-up that
// fails can't be tried again as an undo. It isn't tried again: it is a warning, the undo shows it landed and says
// the totals may be off, and the row (or History, or Undo all) stays usable.
const TOTALS = "Undone. Totals may be off. Refresh.";

// The game refuses the first `failing` cache clean-ups; returns how many were asked for, and a restore.
const failDeletes = (failing) => {
    const { evaluate } = game.runtime;
    const deletes = { count: 0 };
    game.runtime.evaluate = async (request) =>
        /^deleteGamePath\(/.test(request.expression) && ++deletes.count <= failing
            ? { result: { value: { error: "game busy" } } }
            : evaluate.call(game.runtime, request);
    return { deletes, restore: () => (game.runtime.evaluate = evaluate) };
};

test("an Undo whose cache clean-up works says nothing more beside the ✓", async () => {
    const row = await bubbaRow();
    const before = gga.Bubba[1][1];
    await saveRow(row, before + 1);
    gga.DNSM.h.Bubba_LVzAll = 999;

    await byClass(row, "save-state__undo")[0].listeners.click({});
    await until(() => ["success", "error"].includes(stateOf(row)), "the undo to end");
    assert.equal(stateOf(row), "success");
    assert.equal(gga.Bubba[1][1], before, "the old level is back");
    assert.equal("Bubba_LVzAll" in gga.DNSM.h, false, "the clean-up cleared the total");
    assert.equal(text(byClass(row, "save-state__label")[0]), "saved", "no words beside the ✓");
    assert.doesNotMatch(classes(row), /is-undo-warned/);
});

test("an Undo whose cache clean-up fails shows the values undone with a warning, tries nothing again, and the row still saves", async (t) => {
    const row = await bubbaRow();
    const before = gga.Bubba[1][1];
    await saveRow(row, before + 1);
    assert.equal(stateOf(row), "success");
    gga.DNSM.h.Bubba_LVzAll = 999; // the game's total, built from the saved level
    const { deletes, restore } = failDeletes(1);
    t.after(restore);

    await byClass(row, "save-state__undo")[0].listeners.click({});
    await until(() => ["success", "error"].includes(stateOf(row)), "the undo to end");
    assert.equal(gga.Bubba[1][1], before, "the old level is back");
    assert.equal(deletes.count, 1, "the clean-up was tried once");
    assert.equal(stateOf(row), "success", "the undo landed");
    assert.equal(text(byClass(row, "save-state__label")[0]), TOTALS);
    assert.match(classes(row), /is-undo-warned/, "the badge steps aside for the words");
    await until(() => String(input(row).value) === String(before), "the row to show the old level");
    assert.equal(gga.DNSM.h.Bubba_LVzAll, 999, "the cache stayed");
    const { actions } = await (await importRepo("src/ui/services/api.js")).fetchChanges();
    const undone = actions.find((action) => action.entries.some((entry) => entry.path === "Bubba[1][1]"));
    assert.ok(
        undone.entries.every((entry) => entry.undone),
        "History has it undone"
    );

    restore();
    type(input(row), before + 2);
    row.listeners.keydown({ key: "Enter", target: input(row), preventDefault() {} });
    // The next save's ✓ takes the warning's place.
    await until(
        () => gga.Bubba[1][1] === before + 2 && text(byClass(row, "save-state__label")[0]) === "saved",
        "the next save"
    );
    assert.equal(stateOf(row), "success");
    assert.doesNotMatch(classes(row), /is-undo-warned/);
});

test("History's Undo says the totals may be off when the clean-up fails, beside its entry", async (t) => {
    const { History } = await importRepo("src/ui/components/views/History.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const { withAction } = await importRepo("src/ui/services/changeLog.js");
    const { writeManyVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
    const before = gga.Bubba[1][1];
    await withAction({ label: "test" }, () => writeManyVerified([{ path: "Bubba[1][1]", value: before + 1 }]));
    gga.DNSM.h.Bubba_LVzAll = 999;
    store.app.activeTab = "history-tab";
    const root = History();
    const { actions } = await fetchChanges();
    await until(() => byClass(root, "change-group").length === actions.length, "History to list the log");
    const group = byClass(root, "change-group")[0];
    const { deletes, restore } = failDeletes(1);
    t.after(restore);

    await byClass(group, "change-group__button")[0].listeners.click({});
    await until(() => text(byClass(group, "change-group__reason")[0]) === TOTALS, "the warning beside the entry");
    assert.equal(gga.Bubba[1][1], before, "undone");
    assert.equal(deletes.count, 1, "the clean-up was tried once");
    assert.doesNotMatch(classes(group), /is-refused/, "a warning, not a refusal");
});

test("Undo all says the totals may be off when the clean-up fails, where its reason shows", async (t) => {
    await importRepo("src/ui/components/views/account/UndoAllOffer.js"); // offers beside the bulk control
    const { withAction } = await importRepo("src/ui/services/changeLog.js");
    const { writeManyVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
    const parent = globalThis.document.createElement("div");
    const anchor = globalThis.document.createElement("button");
    parent.append(anchor);
    anchor.parentElement = parent;
    // Just enough layout for the offer to place itself beside the control.
    anchor.after = (node) => {
        node.offsetParent = { clientWidth: 400 };
        node.style = { setProperty() {} };
        parent.append(node);
    };
    const before = gga.Bubba[1][1];
    await withAction({ label: "bulk", anchor }, () => writeManyVerified([{ path: "Bubba[1][1]", value: before + 1 }]));
    gga.DNSM.h.Bubba_LVzAll = 999;
    await until(() => parent.childNodes.some((node) => node !== anchor), "Undo all to be offered");
    const offer = parent.childNodes.find((node) => node !== anchor);
    const { deletes, restore } = failDeletes(1);
    t.after(restore);

    byClass(offer, "undo-all__button")[0].listeners.click({});
    await until(() => text(byClass(offer, "undo-all__status")[0]) === TOTALS, "the warning where the reason shows");
    assert.equal(gga.Bubba[1][1], before, "undone");
    assert.equal(deletes.count, 1, "the clean-up was tried once");
    assert.match(classes(offer), /undo-all--done/);
    assert.match(classes(offer), /undo-all--said/, "the words show, not only to screen readers");
});

test("Clam Scurge fields stay open while another Scurge field saves, and both edits save", async (t) => {
    gga.Menagerie[5] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const page = await openPage("src/ui/pages/world-7/clam-work/clam-work.js", (root) => tilesOf(root).length);
    const { rows } = await pressOne(page, "Scurge");
    const exp = rows.EXP;
    const level = rows.Level;
    const expField = input(exp);
    const levelField = input(level);

    const release = holdWrites();
    t.after(release);
    expField.listeners.focus?.({ target: expField });
    type(expField, 500);
    // Tab to Scurge level: leaving the EXP row saves it.
    expField.listeners.blur?.({ target: expField, relatedTarget: levelField });
    exp.listeners.focusout({ target: expField, currentTarget: exp, relatedTarget: levelField });
    levelField.listeners.focus?.({ target: levelField });
    await until(() => stateOf(exp) === "loading", "the EXP save to start");
    assert.equal(isDisabled(levelField), false, "Scurge level stays open while EXP saves");

    type(levelField, 77);
    levelField.listeners.blur?.({ target: levelField, relatedTarget: null });
    level.listeners.focusout({ target: levelField, currentTarget: level, relatedTarget: null });
    release();
    await until(() => stateOf(exp) === "success" && stateOf(level) === "success", "both saves to finish");
    assert.equal(gga.Menagerie[0][7], 500);
    assert.equal(gga.Menagerie[0][8], 77);
});

test("a bonus says the game's words without its marks, and no sentence starts with Also", async () => {
    const { bonusText, realMax } = await importRepo("src/ui/components/views/account/accountShared.js");
    for (const [raw, shown] of [
        ["Active_clam_kills_give_+$_Scurge_EXP", "Active clam kills give Scurge EXP"],
        ["+{_max_Fuel_Capacity,_and_a_unique_^x_Fuel_Cap_bonus!", "Max Fuel Capacity, and a unique Fuel Cap bonus!"],
        ["You_can_now_find_Multiplier_Tiles,_up_to_}!", "You can now find Multiplier Tiles!"],
        ["Makes_it_sharp!_Also,_+{%_Total_POW_to_help_smash_rocks!", "Total POW to help smash rocks!"],
        ["+{%_Drop_Rate_for_all_players!", "Drop Rate for all players %"],
    ])
        assert.equal(bonusText(raw), shown);
    assert.deepEqual([50, "998", 9999, "99999"].map(realMax), [50, 998, null, null], "a placeholder max is no max");
});

test("Lore: an empty journal says so without anything to change", async () => {
    const LORE = "src/ui/pages/world-7/spelunking/3-lore.js";
    const lore = await openPage(LORE, (root) => tilesOf(root).length > 3);
    const { rows } = await pressOne(lore, nameOfTile(tilesOf(lore)[0]));
    assert.match(text(byClass(rows[0], "press-field__about")[0]), /Base Spelunking Efficiency/);

    const chapters = gga.CustomLists.h.SpelunkChapters;
    gga.CustomLists.h.SpelunkChapters = [];
    try {
        const none = await openPage(LORE, (root) => text(root).includes("No chapters found"));
        assert.equal(byClass(none, "press-side")[0].attributes.hidden, true, "no Set all");
    } finally {
        gga.CustomLists.h.SpelunkChapters = chapters;
    }
});

test("The Button: a number below 0 is refused and nothing is written", async () => {
    const page = await openPage("src/ui/pages/world-7/the-button/button.js", (root) => tilesOf(root).length);
    const { rows } = await pressOne(page, "Presses done");
    const before = gga.OptionsListAccount[594];
    await saveRow(rows[0], -5);
    assert.equal(stateOf(rows[0]), "error");
    assert.match(text(byClass(rows[0], "save-state__label")[0]), /min 0/);
    assert.equal(gga.OptionsListAccount[594], before);
});

test("Caves: Add all saves the list in one write, with the old list for its Undo", async () => {
    const before = [...gga.Spelunk[6]];
    const page = await openPage("src/ui/pages/world-7/spelunking/1-caves.js", (root) => tilesOf(root).length);
    const pick = byClass(page, "press-choice").find((node) => text(node) === "Objects");
    pick.listeners.click({ preventDefault() {}, currentTarget: pick });
    await until(() => trayLine(page).includes(`${before.length} discovered`), "the objects' own tools");
    const start = requests.length;
    button(page, "Add all").listeners.click({ preventDefault() {} });
    await until(() => gga.Spelunk[6].length > before.length, "the objects to be added");
    assert.equal(requests.slice(start).filter((request) => request.includes("/gga/write")).length, 1);
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const [logged] = (await fetchChanges()).actions;
    assert.deepEqual(
        logged.entries.map((entry) => [entry.path, entry.before]),
        [["Spelunk[6]", before]],
        "the log"
    );
    assert.deepEqual([...gga.Spelunk[6]].slice(0, before.length), before, "the game's objects stay first");
    gga.Spelunk[6] = before;
});
