// #470: a page's reload (an Undo in History, a write that landed in part, a page shown again after a settings change)
// waits for the row edits the page has queued or running, so each edit lands and the reload reads after them. Each
// test: two edits, the second queued behind the first, then a reload asked for while the first still writes.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
    importRepo,
    loadUi,
    pressDim,
    pressedRow,
    pressOne,
    until,
    pressField,
    pressNamed,
} from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const gga = game.gga;
const ola = gga.OptionsListAccount;
const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");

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
const inputs = (row) => elements(row).filter((node) => node.nodeName === "input");
// A value shows in its field (VanJS writes a bound value to the attribute here).
const fieldValue = (row) => String(inputs(row)[0]?.attributes.value ?? "");
const rowName = (row) => text(byClass(row, "account-row__name")[0]);
const saveState = (row) => classes(byClass(row, "save-state")[0] ?? { attributes: {} });
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );
const switchOf = (row) => elements(row).find((node) => node.attributes.role === "switch");
const wordsOf = (row) => text(byClass(row, "state-switch__words")[0]);
const isOn = (row) => Boolean(switchOf(row).attributes.checked);
// Presses each in turn: what a page shows on the right for it.
const pressAll = async (root, names) => {
    const rows = [];
    for (const name of names) {
        await until(() => pressedRow(root, name), `${name} on the right`);
        rows.push(pressedRow(root, name));
    }
    return rows;
};
const tileNames = (root) => byClass(root, "press-tile").map((tile) => text(byClass(tile, "press-tile__name")[0]));

async function openPage(file, ready) {
    const root = (await importRepo(file)).default.component();
    await until(() => ready(root) && pageRead(root), `${file} to load`);
    return root;
}

// The player types a value and presses Enter; resolves once the row says how its save went.
const commit = (row, value) => {
    const [input] = inputs(row);
    input.value = String(value);
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    return until(() => /save-state--(success|error)/.test(saveState(row)), `${rowName(row)}'s save`);
};
// The player flips a switch: the browser has already moved the box, then reports the change.
const flip = (row, on) => switchOf(row).listeners.change({ target: { checked: on } });

// `first()` starts an edit; once its write waits on the game, `second()` starts another (it waits its turn behind the
// first) and a reload is asked for, as an Undo in History does. Writes then land. `afterWrites` runs once the
// `writes`th write (the second edit's last) landed: what it changes in the game shows only once the page reads after
// both edits. Returns the reads made
// while a write was still running, of the game paths `pageReads` names (the page's load reads them): a reload that
// waits makes none.
async function reloadDuringTwoEdits(t, { first, second, afterWrites = () => {}, writes = 2, pageReads }) {
    const realFetch = globalThis.fetch;
    let open;
    const gate = new Promise((resolve) => (open = resolve));
    let writing = 0;
    let written = 0;
    const readsWhileWriting = [];
    globalThis.fetch = async (url, options) => {
        if (!/\/game\/gga\/(write|delete)/.test(String(url))) {
            // Only this page's reads: a page an earlier test opened also reads again at the reload.
            const body = String(options?.body ?? "");
            if (writing && pageReads.some((path) => body.includes(`"${path}"`))) readsWhileWriting.push(body);
            return realFetch(url, options);
        }
        writing++;
        try {
            await gate;
            return await realFetch(url, options);
        } finally {
            writing--;
            if (++written === writes) afterWrites();
        }
    };
    t.after(() => {
        globalThis.fetch = realFetch;
        open();
    });

    const one = first();
    await until(() => writing > 0, "the first edit's write to reach the game");
    const two = second();
    reloadPlace.val = { view: "", page: "" };
    await new Promise((resolve) => setTimeout(resolve, 20)); // VanJS runs the page's reload watch on a later turn
    open();
    await Promise.all([one, two]);
    return readsWhileWriting;
}

test("Player Levels: a reload asked for while two level edits save waits for both, then reads", async (t) => {
    const before = gga.Lv0.slice();
    t.after(() => gga.Lv0.splice(0, before.length, ...before));
    // A skill's level is Lv0[its place in SkillNames + 1].
    const skills = ["Mining", "Smithing", "Chopping"];
    const [a, b, c] = skills.map((skill) => gga.CustomLists.h.SkillNames.indexOf(skill) + 1);
    const root = await openPage("src/ui/pages/account/player/1-levels.js", (r) => pressedRow(r, "Chopping level"));
    const [first, second, third] = await Promise.all(
        skills.map(async (skill) => {
            await until(() => pressedRow(root, `${skill} level`), `${skill} on the right`);
            return pressedRow(root, `${skill} level`);
        })
    );
    const [one, two] = [before[a] + 3, before[b] + 4];

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => commit(first, one),
        second: () => commit(second, two),
        afterWrites: () => (gga.Lv0[c] = before[c] + 5), // the game moved on
        pageReads: ["gga.Lv0"],
    });
    await until(() => fieldValue(third) === String(before[c] + 5), "the reload to read after both edits");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.match(saveState(first), /save-state--success/);
    assert.match(saveState(second), /save-state--success/, "the queued edit isn't refused");
    assert.deepEqual([gga.Lv0[a], gga.Lv0[b]], [one, two], "both levels landed");
    assert.equal(fieldValue(first), String(one), "the reload shows what the edits saved");
    assert.equal(fieldValue(second), String(two));
});

// The second edit joins the row's save loop instead of the page's queue: between the two writes the page has nothing
// queued, and a reload that started there would make the row read as unavailable, so its second value never saved.
test("Player Levels: two edits on one row both save when a reload is asked for between them", async (t) => {
    const before = gga.Lv0.slice();
    t.after(() => gga.Lv0.splice(0, before.length, ...before));
    const a = gga.CustomLists.h.SkillNames.indexOf("Mining") + 1;
    const root = await openPage("src/ui/pages/account/player/1-levels.js", (r) => pressedRow(r, "Mining level"));
    const row = pressedRow(root, "Mining level");
    const [one, two] = [before[a] + 3, before[a] + 4];

    await reloadDuringTwoEdits(t, {
        first: () => commit(row, one),
        second: () => commit(row, two),
        pageReads: ["gga.Lv0"],
    });
    await until(
        () => gga.Lv0[a] === two,
        () => `the second edit to land (level ${gga.Lv0[a]}, want ${two})`,
        2000
    );
    await until(() => fieldValue(row) === String(two), "the row to show the second edit");
});

test("Bribes: a reload asked for while two switches save waits for both, then reads", async (t) => {
    const bribes = gga.BribeStatus;
    const before = bribes.slice();
    t.after(() => bribes.splice(0, before.length, ...before));
    bribes.splice(0, 4, 1, 1, 0, 0);
    const root = await openPage("src/ui/pages/world-1/bribes/bribes.js", (r) => pressedRow(r, "Insider Trading"));
    const [owned, first, second] = await pressAll(root, [
        "Insider Trading", // bribe 0
        "Mandatory Fire Sale",
        "Sleeping on the Job",
    ]);

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        afterWrites: () => (bribes[0] = 0),
        pageReads: ["gga.BribeStatus"],
    });
    await until(() => !isOn(owned), "the reload to read after both edits");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.deepEqual(bribes.slice(2, 4), [1, 1], "both flips landed");
    assert.equal(isOn(first), true);
    assert.equal(isOn(second), true);
});

test("Event Shop: a reload asked for while two switches save waits for both, then reads", async (t) => {
    const before = ola[311];
    t.after(() => (ola[311] = before));
    const root = await openPage(
        "src/ui/pages/account/event-shop/event-shop.js",
        (r) => byClass(r, "press-tile").length > 2
    );
    const [first, second, third] = await pressDim(root, 3);
    // The third item off, by its letter (the list is in the game's order).
    const letters = gga.Number2Letter;
    const thirdLetter = letters.filter((letter) => !String(before).includes(letter))[2];

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        afterWrites: () => (ola[311] += thirdLetter),
        pageReads: ["gga.OptionsListAccount[311]"],
    });
    await until(() => wordsOf(third) === "Owned", "the reload to read after both edits");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(String(ola[311]).length, String(before).length + 3, "both flips landed");
    assert.equal(wordsOf(first), "Owned");
    assert.equal(wordsOf(second), "Owned");
});

test("Stamps: a reload asked for while two exalted switches save waits for both, then reads", async (t) => {
    const before = gga.Compass[4];
    t.after(() => (gga.Compass[4] = before));
    const root = await openPage("src/ui/pages/world-1/stamps/stamps.js", (r) => pressedRow(r, "Sword Stamp"));
    // Not exalted, in the first page's order: codes _0, _2 and _3 (_1 is exalted).
    const [first, second, third] = await pressAll(root, ["Sword Stamp", "Mana Stamp", "Tomahawk Stamp"]);

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        afterWrites: () => (gga.Compass[4] = [...gga.Compass[4], "_3"]),
        pageReads: ["gga.StampLevel"],
    });
    await until(() => isOn(third), "the reload to read after both edits");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.ok(
        ["_0", "_2"].every((code) => gga.Compass[4].includes(code)),
        "both flips landed"
    );
    assert.equal(isOn(first), true);
    assert.equal(isOn(second), true);
});

test("Bubbles: a reload asked for while two Prisma switches save waits for both, then reads", async (t) => {
    const before = ola[384];
    t.after(() => (ola[384] = before));
    ola[384] = "0";
    const root = await openPage("src/ui/pages/world-2/alchemy/1-bubbles.js", (r) => tileNames(r).length > 2);
    // The orange cauldron's first three bubbles: codes _0, _1 and _2.
    const [first, second, third] = await pressAll(root, tileNames(root).slice(0, 3));

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        afterWrites: () => (ola[384] += ",_2"),
        pageReads: ["gga.CauldronInfo"],
    });
    await until(() => isOn(third), "the reload to read after both edits");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.ok(
        ["_0", "_1"].every((code) => String(ola[384]).split(",").includes(code)),
        "both flips landed"
    );
    assert.equal(isOn(first), true);
    assert.equal(isOn(second), true);
});

test("Islands: a reload asked for while two island switches save waits for both, then reads", async (t) => {
    const before = ola[169];
    t.after(() => (ola[169] = before));
    ola[169] = "";
    const root = await openPage("src/ui/pages/world-2/islands/islands.js", (r) => pressedRow(r, "Crystal Island"));
    const [first, second, third] = await pressAll(root, ["Trash Island", "Rando Island", "Crystal Island"]);

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        afterWrites: () => (ola[169] += "b"),
        pageReads: ["gga.OptionsListAccount"],
    });
    await until(() => isOn(third), "the reload to read after both edits");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.ok(
        ["_", "a"].every((token) => String(ola[169]).includes(token)),
        "both flips landed"
    );
    assert.equal(isOn(first), true);
    assert.equal(isOn(second), true);
});

test("Weekly Bosses: a reload asked for while two skin switches save waits for both, then reads", async (t) => {
    const weekly = gga.WeeklyBoss.h;
    const locked = Object.keys(weekly).filter((key) => key.startsWith("UI_") && Number(weekly[key]) === 0);
    t.after(() => locked.forEach((key) => (weekly[key] = 0)));
    assert.ok(locked.length > 2, "three locked skins in the fake game");
    const root = await openPage("src/ui/pages/world-2/weekly-bosses/weekly-bosses.js", (r) => tileNames(r).length > 4);
    // After the trophies and the game's own bar: the skins, whose keys are in the same order.
    const skins = Object.keys(weekly).filter((key) => key.startsWith("UI_"));
    const names = tileNames(root).slice(2);
    const [first, second, third] = await pressAll(
        root,
        locked.slice(0, 3).map((key) => names[skins.indexOf(key)])
    );
    let landed = 0;

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        afterWrites: () => {
            landed = locked.filter((key) => Number(weekly[key]) === 1).length;
            locked.forEach((key) => (weekly[key] = 1)); // the game unlocked every skin
        },
        pageReads: ["gga.WeeklyBoss"],
    });
    await until(() => isOn(third), "the reload to read after both edits");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(landed, 2, "both flips landed");
});

test("Hat Rack: a reload asked for while two hat switches save waits for both", async (t) => {
    const before = { rack: gga.Spelunk[46], slab: gga.Cards[1] };
    t.after(() => {
        gga.Spelunk[46] = before.rack;
        gga.Cards[1] = before.slab;
    });
    gga.Spelunk[46] = [];
    gga.Cards[1] = [];
    const root = await openPage(
        "src/ui/pages/world-3/hat-rack/hat-rack.js",
        (r) => byClass(r, "press-tile").length > 1
    );
    const tiles = byClass(root, "press-tile").slice(0, 2);
    const [one, two] = tiles.map((tile) => tile.attributes["data-search"].split(" ").at(-1));
    const flips = [];
    for (const tile of tiles) {
        const { box } = (await pressOne(root, text(byClass(tile, "press-tile__name")[0]))).switches["On rack"];
        flips.push(() => box.listeners.change({ target: { checked: true } }));
    }
    const isOn = (tile) => !classes(tile).includes("is-bare");

    // Each flip writes the hat, the rack's length and the Slab; each change then reads the rack itself.
    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: flips[0],
        second: flips[1],
        pageReads: ["gga.Spelunk[46]"],
    });
    await until(() => isOn(tiles[1]), "the second hat to show");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.deepEqual([...gga.Spelunk[46]], [one, two], "both flips landed");
    assert.ok(isOn(tiles[0]));
});

test("Construction Buildings: a reload asked for while two level edits save waits for both, then reads", async (t) => {
    const before = gga.TowerInfo.slice();
    t.after(() => gga.TowerInfo.splice(0, before.length, ...before));
    const count = 27; // TowerInfo[i + 27] is building i's pending copy
    for (const i of [0, 1, 2]) gga.TowerInfo[i] = gga.TowerInfo[i + count] = 3;
    const names = [0, 1, 2].map((i) => gga.CustomLists.h.TowerInfo[i][0].replace(/_/g, " "));
    const root = await openPage(
        "src/ui/pages/world-3/construction/1-buildings.js",
        (r) => byClass(r, "press-tile").length > 2
    );
    const [first, second, third] = [
        await pressField(root, names[0]),
        await pressField(root, names[1]),
        await pressField(root, names[2]),
    ];

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => commit(first, 10),
        second: () => commit(second, 11),
        afterWrites: () => (gga.TowerInfo[2] = gga.TowerInfo[2 + count] = 12),
        pageReads: ["gga.TowerInfo"],
    });
    await until(() => fieldValue(third) === "12", "the reload to read after both edits");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.deepEqual([gga.TowerInfo[0], gga.TowerInfo[1]], [10, 11], "both levels landed");
    assert.equal(fieldValue(first), "10");
    assert.equal(fieldValue(second), "11");
});

test("Armor Smithy: a reload asked for while two set switches save waits for both", async (t) => {
    const before = ola[379];
    t.after(() => (ola[379] = before));
    ola[379] = "0";
    const root = await openPage(
        "src/ui/pages/world-3/armor-smithy/armor-smithy.js",
        (r) => byClass(r, "press-tile").length > 1
    );
    const [first, second] = [await pressNamed(root, "Copper Set"), await pressNamed(root, "Iron Set")];
    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        pageReads: ["gga.OptionsListAccount[379]"],
    });
    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(ola[379], "0,COPPER_SET,IRON_SET", "both flips landed");
    const dim = () => byClass(root, "press-tile").filter((tile) => byClass(tile, "is-bare").includes(tile));
    await until(() => dim().length === byClass(root, "press-tile").length - 2, "both pictures to show it");
});

test("Slab: a reload asked for while two item switches save waits for both", async (t) => {
    const before = gga.Cards[1];
    t.after(() => (gga.Cards[1] = before));
    gga.Cards[1] = [...before];
    const root = await openPage("src/ui/pages/world-5/slab/slab.js", (r) => paneOf(r, "slab"));
    const tiles = byClass(paneOf(root, "slab"), "press-tile").filter(isOff).slice(0, 2);
    const nameOf = (tile) => text(byClass(tile, "press-tile__name")[0]);
    const first = await switchOn(root, tiles[0], nameOf(tiles[0]));
    const second = await switchOn(root, tiles[1], nameOf(tiles[1]));

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        pageReads: ["gga.Cards[1]"],
    });

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(gga.Cards[1].length, before.length + 2, "both flips landed");
    await until(() => !tiles.some(isOff), "both pictures to show it");
});

// ---- Worlds 4 to 7 -------------------------------------------------------------------------------------------------

// A tab's pane on a page with tabs.
const paneOf = (root, tab) => elements(root).find((node) => node.attributes["data-tab"] === tab);
// Puts `list[index]` back after the test, and starts it at `start`.
const keep = (t, list, index, start) => {
    const before = list[index];
    t.after(() => (list[index] = before));
    list[index] = start;
};

// The Cape Vine with two capes that aren't on it, each with its switch on the right.
const twoCapes = async () => {
    const file = "src/ui/pages/world-4/cape-vine/cape-vine.js";
    const root = await openPage(file, (r) => byClass(r, "press-tile").length > 1);
    const isOff = (tile) => classes(tile).includes("is-bare");
    const tiles = byClass(root, "press-tile").filter(isOff).slice(0, 2);
    const flips = [];
    for (const tile of tiles) {
        const { box } = (await pressOne(root, text(byClass(tile, "press-tile__name")[0]))).switches["On vine"];
        flips.push(() => box.listeners.change({ target: { checked: true } }));
    }
    return { root, flips, on: (i) => !isOff(tiles[i]) };
};

test("Cape Vine: a reload asked for while two cape switches save waits for both", async (t) => {
    keep(t, gga.Spelunk, 54, []);
    const { flips, on } = await twoCapes();
    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: flips[0],
        second: flips[1],
        pageReads: ["gga.Spelunk[54]"],
    });
    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(new Set(gga.Spelunk[54]).size, 2, "both flips landed");
    await until(() => on(0) && on(1), "both pictures to show it");
});

const clickOn = (node) =>
    (node.listeners.click ?? node.onclick)({ preventDefault() {}, currentTarget: node, target: node });
const buttonIn = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);

test("Sailing: a reload asked for while two captain removals run waits for both", async (t) => {
    const before = gga.Captains.map((captain) => [...captain]);
    t.after(() => (gga.Captains = before.map((captain) => [...captain])));
    const tile = (r, name) =>
        byClass(r, "press-tile").find((node) => text(byClass(node, "press-tile__name")[0]) === name);
    const root = await openPage("src/ui/pages/world-5/sailing/sailing.js", (r) => tile(r, "Captain 8"));
    // Captains 7 and 8 sail no boat on the fake game (boats take captains 1 to 6).
    const removeOf = async (name) => {
        const right = await pressNamed(root, name);
        clickOn(buttonIn(right, "Remove captain"));
        await until(() => buttonIn(right, "Remove it"), "the question");
        return buttonIn(right, "Remove it");
    };
    // A question goes once another thing is pressed, so the second is asked once the first is answered.
    const eight = await removeOf("Captain 8");
    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => clickOn(eight),
        second: async () => {
            clickOn(await removeOf("Captain 7"));
        },
        pageReads: ["gga.Captains"],
    });
    assert.deepEqual(readsWhileWriting, [], "the reload waited for both removals");
    await until(() => gga.Captains[6][0] === -1 && gga.Captains[7][0] === -1, "both removals to land");
    await until(() => !tile(root, "Captain 7") && !tile(root, "Captain 8"), "both to go");
});

// One Gaming page for its three tests: a page opened before reads again at the reload too, and isn't busy.
let gaming = null;
// It reads the game again, so it shows what the test set.
const openGaming = async () => {
    if (!gaming)
        return (gaming = await openPage("src/ui/pages/world-5/gaming/gaming.js", (r) => paneOf(r, "superbits")));
    const refresh = elements(gaming).find((node) => node.nodeName === "button" && text(node).trim() === "Refresh");
    await refresh.listeners.click({ preventDefault() {}, currentTarget: refresh, target: refresh });
    return gaming;
};

/** The switch of one of a tab's tiles, on the right once it is pressed. */
const switchOn = async (root, tile, named) => {
    clickOn(tile);
    const own = () =>
        byClass(root, "press-side__one").find((one) => text(byClass(one, "press-head__name")[0]).trim() === named);
    await until(own, named);
    return byClass(own(), "press-switch")[0];
};
const isOff = (tile) => classes(tile).includes("is-bare");

test("Gaming: a reload asked for while two Log Book counts save waits for both", async (t) => {
    keep(t, gga.Gaming, 11, "");
    const root = await openGaming();
    const [first, second] = [await pressField(root, "Plant 1"), await pressField(root, "Fungi")];
    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => commit(first, 1),
        second: () => commit(second, 2),
        pageReads: ["gga.Gaming"],
    });
    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(String(gga.Gaming[11]).slice(0, 2), "ab", "both counts landed");
    await until(() => fieldValue(first) === "1" && fieldValue(second) === "2", "both rows to show it");
});

test("Gaming: a reload asked for while two Rat King crowns save waits for both", async (t) => {
    keep(t, gga.Research, 11, []);
    const root = await openGaming();
    // Two plants' base-form crowns.
    const crowns = byClass(paneOf(root, "ratking"), "press-tile").filter((tile) => /^Base form/.test(text(tile)));
    const first = await switchOn(root, crowns[0], "Plant 1 Base form");
    const second = await switchOn(root, crowns[1], "Fungi Base form");
    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        pageReads: ["gga.Gaming[14]"],
    });
    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(gga.Research[11].length, 2, "both flips landed");
    await until(() => !isOff(crowns[0]) && !isOff(crowns[1]), "both pictures to show it");
});

test("Gaming: a reload asked for while two superbits save waits for both", async (t) => {
    keep(t, gga.Gaming, 12, "");
    const root = await openGaming();
    const bits = byClass(paneOf(root, "superbits"), "press-tile").slice(2, 4);
    const nameOf = (tile) => text(byClass(tile, "press-tile__name")[0]);
    const first = await switchOn(root, bits[0], nameOf(bits[0]));
    const second = await switchOn(root, bits[1], nameOf(bits[1]));
    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        pageReads: ["gga.Gaming[12]"],
    });
    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(String(gga.Gaming[12]).length, 2, "both flips landed");
    await until(() => !bits.some(isOff), "both names to show it");
});

test("Villagers: a reload asked for while two schematic switches save waits for both", async (t) => {
    const before = gga.Holes[13].slice();
    t.after(() => gga.Holes[13].splice(0, before.length, ...before));
    const root = await openPage("src/ui/pages/world-5/hole/1-villagers.js", (r) => paneOf(r, "engineer"));
    const tiles = byClass(paneOf(root, "engineer"), "press-tile").filter(isOff).slice(0, 2);
    const nameOf = (tile) => text(byClass(tile, "press-tile__name")[0]);
    const first = await switchOn(root, tiles[0], nameOf(tiles[0]));
    const second = await switchOn(root, tiles[1], nameOf(tiles[1]));
    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        pageReads: ["gga.Holes"],
    });
    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(gga.Holes[13].filter((value, i) => value !== before[i]).length, 2, "both flips landed");
    await until(() => !tiles.some(isOff), "both pictures to show it");
});

// Review of #485: a bulk action that landed in part read the page again at once, beside the switch queued behind it.
test("Villagers: the read after an Unlock all that failed waits for a switch flipped meanwhile", async (t) => {
    const before = gga.Holes[13].slice();
    t.after(() => gga.Holes[13].splice(0, before.length, ...before));
    gga.Holes[13].fill(0);
    const root = await openPage("src/ui/pages/world-5/hole/1-villagers.js", (r) => paneOf(r, "engineer"));
    const [tile] = byClass(paneOf(root, "engineer"), "press-tile");
    const row = await switchOn(root, tile, text(byClass(tile, "press-tile__name")[0]));
    clickOn(tile); // pressed again it goes, and what changes all stands there
    clickOn(elements(root).find((node) => node.attributes.role === "tab" && text(node).trim() === "Engineer"));
    await until(() => buttonIn(root, "Unlock all"), "the Engineer's own");
    const realFetch = globalThis.fetch;
    let failBulk, landFlip;
    const bulkGate = new Promise((resolve) => (failBulk = resolve));
    const flipGate = new Promise((resolve) => (landFlip = resolve));
    let writes = 0;
    let flipWriting = false;
    // From Unlock all failing until the switch landed: a read of the page then may answer from before the switch.
    let watching = false;
    const readsWhileWriting = [];
    globalThis.fetch = async (url, options) => {
        if (!/\/game\/gga\/(write|delete)/.test(String(url))) {
            if (watching && String(options?.body ?? "").includes('"gga.Holes"')) readsWhileWriting.push(options.body);
            return realFetch(url, options);
        }
        if (++writes === 1) {
            await bulkGate;
            throw new Error("The game didn't answer");
        }
        flipWriting = true;
        try {
            await flipGate;
            return await realFetch(url, options);
        } finally {
            flipWriting = false;
            watching = false;
        }
    };
    t.after(() => {
        globalThis.fetch = realFetch;
        failBulk();
        landFlip();
    });

    clickOn(buttonIn(root, "Unlock all"));
    await until(() => writes === 1, "Unlock all's write to reach the game");
    flip(row, true);
    watching = true;
    failBulk();
    await until(() => flipWriting, "the switch's write, once Unlock all failed");
    await new Promise((resolve) => setTimeout(resolve, 30)); // a read that doesn't wait starts by now
    landFlip();
    await until(() => !isOff(tile), "the picture to show it");
    assert.deepEqual(readsWhileWriting, [], "the read waited for the switch");
});

// Review of #485: Refresh read at once while a switch's save was queued or running.
test("Cape Vine: Refresh waits while a cape switch saves", async (t) => {
    keep(t, gga.Spelunk, 54, []);
    const { root, flips, on } = await twoCapes();
    const refresh = buttonIn(root, "Refresh");
    const disabled = () => {
        const value = refresh.attributes.disabled;
        return Boolean(typeof value === "function" ? value() : value);
    };
    const realFetch = globalThis.fetch;
    let land;
    const gate = new Promise((resolve) => (land = resolve));
    let writing = false;
    globalThis.fetch = async (url, options) => {
        if (!/\/game\/gga\/write/.test(String(url))) return realFetch(url, options);
        writing = true;
        await gate;
        return realFetch(url, options);
    };
    t.after(() => {
        globalThis.fetch = realFetch;
        land();
    });
    flips[0]();
    await until(() => writing, "the switch's write to reach the game");
    await until(disabled, "Refresh to wait");
    land();
    await until(() => on(0) && !disabled(), "the save to land and Refresh to come back");
});

// Two of World 6's pictures whose switch is off, each with it on the right, flipped one after the other.
for (const [page, file, tab, label, list, path] of [
    ["Farming", "farming/farming.js", "Exotic Market", "Organic", [gga.Spelunk, 50, []], "gga.Spelunk[50]"],
    ["Sneaking", "sneaking/1-sneaking.js", "Jade Emporium", "Bought", [gga.Ninja[102], 9, ""], "gga.Ninja[102][9]"],
    ["Summoning", "summoning/1-summoning.js", "Battles", "Won", [gga.Summon, 1, []], "gga.Summon[1]"],
])
    test(`${page}: a reload asked for while two ${label} switches save waits for both`, async (t) => {
        keep(t, ...list);
        const root = await openPage(`src/ui/pages/world-6/${file}`, (r) => byClass(r, "press-tile").length > 1);
        const tabNode = elements(root).find((node) => node.attributes.role === "tab" && text(node) === tab);
        tabNode.listeners.click({});
        const pane = elements(root).find((node) => node.attributes.id === tabNode.attributes["aria-controls"]);
        const tiles = byClass(pane, "press-tile");
        const boxes = [];
        for (const tile of tiles) {
            if (boxes.length === 2) break;
            const { switches } = await pressOne(root, text(byClass(tile, "press-tile__name")[0]));
            if (switches[label]) boxes.push(switches[label].box);
        }
        const readsWhileWriting = await reloadDuringTwoEdits(t, {
            first: () => boxes[0].listeners.change({ target: { checked: true } }),
            second: () => boxes[1].listeners.change({ target: { checked: true } }),
            pageReads: [path],
        });
        const [holder, key] = list;
        await until(() => holder[key].length === 2, "both flips to land");
        assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    });

// World 7's pages of pictures: two of them that are off, each with its switch on the right.
const tileName = (tile) => text(byClass(tile, "press-tile__name")[0]);
const isBare = (tile) => classes(tile).includes("is-bare");
const offOnes = async (file, label, offWord, tab = null) => {
    const root = await openPage(`src/ui/pages/world-7/${file}`, (r) => byClass(r, "press-tile").length > 1);
    if (tab)
        elements(root)
            .find((node) => node.attributes.role === "tab" && text(node) === tab)
            .listeners.click();
    const off = byClass(root, "press-tile").filter((tile) => isBare(tile) && text(tile).endsWith(offWord));
    const boxes = [];
    for (const tile of off.slice(0, 2)) boxes.push((await pressOne(root, tileName(tile))).switches[label].box);
    return {
        first: () => boxes[0].listeners.change({ target: { checked: true } }),
        second: () => boxes[1].listeners.change({ target: { checked: true } }),
        show: () => until(() => !off.slice(0, 2).some(isBare), "both pictures to show it"),
    };
};

test("Trophies: a reload asked for while two trophy switches save waits for both", async (t) => {
    const before = gga.Spelunk[16].slice();
    t.after(() => (gga.Spelunk[16] = before));
    gga.Spelunk[16] = before.map(() => -1);
    const { first, second, show } = await offOnes("gallery/1-trophy.js", "In gallery", "Not in");
    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first,
        second,
        pageReads: ["gga.Spelunk[16]"],
    });
    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(gga.Spelunk[16].filter((slot) => slot !== -1).length, 2, "both flips landed");
    await show();
});

test("Menagerie: a reload asked for while two unlock switches save waits for both", async (t) => {
    const before = structuredClone(gga.Menagerie);
    t.after(() => gga.Menagerie.splice(0, gga.Menagerie.length, ...before));
    const { first, second, show } = await offOnes("menagerie/menagerie.js", "Unlocked", "Locked", "Unlocks");
    const readsWhileWriting = await reloadDuringTwoEdits(t, { first, second, pageReads: ["gga.Menagerie"] });
    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    await show();
    assert.notDeepEqual(gga.Menagerie, before, "the flips landed");
});

test("Spelunking Caves: a reload asked for while two object switches save waits for both", async (t) => {
    const before = gga.Spelunk[6];
    t.after(() => (gga.Spelunk[6] = before));
    gga.Spelunk[6] = [...before];
    const { first, second, show } = await offOnes("spelunking/1-caves.js", "Discovered", "Not found");
    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first,
        second,
        pageReads: ["gga.Spelunk[1]"],
    });
    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(gga.Spelunk[6].length, before.length + 2, "both flips landed");
    await show();
});
