// w6 bestdrops: Wind Walker and Arcane Cultist gear a kill drops takes the best stats its rolls can give.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadHookGame } from "./game-double.mjs";

const { game, gga, events, set, setup } = await loadHookGame();
let dropped;
Object.assign(game.returns, {
    _customBlock_DropSomething: () => (dropped = { ...gga.DummyMap?.h }),
    _customBlock_ArcaneType: (key) => ({ WepDropQuality: 700, RingDropQuality: 90 })[key] ?? 0,
});
gga.CurrentMap = 103;
gga.CustomLists = { h: {} };
gga.ItemDefinitionsGET = { h: {} };
const { hookFailures, error } = await setup();

const drop = (item, stats) => {
    gga.DummyMap = { h: stats };
    events(189)._customBlock_DropSomething(item, 1, 0, 2, 5, 0, 0, 100, 0);
    return dropped;
};
const rolled = () => ({ AwesomeStats: 1, Speed: -1, Weapon_Power: 0, UQ1val: 2 });

test("the hook installs", () => assert.deepEqual([hookFailures, error], [[], undefined]));

test("off, a drop keeps its rolls", () => {
    assert.deepEqual(drop("EquipmentWandsArc0", rolled()), rolled());
});

test("on, each of the four takes the top of its rolls, with the player's own drop quality and world", () => {
    set("w6.bestdrops");
    const best = (item) => drop(item, rolled());
    // Quality 700: speed 2 + 2, power 15 + 28, 50 + 35, 30 + 46.
    const wand = { AwesomeStats: 1, Speed: 4, Weapon_Power: 43, UQ1val: 85, UQ2val: 76 };
    assert.deepEqual(best("EquipmentWandsArc0"), wand);
    assert.deepEqual(drop("EquipmentRingsArc0", { AwesomeStats: 1, UQ1val: 0, UQ2val: 0 }), {
        AwesomeStats: 1,
        UQ1val: 46,
        UQ2val: 39,
    });
    assert.deepEqual(best("EquipmentBowsTempest2"), { AwesomeStats: 1, Speed: 6, Weapon_Power: 39, UQ1val: 30 });
    assert.deepEqual(drop("EquipmentRingsTempest7", { AwesomeStats: 1, UQ1val: -2 }), { AwesomeStats: 1, UQ1val: 25 });
});

test("on, everything else stays: an item dropped from the bag, another item, a drop without stats", () => {
    const fromBag = { Speed: 1, ItemDropLol420: 1 };
    assert.deepEqual(drop("EquipmentWandsArc0", fromBag), fromBag);
    assert.deepEqual(drop("EquipmentKeychain3", rolled()), rolled());
    gga.DummyMap = null;
    events(189)._customBlock_DropSomething("COIN", 5, 0, 0, 0, 0, 0, 100, 0);
    assert.deepEqual(dropped, {});
    set("w6.bestdrops", false);
});
