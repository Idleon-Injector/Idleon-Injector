// The world maps' places for Account > Map: open or locked per character by the game's own rule, and opening, locking
// and undoing them by the portals that lead there. The maps are the game's (N.js 146), the kills a real account's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { DEATH_NOTE, KILLS, MAPS } from "./map-places-fixture.mjs";
import { createFakeGame } from "./page-shots/fake-game.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const map = (values = {}) => ({ h: { ...values } });
const byMap = (pick, other) => Array.from({ length: 327 }, (_, id) => pick(MAPS.find(([n]) => n === id)) ?? other);

const fixture = fakeGameData();
Object.assign(fixture.gga.CustomLists.h, {
    MapName: byMap((row) => row?.[1], "Z"),
    MapDispName: byMap((row) => row?.[2], "Z"),
    MapAFKtarget: byMap((row) => row?.[3], "Nothing"),
    // The game's lists hold strings.
    MapDetails: byMap(
        (row) => row && [row[6].map(String), ["0"], row[7].map(String)],
        [["0"], ["0"], ["9999", "9999"]]
    ),
    SceneTransitions: byMap((row) => row?.[8].map((to, i) => [String(i), to]), [["Z", "Z"]]),
    DeathNoteMobs: DEATH_NOTE,
});
fixture.gga.CustomMaps = map({ MapMulticharReq: map({ 255: 2, 311: 6 }) });
fixture.gga.MonsterDefinitionsGET = map(
    Object.fromEntries(MAPS.map(([, , , monster, Name, AFKtype]) => [monster, map({ Name, AFKtype })]))
);
const game = await createFakeGame(fixture);
const gga = game.gga;
const { behavior, bEngine, firebase } = await importRepo("src/cheats/core/globals.js");
const { mapPlaces } = await importRepo("src/cheats/helpers/mapPlaces.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");
const { runCheat } = await importRepo("src/cheats/core/registration.js");

// The real hook on the game's cloud save. `sent`: what it adds before the game sends it.
const sent = [];
firebase.addSaveEntryJsonList = (key, list) => sent.push([key, structuredClone(list)]);
firebase.commitSave = () => sent.push("sent");
await importRepo("src/cheats/hooks/firebase.js");
const hooks = await importRepo("src/cheats/core/hooks.js");
hooks.installHooks();

const [ME, SECOND, THIRD] = Object.keys(KILLS);
const KEYS = [
    "KillsLeft2Advance", "PlayerDATABASE", "GetPlayersUsernames", "UserInfo", "Lv0", "NPCdialogue", "CharacterClass",
    "NONdummies", "CurrentMap", "OptionsListAccount", "SceneEvents_n",
]; // prettier-ignore

/** Three characters, the first in play. `kills`: { name: { map: row } } on top of the real ones. */
function account(
    t,
    { kills = {}, level = 1, options = {}, buff = 0, form = null, arrows = [], at = 0, talked = {} } = {}
) {
    const saved = KEYS.map((key) => [key, gga[key]]);
    const scene = bEngine.scene.name;
    const readScene = Object.getOwnPropertyDescriptor(behavior, "getValueForScene");
    behavior.getValueForScene = (_, name) => (name === "_PortalsXY" ? arrows : undefined);
    fixture.computed._customBlock_GetBuffBonuses = { 45: buff };
    fixture.computed._customBlock_Windwalker = { CompassTempest: form === "Tempest" ? 1 : 0 };
    fixture.computed._customBlock_ArcaneType = { TesseractArcanist: form === "Arcanist" ? 1 : 0 };
    t.after(() => {
        if (readScene) Object.defineProperty(behavior, "getValueForScene", readScene);
        else delete behavior.getValueForScene;
        bEngine.scene.name = scene;
        for (const [key, value] of saved) value === undefined ? delete gga[key] : (gga[key] = value);
    });
    const list = (name) => byMap((row) => row && [...(kills[name]?.[row[0]] ?? KILLS[name][row[0]])], [0]);
    const player = (name) => ({
        KillsLeft2Advance: list(name),
        Lv0: Array(25).fill(level),
        NPCdialogue: map(talked),
    });
    Object.assign(gga, {
        ...player(ME),
        UserInfo: [ME],
        GetPlayersUsernames: [ME, SECOND, THIRD],
        PlayerDATABASE: map(Object.fromEntries([ME, SECOND, THIRD].map((name) => [name, map(player(name))]))),
        CharacterClass: 1,
        NONdummies: Array(70).fill(0),
        CurrentMap: at,
        OptionsListAccount: Object.assign(Array(700).fill(0), options),
        SceneEvents_n: "SceneEvents_0",
    });
}
const listOf = (name) => (name === ME ? gga : gga.PlayerDATABASE.h[name].h).KillsLeft2Advance;
const everything = () => JSON.stringify([ME, SECOND, THIRD].map(listOf));
const place = (id) => mapPlaces(Math.floor(id / 50) + 1).places.find((row) => row.id === id);
const run = async (command) => {
    const { ok, message } = await runCheat(command);
    return ok ? message : `refused: ${message}`;
};

test("a world's places, as the game's map has them", (t) => {
    account(t);
    const { value } = readComputed("map", "places", [1]);
    assert.deepEqual([value.inPlay, value.characters, value.rerun, value.form], [ME, [ME, SECOND, THIRD], false, null]);
    const ids = (keep) => value.places.filter(keep).map(({ id }) => id).sort((a, b) => a - b); // prettier-ignore
    // PlayerSelect (4), which has the town as its way back, is no place.
    const all = [0, 1, 2, 3, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 19, 24, 25, 26, 27, 32, 33, 34, 35, 37, 38, 43, 44, 45]; // prettier-ignore
    assert.deepEqual(ids(({ portal }) => portal), all); // prettier-ignore
    assert.deepEqual(
        ids(({ portal }) => !portal),
        [36]
    );
    assert.deepEqual(
        ids(({ always }) => always),
        [0, 1, 6, 38]
    );
    assert.deepEqual(
        ids(({ at }) => !at),
        [37, 38, 43]
    );
    const beans = place(14);
    assert.deepEqual(
        [beans.name, beans.at, beans.monster, beans.monsterName, beans.skill, beans.follows, beans.many],
        ["Valley Of The Beans", { x: 637, y: 220 }, "beanG", "Bored Bean", null, null, null]
    );
    assert.equal(place(8).follows, 15);
    assert.equal(place(7).skill, "Mining");
    assert.equal(place(55).skill, "Fishing");
    assert.deepEqual(readComputed("map", "places", [9]), { error: "Say which world, 1 to 7." });
});

test("open or locked, what's left, and the locked places before it, for each character", (t) => {
    account(t, { kills: { [SECOND]: { 2: [25], 14: [12.4, 0], 16: [60, 3000] } } });
    const beans = place(14).characters;
    assert.deepEqual([beans[ME].open, beans[SECOND].open, beans[SECOND].left], [true, false, 25]);
    assert.deepEqual(place(16).characters[SECOND], { open: false, left: 13, clears: 0, way: [14], returns: false });
    assert.deepEqual(place(24).characters[SECOND].way, [14, 16, 19]);
    assert.equal(place(17).characters[SECOND].open, true, "open whether or not the way to it is");
});

test("a town opens by the portal of the town before it, not by the free one back", async (t) => {
    account(t, { kills: { [ME]: { 0: [1, 0] } } });
    assert.deepEqual(
        [place(50).always, place(50).characters[ME].open, place(50).characters[ME].left],
        [false, false, 1]
    );
    assert.deepEqual([place(51).always, place(54).always, place(101).always], [true, true, true]);
    assert.match(await run("map open 50"), /^YumYum Grotto opened for/);
    assert.deepEqual(listOf(ME)[0], [0, 0]);
    assert.deepEqual(listOf(ME)[100], KILLS[ME][100]);
});

test("the way to an always open place opens the town before it", async (t) => {
    account(t, { kills: { [ME]: { 0: [1, 0] } } });
    assert.ok(place(51).characters[ME].way.includes(50));
    await run("map way 51");
    assert.equal(place(50).characters[ME].open, true);
    assert.deepEqual(place(51).characters[ME].way, []);
    assert.equal(await run("map open 51"), "refused: Jar Bridge is always open.");
});

test("a number between 0 and 1 is open, and opening makes it count for a portal that wants more characters", async (t) => {
    account(t, { kills: { [ME]: { 255: [0.5] }, [SECOND]: { 255: [0] }, [THIRD]: { 255: [400000] } } });
    assert.deepEqual(place(256).many, { need: 2, have: 1 });
    await run("map open 256");
    assert.deepEqual([place(256).many.have, place(256).characters[ME].open], [2, true]);
});

test("a portal that wants more characters stays shut until enough have it", async (t) => {
    const shut = { 255: [400000] };
    account(t, { kills: { [ME]: shut, [SECOND]: shut, [THIRD]: shut } });
    const stays = "Bamboo Laboredge stays shut until 2 characters have it open, 1 so far.";
    assert.equal(await run("map open 256"), `Bamboo Laboredge opened for ${ME}. ${stays} map undo puts it back.`);
    assert.equal(await run("map open 256"), `Nothing to change for ${ME}. ${stays}`);
    assert.deepEqual([place(256).many, place(256).characters[ME].open], [{ need: 2, have: 1 }, false]);
    assert.equal(await run(`map open 256 ${SECOND}`), `Bamboo Laboredge opened for ${SECOND}. map undo puts it back.`);
    assert.deepEqual([place(256).many, place(256).characters[ME].open], [{ need: 2, have: 2 }, true]);
    assert.equal(place(256).characters[THIRD].open, false);
});

test("open keeps kills past the portal's own; lock asks for the game's number and says what Death Note loses", async (t) => {
    account(t);
    const before = everything();
    const had = 25 - Math.ceil(KILLS[ME][2][0]);
    assert.ok(had > 25);
    assert.match(await run("map open 14"), /^Nothing to change/);
    assert.equal(everything(), before);
    assert.equal(place(14).characters[ME].clears, had);
    const said = await run("map lock 14");
    assert.ok(said.includes(`${had.toLocaleString("en-US")} Death Note kills cleared.`), said);
    assert.deepEqual(listOf(ME)[2], [25]);
    assert.deepEqual(listOf(SECOND)[2], KILLS[SECOND][2]);
    assert.equal(await run("map lock 14"), `Nothing to change for ${ME}: already locked.`);
    // A second portal's number isn't Death Note's.
    assert.equal(place(17).characters[ME].clears, 0);
    assert.doesNotMatch(await run("map lock 17"), /Death Note/);
    assert.match(await run("map undo"), /^Put back/);
});

test("a locked place keeps the kills made for it, and a broken number opens", async (t) => {
    account(t, { kills: { [ME]: { 2: [7], 14: [Number.NaN, 0] } } });
    await run("map lockall 1");
    assert.deepEqual(listOf(ME)[2], [7]);
    await run("map open 16");
    assert.deepEqual(listOf(ME)[14][0], 0);
});

test("Blunder Mountain Core's own portal locks with it but isn't a way in", async (t) => {
    account(t, { kills: { [ME]: { 44: [1000], 45: [1500] } } });
    await run("map open 45");
    assert.deepEqual([listOf(ME)[44], listOf(ME)[45]], [[0], [1500]]);
    listOf(ME)[45] = [0];
    await run("map lock 45");
    assert.deepEqual([listOf(ME)[44], listOf(ME)[45]], [[1000], [1500]]);
    assert.equal(place(45).characters[ME].open, false);
});

test("the way opens every locked place before it and nothing else", async (t) => {
    account(t, { kills: { [ME]: { 1: [21], 2: [25], 14: [50, 2000], 16: [60, 3000] } } });
    assert.deepEqual(place(16).characters[ME].way, [2, 14]);
    assert.equal(await run("map way 16"), `3 places opened for ${ME}. map undo puts it back.`);
    assert.deepEqual([1, 2, 14, 16].map((id) => listOf(ME)[id]), [[0], [0], [0, 2000], [60, 3000]]); // prettier-ignore
});

test("a whole world for every character, its own town with it, and undo to the exact numbers", async (t) => {
    account(t);
    const before = everything();
    const total = mapPlaces(1).places.filter(({ portal }) => portal).flatMap(({ characters }) => Object.values(characters)).reduce((sum, { clears }) => sum + clears, 0); // prettier-ignore
    const said = await run("map lockall 1 *");
    assert.ok(said.includes(`for all 3 characters. ${total.toLocaleString("en-US")} Death Note kills cleared.`), said);
    for (const name of [ME, SECOND, THIRD]) {
        assert.deepEqual(listOf(name)[0], KILLS[name][0], "the next world's town is the next world's");
        assert.deepEqual([listOf(name)[2], listOf(name)[14]], [[25], [50, 2000]]);
        assert.deepEqual(
            mapPlaces(1).places.filter((row) => row.portal && row.characters[name].open && !row.always),
            []
        );
    }
    const { undo } = mapPlaces(1);
    assert.deepEqual(undo.characters, [ME, SECOND, THIRD]);
    assert.equal(await run(`map undo ${undo.id + 1}`), "refused: Nothing to put back.");
    assert.equal(await run(`map undo ${undo.id}`), "Put back for all 3 characters.");
    assert.equal(everything(), before);
    assert.equal(await run("map undo"), "refused: Nothing to put back.");
    await run("map lockall 2");
    assert.equal(listOf(ME)[0][0], 1);
    await run("map openall 2");
    assert.equal(listOf(ME)[0][0], 0);
});

test("the sewers read as the Rats Nest they open with", async (t) => {
    account(t);
    await run("map lock 15");
    await run("map lock 14");
    const [sewers, nest] = [place(8).characters[ME], place(15).characters[ME]];
    assert.ok(nest.left > 0);
    assert.deepEqual(sewers, { ...nest, clears: 0 });
});

test("undo leaves out a character deleted since", async (t) => {
    account(t);
    const before = JSON.parse(everything());
    await run("map lock 14 *");
    const { h } = gga.PlayerDATABASE;
    const names = gga.GetPlayersUsernames;
    gga.GetPlayersUsernames = names.filter((name) => name !== SECOND);
    gga.PlayerDATABASE = map(Object.fromEntries(Object.entries(h).filter(([name]) => name !== SECOND)));
    assert.equal(await run("map undo"), "Put back for all 2 characters.");
    assert.deepEqual([listOf(ME), listOf(THIRD)], [before[0], before[2]]);
});

test("undo only for the character that was in play", async (t) => {
    account(t);
    await run("map lock 14 *");
    const locked = everything();
    gga.UserInfo = [SECOND];
    assert.equal(mapPlaces(1).undo, null);
    assert.equal(await run("map undo"), "refused: Character changed. Refresh.");
    gga.UserInfo = [ME];
    assert.equal(everything(), locked);
    gga.GetPlayersUsernames = ["Other"];
    assert.equal(await run("map undo"), "refused: No character in play.");
});

test("another character's row shared with others changes for that one only", async (t) => {
    account(t);
    const shared = [...KILLS[SECOND][2]];
    for (const name of [ME, SECOND, THIRD]) listOf(name)[2] = shared;
    await run(`map lock 14 ${THIRD}`);
    assert.deepEqual([listOf(ME)[2], listOf(SECOND)[2], listOf(THIRD)[2]], [shared, shared, [25]]);
    assert.deepEqual(shared, KILLS[SECOND][2]);
});

test("says which locks the game opens again", (t) => {
    account(t, { level: 24, talked: { Builder_Bird: 2 }, options: { 408: 1 } });
    // Mining 10 is reached, 81 isn't; both of a character's own.
    assert.deepEqual([place(7).characters[ME].returns, place(43).characters[ME].returns], [true, false]);
    assert.deepEqual([place(50).characters[THIRD].returns, place(100).characters[THIRD].returns], [true, false]);
    assert.equal(place(300).characters[ME].returns, true);
    assert.equal(place(14).characters[ME].returns, false);
});

test("a portal's arrow at the screen's edge lets nobody through while it's locked", async (t) => {
    const arrows = [[0, 0, 8, 0, 1], [0, 0, 9, 1, 1], [0, 0, 10, 1, 0]]; // prettier-ignore
    account(t, { at: 14, arrows });
    await run("map lockall 1");
    assert.deepEqual(arrows.map((arrow) => arrow[4]), [1, -1, 0]); // prettier-ignore
    await run("map undo");
    assert.deepEqual(arrows.map((arrow) => arrow[4]), [1, 1, 0]); // prettier-ignore
});

test("the cloud save takes the changed lists of characters not in play, which the game leaves out", async (t) => {
    account(t);
    assert.ok(!hooks.getHookFailures().some((f) => f.startsWith("map.places")), hooks.getHookFailures().join("\n"));
    const save = () => {
        sent.length = 0;
        firebase.commitSave();
        return sent;
    };
    await run(`map lock 14 ${SECOND}`);
    const others = gga.PlayerDATABASE.h;
    assert.deepEqual(save().filter(([key]) => key === "KLA_1"), [["KLA_1", others[SECOND].h.KillsLeft2Advance]]); // prettier-ignore
    assert.equal(sent.at(-1), "sent", "added before the game sends");
    assert.ok(!sent.some(([key]) => key === "KLA_0"), "the game writes the one in play itself");
    await run("map undo");
    assert.deepEqual(save().find(([key]) => key === "KLA_1")[1], others[SECOND].h.KillsLeft2Advance, "an undo too");
    gga.GetPlayersUsernames = gga.GetPlayersUsernames.filter((name) => name !== SECOND);
    assert.ok(!save().some(([key]) => key === "KLA_-1"), "not one deleted since");
    t.mock.method(console, "error", () => {});
    delete gga.PlayerDATABASE;
    assert.deepEqual(save(), ["sent"], "whatever breaks here, the game's save goes on");
});

test("refuses during a Void Trial Rerun, for the character in it only", async (t) => {
    account(t, { buff: 1 });
    assert.equal(mapPlaces(1).rerun, false, "another class with the number");
    await run("map lock 14");
    gga.CharacterClass = 5;
    const before = everything();
    const no = "refused: Not during a Void Trial Rerun: the game resets its portals after it.";
    assert.equal(mapPlaces(1).rerun, true);
    for (const command of ["map open 14", "map lock 16 *", "map lockall 1", "map undo"])
        assert.equal(await run(command), no);
    assert.equal(everything(), before);
    assert.match(await run(`map lock 14 ${SECOND}`), /^Valley Of The Beans locked/);
});

for (const form of ["Tempest", "Arcanist"])
    test(`names the form that goes by its own portals: ${form}`, (t) => {
        account(t, { form });
        assert.equal(mapPlaces(1).form, form);
    });

test("refuses what it can't do, and changes nothing", async (t) => {
    account(t);
    const before = everything();
    for (const [command, why] of [
        ["map open 1", "Spore Meadows is always open."],
        ["map lock 8", "Ploppy Sewers opens and locks with Rats Nest."],
        ["map open 36", "No portal leads to Dewdrop Colosseum."],
        ["map open 999", "No place has that number."],
        ["map open beans", "No place has that number."],
        ["map lock 14 Nobody", "Nobody isn't a character on this account."],
        ["map lockall 0", "Say which world, 1 to 7."],
        ["map lockall 1.5", "Say which world, 1 to 7."],
    ])
        assert.equal(await run(command), `refused: ${why}`);
    bEngine.scene.name = "PlayerSelect";
    assert.equal(await run("map lock 14"), "refused: No character in play.");
    assert.deepEqual(readComputed("map", "places", [1]), { error: "No character in play." });
    assert.equal(everything(), before);
});
