// The Royal Armory on the fake game (the game's real masterclass lists, classes-game.mjs), driven the way the player
// drives it: a thing is a picture, what changes it stands on the right, every save lands where the game keeps it, and
// what takes things away asks first.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answerReadsOf, importRepo, loadUi, pressOne, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
const { router, game } = await createFakeApi(fixture);
const { requests } = await loadUi(router);
globalThis.requestAnimationFrame = () => {};
Object.getPrototypeOf(globalThis.document.createElement("i")).closest ??= () => null;
const { gga } = game;
const ROYAL_ARMORY = "src/ui/pages/classes/royal-armory/royal-armory.js";
const { requestLimit } = await importRepo("src/ui/services/api.js");

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node) => (node?.nodeType === 1 ? [node, ...node.childNodes.flatMap(elements)] : []);
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));
const hidden = (node) => {
    for (let at = node; at; at = at.parentNode) if (at.attributes?.hidden) return true;
    return false;
};
const copy = (value) => JSON.parse(JSON.stringify(value));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const click = (node) =>
    node.listeners.click({ detail: 1, preventDefault() {}, stopPropagation() {}, currentTarget: node, target: node });
const button = (root, label) =>
    elements(root).find(
        (node) => node.nodeName.toLowerCase() === "button" && text(node).trim() === label && !hidden(node)
    );
const field = (row) => elements(row).find((node) => node.nodeName.toLowerCase() === "input");
const showing = (row) => String(field(row).value ?? field(row).attributes.value);
const type = (input, value) => {
    input.value = String(value);
    input.listeners.input({ target: input });
};
const enter = (row) => row.listeners.keydown({ key: "Enter", target: field(row), preventDefault() {} });
const save = (row, value) => {
    field(row).listeners.focus?.({ target: field(row) });
    type(field(row), value);
    enter(row);
};
const stateOf = (row) => /save-state--(\w+)/.exec(String(byClass(row, "save-state")[0]?.attributes.class))?.[1];
const settled = (row) => until(() => ["success", "error"].includes(stateOf(row)), "the save to finish");
const tab = (root, label) =>
    elements(root).find((node) => node.attributes.role === "tab" && text(node).trim().startsWith(label));
const paneOf = (root, label) => {
    const id = tab(root, label).attributes["aria-controls"];
    return elements(root).find((node) => node.attributes.id === id);
};
const names = (root) => byClass(root, "press-tile").map((tile) => text(byClass(tile, "press-tile__name")[0]));
const noteOf = (tile) => text(byClass(tile, "press-tile__note")[0]);
const restOf = (root) => byClass(root, "press-values--all")[0];
// On the tab named: a page opens on the one it was left on.
const open = async (label = "Upgrades") => {
    const root = (await importRepo(ROYAL_ARMORY)).default.component();
    await until(() => byClass(root, "press-tile").length, "the pictures");
    click(tab(root, label));
    return root;
};
const press = async (root, name) => {
    const { one, ...shown } = await pressOne(root, name);
    return { ...shown, one, said: () => text(one) };
};
const writes = () => requests.filter((entry) => /write/.test(entry)).length;
const yes = (root) => click(byClass(restOf(root), "tabbed-list__yes").find((node) => !hidden(node)));
const question = (root, pattern) => until(() => pattern.test(text(restOf(root))), `the question ${pattern}`);
// A type's step, or a kind's for the slot given: each slot has its own.
const step = (one, label, n = 1) =>
    elements(one).filter((node) => node.attributes.role === "radio" && text(node).trim() === label)[n - 1];
const isPicked = (...of) => String(step(...of).attributes["aria-checked"]) === "true";
const slot = (one, n) =>
    byClass(byClass(one, "outpost-slots__all")[0], "press-choice").find((node) => text(node).includes(`Slot ${n}`));
const flip = ({ switches }, label, on) => switches[label].box.listeners.change({ target: { checked: on } });
const done = (node) => /account-btn--(success|error)/.exec(String(node.attributes.class))?.[1];

// What the test changes in the game goes back after it.
const keeps = (t, ...paths) => {
    const saved = paths.map((path) => [path, copy(path.reduce((at, key) => at[key], gga))]);
    t.after(() =>
        saved.forEach(([path, value]) => {
            path.slice(0, -1).reduce((at, key) => at[key], gga)[path.at(-1)] = value;
        })
    );
};
// The game keeps the old value whatever is written there; with `landing`, a write lands as landing(value) instead.
const refuseWrites = (t, list, index, landing = null) => {
    let kept = list[index];
    const set = (value) => landing && (kept = landing(value));
    Object.defineProperty(list, index, { get: () => kept, set, configurable: true });
    const restore = () => Object.defineProperty(list, index, { value: kept, writable: true, configurable: true });
    t.after(restore);
    return restore;
};
const failed = (error) =>
    new Response(JSON.stringify({ error }), { status: 500, headers: { "content-type": "application/json" } });
// Every request goes through `answer(url, body, send)` until the test ends (or what comes back is called).
const intercept = (t, answer) => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (url, options) =>
        answer(String(url), String(options?.body ?? ""), () => realFetch(url, options));
    const restore = () => (globalThis.fetch = realFetch);
    t.after(restore);
    return restore;
};
// Writes that match (url, body) wait until released; no request times out meanwhile.
const holdWrites = (t, match = () => true) => {
    const limit = requestLimit.timeoutMs;
    requestLimit.timeoutMs = 0;
    let open;
    const gate = new Promise((resolve) => (open = resolve));
    const held = [];
    const reads = [];
    const restore = intercept(t, async (url, body, send) => {
        if (url.includes("/write") && match(url, body)) {
            held.push(body);
            await gate;
        } else if (held.length && url.includes("/read")) reads.push(body);
        return send();
    });
    const release = () => {
        restore();
        requestLimit.timeoutMs = limit;
        open();
    };
    t.after(release);
    return { held, reads, release };
};
const emptyReadsOf = (t, path) => {
    const restore = answerReadsOf((read) => read === `gga.${path}`, {});
    t.after(restore);
};
const reload = async () => {
    const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
    reloadPlace.val = { view: "", page: "" };
};

const PATH = 1; // Grassy Path, a built outpost
const HOLLOW = 2; // Grassy Hollow, a built one
const RIDGE = 3; // Grassy Ridge, still being cleared
const UNITS = [6, 7, 8, 9, 10, 11, 12, 13].map((index) => ["RoyalG", index]);
const units = () => copy(UNITS.map(([, index]) => gga.RoyalG[index]));
const unitsAt = (map) => copy(gga.RoyalG[6]).filter((_, i) => gga.RoyalG[7][i] === map);

// ---- A reload waits for the changes before it (these come first: a page opened earlier would read again too) ------

// Two changes, the second queued behind the first, then a reload (an Undo in History) while the first still writes.
const reloadWaitsForTwo = async (t, changes, loadPath) => {
    const isLoad = (body) => body.includes(`"gga.${loadPath}"`);
    const hold = holdWrites(t);
    changes[0]();
    await until(() => hold.held.length > 0, "the first change to reach the game");
    changes[1]();
    await reload();
    await wait(20);
    assert.equal(hold.reads.filter(isLoad).length, 0, "no reload while a change writes");
    let after = 0;
    hold.release();
    intercept(t, (url, body, send) => (isLoad(body) && after++, send()));
    await until(() => after > 0, "the page to read again once both landed");
};

test("a reload asked for while two slot picks save waits for both", async (t) => {
    keeps(t, ["RoyalMaps", PATH]);
    const { one } = await press(await open("Outposts"), "Grassy Path");
    // The slots Barracks 1 opens.
    gga.RoyalMaps[PATH][0] = 1;
    gga.RoyalMaps[PATH][11] = 221111111;
    await reload();
    await until(() => !slot(one, 2).disabled && !slot(one, 2).attributes.disabled, "slot 2 open");
    await reloadWaitsForTwo(
        t,
        [() => click(step(one, "Trader")), () => (click(slot(one, 2)), click(step(one, "Guard", 2)))],
        "RoyalMaps"
    );
    await until(() => gga.RoyalMaps[PATH][11] === 341111111, "both picks in the game");
    assert.ok(isPicked(one, "Trader", 1) && isPicked(one, "Guard", 2));
});

test("a reload asked for while two upgrade saves run waits for both", async (t) => {
    keeps(t, ["RoyalG", 2]);
    const root = await open();
    const [a, b] = gga.CustomLists.h.Research[43];
    const pane = paneOf(root, "Upgrades");
    const first = await press(root, names(pane)[0]);
    const second = await press(root, names(pane)[1]);
    const [one, two] = [a, b].map((n) => (Number(gga.RoyalG[2][n] ?? 0) === 0 ? 1 : 0));
    await reloadWaitsForTwo(t, [() => save(first.rows[0], one), () => save(second.rows[0], two)], "RoyalG[2]");
    await until(() => Number(gga.RoyalG[2][a]) === one && Number(gga.RoyalG[2][b]) === two, "both landed");
});

// ---- Upgrades and the Lil' Orblet Shop ----------------------------------------------------------------------------

test("the upgrades on the game's shelves, and the Lil' Orblet Shop in normal case", async () => {
    const root = await open();
    const pane = paneOf(root, "Upgrades");
    assert.equal(names(pane).length, gga.CustomLists.h.Research[43].length);
    assert.equal(names(pane)[0], "Collect Resources Tool", "shelf 1 is ArmoryUpg 30");
    const shop = paneOf(root, "Lil' Orblet Shop");
    assert.ok(names(shop).includes("Full Clear"));
    assert.ok(names(shop).includes("Stronk Rank"));
    assert.deepEqual(names(paneOf(root, "Royal Statues")), ["Total Damage", "Drop Rate", "Extra Kills", "Class EXP"]);
    const kills = byClass(paneOf(root, "Royal Statues"), "press-tile").find((tile) => text(tile).includes("Extra"));
    assert.equal(noteOf(kills), "Locked");
});

// A shelf that adds map units (28) builds them again only when its level changed.
const REBUILD_SHELF = 28;
const shelfLevel = () => gga.CustomLists.h.Research[43][REBUILD_SHELF - 1];
const openShelf = async () => {
    const root = await open();
    const shown = await press(root, names(paneOf(root, "Upgrades"))[REBUILD_SHELF - 1]);
    return { root, ...shown, row: shown.rows[0] };
};
const placeOneMore = () => {
    gga.RoyalG[6] = [...gga.RoyalG[6], 4];
    gga.RoyalG[7] = [...gga.RoyalG[7], PATH];
    return units();
};

test("a refused save on a unit shelf leaves the units where they are", async (t) => {
    keeps(t, ...UNITS, ["RoyalMaps"]);
    const { row } = await openShelf();
    refuseWrites(t, gga.RoyalG[2], shelfLevel());
    const placed = placeOneMore();
    save(row, Number(gga.RoyalG[2][shelfLevel()] ?? 0) === 0 ? 1 : 0);
    await settled(row);
    assert.equal(stateOf(row), "error");
    assert.deepEqual(units(), placed, "the units stay as placed");
});

test("a failed save that still changed a unit shelf builds the units again", async (t) => {
    keeps(t, ...UNITS, ["RoyalMaps"], ["RoyalG", 2]);
    const { row } = await openShelf();
    refuseWrites(t, gga.RoyalG[2], shelfLevel(), (value) => value + 1);
    const placed = placeOneMore();
    save(row, 1);
    await settled(row);
    assert.equal(stateOf(row), "error");
    await until(() => JSON.stringify(units()) !== JSON.stringify(placed), "the units built again");
});

test("a refused save on a unit shelf the game moved meanwhile leaves the units", async (t) => {
    keeps(t, ...UNITS, ["RoyalMaps"], ["RoyalG", 2]);
    const { row } = await openShelf();
    const level = Number(gga.RoyalG[2][shelfLevel()] ?? 0);
    gga.RoyalG[2][shelfLevel()] = level + 1; // the page still shows the old one
    refuseWrites(t, gga.RoyalG[2], shelfLevel());
    const placed = placeOneMore();
    save(row, level + 2);
    await settled(row);
    assert.equal(stateOf(row), "error");
    assert.deepEqual(units(), placed, "the refused save changed nothing: the units stay");
});

test("Max all leaves the units where they are when no unit shelf changes", async (t) => {
    const { UNIT_REBUILD_DISPLAY_SHELVES } = await importRepo("src/ui/components/views/account/royalGuardDomain.js");
    keeps(t, ...UNITS, ["RoyalMaps"], ["RoyalG", 2]);
    const order = gga.CustomLists.h.Research[43];
    const maxOf = (n) => Number(gga.CustomLists.h.ArmoryUpg[n][4]);
    order.forEach((n) => maxOf(n) < 999999 && (gga.RoyalG[2][n] = maxOf(n)));
    const lowered = order.find((n, i) => !UNIT_REBUILD_DISPLAY_SHELVES.has(i + 1) && maxOf(n) > 1 && maxOf(n) < 999999);
    gga.RoyalG[2][lowered] = 0;
    const root = await open();
    const placed = placeOneMore();
    await until(() => button(restOf(root), "Max all"), "Max all");
    click(button(restOf(root), "Max all"));
    await until(() => gga.RoyalG[2][lowered] === maxOf(lowered), "the lowered upgrade to its max");
    await wait(300);
    assert.deepEqual(units(), placed, "the units stay as placed");
});

// Worlds 2 to 4 with their first map still being cleared, as the game keeps it, and no unit anywhere.
const HOMES = [51, 101, 151];
const clearedHomes = (t) => {
    keeps(t, ...UNITS, ["RoyalMaps"], ["RoyalG", 2]);
    HOMES.forEach((map, i) => (gga.RoyalMaps[map] = [18277.75, 0, 0].slice(i, i + 1)));
    UNITS.forEach(([, index]) => (gga.RoyalG[index] = []));
    gga.CustomLists.h.Research[43].forEach((n) => (gga.RoyalG[2][n] = 0));
};
// What the game does for its units each time its map opens (N.js: _customEvent_CollectAll). A map without an outpost
// must come out of it as it went in.
const collect = () => {
    [6, 8, 10, 12].forEach((list) =>
        gga.RoyalG[list].forEach((kind, i) => {
            const row = gga.RoyalMaps[gga.RoyalG[list + 1][i]];
            if (kind >= 5) row[kind] = Number(row[kind] ?? 0) + 1;
        })
    );
    return copy(gga.RoyalMaps).flatMap((row, map) =>
        row.length > 1 && (row.length < 13 || row.includes(null)) ? [map] : []
    );
};
const homes = () => HOMES.map((map) => copy(gga.RoyalMaps[map]).length);

test("a level that brings units builds their outpost first, as the game's own buy does", async (t) => {
    clearedHomes(t);
    const { row } = await openShelf();
    // Fifteen buys bring units to Worlds 1 to 4; seven none to World 4.
    save(row, 7);
    await until(() => units()[2].length === 3, "World 2's three units");
    assert.deepEqual(homes(), [13, 13, 1]);
    assert.deepEqual(copy(gga.RoyalMaps[51]), [0, 0, 0, 0, 0, 0, 0, 0, -1, -1, 0, 211111111, 0]);
    gga.RoyalMaps[51][0] = 4;
    await settled(row);
    save(row, 15);
    await until(() => units()[6].length === 1, "World 4's unit");
    assert.deepEqual(homes(), [13, 13, 13]);
    assert.equal(gga.RoyalMaps[51][0], 4, "one that is built stays as it is");
    assert.deepEqual(collect(), []);
});

test("Undo of a level that brought units takes them and their outposts back together, or nothing", async (t) => {
    clearedHomes(t);
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const { row } = await openShelf();
    save(row, 15);
    await until(() => units()[6].length === 1, "the units");
    await settled(row);
    await undoAction((await fetchChanges()).actions[0].id);
    assert.deepEqual([homes(), units().flat().length], [[1, 1, 1], 0]);
    assert.equal(gga.RoyalMaps[51][0], 18277.75, "its kills are back");
});

test("Undo of a level that took units away brings them back to outposts that are still there", async (t) => {
    clearedHomes(t);
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const { row } = await openShelf();
    save(row, 15);
    await until(() => units()[6].length === 1, "the units");
    await settled(row);
    save(row, 0);
    const saved = async () => !(await fetchChanges()).actions[0].entries.some((entry) => entry.waiting);
    await until(async () => !units().flat().length && (await saved()), "the units to go");
    await undoAction((await fetchChanges()).actions[0].id);
    assert.equal(units()[6].length, 1);
    assert.deepEqual(collect(), []);
    assert.deepEqual(homes(), [13, 13, 13]);
});

test("Max all leaves no unit on a map without an outpost", async (t) => {
    clearedHomes(t);
    const root = await open();
    await until(() => button(restOf(root), "Max all"), "Max all");
    click(button(restOf(root), "Max all"));
    await until(() => units()[6].filter((kind) => kind > 4).length === 9, "World 4's units");
    assert.deepEqual(homes(), [13, 13, 13]);
    assert.deepEqual(collect(), []);
});

test("Reset to the game's builds the outposts its units need, also on a map the game left half built", async (t) => {
    clearedHomes(t);
    gga.RoyalG[2][shelfLevel()] = 15;
    // A tester's row, game version 146: [8] and [9] are from a press on it in the game's map.
    gga.RoyalMaps[51] = [18277.75, null, null, 26226077.63, 1733514.71, 254611.52, 23523.24, 34491.62, -1, -1];
    const reset = await open("Outposts");
    click(button(reset, "Reset to the game's"));
    await question(reset, /game's\? 3 outposts will be built\./);
    yes(reset);
    await until(() => units()[6].length === 1, "the units");
    assert.deepEqual(homes(), [13, 13, 13]);
    assert.deepEqual(collect(), []);
});

test("units whose outpost can't be built don't land either, and the game's own unit meanwhile stops both", async (t) => {
    clearedHomes(t);
    gga.RoyalG[2][shelfLevel()] = 15;
    const { resetRoyalGuardUnitsToVanilla } = await importRepo("src/ui/components/views/account/royalGuardDomain.js");
    const refused = {
        get: () => [0],
        set: () => {
            throw new Error("refused");
        },
        configurable: true,
        enumerable: true,
    };
    Object.defineProperty(gga.RoyalMaps, 151, refused);
    await assert.rejects(resetRoyalGuardUnitsToVanilla());
    assert.deepEqual([homes(), units().flat().length], [[1, 1, 1], 0]);
    Object.defineProperty(gga.RoyalMaps, 151, { value: [0], writable: true, configurable: true, enumerable: true });
    const hold = holdWrites(t, (url) => url.endsWith("/write-many"));
    const run = assert.rejects(
        resetRoyalGuardUnitsToVanilla(),
        /^Error: Map units changed in game\. Press Reset again\.$/
    );
    await until(() => hold.held.length, "the write");
    gga.RoyalG[6] = [4];
    gga.RoyalG[7] = [1];
    hold.release();
    await run;
    assert.deepEqual(
        [homes(), units().flat()],
        [
            [1, 1, 1],
            [4, 1],
        ]
    );
});

// ---- Resources and their nodes ------------------------------------------------------------------------------------

// Node 1 as the page has it: the first picture under World 1's resources.
const openNode = async (root, i = 0) => {
    const pane = paneOf(root, "Resources");
    const tile = byClass(pane, "account-section").flatMap((part) =>
        byClass(part, "press-stats").length ? [] : byClass(part, "press-tile")
    )[i];
    click(tile);
    await until(() => String(tile.attributes.class).includes("is-open"), "the node on the right");
    const one = byClass(root, "press-side__one")
        .slice(1)
        .find((node) => !node.attributes.hidden);
    const rows = byClass(one, "press-field");
    return { tile, one, grade: rows[0], collected: rows[1] };
};
const pickJob = async (root, label) => {
    click(byClass(restOf(root), "press-choice").find((node) => text(node).trim() === label));
    await wait(20);
};

test("resources: only the kinds the nodes give, over their world's nodes, under the names the automation uses", async (t) => {
    keeps(t, ["RoyalG", 1]);
    const root = await open("Resources");
    const pane = paneOf(root, "Resources");
    const kinds = [...new Set(gga.CustomLists.h.RoyalResources.map((node) => node[3]).filter((r) => r >= 0))];
    const { RESOURCES } = await importRepo("src/cheats/helpers/automation/armory.js");
    const small = byClass(pane, "press-stats").flatMap(names);
    assert.deepEqual(
        small,
        kinds.sort((a, b) => a - b).map((r) => RESOURCES[r])
    );
    const nodes = gga.CustomLists.h.RoyalResources.filter((node) => node[3] >= 0).length;
    assert.equal(names(pane).length, small.length + nodes);
    const { rows } = await press(root, "Wheat");
    save(rows[0], 4321);
    await settled(rows[0]);
    assert.equal(gga.RoyalG[1][0], 4321);
});

test("nodes: an Empty node says so; its grade saves alone, and 0 typed in fills it", async (t) => {
    keeps(t, ["RoyalG", 4], ["RoyalG", 5]);
    gga.RoyalG[4][0] = -1;
    const root = await open("Resources");
    const { tile, grade, collected } = await openNode(root);
    assert.equal(noteOf(tile), "Empty");
    assert.equal(showing(collected), "Empty");
    save(grade, 3);
    await settled(grade);
    assert.deepEqual([gga.RoyalG[5][0], gga.RoyalG[4][0]], [3, -1], "the grade only");

    // Left as it stands, it stays Empty: nothing is written.
    const before = writes();
    field(collected).listeners.focus?.({ target: field(collected) });
    enter(collected);
    field(collected).listeners.blur?.({ target: field(collected) });
    await wait(50);
    assert.equal(writes(), before, "nothing written");
    assert.equal(showing(collected), "Empty");

    save(collected, 0);
    await until(() => gga.RoyalG[4][0] === 0, "0 to fill it");
    await until(() => noteOf(tile) === "Grade 3", "the full node's grade");
});

test("nodes: − leaves an Empty node Empty, + fills it", async (t) => {
    keeps(t, ["RoyalG", 4]);
    gga.RoyalG[4][0] = -1;
    const { collected } = await openNode(await open("Resources"));
    const sign = (label) =>
        click(elements(collected).find((node) => node.attributes["aria-label"] === label && !hidden(node)));
    const before = writes();
    sign("Lower");
    enter(collected);
    await wait(50);
    assert.equal(writes(), before, "nothing written");
    assert.equal(gga.RoyalG[4][0], -1);
    sign("Raise");
    enter(collected);
    await until(() => gga.RoyalG[4][0] === 0, "+ to fill it");
});

test("nodes: Refill all runs on one press, Empty all asks first", async (t) => {
    keeps(t, ["RoyalG", 4]);
    const root = await open("Resources");
    await pickJob(root, "Collected");
    click(button(restOf(root), "Refill all"));
    await until(() => gga.RoyalG[4].slice(0, 16).every((amount) => amount === 0), "W1's nodes full");
    const before = writes();
    await until(() => !button(restOf(root), "Empty all")?.attributes.disabled, "the buttons again");
    click(button(restOf(root), "Empty all"));
    await question(root, /Empty \d+ nodes\?/);
    assert.equal(writes(), before, "the press only asks");
    yes(root);
    await until(() => gga.RoyalG[4][0] === -1, "emptied on the answer");
    const { tile } = await openNode(root);
    await until(() => noteOf(tile) === "Empty", "the node to say it");
});

// ---- Outposts -----------------------------------------------------------------------------------------------------

const openOutpost = async (name = "Grassy Path") => {
    const root = await open("Outposts");
    return { root, ...(await press(root, name)) };
};

test("outposts: a slot the Barracks hasn't opened says so and can't be picked", async (t) => {
    keeps(t, ["RoyalMaps", PATH]);
    gga.RoyalMaps[PATH][0] = 0;
    gga.RoyalMaps[PATH][11] = 211111111;
    const { one } = await openOutpost();
    assert.match(text(slot(one, 4)), /Barracks 3/);
    assert.ok(slot(one, 4).attributes.disabled);
    assert.match(text(slot(one, 1)), /Worker/);
});

test("outposts: a refused slot or type pick goes back to what the game holds and says why", async (t) => {
    const { one, said } = await openOutpost();
    const restore = refuseWrites(t, gga.RoyalMaps[PATH], 11);
    click(step(one, "Surveyor"));
    await until(() => /game kept old value/i.test(said()), "the reason");
    assert.ok(isPicked(one, "Worker"), "the slot shows the Worker the game kept");
    restore();
    refuseWrites(t, gga.RoyalMaps[PATH], 10);
    click(step(one, "Savage"));
    const type = byClass(one, "press-steps").find((row) => text(row).startsWith("Type"));
    await until(() => /game kept old value/i.test(text(type)), "the type's reason");
    assert.ok(isPicked(one, "Camp"), "the type the game kept");
});

// A link is a node on a depot or savage and 1000 + a map on a support camp: a depot left on 1015 stopped every node's
// collection after it.
test("outposts: a type pick clears the links, and the game counts its support camps again", async (t) => {
    keeps(t, ["RoyalMaps", PATH]);
    t.after(() => delete gga.DNSM.h.RG_suppo);
    gga.RoyalMaps[PATH][8] = 1015;
    gga.RoyalMaps[PATH][9] = 1016;
    gga.DNSM.h.RG_suppo = { h: { 15: 1, 16: 1 } };
    const { one, said } = await openOutpost();
    click(step(one, "Depot"));
    await until(() => gga.RoyalMaps[PATH][10] === 0, "the depot saved");
    await until(() => gga.DNSM.h.RG_suppo === undefined, "the support totals to go");
    assert.deepEqual([gga.RoyalMaps[PATH][8], gga.RoyalMaps[PATH][9]], [-1, -1], "the camp's map links go");
    await until(() => /Resource Depot/.test(said()), "its line");
    gga.RoyalMaps[PATH][8] = 15;
    click(step(one, "Camp"));
    await until(() => gga.RoyalMaps[PATH][10] === 1, "the camp saved");
    assert.equal(gga.RoyalMaps[PATH][8], -1, "the depot's node link goes");
    assert.doesNotMatch(said(), /not saved|kept old/i);
});

test("outposts: a slot or type pick whose answer is lost isn't said as failed", async (t) => {
    keeps(t, ["RoyalMaps", PATH]);
    const { one, said } = await openOutpost();
    let lose = "/write";
    const restore = intercept(t, async (url, _body, send) => {
        const response = await send();
        return url.includes(lose) ? failed("the connection dropped") : response;
    });
    click(step(one, "Surveyor"));
    await until(() => String(gga.RoyalMaps[PATH][11])[0] === "5", "the game took it");
    await until(() => isPicked(one, "Surveyor"), "the slot shown");
    lose = "/gga/write-many";
    click(step(one, "Depot"));
    await until(() => gga.RoyalMaps[PATH][10] === 0, "the type taken");
    await until(() => isPicked(one, "Depot"), "the type shown");
    lose = "/gga/delete"; // the support totals can't go
    await wait(100);
    click(step(one, "Savage"));
    await until(() => gga.RoyalMaps[PATH][10] === 2 && isPicked(one, "Savage"), "the next type");
    await wait(100);
    assert.doesNotMatch(said(), /dropped|not saved/i);
    restore();
});

test("outposts: an older type pick that fails after a newer one saved says nothing over it", async (t) => {
    keeps(t, ["RoyalMaps", PATH]);
    const { one, said } = await openOutpost();
    let isFirst = true;
    intercept(t, async (url, body, send) => {
        if (!isFirst || !url.endsWith("/gga/write-many") || !body.includes("RoyalMaps[1][10]")) return send();
        isFirst = false;
        await wait(60);
        return failed("the game refused");
    });
    click(step(one, "Depot"));
    await wait(10);
    click(step(one, "Savage"));
    await until(() => gga.RoyalMaps[PATH][10] === 2, "the newer pick saved");
    await wait(150);
    assert.doesNotMatch(said(), /refused/, "the older failure isn't said");
    assert.ok(isPicked(one, "Savage"));
});

test("outposts: Barracks opens and locks the slots with the level just saved", async (t) => {
    keeps(t, ["RoyalMaps", PATH]);
    const { one, rows } = await openOutpost();
    save(rows.Barracks, 5);
    await until(() => gga.RoyalMaps[PATH][11] === 222222111, "Barracks 5 to open six slots");
    await until(() => !slot(one, 6).attributes.disabled, "the sixth to pick");
    await settled(rows.Barracks);
    save(rows.Barracks, 0);
    await until(() => gga.RoyalMaps[PATH][11] === 211111111, "Barracks 0 to lock all but the first");
    assert.equal(gga.RoyalMaps[PATH][0], 0);
});

test("outposts: a slot picked while the Barracks goes down stays locked", async (t) => {
    keeps(t, ["RoyalMaps", PATH]);
    gga.RoyalMaps[PATH][0] = 1;
    gga.RoyalMaps[PATH][11] = 221111111;
    const { one, rows, said } = await openOutpost();
    click(slot(one, 2));
    const hold = holdWrites(t, (_url, body) => body.includes("RoyalMaps[1][11]"));
    save(rows.Barracks, 0);
    await until(() => hold.held.length === 1, "the slot fix for Barracks 0 to start");
    click(step(one, "Guard", 2));
    await wait(20);
    hold.release();
    await until(() => /Opens at Barracks 1/.test(said()) || gga.RoyalMaps[PATH][11] === 211111111, "the pick refused");
    await wait(100);
    assert.equal(gga.RoyalMaps[PATH][11], 211111111, "slot 2 stays locked");
});

test("outposts: a failed Barracks save that landed still locks the slots; one that can't be read leaves them", async (t) => {
    keeps(t, ["RoyalMaps", PATH]);
    gga.RoyalMaps[PATH][0] = 1;
    gga.RoyalMaps[PATH][11] = 241111111;
    const { rows } = await openOutpost();
    const restore = intercept(t, async (url, body, send) => {
        const response = await send();
        return url.includes("/write") && body.includes("RoyalMaps[1][0]") ? failed("the connection dropped") : response;
    });
    save(rows.Barracks, 0);
    await until(() => gga.RoyalMaps[PATH][11] === 211111111, "slot 2 locked again");
    restore();

    gga.RoyalMaps[PATH][11] = 241111111;
    await settled(rows.Barracks);
    emptyReadsOf(t, "RoyalMaps[1][0]");
    save(rows.Barracks, 2);
    await until(() => gga.RoyalMaps[PATH][0] === 2, "Barracks 2 saved");
    await wait(300);
    assert.equal(String(gga.RoyalMaps[PATH][11])[1], "4", "slot 2 keeps its Guard");
});

test("outposts: units go up and down by kind, only on this map, and the game counts them again", async (t) => {
    keeps(t, ...UNITS);
    gga.RoyalG[6] = [4, 6, 4, 5];
    gga.RoyalG[7] = [PATH, PATH, PATH, HOLLOW];
    const { rows } = await openOutpost();
    assert.deepEqual(
        ["Commander", "Knight", "Militia", "Priest"].map((kind) => showing(rows[kind])),
        ["0", "1", "2", "0"]
    );
    gga.DNSM.h.TotUnitzAllMapz = { h: { 1: [1, 0, 0, 0] } };
    save(rows.Knight, 3);
    await until(() => unitsAt(PATH).filter((unit) => unit === 6).length === 3, "three knights");
    await until(() => gga.DNSM.h.TotUnitzAllMapz === undefined, "the totals to go");
    gga.RoyalG[6] = [...gga.RoyalG[6], 7]; // the game places one meanwhile
    gga.RoyalG[7] = [...gga.RoyalG[7], HOLLOW];
    save(rows.Militia, 0);
    await until(() => !unitsAt(PATH).includes(4), "no militia");
    assert.deepEqual(unitsAt(PATH), [6, 6, 6]);
    assert.deepEqual(unitsAt(HOLLOW), [5, 7], "the other map keeps its own");
});

test("outposts: a unit list that can't be read writes nothing, more than 100 is refused", async (t) => {
    keeps(t, ...UNITS);
    const { rows, said } = await openOutpost();
    const before = units();
    save(rows.Knight, 101);
    await until(() => /max 100/i.test(said()), "the limit");
    emptyReadsOf(t, "RoyalG[6]");
    save(rows.Knight, 2);
    await until(() => /Couldn't read the units/.test(said()), "the reason");
    assert.deepEqual(units(), before, "both lists stay as they were");
});

test("outposts: units saved while a unit shelf's rebuild runs go into the rebuilt lists", async (t) => {
    keeps(t, ...UNITS, ["RoyalMaps"], ["RoyalG", 2]);
    const { root, row } = await openShelf();
    placeOneMore();
    const hold = holdWrites(t, (url, body) => url.endsWith("/write-many") && body.includes("RoyalG[6]"));
    save(row, Number(gga.RoyalG[2][shelfLevel()] ?? 0) + 1);
    await until(() => hold.held.length === 1, "the rebuild to start");
    click(tab(root, "Outposts"));
    const { rows } = await press(root, "Grassy Hollow");
    save(rows.Knight, 9);
    await wait(100);
    hold.release();
    await until(() => unitsAt(HOLLOW).filter((unit) => unit === 6).length === 9, "nine knights");
    const rebuilt = JSON.parse(hold.held[0]).writes.find(({ path }) => /RoyalG\[6\]$/.test(path)).value;
    assert.ok(gga.RoyalG[6].length >= rebuilt.length, "on top of what the rebuild wrote");
});

test("outposts: a reload keeps what is typed in the pressed outpost", async (t) => {
    keeps(t, ["RoyalMaps", PATH]);
    const { rows, one } = await openOutpost();
    const input = field(rows.Logistics);
    type(input, 4);
    gga.RoyalMaps[PATH][2] = 7; // changed in game
    await reload();
    await until(() => showing(rows.Education) === "7", "the page to read again");
    assert.ok(field(byClass(one, "press-field")[1]) === input, "the same field");
    assert.equal(input.value, "4", "with what is typed in it");
});

test("outposts: a refused Glorified flip says why on the outpost", async (t) => {
    const shown = await openOutpost();
    refuseWrites(t, gga.RoyalMaps[PATH], 12);
    await flip(shown, "Glorified", false);
    await until(() => /game kept old value/i.test(shown.said()), "the reason");
});

// ---- A map still being cleared ------------------------------------------------------------------------------------

test("outposts: a map's kills save toward building, Max clears it, and a refused Build says why", async (t) => {
    keeps(t, ["RoyalMaps", RIDGE]);
    const { tile, one, rows, said } = await openOutpost("Grassy Ridge");
    assert.match(text(one), /of 181/, "the game's 180.4 kills, up to a whole kill");
    save(rows.Kills, 100);
    await until(() => gga.RoyalMaps[RIDGE][0] === 100, "the kills");
    assert.equal(noteOf(tile), "100 / 181");
    await settled(rows.Kills);
    click(button(one, "Max"));
    await until(() => gga.RoyalMaps[RIDGE][0] === 181, "all of them");
    assert.deepEqual([...gga.RoyalMaps[RIDGE]], [181], "only the kills change");
    await until(() => noteOf(tile) === "Cleared", "the picture to say it");
    refuseWrites(t, gga.RoyalMaps, RIDGE);
    click(button(one, "Build"));
    await until(() => /game kept old value/i.test(said()), "the reason");
});

test("outposts: Build makes the outpost, and pressed again on an old page leaves it as it is", async (t) => {
    keeps(t, ["RoyalMaps", RIDGE]);
    const { root, one } = await openOutpost("Grassy Ridge");
    const build = button(one, "Build");
    click(build);
    await until(() => gga.RoyalMaps[RIDGE].length === 13, "the outpost built");
    gga.RoyalMaps[RIDGE][0] = 7;
    click(build);
    await wait(150);
    assert.equal(gga.RoyalMaps[RIDGE][0], 7, "the Barracks level stays");
    await until(() => pressOne(root, "Grassy Ridge").then(({ rows }) => rows.Barracks), "its own right side");
});

test("outposts: kills saved while Build saves never land on the Barracks", async (t) => {
    keeps(t, ["RoyalMaps", RIDGE]);
    const { one, rows } = await openOutpost("Grassy Ridge");
    const hold = holdWrites(t, (_url, body) => body.includes("RoyalMaps[3]"));
    click(button(one, "Build"));
    await until(() => hold.held.length === 1, "Build to start");
    save(rows.Kills, 100);
    await wait(50);
    hold.release();
    await until(() => gga.RoyalMaps[RIDGE].length === 13, "the outpost built");
    await wait(200);
    assert.equal(gga.RoyalMaps[RIDGE][0], 0, "the Barracks level stays 0");
});

test("outposts: a map the game added later (an empty row) starts at 0 kills, clears, undoes and builds", async (t) => {
    const map = 17;
    assert.equal(gga.RoyalMaps[map].length, 0, "an empty row to start with");
    fixture.computed._customBlock_RoyalG.HasOutpost = (m) => Number(m === map);
    t.after(() => {
        delete fixture.computed._customBlock_RoyalG.HasOutpost;
        gga.RoyalMaps[map] = [];
    });
    const { one, rows } = await openOutpost(gga.CustomLists.h.MapDispName[map].replace(/_/g, " "));
    assert.equal(showing(rows.Kills), "0");
    assert.equal(gga.RoyalMaps[map].length, 0, "opening the page changes nothing");
    click(button(one, "Max"));
    await until(() => gga.RoyalMaps[map][0] === 321, "the game's 320.4 kills, up to a whole kill");
    await settled(rows.Kills);
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    await undoAction((await fetchChanges()).actions[0].id);
    assert.deepEqual([...gga.RoyalMaps[map]], [], "Undo puts the empty row back");
    await reload();
    click(button(one, "Build"));
    await until(() => gga.RoyalMaps[map].length === 13, "the outpost");
});

test("outposts: a map in a world the kingdom doesn't reach says so", async () => {
    const root = await open("Outposts");
    const pane = paneOf(root, "Outposts");
    const third = byClass(pane, "account-section").find(
        (part) => text(byClass(part, "account-section__title")[0]) === "World 3"
    );
    const { one } = await press(root, names(third)[0]);
    assert.match(text(one), /World 3 locked/);
});

// ---- The units of every outpost -----------------------------------------------------------------------------------

test("outposts: Populate adds on one press; when it would remove units it asks first", async (t) => {
    keeps(t, ...UNITS);
    gga.RoyalG[6] = [];
    gga.RoyalG[7] = [];
    const root = await open("Outposts");
    click(button(root, "Populate"));
    await until(() => gga.RoyalG[6].length === 22, "W1's two outposts populated");

    gga.RoyalG[6] = Array(30).fill(4);
    gga.RoyalG[7] = Array(30).fill(PATH);
    const again = await open("Outposts");
    const before = writes();
    click(button(again, "Populate"));
    await question(again, /Populate removes \d+ map units\. Go on\?/);
    assert.equal(writes(), before, "the press only asks");
    yes(again);
    await until(() => gga.RoyalG[6].length === 22, "populated on the answer");
});

test("outposts: Populate removes no units the game added since the page read them, unasked", async (t) => {
    keeps(t, ...UNITS);
    gga.RoyalG[6] = [...Array(10).fill(4), ...Array(8).fill(6)];
    gga.RoyalG[7] = Array(18).fill(PATH);
    const root = await open("Outposts");
    gga.RoyalG[6] = Array(30).fill(4);
    gga.RoyalG[7] = Array(30).fill(PATH);
    const populate = button(root, "Populate");
    click(populate);
    await until(() => done(populate), "Populate to finish");
    assert.equal(gga.RoyalG[6].length, 30, "no unit is taken away");
    assert.equal(done(populate), "error");
    assert.match(text(restOf(root)), /Press Populate again/, "with the reason");
});

test("outposts: Populate refuses more than 100 of a kind, and takes the outposts built when it runs", async (t) => {
    keeps(t, ...UNITS, ["RoyalMaps"]);
    gga.RoyalG[6] = [];
    gga.RoyalG[7] = [];
    const root = await open("Outposts");
    const [count] = byClass(root, "outpost-count");
    type(field(count), 1000000);
    const before = writes();
    const populate = button(root, "Populate");
    click(populate);
    await until(() => done(populate) === "error", "the refusal");
    assert.match(text(restOf(root)), /max 100 of each/i);
    assert.equal(writes(), before, "nothing written");
    type(field(count), 1);
    gga.RoyalMaps[RIDGE] = [...gga.RoyalMaps[PATH]];
    await until(() => !done(populate), "the button again");
    click(populate);
    await until(() => gga.RoyalG[7].includes(RIDGE), "units on the new outpost");
    assert.equal(gga.RoyalG[6].length, 33, "eleven on each of the three outposts");
});

test("outposts: Populate with a count that is no number says so, and takes no units away", async (t) => {
    keeps(t, ...UNITS, ["RoyalMaps"]);
    const root = await open("Outposts");
    const [count] = byClass(root, "outpost-count");
    const before = writes();
    for (const word of ["abc", "", "-3"]) {
        type(field(count), word);
        click(button(root, "Populate"));
        await until(() => /needs a number/.test(text(restOf(root))), `${word || "nothing"} refused`);
        await until(() => !done(button(root, "Populate")) || word !== "-3", "the button");
    }
    assert.equal(writes(), before, "nothing written");
});

test("outposts: Reset to the game's asks, says how many units go, and stops when more would by then", async (t) => {
    keeps(t, ...UNITS, ["RoyalMaps"]);
    const calm = await open("Outposts");
    const before = writes();
    click(button(calm, "Reset to the game's"));
    await question(calm, /Reset map units to the game's\?/);
    assert.equal(writes(), before);

    gga.RoyalG[6] = Array(30).fill(4);
    gga.RoyalG[7] = Array(30).fill(PATH);
    const root = await open("Outposts");
    const reset = button(root, "Reset to the game's");
    click(reset);
    await question(root, /\d+ units will be removed\./);
    gga.RoyalG[6] = Array(40).fill(4);
    gga.RoyalG[7] = Array(40).fill(PATH);
    const placed = units();
    yes(root);
    await until(() => done(reset), "Reset to finish");
    assert.equal(done(reset), "error");
    assert.deepEqual(units(), placed, "no unit is taken away");
});

test("outposts: Reset with no upgrade levels read back writes nothing", async (t) => {
    keeps(t, ...UNITS, ["RoyalMaps"]);
    const root = await open("Outposts");
    placeOneMore();
    const placed = units();
    emptyReadsOf(t, "RoyalG");
    const before = writes();
    click(button(root, "Reset to the game's"));
    await question(root, /Reset map units/);
    yes(root);
    await until(() => /upgrade levels/.test(text(root)), "the reason");
    assert.equal(writes(), before, "nothing written");
    assert.deepEqual(units(), placed, "the units stay");
});

test("outposts: a slot picked while Reset to the game's saves runs after it, and stays", async (t) => {
    keeps(t, ...UNITS, ["RoyalMaps"]);
    gga.RoyalMaps[PATH][0] = 1;
    gga.RoyalMaps[PATH][11] = 211111111;
    const { root, one } = await openOutpost();
    const hold = holdWrites(t, (url, body) => url.endsWith("/write-many") && body.includes("RoyalMaps[1][11]"));
    click(tab(root, "Outposts"));
    click(elements(restOf(root)).find((node) => text(node) === "Reset to the game's" && node.listeners.click));
    await question(root, /Reset map units/);
    click(byClass(restOf(root), "tabbed-list__yes")[0]);
    await until(() => hold.held.length === 1, "Reset's write to reach the game");
    click(step(one, "Trader"));
    await wait(50);
    hold.release();
    await until(() => gga.RoyalMaps[PATH][11] === 321111111, "the pick on top of Reset's slots");
});
