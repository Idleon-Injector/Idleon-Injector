// Each file runs in its own process, so each scenario gets a fresh copy of the cheat code.
// What the hooks on FirebaseStorage do, cheat on and off, written down before they moved to defineHook (#15):
// W1 companions, auto party, unban and Steam achievements.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "../known-bugs/index.mjs";
import { loadHookGame } from "./game-double.mjs";

const { game, set, setup, state, gga, context, cheat } = await loadHookGame();
const { cheatConfig } = state;
const firebase = context.FirebaseStorage;

gga.CustomLists = { h: { CompanionDB: [["mushG"], ["frogG"], ["gone"], ["beanG"]], ItemToCraftEXP: {} } };
gga.MonsterDefinitionsGET = {
    h: { mushG: { h: { Name: "Mush" } }, frogG: { h: { Name: "Frog" } }, beanG: { h: { Name: "" } } },
};
gga.OptionsListAccount = Array(610).fill(0);
gga.OtherPlayers = { h: { me: 0, Ann: 0, Bob: 0, Cyd: 0 } };
const owned = ["1,0,0,0,0", "7,1,2,3,0"];
game.returns.getCompanionInfoMe = () => owned.slice();
const { hookFailures, error } = await setup();
const { getPetTokens } = await importRepo("src/cheats/helpers/petTokens.js");

test("every hook these tests use installs", () => {
    assert.deepEqual([hookFailures, error], [[], undefined]);
});

test("companions: deleting and reordering do nothing while the fake list is on", async () => {
    game.returns.deleteCompanion = () => "deleted";
    game.returns.swapCompanionOrder = () => "swapped";
    assert.equal(firebase.deleteCompanion(1), "deleted");
    assert.equal(firebase.swapCompanionOrder(1, 2), "swapped");
    set("w1.companion");
    game.calls.length = 0;
    assert.equal(await firebase.deleteCompanion(1), 1);
    assert.equal(await firebase.swapCompanionOrder(1, 2), 1);
    assert.deepEqual(game.calls, []);
    set("w1.companion", false);
});

test("companions: with the cheat off the game's follower is the game's", () => {
    game.returns.setCompanionFollower = (place) => `follow ${place}`;
    game.returns.getCurrentCompanion = () => "7,1,2,3,0";
    assert.equal(firebase.setCompanionFollower(1), "follow 1");
    assert.equal(cheatConfig.w1.companion.current, "11");
    assert.equal(firebase.getCurrentCompanion(), "7,1,2,3,0");
});

test("companions: with the cheat on a pick is the pet at that place in the fake list, kept and never sent", () => {
    set("w1.companion");
    cheatConfig.w1.companion.companions = "3, 9:0";
    game.calls.length = 0;
    cheatConfig.w1.companion.current = "1";
    // The fake list: the owned 1 and 7, then 3 and 9. The game passes the place it clicked.
    assert.equal(firebase.setCompanionFollower(3), undefined);
    assert.equal(cheatConfig.w1.companion.current, "9");
    assert.ok(!game.calls.includes("setCompanionFollower"));
    // As the pets menu does: it reads the follower right after asking, then waits until a read differs from that one.
    assert.equal(firebase.getCurrentCompanion(), "1,0,0,0,0");
    // The whole entry, so the game's pets menu finds and marks it.
    assert.equal(firebase.getCurrentCompanion(), "9,0,0,0,0");
    assert.equal(firebase.getCompanionInfoMe().indexOf(firebase.getCurrentCompanion()), 3);
    firebase.setCompanionFollower(1);
    assert.equal(firebase.getCurrentCompanion(), "9,0,0,0,0");
    assert.equal(firebase.getCurrentCompanion(), "7,1,2,3,0");
    // A place past the list changes nothing.
    firebase.setCompanionFollower(40);
    assert.equal(cheatConfig.w1.companion.current, "7");
    assert.equal(firebase.getCurrentCompanion(), "7,1,2,3,0");
    // A pick the list doesn't hold (the config's own) is still the pet that follows.
    cheatConfig.w1.companion.current = "11";
    assert.equal(firebase.getCurrentCompanion(), "11");
    cheatConfig.w1.companion.companions = "";
    set("w1.companion", false);
});

test("companions: only the game's read in the same turn as its pick gets the follower from before", async () => {
    const { getFollowerId } = await importRepo("src/cheats/helpers/petFollower.js");
    set("w1.companion");
    cheatConfig.w1.companion.companions = "3, 9:0";
    cheatConfig.w1.companion.current = "1";
    // The pets menu asks and reads in one go (N.js: setCompanionFollower(n), then getCurrentCompanion()).
    firebase.setCompanionFollower(3);
    assert.equal(firebase.getCurrentCompanion(), "1,0,0,0,0");
    await null;
    assert.equal(firebase.getCurrentCompanion(), "9,0,0,0,0");
    // A pick nothing read in its turn: a later read, the injector's own included, gets the pick.
    firebase.setCompanionFollower(1);
    await null;
    assert.equal(getFollowerId(), 7);
    assert.equal(firebase.getCurrentCompanion(), "7,1,2,3,0");
    // Off and on again with no read between: the follower from before doesn't come back.
    firebase.setCompanionFollower(0);
    set("w1.companion", false);
    set("w1.companion");
    await null;
    assert.equal(firebase.getCurrentCompanion(), "1,0,0,0,0");
    cheatConfig.w1.companion.companions = "";
    cheatConfig.w1.companion.current = "11";
    set("w1.companion", false);
});

test("companions: w1 follower sets the cheat's pick while on, and asks the game for an owned pet while off", async () => {
    const { getFollowerId } = await importRepo("src/cheats/helpers/petFollower.js");
    const sent = [];
    game.returns.setCompanionFollower = (place) => void sent.push(place);
    set("w1.companion");
    assert.equal((await cheat("w1 follower 2")).ok, true);
    assert.equal(cheatConfig.w1.companion.current, "2");
    assert.deepEqual(sent, []);
    set("w1.companion", false);

    assert.equal((await cheat("w1 follower 1")).ok, true);
    assert.deepEqual(sent, [0]);
    for (const [action, why] of [
        ["w1 follower 3", "You don't own that pet."],
        ["w1 follower 40", "No pet has that id."],
        ["w1 follower x", "No pet has that id."],
    ]) {
        const result = await cheat(action);
        assert.equal(result.ok, false, action);
        assert.match(result.message, new RegExp(why.replace(".", "\\.")), action);
    }
    assert.deepEqual(sent, [0]);

    game.returns.getCurrentCompanion = () => "7,1,2,3,0";
    assert.equal(getFollowerId(), 7);
    game.returns.getCurrentCompanion = () => null;
    assert.equal(getFollowerId(), null);
    set("w1.companion");
    assert.equal(getFollowerId(), 2);
    set("w1.companion", false);
    cheatConfig.w1.companion.current = "11";
});

test("companions: every named companion with no list configured, minus pet-token picks", () => {
    assert.deepEqual(firebase.getCompanionInfoMe(), owned);
    set("w1.companion");
    cheatConfig.w1.companion.companions = "";
    assert.deepEqual(firebase.getCompanionInfoMe(), ["0,0,0,0,1", "1,0,0,0,1"]);
    gga.OptionsListAccount[606] = "1";
    assert.deepEqual(firebase.getCompanionInfoMe(), ["0,0,0,0,1"]);
    gga.OptionsListAccount[606] = 0;
    set("w1.companion", false);
});

test("companions: a configured list is merged with the owned companions, the config winning", () => {
    set("w1.companion");
    cheatConfig.w1.companion.companions = " 3 , 7:0, x, 9:1";
    assert.deepEqual(firebase.getCompanionInfoMe(), ["1,0,0,0,0", "7,0,0,0,0", "3,0,0,0,1", "9,0,0,0,1"]);
    cheatConfig.w1.companion.companions = [2, "5", "1,9,9,9,0"];
    assert.deepEqual(firebase.getCompanionInfoMe(), ["1,9,9,9,0", "7,1,2,3,0", "2,0,0,0,1", "5,0,0,0,1"]);
    gga.OptionsListAccount[606] = "2,5";
    assert.deepEqual(firebase.getCompanionInfoMe(), ["1,9,9,9,0", "7,1,2,3,0"]);
    gga.OptionsListAccount[606] = 0;
    const other = { custom: true };
    cheatConfig.w1.companion.companions = other;
    assert.equal(firebase.getCompanionInfoMe(), other);
    cheatConfig.w1.companion.companions = "";
    set("w1.companion", false);
});

test("companions: pet tokens see the real owned companions while the fake list is on", () => {
    set("w1.companion");
    assert.deepEqual(getPetTokens().ownedPets, [
        { id: 1, plus: false },
        { id: 7, plus: false },
    ]);
    game.returns.getCompanionInfoMe = () => null;
    assert.deepEqual(getPetTokens().ownedPets, []);
    game.returns.getCompanionInfoMe = () => owned.slice();
    set("w1.companion", false);
});

test("auto party: a short party is filled with other online players", () => {
    game.returns.getPartyMembers = () => [["me", "w1", 1]];
    assert.deepEqual(firebase.getPartyMembers(), [["me", "w1", 1]]);
    set("wide.autoparty");
    assert.deepEqual(firebase.getPartyMembers(), [
        ["me", "w1", 1],
        ["Ann", "w1", 0],
        ["Bob", "w1", 0],
        ["Cyd", "w1", 0],
    ]);
    game.returns.getPartyMembers = () => [];
    assert.deepEqual(firebase.getPartyMembers(), []);
    game.returns.getPartyMembers = () => "offline";
    assert.equal(firebase.getPartyMembers(), "offline");
    set("wide.autoparty", false);
});

test("unban: the game's marked-file cleanup never runs while unban is configured", () => {
    game.returns.cleanMarkedFiles = () => "cleaned";
    assert.equal(firebase.cleanMarkedFiles(), undefined);
    cheatConfig.unban = false;
    assert.equal(firebase.cleanMarkedFiles(), "cleaned");
    cheatConfig.unban = true;
});

test("steam achievements: each one is sent once, and none while disabled", () => {
    const sent = [];
    game.returns.areaCheck = (id) => sent.push(id);
    cheatConfig.steamachieve = false;
    assert.equal(firebase.areaCheck("a"), undefined);
    cheatConfig.steamachieve = true;
    firebase.areaCheck("a");
    firebase.areaCheck("b");
    assert.equal(firebase.areaCheck("a"), undefined);
    assert.deepEqual(sent, ["a", "b"]);
});
