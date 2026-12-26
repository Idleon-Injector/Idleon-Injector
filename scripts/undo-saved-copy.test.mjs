// Undo when a page saves a character's value to both of its copies: the live one the game plays with, and the one in
// PlayerDATABASE the game brings up to date when it saves. Undo puts back the live one, so until the game saves the
// other still holds what was undone. A page leaves out the copy that has the value already (the Wardrobe, the Attire
// Rack), so the next change can write only that old copy: Undo then put its old value on the character.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";
import {
    savedLoadout,
    wardrobeComputed,
    wardrobeDefinitions,
    wardrobeGga,
    wardrobeLists,
} from "./wardrobe-fixture.mjs";

const MAIN = "Lumi_Main";
const ALT = "Lumi_Alt";
const fixture = fakeGameData();
Object.assign(fixture.gga, wardrobeGga(MAIN, ALT));
Object.assign(fixture.gga.ItemDefinitionsGET.h, wardrobeDefinitions());
Object.assign(fixture.gga.CustomLists.h, wardrobeLists());
Object.assign(fixture.computed, wardrobeComputed());
const { router, game } = await createFakeApi(fixture);
await loadUi(router);
const gga = game.gga;
const { fetchChanges, readComputed } = await importRepo("src/ui/services/api.js");
const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
const { writeManyVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
const { withAction } = await importRepo("src/ui/services/changeLog.js");

const saved = (name) => gga.PlayerDATABASE.h[name].h;
// A character's live copies by the name PlayerDATABASE has for them, as the game's own save writes them.
const LIVE = {
    Prayers: () => gga.PrayersActive,
    CardEquip: () => gga.Cards[2],
    CardPreset: () => gga.CardPreset,
    CSetEq: () => gga.Cards[3],
};
const gameSaves = () => {
    for (const [field, live] of Object.entries(LIVE)) saved(gga.UserInfo[0])[field] = structuredClone(live());
};
const switchTo = (name) => {
    gameSaves();
    const next = structuredClone(saved(name));
    gga.PrayersActive = next.Prayers;
    gga.CardPreset = next.CardPreset;
    gga.Cards[2] = next.CardEquip;
    gga.Cards[3] = next.CSetEq;
    gga.UserInfo[0] = name;
};
const worn = () => structuredClone(Object.fromEntries(Object.entries(LIVE).map(([field, live]) => [field, live()])));
const wornBy = (name) => {
    const copy = saved(name);
    return structuredClone(Object.fromEntries(Object.keys(LIVE).map((field) => [field, copy[field]])));
};

const ONLY_CARDS = { gear: false, tools: false, food: false, chips: false, obols: false };
// A changes the first card, the set and the prayers; B has the ones worn at the start and another second card.
const A = savedLoadout({ name: "A", cards: ["w7b7", ...Array(7).fill("B")] });
const B = savedLoadout({
    name: "B",
    cards: ["wolfB", "w7b7", ...Array(6).fill("B")],
    cardSet: -1,
    prayers: [1, 2, 5, ...Array(9).fill(-1)],
});

const preview = (loadout) => readComputed("wardrobe", "preview", [{ loadout, parts: ONLY_CARDS }]);
const act = async (writes) => {
    assert.ok(writes.length);
    await withAction({ label: "test" }, () => writeManyVerified(writes));
    return (await fetchChanges()).actions[0].id;
};
const equip = async (loadout) => act((await preview(loadout)).writes);

let before;
beforeEach(() => {
    gga.UserInfo[0] = MAIN;
    gga.PrayersActive = [1, 2, ...Array(10).fill(-1)];
    gga.Cards[2] = ["wolfB", ...Array(7).fill("B")];
    gga.Cards[3] = { h: {} };
    gga.CardPreset = [gga.Cards[2].slice(), Array(8).fill("B")];
    gameSaves();
    Object.assign(saved(ALT), wornBy(MAIN));
    before = worn();
});
let kept;
beforeEach(() => (kept = structuredClone(gga.PlayerDATABASE.h[MAIN].h)));
afterEach(() => Object.assign(gga.PlayerDATABASE.h[MAIN].h, kept));

test("equip A, undo, equip B, undo, with no game save between: the cards, set and prayers of the start are back", async () => {
    await undoAction(await equip(A));
    assert.deepEqual(worn(), before, "after A's Undo");
    const id = await equip(B);
    assert.equal(gga.Cards[2][1], "w7b7", "B is on");
    await undoAction(id);
    assert.deepEqual(worn(), before, "nothing of A is on the character");
});

test("the same with another character switched to between Equip and Undo: the first one has its own back", async () => {
    await undoAction(await equip(A));
    const id = await equip(B);
    switchTo(ALT);
    const alt = worn();
    await undoAction(id);
    assert.deepEqual(wornBy(MAIN), before);
    assert.deepEqual(worn(), alt, "the one in play keeps what it wears");
    switchTo(MAIN);
    assert.deepEqual(worn(), before);
});

test("the same for a character that is not in play: its saved copy is the only one, and goes back as it was", async () => {
    const root = `PlayerDATABASE.h[${ALT}].h.`;
    const cards = (first, second) => [
        { path: `${root}CardEquip[0]`, value: first },
        { path: `${root}CardEquip[1]`, value: second },
        { path: `${root}Prayers[0]`, value: first === "w7b7" ? 0 : 1 },
    ];
    const start = wornBy(ALT);
    await undoAction(await act(cards("w7b7", "B")));
    assert.deepEqual(wornBy(ALT), start);
    await undoAction(await act(cards("wolfB", "w7b7")));
    assert.deepEqual(wornBy(ALT), start);

    // Switched to in between: the old value goes on the character itself.
    const id = await act(cards("w7b7", "B"));
    switchTo(ALT);
    assert.equal(gga.Cards[2][0], "w7b7");
    await undoAction(id);
    assert.deepEqual(worn(), start);
});

test("only the saved copy written, as a page does when the live one has the value: the log has the live old value", async () => {
    saved(MAIN).CardEquip[0] = "w7b7"; // what an Undo left there
    const id = await act([{ path: `PlayerDATABASE.h[${MAIN}].h.CardEquip[0]`, value: "wolfB" }]);
    const [action] = (await fetchChanges()).actions;
    assert.equal(action.entries[0].before, "wolfB");
    await undoAction(id);
    assert.equal(gga.Cards[2][0], "wolfB");
});

test("a value only the saved copy has keeps its own old value", async () => {
    saved(MAIN).OnlySaved = [3];
    await act([{ path: `PlayerDATABASE.h[${MAIN}].h.OnlySaved[0]`, value: 4 }]);
    const [action] = (await fetchChanges()).actions;
    assert.equal(action.entries[0].hasBefore, true);
    assert.equal(action.entries[0].before, 3);
});

test("what a key holds of the character goes back to it after a switch, and what it holds of the account stays there", async () => {
    gga.PostOfficeInfo = [[], [], [], [[5, 0]]];
    for (const name of [MAIN, ALT])
        Object.assign(saved(name), {
            ObolEquippedOrder: ["ObolBronzePop", "Blank", "Blank", "Blank"],
            PostOfficeInfo: [[5, 0]],
        });
    const family = gga.ObolEquippedOrder[1][0];
    const own = gga.ObolEquippedOrder[0][1];
    const level = gga.Cards[0].h.w7b7;
    const id = await act([
        { path: "ObolEquippedOrder[0][1]", value: "ObolKruk" },
        { path: "ObolEquippedOrder[1][0]", value: "ObolHyper0" },
        { path: "Cards[0].h.w7b7", value: 9 },
        { path: "PostOfficeInfo[3][0][0]", value: 6 },
    ]);
    // The game saves Main and loads Alt.
    saved(MAIN).ObolEquippedOrder = gga.ObolEquippedOrder[0].slice();
    saved(MAIN).PostOfficeInfo = structuredClone(gga.PostOfficeInfo[3]);
    switchTo(ALT);
    gga.ObolEquippedOrder[0] = saved(ALT).ObolEquippedOrder.slice();
    gga.PostOfficeInfo[3] = structuredClone(saved(ALT).PostOfficeInfo);
    await undoAction(id);
    assert.equal(saved(MAIN).ObolEquippedOrder[1], own);
    assert.equal(saved(MAIN).PostOfficeInfo[0][0], 5);
    assert.equal(gga.ObolEquippedOrder[1][0], family);
    assert.equal(gga.Cards[0].h.w7b7, level);
    assert.equal(gga.ObolEquippedOrder[0][1], "Blank", "Alt's own");
});

test("a character who comes into play while the old values are read never lends the other one its own", async () => {
    saved(ALT).CardEquip[0] = "w7b7";
    const read = router.routes.POST.get("/api/game/gga/read-many");
    let reads = 0;
    router.routes.POST.set("/api/game/gga/read-many", async (req, res) => {
        // The first read is of the saved copy, the second of the live one.
        if (++reads === 2) switchTo(ALT);
        return read(req, res);
    });
    try {
        await act([{ path: `PlayerDATABASE.h[${MAIN}].h.CardEquip[0]`, value: "mini6a" }]);
    } finally {
        router.routes.POST.set("/api/game/gga/read-many", read);
    }
    const [action] = (await fetchChanges()).actions;
    assert.equal(action.entries[0].character, MAIN);
    assert.equal(action.entries[0].hasBefore, false);
    await assert.rejects(undoAction(action.id), /old value unknown/);
});
