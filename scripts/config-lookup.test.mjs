// configLookup answers a hooked game method's key from the cheats' config; what it returns, pinned case by case.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";

const { cheatState, setCheatConfig } = await importRepo("src/cheats/core/state.js");
const { configLookup } = await importRepo("src/cheats/utils/configLookup.js");

const BASE = 7;
const calls = [];
const config = () => ({
    w6: {
        summoning: {
            UpgCost: (base, args) => (calls.push(args), base * 2),
            Zero: () => 0,
            Off: 0,
        },
    },
    deep: { a: { b: { Key: (base) => base + 100 } } },
    other: { Key: () => "from other" },
});
setCheatConfig(config());
Object.assign(cheatState, { w6: { summoning: true, off: false }, deep: { a: { b: true } }, other: false });

const summoning = configLookup([
    { state: "w6.summoning", fixedKey: "Fixed", value: 42 },
    { state: "deep.a.b" },
    { state: "w6.off", config: "other" },
]);

test("each key answers what it answered before the paths were split once", () => {
    const cases = [
        [["UpgCost", 1, 2], BASE * 2, "a config function gets the game's result"],
        [["Fixed"], 42, "the fixed key's value"],
        [["Zero"], 0, "a config function's 0 stands"],
        [["Off"], BASE, "a config entry that isn't a function leaves the game's result"],
        [["Missing"], BASE, "no config entry leaves the game's result"],
        [["Key"], BASE + 100, "a deeper path, from the next mapping"],
    ];
    for (const [args, expected, why] of cases) assert.equal(summoning(BASE, ...args), expected, why);
    assert.deepEqual(calls.at(-1), ["UpgCost", 1, 2], "the config function gets every argument");
});

test("a cheat turned on or off after the hook is built counts at the next call", () => {
    cheatState.w6.summoning = false;
    assert.equal(summoning(BASE, "Fixed"), BASE);
    assert.equal(summoning(BASE, "UpgCost"), BASE);
    cheatState.w6.off = true;
    assert.equal(summoning(BASE, "Key"), BASE + 100, "the earlier mapping that answers wins");
    cheatState.deep.a.b = false;
    assert.equal(summoning(BASE, "Key"), "from other", "a mapping's own config path");
    Object.assign(cheatState, { w6: { summoning: true, off: false }, deep: { a: { b: true } } });
});

test("a config saved after the hook is built counts at the next call", () => {
    const next = config();
    next.w6.summoning.UpgCost = () => "saved";
    setCheatConfig(next);
    assert.equal(summoning(BASE, "UpgCost"), "saved");
    setCheatConfig(config());
});

test("an empty config path only answers the fixed key", () => {
    const fixedOnly = configLookup([{ state: "w6.summoning", config: "", fixedKey: "Fixed", value: 1 }]);
    assert.equal(fixedOnly(BASE, "Fixed"), 1);
    assert.equal(fixedOnly(BASE, "UpgCost"), BASE);
});

test("a state path through a missing object throws at the call, as before", () => {
    const broken = configLookup([{ state: "nowhere.at.all" }]);
    assert.throws(() => broken(BASE, "UpgCost"), TypeError);
});
