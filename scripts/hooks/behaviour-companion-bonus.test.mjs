// The W1 companion cheat gives its pets' bonuses through the game's two bonus readers, while the game's pet lists stay
// the player's own. Each file runs in its own process, so it gets a fresh copy of the cheat code.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadHookGame } from "./game-double.mjs";

const { game, set, setup, state, gga, events } = await loadHookGame();
const { cheatConfig } = state;

// [monster, description, Normal value, ...8 more, Pets+ value]: the game's CompanionDB rows.
const pet = (monster, normal, plus) => [monster, "", String(normal), 0, 0, 0, 0, 0, 0, 0, 0, String(plus)];
gga.CustomLists = {
    h: { CompanionDB: [pet("mushG", 1, 1), pet("frogG", 25, 35), pet("gone", 5, 6), pet("beanG", 2, 4)] },
};
gga.MonsterDefinitionsGET = {
    h: { mushG: { h: { Name: "Mush" } }, frogG: { h: { Name: "Frog" } }, beanG: { h: { Name: "" } } },
};
gga.OptionsListAccount = Array(610).fill(0);
gga.Lv0 = Array(20).fill(5);
// The game's readers answer what the player really has: pet 1 at Normal.
game.returns._customBlock_Companions = (id) => (id === 1 ? 25 : 0);
game.returns._customBlock_CompLV2 = () => 0;
game.returns.getServerVarLoad = () => 0;
const { hookFailures, error } = await setup();
const bonus = (id) => events(579)._customBlock_Companions(id);
const plus = (id) => events(579)._customBlock_CompLV2(id);

test("every hook these tests use installs", () => {
    assert.deepEqual([hookFailures, error], [[], undefined]);
});

test("cheat off: both readers answer the game's own values", () => {
    cheatConfig.w1.companion.companions = "2";
    assert.deepEqual([bonus(1), bonus(2), plus(1), plus(2)], [25, 0, 0, 0]);
});

test("empty config: every pet with a monster name gives its Pets+ bonus", () => {
    set("w1.companion");
    cheatConfig.w1.companion.companions = "";
    assert.deepEqual([bonus(1), plus(1)], [35, 1]);
    // No monster name, no row in CompanionDB: the game's value.
    assert.deepEqual([bonus(3), plus(3), bonus(40), plus(40)], [0, 0, 0, 0]);
    set("w1.companion", false);
});

test("a configured list: bare ids and :1 are Pets+, :0 Normal, others the game's", () => {
    set("w1.companion");
    cheatConfig.w1.companion.companions = " 2 , 3:0, x";
    assert.deepEqual([bonus(2), plus(2), bonus(3), plus(3)], [6, 1, 2, 0]);
    assert.deepEqual([bonus(1), plus(1)], [25, 0]);
    cheatConfig.w1.companion.companions = "1:1";
    assert.deepEqual([bonus(1), plus(1)], [35, 1]);
    cheatConfig.w1.companion.companions = "none";
    assert.deepEqual([bonus(1), bonus(2), plus(2)], [25, 0, 0]);
    cheatConfig.w1.companion.companions = [2, "3:0"];
    assert.deepEqual([bonus(2), bonus(3)], [6, 2]);
    cheatConfig.w1.companion.companions = "";
    set("w1.companion", false);
});

test("a pet-token pick keeps the token's bonus, even when the config lists it", () => {
    set("w1.companion");
    cheatConfig.w1.companion.companions = "1,2";
    gga.OptionsListAccount[606] = "2";
    game.returns._customBlock_Companions = (id) => ({ 1: 25, 2: 5 })[id] ?? 0;
    assert.deepEqual([bonus(2), plus(2), bonus(1)], [5, 0, 35]);
    gga.OptionsListAccount[606] = 0;
    game.returns._customBlock_Companions = (id) => (id === 1 ? 25 : 0);
    cheatConfig.w1.companion.companions = "";
    set("w1.companion", false);
});

// A fight asks the two readers tens of thousands of times: one Void Radius cast on a full map, about 40,000. Parsing the
// list and the token picks on every ask made each cast and every frame of a fight lag with a long list (3.0.0 to
// 3.0.3). Counts work, not time.
test("the list and the token picks are read once per value, not on every ask", () => {
    set("w1.companion");
    cheatConfig.w1.companion.companions = Array.from({ length: 180 }, (_, id) => id).join(",");
    gga.OptionsListAccount[606] = "2,3";
    const split = String.prototype.split;
    let splits = 0;
    String.prototype.split = function (...args) {
        splits++;
        return Reflect.apply(split, this, args);
    };
    try {
        for (let ask = 0; ask < 1000; ask++) (bonus(ask % 4), plus(ask % 4));
    } finally {
        String.prototype.split = split;
    }
    assert.ok(splits < 200, `${splits} splits for 2000 asks`);
    assert.deepEqual([bonus(1), plus(1), bonus(2), plus(2)], [35, 1, 0, 0]);
    // A new value is read again.
    gga.OptionsListAccount[606] = 0;
    cheatConfig.w1.companion.companions = "2:0";
    assert.deepEqual([bonus(1), plus(1), bonus(2), plus(2)], [25, 0, 5, 0]);
    cheatConfig.w1.companion.companions = "";
    set("w1.companion", false);
});

test("the game's own exceptions: no pet 918, and pet 0 only from Lv0[14] 2", () => {
    set("w1.companion");
    assert.equal(bonus(918), 0);
    assert.equal(bonus(0), 1);
    gga.Lv0[14] = 1;
    assert.equal(bonus(0), 0);
    gga.Lv0[14] = 5;
    set("w1.companion", false);
});

test("pet 0 gives only the game's value while the server checks it against the real list", () => {
    set("w1.companion");
    game.returns.getServerVarLoad = (name) => (name === "abc" ? 143 : 0);
    assert.equal(bonus(0), 0);
    // A real pet 0: the game's own reader already says so.
    game.returns._customBlock_Companions = (id) => (id === 0 ? 1 : 0);
    assert.equal(bonus(0), 1);
    game.returns._customBlock_Companions = (id) => (id === 1 ? 25 : 0);
    game.returns.getServerVarLoad = () => "145";
    assert.equal(bonus(0), 1);
    game.returns.getServerVarLoad = () => 0;
    set("w1.companion", false);
});

test("showInGame: the game's tables already hold the shown pets' bonuses, and the readers answer them once", () => {
    set("w1.companion");
    cheatConfig.w1.companion.showInGame = true;
    // The game built its tables from the shown list: pet 1 at Pets+.
    game.returns._customBlock_Companions = (id) => (id === 1 ? 35 : 0);
    game.returns._customBlock_CompLV2 = (id) => (id === 1 ? 1 : 0);
    assert.deepEqual([bonus(1), plus(1)], [35, 1]);
    cheatConfig.w1.companion.showInGame = false;
    assert.deepEqual([bonus(1), plus(1)], [35, 1]);
    game.returns._customBlock_Companions = (id) => (id === 1 ? 25 : 0);
    game.returns._customBlock_CompLV2 = () => 0;
    set("w1.companion", false);
});
