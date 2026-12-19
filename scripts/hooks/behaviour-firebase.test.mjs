// Each file runs in its own process, so each scenario gets a fresh copy of the cheat code.
// What the hooks on FirebaseStorage do, cheat on and off, written down before they moved to defineHook (#15):
// W1 companions, auto party, unban and Steam achievements.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "../known-bugs/index.mjs";
import { loadHookGame } from "./game-double.mjs";

const { game, set, setup, state, gga, context, cheat, events } = await loadHookGame();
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

test("companions: the game's pet list, deleting and reordering stay the player's own with the cheat on", () => {
    game.returns.deleteCompanion = () => "deleted";
    game.returns.swapCompanionOrder = () => "swapped";
    set("w1.companion");
    for (const companions of ["", "3, 9:0", "none"]) {
        cheatConfig.w1.companion.companions = companions;
        assert.deepEqual(firebase.getCompanionInfoMe(), owned, companions);
    }
    game.calls.length = 0;
    assert.equal(firebase.deleteCompanion(1, "7,1,2,3,0"), "deleted");
    assert.equal(firebase.swapCompanionOrder(0, 1), "swapped");
    assert.deepEqual(game.calls, ["deleteCompanion", "swapCompanionOrder"]);
    // The game's Pets+ marks (DNSM.CompanionLVz, ActorEvents_1.init) are built from this list: id -> its highest tier.
    const marks = {};
    for (const entry of firebase.getCompanionInfoMe()) {
        const [id, , , , plus] = entry.split(",");
        marks[id] = Math.max(marks[id] ?? 0, Number(plus));
    }
    assert.deepEqual(marks, { 1: 0, 7: 0 });
    cheatConfig.w1.companion.companions = "";
    set("w1.companion", false);
});

test("companions: with the cheat off the follower is the game's, and a game pick empties the injector's", () => {
    game.returns.setCompanionFollower = (place) => `follow ${place}`;
    game.returns.getCurrentCompanion = () => "7,1,2,3,0";
    assert.equal(cheatConfig.w1.companion.current, "");
    cheatConfig.w1.companion.current = "3";
    assert.equal(firebase.getCurrentCompanion(), "7,1,2,3,0");
    assert.equal(firebase.setCompanionFollower(1), "follow 1");
    assert.equal(cheatConfig.w1.companion.current, "");
});

test("companions: with the cheat on the last pick wins, the injector's or the game's", async () => {
    const { getFollowerId } = await importRepo("src/cheats/helpers/petFollower.js");
    const sent = [];
    game.returns.setCompanionFollower = (place) => void sent.push(place);
    game.returns.getCurrentCompanion = () => "7,1,2,3,0";
    set("w1.companion");
    cheatConfig.w1.companion.companions = "3:0";
    // No pick of the injector's: the game's own follower.
    assert.equal(firebase.getCurrentCompanion(), "7,1,2,3,0");
    // w1 follower: any pet, kept in the injector and never sent. The whole entry, so the pets menu finds it.
    assert.equal((await cheat("w1 follower 3")).ok, true);
    assert.equal(cheatConfig.w1.companion.current, "3");
    assert.equal(firebase.getCurrentCompanion(), "3,0,0,0,0");
    assert.equal(getFollowerId(), 3);
    // Shown at the tier the cheat gives it: every named pet is Pets+ with no list.
    cheatConfig.w1.companion.companions = "";
    assert.equal((await cheat("w1 follower 0")).ok, true);
    assert.equal(firebase.getCurrentCompanion(), "0,0,0,0,1");
    // A pet the player owns is their own entry.
    assert.equal((await cheat("w1 follower 1")).ok, true);
    assert.equal(firebase.getCurrentCompanion(), "1,0,0,0,0");
    assert.deepEqual(sent, []);
    // The Dog's MANAGE pick (here of the pet that really follows) reaches the game as it is, and the injector's goes.
    firebase.setCompanionFollower(1);
    assert.deepEqual(sent, [1]);
    assert.equal(cheatConfig.w1.companion.current, "");
    await null;
    assert.equal(getFollowerId(), 7);
    // Off: the game's own, whatever the injector holds.
    cheatConfig.w1.companion.current = "3";
    set("w1.companion", false);
    assert.equal(getFollowerId(), 7);
    cheatConfig.w1.companion.current = "";
});

test("companions: picking the pet that really follows while the injector's shows doesn't leave the menu waiting", async () => {
    game.returns.setCompanionFollower = () => undefined;
    game.returns.getCurrentCompanion = () => "7,1,2,3,0";
    set("w1.companion");
    cheatConfig.w1.companion.current = "1";
    // The menu asks for place 1 (the real 7), reads in the same turn, then waits for a read that differs.
    firebase.setCompanionFollower(1);
    assert.equal(firebase.getCurrentCompanion(), "1,0,0,0,0");
    assert.equal(firebase.getCurrentCompanion(), "7,1,2,3,0");
    // Not in the same turn: a later read gets the real one.
    cheatConfig.w1.companion.current = "1";
    firebase.setCompanionFollower(1);
    await null;
    assert.equal(firebase.getCurrentCompanion(), "7,1,2,3,0");
    // Another pet: the server's answer is the change the menu waits for, so the read in the turn is the real one.
    cheatConfig.w1.companion.current = "1";
    firebase.setCompanionFollower(0);
    assert.equal(firebase.getCurrentCompanion(), "7,1,2,3,0");
    set("w1.companion", false);
});

test("companions: an old follower in config.custom.js follows until a pick in the game", () => {
    game.returns.setCompanionFollower = () => undefined;
    game.returns.getCurrentCompanion = () => "7,1,2,3,0";
    cheatConfig.w1.companion.current = "11";
    set("w1.companion");
    assert.equal(firebase.getCurrentCompanion(), "11,0,0,0,0");
    firebase.setCompanionFollower(0);
    assert.equal(firebase.getCurrentCompanion(), "7,1,2,3,0");
    // Not an id (a hand edit): the game's own.
    cheatConfig.w1.companion.current = "x";
    assert.equal(firebase.getCurrentCompanion(), "7,1,2,3,0");
    cheatConfig.w1.companion.current = "";
    set("w1.companion", false);
});

test("companions: w1 follower asks the game for an owned pet while the cheat is off", async () => {
    const { getFollowerId } = await importRepo("src/cheats/helpers/petFollower.js");
    const sent = [];
    game.returns.setCompanionFollower = (place) => void sent.push(place);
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
    game.returns.getCurrentCompanion = () => null;
    assert.equal(getFollowerId(), null);
});

test("pet tokens: the token sources and the blacklist come from the game's code (game v146)", () => {
    const { _customBlock_Stuff2 } = events(579);
    const { init } = events(577).prototype;
    try {
        // Only their source is read (stuff2 is also called for the owned count), so it is the game's own text.
        const gameStuff2 = () => 1;
        const gameInit = () => {};
        gameStuff2.toString = () =>
            'function(d,b,e){if("CoinDropMulti"==d)return 1+m._customBlock_Companions(38);if("PetBonusTokensOwned"==d)return Math.round(Math.min(1,c.asNumber(a.engine.getGameAttribute("OptionsListAccount")[605]))+(Math.min(1,c.asNumber(a.engine.getGameAttribute("OptionsListAccount")[615]))+Math.min(1, c.asNumber(a.engine.getGameAttribute("OptionsListAccount")[674]))));if("PurpleChestSlugsOwned"==d)return Math.round(m._customBlock_Summoning("EventShopOwned",48,0));}';
        gameInit.toString = () =>
            'function(){this._DL3=(""+h.string(a.engine.getGameAttribute("OptionsListAccount")[606])).split(",");this._DN7=this._DL3.length;b=0;for(e=this._DN7|0;b<e;)f=b++,(D.contains(this._GenINFO[167],c.asNumber(this._DL3[Math.round(this._DN7-(f+1))]))||D.contains("11 150 151 152 164 165 166".split(" "),""+h.string(this._DL3[Math.round(this._DN7-(f+1))])))&&this._DL3.splice(Math.round(this._DN7-(f+1)),1)}';
        events(579)._customBlock_Stuff2 = gameStuff2;
        events(577).prototype.init = gameInit;
        Object.assign(gga.OptionsListAccount, { 605: 1, 615: 0, 674: 0 });
        const tokens = getPetTokens();
        assert.deepEqual(tokens.missing, [615, 674], "each source the account lacks, so Grant missing tokens shows");
        assert.deepEqual(tokens.blacklist, [11, 150, 151, 152, 164, 165, 166]);
        Object.assign(gga.OptionsListAccount, { 615: 1, 674: 1 });
        assert.deepEqual(getPetTokens().missing, [], "all three owned");
    } finally {
        Object.assign(events(579), { _customBlock_Stuff2 });
        Object.assign(events(577).prototype, { init });
        Object.assign(gga.OptionsListAccount, { 605: 0, 615: 0, 674: 0 });
    }
});

test("companions: pet tokens see the real owned companions and their picks with the cheat on", () => {
    set("w1.companion");
    gga.OptionsListAccount[606] = "3,9";
    assert.deepEqual(getPetTokens().ownedPets, [
        { id: 1, plus: false },
        { id: 7, plus: false },
    ]);
    assert.deepEqual(getPetTokens().picks, [3, 9]);
    game.returns.getCompanionInfoMe = () => null;
    assert.deepEqual(getPetTokens().ownedPets, []);
    game.returns.getCompanionInfoMe = () => owned.slice();
    gga.OptionsListAccount[606] = 0;
    set("w1.companion", false);
});

test("companions, showInGame: the game's pet list shows the cheat's pets at their tiers, with the player's others", async () => {
    const { getOwnedCompanions } = await importRepo("src/cheats/helpers/companionTiers.js");
    set("w1.companion");
    cheatConfig.w1.companion.showInGame = true;
    // Every named pet at Pets+; an owned one the cheat covers shows at the cheat's tier, in its place.
    cheatConfig.w1.companion.companions = "";
    assert.deepEqual(firebase.getCompanionInfoMe(), ["1,0,0,0,1", "7,1,2,3,0", "0,0,0,0,1"]);
    cheatConfig.w1.companion.companions = "3:0, 0, 1:0";
    assert.deepEqual(firebase.getCompanionInfoMe(), ["1,0,0,0,0", "7,1,2,3,0", "0,0,0,0,1", "3,0,0,0,0"]);
    cheatConfig.w1.companion.companions = "none";
    assert.deepEqual(firebase.getCompanionInfoMe(), owned);
    // A pet-token pick stays out: the game would refund a token whose pet looks owned.
    cheatConfig.w1.companion.companions = "";
    gga.OptionsListAccount[606] = "0";
    assert.deepEqual(firebase.getCompanionInfoMe(), ["1,0,0,0,1", "7,1,2,3,0"]);
    gga.OptionsListAccount[606] = 0;
    // The injector's own readers see the real list.
    assert.deepEqual(getOwnedCompanions(), owned);
    assert.deepEqual(
        getPetTokens().ownedPets.map(({ id }) => id),
        [1, 7]
    );
    // Off again, or the cheat off: the real list at once.
    cheatConfig.w1.companion.showInGame = false;
    assert.deepEqual(firebase.getCompanionInfoMe(), owned);
    cheatConfig.w1.companion.showInGame = true;
    set("w1.companion", false);
    assert.deepEqual(firebase.getCompanionInfoMe(), owned);
    cheatConfig.w1.companion.showInGame = false;
});

test("companions, showInGame: deleting and reordering by the shown places never reach the server", async () => {
    game.returns.deleteCompanion = () => "deleted";
    game.returns.swapCompanionOrder = () => "swapped";
    set("w1.companion");
    cheatConfig.w1.companion.showInGame = true;
    game.calls.length = 0;
    assert.equal(await firebase.deleteCompanion(2, "0,0,0,0,1"), 1);
    assert.equal(await firebase.swapCompanionOrder(0, 2), 1);
    assert.deepEqual(game.calls, []);
    cheatConfig.w1.companion.showInGame = false;
    assert.equal(firebase.deleteCompanion(1, "7,1,2,3,0"), "deleted");
    set("w1.companion", false);
});

test("companions, showInGame: the Dog's pick of a shown pet stays in the injector, and the follower is its shown entry", async () => {
    const { getFollowerId } = await importRepo("src/cheats/helpers/petFollower.js");
    const sent = [];
    game.returns.setCompanionFollower = (place) => void sent.push(place);
    game.returns.getCurrentCompanion = () => "1,0,0,0,0";
    set("w1.companion");
    cheatConfig.w1.companion.showInGame = true;
    cheatConfig.w1.companion.companions = "";
    // The real follower, as its entry in the shown list, so the menu marks it.
    assert.equal(firebase.getCurrentCompanion(), "1,0,0,0,1");
    // Place 2 is the shown pet 0. The menu's read in the same turn gets the follower from before, the next the pick.
    firebase.setCompanionFollower(2);
    assert.equal(firebase.getCurrentCompanion(), "1,0,0,0,1");
    await null;
    assert.equal(firebase.getCurrentCompanion(), "0,0,0,0,1");
    assert.equal(cheatConfig.w1.companion.current, "0");
    assert.equal(getFollowerId(), 0);
    // A place past the list does nothing.
    firebase.setCompanionFollower(9);
    assert.equal(cheatConfig.w1.companion.current, "0");
    assert.deepEqual(sent, []);
    // Off again: the Dog's picks go to the server as before.
    cheatConfig.w1.companion.showInGame = false;
    firebase.setCompanionFollower(1);
    assert.deepEqual(sent, [1]);
    assert.equal(cheatConfig.w1.companion.current, "");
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
