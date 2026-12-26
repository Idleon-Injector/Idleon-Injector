// At character select most of the game's screens aren't there yet, and a page that needs one showed the game's own error
// ("Cannot read property 'getBehavior' of undefined"; seen on Steam 2026-12-26). It says that no character is in play.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { loadHookGame } from "./hooks/game-double.mjs";

const { game } = await loadHookGame();
const { readComputed, readComputedMany } = await importRepo("src/cheats/api/stateAccessors.js");
const { behavior, gga } = await importRepo("src/cheats/core/globals.js");
const [namespace, method, name] = ["windwalker", "_customBlock_Windwalker", "CompassBonus"];
const NONE = "No character in play.";

const at = (scene) => {
    gga.UserInfo = ["Lumi"];
    gga.GetPlayersUsernames = ["Lumi"];
    behavior.getCurrentSceneName = () => scene;
};
const broken = () => {
    throw new Error("Cannot read property 'getBehavior' of undefined");
};

test("a read that fails at character select says that no character is in play", () => {
    at("PlayerSelect");
    game.returns[method] = broken;
    assert.deepEqual(readComputed(namespace, name, [1, 0]), { error: NONE });
    assert.deepEqual(readComputedMany(namespace, name, [[1, 0]]), { value: [{ ok: false, error: NONE }] });
});

test("a read that works there still answers", () => {
    at("PlayerSelect");
    game.returns[method] = () => 7;
    assert.deepEqual(readComputed(namespace, name, [1, 0]), { value: 7 });
});

test("with a character in play the game's own error stays", () => {
    at("Blunder Hills");
    game.returns[method] = broken;
    assert.match(readComputed(namespace, name, [1, 0]).error, /CompassBonus.*getBehavior/);
    assert.match(readComputedMany(namespace, name, [[1, 0]]).value[0].error, /getBehavior/);
});
