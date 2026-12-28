// World 4 pages on the fake game, driven the way the player drives them.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { tomePictures } from "./game-assumptions.mjs";
import { importRepo, kitchenRow, loadUi, pressField, pressOne, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

// The points-left read can be made to fail once, the way the game helper throws or the connection drops.
const fixture = fakeGameData();
let failPointsRead = false;
let failMealPointsRead = false;
fixture.computed._customBlock_Summoning2 = {
    ...(fixture.computed._customBlock_Summoning2 ?? {}),
    isMasteryUnlocked: 1,
    PtsLeftCook_P: () => {
        if (!failPointsRead) return 5;
        failPointsRead = false;
        throw new Error("game threw");
    },
    PtsLeftCook_Y: () => {
        if (!failMealPointsRead) return 3;
        failMealPointsRead = false;
        throw new Error("game threw");
    },
};
// Golden Vines as the game counts them (v146): 1 + milestones (OptionsListAccount[669]) + 3 for ban_o + 1 Event Shop item.
fixture.computed._customBlock_Stuff2 = {
    ...fixture.computed._customBlock_Stuff2,
    GoldCapeVinesOwned: () => 5 + Number(gga.OptionsListAccount[669]),
};
const { router, game } = await createFakeApi(fixture);
await loadUi(router);
const gga = game.gga;
const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
const { fetchChanges } = await importRepo("src/ui/services/api.js");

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
const byTag = (root, tag) => elements(root).filter((node) => node.nodeName === tag);

const pageRead = (root) =>
    byClass(root, "account-row").length + byClass(root, "press-tile").length > 0 &&
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );
async function openPage(file) {
    const root = (await importRepo(file)).default.component();
    await until(() => pageRead(root), `${file} to load`);
    return root;
}
const rowNamed = (root, name) =>
    byClass(root, "account-row").find((row) => text(byClass(row, "account-row__name")[0]) === name);
const click = (node) => node.listeners.click({ preventDefault() {}, currentTarget: node, target: node, detail: 1 });
const buttonNamed = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const trayLine = (root) => text(byClass(root, "tabbed-list__tools-label")[0]);
// A page of pictures: a thing's picture, and what stands under its name.
const tileNamed = (root, name) =>
    byClass(root, "press-tile").find((tile) => text(byClass(tile, "press-tile__name")[0]) === name);
const noteOf = (root, name) => text(byClass(tileNamed(root, name), "press-tile__note")[0]).trim();
const yes = (root) => click(byClass(root, "tabbed-list__yes")[0]);
// Presses it, and saves its field called `word` with Enter; hands back the field's row.
const save = async (root, name, word, value) => {
    const row = await pressField(root, name, word);
    typeAndEnter(row, byTag(row, "input")[0], value);
    await settled(row);
    return row;
};
const shownIn = async (root, name, word) => shown(byTag(await pressField(root, name, word), "input")[0]);
const flipOn = async (root, name, on) =>
    Object.values((await pressOne(root, name)).switches)[0].box.listeners.change({ target: { checked: on } });

const stateOf = (row) => /save-state--(\w+)/.exec(classes(byClass(row, "save-state")[0]))?.[1] ?? null;
const settled = (row) => until(() => ["success", "error"].includes(stateOf(row)), "the save to finish");
// What a field shows: a formatted field and typing set the property; a plain one binds the attribute.
const shown = (input) => input.value ?? String(input.attributes.value);
const typeAndEnter = (row, input, value) => {
    input.listeners.focus?.({ target: input });
    input.value = String(value);
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
};

test("saving a meal's level keeps the amount and ribbon the game moved on since the page read them", async () => {
    const root = await openPage("src/ui/pages/world-4/cooking/2-meals.js");
    gga.Meals[2][1] = 50000;
    gga.Ribbon[29] = 9;
    assert.equal(stateOf(await save(root, "Egg", "Level", 7)), "success");
    assert.equal(gga.Meals[0][1], 7);
    assert.equal(gga.Meals[2][1], 50000);
    assert.equal(gga.Ribbon[29], 9);
});

test("saving a mob's DNA keeps the breedability and shiny days the game counted since the page read them", async () => {
    const root = await openPage("src/ui/pages/world-4/breeding/3-pets.js");
    gga.Breeding[14][2] += 777;
    gga.Breeding[23][2] += 1.5;
    const [breed, shiny] = [gga.Breeding[14][2], gga.Breeding[23][2]];
    assert.equal(stateOf(await save(root, "Crabcake", "DNA", 17)), "success");
    assert.equal(gga.Breeding[5][2], 17);
    assert.equal(gga.Breeding[14][2], breed);
    assert.equal(gga.Breeding[23][2], shiny);
    assert.equal(noteOf(root, "Crabcake"), "DNA 17");
});

test("Tables: a kitchen's field saves its own level, and the one picked for all stands under its name", async () => {
    const root = await openPage("src/ui/pages/world-4/cooking/1-tables.js");
    const speed = (gga.Cooking[6][6] += 5); // bought in game since
    assert.equal(stateOf(await save(root, "Kitchen 7", "Fire", 3)), "success");
    assert.deepEqual([gga.Cooking[6][6], gga.Cooking[6][7]], [speed, 3]);
    assert.match(noteOf(root, "Kitchen 7"), /^Speed \d+$/);
    click(byClass(root, "press-choice").find((node) => text(node).trim() === "Fire"));
    await until(() => noteOf(root, "Kitchen 7") === "Fire 3", "the level picked for all");
});

test("saving a kitchen's Fire keeps a Speed level bought in game since the page read it", async () => {
    const root = await kitchenRow(gga.Cooking[0], 0);
    const row = rowNamed(root, "Kitchen 1");
    const [speedField, fire] = byTag(row, "input");
    gga.Cooking[0][6] += 5;
    const speed = gga.Cooking[0][6];
    typeAndEnter(row, fire, 3);
    await settled(row);
    assert.equal(stateOf(row), "success");
    assert.equal(gga.Cooking[0][7], 3);
    assert.equal(gga.Cooking[0][6], speed);
    await until(() => shown(speedField) === String(speed), "the game's Speed");
});

// Review of #117: the queued save saw the Speed it was committed with as an edit once the first save read Speed back.
test("a kitchen save queued behind another keeps the Speed the game moved on meanwhile", async () => {
    const root = await kitchenRow(gga.Cooking[2], 2);
    const row = rowNamed(root, "Kitchen 3");
    const [, fire, luck] = byTag(row, "input");
    const realFetch = globalThis.fetch;
    let release;
    const held = new Promise((resolve) => (release = resolve));
    let writes = 0;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write") && ++writes === 1) await held;
        return realFetch(url, options);
    };
    try {
        typeAndEnter(row, fire, 5);
        await until(() => writes === 1, "the Fire save to reach the game");
        gga.Cooking[2][6] += 5;
        const speed = gga.Cooking[2][6];
        typeAndEnter(row, luck, 6);
        release();
        await until(() => gga.Cooking[2][8] === 6 && stateOf(row) === "success", "the Luck save");
        assert.deepEqual([gga.Cooking[2][7], gga.Cooking[2][8]], [5, 6]);
        assert.equal(gga.Cooking[2][6], speed, "the Speed bought in game isn't put back");
    } finally {
        globalThis.fetch = realFetch;
        release();
    }
});

// Review of #117, second round: a queued save of the value the field started at (1, save 2, then 1) was dropped.
test("a kitchen Fire set back to its first value while the change saves is saved too", async () => {
    const root = await kitchenRow(gga.Cooking[3], 3);
    const row = rowNamed(root, "Kitchen 4");
    const [, fire] = byTag(row, "input");
    const first = gga.Cooking[3][7];
    const realFetch = globalThis.fetch;
    let release;
    const held = new Promise((resolve) => (release = resolve));
    let writes = 0;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write") && ++writes === 1) await held;
        return realFetch(url, options);
    };
    try {
        typeAndEnter(row, fire, first + 1);
        await until(() => writes === 1, "the first save to reach the game");
        typeAndEnter(row, fire, first);
        release();
        await until(() => writes === 2 && gga.Cooking[3][7] === first, "Fire to go back to its first value");
        await settled(row);
        assert.equal(stateOf(row), "success");
    } finally {
        globalThis.fetch = realFetch;
        release();
    }
});

// Review of #117, third round: Speed shown again after the first save's read-back counted as an edit in the third save.
test("a third kitchen save doesn't write the Speed an earlier save showed over a newer one", async () => {
    const root = await kitchenRow(gga.Cooking[4], 4);
    const row = rowNamed(root, "Kitchen 5");
    const [, fire, luck] = byTag(row, "input");
    const realFetch = globalThis.fetch;
    const releases = [];
    const held = [1, 2].map(() => new Promise((resolve) => releases.push(resolve)));
    let writes = 0;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write")) {
            const n = ++writes;
            if (n <= 2) await held[n - 1];
        }
        return realFetch(url, options);
    };
    try {
        typeAndEnter(row, fire, 5);
        await until(() => writes === 1, "the first Fire save to reach the game");
        gga.Cooking[4][6] += 5;
        typeAndEnter(row, luck, 6);
        releases[0]();
        await until(() => writes === 2, "the Luck save to reach the game");
        gga.Cooking[4][6] += 5;
        const speed = gga.Cooking[4][6];
        typeAndEnter(row, fire, 7);
        releases[1]();
        await until(() => gga.Cooking[4][7] === 7 && stateOf(row) === "success", "the second Fire save");
        assert.equal(gga.Cooking[4][8], 6);
        assert.equal(gga.Cooking[4][6], speed, "the Speed bought in game isn't put back");
    } finally {
        globalThis.fetch = realFetch;
        releases.forEach((release) => release());
    }
});

// Review of #117, fourth round: the queued save moved Speed's stored value on but left the Speed the first save showed,
// so an edit after both saves wrote that old Speed back.
test("a kitchen edit after two saves shows and keeps the Speed the second save read", async () => {
    const root = await kitchenRow(gga.Cooking[5], 5);
    const row = rowNamed(root, "Kitchen 6");
    const [speedField, fire, luck] = byTag(row, "input");
    const realFetch = globalThis.fetch;
    const releases = [];
    const held = [1, 2].map(() => new Promise((resolve) => releases.push(resolve)));
    let writes = 0;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write")) {
            const n = ++writes;
            if (n <= 2) await held[n - 1];
        }
        return realFetch(url, options);
    };
    let speed;
    try {
        typeAndEnter(row, fire, 5);
        await until(() => writes === 1, "the Fire save to reach the game");
        gga.Cooking[5][6] += 5;
        typeAndEnter(row, luck, 6);
        releases[0]();
        await until(() => writes === 2, "the Luck save to reach the game");
        gga.Cooking[5][6] += 5;
        speed = gga.Cooking[5][6];
        releases[1]();
        await until(() => gga.Cooking[5][8] === 6 && stateOf(row) === "success", "the Luck save");
        await settled(row);
        assert.equal(shown(speedField), String(speed), "the Speed the second save read is shown");
    } finally {
        globalThis.fetch = realFetch;
        releases.forEach((release) => release());
    }
    typeAndEnter(row, fire, 7);
    await until(() => gga.Cooking[5][7] === 7 && stateOf(row) === "success", "the second Fire save");
    assert.equal(gga.Cooking[5][6], speed, "the Speed bought in game isn't put back");
});

test("a kitchen save that landed shows ✓ even when reading back the other fields fails", async () => {
    const root = await kitchenRow(gga.Cooking[1], 1);
    const row = rowNamed(root, "Kitchen 2");
    const [speedField, fire] = byTag(row, "input");
    const shownSpeed = shown(speedField);
    const speed = gga.Cooking[1][6];
    // A value the game can't send back makes that path's read fail.
    gga.Cooking[1][6] = {
        toJSON() {
            throw new Error("unreadable");
        },
    };
    try {
        typeAndEnter(row, fire, 4);
        await settled(row);
        assert.equal(stateOf(row), "success");
        assert.equal(gga.Cooking[1][7], 4);
        assert.equal(shown(speedField), shownSpeed);
    } finally {
        gga.Cooking[1][6] = speed;
    }
});

for (const [name, thing, word, read] of [
    ["an upgrade", "Salty", "", () => gga.CookMaster[2][0]],
    ["the Mastery rank", "Mastery rank", "", () => gga.CookMaster[1][0] + 1],
]) {
    test(`a Mastery save of ${name} that landed shows ✓ even when the points-left read fails`, async () => {
        const root = await openPage("src/ui/pages/world-4/cooking/3-mastery.js");
        failPointsRead = true;
        assert.equal(stateOf(await save(root, thing, word, 9)), "success");
        await until(() => !failPointsRead, "the points to be read, and fail");
        assert.equal(read(), 9);
    });
}

const titleTotal = (root) => text(byClass(root, "amount-left")[0] ?? "").trim();

test("a failed Mastery points read says beside the title that the points may be off, until the next good read", async () => {
    const root = await openPage("src/ui/pages/world-4/cooking/3-mastery.js");
    await until(() => titleTotal(root) === "5 points left", "the points beside the title");
    failPointsRead = true;
    await save(root, "Salty", "", 4);
    await until(() => titleTotal(root) === "Points may be off. Refresh.", "the points to say they may be off");
    await save(root, "Salty", "", 5);
    await until(() => titleTotal(root) === "5 points left", "the next good read to show the points again");
});

test("a meal's Mastery saves from the Meals page, and its points left beside the title follow", async () => {
    const root = await openPage("src/ui/pages/world-4/cooking/2-meals.js");
    await until(() => titleTotal(root) === "3 mastery points left", "the meal mastery points");
    const levelBefore = gga.Meals[0][2];
    assert.equal(stateOf(await save(root, "Salad", "Mastery", 7)), "success");
    assert.equal(gga.CookMaster[0][2], 7);
    assert.equal(gga.Meals[0][2], levelBefore, "only the changed number is written");
    failMealPointsRead = true;
    const row = await save(root, "Salad", "Mastery", 8);
    await until(
        () => gga.CookMaster[0][2] === 8 && stateOf(row) === "success",
        "the save to land though the read fails"
    );
    await until(() => titleTotal(root) === "Points may be off. Refresh.", "the points to say they may be off");
});

test("Meals: Set all is for the levels, and Max all for the ribbons, picked beside them", async (t) => {
    const before = [structuredClone(gga.Meals), [...gga.Ribbon]];
    t.after(() => ([gga.Meals, gga.Ribbon] = before));
    const root = await openPage("src/ui/pages/world-4/cooking/2-meals.js");
    const levels = [...gga.Meals[0]];
    click(byClass(root, "press-choice").find((node) => text(node) === "Ribbon"));
    click(buttonNamed(root, "Max all"));
    const meals = byClass(root, "press-tile").length;
    await until(() => gga.Ribbon.slice(28, 28 + meals).every((rank) => rank === gga.Ribbon[28]), "every ribbon");
    assert.ok(gga.Ribbon[28] > 0);
    assert.deepEqual([...gga.Meals[0]], levels, "the levels stay");
});

test("Meals: a level stops at 300, typed or by Set all, and one above it stays", async (t) => {
    const before = structuredClone(gga.Meals);
    t.after(() => (gga.Meals = before));
    gga.Meals[0][3] = 500;
    const root = await openPage("src/ui/pages/world-4/cooking/2-meals.js");
    const row = await save(root, "Salad", "Level", 301);
    assert.equal(stateOf(row), "error");
    assert.equal(text(byClass(row, "save-state__label")[0]), "max 300");
    assert.equal(gga.Meals[0][2], before[0][2], "nothing written");
    await save(root, "Salad", "Level", 300);
    await until(() => gga.Meals[0][2] === 300, "the limit itself to save");

    const above = tileNamed(root, byClass(root, "press-tile__name").map(text)[3]);
    const name = text(byClass(above, "press-tile__name")[0]);
    const high = await pressField(root, name, "Level");
    click(elements(high).find((node) => node.attributes["aria-label"] === "Lower"));
    high.listeners.keydown({ key: "Enter", target: byTag(high, "input")[0], preventDefault() {} });
    await until(() => gga.Meals[0][3] === 499, "− to bring down one above the limit");
    await save(root, name, "Level", 400);
    await until(() => gga.Meals[0][3] === 400, "a lower number to save, though it is above the limit too");
    await save(root, name, "Level", 401);
    assert.equal(gga.Meals[0][3], 400, "never up");

    const levels = [...gga.Meals[0]];
    const setAll = byClass(root, "account-setall-row")[0];
    const field = byTag(setAll, "input")[0];
    field.value = "1000";
    field.listeners.input({ target: field });
    click(buttonNamed(setAll, "Set all"));
    await until(() => /Max 300\./.test(text(byClass(root, "press-values--all")[0])), "Set all to say why it can't");
    assert.deepEqual([...gga.Meals[0]], levels, "nothing written to any of them");
});

test("Cape Vine never lists Lava Wings, and says which capes are on the vine", async () => {
    const root = await openPage("src/ui/pages/world-4/cape-vine/cape-vine.js");
    assert.equal(tileNamed(root, "Lava Wings"), undefined);
    assert.equal(trayLine(root), "All 13 capes");
    assert.match(text(byClass(root, "press-values__where")[0]), /5 on the vine/);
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

test("Cape Vine reads only the game's capes, the one numbered 0 too", async (t) => {
    const defs = gga.ItemDefinitionsGET.h;
    t.after(() => delete defs.EquipmentCape0);
    defs.EquipmentCape0 = { h: { displayName: "First_Cape", typeGen: "aCape", lvReqToCraft: 1 } };
    let root;
    const whole = await readsWholeItemTable(async () => {
        root = await openPage("src/ui/pages/world-4/cape-vine/cape-vine.js");
    });
    assert.equal(whole, false);
    assert.ok(tileNamed(root, "First Cape"));
    assert.equal(trayLine(root), "All 14 capes");
});

test("Golden Vines shows the game's count, Event Shop vine included, and saves only the milestones", async () => {
    const root = await openPage("src/ui/pages/world-4/cape-vine/cape-vine.js");
    assert.equal(await shownIn(root, "Golden Vines"), "7");
    assert.equal(stateOf(await save(root, "Golden Vines", "", 9)), "success");
    assert.equal(gga.OptionsListAccount[669], 4);
    // Under the ones the account has from elsewhere there are no milestones to take off.
    assert.equal(stateOf(await save(root, "Golden Vines", "", 3)), "error");
    assert.equal(gga.OptionsListAccount[669], 4);
    gga.OptionsListAccount[669] = 2;
});

// One of the page's capes that is on the vine, or isn't: its id and its name.
const capeOf = (root, on) => {
    const capes = Object.entries(gga.ItemDefinitionsGET.h)
        .filter(([id]) => /^EquipmentCape/.test(id) && gga.Spelunk[54].includes(id) === on)
        .map(([id, def]) => ({ id, name: String(def.h?.displayName).replace(/_/g, " ") }));
    return capes.find(({ name }) => tileNamed(root, name));
};

test("a cape switched on goes on the vine, and Undo takes it back off", async () => {
    const root = await openPage("src/ui/pages/world-4/cape-vine/cape-vine.js");
    const before = [...gga.Spelunk[54]];
    await flipOn(root, capeOf(root, false).name, true);
    await until(() => gga.Spelunk[54].length === before.length + 1, "the cape to be on the vine");
    // The vine's own write, not whichever action the log lists first.
    let added;
    for (let i = 0; i < 300 && !added; i++) {
        added = (await fetchChanges()).actions.find((action) =>
            action.entries.some((entry) => entry.path === "Spelunk[54]")
        );
        if (!added) await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(added, "the change log lists the vine's write");
    await undoAction(added.id);
    assert.deepEqual([...gga.Spelunk[54]], before);
});

test("a cape switched off leaves the vine and the Slab, so the game won't put it back", async () => {
    const root = await openPage("src/ui/pages/world-4/cape-vine/cape-vine.js");
    const { id: capeId, name } = capeOf(root, true);
    gga.Cards[1] = [...(gga.Cards[1] ?? []), capeId];
    await flipOn(root, name, false);
    await until(() => !gga.Spelunk[54].includes(capeId) && !gga.Cards[1].includes(capeId), "the cape to leave both");
});

test("a Tome record with no field shows its value as plain text", async () => {
    const root = await openPage("src/ui/pages/world-4/tome/tome.js");
    const record = tileNamed(root, "Statue Total LV");
    assert.notEqual(record.nodeName, "button", "the Tome only counts it");
    assert.equal(noteOf(root, "Statue Total LV"), "791");
    assert.ok(tileNamed(root, "Total Talent Max LV"), "the game's marks are taken off the names");
    assert.equal(
        tileNamed(root, "Average kills for a Crystal Spawn").nodeName,
        "button",
        "one with a field is pressed"
    );
});

test("Tome: every record has a picture the menu may ask the game for, and it stands before the record's name", async () => {
    const source = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const { hasPicture } = await importRepo("src/ui/services/pagePictures.js");
    const kinds = source("src/modules/server/routes/game.js").match(/PICTURE_KINDS = \[([^\]]*)\]/)[1];
    const files = source("src/cheats/helpers/gamePictures.js");
    const pictures = tomePictures(source);
    assert.equal(pictures.length, 124);
    for (const picture of pictures) {
        assert.ok(hasPicture(picture), picture);
        const [kind, name] = picture.split(":");
        if (name) assert.ok(kinds.includes(`"${kind}"`), picture);
        if (kind === "page" || kind === "town") assert.match(files, new RegExp(`[" ]${name}[" ]`), picture);
    }
    const root = await openPage("src/ui/pages/world-4/tome/tome.js");
    for (const name of ["Statue Total LV", "Average kills for a Crystal Spawn"])
        assert.equal(tileNamed(root, name).childNodes[0].childNodes[0].attributes.class, "page-picture", name);
});

test("Tome: Set all with a number a record can't hold writes no record, and the tray says which (#241)", async () => {
    const root = await openPage("src/ui/pages/world-4/tome/tome.js");
    const kept = () => JSON.stringify([gga.OptionsListAccount, gga.Divinity, gga.Gaming, gga.GamingSprout]);
    const before = kept();
    const setAll = byClass(root, "account-setall-row")[0];
    const field = byTag(setAll, "input")[0];
    field.value = "0";
    field.listeners.input({ target: field });
    click(buttonNamed(setAll, "Set all"));
    await until(() => /^Lower \d+ records to 0\?$/.test(trayLine(root)), "the question about lowering");
    click(byClass(root, "tabbed-list__yes")[0]);
    await until(() => !/^(Lower|All) /.test(trayLine(root)), "Set all to stop");
    assert.equal(kept(), before, "no record was written");
    // 1 / x and 2 ^ x records can't be 0: the first one in the list is named.
    assert.match(trayLine(root), /^.+ can't be 0\.$/);
});

test("Tome: 0 on a 1 / x record says it can't be 0 and writes nothing", async () => {
    const before = gga.OptionsListAccount[202];
    const root = await openPage("src/ui/pages/world-4/tome/tome.js");
    const row = await pressField(root, "Average kills for a Crystal Spawn");
    const field = byTag(row, "input")[0];
    field.listeners.focus?.({ target: field });
    field.value = "0";
    field.listeners.input({ target: field });
    row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
    await until(() => text(byClass(row, "save-state__label")[0]) !== "", "the row's reason");
    assert.equal(text(byClass(row, "save-state__label")[0]), "Can't be 0.");
    assert.equal(gga.OptionsListAccount[202], before, "nothing written");
});

// #247: record 94 is Round(Min(12, x) + 1), so it shows 1 to 13; Set all wrote 12 for 20 and the row kept 20.
const MEMORY = "Best Pure Memory Round Reached";
const fieldOf = (row) => byTag(row, "input")[0];
test("Tome: record 94 shows its cap of 13, and Max writes it", async (t) => {
    const before = gga.OptionsListAccount[353];
    t.after(() => (gga.OptionsListAccount[353] = before));
    gga.OptionsListAccount[353] = 3;
    const root = await openPage("src/ui/pages/world-4/tome/tome.js");
    const row = await pressField(root, MEMORY);
    assert.match(text(byClass(row, "number-input__cap")[0]), /13/);
    click(buttonNamed(row, "Max"));
    await until(() => gga.OptionsListAccount[353] === 12, "Max to write 12 (the game shows 13)");
    await until(() => fieldOf(row).value === "13", "the row to show 13");
});

test("Tome: History shows a changed record with the record's own picture, not the Tome's book", async (t) => {
    const before = gga.OptionsListAccount[353];
    t.after(() => (gga.OptionsListAccount[353] = before));
    gga.OptionsListAccount[353] = 3;
    const root = await openPage("src/ui/pages/world-4/tome/tome.js");
    const row = await pressField(root, MEMORY);
    typeAndEnter(row, fieldOf(row), "8");
    await until(() => gga.OptionsListAccount[353] === 7, "the record to be saved");
    const entries = (await fetchChanges()).actions.flatMap((action) => action.entries);
    const { name, picture } = entries.find(({ path, after }) => path === "OptionsListAccount[353]" && after === 7).says;
    assert.deepEqual([name, picture], [MEMORY, "hole:POI12"]);
});

// Over 990 the gods past 10 have a max too, and no way past it.
for (const [answer, number, question] of [
    ["Stop at max", 1000000000, /^2 records have a max under 1B\./],
    ["Go past", 900, /^1 record has a max under 900\./],
])
    test(`Tome: Set all over 13 asks first; ${answer} leaves record 94 showing 13, as the game does`, async (t) => {
        // Set all writes every record with a field: each place they live is put back.
        const places = [
            "OptionsListAccount",
            "Divinity",
            "Gaming",
            "GamingSprout",
            "Tasks",
            "Rift",
            "Sailing",
            "Bubba",
            "Research",
            "Holes",
        ];
        const before = places.map((key) => structuredClone(gga[key]));
        t.after(() => places.forEach((key, i) => (gga[key] = before[i])));
        gga.OptionsListAccount[353] = 3; // under its cap, so both answers have something to write
        const root = await openPage("src/ui/pages/world-4/tome/tome.js");
        const setAll = byClass(root, "account-setall-row")[0];
        const field = byTag(setAll, "input")[0];
        field.value = String(number);
        field.listeners.input({ target: field });
        click(buttonNamed(setAll, "Set all"));
        await until(() => question.test(trayLine(root)), "the question");
        click(buttonNamed(root, answer));
        await until(() => gga.OptionsListAccount[353] === 12, "record 94 to get 12 (13 shown)");
        await until(() => noteOf(root, MEMORY) === "13", "the record to show 13");
    });

test("Tome: gods past 10 stop at 990 (1000 gods), as on the Divinity page, and one above it comes down", async (t) => {
    const before = gga.Divinity[25];
    t.after(() => (gga.Divinity[25] = before));
    gga.Divinity[25] = 19;
    const root = await openPage("src/ui/pages/world-4/tome/tome.js");
    const name = byClass(root, "press-tile__name")
        .map(text)
        .find((each) => /God/.test(each));
    const row = await pressField(root, name);
    const type = (value) => typeAndEnter(row, fieldOf(row), value);
    type(991);
    await until(() => text(byClass(row, "save-state__label")[0]) === "max 990", "why it can't");
    assert.equal(gga.Divinity[25], 19, "nothing written");
    type(990);
    await until(() => gga.Divinity[25] === 1000, "the limit itself to save");
    gga.Divinity[25] = 5010;
    click(buttonNamed(root, "Refresh"));
    await until(() => noteOf(root, name) === "5K", "the page to read it again");
    type(2000);
    await until(() => gga.Divinity[25] === 2010, "a lower number to save");
});

test("Tome: a saved record keeps its value after Refresh, before the game's own Tome was opened again", async (t) => {
    const before = gga.OptionsListAccount[353];
    t.after(() => (gga.OptionsListAccount[353] = before));
    gga.OptionsListAccount[353] = 3;
    const root = await openPage("src/ui/pages/world-4/tome/tome.js");
    assert.equal(
        fieldOf(await pressField(root, MEMORY)).value,
        "4",
        "read where it is kept, not from the Tome's count"
    );
    gga.OptionsListAccount[353] = 7;
    click(buttonNamed(root, "Refresh"));
    await until(async () => fieldOf(await pressField(root, MEMORY)).value === "8", "the row to show 8");
});

test("Tome: record 94 can't go under its floor of 1", async (t) => {
    const before = gga.OptionsListAccount[353];
    t.after(() => (gga.OptionsListAccount[353] = before));
    gga.OptionsListAccount[353] = 5;
    const root = await openPage("src/ui/pages/world-4/tome/tome.js");
    const row = await pressField(root, MEMORY);
    typeAndEnter(row, fieldOf(row), "0");
    await until(() => stateOf(row) === "error", "the row to refuse it");
    assert.match(text(byClass(row, "save-state")[0]), /min 1/);
    assert.equal(gga.OptionsListAccount[353], 5, "nothing written");
});

test("Eggs: Max all raises every egg in one press; Reset all asks first", async (t) => {
    const before = [...gga.Breeding[0]];
    t.after(() => (gga.Breeding[0] = before));
    gga.Breeding[0][0] = 15;
    const root = await openPage("src/ui/pages/world-4/breeding/1-eggs.js");
    assert.equal(trayLine(root), "All 8 eggs");
    click(buttonNamed(root, "Max all"));
    await until(() => gga.Breeding[0].every((egg) => egg === 11), "every egg at 11, the one above it too");
    click(buttonNamed(root, "Reset all"));
    await until(() => trayLine(root) === "Reset 8 eggs to 0?", "the question");
    assert.ok(
        gga.Breeding[0].every((egg) => egg === 11),
        "nothing written yet"
    );
    yes(root);
    await until(() => gga.Breeding[0].every((egg) => egg === 0), "the eggs at 0");
});

const pickEgg = async (root, name, rarity) => {
    const { one } = await pressOne(root, name);
    return click(byClass(one, "press-choice").find((node) => String(node.attributes["data-id"]) === String(rarity)));
};

test("Eggs: a pressed egg gets the rarity picked for it, or none", async (t) => {
    const before = [...gga.Breeding[0]];
    t.after(() => (gga.Breeding[0] = before));
    gga.Breeding[0] = gga.Breeding[0].map(() => 3);
    const root = await openPage("src/ui/pages/world-4/breeding/1-eggs.js");
    await pickEgg(root, "Egg 2", 8);
    await until(() => noteOf(root, "Egg 2") === "Rarity 8", "the egg to show it");
    assert.deepEqual([...gga.Breeding[0]].slice(0, 3), [3, 8, 3]);
    await pickEgg(root, "Egg 2", 0);
    await until(() => noteOf(root, "Egg 2") === "Empty", "the place to be empty");
    assert.equal(gga.Breeding[0][1], 0);
});

test("Eggs: the rarity picked last is the one an egg ends with, also back to the one it had", async (t) => {
    const before = [...gga.Breeding[0]];
    t.after(() => (gga.Breeding[0] = before));
    gga.Breeding[0] = gga.Breeding[0].map(() => 3);
    const root = await openPage("src/ui/pages/world-4/breeding/1-eggs.js");
    const { one } = await pressOne(root, "Egg 2");
    const pick = (rarity) =>
        click(byClass(one, "press-choice").find((node) => String(node.attributes["data-id"]) === String(rarity)));
    for (const picks of [
        [8, 5],
        [8, 5, 8],
        [3, 8],
    ]) {
        const last = picks[picks.length - 1];
        const saves = picks.map(pick);
        await until(() => text(byClass(one, "is-picked")[0]).trim() === String(last), "the newest pick to show");
        await Promise.all(saves);
        await until(() => noteOf(root, "Egg 2") === `Rarity ${last}`, `the egg to show ${last}`);
        assert.equal(gga.Breeding[0][1], last);
    }
});

test("an egg picked while Max all is answered keeps the rarity picked for it (#222)", async (t) => {
    const before = [...gga.Breeding[0]];
    t.after(() => (gga.Breeding[0] = before));
    gga.Breeding[0] = gga.Breeding[0].map(() => 0);
    const root = await openPage("src/ui/pages/world-4/breeding/1-eggs.js");
    // Max all's writes land in the game, but its answer waits until the egg's own save has landed.
    const realFetch = globalThis.fetch;
    let release;
    const held = new Promise((resolve) => (release = resolve));
    let landed = false;
    globalThis.fetch = async (url, options) => {
        const answer = await realFetch(url, options);
        if (String(url).includes("/write") && String(options?.body ?? "").includes("Breeding[0][1]")) {
            landed = true;
            await held;
        }
        return answer;
    };
    let maxAll;
    try {
        maxAll = click(buttonNamed(root, "Max all"));
        await until(() => landed, "Max all's writes to land");
        await pickEgg(root, "Egg 1", 5);
        await until(() => gga.Breeding[0][0] === 5, "the egg's save of 5");
    } finally {
        globalThis.fetch = realFetch;
        release();
    }
    await maxAll;
    await until(() => noteOf(root, "Egg 2") === "Rarity 11", "the others to show Max all's rarity");
    assert.equal(gga.Breeding[0][0], 5, "the game holds the egg's own save");
    assert.equal(noteOf(root, "Egg 1"), "Rarity 5");
});

test("Upgrades: the game's own \"No Upgrade Selected\" isn't there, and Max all brings one above its max down", async (t) => {
    const before = [...gga.Breeding[2]];
    t.after(() => (gga.Breeding[2] = before));
    gga.Breeding[2][1] = 999;
    const root = await openPage("src/ui/pages/world-4/breeding/2-upgrades.js");
    const cells = [...gga.Breeding[3]];
    assert.ok(!text(root).includes("No Upgrade Selected"));
    click(buttonNamed(root, "Max all"));
    await until(() => gga.Breeding[2][1] === 50, "the upgrade above its max at 50");
    assert.equal(gga.Breeding[2][2], 100);
    click(buttonNamed(root, "Reset all"));
    await until(() => trayLine(root) === "Reset 12 upgrades to 0?", "the question");
    assert.equal(gga.Breeding[2][2], 100, "nothing written yet");
    yes(root);
    await until(() => gga.Breeding[2].slice(1).every((level) => level === 0), "the upgrades at 0");
    assert.equal(gga.Breeding[2][0], before[0], "the game's own entry is left alone");
    assert.deepEqual([...gga.Breeding[3]], cells, "no tool for all touches the dead cells");
});

test("Jewels: a switch unlocks one jewel; Lock all asks first", async (t) => {
    const before = [...gga.Lab[14]];
    t.after(() => (gga.Lab[14] = before));
    const root = await openPage("src/ui/pages/world-4/laboratory/jewels.js");
    await flipOn(root, "Amethyst Rhinestone", true);
    await until(() => gga.Lab[14][0] === 1, "the jewel to unlock");
    click(buttonNamed(root, "Lock all"));
    await until(() => /^Lock \d+ jewels?\?$/.test(trayLine(root)), "the question");
    assert.equal(gga.Lab[14][0], 1, "nothing locked yet");
    yes(root);
    await until(() => gga.Lab[14].every((jewel) => jewel === 0), "every jewel locked");
});

test("Arena: the game has no pictures of its bonuses, so tiles and picks are words with their round", async () => {
    const root = await openPage("src/ui/pages/world-4/breeding/6-arena.js");
    const grids = byClass(root, "press-grid");
    assert.ok(grids.length > 1 && grids.every((grid) => /press-grid--words.* has-levels/.test(classes(grid))));
    assert.match(text(byClass(root, "press-choices")[0]), /^Mob ArenaCrucible$/);
    assert.equal(byClass(root, "press-choice__art").length, 0);
});

// What opens one after another as a number goes up: a switch moves that number, the ones before it with it.
for (const [what, file, list, at] of [
    ["territory", "breeding/5-territory.js", "OptionsListAccount", 85],
    ["rift unlock", "rift/rift.js", "Rift", 0],
    ["arena bonus", "breeding/6-arena.js", "OptionsListAccount", 89],
])
    test(`a ${what} switched on opens the ones before it too, and off closes the ones after it`, async (t) => {
        const before = gga[list][at];
        t.after(() => (gga[list][at] = before));
        gga[list][at] = 0;
        const root = await openPage(`src/ui/pages/world-4/${file}`);
        // The number itself stands over them.
        const tiles = byClass(root, "press-tile").filter(
            (tile) => !classes(tile).includes("press-tile--small") && !text(tile).startsWith("Best")
        );
        const nameAt = (i) => text(byClass(tiles[i], "press-tile__name")[0]);
        const closed = () => String(tiles.slice(0, 6).map((tile) => Number(classes(tile).includes("is-bare"))));
        assert.equal(closed(), "1,1,1,1,1,1", "none is open");
        await flipOn(root, nameAt(3), true);
        await until(() => closed() === "0,0,0,0,1,1", "the first four to open");
        const open = gga[list][at];
        await flipOn(root, nameAt(2), false);
        await until(() => closed() === "0,0,1,1,1,1", "the third and fourth to close");
        assert.ok(gga[list][at] < open);
    });

for (const [file, name, read, value] of [
    ["src/ui/pages/world-4/rift/rift.js", "Levels completed", () => gga.Rift[0], 31],
    ["src/ui/pages/world-4/breeding/5-territory.js", "Territories unlocked", () => gga.OptionsListAccount[85], 20],
    ["src/ui/pages/world-4/breeding/2-upgrades.js", "Dead cells", () => gga.Breeding[3][8], 60000],
    ["src/ui/pages/world-4/breeding/6-arena.js", "Best round", () => gga.OptionsListAccount[89], 80],
    ["src/ui/pages/world-4/breeding/6-arena.js", "Best Crucible round", () => gga.OptionsListAccount[628], 15],
]) {
    test(`${name} saves on Enter`, async () => {
        const root = await openPage(file);
        assert.equal(stateOf(await save(root, name, "", value)), "success");
        assert.equal(read(), value);
    });
}

test("Spices: a jar's name leaves out what the page says, and its right side has all of it", async () => {
    const root = await openPage("src/ui/pages/world-4/cooking/4-spices.js");
    const { one, rows } = await pressOne(root, "Jungle");
    assert.match(text(one), /Jungle Spice/);
    typeAndEnter(rows[0], byTag(rows[0], "input")[0], 500);
    await until(() => gga.Meals[3][1] === 500, "the amount to save");
});

// Live test of the new pages: the game's own -1 and -25 stood there as numbers.
test("Spices: one never claimed says Locked, and a number for all leaves it out", async (t) => {
    const before = [...gga.Meals[3]];
    t.after(() => (gga.Meals[3] = before));
    gga.Meals[3][2] = -1;
    const root = await openPage("src/ui/pages/world-4/cooking/4-spices.js");
    assert.match(text(byClass(root, "press-tile")[2]), /Locked$/);
    const { rows } = await pressOne(root, "Encroaching Forest");
    const field = byTag(rows[0], "input")[0];
    assert.equal(field.value, "Locked");
    typeAndEnter(rows[0], field, 5);
    await until(() => gga.Meals[3][2] === 5, "it opens with an amount");
});

test("Spice claims: below 0 is none used, and how many more are left", async (t) => {
    const before = gga.OptionsListAccount[100];
    t.after(() => (gga.OptionsListAccount[100] = before));
    gga.OptionsListAccount[100] = -25;
    const root = await openPage("src/ui/pages/world-4/breeding/5-territory.js");
    const { one, rows } = await pressOne(root, "Spice claims today");
    assert.match(text(one), /25 more than usual left today\./);
    assert.equal(byTag(rows[0], "input")[0].value, "None");
    assert.doesNotMatch(text(root), /-25/);
});

test("the territories unlocked refuse a count over the game's 26", async () => {
    const root = await openPage("src/ui/pages/world-4/breeding/5-territory.js");
    const before = gga.OptionsListAccount[85];
    assert.equal(stateOf(await save(root, "Territories unlocked", "", 30)), "error");
    assert.equal(gga.OptionsListAccount[85], before);
});

// Review of #221: a write held at the server until `release`, for the paths `match` picks. `release.reached` resolves
// once such a write arrives.
const holdWrites = (match) => {
    const realFetch = globalThis.fetch;
    let release;
    let arrived;
    const held = new Promise((resolve) => (release = resolve));
    const reached = new Promise((resolve) => (arrived = resolve));
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write") && match(String(options?.body ?? ""))) {
            arrived();
            await held;
        }
        return realFetch(url, options);
    };
    return Object.assign(
        () => {
            release();
            globalThis.fetch = realFetch;
        },
        { reached }
    );
};
// Requests whose body `match` picks fail, the way a dropped connection does.
const failRequests = (match) => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        if (match(String(url), String(options?.body ?? ""))) throw new Error("the connection dropped");
        return realFetch(url, options);
    };
    return () => (globalThis.fetch = realFetch);
};

for (const [file, path, what] of [
    ["src/ui/pages/world-4/breeding/5-territory.js", 85, "the territories unlocked"],
    ["src/ui/pages/world-4/breeding/6-arena.js", 89, "the best round"],
    ["src/ui/pages/world-4/breeding/6-arena.js", 628, "the best crucible round"],
]) {
    test(`a value for ${what} that isn't a count is refused, not shown as an editable 0`, async (t) => {
        const before = gga.OptionsListAccount[path];
        t.after(() => (gga.OptionsListAccount[path] = before));
        gga.OptionsListAccount[path] = "invalid";
        const root = (await importRepo(file)).default.component();
        await until(
            () => text(root).includes(`Couldn't read ${what}. Refresh to try again.`),
            "the read to be refused"
        );
        gga.OptionsListAccount[path] = undefined;
        const fresh = await openPage(file);
        assert.ok(byClass(fresh, "press-tile").length > 0, "an untouched option reads as 0");
    });
}

test("a cape whose Slab cleanup fails stays on the vine, and flipping it off again finishes", async () => {
    const root = await openPage("src/ui/pages/world-4/cape-vine/cape-vine.js");
    const { id: capeId, name } = capeOf(root, true);
    gga.Cards[1] = [...(gga.Cards[1] ?? []), capeId];
    const restore = failRequests((url, body) => url.includes("/write") && body.includes("Cards[1]"));
    try {
        await flipOn(root, name, false);
        await until(() => noteOf(root, name) === "Not saved", "the cape to say the save failed");
        assert.ok(gga.Spelunk[54].includes(capeId), "the cape is still on the vine");
        assert.ok(gga.Cards[1].includes(capeId), "and on the Slab");
    } finally {
        restore();
    }
    await flipOn(root, name, false);
    await until(() => !gga.Spelunk[54].includes(capeId) && !gga.Cards[1].includes(capeId), "the retry to finish");
});

test("a cape added whose vine can't be read again shows on and says to refresh", async () => {
    const root = await openPage("src/ui/pages/world-4/cape-vine/cape-vine.js");
    const before = [...gga.Spelunk[54]];
    const { name } = capeOf(root, false);
    let written = false;
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        const body = String(options?.body ?? "");
        if (String(url).includes("/write") && body.includes("Spelunk[54]")) {
            const answer = await realFetch(url, options);
            written = true;
            return answer;
        }
        if (written && String(url).includes("/read") && body.includes("Spelunk[54]")) throw new Error("dropped");
        return realFetch(url, options);
    };
    try {
        await flipOn(root, name, true);
        const { one, switches } = await pressOne(root, name);
        await until(
            () => text(one).includes("Saved, but couldn't read the vine again. Refresh."),
            "the switch to say so"
        );
        assert.equal(gga.Spelunk[54].length, before.length + 1, "the cape is on the vine");
        assert.equal(Object.values(switches)[0].box.checked, true, "the switch shows it on");
    } finally {
        globalThis.fetch = realFetch;
        gga.Spelunk[54] = before;
    }
});

test("Unlock all waits for a jewel switched off just before, and unlocks it too", async (t) => {
    const before = [...gga.Lab[14]];
    t.after(() => (gga.Lab[14] = before));
    // Every jewel unlocked but one, so Unlock all has work to do.
    gga.Lab[14] = gga.Lab[14].map((_, i) => (i === 1 ? 0 : 1));
    const root = await openPage("src/ui/pages/world-4/laboratory/jewels.js");
    const release = holdWrites((body) => body.includes("Lab[14][0]"));
    try {
        flipOn(root, "Amethyst Rhinestone", false);
        await new Promise((resolve) => setTimeout(resolve, 30));
        click(buttonNamed(root, "Unlock all"));
        await new Promise((resolve) => setTimeout(resolve, 30));
    } finally {
        release();
    }
    // Both saves have ended by now (the fake game answers at once): the switch's, then Unlock all's after it.
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.deepEqual(
        gga.Lab[14].map((jewel, i) => [i, jewel]).filter(([, jewel]) => jewel !== 1),
        [],
        "every jewel unlocked, the one switched off too"
    );
});
