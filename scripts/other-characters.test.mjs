// Changes to characters not in play, in the game's cloud save: the game leaves these out, so they would be gone at its
// next start (it loads the cloud's save). The entries are named and shaped as the game's load reads them back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { createFakeGame } from "./page-shots/fake-game.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const data = fakeGameData();
const gga = data.gga;
const record = () => ({
    h: {
        Lv0: [10, 1],
        AnvilPAstats: [5, 0],
        PostOfficeInfo: [[400], [6]],
        SkillLevels: [3, 0, 7],
        QuestComplete: { h: { Glumlee1: 1 } },
        OptionsList: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, [710, 10], 2, [1, 0], 5],
        PersonalValuesMap: { h: { StatList: [1, 2], StarSign: "3,4", MinigamePlays: 2 } },
        InventoryOrder: ["Copper"],
    },
});
Object.assign(gga, {
    UserInfo: ["Ann", 0],
    GetPlayersUsernames: ["Ann", "Bob", "Cat"],
    PlayerDATABASE: { h: { Ann: record(), Bob: record(), Cat: record() } },
});
await createFakeGame(data);
const { firebase } = await importRepo("src/cheats/core/globals.js");
const sent = [];
for (const method of ["", "String", "List", "JsonList", "Map"])
    firebase[`addSaveEntry${method}`] = (key, value) => sent.push([key, method, structuredClone(value)]);
firebase.getLoadMap = () => ({ h: { 0: 3, 1: 4 } });
firebase.commitSave = () => "saved";
await importRepo("src/cheats/hooks/firebase.js");
(await importRepo("src/cheats/core/hooks.js")).installHooks();
const { writePath, writePaths, deletePath } = await importRepo("src/cheats/utils/pathResolver.js");

const save = () => {
    sent.length = 0;
    assert.equal(firebase.commitSave(), "saved");
    return Object.fromEntries(sent.map(([key, method, value]) => [key, [method, value]]));
};
const plain = (value) => JSON.parse(JSON.stringify(value));

test("nothing changed: the game's save goes as it is", () => {
    writePath("gga.PlayerDATABASE.h.Bob.h.InventoryOrder[0]", "Iron"); // the game saves what the others carry itself
    writePath("gga.Lv0[1]", 2);
    assert.deepEqual(save(), {});
});

test("a changed field of a character not in play goes along, whole, under the game's own name for it", () => {
    writePath("gga.PlayerDATABASE.h.Bob.h.AnvilPAstats[1]", 77);
    writePaths([
        { path: "gga.PlayerDATABASE.h.Bob.h.PostOfficeInfo[0][0]", value: 33 },
        { path: "gga.PlayerDATABASE.h.Cat.h.Lv0[0]", value: 9 },
        { path: "gga.PlayerDATABASE.h.Cat.h.SkillLevels[0]", value: 0 },
        { path: "gga.PlayerDATABASE.h.Cat.h.OptionsList[14]", value: 6 },
        { path: "gga.PlayerDATABASE.h.Cat.h.PersonalValuesMap.h.StarSign", value: "5" },
        { path: "gga.PlayerDATABASE.h.Cat.h.QuestComplete.h.Glumlee2", value: 1 },
    ]);
    deletePath("gga.PlayerDATABASE.h.Cat.h.QuestComplete.h.Glumlee1");
    const entries = plain(save());
    assert.deepEqual(entries, {
        AnvilPAstats_1: ["List", [5, 77]],
        POu_1: ["JsonList", [33, 6]],
        Lv0_2: ["List", [9, 1]],
        SL_2: ["Map", { h: { 0: 0, 1: 0, 2: 7 } }],
        OptL_2: ["List", [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 6]],
        OptL2_2: [
            "List",
            [
                [710, 10],
                [1, 0],
            ],
        ],
        PVStatList_2: ["List", [1, 2]],
        PVtStarSign_2: ["String", "5"],
        PVMinigamePlays_2: ["", 2],
        QuestComplete_2: ["Map", { h: { Glumlee2: 1 } }],
    });
    assert.deepEqual(plain(save()), entries, "and with every save after it, until they are played");
});

test("once a character plays, the game saves it from then on: its old record never goes over that", () => {
    gga.UserInfo[0] = "Bob";
    assert.ok(!("AnvilPAstats_1" in save()));
    gga.UserInfo[0] = "Ann";
    const entries = save();
    assert.ok(!("AnvilPAstats_1" in entries), "nor when another one plays again");
    assert.ok("Lv0_2" in entries, "the other one's change still goes");
});

test("a value the game refuses keeps neither the other changes nor the save back", (t) => {
    const errors = t.mock.method(console, "error", () => {});
    gga.PlayerDATABASE.h.Cat.h.PostOfficeInfo = 5;
    writePath("gga.PlayerDATABASE.h.Cat.h.PostOfficeInfo", 5);
    assert.ok("Lv0_2" in save());
    assert.equal(errors.mock.callCount(), 1);
});

test("a cheat that changes the records itself is in it too: cards copied to everyone", async () => {
    await importRepo("src/cheats/cheats/wide.js");
    const { runCheat } = await importRepo("src/cheats/core/registration.js");
    gga.CardPreset = [["CardsA1"], ["CardsB2"]];
    for (const { h } of Object.values(gga.PlayerDATABASE.h)) h.PlayerStuff = [0, 0, 1];
    assert.equal((await runCheat("wide cardcopy")).ok, true);
    assert.deepEqual(plain(save()).CardEquip_1, ["List", ["CardsB2"]]);
});
