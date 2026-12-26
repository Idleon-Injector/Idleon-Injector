// wide votebonus (#5): the Ballot's VotingBonusz (Summoning) and Meritocracy's MeritocBonusz (Summoning2) give each
// bonus picked in cheatConfig.wide.votebonus; the others, and every one with the cheat off, keep the game's value.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadHookGame } from "./game-double.mjs";
import { importRepo } from "../known-bugs/index.mjs";

const { game, events, set, setup, state, gga, context } = await loadHookGame();
const BASE = 3;
const BALLOT_MULTI = 5;
const MERIT_MULTI = 2;
context["com.stencyl.behavior.Script"].getCurrentSceneName = () => game.scene;
game.scene = "w1";
gga.OptionsListAccount = [];
gga.OptionsListAccount[453] = 4;
const ballotMenu = { _GenINFO: [] };
ballotMenu._GenINFO[36] = 1;
gga.PixelHelperActor = [];
gga.PixelHelperActor[25] = { behaviors: { getBehavior: (name) => (name === "ActorEvents_670" ? ballotMenu : null) } };
const ninjaInfo = Array(42).fill([]);
// Two bonuses each: [text, value, world needed (Ballot)].
ninjaInfo[38] = ["Deal_}x_more_damage", "25", "0", "Logging_in_gives_+{_more_GP", "30", "0"];
ninjaInfo[41] = ["Multiplies_everything_by_1.00x", "0", "0", "Multiplies_Shiny_Critters_by_}x", "400", "0"];
gga.CustomLists = { h: { NinjaInfo: ninjaInfo, ItemToCraftEXP: {} } };
const { hookFailures, error } = await setup();

const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");
const ballot = (index) => events(579)._customBlock_Summoning("VotingBonusz", index, 0);
const merit = (index) => events(579)._customBlock_Summoning2("MeritocBonusz", index, 0);
const pick = (list) => (state.cheatConfig.wide.votebonus = list);
// The four bonuses' results, in order: ballot0, ballot1, meritocracy0, meritocracy1.
const all = () => [ballot(0), ballot(1), merit(0), merit(1)];

game.base = BASE;
game.returns._customBlock_Summoning = (key) =>
    key === "VotingBonuszMulti" ? BALLOT_MULTI : key === "MeritocBonuszMulti" ? MERIT_MULTI : BASE;

test("the hooks install", () => {
    assert.deepEqual([hookFailures, error], [[], undefined]);
});

test("nothing picked yet (the default): every bonus, as before the picks", () => {
    assert.deepEqual(state.cheatConfig.wide.votebonus, [{ id: "all", on: true }]);
    set("wide.votebonus");
    assert.deepEqual(all(), [25 * BALLOT_MULTI, 30 * BALLOT_MULTI, 0, 400 * MERIT_MULTI]);
    set("wide.votebonus", false);
});

test("one bonus picked: only it; the rest keep the game's value", () => {
    set("wide.votebonus");
    pick([{ id: "meritocracy1", on: true }]);
    assert.deepEqual(all(), [BASE, BASE, BASE, 400 * MERIT_MULTI]);
    pick([
        { id: "ballot1", on: true },
        { id: "meritocracy1", on: false },
    ]);
    assert.deepEqual(all(), [BASE, 30 * BALLOT_MULTI, BASE, BASE]);
    set("wide.votebonus", false);
});

test("none picked (Disable all): every bonus keeps the game's value", () => {
    set("wide.votebonus");
    pick([]);
    assert.deepEqual(all(), [BASE, BASE, BASE, BASE]);
    set("wide.votebonus", false);
});

test("the cheat off, another key, or the gem shop, tutorial and character select: the game's value", () => {
    pick([{ id: "all", on: true }]);
    assert.deepEqual(all(), [BASE, BASE, BASE, BASE], "cheat off");
    set("wide.votebonus");
    assert.equal(events(579)._customBlock_Summoning("OwlCost", 1, 0), BASE);
    assert.equal(events(579)._customBlock_Summoning2("Other", 1, 0), BASE);
    for (const scene of ["GemShop", "Tutorial_A", "PlayerSelect"]) {
        game.scene = scene;
        assert.deepEqual(all(), [BASE, BASE, BASE, BASE], scene);
    }
    game.scene = "w1";
    set("wide.votebonus", false);
});

test("the page's read: each bonus in the game's words with its amount, and the week's one", () => {
    game.returns._customBlock_NotateNumber = (n) => `${n.toFixed(2)}#`;
    assert.deepEqual(readComputed("votebonus", "status").value, {
        ballot: {
            active: 1,
            standIn: null, // the player isn't made yet
            bonuses: [
                { id: "ballot0", text: "Deal 2.25x more damage" },
                { id: "ballot1", text: "Logging in gives +150 more GP" },
            ],
        },
        meritocracy: {
            active: 4,
            bonuses: [
                { id: "meritocracy0", text: "Multiplies everything by 1.00x" },
                { id: "meritocracy1", text: "Multiplies Shiny Critters by 9.00x" },
            ],
        },
    });
    // The game gives the second bonus too while the winner needs a world the character in play hasn't reached.
    const player = { _GenINFO: [] };
    gga.PixelHelperActor[3] = { behaviors: { getBehavior: (name) => (name === "ActorEvents_201" ? player : null) } };
    const standsIn = (winner, reached) => {
        ballotMenu._GenINFO[36] = winner;
        player._GenINFO[58] = reached;
        return readComputed("votebonus", "status").value.ballot.standIn;
    };
    ninjaInfo[38].push("Gives_+{_Coral", "10", "7");
    assert.deepEqual([standsIn(2, 6), standsIn(2, 7), standsIn(1, 1)], [true, false, false]);
    // Loading or character select: the Ballot menu isn't made yet, so its week is unknown; the lists still read.
    gga.PixelHelperActor[25] = 0;
    const { ballot } = readComputed("votebonus", "status").value;
    assert.deepEqual([ballot.active, ballot.standIn, ballot.bonuses.length], [null, null, 3]);
    gga.PixelHelperActor[3] = undefined;
    ninjaInfo[38].splice(6);
    ballotMenu._GenINFO[36] = 1;
    delete game.returns._customBlock_NotateNumber;
});
