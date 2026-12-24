// Compass, Grimoire and Tesseract on the fake game (the game's real masterclass lists, classes-game.mjs): every upgrade
// is a picture, what buys them stands over them, and what is saved lands where the game keeps it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressOne, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const { router, game } = await createFakeApi(fakeGameData());
const { requests } = await loadUi(router);
globalThis.requestAnimationFrame = () => {};
Object.getPrototypeOf(globalThis.document.createElement("i")).closest ??= () => null;
const { gga } = game;
const GRIMOIRE = "src/ui/pages/classes/grimoire/1-grimoire.js";
const COMPASS = "src/ui/pages/classes/compass/compass.js";
const TESSERACT = "src/ui/pages/classes/tesseract/tesseract.js";

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node) => (node?.nodeType === 1 ? [node, ...node.childNodes.flatMap(elements)] : []);
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));
const hidden = (node) => {
    for (let at = node; at; at = at.parentNode) if (at.attributes?.hidden) return true;
    return false;
};
const click = (node) => node.listeners.click({ detail: 1, preventDefault() {}, currentTarget: node, target: node });
const button = (root, label) =>
    elements(root).find(
        (node) => node.nodeName.toLowerCase() === "button" && text(node).trim() === label && !hidden(node)
    );
const field = (row) => elements(row).find((node) => node.nodeName.toLowerCase() === "input");
const type = (input, value) => {
    input.value = String(value);
    input.listeners.input({ target: input });
};
const save = (row, value) => {
    type(field(row), value);
    row.listeners.keydown({ key: "Enter", target: field(row), preventDefault() {} });
};
const tab = (root, label) =>
    elements(root).find((node) => node.attributes.role === "tab" && text(node).trim().startsWith(label));
const paneOf = (root, label) => {
    const id = tab(root, label).attributes["aria-controls"];
    return elements(root).find((node) => node.attributes.id === id);
};
const nameOf = (tile) => text(byClass(tile, "press-tile__name")[0]);
const names = (root) => byClass(root, "press-tile").map(nameOf);
const partOf = (root, title) =>
    byClass(root, "account-section").find((part) => text(byClass(part, "account-section__title")[0]) === title);
const restOf = (root) => byClass(root, "press-values--all")[0];
const pick = (root, label) => click(byClass(restOf(root), "press-choice").find((node) => text(node).trim() === label));
const open = async (file, label = null) => {
    const root = (await importRepo(file)).default.component();
    await until(() => byClass(root, "press-tile").length, "the pictures");
    if (label) click(tab(root, label));
    return root;
};
const writes = () => requests.filter((entry) => /write/.test(entry)).length;
// What the test changes in the game goes back after it.
const keeps = (t, list, index) => {
    const before = structuredClone(list[index]);
    t.after(() => (list[index] = before));
};

// ---- Grimoire ----------------------------------------------------------------------------------------------------

test("grimoire: the upgrades in the game's order without its ripped pages, the bones over them", async () => {
    const root = await open(GRIMOIRE);
    const real = gga.CustomLists.h.GrimoireUpg.filter((def) => def[0] !== "Ripped_Page");
    const all = names(root);
    assert.deepEqual(all.slice(0, 6), ["Femur", "Ribcage", "Cranium", "Bovinae", "Collected", "AFK Bones"]);
    assert.equal(all.length, 6 + real.length);
    assert.equal(all[6], "Wraith Damage");
    assert.match(text(restOf(root)), new RegExp(`All ${real.length} upgrades`));
});

test("grimoire: an upgrade says what the game gives for it now", async (t) => {
    const real = globalThis.fetch;
    t.after(() => (globalThis.fetch = real));
    globalThis.fetch = async (url, options) => {
        if (!String(url).endsWith("/computed/read-many")) return real(url, options);
        const { namespace, name, argSets } = JSON.parse(options.body);
        assert.deepEqual([namespace, name], ["summoning", "GrimoireUpgBonus"]);
        return new Response(JSON.stringify({ value: argSets.map(([n]) => ({ ok: true, value: 100 + n })) }), {
            headers: { "Content-Type": "application/json" },
        });
    };
    const { one } = await pressOne(await open(GRIMOIRE), "Wraith Accuracy");
    await until(() => /\+101 Base Accuracy in Wraith Form/.test(text(one)), "the game's number");
});

test("grimoire: a level saves, and the game counts its levels again", async (t) => {
    keeps(t, gga, "Grimoire");
    const { rows } = await pressOne(await open(GRIMOIRE), "Wraith Accuracy");
    gga.DNSM.h.GrimoireTotLV = 1234;
    save(rows[0], 77);
    await until(() => gga.Grimoire[1] === 77, "the level");
    await until(() => gga.DNSM.h.GrimoireTotLV === undefined, "the game's sum to go");
});

/** Holds the next save of one level at the game until `release()`; the others go through. */
const holdSave = (t, path) => {
    const fetch = globalThis.fetch;
    const hold = { reached: false, release: null };
    const held = new Promise((resolve) => (hold.release = resolve));
    globalThis.fetch = async (url, options) => {
        const answer = await fetch(url, options);
        if (!hold.reached && String(url).endsWith("/gga/write") && String(options?.body ?? "").includes(path)) {
            hold.reached = true;
            await held;
        }
        return answer;
    };
    t.after(() => {
        hold.release();
        globalThis.fetch = fetch;
    });
    return hold;
};

// #252: a level that still saves and a tool for all take turns, and the tool starts from what the save left.
for (const { name, n, from, to, tool, ends, says } of [
    { name: "Ribbon Winning", n: 5, from: 3, to: 4, tool: "Max all", ends: 50, says: "50 / 50" },
    { name: "Ribbon Winning", n: 5, from: 50, to: 3, tool: "Max all", ends: 50, says: "50 / 50" },
    { name: "Wraith Accuracy", n: 1, from: 5, to: 77, tool: "Set all", ends: 90, says: "Lv 90" },
])
    test(`grimoire: ${tool} pressed while a level goes from ${from} to ${to} waits for it`, async (t) => {
        keeps(t, gga, "Grimoire");
        gga.Grimoire.fill(0, 0, 52);
        gga.Grimoire[n] = from;
        const root = await open(GRIMOIRE);
        const rest = restOf(root);
        const { rows } = await pressOne(root, name);
        const hold = holdSave(t, `Grimoire[${n}]`);
        save(rows[0], to);
        await until(() => hold.reached, "the level's save to reach the game");
        click(byClass(root, "press-side__close")[0]);
        await until(() => button(rest, tool), "the tools again");
        if (tool === "Set all") type(field(rest), ends);
        const press = click(button(rest, tool));
        await new Promise((resolve) => setTimeout(resolve, 20));
        assert.equal(gga.Grimoire[n], to, `${tool} waits`);
        if (tool === "Set all") {
            // Those with a max under the number stop at it, which it asks first.
            await until(() => byClass(rest, "tabbed-list__yes").some((node) => !hidden(node)), "the question");
            click(byClass(rest, "tabbed-list__yes").find((node) => !hidden(node)));
        }
        hold.release();
        await press;
        await until(() => gga.Grimoire[n] === ends, `${tool} to land last`);
        const tile = byClass(root, "press-tile").find((node) => nameOf(node) === name);
        await until(() => text(tile).includes(says), "the tile to say what the game holds");
    });

test("grimoire: + on a level above the game's own number for no max goes up from there", async (t) => {
    keeps(t, gga, "Grimoire");
    gga.Grimoire[1] = 5_000_000;
    const { rows } = await pressOne(await open(GRIMOIRE), "Wraith Accuracy");
    await click(byClass(rows[0], "number-input-btn")[1]);
    rows[0].listeners.keydown({ key: "Enter", target: field(rows[0]), preventDefault() {} });
    await until(() => gga.Grimoire[1] > 5_000_000, "a higher level");
});

test("grimoire: Max all fills what has a max; one number for all leaves the bones alone, and lowering asks", async (t) => {
    keeps(t, gga, "Grimoire");
    [gga.Grimoire[0], gga.Grimoire[4], gga.Grimoire[5]] = [12, 9, 3]; // no max, max 1, max 50
    const bones = structuredClone(gga.OptionsListAccount.slice(329, 334));
    const root = await open(GRIMOIRE);
    const rest = restOf(root);
    click(button(rest, "Max all"));
    await until(() => gga.Grimoire[5] === 50, "the levels");
    assert.deepEqual([gga.Grimoire[0], gga.Grimoire[4]], [12, 1]);
    type(field(rest), 0);
    await until(() => !button(rest, "Set all").attributes.disabled, "Max all to end");
    click(button(rest, "Set all"));
    await until(() => /Lower \d+ upgrades/.test(text(rest)), "the question");
    assert.equal(gga.Grimoire[5], 50, "nothing is saved yet");
    click(byClass(rest, "tabbed-list__yes")[0]);
    // The game's ripped pages (the last three) aren't on the page.
    await until(() => gga.Grimoire.slice(0, 52).every((level) => level === 0), "every level at 0");
    assert.deepEqual(gga.OptionsListAccount.slice(329, 334), bones);
});

test("grimoire: the bones have a pick of their own, and AFK Bones is a switch", async (t) => {
    keeps(t, gga, "OptionsListAccount");
    const root = await open(GRIMOIRE);
    pick(root, "Bones");
    await until(() => /All 5 bone counts/.test(text(restOf(root))), "the bones, without the switch");
    await new Promise((resolve) => setTimeout(resolve, 20));
    type(field(restOf(root)), 1);
    click(button(restOf(root), "Set all"));
    await until(() => /Lower \d bone counts to 1\?/.test(text(restOf(root))), "the question, of no level");
    click(button(restOf(root), "Cancel"));
    await until(() => button(restOf(root), "Set all"), "the tools again");
    type(field(restOf(root)), 9e9);
    click(button(restOf(root), "Set all"));
    await until(() => gga.OptionsListAccount.slice(329, 334).every((n) => n === 9e9), "every kind of bone");
    const { switches } = await pressOne(root, "AFK Bones");
    await switches.Unlocked.box.listeners.change({ target: { checked: false } });
    await until(() => gga.OptionsListAccount[367] === 0, "AFK Bones off");
});

// ---- Compass -----------------------------------------------------------------------------------------------------

// Before the other Compass tests: their pages stay open, and would read again too.
test("medallions: a read asked for while two switches save waits for both", async (t) => {
    keeps(t, gga.Compass, 3);
    const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
    const root = await open(COMPASS, "Medallions");
    const fetch = globalThis.fetch;
    let release;
    const held = new Promise((resolve) => (release = resolve));
    let reads = 0;
    let saving = false;
    globalThis.fetch = async (url, options) => {
        const body = String(options?.body ?? "");
        if (body.includes("CustomLists.h.RANDOlist[112]")) reads++;
        else if (body.includes("Compass[3]")) {
            saving = true;
            await held;
        }
        return fetch(url, options);
    };
    t.after(() => (globalThis.fetch = fetch));
    const flips = [];
    for (const name of ["Slime", "Sheepie"]) {
        const { switches } = await pressOne(root, name);
        flips.push(switches.Owned.box.listeners.change({ target: { checked: true } }));
    }
    await until(() => saving, "the first switch to reach the game");
    reloadPlace.val = { view: "", page: "" };
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(reads, 0, "no read while a switch saves");
    release();
    await Promise.all(flips);
    await until(() => reads > 0, "the page to read again once both landed");
    assert.ok(["slimeG", "sheep"].every((id) => gga.Compass[3].includes(id)));
});

test("compass: each path is its tab, its list read once, and the dust stands over the open one", async () => {
    const asked = [];
    const real = globalThis.fetch;
    globalThis.fetch = (url, options) => {
        for (const path of ["CompassUpg", "CompassIconz", "Compass[0]"])
            if (
                `${decodeURIComponent(url)} ${options?.body ?? ""}`.includes(`h.${path}`) ||
                `${options?.body}`.includes(`gga.${path}"`)
            )
                asked.push(path);
        return real(url, options);
    };
    let root;
    try {
        root = await open(COMPASS);
    } finally {
        globalThis.fetch = real;
    }
    assert.deepEqual(asked.sort(), ["CompassIconz", "CompassUpg", "Compass[0]"]);
    const dust = ["Stardust", "Moondust", "Solardust", "Cooldust", "Novadust", "Collected"];
    assert.deepEqual(names(paneOf(root, "Elemental")).slice(0, 6), dust);
    click(tab(root, "Fighter"));
    await until(() => names(paneOf(root, "Fighter"))[0] === "Stardust", "the dust on the open path");
    const fighter = gga.CustomLists.h.CompassUpg.filter((def) => def[10] === "1");
    assert.equal(names(paneOf(root, "Fighter")).length, dust.length + fighter.length);
    assert.equal(names(paneOf(root, "Elemental")).includes("Stardust"), false);
    click(tab(root, "Abominations"));
    await until(() => names(paneOf(root, "Abominations"))[0] === "Stardust", "the dust there");
    assert.equal(names(paneOf(root, "Abominations")).length, dust.length + 35, "XXXVI to XLVI are placeholders");
    click(tab(root, "Medallions"));
    await until(() => /medallions/.test(text(restOf(root))), "the medallions' own tools");
    assert.equal(names(paneOf(root, "Medallions")).includes("Stardust"), false);
});

const medallionsOf = () => gga.CustomLists.h.RANDOlist[112];
const flip = async (root, name, on) => {
    const { switches } = await pressOne(root, name);
    return switches.Owned.box.listeners.change({ target: { checked: on } });
};
const readOwned = async (root, name) => (await pressOne(root, name)).switches.Owned.box.attributes.checked;

test("medallions: under their worlds, in the game's order, with the game's names", async () => {
    const pane = paneOf(await open(COMPASS, "Medallions"), "Medallions");
    assert.equal(names(pane).length, medallionsOf().length);
    assert.deepEqual(byClass(pane, "account-section__title").map(text), [
        "World 1",
        "World 2",
        "World 3",
        "World 4",
        "World 5",
        "World 6",
        "Bosses and events",
    ]);
    const world1 = partOf(pane, "World 1");
    assert.equal(names(world1)[0], "Green Mushroom");
    assert.ok(names(world1).includes("Crystal Carrot"), "a world's crystal closes its part of the game's list");
    assert.ok(names(world1).includes("Red Mushroom"), "Birch Enclave fights it");
    assert.ok(names(world1).includes("Bronze Chest"), "the chest's (W1) is the heading's");
    assert.ok(names(partOf(pane, "World 3")).includes("Dilapidated Slush"), "mini3a");
    assert.ok(names(partOf(pane, "Bosses and events")).includes("Baba Yaga"));
    const ids = medallionsOf().filter(
        (id, i, all) => i <= all.indexOf("Crystal0") || ["mushR", "ChestA1", "ChestB1", "ChestC1"].includes(id)
    );
    const owned = ids.filter((id) => gga.Compass[3].includes(id)).length;
    assert.equal(text(byClass(world1, "account-section__note")[0]), `${owned} / ${ids.length}`);
});

test("medallions: a switch adds to the list the game holds then, and takes only its own out", async (t) => {
    keeps(t, gga.Compass, 3);
    const root = await open(COMPASS, "Medallions");
    const before = [...gga.Compass[3]];
    gga.Compass[3] = [...before, "sheep"]; // picked up while the page is open
    await flip(root, "Slime", true);
    await until(() => gga.Compass[3].includes("slimeG"), "the medallion");
    assert.deepEqual([...gga.Compass[3]], [...before, "sheep", "slimeG"], "at the end, as the game adds one");
    assert.equal(await readOwned(root, "Slime"), true);
    await flip(root, "Slime", false);
    await until(() => !gga.Compass[3].includes("slimeG"), "the medallion to go");
    assert.deepEqual([...gga.Compass[3]], [...before, "sheep"]);
});

test("medallions: a world's own Unlock all adds that world's in one write", async (t) => {
    keeps(t, gga.Compass, 3);
    const root = await open(COMPASS, "Medallions");
    const ids = medallionsOf();
    const world2 = [
        ...ids.slice(ids.indexOf("Crystal0") + 1, ids.indexOf("Crystal1") + 1),
        ...["ChestA2", "ChestB2", "ChestC2"],
    ];
    const others = gga.Compass[3].filter((id) => !world2.includes(id));
    pick(root, "World 2");
    const before = writes();
    click(button(restOf(root), "Unlock all"));
    await until(() => world2.every((id) => gga.Compass[3].includes(id)), "World 2's medallions");
    assert.equal(writes() - before, 1);
    assert.deepEqual(
        [...gga.Compass[3]].filter((id) => !world2.includes(id)),
        [...others]
    );
    const note = byClass(partOf(root, "World 2"), "account-section__note")[0];
    await until(() => text(note) === `${world2.length} / ${world2.length}`, "the count");
});

test("medallions: Unlock all takes one press; Lock all asks, and Cancel keeps them", async (t) => {
    keeps(t, gga.Compass, 3);
    const root = await open(COMPASS, "Medallions");
    const rest = restOf(root);
    const ids = medallionsOf();
    click(button(rest, "Unlock all"));
    await until(() => ids.every((id) => gga.Compass[3].includes(id)), "every medallion");
    await until(() => button(rest, "Lock all") && !button(rest, "Lock all").attributes.disabled, "Lock all");
    const before = writes();
    click(button(rest, "Lock all"));
    await until(() => text(rest).includes(`Lock ${ids.length} medallions?`), "the question");
    click(button(rest, "Cancel"));
    await until(() => button(rest, "Lock all"), "the tools again");
    assert.equal(writes(), before);
    click(button(rest, "Lock all"));
    await until(() => text(rest).includes(`Lock ${ids.length} medallions?`), "the question");
    click(byClass(rest, "tabbed-list__yes").find((node) => !hidden(node)));
    await until(() => gga.Compass[3].length === 0, "every medallion locked");
});

// One the character picks up while the page is open: the heading, its tile, its switch and Lock all say the same.
test("medallions: one the game added meanwhile is owned everywhere once another is switched", async (t) => {
    keeps(t, gga.Compass, 3);
    const root = await open(COMPASS, "Medallions");
    const rest = restOf(root);
    gga.Compass[3] = ["sheep"];
    await flip(root, "Slime", true);
    await until(() => gga.Compass[3].length === 2, "the switch");
    assert.equal(await readOwned(root, "Sheepie"), true);
    click(byClass(root, "press-side__close")[0]);
    await until(() => button(rest, "Lock all"), "the tools again");
    click(button(rest, "Lock all"));
    await until(() => text(rest).includes("Lock 2 medallions?"), "both in the question");
    click(byClass(rest, "tabbed-list__yes").find((node) => !hidden(node)));
    await until(() => gga.Compass[3].length === 0, "both locked");
});

// ---- Tesseract ---------------------------------------------------------------------------------------------------

test("map bonuses: each map once, without the game's placeholders; kills save and the sums go", async (t) => {
    keeps(t, gga.MapBon, 1);
    const root = await open(TESSERACT, "Map Bonuses");
    const pane = paneOf(root, "Map Bonuses");
    assert.equal(
        names(pane).some((name) => ["Z", "Unused", "PlayerSelect"].includes(name)),
        false
    );
    const name = String(gga.CustomLists.h.MapDispName[1]).replace(/_/g, " ");
    const { rows, tile } = await pressOne(root, name);
    gga.DNSM.h.ArcMultBon = [75];
    save(rows.EXP, 4000);
    await until(() => gga.MapBon[1][1] === 4000, "the kills");
    await until(() => gga.DNSM.h.ArcMultBon === undefined, "the game's sums to go");
    const sum = gga.MapBon[1].slice(0, 3).reduce((all, n) => all + Number(n), 0);
    await until(() => text(tile).includes(sum.toLocaleString("en-US")), "the tile to count all three");
});

test("map bonuses: one number goes on all three crystals of every map, or of one world's", async (t) => {
    keeps(t, gga, "MapBon");
    const root = await open(TESSERACT, "Map Bonuses");
    const rest = restOf(root);
    pick(root, "World 2");
    const [one, two] = [structuredClone(gga.MapBon[1]), gga.MapBon[51]];
    type(field(rest), 99000000);
    click(button(rest, "Set all"));
    await until(() => two.slice(0, 3).every((kills) => kills === 99000000), "World 2's maps");
    assert.deepEqual(gga.MapBon[1], one, "World 1 stays");
    await until(() => !button(rest, "Set all").attributes.disabled, "the save to end");
    pick(root, "All");
    await new Promise((resolve) => setTimeout(resolve, 20));
    type(field(rest), 5);
    click(button(rest, "Set all"));
    await until(
        () => /Lower \d+ /.test(text(rest)),
        () => `the question: ${text(rest)}`
    );
    assert.equal(two[0], 99000000);
});

test("an undo of a Grimoire level or a map bonus clears the game's total built from it", async (t) => {
    const { withAction } = await importRepo("src/ui/services/changeLog.js");
    const { writeVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    keeps(t, gga, "Grimoire");
    keeps(t, gga.MapBon, 1);
    const [level, kills] = [gga.Grimoire[1], gga.MapBon[1][0]];
    for (const [path, value, cache] of [
        ["Grimoire[1]", level + 1, "GrimoireTotLV"],
        ["MapBon[1][0]", kills + 1, "ArcMultBon"],
    ]) {
        await withAction({ label: path }, () => writeVerified(path, value));
        const [action] = (await fetchChanges()).actions;
        gga.DNSM.h[cache] = 99;
        await undoAction(action.id);
        assert.equal(gga.DNSM.h[cache], undefined, `${cache} is cleared`);
    }
    assert.equal(gga.Grimoire[1], level);
    assert.equal(gga.MapBon[1][0], kills);
});
