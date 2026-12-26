// What a masterclass's upgrades give now, asked of the game many at a time (Classes' pages).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { loadHookGame } from "./hooks/game-double.mjs";

const { game } = await loadHookGame();
const { readComputedMany } = await importRepo("src/cheats/api/stateAccessors.js");

for (const [namespace, method, name] of [
    ["windwalker", "_customBlock_Windwalker", "CompassBonus"],
    ["arcane", "_customBlock_ArcaneType", "ArcaneUpgBonus"],
    ["royalGuard", "_customBlock_RoyalG", "ArmoryUpgBonus"],
])
    test(`${name}: each upgrade's bonus comes from the game, by its number`, () => {
        game.returns[method] = (key, n) => (key === name ? 10 * n : 0);
        assert.deepEqual(
            readComputedMany(namespace, name, [
                [1, 0],
                [3, 0],
            ]),
            {
                value: [
                    { ok: true, value: 10 },
                    { ok: true, value: 30 },
                ],
            }
        );
    });
