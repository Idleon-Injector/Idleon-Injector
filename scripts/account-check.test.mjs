// The account check (#411) on the fake game: the real check, server and Support page. Done when the page lists what
// the check finds ("Your save: N problems"), with Fix only on single values (NaN, Infinity, an amount's fraction, a vial
// over 13), each fix copies the save first ("Before fix") and restoring that copy undoes it, a refused or failed fix
// says so on its row and can be tried again, the shadowban is a quiet line that never marks the sidebar, the sidebar's
// Support marks a broken save, and the check runs by itself once a character is in play.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const require = createRequire(import.meta.url);
// What the server tells every UI: the last answer, recorded before the routes take the function.
const ws = require("../src/modules/server/wsServer");
const marks = [];
ws.setSaveBroken = (broken) => {
    marks.push(broken);
    return Promise.resolve();
};
const { createFakeApi } = await import("./page-shots/fake-api.mjs");
const { listCopies } = require("../src/modules/saveCopies");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "account-check-"));
process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));

const fixture = fakeGameData();
const gga = fixture.gga;
const BROKEN = {
    ItemQuantity: [1, 2.5, 0.4, 3],
    FarmPlot: Array.from({ length: 37 }, () => [0, 0, 0, 0, 0, 0, 0]),
    PlayerDATABASE: { h: { Bobby: { h: {} }, Al_ice: { h: { ItemQuantity: [1, NaN] } } } },
};
Object.assign(gga, { UserInfo: ["Bobby"], GetPlayersUsernames: ["Bobby", "Al_ice"], ...structuredClone(BROKEN) });
gga.CauldronInfo[4] = [6, 20, 20, 3];
gga.OptionsListAccount[199] = NaN;
gga.OptionsListAccount[26] = 0;

const { router, game } = await createFakeApi(fixture, { saveCopiesDir: dir });
await loadUi(router);
const store = (await importRepo("src/ui/state/store.js")).default;
const { VIEWS } = await importRepo("src/ui/state/constants.js");
store.app.activeTab = VIEWS.SUPPORT.id;
const { Support } = await importRepo("src/ui/components/views/Support.js");
const { restoreSaveCopy } = await importRepo("src/ui/services/api.js");
const { checkSave } = await importRepo("src/cheats/core/saveCopy.js");
const { getPlayerExpRequired } = await importRepo("src/cheats/helpers/player.js");
const state = await importRepo("src/cheats/core/state.js");
const globals = await importRepo("src/cheats/core/globals.js");

const find = (node, test) => (test(node) ? [node] : (node.childNodes ?? []).flatMap((child) => find(child, test)));
const classOf = (node) => String(node.attributes?.class ?? node.className ?? "");
const byClass = (root, name) => find(root, (node) => classOf(node).split(/\s+/).includes(name));
const text = (node) =>
    typeof node === "string" ? node : node.nodeType === 3 ? node.data : (node.childNodes ?? []).map(text).join("");
const title = (page) => text(byClass(page, "support-check__title")[0]);
const rows = (page) => byClass(page, "support-problem");
// A problem's row, by the check's path (the row keeps it for tests and lumbot's eyes; it never shows).
const rowOf = (page, path) => rows(page).find((row) => String(row.attributes["data-path"]).startsWith(path));
// What each row says: its line, the limit under it, and its note.
const said = (page) =>
    rows(page).map((row) =>
        ["account-row__bonus", "account-row__name", "account-row__note"].map((name) =>
            text(byClass(row, name)[0] ?? "")
        )
    );
const fixOf = (row) => byClass(row, "support-fix")[0];
const headSaid = (page) => text(byClass(page, "support-check__said")[0]);
const opened = async () => {
    const page = Support();
    await until(() => /^Your save: /.test(title(page)), "the check");
    return page;
};
const expectedTitle = () => {
    const n = checkSave().problems.length;
    return `Your save: ${n ? `${n} problem${n === 1 ? "" : "s"}` : "no problems"}`;
};

test("the check offers a fix for single values only, guarded by the broken value", () => {
    const check = checkSave();
    const by = Object.fromEntries(check.problems.map((p) => [p.path, p]));
    assert.deepEqual(by["ItemQuantity[1…2]"].fix, [
        { path: "gga.ItemQuantity[1]", value: 2, expect: 2.5 },
        { path: "gga.ItemQuantity[2]", value: 1, expect: 0.4 },
    ]);
    assert.deepEqual(by["CauldronInfo[4][1…2]"]?.fix, [
        { path: "gga.CauldronInfo[4][1]", value: 13, expect: 20 },
        { path: "gga.CauldronInfo[4][2]", value: 13, expect: 20 },
    ]);
    assert.equal(by["OptionsListAccount[199]"].fix[0].value, 0);
    assert.ok(Number.isNaN(by["OptionsListAccount[199]"].fix[0].expect));
    // Another character's value is saved only while it plays; a row's shape isn't a single value.
    const other = by["PlayerDATABASE.h.Al_ice.h.ItemQuantity[1]"];
    assert.deepEqual([other.fix, other.switchTo], [undefined, "Al_ice"]);
    assert.equal(by.FarmPlot.fix, undefined);
    assert.equal(check.inPlay, true);
    assert.equal(check.shadowban, null);
    // Infinity is fixed the same way, and a vial at Infinity is one problem, not two.
    gga.CauldronInfo[4][3] = Infinity;
    const infinite = checkSave().problems.filter((p) => p.path === "CauldronInfo[4][3]");
    assert.deepEqual(
        infinite.map((p) => [p.what, p.fix]),
        [["is Infinity", [{ path: "gga.CauldronInfo[4][3]", value: 0, expect: Infinity }]]]
    );
    gga.CauldronInfo[4][3] = 3;
});

test("a broken EXP need becomes the level's own, and one no number holds is never reached: Fix raises no level", async (t) => {
    const other = gga.PlayerDATABASE.h.Al_ice.h;
    const before = [gga.Lv0, gga.ExpReq0];
    t.after(() => {
        [gga.Lv0, gga.ExpReq0] = before;
        delete other.Lv0;
        delete other.ExpReq0;
    });
    // Class level 20,000 (its need is Infinity in the game too), Mining 50, Smithing 1; the other one's class is 16,057.
    // Chopping and Fishing are not started yet (0 and -1).
    gga.Lv0 = [20000, 50, 1, 0, -1];
    gga.ExpReq0 = [Infinity, NaN, Infinity, Infinity, NaN];
    other.Lv0 = [16057, 9000];
    other.ExpReq0 = [Infinity, Infinity];
    const found = () => checkSave().problems.filter(({ path }) => path.includes("ExpReq0"));
    const fixes = found().flatMap(({ fix, limit }) => fix.map(({ path, value }) => [path, value, limit]));
    const high = (what) => `The ${what} level is too high for the game to count`;
    assert.deepEqual(fixes, [
        ["gga.ExpReq0[0]", 1e300, high("class")],
        ["gga.ExpReq0[1]", getPlayerExpRequired(1, 50), ""],
        ["gga.ExpReq0[2]", 15, ""],
        ["gga.ExpReq0[3]", 15, ""],
        ["gga.ExpReq0[4]", 15, ""],
        ["gga.PlayerDATABASE.h.Al_ice.h.ExpReq0[0]", 1e300, high("class")],
        ["gga.PlayerDATABASE.h.Al_ice.h.ExpReq0[1]", 1e300, high("skill")],
    ]);
    // The page fixes the other character's without playing it, and says why it broke.
    const page = await opened();
    const path = "PlayerDATABASE.h.Al_ice.h.ExpReq0[0]";
    assert.match(text(rowOf(page, path)), /EXP to the next level \(Al_ice\): a value is broken/);
    assert.match(text(rowOf(page, path)), /The class level is too high for the game to count/);
    assert.doesNotMatch(text(rowOf(page, path)), /Play Al_ice/);
    fixOf(rowOf(page, path)).listeners.click({ detail: 1 });
    await until(() => !rowOf(page, path), "the fixed row to go");
    assert.deepEqual(other.ExpReq0, [1e300, Infinity]);
    assert.deepEqual(other.Lv0, [16057, 9000]);
});

test("a broken item amount is found in any shape, and fixed to 1 while its slot holds an item", async () => {
    const { writePaths } = await importRepo("src/cheats/utils/pathResolver.js");
    const names = [
        "ItemQuantity",
        "InventoryOrder",
        "ChestQuantity",
        "ChestOrder",
        "EquipmentQuantity",
        "EquipmentOrder",
    ];
    const saved = Object.fromEntries(names.map((name) => [name, gga[name]]));
    const broken = [
        [NaN, "is NaN"],
        [Infinity, "is Infinity"],
        ["NaN", "is not a number"],
        ["", "is not a number"],
        ["1,000", "is not a number"],
        [-5, "is below 0"],
        ["-5", "is below 0"],
        [null, "is empty"],
        [undefined, "is empty"],
        [0.4, "has a fraction"],
    ];
    const amounts = () => checkSave().problems.filter((p) => /^(ItemQ|ChestQ|EquipmentQ)/.test(p.path));
    try {
        gga.InventoryOrder = ["Copper", "Copper", "Blank", "LockedInvSpace"];
        gga.ChestOrder = ["Copper", "Blank"];
        gga.EquipmentOrder = [["EquipmentPants18", "Blank"], ["Blank"], ["FoodHealth1"]];
        const healthy = () => {
            gga.ItemQuantity = [5, "7", 0, 0];
            gga.ChestQuantity = [2e9, 0];
            gga.EquipmentQuantity = [[1, 0], [0], [100]];
        };
        healthy();
        assert.deepEqual(amounts(), [], "a healthy bag, chest and gear, an amount saved as text among them");
        for (const [value, what] of broken) {
            for (const [list, index, held] of [
                [() => gga.ItemQuantity, 0, true],
                [() => gga.ItemQuantity, 2, false],
                [() => gga.ItemQuantity, 3, false],
                [() => gga.ChestQuantity, 0, true],
                [() => gga.ChestQuantity, 1, false],
                [() => gga.EquipmentQuantity[0], 0, true],
                [() => gga.EquipmentQuantity[0], 1, false],
            ]) {
                healthy();
                list()[index] = value;
                const found = amounts();
                const label = `${JSON.stringify(value) ?? value} in ${found[0]?.path}`;
                assert.deepEqual(
                    [found.length, found[0]?.what, found[0]?.fix?.[0].value],
                    [1, what, held ? 1 : 0],
                    label
                );
                // The check's answer comes through JSON, where NaN is null: the guard holds all the same.
                assert.equal(writePaths(JSON.parse(JSON.stringify(found[0].fix))).ok, true, label);
                assert.equal(list()[index], held ? 1 : 0, label);
                assert.deepEqual(amounts(), [], label);
            }
        }
        // The game's own definition of a locked slot, which is no item to name.
        globals.itemDefs.LockedInvSpace = { h: { displayName: "ERROR" } };
        gga.ItemQuantity = [NaN, "NaN", -1, null];
        const page = await opened();
        const lines = [0, 1, 2, 3].map((i) => said(page)[rows(page).indexOf(rowOf(page, `ItemQuantity[${i}]`))][0]);
        assert.match(lines[0], /^Inventory slot 1.*: the amount is broken$/);
        assert.match(lines[1], /^Inventory slot 2.*: the amount is broken$/);
        assert.deepEqual(lines.slice(2), [
            "Inventory slot 3: the amount is below 0",
            "Inventory slot 4: the amount is missing",
        ]);
    } finally {
        Object.assign(gga, saved);
        delete globals.itemDefs.LockedInvSpace;
    }
});

test("the shadowban: the flag with the reasons that still hold, nothing while unban keeps it off", () => {
    const { cheatConfig } = state;
    const level = gga.Lv0[0];
    const values = gga.PersonalValuesMap;
    try {
        cheatConfig.unban = false;
        gga.OptionsListAccount[26] = 1;
        gga.Lv0[0] = 3000;
        assert.deepEqual(checkSave().shadowban, { why: ["Level over 2999"] });
        gga.Lv0[0] = 10;
        assert.deepEqual(checkSave().shadowban, { why: [] });
        // The game looks at all four stats, Strength (0) too.
        for (let i = 0; i < 4; i++) {
            gga.PersonalValuesMap = { h: { StatList: [0, 0, 0, 0].with(i, 2e9) } };
            assert.deepEqual(checkSave().shadowban, { why: ["A stat over 1,000,000,000"] }, `stat ${i}`);
        }
        gga.PersonalValuesMap = values;
        cheatConfig.unban = true;
        assert.equal(checkSave().shadowban, null);
        cheatConfig.unban = false;
        gga.OptionsListAccount[26] = 0;
        assert.equal(checkSave().shadowban, null);
    } finally {
        cheatConfig.unban = true;
        gga.OptionsListAccount[26] = 0;
        gga.Lv0[0] = level;
        gga.PersonalValuesMap = values;
    }
});

test("at character select there is no character in play", () => {
    const scene = globals.bEngine.scene;
    scene.name = "PlayerSelect";
    assert.equal(checkSave().inPlay, false);
    scene.name = "";
    assert.equal(checkSave().inPlay, true);
});

test("the page lists each problem, with Fix only where the check offers one", async () => {
    const page = await opened();
    const check = checkSave();
    assert.equal(title(page), expectedTitle());
    assert.equal(rows(page).length, check.problems.length);
    assert.equal(byClass(page, "support-fix").length, check.problems.filter((p) => p.fix).length);
    assert.deepEqual(said(page), [
        ["Vials 2 to 3 are level 20", "Vials go up to 13", ""],
        ["Farming plots: 37 saved", "At most 36", ""],
        ["Inventory slots 2 to 3: the amounts have fractions", "Amounts are whole numbers", ""],
        ["Account option 199 is broken", "", ""],
        ["Al_ice's inventory slot 2: the amount is broken", "", "Play Al_ice to fix it."],
        ["Research, part 9: a value is broken", "", ""],
        ["Research, part 18: a value is broken", "", ""],
    ]);
    for (const row of rows(page)) assert.doesNotMatch(text(row), /\[|NaN|Infinity|OptionsList/, "no code on the page");
    const other = rowOf(page, "PlayerDATABASE");
    assert.equal(fixOf(other), undefined);
    assert.equal(fixOf(rowOf(page, "FarmPlot")), undefined);
    assert.equal(marks.at(-1), true, "the sidebar marks Support");
    // The help report reads the same check.
    let report;
    await router.routes.GET.get("/api/support-report")({}, { json: (value) => (report = value.text) });
    for (const p of check.problems.filter((p) => !p.path.startsWith("PlayerDATABASE")))
        assert.ok(report.includes(`! ${p.path}`), p.path);
});

test("one value says the game's own name for its place: the vial, the stamp, the slot and what it holds", async () => {
    const { normalCase, cleanName } = await importRepo("src/ui/components/views/account/accountShared.js");
    const { itemDefs, cList } = globals;
    const saved = structuredClone({
        vials: [...gga.CauldronInfo[4]],
        stamp: gga.StampLevel[0][5],
        chest: [...gga.ChestQuantity],
        food: [...gga.EquipmentQuantity[2]],
        items: [...gga.ItemQuantity],
    });
    try {
        gga.CauldronInfo[4][2] = 5;
        gga.StampLevel[0][5] = null;
        gga.ChestQuantity[0] = 1.5;
        gga.EquipmentQuantity[2][0] = Infinity;
        gga.ItemQuantity[2] = 3;
        const page = await opened();
        const line = (path) => said(page)[rows(page).indexOf(rowOf(page, path))];
        // The game's name for an item, or none when the fake game has no definition for it.
        const item = (code) => (itemDefs[code] && code !== "Blank" ? cleanName(itemDefs[code].h.displayName) : null);
        const named = (place, code) => `${place}${item(code) ? ` (${item(code)})` : ""}`;
        assert.deepEqual(line("CauldronInfo[4][1]"), [
            `${normalCase(cList.AlchemyDescription[4][1][0])} is level 20`,
            "Vials go up to 13",
            "",
        ]);
        assert.deepEqual(line("StampLevel[0][5]"), [`${item("StampA6") ?? "Stamp 6 in Combat"} is empty`, "", ""]);
        const chest = gga.ChestOrder[0];
        assert.deepEqual(line("ChestQuantity[0]"), [
            `${named("Storage tab 1, slot 1", chest)}: the amount has a fraction`,
            "Amounts are whole numbers",
            "",
        ]);
        const food = gga.EquipmentOrder[2][0];
        assert.deepEqual(line("EquipmentQuantity[2][0]"), [
            `${named("Food slot 1", food)}: the amount is broken`,
            "",
            "",
        ]);
        const slot = gga.InventoryOrder[1];
        assert.equal(line("ItemQuantity[1]")[0], `${named("Inventory slot 2", slot)}: the amount has a fraction`);
        assert.ok(item(slot) || item(chest) || item(food), "at least one slot shows its item's name");
    } finally {
        gga.CauldronInfo[4] = saved.vials;
        gga.StampLevel[0][5] = saved.stamp;
        gga.ChestQuantity = saved.chest;
        gga.EquipmentQuantity[2] = saved.food;
        gga.ItemQuantity = saved.items;
    }
});

test("Fix copies the save first, writes the fix, and the row goes; restoring the copy undoes it", async () => {
    const page = await opened();
    const before = rows(page).length;
    const { changesVersion } = await importRepo("src/ui/services/changeLog.js");
    const version = changesVersion.val;
    await fixOf(rowOf(page, "ItemQuantity[1…2]")).listeners.click({});
    await until(() => !rowOf(page, "ItemQuantity[1…2]"), "the row to go");
    assert.deepEqual(gga.ItemQuantity, [1, 2, 1, 3]);
    assert.equal(rows(page).length, before - 1);
    assert.equal(title(page), expectedTitle());
    assert.equal(headSaid(page), "Fixed. Undo it in History › Backups.");
    await until(() => changesVersion.val > version, "a page's line about what a change broke to look again");
    const copy = (await listCopies(dir)).find((entry) => entry.label?.kind === "fix");
    assert.ok(copy, "a Before fix copy");
    const { labelText } = await importRepo("src/ui/components/views/SaveCopies.js");
    assert.equal(labelText(copy.label), "Before fix");

    const undone = await restoreSaveCopy(copy.id, "all");
    assert.equal(undone.ok, true);
    assert.deepEqual(gga.ItemQuantity, [1, 2.5, 0.4, 3]);
});

test("a vial over 13 is set to 13, and NaN to 0", async () => {
    const page = await opened();
    await fixOf(rowOf(page, "CauldronInfo[4][1…2]")).listeners.click({});
    await until(() => !rowOf(page, "CauldronInfo[4][1…2]"), "the vials row to go");
    assert.deepEqual([...gga.CauldronInfo[4]], [6, 13, 13, 3]);
    await fixOf(rowOf(page, "OptionsListAccount[199]")).listeners.click({});
    await until(() => !rowOf(page, "OptionsListAccount[199]"), "the NaN row to go");
    assert.equal(gga.OptionsListAccount[199], 0);
});

test("a fix the game refuses or can't land says so on its row, and the next try works and clears it", async (t) => {
    t.mock.method(console, "error", () => {}); // the failed requests log
    gga.OptionsListAccount[199] = NaN;
    const page = await opened();
    // The player switched characters after the page read the save: nothing is written.
    gga.UserInfo[0] = "Al_ice";
    await fixOf(rowOf(page, "OptionsListAccount[199]")).listeners.click({});
    await until(() => /Character changed\. Refresh\./.test(text(rowOf(page, "OptionsListAccount[199]"))));
    assert.ok(Number.isNaN(gga.OptionsListAccount[199]));
    gga.UserInfo[0] = "Bobby";
    await opened();

    // The game's write fails.
    const real = game.page.writeGamePaths;
    game.page.writeGamePaths = (writes) => ({ ok: false, results: writes.map((w) => ({ path: w.path, ok: false })) });
    const again = await opened();
    await fixOf(rowOf(again, "OptionsListAccount[199]")).listeners.click({});
    await until(() => /Couldn't fix\. Try again\./.test(text(rowOf(again, "OptionsListAccount[199]"))), "the failure");
    assert.ok(Number.isNaN(gga.OptionsListAccount[199]));
    game.page.writeGamePaths = real;
    await fixOf(rowOf(again, "OptionsListAccount[199]")).listeners.click({});
    await until(() => !rowOf(again, "OptionsListAccount[199]"), "the row to go");
    assert.equal(headSaid(again), "Fixed. Undo it in History › Backups.");

    // No character in play: the game refuses.
    gga.OptionsListAccount[199] = Infinity;
    const third = await opened();
    globals.bEngine.scene.name = "PlayerSelect";
    try {
        await fixOf(rowOf(third, "OptionsListAccount[199]")).listeners.click({});
        await until(() => /No character in play\./.test(text(rowOf(third, "OptionsListAccount[199]"))));
        assert.equal(gga.OptionsListAccount[199], Infinity);
    } finally {
        globals.bEngine.scene.name = "";
    }
    gga.OptionsListAccount[199] = 0;
});

test("presses while a fix runs don't start another", async () => {
    gga.OptionsListAccount[199] = NaN;
    const page = await opened();
    const asked = [];
    const real = router.routes.POST.get("/api/account-check/fix");
    router.post("/api/account-check/fix", async (req, res) => {
        asked.push(1);
        return real(req, res);
    });
    const button = fixOf(rowOf(page, "OptionsListAccount[199]"));
    const first = button.listeners.click({});
    button.listeners.click({});
    await fixOf(rowOf(page, "ItemQuantity[1…2]")).listeners.click({}); // another row's Fix waits its turn: ignored
    await first;
    assert.equal(asked.length, 1);
    router.post("/api/account-check/fix", real);
});

test("a run whose ends changed since the page read isn't called fixed: it says try again and shows the new run", async (t) => {
    t.mock.method(console, "error", () => {}); // the refused request logs
    gga.ItemQuantity = [1, 2.5, 0.4, 3];
    const page = await opened();
    gga.ItemQuantity[1] = 2; // the game put the first amount right: the run is "ItemQuantity[2]" now
    await fixOf(rowOf(page, "ItemQuantity[1…2]")).listeners.click({});
    await until(() => /Couldn't fix\. Try again\./.test(headSaid(page)), "the failure");
    assert.equal(gga.ItemQuantity[2], 0.4);
    assert.ok(rowOf(page, "ItemQuantity[2]"), "the new run's row");
    await fixOf(rowOf(page, "ItemQuantity[2]")).listeners.click({});
    await until(() => !rowOf(page, "ItemQuantity[2]"), "the row to go");
    assert.deepEqual(gga.ItemQuantity, [1, 2, 1, 3]);
});

test("a problem that new ones pushed off the list isn't called fixed", async (t) => {
    t.mock.method(console, "error", () => {}); // the refused request logs
    const options = [...gga.OptionsListAccount];
    try {
        gga.OptionsListAccount[199] = NaN;
        const page = await opened();
        for (let i = 0; i < 140; i += 2) gga.OptionsListAccount[i] = NaN;
        assert.ok(!checkSave().problems.some((p) => p.path === "OptionsListAccount[199]"));
        await fixOf(rowOf(page, "OptionsListAccount[199]")).listeners.click({});
        await until(() => /Couldn't fix\. Try again\./.test(headSaid(page)), "the failure");
        assert.ok(Number.isNaN(gga.OptionsListAccount[199]));
    } finally {
        gga.OptionsListAccount = options;
    }
});

test("a fix that lands but can't clear the game's totals says so; a failed fix still clears them", async (t) => {
    t.mock.method(console, "error", () => {}); // the failed requests log
    // OptionsListAccount[670] feeds the cached total DNSM.h.CelSkl_T.
    gga.OptionsListAccount[670] = NaN;
    gga.DNSM.h.CelSkl_T = 5;
    const realWrite = game.page.writeGamePaths;
    game.page.writeGamePaths = (writes) => ({ ok: false, results: writes.map((w) => ({ path: w.path, ok: false })) });
    const page = await opened();
    await fixOf(rowOf(page, "OptionsListAccount[670]")).listeners.click({});
    await until(() => /Couldn't fix\. Try again\./.test(text(rowOf(page, "OptionsListAccount[670]"))), "the failure");
    assert.equal("CelSkl_T" in gga.DNSM.h, false);
    game.page.writeGamePaths = realWrite;

    const realDelete = game.page.deleteGamePath;
    game.page.deleteGamePath = () => ({ error: "No such path" });
    try {
        await fixOf(rowOf(page, "OptionsListAccount[670]")).listeners.click({});
        await until(() => !rowOf(page, "OptionsListAccount[670]"), "the row to go");
        assert.equal(gga.OptionsListAccount[670], 0);
        assert.equal(headSaid(page), "Fixed. Totals may be off. Refresh. Undo it in History › Backups.");
    } finally {
        game.page.deleteGamePath = realDelete;
    }
});

test("news of the check from elsewhere reads the open page again", async () => {
    const page = await opened();
    const shown = title(page);
    gga.OptionsListAccount[201] = NaN; // a new problem the page hasn't read yet
    store.app.saveBroken = !store.app.saveBroken;
    await until(() => title(page) !== shown, "the page to read again");
    assert.equal(title(page), expectedTitle());
    gga.OptionsListAccount[201] = 0;
});

test("a check the server can't make says so, and Check again reads it", async (t) => {
    t.mock.method(console, "error", () => {});
    const real = router.routes.GET.get("/api/account-check");
    router.get("/api/account-check", (req, res) => res.status(503).json({ error: "The game closed." }));
    const page = Support();
    await until(() => title(page) === "Couldn't check your save.", "the failure");
    assert.equal(rows(page).length, 0);
    router.get("/api/account-check", real);
    await byClass(page, "support-check__again")[0].listeners.click({});
    await until(() => /^Your save: /.test(title(page)), "the check");
});

test("an outpost's link to something it can't link to is found, says where, and Fix takes it off", async () => {
    const { cleanName } = await importRepo("src/ui/components/views/account/accountShared.js");
    const { writePaths } = await importRepo("src/cheats/utils/pathResolver.js");
    const links = (map, type, first, second) =>
        Object.assign([...gga.RoyalMaps[map]], { 8: first, 9: second, 10: type });
    const saved = [gga.RoyalMaps[1], gga.RoyalMaps[2]];
    const found = () => checkSave().problems.filter(({ path }) => path.startsWith("RoyalMaps"));
    try {
        // What each type may link to: nodes for a depot (0) and a savage (2), outposts for a support camp (1).
        gga.RoyalMaps[1] = links(1, 0, 3, -1);
        gga.RoyalMaps[2] = links(2, 1, 1001, 1015);
        assert.deepEqual(found(), []);
        gga.RoyalMaps[1] = links(1, 2, 4, 1015);
        gga.RoyalMaps[2] = links(2, 1, 1001, 7);
        assert.deepEqual(
            found().map(({ path, what }) => [path, what]),
            [
                ["RoyalMaps[1][9]", "links to something that isn't a node"],
                ["RoyalMaps[2][9]", "links to something that isn't an outpost"],
            ]
        );
        // A broken number is one problem, and its fix is no link: 0 would be a node.
        gga.RoyalMaps[1] = links(1, 0, Infinity, NaN);
        gga.RoyalMaps[2] = links(2, 1, 1001, -1);
        assert.deepEqual(
            found().flatMap(({ fix }) => fix.map(({ path, value }) => [path, value])),
            [
                ["gga.RoyalMaps[1][8]", -1],
                ["gga.RoyalMaps[1][9]", -1],
            ]
        );
        // A depot left on what a camp links to: the game's collecting stops there.
        gga.RoyalMaps[1] = links(1, 0, 1015, 1002);
        const page = await opened();
        const line = said(page)[rows(page).indexOf(rowOf(page, "RoyalMaps[1]"))].join(" ");
        assert.match(line, new RegExp(`The outpost on ${cleanName(globals.cList.MapDispName[1])} links to something`));
        const [{ path, fix }] = found();
        assert.equal(path, "RoyalMaps[1][8…9]");
        writePaths(fix);
        assert.deepEqual(gga.RoyalMaps[1].slice(8, 10), [-1, -1]);
        assert.deepEqual(found(), []);
    } finally {
        [gga.RoyalMaps[1], gga.RoyalMaps[2]] = saved;
    }
});

test("a half built outpost is one problem, and Fix leaves its kills and moves the units that would break it again", async () => {
    const { writePaths } = await importRepo("src/cheats/utils/pathResolver.js");
    const { cleanName } = await importRepo("src/ui/components/views/account/accountShared.js");
    const name = (map) => cleanName(globals.cList.MapDispName[map]);
    const saved = [structuredClone(gga.RoyalMaps), structuredClone(gga.RoyalG)];
    const found = () => checkSave().problems.filter(({ path }) => path.startsWith("RoyalMaps"));
    // What the game's collecting does for a unit of kind 5 and up (N.js: _customEvent_CollectAll).
    const collect = () =>
        [6, 8, 10, 12].forEach((list) =>
            gga.RoyalG[list].forEach((kind, i) => {
                const row = gga.RoyalMaps[gga.RoyalG[list + 1][i]];
                if (kind >= 5) row[kind] = Number(row[kind] ?? 0) + 1;
            })
        );
    const built = [0, 0, 0, 0, 0, 0, 0, 0, -1, -1, 0, 211111111, 0];
    try {
        // World 2 has its outpost on map 60 only, World 3 none.
        gga.RoyalMaps[51] = [38721];
        gga.RoyalMaps[52] = [7];
        gga.RoyalMaps[60] = [...built];
        gga.RoyalMaps[101] = [0];
        gga.RoyalMaps[102] = [12];
        [gga.RoyalG[8], gga.RoyalG[9]] = [
            [4, 5, 7, 6],
            [51, 51, 51, 60],
        ];
        [gga.RoyalG[10], gga.RoyalG[11]] = [[6], [101]];
        assert.deepEqual(found(), []);
        collect();
        assert.equal(gga.RoyalMaps[51].length, 8);
        // Neighbours are two problems, never a run. Nobody is based on 52.
        // A tester's row, game version 146: a press on it in the game's map took off links it never had ([8] and [9]).
        const pressed = [
            18277.777777777745,
            null,
            null,
            26226077.63,
            1733514.71,
            254611.52,
            23523.24,
            34491.62,
            -1,
            -1,
        ];
        gga.RoyalMaps[52] = [...pressed];
        const [first, second, third, ...rest] = found();
        assert.equal(rest.length, 0);
        assert.deepEqual(
            [first, second, third].map(({ path, what, count }) => [path, what, count]),
            [51, 52, 101].map((map) => [`RoyalMaps[${map}]`, "is half built", 1])
        );
        assert.deepEqual(second.fix, [
            { path: "gga.RoyalMaps[52]", value: [18277.777777777745], expect: pressed, together: true },
        ]);
        // No outpost in World 3 to move its unit to: nothing to press yet, and it says what's first.
        assert.deepEqual([third.fix, third.limit], [undefined, "Build another outpost in World 3 first"]);
        const page = await opened();
        const lineOf = (map) => said(page)[rows(page).indexOf(rowOf(page, `RoyalMaps[${map}]`))];
        assert.deepEqual(lineOf(51).slice(0, 2), [
            `The outpost on ${name(51)} is half built`,
            "Fix keeps its kills and moves its units",
        ]);
        assert.equal(lineOf(52)[1], "Fix keeps its kills");
        assert.equal(fixOf(rowOf(page, "RoyalMaps[101]")), undefined);

        // A row the game wrote since the check: neither the row nor its units are written.
        gga.RoyalMaps[51][5]++;
        assert.equal(writePaths(first.fix).ok, false);
        assert.deepEqual([gga.RoyalMaps[51].length, gga.RoyalG[9]], [8, [51, 51, 51, 60]]);

        await fixOf(rowOf(page, "RoyalMaps[51]")).listeners.click({});
        await until(() => !rowOf(page, "RoyalMaps[51]"), "the row to go");
        assert.match(headSaid(page), /^Fixed\./);
        assert.deepEqual([...gga.RoyalMaps[51]], [38721]);
        // The militia only clears mobs, so it stays; no unit is gone.
        assert.deepEqual(
            [gga.RoyalG[8], gga.RoyalG[9]],
            [
                [4, 5, 7, 6],
                [51, 60, 60, 60],
            ]
        );
        const outpost = [...gga.RoyalMaps[60]];
        collect();
        assert.deepEqual([...gga.RoyalMaps[51]], [38721]);
        assert.equal(gga.RoyalMaps[60].length, 13);
        assert.notDeepEqual(gga.RoyalMaps[60], outpost);
        // Built, all of it: a value that is missing there is reported, never cleared away.
        gga.RoyalMaps[60][3] = null;
        gga.RoyalMaps[2] = built.slice(0, 12);
        // Without the newest value and one more lost: still an outpost, with its levels.
        gga.RoyalMaps[52] = [3, 2, 1, null, 20, 30, 40, 50, -1, -1, 0, 211111111];
        assert.deepEqual(
            found().map(({ path, what, fix }) => [path, what, fix]),
            [
                ["RoyalMaps[52][3]", "is empty", undefined],
                ["RoyalMaps[60][3]", "is empty", undefined],
                ["RoyalMaps[101]", "is half built", undefined],
            ]
        );
    } finally {
        [gga.RoyalMaps, gga.RoyalG] = saved;
    }
});

test("an outpost that stops half built is one problem from its first value on, on the page and in the report", async () => {
    const saved = [structuredClone(gga.RoyalMaps), structuredClone(gga.RoyalG)];
    const heading = async () => {
        let report;
        await router.routes.GET.get("/api/support-report")({}, { json: (value) => (report = value.text) });
        return { n: Number(/Problems in the save[^\d\n]*(\d+)/.exec(report)[1]), report };
    };
    try {
        gga.RoyalMaps[60] = [0, 0, 0, 0, 0, 0, 0, 0, -1, -1, 0, 211111111, 0];
        const before = { problems: checkSave().problems.length, n: (await heading()).n };
        // The first unit's EXP ([5]) with [1] to [4] still empty, and a later stage with [3] to [7] filled.
        const stages = { 101: [0, null, null, null, null, 17.3], 151: [0, null, null, 5, 5, 5, 5, 5] };
        const fixes = Object.entries(stages).map(([map, row]) => {
            gga.RoyalMaps[map] = row;
            const problem = checkSave().problems.find(({ path }) => path === `RoyalMaps[${map}]`);
            return [problem.what, problem.count, problem.fix[0].value];
        });
        assert.deepEqual(fixes, [
            ["is half built", 1, [0]],
            ["is half built", 1, [0]],
        ]);
        assert.equal(checkSave().problems.length, before.problems + 2);
        const { n, report } = await heading();
        assert.equal(n, before.n + 2);
        assert.match(report, /^! RoyalMaps\[101\] is half built/m);
    } finally {
        [gga.RoyalMaps, gga.RoyalG] = saved;
    }
});

test("a map with nothing saved gets the game's row back: no kills where an outpost can be, empty elsewhere", async () => {
    const { writePaths } = await importRepo("src/cheats/utils/pathResolver.js");
    const saved = gga.RoyalMaps;
    const units = structuredClone(gga.RoyalG);
    const found = () => checkSave().problems.filter(({ path }) => path.startsWith("RoyalMaps"));
    try {
        gga.RoyalMaps = Array.from(saved);
        gga.RoyalMaps[50] = undefined;
        gga.RoyalMaps[51] = null;
        delete gga.RoyalMaps[53];
        const problems = found();
        assert.deepEqual(
            problems.map(({ path, what, fix }) => [path, what, fix[0].value]),
            [
                ["RoyalMaps[50]", "has nothing saved", []],
                ["RoyalMaps[51]", "has nothing saved", [0]],
                ["RoyalMaps[53]", "has nothing saved", []],
            ]
        );
        assert.equal(writePaths(problems.flatMap(({ fix }) => fix)).ok, true);
        assert.deepEqual([gga.RoyalMaps[50], gga.RoyalMaps[51], gga.RoyalMaps[53]], [[], [0], []]);
        assert.deepEqual(found(), []);

        // A unit based there would leave it half built on the next collecting: it moves too. With nowhere to go the row
        // still comes back, as the game can't start play without it.
        gga.RoyalMaps[51] = null;
        [gga.RoyalG[8], gga.RoyalG[9]] = [
            [4, 5],
            [51, 51],
        ];
        const [based] = found();
        assert.equal(based.limit, "Fix moves its units");
        assert.equal(writePaths(based.fix).ok, true);
        assert.deepEqual([[...gga.RoyalMaps[51]], [...gga.RoyalG[9]]], [[0], [51, 52]]);
        gga.RoyalMaps[101] = null;
        gga.RoyalMaps[102] = [];
        [gga.RoyalG[10], gga.RoyalG[11]] = [[5], [101]];
        assert.deepEqual(
            found().map(({ fix }) => fix.length),
            [1]
        );
    } finally {
        [gga.RoyalMaps, gga.RoyalG] = [saved, units];
    }
});

/** The save as it is when a run of checks starts, with the game's files short of `missing`; everything goes back after. */
const withoutPictures = async (missing, run) => {
    const { monsterDefs, gameContext } = globals;
    const files = gameContext["lime.utils.Assets"];
    const names = [
        "ChestOrder",
        "ChestQuantity",
        "ChestMap",
        "OptionsList",
        "OptionsListAccount",
        "AFKtarget",
        "CharacterClass",
        "AttackLoadout",
        "FamilyValuesMap",
        "GetPlayersUsernames",
        "PlayerDATABASE",
        "CustomMaps",
    ];
    const saved = Object.fromEntries(names.map((name) => [name, gga[name]]));
    const { exists } = files;
    const monsters = { ...monsterDefs };
    files.exists = (file) => !missing.test(/^assets\/data\/(.*)\.png$/.exec(file)[1]);
    monsterDefs.mushG = { h: { AFKtype: "FIGHTING", MonsterFace: 2 } };
    monsterDefs.EfauntArm = { h: { AFKtype: "FIGHTING", MonsterFace: 0 } };
    monsterDefs.w7a12 = { h: { AFKtype: "FIGHTING", MonsterFace: 0 } };
    Object.assign(gga, {
        ChestOrder: Array(72).fill("Copper"),
        ChestQuantity: Array(72).fill(5),
        ChestMap: Array.from({ length: 72 }, () => ({ h: {} })),
        OptionsList: Array(20).fill(0),
        OptionsListAccount: [...gga.OptionsListAccount],
        AttackLoadout: [
            [1, 2, 3, 4, "Null", "Null"],
            [1, "Null", "Null", "Null", "Null", "Null"],
        ],
        FamilyValuesMap: { h: { MinigameHiscores: [120], WorldSelected: 381 } },
        GetPlayersUsernames: ["Bobby", "Al_ice"],
        PlayerDATABASE: { h: { Bobby: { h: {} }, Al_ice: { h: { AFKtarget: "mushG", CharacterClass: 34 } } } },
        CustomMaps: { ...gga.CustomMaps, h: { ...gga.CustomMaps.h, AFKicons: { h: { FIGHTING: "AFKfight" } } } },
    });
    // The healthy account's own values: no language, no storage button pressed, no server picked.
    Object.assign(gga.OptionsListAccount, { 1: 0, 18: 0, 61: 0, 153: 0 });
    const others = new Set(checkSave().problems.map((p) => p.path));
    const found = () => checkSave().problems.filter((p) => !others.has(p.path));
    try {
        assert.ok(
            [...others].every((path) => !/^(Chest|OptionsList|AFK|Attack|Family|Player)/.test(path)),
            [...others].join()
        );
        await run(found);
    } finally {
        Object.assign(gga, saved);
        files.exists = exists;
        for (const name of Object.keys(monsterDefs)) delete monsterDefs[name];
        Object.assign(monsterDefs, monsters);
    }
};
const write = async (fix) => (await importRepo("src/cheats/utils/pathResolver.js")).writePaths(fix);

test("an item that can't be drawn is found in every storage tab, and Fix empties its slot, all or nothing", async () => {
    await withoutPictures(/^(Nope|Dust0)$/, async (found) => {
        const { itemDefs } = globals;
        const dust = itemDefs.Dust0;
        itemDefs.Dust0 = { h: { displayName: "Stardust" } };
        try {
            gga.ChestOrder[52] = "Nope"; // tab 3, slot 5; tab 1 is the open one
            gga.ChestQuantity[52] = 7;
            gga.ChestMap[52] = { h: { Defence: 3 } };
            gga.ChestOrder[0] = "Dust0";
            const [stored, nope, ...rest] = found();
            assert.equal(rest.length, 0);
            assert.deepEqual(
                [stored.path, stored.what, stored.place],
                ["ChestOrder[0]", "holds an item without a picture", { kind: "chest", n: 1, name: "Stardust" }]
            );
            assert.deepEqual(
                [nope.path, nope.what, nope.limit, nope.place],
                [
                    "ChestOrder[52]",
                    "holds an item that doesn't exist",
                    "Makes the game's windows disappear. Fix empties the slot",
                    { kind: "chest", n: 53, name: undefined },
                ]
            );
            // The player took it out meanwhile: nothing of the slot is written.
            gga.ChestQuantity[52] = 8;
            assert.equal((await write(nope.fix)).ok, false);
            assert.deepEqual([gga.ChestOrder[52], gga.ChestQuantity[52]], ["Nope", 8]);
            gga.ChestQuantity[52] = 7;
            assert.equal((await write(nope.fix)).ok, true);
            assert.deepEqual([gga.ChestOrder[52], gga.ChestQuantity[52]], ["Blank", 0]);
            assert.deepEqual({ ...gga.ChestMap[52].h }, {});
            // An amount that is broken too doesn't keep the item in.
            gga.ChestQuantity[0] = NaN;
            const [both] = found();
            assert.equal((await write(JSON.parse(JSON.stringify(both.fix)))).ok, true);
            assert.deepEqual(found(), []);
            // Neighbours are one problem, up to the end of their tab.
            gga.ChestOrder.fill("Nope", 22, 26);
            assert.deepEqual(
                found().map(({ path, count, fix }) => [path, count, fix.length]),
                [
                    ["ChestOrder[22…23]", 2, 4],
                    ["ChestOrder[24…25]", 2, 4],
                ]
            );
        } finally {
            if (dust) itemDefs.Dust0 = dust;
            else delete itemDefs.Dust0;
        }
    });
});

test("another character's AFK target or class that doesn't exist is found; the target's Fix goes to the cloud save", async () => {
    await withoutPictures(/^(EfauntArm_x1|ClassIcons99)$/, async (found) => {
        const { saveOtherCharacters } = await importRepo("src/cheats/core/otherCharacters.js");
        const { FirebaseStorage } = globals.gameContext;
        const other = gga.PlayerDATABASE.h.Al_ice.h;
        // The game puts its own value where none is saved.
        for (const fine of ["Nothing", "_", null, undefined, "mushG", "w7a12"]) {
            other.AFKtarget = fine;
            assert.deepEqual(found(), [], String(fine));
        }
        const sent = [];
        FirebaseStorage.addSaveEntryString = (key, value) => sent.push([key, value]);
        try {
            for (const broken of ["", "null", "Nope", "EfauntArm"]) {
                other.AFKtarget = broken;
                const [{ path, what, fix, switchTo }, ...rest] = found();
                assert.deepEqual(
                    [path, what, fix[0].value, switchTo, rest.length],
                    ["PlayerDATABASE.h.Al_ice.h.AFKtarget", "is no monster", "mushG", undefined, 0],
                    broken
                );
                assert.equal((await write(fix)).ok, true);
                assert.deepEqual(found(), []);
            }
            saveOtherCharacters();
            assert.deepEqual(sent, [["AFKtarget_1", "mushG"]]);
        } finally {
            delete FirebaseStorage.addSaveEntryString;
        }
        other.CharacterClass = 99;
        assert.deepEqual(
            found().map(({ path, fix }) => [path, fix]),
            [["PlayerDATABASE.h.Al_ice.h.CharacterClass", undefined]]
        );
        // One that isn't saved at all: only on the open Players page, and nothing to put there.
        delete gga.PlayerDATABASE.h.Al_ice;
        assert.deepEqual(
            found().map(({ path, what, fix, place }) => [path, what, fix, place.name]),
            [["GetPlayersUsernames[1]", "has nothing saved", undefined, "Al_ice"]]
        );
        gga.OptionsList[14] = 1;
        assert.deepEqual(found(), []);
        // The report never says whose it is.
        gga.PlayerDATABASE.h.Al_ice = { h: { AFKtarget: "Nope" } };
        let report;
        await router.routes.GET.get("/api/support-report")({}, { json: (value) => (report = value.text) });
        assert.match(report, /! PlayerDATABASE\.h\.Character 2\.h\.AFKtarget is no monster/);
        assert.doesNotMatch(report, /Al_ice/);
    });
});

test("the values that end the start of the game's windows are found one by one, with a fix that is sure", async () => {
    const missing =
        /^(ClassIcons99|UISkillIconnull|UISkillIcon9999|[.e+n-]_s|menuservertab(0|-8|32)|uiqT[e-z]1|ChestB(0|5|12))$/;
    const family = "FamilyValuesMap.h.";
    await withoutPictures(missing, async (found) => {
        const cases = [
            [() => (gga.OptionsList[3] = 40), "OptionsList[3]", 0],
            [() => (gga.OptionsList[3] = -1), "OptionsList[3]", 0],
            [() => (gga.OptionsList[14] = -1), "OptionsList[14]", 0],
            [() => (gga.OptionsList[1] = 99), "OptionsList[1]", 0],
            [() => (gga.AttackLoadout[0] = []), "OptionsList[1]", undefined],
            [() => (gga.AFKtarget = "null"), "AFKtarget", "Nothing"],
            [() => (gga.CharacterClass = 99), "CharacterClass", undefined],
            [() => (gga.FamilyValuesMap.h.MinigameHiscores[0] = 1.5), `${family}MinigameHiscores[0]`, 1],
            [() => (gga.FamilyValuesMap.h.MinigameHiscores[0] = 1e25), `${family}MinigameHiscores[0]`, 0],
            [() => (gga.FamilyValuesMap.h.MinigameHiscores[0] = -3), `${family}MinigameHiscores[0]`, 0],
            [() => (gga.FamilyValuesMap.h.WorldSelected = 481), `${family}WorldSelected`, 1],
            [() => (gga.OptionsListAccount[153] = 9), "OptionsListAccount[153]", 0],
            [() => (gga.OptionsListAccount[1] = 4), "OptionsListAccount[1]", 0],
            [() => (gga.OptionsListAccount[18] = -1), "OptionsListAccount[18]", 0],
        ];
        const healthy = structuredClone({
            OptionsList: gga.OptionsList,
            AttackLoadout: gga.AttackLoadout,
            FamilyValuesMap: gga.FamilyValuesMap,
            OptionsListAccount: gga.OptionsListAccount,
        });
        const reset = () =>
            Object.assign(gga, structuredClone(healthy), { AFKtarget: "Nothing", CharacterClass: undefined });
        for (const [breakIt, path, value] of cases) {
            reset();
            breakIt();
            const problems = found();
            assert.deepEqual(
                problems.map((p) => [p.path, p.fix?.[0].value]),
                [[path, value]],
                breakIt.toString()
            );
            assert.match(problems[0].limit, /^Makes the game's windows disappear/);
            // Not while no character is in play: these aren't there yet.
            globals.bEngine.scene.name = "PlayerSelect";
            assert.deepEqual(found(), [], path);
            globals.bEngine.scene.name = "";
            if (value === undefined) continue;
            assert.equal((await write(problems[0].fix)).ok, true, path);
            assert.deepEqual(found(), [], path);
        }
        reset();
        // What a healthy account has.
        for (const fine of [
            () => (gga.OptionsList[3] = 2),
            () => (gga.OptionsList[1] = 1),
            () => (gga.OptionsList[14] = 5),
            () => (gga.FamilyValuesMap.h.WorldSelected = 479),
            () => (gga.OptionsListAccount[153] = 6),
            () => (gga.OptionsListAccount[1] = 1),
            () => (gga.OptionsListAccount[18] = 1),
        ]) {
            fine();
            assert.deepEqual(found(), [], fine.toString());
        }
        // The server picked for the next start is as broken: both go.
        gga.FamilyValuesMap.h.WorldSelected = 481;
        gga.OptionsListAccount[61] = 482;
        assert.equal((await write(found()[0].fix)).ok, true);
        assert.deepEqual([gga.FamilyValuesMap.h.WorldSelected, gga.OptionsListAccount[61]], [1, 0]);
    });
});

test("a clean save says no problems; the shadowban alone is a quiet line and leaves the sidebar unmarked", async () => {
    const saved = { ...structuredClone(BROKEN), ItemQuantity: [...gga.ItemQuantity] };
    gga.ItemQuantity = [1, 2, 3, 4];
    gga.FarmPlot = gga.FarmPlot.slice(0, 36);
    gga.PlayerDATABASE.h.Al_ice.h.ItemQuantity = [1, 1];
    // The fake game's own two NaNs (Research), so nothing is left.
    const research = [gga.Research[8][29], gga.Research[17][37]];
    gga.Research[8][29] = gga.Research[17][37] = 0;
    // The game keeps 4 liquids: empty places after them are no problem, an empty one among them is.
    const liquids = gga.CauldronInfo[6];
    const emptyLiquids = (list) => {
        gga.CauldronInfo[6] = list;
        return checkSave().problems.map(({ path, what }) => `${path} ${what}`);
    };
    assert.deepEqual(emptyLiquids([5, 6, null, 8, null, null, null]), ["CauldronInfo[6][2] is empty"]);
    assert.deepEqual(emptyLiquids([5, 6, 7, null, null, null, null]), ["CauldronInfo[6][3] is empty"]);
    assert.deepEqual(emptyLiquids([5, 6, 7, NaN, null]), ["CauldronInfo[6][3] is NaN"]);
    assert.deepEqual(emptyLiquids([5, 6, 7, 8, null, undefined, null]), []);
    assert.equal(checkSave().total, 0, JSON.stringify(checkSave().problems));
    const page = await opened();
    assert.equal(title(page), "Your save: no problems");
    assert.equal(rows(page).length, 0);
    assert.equal(marks.at(-1), false);

    state.cheatConfig.unban = false;
    gga.OptionsListAccount[26] = 8;
    try {
        const banned = await opened();
        assert.equal(title(banned), "Your save: no problems");
        assert.equal(rows(banned).length, 1);
        assert.equal(text(rows(banned)[0]), "Shadowban is on");
        assert.ok(classOf(rows(banned)[0]).includes("support-problem--quiet"));
        assert.equal(marks.at(-1), false, "a shadowban alone doesn't mark the sidebar");
    } finally {
        state.cheatConfig.unban = true;
        gga.OptionsListAccount[26] = 0;
        Object.assign(gga, { FarmPlot: saved.FarmPlot, ItemQuantity: saved.ItemQuantity });
        gga.PlayerDATABASE.h.Al_ice.h.ItemQuantity = [1, NaN];
        [gga.Research[8][29], gga.Research[17][37]] = research;
        gga.CauldronInfo[6] = liquids;
    }
});

test("the check runs by itself until a character is in play, then stops", async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const { setupSupportRoutes } = require("../src/modules/server/routes/support");
    let inPlay = false;
    let asked = 0;
    const gameBridge = {
        callHelper: async () => {
            asked++;
            return { value: { character: "", players: [], guild: null, problems: [], total: 3, inPlay } };
        },
    };
    marks.length = 0;
    const routes = setupSupportRoutes({ get() {}, post() {} }, gameBridge, { injectorConfig: {} }, []);
    t.after(routes.stop);
    const tick = async () => {
        t.mock.timers.tick(10000);
        await new Promise((resolve) => setImmediate(resolve));
    };
    await tick();
    assert.equal(asked, 1);
    inPlay = true;
    await tick();
    assert.deepEqual([asked, marks.at(-1)], [2, true]);
    await tick();
    assert.equal(asked, 2, "no more checks once one ran in play");
});

test("the sidebar says nothing about a broken save: Home and Support do", async () => {
    globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
    globalThis.document.addEventListener ??= () => {};
    const { Sidebar } = await importRepo("src/ui/components/Sidebar.js");
    store.app.saveBroken = false;
    const sidebar = Sidebar();
    const [status] = byClass(sidebar, "system-status-main");
    await until(() => text(status) === "Not connected to the game", "the status line");
    store.app.saveBroken = true;
    store.app.heartbeat = true;
    await until(() => text(status) === "", "nothing to say, connected with a broken save");
    assert.doesNotMatch(text(sidebar), /your save/i);
    store.app.saveBroken = false;
    store.app.heartbeat = false;
});

test("list nans finds Infinity too, and drop refuses Bits", async (t) => {
    t.mock.method(console, "error", () => {}); // the refused drop logs
    const { runCheat } = await importRepo("src/cheats/core/registration.js");
    gga.OptionsListAccount[199] = Infinity;
    const listed = runCheat("list nans", {});
    assert.match(listed.message, /OptionsListAccount\[199\] \(Infinity\)/);
    assert.match(listed.message, /\nResearch\[8\]\[29\]\n/, "a NaN, as before");
    gga.OptionsListAccount[199] = 0;
    assert.deepEqual(runCheat("drop Bits 5", {}), {
        ok: false,
        message: "Bits can't be dropped. They only exist in the menu.",
    });
});

test("drop refuses what lies in the bag without a picture, and keeps what turns into something at pick-up", async (t) => {
    t.mock.method(console, "error", () => {}); // the refused drops log
    const { runCheat } = await importRepo("src/cheats/core/registration.js");
    const { canDrop } = await importRepo("src/cheats/helpers/dropOnChar.js");
    const { itemDefs } = globals;
    // Kinds as in the game (version 146): what each does when picked up, seen on a real account.
    const types = {
        W6item1: "SAIL_TREASURE",
        EXP: "FISTICUFF",
        COIN: "FISTICUFF",
        MotherlodeTREE: "CURRENCY",
        Dust0: "DUNGEON_EVAPORATE",
        DungWeaponBow1: "SPEAR",
        CopperTest: "ORE",
    };
    await withoutPictures(/^(W6item1|EXP|COIN|MotherlodeTREE|Dust0|DungWeaponBow1)$/, async () => {
        for (const [item, Type] of Object.entries(types)) itemDefs[item] = { h: { displayName: item, Type } };
        try {
            assert.deepEqual(
                Object.keys(types).filter((item) => !canDrop(item)),
                ["W6item1", "EXP"]
            );
            for (const item of ["W6item1", "EXP", "Nope"])
                assert.deepEqual(runCheat(`drop ${item} 5`, {}), { ok: false, message: `No item found for '${item}'` });
        } finally {
            for (const item of Object.keys(types)) delete itemDefs[item];
        }
    });
});

test("drop and bulk refuse an amount the game can't use, and read 1,000 as 1000", async (t) => {
    t.mock.method(console, "error", () => {}); // the refused drops log
    const { runCheat } = await importRepo("src/cheats/core/registration.js");
    const { dropAmount } = await importRepo("src/cheats/helpers/dropOnChar.js");
    const refused = { ok: false, message: "Give a whole number, 1 or more, e.g. drop Copper 100" };
    for (const amount of ["abc", "NaN", "Infinity", "0", "-5", "1.5", "1,00", "1,0000", ",100", "10x"]) {
        assert.deepEqual(runCheat(`drop Copper ${amount}`, {}), refused, amount);
        assert.deepEqual(runCheat(`bulk Potion ${amount}`, {}), refused, amount);
    }
    const read = [undefined, "", "5", "1,000", "12,345,678", "1e6"].map((amount) => dropAmount(amount));
    assert.deepEqual(read, [1, 1, 5, 1000, 12345678, 1e6]);
    // A recipe's number is its place in the tab: the first is 0.
    assert.equal(dropAmount("0", "SmithingRecipes7"), 0);
    assert.throws(() => dropAmount("-1", "SmithingRecipes7"), /0 or more/);
});

const magnifierPath = "Research[5][320…2559]";
const researchProblems = () => checkSave().problems.filter((p) => p.path.startsWith("Research"));
const extraMagnifiers = (t, count) => {
    const research = gga.Research;
    t.after(() => (gga.Research = research));
    const kept = Array.from({ length: 80 }, (_, i) => [700 + i, 301, i - 1, i % 3]).flat();
    const row = kept.slice();
    for (let i = 80; i < 640; i++) row[4 * i + 3] = 2;
    gga.Research = Array.from({ length: 8 }, () => []);
    // Saving and reloading turns the three gaps per extra magnifier into nulls.
    gga.Research[5] = count === 80 ? JSON.parse(JSON.stringify(row)) : row;
    gga.Research[7] = [0, 0, 0, 0, 0, 0, 0, count];
    return { kept, row };
};

for (const count of [640, 80]) {
    test(`Research previews, backs up and restores the magnifier repair with the count at ${count}`, async (t) => {
        const { kept, row } = extraMagnifiers(t, count);
        assert.deepEqual(
            researchProblems().map((p) => [p.path, p.count]),
            [[magnifierPath, 1]]
        );
        const page = await opened();
        const problem = rowOf(page, magnifierPath);
        assert.match(text(problem), /Research has 560 incomplete magnifiers/);
        if (count === 80) {
            assert.match(text(problem), /backs up.*keeps the count at 80/);
            assert.doesNotMatch(text(problem), /reset|640 to 80/i);
        } else assert.match(text(problem), /backs up.*640 to 80/);
        assert.equal(gga.Research[5].length, 2560);
        assert.equal(gga.Research[7][7], count);
        const previous = new Set((await listCopies(dir)).map((copy) => copy.id));
        await fixOf(problem).listeners.click({});
        await until(() => !rowOf(page, magnifierPath), "the repaired magnifiers");
        assert.deepEqual([...gga.Research[5]], kept);
        assert.equal(gga.Research[7][7], 80);
        assert.deepEqual(researchProblems(), []);
        const copy = (await listCopies(dir)).find((entry) => entry.label?.kind === "fix" && !previous.has(entry.id));
        assert.ok(copy);
        assert.equal((await restoreSaveCopy(copy.id, ["Research"])).ok, true);
        assert.equal(gga.Research[7][7], count);
        assert.equal(JSON.stringify(gga.Research[5]), JSON.stringify(row));
        assert.equal(researchProblems()[0].path, magnifierPath);
    });

    test(`Research refuses other damage and mismatched magnifier counts starting at ${count}`, (t) => {
        extraMagnifiers(t, count);
        for (const [part, i, value] of [
            [5, 320, 0],
            [5, 321, 1],
            [5, 322, -1],
            [5, 323, 3],
            [5, 0, null],
            [5, 318, 80],
            [7, 7, 79],
            [7, 7, 81],
            [7, 7, 639],
            [7, 7, "80"],
        ]) {
            const old = gga.Research[part][i];
            gga.Research[part][i] = value;
            const problems = researchProblems();
            assert.ok(problems.some((p) => p.what === "is empty"));
            assert.ok(!problems.some((p) => p.path === magnifierPath));
            gga.Research[part][i] = old;
        }
    });
}

test("Research won't reset a count that was already 80 at preview, or trim a changed row", async (t) => {
    t.mock.method(console, "error", () => {});
    extraMagnifiers(t, 80);
    const page = await opened();
    const copies = await listCopies(dir);
    for (const [part, i, value] of [
        [7, 7, 640],
        [5, 323, 1],
    ]) {
        gga.Research[part][i] = value;
        const changed = structuredClone(gga.Research);
        await fixOf(rowOf(page, magnifierPath)).listeners.click({});
        await until(
            () => /Research changed\. Check the new preview\./.test(text(rowOf(page, magnifierPath))),
            "a new preview"
        );
        assert.match(text(rowOf(page, magnifierPath)), /resets the count from 640 to 80/);
        assert.deepEqual(gga.Research, changed);
    }
    assert.deepEqual(await listCopies(dir), copies);
});

test("Research leaves all magnifier slots in place if the backup fails", async (t) => {
    t.mock.method(console, "error", () => {});
    extraMagnifiers(t, 80);
    const page = await opened();
    const original = structuredClone(gga.Research);
    const write = fs.promises.writeFile;
    const disk = t.mock.method(fs.promises, "writeFile", async (file, ...args) => {
        if (path.dirname(file) === dir) throw new Error("the disk is full");
        return write(file, ...args);
    });
    await fixOf(rowOf(page, magnifierPath)).listeners.click({});
    await until(() => /Couldn't fix/.test(text(rowOf(page, magnifierPath))), "the backup failure");
    assert.ok(disk.mock.calls.some(({ arguments: [file] }) => path.dirname(file) === dir));
    assert.deepEqual(gga.Research, original);
});

test("Research checks the count again after the backup, even when it was already 80", async (t) => {
    t.mock.method(console, "error", () => {});
    extraMagnifiers(t, 80);
    const page = await opened();
    const original = structuredClone(gga.Research[5]);
    const write = game.page.writeGamePaths;
    t.mock.method(game.page, "writeGamePaths", (...args) => {
        gga.Research[7][7] = 81;
        return write(...args);
    });
    await fixOf(rowOf(page, magnifierPath)).listeners.click({});
    await until(() => /Couldn't fix/.test(headSaid(page)), "the count changed during the backup");
    assert.deepEqual(gga.Research[5], original);
    assert.equal(gga.Research[7][7], 81);
});
