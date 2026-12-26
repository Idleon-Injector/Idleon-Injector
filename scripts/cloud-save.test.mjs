// When the game's cloud saves stop getting through: said after 10 minutes of play, gone after the next one that does.
// The game's side as it is in play: a one-second timer counts CloudsaveTimer and CloudSaveCD up and saves every 240 s,
// and the save has a status (0 on its way, 1 saved, 2 refused) that is 0 again as the next one begins.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { loadHookGame } from "./hooks/game-double.mjs";

const { context, gga, set, setup, state } = await loadHookGame();
let status = 0;
let answer = 1; // what the server makes of a save; 0 = no answer (offline)
let begun = 0;
context.FirebaseStorage.saveStatus = () => status;
context.FirebaseStorage.beginSave = () => (status = 0);
context.FirebaseStorage.commitSave = () => {
    begun++;
    status = answer;
};
gga.CloudSaveCD = [0];
gga.CloudsaveTimer = 5000;
gga.CustomLists = { h: {} };
gga.ItemDefinitionsGET = { h: {} };
await setup();
const { cloudSaveTrouble, onCloudSaveTrouble, saveNow } = await importRepo("src/cheats/core/cloudSave.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");
const { getHookFailures } = await importRepo("src/cheats/core/hooks.js");

const cloudSave = () => {
    context.FirebaseStorage.beginSave();
    context.FirebaseStorage.commitSave();
};
let inDungeon = false;
const play = (minutes) => {
    for (let second = 0; second < minutes * 60; second++) {
        gga.CloudsaveTimer++;
        gga.CloudSaveCD[0]++;
        if (gga.CloudSaveCD[0] > 240 && !inDungeon) {
            gga.CloudSaveCD[0] = 0;
            gga.CloudsaveTimer -= 2;
            cloudSave();
            gga.CloudsaveTimer += 2;
        }
    }
};
const page = { style: { opacity: "" } };
globalThis.document = { getElementById: (id) => (id === "openfl-content" ? page : null) };

beforeEach(() => {
    [inDungeon, answer, page.style.opacity] = [false, 1, ""];
    set("cloudz", false);
    gga.CloudSaveCD[0] = 0;
    cloudSave();
    assert.equal(cloudSaveTrouble(), null);
});

test("its hooks install", () => {
    assert.deepEqual(
        getHookFailures().filter((line) => line.startsWith("cloudSave")),
        []
    );
});

test("saves that get through say nothing, however long the game runs", () => {
    const before = begun;
    play(60);
    assert.ok(begun - before >= 14);
    assert.equal(cloudSaveTrouble(), null);
});

test("offline: said from 10 minutes on, counted from the last save that got through, and gone after the next", () => {
    answer = 0;
    play(9.9);
    assert.equal(cloudSaveTrouble(), null);
    play(0.2);
    assert.deepEqual(cloudSaveTrouble(), { minutes: 10, why: "internet" });
    play(2);
    assert.deepEqual(readComputed("cloudSave", "trouble"), { value: { minutes: 12, why: "internet" } });
    status = 1; // back online, the save on its way arrives
    assert.equal(cloudSaveTrouble(), null);
    play(3);
    assert.equal(cloudSaveTrouble(), null);
});

test("a save that arrives between two reads counts, also when the next one is on its way by then", () => {
    answer = 0;
    play(5);
    status = 1;
    play(8); // two more begin, neither arrives
    assert.equal(cloudSaveTrouble(), null, "9 minutes since the one that arrived began");
    play(2);
    assert.deepEqual(cloudSaveTrouble(), { minutes: 10, why: "internet" });
});

test("only played seconds count: not a load's jump, not a wait at character select", () => {
    answer = 0;
    play(8);
    gga.CloudsaveTimer += 2; // going to character select
    gga.CloudsaveTimer = 90000; // the cloud's count, as a load writes it
    gga.CloudsaveTimer = 90000;
    assert.equal(cloudSaveTrouble(), null);
    play(3);
    assert.equal(cloudSaveTrouble().minutes, 11);
});

test("in a dungeon the game holds its save back: that time doesn't count", () => {
    inDungeon = true;
    play(40);
    assert.equal(cloudSaveTrouble(), null);
    inDungeon = false;
    play(0.1);
    assert.equal(cloudSaveTrouble(), null);
});

test("another account after a logout starts from nothing", () => {
    answer = 0;
    play(12);
    gga.CloudsaveTimer = 0;
    assert.equal(cloudSaveTrouble(), null);
});

test("the reason: the cheat, another account, a save the server refused, or the internet", () => {
    answer = 0;
    play(12);
    status = 2;
    assert.equal(cloudSaveTrouble().why, "refused");
    page.style.opacity = "0.5";
    status = 0;
    assert.equal(cloudSaveTrouble().why, "account");
    set("cloudz");
    assert.equal(cloudSaveTrouble().why, "cheat");
});

test("with the cheat on from a good save on, the line comes too; turned off, the next save ends it", () => {
    set("cloudz");
    play(12);
    assert.deepEqual(cloudSaveTrouble(), { minutes: 12, why: "cheat" });
    set("cloudz", false);
    assert.deepEqual(cloudSaveTrouble(), { minutes: 12, why: "" }, "no save is on its way: nothing to blame yet");
    play(0.2);
    assert.equal(cloudSaveTrouble(), null);
});

test("a game update that takes the status away: nothing said, and the game's second goes on", () => {
    const { saveStatus } = context.FirebaseStorage;
    context.FirebaseStorage.saveStatus = undefined;
    play(15);
    assert.equal(cloudSaveTrouble(), null);
    context.FirebaseStorage.saveStatus = saveStatus;
    assert.equal(state.cheatState.cloudz, false);
});

test("the strip in the game's bar is told once a minute while it lasts, and once when a save got through", () => {
    const told = [];
    onCloudSaveTrouble((trouble) => told.push(trouble?.minutes ?? null));
    play(12);
    assert.deepEqual(told, []);
    answer = 0;
    play(12.1);
    assert.ok(told.length > 1 && told.every((minutes, i) => minutes === 10 + i), String(told)); // from the last good save
    answer = 1;
    play(4.1);
    assert.equal(told.at(-1), null);
    assert.equal(told.filter((minutes) => minutes === null).length, 1);
    onCloudSaveTrouble(null);
});

// The crash rescue's save before it loads a game without pictures again.
test("a save asked for goes with the next second, once, and is answered when it got through", async () => {
    const before = begun;
    let answered;
    const save = saveNow().then((through) => (answered = through));
    play(1 / 60);
    assert.equal(begun, before + 1);
    await Promise.resolve();
    assert.equal(answered, undefined, "sent, not through yet");
    play(1 / 60);
    await save;
    assert.equal(answered, "saved");
    play(1);
    assert.equal(begun, before + 1, "the next one is 4 minutes away again");
});

test("a save asked for that can't get through: why not, at the latest after 15 s", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    answer = 2;
    const refused = saveNow();
    play(2 / 60);
    assert.equal(await refused, "later");

    answer = 0;
    const offline = saveNow();
    play(15 / 60);
    t.mock.timers.tick(15_000);
    assert.equal(await offline, "internet");

    Object.defineProperty(globalThis, "navigator", { value: { onLine: false }, configurable: true });
    let sent = begun;
    assert.equal(await saveNow(), "internet");
    assert.equal(begun, sent, "the one on its way is enough");
    answer = 1;
    cloudSave();
    play(1 / 60);
    answer = 0;
    sent = begun;
    const noInternet = saveNow();
    play(1 / 60);
    t.mock.timers.tick(3000);
    assert.equal(await noInternet, "internet");
    assert.equal(begun, sent + 1);
    navigator.onLine = true;

    [answer, inDungeon] = [1, true];
    const before = begun;
    const dungeon = saveNow();
    play(15 / 60);
    t.mock.timers.tick(15_000);
    assert.equal(await dungeon, "later");
    assert.equal(begun, before, "the game holds its saves back there");

    set("cloudz");
    assert.equal(await saveNow(), "nothing", "none will ever go");
});

test("at character select there is nothing to save, but a logout's save on its way is waited for", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const later = async (ms) => {
        for (; ms > 0; ms -= 500) {
            await Promise.resolve();
            t.mock.timers.tick(500);
            await Promise.resolve();
        }
    };
    const { engine } = context["com.stencyl.Engine"];
    engine.scene = { name: "PlayerSelect" };
    const before = begun;
    assert.equal(await saveNow(), "nothing");
    assert.equal(begun, before, "none is asked for");

    answer = 0;
    cloudSave();
    const offline = saveNow();
    await later(16_000);
    assert.equal(await offline, "internet");
    const slow = saveNow();
    await later(2000);
    status = 1;
    await later(1000);
    assert.equal(await slow, "saved");

    cloudSave();
    const refused = saveNow();
    status = 2;
    await later(1000);
    assert.equal(await refused, "nothing", "never called saved");
    engine.scene = { name: "vSpiritaTown" };
});
