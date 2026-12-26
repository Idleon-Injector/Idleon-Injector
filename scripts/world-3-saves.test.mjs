// World 3 page saves on the fake game, driven through the listeners a player triggers: a save goes to the
// character it was asked for, and a bulk set reaches every row, including one the game changed after the page
// read it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressField, pressNamed, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const gga = game.gga;
const db = gga.PlayerDATABASE.h;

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
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const tiles = (root) => byClass(root, "press-tile");
const tileName = (tile) => text(byClass(tile, "press-tile__name")[0]).trim();
const hasTiles = (root) => tiles(root).length > 0;
// The page's first picture, pressed: the row of its level.
const firstRow = (root) => pressField(root, tileName(tiles(root)[0]));
const valueIn = (input) => String(input.attributes.value ?? input.value);
const saveState = (row) => classes(byClass(row, "save-state")[0] ?? { attributes: {} });
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );

async function openPage(file, ready) {
    const root = (await importRepo(file)).default.component();
    await until(() => ready(root) && pageRead(root), `${file} to load`);
    return root;
}

const type = (input, value) => {
    input.value = String(value);
    input.listeners.input({ target: input });
};
const enter = (row, input) => row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
const saved = (row) => /save-state--(success|error)/.test(saveState(row));
// Reset all takes levels away, so it asks in the tray first; the answer there resets them.
const resetAll = (root) => {
    const reset = button(root, "Reset all");
    reset.listeners.click({ currentTarget: reset, preventDefault() {} });
    const yes = byClass(root, "tabbed-list__yes")[0];
    yes.listeners.click({ currentTarget: yes, preventDefault() {} });
};

// Record each write-many's paths; with `fail`, the game answers it with an error.
function watchWrites({ fail = false } = {}) {
    const realFetch = globalThis.fetch;
    const paths = [];
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("write-many")) return realFetch(url, options);
        paths.push(...JSON.parse(options.body).writes.map((write) => write.path));
        return fail ? new Response("{}", { status: 500 }) : realFetch(url, options);
    };
    return { paths, restore: () => (globalThis.fetch = realFetch) };
}

// The game's character switch: the one in play goes to PlayerDATABASE, the next one's copies go live.
const switchTo = (name) => {
    const from = gga.UserInfo[0];
    db[from].h.PldTraps = structuredClone(gga.PlacedTraps);
    db[from].h.PlayerStuff = structuredClone(gga.PlayerStuff);
    gga.PlacedTraps = structuredClone(db[name].h.PldTraps);
    gga.PlayerStuff = structuredClone(db[name].h.PlayerStuff);
    gga.UserInfo[0] = name;
};

test("Traps refuses a save or Finish once another character is in play, and writes nothing", async (t) => {
    const first = gga.UserInfo[0];
    t.after(() => switchTo(first));
    const root = await openPage("src/ui/pages/world-3/traps/traps.js", hasTiles);
    const other = gga.GetPlayersUsernames.find((name) => name !== first);
    switchTo(other);
    const liveBefore = structuredClone(gga.PlacedTraps);
    const storedBefore = structuredClone(db[first].h.PldTraps);

    const [name, second] = tiles(root).map(tileName);
    const row = await pressField(root, name, "Amount");
    type(inputs(row)[0], 99);
    enter(row, inputs(row)[0]);
    await until(() => saved(row), "the trap save to end");
    assert.match(saveState(row), /save-state--error/);
    assert.match(text(row), /Character changed\. Refresh\./);

    const finishRow = byClass(await pressNamed(root, second, second === name ? 1 : 0), "press-switch")[0];
    const finish = button(finishRow, "Finish");
    finish.listeners.click({ preventDefault() {}, currentTarget: finish });
    await until(() => classes(finish).includes("account-btn--error"), "Finish to be refused");
    // The reason stays beside the button, not just "failed".
    const saysWhy = (node) => /Character changed\. Refresh\./.test(text(node));
    await until(() => saysWhy(finishRow), "Finish to say why it was refused");
    await until(() => tiles(root).filter((tile) => /Not saved/.test(text(tile))).length === 2, "both traps to say so");

    const finishAll = button(root, "Finish all");
    finishAll.listeners.click({ preventDefault() {}, currentTarget: finishAll });
    const tray = byClass(root, "tabbed-list__tools")[0];
    await until(() => saysWhy(tray), "Finish all to say why");

    assert.deepEqual(gga.PlacedTraps, liveBefore, `${other}'s traps in play are untouched`);
    assert.deepEqual(db[first].h.PldTraps, storedBefore, `${first}'s stored traps are untouched`);

    // Back on the character the page read: the next Finish and Finish all work and clear their reasons.
    switchTo(first);
    finish.listeners.click({ preventDefault() {}, currentTarget: finish });
    await until(() => !saysWhy(finishRow), "a Finish that worked to clear its reason");
    finishAll.listeners.click({ preventDefault() {}, currentTarget: finishAll });
    await until(() => !saysWhy(tray), "a Finish all that worked to clear its reason");
});

test("Traps' Set all sets the picked column of the picked character's traps, and nothing else (#245)", async (t) => {
    const first = gga.UserInfo[0];
    const other = gga.GetPlayersUsernames.find((name) => name !== first);
    const before = {
        live: structuredClone(gga.PlacedTraps),
        first: structuredClone(db[first].h.PldTraps),
        other: structuredClone(db[other].h.PldTraps),
    };
    t.after(() => {
        gga.PlacedTraps = before.live;
        db[first].h.PldTraps = before.first;
        db[other].h.PldTraps = before.other;
    });
    const root = await openPage("src/ui/pages/world-3/traps/traps.js", hasTiles);
    const pick = byClass(root, "picture-row__item").find((option) => text(option).includes(other));
    pick.listeners.click({ preventDefault() {}, currentTarget: pick });
    const tray = byClass(root, "tabbed-list__tools")[0];
    const setAll = (value) => {
        type(inputs(byClass(tray, "account-setall-row")[0])[0], value);
        const press = button(tray, "Set all");
        press.listeners.click({ preventDefault() {}, currentTarget: press });
    };
    const column = (index) => db[other].h.PldTraps.filter((trap) => trap[0] !== -1).map((trap) => trap[index]);

    // Amount first: the other character's traps get it; EXP and Rare, and the first character's traps, stay.
    setAll(50);
    await until(() => column(4).every((qty) => qty === 50), "Amount to reach every trap");
    assert.deepEqual(
        column(7),
        before.other.filter((trap) => trap[0] !== -1).map((trap) => trap[7])
    );
    assert.deepEqual(gga.PlacedTraps, before.live, `${first}'s traps in play are untouched`);
    assert.deepEqual(db[first].h.PldTraps, before.first);

    // EXP picked: only EXP changes.
    const exp = elements(tray).find((node) => node.attributes.role === "radio" && text(node) === "EXP");
    exp.listeners.click({ preventDefault() {}, currentTarget: exp });
    setAll(77);
    await until(() => column(7).every((value) => value === 77), "EXP to reach every trap");
    assert.deepEqual(column(4), [50, 50, 50], "Amount stays as it was set");
    assert.deepEqual(gga.PlacedTraps, before.live);
});

test("Traps' Set all: its question goes with the character it was about, and an answer still under way writes nothing (#256)", async (t) => {
    const first = gga.UserInfo[0];
    const [other, third] = gga.GetPlayersUsernames.filter((name) => name !== first);
    const before = structuredClone([db[other].h.PldTraps, db[third].h.PldTraps]);
    t.after(() => ([db[other].h.PldTraps, db[third].h.PldTraps] = before));
    const root = await openPage("src/ui/pages/world-3/traps/traps.js", hasTiles);
    const pick = (name) => {
        const option = byClass(root, "picture-row__item").find((node) => text(node).includes(name));
        option.listeners.click({ preventDefault() {}, currentTarget: option });
    };
    const tray = byClass(root, "tabbed-list__tools")[0];
    const question = () => text(byClass(tray, "tabbed-list__tools-label")[0]);
    pick(other);
    await new Promise((resolve) => setTimeout(resolve)); // the field empties for another character
    type(inputs(byClass(tray, "account-setall-row")[0])[0], 3);
    const press = button(tray, "Set all");
    press.listeners.click({ preventDefault() {}, currentTarget: press });
    await until(() => /^Lower/.test(question()), "Set all to ask about lowering");

    // Another character picked, and the answer pressed in the same moment.
    pick(third);
    const yes = byClass(tray, "tabbed-list__yes")[0];
    yes.listeners.click({ preventDefault() {}, currentTarget: yes });
    // Long enough for a write to land, and for the tray to show what it says now.
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.doesNotMatch(question(), /^Lower/, "the question is gone");
    assert.deepEqual(db[other].h.PldTraps, before[0], `${other}'s traps are untouched`);
    assert.deepEqual(db[third].h.PldTraps, before[1], `${third}'s traps are untouched`);
});

test("A trap row's save keeps a Set all that lands on another column while it saves (#257)", async (t) => {
    const first = gga.UserInfo[0];
    const other = gga.GetPlayersUsernames.find((name) => name !== first);
    const before = structuredClone(db[other].h.PldTraps);
    const realFetch = globalThis.fetch;
    t.after(() => {
        globalThis.fetch = realFetch;
        db[other].h.PldTraps = before;
    });
    const root = await openPage("src/ui/pages/world-3/traps/traps.js", hasTiles);
    const pick = byClass(root, "picture-row__item").find((option) => text(option).includes(other));
    pick.listeners.click({ preventDefault() {}, currentTarget: pick });
    const tray = byClass(root, "tabbed-list__tools")[0];
    const expPick = elements(tray).find((node) => node.attributes.role === "radio" && text(node) === "EXP");
    expPick.listeners.click({ preventDefault() {}, currentTarget: expPick });

    // The row's Amount write waits at the game until Set all has set every trap's EXP.
    let setAllLanded;
    const held = new Promise((resolve) => (setAllLanded = resolve));
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("gga/write") && options.body.includes(`[${other}].h.PldTraps[0][4]`)) await held;
        return realFetch(url, options);
    };
    // The other character's first trap.
    const theirs = byClass(root, "account-page-pane").find((node) => node.attributes["data-tab"] === other);
    const row = await pressField(
        { ...theirs, childNodes: [theirs, byClass(root, "press-side")[0]] },
        tileName(tiles(theirs)[0]),
        "Amount"
    );
    type(inputs(row)[0], 99);
    enter(row, inputs(row)[0]);

    type(inputs(byClass(tray, "account-setall-row")[0])[0], 900);
    const press = button(tray, "Set all");
    press.listeners.click({ preventDefault() {}, currentTarget: press });
    const exps = () => db[other].h.PldTraps.filter((trap) => trap[0] !== -1).map((trap) => trap[7]);
    await until(() => exps().every((exp) => exp === 900), "Set all to set every EXP");
    setAllLanded();

    await until(() => saved(row), "the row save to end");
    assert.match(saveState(row), /save-state--success/);
    assert.equal(db[other].h.PldTraps[0][4], 99, "the row's Amount saved");
    assert.deepEqual(exps(), [900, 900, 900], "the row's save left Set all's EXP in place");
});

test("Traps' tray count follows a Refresh that finds a new trap (#269)", async (t) => {
    const before = structuredClone(gga.PlacedTraps);
    t.after(() => (gga.PlacedTraps = before));
    const root = await openPage("src/ui/pages/world-3/traps/traps.js", hasTiles);
    const label = () => text(byClass(byClass(root, "tabbed-list__tools")[0], "tabbed-list__tools-label")[0]);
    const placed = () => gga.PlacedTraps.filter((trap) => trap[0] !== -1).length;
    const n = placed();
    await until(() => label() === `All ${n} traps`, "the tray to count the traps in play");

    // A new trap placed in game, then Refresh: the count follows without another character picked.
    const free = gga.PlacedTraps.findIndex((trap) => trap[0] === -1);
    gga.PlacedTraps[free] = structuredClone(gga.PlacedTraps.find((trap) => trap[0] !== -1));
    const refresh = button(root, "Refresh");
    refresh.listeners.click({ preventDefault() {}, currentTarget: refresh });
    await until(() => label() === `All ${n + 1} traps`, `the tray to count ${n + 1} traps after Refresh`);
});

test("Worship refuses a charge save once another character is in play, and writes nothing", async (t) => {
    const first = gga.UserInfo[0];
    t.after(() => switchTo(first));
    const other = gga.GetPlayersUsernames.find((name) => name !== first);
    const root = await openPage("src/ui/pages/world-3/worship/worship.js", hasTiles);
    switchTo(other);
    const live = gga.PlayerStuff[0];
    const stored = db[first].h.PlayerStuff[0];

    for (const name of [first, other]) {
        const row = await pressField(root, name, "Charge");
        type(inputs(row)[0], 7);
        enter(row, inputs(row)[0]);
        await until(() => saved(row), `${name}'s charge save to end`);
        assert.match(saveState(row), /save-state--error/);
        assert.match(text(row), /Character changed\. Refresh\./);
    }
    assert.equal(gga.PlayerStuff[0], live, `${other}'s charge in play is untouched`);
    assert.equal(db[first].h.PlayerStuff[0], stored, `${first}'s stored charge is untouched`);
});

test("Worship: another character in play by the time a charge saves keeps its own charge", async (t) => {
    const first = gga.UserInfo[0];
    const own = structuredClone(gga.PlayerStuff);
    const realFetch = globalThis.fetch;
    let switched = false;
    globalThis.fetch = async (url, options) => {
        if (!switched && /\/write/.test(String(url)) && String(options?.body).includes("PlayerStuff")) {
            switched = true;
            gga.UserInfo[0] = gga.GetPlayersUsernames.find((name) => name !== first);
            gga.PlayerStuff = [12, ...own.slice(1)];
        }
        return realFetch(url, options);
    };
    t.after(() => {
        globalThis.fetch = realFetch;
        gga.UserInfo[0] = first;
        gga.PlayerStuff = own;
    });
    const root = await openPage("src/ui/pages/world-3/worship/worship.js", hasTiles);
    const row = await pressField(root, first, "Charge");
    type(inputs(row)[0], 777);
    enter(row, inputs(row)[0]);
    await until(() => saved(row), "the save to end");
    assert.match(text(row), /Character changed\. Refresh\./);
    assert.equal(gga.PlayerStuff[0], 12, "the one in play keeps its charge");
});

test("Worship's Set all asks about charges and waves, not about characters' levels", async () => {
    const root = await openPage("src/ui/pages/world-3/worship/worship.js", hasTiles);
    const tray = byClass(root, "tabbed-list__tools")[0];
    const question = () => text(byClass(tray, "tabbed-list__tools-label")[0]);
    for (const [kind, asked] of [
        ["Charge", /^Lower \d+ charges to 0\?$/],
        ["Best wave", /^Lower \d+ best waves to 0\?$/],
    ]) {
        button(root, kind).listeners.click({ preventDefault() {}, currentTarget: button(root, kind) });
        type(inputs(byClass(tray, "account-setall-row")[0])[0], 0);
        const press = button(tray, "Set all");
        press.listeners.click({ preventDefault() {}, currentTarget: press });
        await until(() => asked.test(question()), `the question about ${kind}, not "${question()}"`);
        button(tray, "Cancel").listeners.click({ preventDefault() {}, currentTarget: button(tray, "Cancel") });
    }
});

test("Atom Collider: a pressed atom's sentence has its number in it", async () => {
    const root = await openPage("src/ui/pages/world-3/atom-collider/atom-collider.js", hasTiles);
    const tile = tiles(root).find((node) => tileName(node).startsWith("Carbon"));
    await pressField(root, tileName(tile));
    const level = Number(gga.Atoms[5]);
    assert.match(text(root), new RegExp(`get \\+${2 * level} max levels`));
});

for (const { page, levels, label } of [
    { page: "salt-lick/salt-lick.js", levels: "SaltLick", label: "Salt Lick" },
    { page: "atom-collider/atom-collider.js", levels: "Atoms", label: "Atom Collider" },
]) {
    test(`${label} Reset all resets a level bought in the game after the page read it`, async (t) => {
        const before = gga[levels].slice();
        t.after(() => gga[levels].splice(0, before.length, ...before));
        gga[levels][0] = 0;
        const root = await openPage(`src/ui/pages/world-3/${page}`, hasTiles);
        gga[levels][0] = 3; // bought in the game

        resetAll(root);
        await until(() => gga[levels][0] === 0, "the reset to reach the bought level");
        assert.ok(gga[levels].slice(0, before.length).every((level) => Number(level) === 0));
    });

    test(`${label} Reset all writes only the levels it changes, so History lists no 0 → 0`, async (t) => {
        const before = gga[levels].slice();
        t.after(() => gga[levels].splice(0, before.length, ...before));
        gga[levels].fill(0, 0, before.length);
        const root = await openPage(`src/ui/pages/world-3/${page}`, hasTiles);
        gga[levels][1] = 2; // bought in the game
        const writes = watchWrites();
        t.after(writes.restore);

        resetAll(root);
        await until(() => gga[levels][1] === 0, "the reset");
        assert.deepEqual(writes.paths, [`gga.${levels}[1]`]);
    });

    // Review of #207: a row Reset all skipped (the game already held 0) went on showing its old level.
    test(`${label} Reset all shows 0 on a row the game had already reset`, async (t) => {
        const before = gga[levels].slice();
        t.after(() => gga[levels].splice(0, before.length, ...before));
        gga[levels].fill(0, 0, before.length);
        gga[levels][0] = 5;
        gga[levels][1] = 2;
        const root = await openPage(`src/ui/pages/world-3/${page}`, hasTiles);
        const field = inputs(await firstRow(root))[0];
        assert.equal(valueIn(field), "5");
        gga[levels][0] = 0; // reset in the game

        resetAll(root);
        await until(() => gga[levels][1] === 0, "the reset");
        await until(() => valueIn(field) === "0", "the skipped row to show 0");
    });

    // Review of #207: Reset all's read of the levels answered with the game before a row's save, so the row it skipped
    // went back to that older level over the save.
    test(`${label} Reset all keeps a level the row saved while Reset all read the game`, async (t) => {
        const before = gga[levels].slice();
        t.after(() => gga[levels].splice(0, before.length, ...before));
        gga[levels].fill(0, 0, before.length);
        gga[levels][1] = 2;
        const root = await openPage(`src/ui/pages/world-3/${page}`, hasTiles);
        const row = await firstRow(root);
        const field = inputs(row)[0];
        // Reset all's read answers with the game as it was, but only once released.
        const realFetch = globalThis.fetch;
        let release;
        const gate = new Promise((resolve) => (release = resolve));
        let held = false;
        globalThis.fetch = (url, options) => {
            if (!String(url).includes("/game/gga/read") || JSON.parse(options.body).path !== `gga.${levels}`) {
                return realFetch(url, options);
            }
            held = true;
            const answer = realFetch(url, options);
            return gate.then(() => answer);
        };
        t.after(() => {
            globalThis.fetch = realFetch;
            release();
        });

        resetAll(root);
        await until(() => held, "Reset all to read the levels");
        type(field, 4);
        enter(row, field);
        await until(() => saved(row) && gga[levels][0] === 4, "the row's save");
        release();
        await until(() => gga[levels][1] === 0, "the reset");
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.equal(valueIn(field), "4", "the row keeps its save");
    });

    // Review of #207: the read answered with the level from before the row's save, so Reset all wrote 0 over the save.
    test(`${label} Reset all doesn't write over a level the row saved while it read the game`, async (t) => {
        const before = gga[levels].slice();
        t.after(() => gga[levels].splice(0, before.length, ...before));
        gga[levels].fill(0, 0, before.length);
        gga[levels][0] = 2;
        gga[levels][1] = 2;
        const root = await openPage(`src/ui/pages/world-3/${page}`, hasTiles);
        const row = await firstRow(root);
        const field = inputs(row)[0];
        const realFetch = globalThis.fetch;
        let release;
        const gate = new Promise((resolve) => (release = resolve));
        let held = false;
        globalThis.fetch = (url, options) => {
            if (!String(url).includes("/game/gga/read") || JSON.parse(options.body).path !== `gga.${levels}`) {
                return realFetch(url, options);
            }
            held = true;
            const answer = realFetch(url, options);
            return gate.then(() => answer);
        };
        t.after(() => {
            globalThis.fetch = realFetch;
            release();
        });

        resetAll(root);
        await until(() => held, "Reset all to read the levels");
        type(field, 4);
        enter(row, field);
        await until(() => saved(row) && gga[levels][0] === 4, "the row's save");
        release();
        await until(() => gga[levels][1] === 0, "the reset of the other row");
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.equal(gga[levels][0], 4, "the game keeps the row's save");
        assert.equal(valueIn(field), "4", "and the row shows it");
    });

    test(`${label} shows the game's levels again when Reset all fails`, async (t) => {
        const before = gga[levels].slice();
        t.after(() => gga[levels].splice(0, before.length, ...before));
        gga[levels][0] = 0;
        const root = await openPage(`src/ui/pages/world-3/${page}`, hasTiles);
        const field = inputs(await firstRow(root))[0];
        gga[levels][0] = 3; // bought in the game
        const writes = watchWrites({ fail: true });
        t.after(writes.restore);

        resetAll(root);
        await until(
            () => writes.paths.length > 0 && valueIn(field) === "3",
            "the field to show the game's level again"
        );
    });
}

test("A prayer row's Max sets the prayer's max level", async () => {
    const before = gga.PrayersUnlocked.slice();
    const root = await openPage("src/ui/pages/world-3/prayers/prayers.js", hasTiles);
    try {
        const row = await firstRow(root);
        button(row, "Max").listeners.click({ preventDefault() {} });
        await until(() => saved(row), "the Max save to end");
        assert.match(saveState(row), /save-state--success/);
        assert.equal(gga.PrayersUnlocked[0], Number(gga.CustomLists.h.PrayerInfo[0][9]), "the prayer's max is saved");
    } finally {
        gga.PrayersUnlocked.splice(0, before.length, ...before);
    }
});

// Review of #207: Unequip all asked about one character, and once another was picked the answer unequipped that one.
test("Prayers' Unequip all refuses once another character is picked than the one it asked about", async (t) => {
    const first = gga.UserInfo[0];
    const other = gga.GetPlayersUsernames.find((name) => name !== first);
    // The other character has the same prayers on, so the answer would find them on that one too.
    const otherOwn = [...db[other].h.Prayers];
    db[other].h.Prayers.splice(0, 12, ...db[first].h.Prayers);
    t.after(() => db[other].h.Prayers.splice(0, 12, ...otherOwn));
    const [firstBefore, otherBefore] = [first, other].map((name) => [...db[name].h.Prayers]);
    const root = await openPage("src/ui/pages/world-3/prayers/prayers.js", hasTiles);
    const unequipAll = button(root, "Unequip all");
    unequipAll.listeners.click({ currentTarget: unequipAll, preventDefault() {} });
    await until(() => text(root).includes(`from ${first}?`), "the question to name the character picked");

    const them = () =>
        byClass(root, "picture-row__item").find((node) => text(byClass(node, "picture-row__name")[0]) === other);
    await until(them, "the characters");
    const option = them();
    option.listeners.click({ currentTarget: option, preventDefault() {} });
    const yes = byClass(root, "tabbed-list__yes")[0];
    yes.listeners.click({ currentTarget: yes, preventDefault() {} });
    await until(() => text(root).includes("Character changed") || db[other].h.Prayers[0] === -1, "Unequip all to end");
    assert.deepEqual([...db[other].h.Prayers], otherBefore, `${other}'s prayers stay on`);
    assert.deepEqual([...db[first].h.Prayers], firstBefore, `${first}'s prayers stay on too`);
});

const PRAYERS = "src/ui/pages/world-3/prayers/prayers.js";
const people = (root) => byClass(root, "picture-row__item");
const pickedOf = (root) => byClass(root, "is-picked")[0];

test("Prayers: a change that fails after another character was pressed keeps the page where it is said", async (t) => {
    const kept = gga.PrayersUnlocked[0];
    const root = await openPage(PRAYERS, hasTiles);
    await until(() => pickedOf(root), "the characters");
    const first = pickedOf(root);
    const other = people(root).find((node) => node !== first);
    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let held = false;
    Object.defineProperty(gga.PrayersUnlocked, 0, { get: () => kept, set() {}, configurable: true, enumerable: true });
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("write") && !held) {
            held = true;
            await gate;
        }
        return realFetch(url, options);
    };
    t.after(() => {
        globalThis.fetch = realFetch;
        release();
        Object.defineProperty(gga.PrayersUnlocked, 0, {
            value: kept,
            writable: true,
            configurable: true,
            enumerable: true,
        });
    });
    const row = await firstRow(root);
    type(inputs(row)[0], kept + 1);
    enter(row, inputs(row)[0]);
    await until(() => held, "the write to start");
    other.listeners.click({ currentTarget: other, preventDefault() {} });
    await until(() => byClass(root, "is-next")[0] === other, "the press to wait");
    release();
    await until(() => byClass(root, "is-next").length === 0, "the save to end");
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(pickedOf(root), first, "the character the change was for stays");
    assert.match(text(root), /Operation incomplete/, "and the failure over its prayers");
});

test("Prayers: the characters come in with the prayers, not after them", async (t) => {
    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let held = false;
    globalThis.fetch = async (url, options) => {
        if (!String(options?.body ?? "").includes("ClassNames") && !String(url).includes("ClassNames"))
            return realFetch(url, options);
        held = true;
        await gate;
        return realFetch(url, options);
    };
    t.after(() => {
        globalThis.fetch = realFetch;
        release();
    });
    const root = (await importRepo(PRAYERS)).default.component();
    await until(() => held, "the classes to be read");
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(tiles(root).length, 0, "no prayers that the characters would push down");
    release();
    await until(() => tiles(root).length > 0, "the prayers");
    assert.ok(people(root).length > 1, "the characters stand over them already");
});

test("Library: a save for one character that answers after a Refresh to another stays off the new rows", async () => {
    const [main, alt] = [gga.UserInfo[0], Object.keys(db).find((name) => name !== gga.UserInfo[0])];
    const levels = gga.SkillLevelsMAX;
    const root = await openPage("src/ui/pages/world-3/library/library.js", hasTiles);
    // A talent is named once in the game's list, so its name finds its id.
    const { normalCase } = await importRepo("src/ui/components/views/account/accountShared.js");
    const names = gga.CustomLists.h.TalentIconNames.map(normalCase);
    const name = tileName(
        tiles(root).find(
            (tile) => !/Locked/.test(text(tile)) && names.filter((each) => each === tileName(tile)).length === 1
        )
    );
    const row = await pressField(root, name);
    const talentId = names.indexOf(name);
    const shown = () =>
        text(
            byClass(
                tiles(root).find((tile) => tileName(tile) === name),
                "press-tile__note"
            )[0]
        ).split(" / ")[0];
    levels[talentId] = 2;
    await button(root, "Refresh").listeners.click({});
    await until(() => shown() === "2", "the page to show level 2");

    // The game takes Main's save at once; its answer reaches the page only after the Refresh to Alt.
    const realFetch = globalThis.fetch;
    let release;
    const answer = new Promise((resolve) => (release = resolve));
    globalThis.fetch = async (url, options) => {
        const response = await realFetch(url, options);
        if (String(url).includes("write-many")) await answer;
        return response;
    };
    try {
        type(inputs(row)[0], 3);
        enter(row, inputs(row)[0]);
        await until(() => levels[talentId] === 3, "Main's save to land");
        gga.UserInfo[0] = alt;
        gga.SkillLevelsMAX = Object.assign([...levels], { [talentId]: 1 });
        await button(root, "Refresh").listeners.click({});
        await until(() => shown() === "1", "Alt's talents");
        release();
        await until(() => saved(row), "Main's save to finish");
        assert.equal(shown(), "1", "Alt's row still shows Alt's level");
    } finally {
        globalThis.fetch = realFetch;
        release();
        gga.UserInfo[0] = main;
        gga.SkillLevelsMAX = levels;
    }
});

const pressTile = (node) => node.listeners.click({ currentTarget: node, preventDefault() {} });
const setAllTo = (root, value) => {
    const tray = byClass(root, "tabbed-list__tools")[0];
    type(inputs(byClass(tray, "account-setall-row")[0])[0], value);
    pressTile(button(tray, "Set all"));
};
// Holds the page's saves (or lets `answer` answer them) until `release`.
const holdSaves = (t, answer = null) => {
    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const hold = { held: 0, release };
    globalThis.fetch = async (url, options) => {
        if (!/\/write/.test(String(url))) return realFetch(url, options);
        hold.held++;
        await gate;
        return answer?.() ?? realFetch(url, options);
    };
    hold.end = () => {
        globalThis.fetch = realFetch;
        release();
    };
    t.after(hold.end);
    return hold;
};

test("Library: Set all on Special leaves a locked talent locked, and goes on when another page is pressed", async (t) => {
    const before = [...gga.SkillLevelsMAX];
    t.after(() => gga.SkillLevelsMAX.splice(0, Infinity, ...before));
    const { normalCase } = await importRepo("src/ui/components/views/account/accountShared.js");
    const names = gga.CustomLists.h.TalentIconNames.map(normalCase);
    const root = await openPage("src/ui/pages/world-3/library/library.js", hasTiles);
    const pageNamed = (name) => people(root).find((node) => text(node).includes(name));
    pressTile(pageNamed("Special"));
    const shownNow = () => tiles(root).filter((tile) => !tile.closest?.("[hidden]"));
    const special = gga.CustomLists.h.TalentOrder.map(Number).filter((id) => gga.SkillLevelsMAX[id] > 0);
    const first = special.findLast((id) => shownNow().some((tile) => tileName(tile) === names[id]));
    gga.SkillLevelsMAX[first] = -1;
    await button(root, "Refresh").listeners.click({});
    await until(() => pageRead(root), "the read");
    const asked = () => text(byClass(root, "tabbed-list__tools")[0]);
    setAllTo(root, 7);
    await until(() => /^Lower/.test(text(byClass(root, "tabbed-list__tools-label")[0])), "its question");
    const hold = holdSaves(t);
    pressTile(byClass(root, "tabbed-list__yes")[0]);
    await until(() => hold.held > 0, "the first save");
    pressTile(people(root).find((node) => !text(node).includes("Special")));
    hold.release();
    await until(() => byClass(root, "is-next").length === 0 && !text(pickedOf(root)).includes("Special"), "the page");
    assert.doesNotMatch(asked(), /Character changed/);
    assert.equal(gga.SkillLevelsMAX[first], -1, "the locked talent stays locked");
    assert.ok(gga.SkillLevelsMAX.filter((level) => level === 7).length > 10, "the others all have the level");
});

test("Traps: Set all clears the failure of the number it set, not of the one picked meanwhile", async (t) => {
    const before = structuredClone(gga.PlacedTraps);
    const own = structuredClone(db[gga.UserInfo[0]].h.PldTraps);
    t.after(() => {
        gga.PlacedTraps = before;
        db[gga.UserInfo[0]].h.PldTraps = own;
    });
    const root = await openPage("src/ui/pages/world-3/traps/traps.js", hasTiles);
    const name = tileName(tiles(root)[0]);
    const failing = holdSaves(t, () => {
        throw new Error("the connection dropped");
    });
    failing.release();
    const row = await pressField(root, name, "Amount");
    type(inputs(row)[0], 5);
    enter(row, inputs(row)[0]);
    await until(() => /Not saved/.test(text(tiles(root)[0])), "the save to fail");
    failing.end();

    const hold = holdSaves(t);
    setAllTo(root, 900000);
    await until(() => hold.held > 0, "Set all's first save");
    pressTile(elements(root).find((node) => node.attributes.role === "radio" && text(node) === "EXP"));
    hold.release();
    await until(() => !/Not saved/.test(text(tiles(root)[0])), "the failure to go");
});

test("Prayers: Max all takes a level's failure away, and Equipped keeps its place and waits its turn", async (t) => {
    const before = [...gga.PrayersUnlocked];
    const [live, saved0] = [[...gga.PrayersActive], [...db[gga.UserInfo[0]].h.Prayers]];
    t.after(() => {
        gga.PrayersUnlocked.splice(0, Infinity, ...before);
        gga.PrayersActive.splice(0, Infinity, ...live);
        db[gga.UserInfo[0]].h.Prayers.splice(0, Infinity, ...saved0);
    });
    const root = await openPage(PRAYERS, hasTiles);
    const failing = holdSaves(t, () => {
        throw new Error("the connection dropped");
    });
    failing.release();
    const row = await firstRow(root);
    type(inputs(row)[0], before[0] + 1);
    enter(row, inputs(row)[0]);
    await until(() => /Not saved/.test(text(tiles(root)[0])), "the save to fail");
    failing.end();
    await until(() => !button(root, "Max all").disabled, "the page to be free");

    const hold = holdSaves(t);
    pressTile(button(root, "Max all"));
    await until(() => hold.held > 0, "Max all's save");
    const box = elements(root).find((node) => /: Equipped$/.test(node.attributes["aria-label"] ?? ""));
    assert.ok(!box.disabled, "the switch stays on while something saves");
    const wasOn = gga.PrayersActive.includes(0);
    box.checked = !wasOn;
    box.listeners.change({ target: box });
    hold.release();
    await until(() => gga.PrayersActive.includes(0) !== wasOn, "the flip to land after Max all");
    await until(() => !/Not saved/.test(text(tiles(root)[0])), "the failure to go");
});

// Runs `then` right before the game gets the first save that has `path` in it.
const beforeSave = (t, path, then) => {
    const realFetch = globalThis.fetch;
    let done = false;
    globalThis.fetch = async (url, options) => {
        if (!done && /\/write/.test(String(url)) && String(options?.body).includes(path)) {
            done = true;
            then();
        }
        return realFetch(url, options);
    };
    t.after(() => (globalThis.fetch = realFetch));
    return () => done;
};

test("Prayers: another character in play by the time a prayer comes off keeps its own on", async (t) => {
    const first = gga.UserInfo[0];
    const own = [...gga.PrayersActive];
    const others = own.map((id) => (id === -1 ? 3 : id));
    t.after(() => {
        gga.UserInfo[0] = first;
        gga.PrayersActive = own;
    });
    const root = await openPage(PRAYERS, hasTiles);
    const on = own.find((id) => id !== -1);
    const { cleanName } = await importRepo("src/ui/components/views/account/accountShared.js");
    await pressField(root, cleanName(gga.CustomLists.h.PrayerInfo[on][0]));
    const box = elements(root).find((node) => /: Equipped$/.test(node.attributes["aria-label"] ?? ""));
    const switched = beforeSave(t, "PrayersActive", () => {
        gga.UserInfo[0] = gga.GetPlayersUsernames.find((name) => name !== first);
        gga.PrayersActive = [...others];
    });
    box.checked = false;
    box.listeners.change({ target: box });
    await until(() => switched() && /Character changed\. Refresh\./.test(text(root)), "the refusal");
    assert.deepEqual(gga.PrayersActive, others, "the one in play keeps its prayers");
});

test("Traps: Finish takes the time of the trap that stands there now", async (t) => {
    const before = structuredClone(gga.PlacedTraps);
    const own = structuredClone(db[gga.UserInfo[0]].h.PldTraps);
    t.after(() => {
        gga.PlacedTraps = before;
        db[gga.UserInfo[0]].h.PldTraps = own;
    });
    const at = gga.PlacedTraps.findIndex((trap) => trap[0] !== -1);
    gga.PlacedTraps[at][2] = 0;
    const root = await openPage("src/ui/pages/world-3/traps/traps.js", hasTiles);
    await pressField(root, tileName(tiles(root)[0]), "Amount");
    gga.PlacedTraps[at][6] = 500000;
    const finish = button(root, "Finish");
    pressTile(finish);
    await until(() => gga.PlacedTraps[at][2] === 500000, "the trap to be done by its own time");
    await until(() => /Done/.test(text(tiles(root)[0])), "its tile to say so");
});

test("Equinox: Complete leaves a cloud claimed meanwhile alone, and past the dreams come the Nightmares", async (t) => {
    const before = { ...gga.WeeklyBoss.h };
    const count = gga.Dream[2];
    t.after(() => {
        gga.WeeklyBoss.h = before;
        gga.Dream[2] = count;
    });
    for (let cloud = 0; cloud < 35; cloud++) gga.WeeklyBoss.h[`d_${cloud}`] = -1;
    gga.WeeklyBoss.h.d_35 = 0;
    gga.Dream[2] = 5;
    const root = await openPage("src/ui/pages/world-3/equinox/equinox.js", hasTiles);
    // A cloud is named by what it asks for; pressed, the right side says which one it is.
    const cloud = (asks) => tiles(root).find((tile) => tileName(tile).endsWith(asks));
    const half = "HALF of monsters in World 1 through 6";
    pressTile(cloud("Mr. Minehead's Depth Charge 5 times"));
    await until(() => /Nightmare 1/.test(text(root)), "the first Nightmare on the right");
    pressTile(cloud(half));
    await until(() => /Dream #36/.test(text(root)), "the cloud on the right");
    gga.WeeklyBoss.h.d_35 = -1;
    // The Nightmare's own Complete is kept beside it, unseen.
    const side = byClass(root, "press-side__one").find((node) => /Dream #36/.test(text(node)));
    pressTile(button(side, "Complete"));
    await until(() => !cloud(half), "the page to read it again");
    assert.equal(gga.WeeklyBoss.h.d_35, -1, "it stays claimed");
});
