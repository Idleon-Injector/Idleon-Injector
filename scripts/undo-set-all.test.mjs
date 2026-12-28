// Undo after a Set all, on the real pages: it brings every value back also when the game had nothing there before (a
// monster without a record, a crop never grown) and when the game itself moved it on (a charge, a level's EXP). A value
// that is another thing now, or saved again since, still refuses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
globalThis.document.body = globalThis.document.createElement("body");
globalThis.document.body.appendChild = (child) => globalThis.document.body.append(child);
const gga = game.gga;
const { fetchChanges } = await importRepo("src/ui/services/api.js");
const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
const { writeManyVerified, writeVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
const { withAction } = await importRepo("src/ui/services/changeLog.js");

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && label.test(text(node).trim()));
const click = (node) => node.listeners.click({ preventDefault() {}, currentTarget: node });

const newest = async () => (await fetchChanges()).actions[0];
const copy = (value) => JSON.parse(JSON.stringify(value));

/** Set all to `value` on the page (its question answered yes); resolves to the action it logged. */
const setAll = async (file, value, tab = null) => {
    const last = (await newest())?.id;
    const root = (await importRepo(file)).default.component();
    let tool;
    if (tab) {
        await until(() => button(root, tab), "the tab");
        click(button(root, tab));
    }
    await until(() => {
        tool = byClass(root, "account-setall-row").find((row) => button(row, /^Set all$/));
        return tool && !button(tool, /^Set all$/).disabled && byClass(root, "press-tile").length > 3;
    }, `${file} to load`);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const field = elements(tool).find((node) => node.nodeName === "input");
    field.value = String(value);
    field.listeners.input({ target: field });
    click(button(tool, /^Set all$/));
    await new Promise((resolve) => setTimeout(resolve, 50));
    const yes = button(root, /^(Lower|Set) (it|them)$/);
    if (yes) click(yes);
    let action;
    await until(async () => {
        action = await newest();
        return action && action.id !== last && action.entries.every((entry) => !entry.waiting);
    }, "Set all to land");
    return action;
};

test("Killroy: monsters without a record lose it again", async () => {
    const best = gga.KRbest.h;
    delete best.mob3;
    delete best.mob5;
    const before = copy(best);
    const { id } = await setAll("src/ui/pages/world-2/killroy/killroy.js", 9000);
    assert.equal(best.mob3, 9000);
    await undoAction(id);
    assert.deepEqual(copy(best), before);
});

test("Crop Depot: a crop never grown has no entry again, as the game counts them", async () => {
    const crops = gga.FarmCrop.h;
    for (const crop of [2, 7, 30]) delete crops[crop];
    const before = copy(crops);
    const { id } = await setAll("src/ui/pages/world-6/farming/farming.js", 5e8, /^Crop Depot/);
    assert.equal(crops[7], 5e8);
    await undoAction(id);
    assert.deepEqual(copy(crops), before);
});

test("Player levels: the EXP runs on, and all of it goes back", async () => {
    const held = () => copy([gga.Lv0, gga.Exp0, gga.ExpReq0]);
    const before = held();
    const { id } = await setAll("src/ui/pages/account/player/1-levels.js", 300);
    gga.Exp0[2] += 5000;
    gga.ExpReq0[2] += 7;
    await undoAction(id);
    assert.deepEqual(held(), before);
});

test("Player levels: a skill lowered and levelled up by the game since goes back with its EXP", async () => {
    const held = () => copy([gga.Lv0, gga.Exp0, gga.ExpReq0]);
    const before = held();
    const { id } = await setAll("src/ui/pages/account/player/1-levels.js", 2);
    gga.Lv0[2]++;
    gga.Exp0[2] = 3;
    gga.ExpReq0[2] += 50;
    await undoAction(id);
    assert.deepEqual(held(), before);
});

test("Observations: the game levels them up again from their EXP, and both go back", async () => {
    const levels = gga.Research[4];
    const exp = gga.Research[3];
    levels.forEach((_, i) => (levels[i] = i % 3 ? 5 : 0));
    exp.forEach((_, i) => (exp[i] = 100 + i));
    const before = copy([levels, exp]);
    const { id, entries } = await setAll("src/ui/pages/world-7/research/observations.js", 0);
    assert.equal(levels[1], 0);
    assert.deepEqual(copy(exp), before[1], "the EXP stays as it is");
    // A tick of the game: EXP comes in and one goes up.
    exp.forEach((_, i) => entries.some(({ path }) => path === `Research[3][${i}]`) && (exp[i] += 3));
    exp[1] = 1;
    levels[1]++;
    await undoAction(id);
    assert.deepEqual(copy([levels, exp]), before);
});

test("Worship: a charge that filled up since goes back", async () => {
    const saved = (name) => gga.PlayerDATABASE.h[name].h.PlayerStuff[0];
    const others = gga.GetPlayersUsernames.filter((name) => name !== gga.UserInfo[0]);
    const before = [gga.PlayerStuff[0], ...others.map(saved)];
    const { id } = await setAll("src/ui/pages/world-3/worship/worship.js", 777);
    assert.equal(gga.PlayerStuff[0], 777);
    gga.PlayerStuff[0] += 1.5;
    await undoAction(id);
    assert.deepEqual([gga.PlayerStuff[0], ...others.map(saved)], before);
});

test("Traps: Finish all goes back though the time runs on, and not over another trap", async () => {
    const [player] = gga.GetPlayersUsernames;
    const saved = gga.PlayerDATABASE.h[player].h.PldTraps;
    const before = copy(gga.PlacedTraps);
    const finish = async () => {
        const last = (await newest())?.id;
        const root = (await importRepo("src/ui/pages/world-3/traps/traps.js")).default.component();
        await until(() => button(root, /^Finish all$/) && byClass(root, "press-tile").length > 3, "the traps");
        await new Promise((resolve) => setTimeout(resolve, 50));
        await click(button(root, /^Finish all$/));
        const action = await newest();
        assert.notEqual(action.id, last);
        return action.id;
    };
    let id = await finish();
    // The game's second, on the traps it finished.
    for (const { path } of (await newest()).entries)
        (path.startsWith("PlacedTraps") ? gga.PlacedTraps : saved)[Number(path.match(/\[(\d+)\]\[2\]$/)[1])][2]++;
    await undoAction(id);
    // The live traps: the saved copy of the character in play is the game's to write again.
    assert.deepEqual(copy(gga.PlacedTraps), before);

    id = await finish();
    const { entries } = await newest();
    const [, at] = entries[0].path.match(/^PlacedTraps\[(\d+)\]/);
    gga.PlacedTraps[at] = [...gga.PlacedTraps[at]];
    gga.PlacedTraps[at][2] = 4;
    gga.PlacedTraps[at][3] = "Critter9";
    await assert.rejects(undoAction(id), /changed since/);
    assert.equal(gga.PlacedTraps[at][2], 4);

    // Another character comes into play: the traps are in the saved copy then, and so is what must still stand there.
    gga.PlacedTraps = copy(before);
    saved.splice(0, saved.length, ...copy(before));
    id = await finish();
    const [, other] = gga.GetPlayersUsernames;
    const live = gga.PlacedTraps;
    saved.splice(0, saved.length, ...copy(live));
    gga.PlacedTraps = copy(gga.PlayerDATABASE.h[other].h.PldTraps);
    gga.UserInfo[0] = other;
    try {
        await undoAction(id);
    } finally {
        gga.UserInfo[0] = player;
        gga.PlacedTraps = live;
    }
    assert.deepEqual(copy(saved), before);
});

test("a bulk action's amount that runs on goes back unasked, one saved alone asks first", async () => {
    const saves = ["RoyalG[1][0]", "RoyalG[1][1]"].map((path) => ({ path, value: 5000 }));
    const before = copy(gga.RoyalG[1]);
    await withAction({ label: "all" }, () => writeManyVerified(saves));
    gga.RoyalG[1][0] += 12.5;
    await undoAction((await newest()).id);
    assert.deepEqual(copy(gga.RoyalG[1]), before);

    await withAction({ label: "one" }, () => writeManyVerified([saves[0]]));
    gga.RoyalG[1][0] += 12.5;
    await assert.rejects(undoAction((await newest()).id), (error) => Boolean(error.ask));
    await undoAction((await newest()).id, { moved: true });
    assert.deepEqual(copy(gga.RoyalG[1]), before);
});

test("an entry the save made goes once the game holds what was saved, and not over something else", async () => {
    const crops = gga.FarmCrop.h;
    const save = () =>
        withAction({ label: "test" }, () => writeManyVerified([{ path: "FarmCrop.h[900]", value: 5, missing: 0 }]));
    delete crops[900];
    await save();
    const { id } = await newest();
    crops[900] = 6;
    await assert.rejects(undoAction(id), /changed since: now 6/);
    crops[900] = 5;
    await undoAction(id);
    assert.equal("900" in crops, false);
});

test("a value saved again since stays, though it runs on", async () => {
    gga.PlayerStuff[0] = 40;
    await withAction({ label: "first" }, () => writeManyVerified([{ path: "PlayerStuff[0]", value: 50, runs: true }]));
    const { id } = await newest();
    await withAction({ label: "second" }, () => writeVerified("PlayerStuff[0]", 60));
    await assert.rejects(undoAction(id), /changed since/);
    assert.equal(gga.PlayerStuff[0], 60);
});

test("a list's empty place isn't taken out: its Undo needs what it counts as", async () => {
    const list = gga.Research[4];
    const at = list.length;
    await withAction({ label: "list" }, () => writeVerified(`Research[4][${at}]`, 3));
    const { id } = await newest();
    await assert.rejects(undoAction(id), /old value unknown/);
    list.length = at;
});
