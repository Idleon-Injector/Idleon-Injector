// Automation › Outposts (#767), the Royal Guardian: "automation outposts" collects as the World Map does, then moves the
// depots' links so every resource node in reach gets its turn, never onto what isn't a node, and spends each outpost's
// points on the switched-on upgrades. Only while the Royal Guardian is in game and the World Map is closed.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

const FULL = 1000;
const RATE = 600; // an hour, so 10 a minute
const COST = [12, 2, 1];
let points; // per map, before what its levels cost
let tools; // the World Map's buttons, [links, upgrades]
let collections;

const depot = (extra = {}) =>
    Object.assign([0, 0, 0, 0, 0, 0, 0, 0, -1, -1, 0, 211111111, 0], extra); // prettier-ignore

// Four nodes in a row, 100 apart; an outpost on map m stands at the (m - 1)th and reaches 115, its neighbours too.
const setGame = ({ maps = { 1: depot(), 2: depot() }, nodes = [0, 0, 0, 0], pending = 60 } = {}) => {
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    Object.assign(gga.CustomLists.h, {
        MapName: Object.assign(Array(100).fill("Other"), { 3: "Town" }),
        MapDetails: Array.from({ length: 60 }, (_, m) => [[0], [0], [String((m - 1) * 100 + 13), "13"]]),
        RoyalResources: Array.from({ length: 40 }, (_, n) => (n < 4 ? [n * 100, 0, 10, 0] : [0, 0, 0, -1])),
        ArmoryUpg: Array.from({ length: 80 }, (_, i) => [`Tool_${i}`]),
    });
    const royal = Array.from({ length: 24 }, () => []);
    royal[3] = [pending, 0, 0, 5];
    royal[4] = [...nodes, ...Array(36).fill(0)];
    Object.assign(gga, {
        CurrentMap: 3,
        MenuType: 0,
        CharacterClass: 16,
        RoyalG: royal,
        RoyalMaps: Array.from({ length: 60 }, (_, m) => maps[m] ?? []),
        DNSM: { h: { TotKngdSt: { h: { 1: 9 } }, TotUnitzAllMapz: { h: { 1: [] } } } },
    });
    points = {};
    tools = [1, 1];
    collections = 0;
    context["scripts.ActorEvents_579"]._customBlock_RoyalG = (kind, a, b) => {
        const row = gga.RoyalMaps[a];
        if (kind === "HasOutpost") return a % 50 ? 1 : 0;
        if (kind === "MapButtonsUnlock") return tools[a];
        if (kind === "OutpostRange") return 100.7;
        if (kind === "ResNodeQTYmax") return FULL;
        if (kind === "GEDunlocked") return tools[2] ?? 1;
        if (kind === "OutpostCost") return COST[b];
        if (kind === "OutpostPTSleft") return (points[a] ?? 0) - COST.reduce((sum, cost, i) => sum + cost * row[i], 0);
        return 0;
    };
    // The game's _customEvent_CollectAll for depots; like the game's, it throws on a link to what isn't a node.
    gga.PixelHelperActor = Object.assign([], gga.PixelHelperActor, {
        3: {
            shout: (event) => {
                assert.equal(event, "_customEvent_CollectAll");
                collections++;
                for (const row of gga.RoyalMaps)
                    if (row.length > 2 && row[10] === 0)
                        for (const node of [row[8], row[9]])
                            if (node >= 0 && !(royal[4][node] < 0)) {
                                void gga.CustomLists.h.RoyalResources[node][3];
                                royal[4][node] += (RATE * royal[3][0]) / 3600;
                                if (royal[4][node] >= FULL) royal[4][node] = -1;
                            }
                royal[3][0] = 0;
            },
        },
    });
};
const setItems = (items) => state.updateCheatConfig({ automation: { outposts: items } });
const COLLECT = [{ id: "collect", on: true }];
const outposts = () => getAutomations().find(({ id }) => id === "classes.automation.outposts");
const links = (map) => gga.RoyalMaps[map].slice(8, 10);
const tick = () => mock.timers.tick(5000);
const minute = () => {
    gga.RoyalG[3][0] = 60;
    tick();
};
const turnOn = async () => {
    if (outposts().on) await cheat("automation outposts", false);
    assert.equal((await cheat("automation outposts", true)).ok, true);
};

test("switched on, the depots link to different nodes in their reach at once", async () => {
    setGame({ pending: 3 });
    setItems(COLLECT);
    await turnOn();
    tick();
    assert.equal(new Set([...links(1), ...links(2)]).size, 3, "the three in reach all have one");
    assert.ok(links(1).every((node) => node <= 1));
    assert.ok(
        links(2).every((node) => node <= 2),
        "map 2 reaches the first three nodes"
    );
    tick();
    assert.equal(collections, 1, "then once a minute");
});

test("with fewer links than nodes they take turns, and every node in reach gets emptied", async () => {
    setGame({ maps: { 2: depot() } });
    setItems(COLLECT);
    await turnOn();
    let most = 0;
    for (let i = 0; i < 160 && gga.RoyalG[4].slice(0, 3).some((amount) => amount >= 0); i++) {
        minute();
        const shares = gga.RoyalG[4].slice(0, 3).filter((amount) => amount >= 0);
        most = Math.max(most, Math.max(...shares, 0) - Math.min(...shares, FULL));
    }
    assert.deepEqual(gga.RoyalG[4].slice(0, 4), [-1, -1, -1, 0], "the fourth is out of reach");
    assert.ok(most <= 20, `they fill evenly, ${most} apart at most`);
    assert.match(didOf("classes.automation.outposts")[0], /^Emptied \d resource nodes?$/);
    assert.equal(outposts().status, "Every resource node in reach is empty");
});

test("a depot linked to what a support camp links to is freed before the game collects; camps and savages keep theirs", async () => {
    setGame({
        maps: { 1: depot({ 8: 1015 }), 2: depot({ 8: 1001, 9: 1, 10: 2 }), 4: depot({ 8: 1001, 9: 1002, 10: 1 }) },
    });
    setItems(COLLECT);
    await turnOn();
    tick();
    assert.equal(outposts().error, null);
    assert.ok(links(1).every((node) => node >= 0 && node < 4));
    assert.deepEqual(links(2), [-1, 1], "the savage keeps its node");
    assert.deepEqual(links(4), [1001, 1002]);
});

test("it waits for the Royal Guardian, for the World Map to close and for the Armory's tools", async () => {
    setGame();
    setItems(COLLECT);
    await turnOn();
    gga.CharacterClass = 14;
    tick();
    assert.equal(outposts().status, "Waiting for your Royal Guardian to be in game");
    gga.CharacterClass = 16;
    gga.MenuType = 4;
    tick();
    assert.equal(outposts().status, "Waiting for the World Map to close");
    gga.MenuType = 0;
    tools = [0, 0];
    tick();
    assert.equal(outposts().status, "Waiting for the Armory's Tool 30");
    assert.equal(collections, 0);
    assert.deepEqual(links(1), [-1, -1]);
    setItems([]);
    assert.equal(outposts().status, "Nothing is switched on");
});

test("points grow the switched-on upgrades evenly, each up to its stop-at", async () => {
    setGame();
    points = { 1: 40 };
    setItems([
        { id: "0", on: true },
        { id: "1", on: true, stopAt: 3 },
        { id: "2", on: false },
    ]);
    await turnOn();
    tick();
    // Two Barracks at 12 and Logistics to its stop-at at 2 each: the 10 left wait for the third Barracks.
    assert.deepEqual(gga.RoyalMaps[1].slice(0, 3), [2, 3, 0]);
    assert.deepEqual(gga.RoyalMaps[2].slice(0, 3), [0, 0, 0], "no points there");
    assert.equal(gga.RoyalMaps[1][11], 222111111, "two Barracks open two slots");
    assert.equal(gga.DNSM.h.TotKngdSt.h["1"], undefined);
    assert.equal(gga.DNSM.h.TotUnitzAllMapz.h["1"], undefined);
    assert.equal(collections, 0, "collecting is off");
    assert.deepEqual(standsOf("classes.automation.outposts").picks, [{ what: "switch", on: 2, total: 4 }]);
});

test("points the game can't count buy nothing", async () => {
    setGame();
    points = { 1: NaN, 2: 1 };
    setItems([{ id: "2", on: true }]);
    await turnOn();
    tick();
    assert.equal(gga.RoyalMaps[1][2], 0);
    assert.equal(gga.RoyalMaps[2][2], 1, "the other outpost still spends its own");
});

test("a saved-for upgrade takes the points first, and Education waits for the Armory", async () => {
    setGame();
    points = { 1: 13 };
    tools = [1, 1, 0];
    setItems([
        { id: "0", on: true, save: true },
        { id: "1", on: true },
        { id: "2", on: true },
    ]);
    await turnOn();
    tick();
    assert.deepEqual(gga.RoyalMaps[1].slice(0, 3), [1, 0, 0], "1 point is left for the next Barracks");
    setItems([{ id: "2", on: true }]);
    tick();
    assert.equal(gga.RoyalMaps[1][2], 0);
    tools = [1, 1, 1];
    tick();
    assert.equal(gga.RoyalMaps[1][2], 1);
});

test("the page's read has each world's nodes, the points left and the levels across the outposts", () => {
    setGame({ maps: { 1: depot({ 0: 2 }), 2: depot({ 0: 5 }) }, nodes: [-1, 0, 5, 0] });
    points = { 1: 30, 2: 60 };
    const { value } = readComputed("automation", "outposts");
    assert.equal(value.outposts, 2);
    assert.equal(value.points, 6);
    assert.deepEqual(value.worlds, [{ world: 1, depots: 2, nodes: 4, empty: 1, outOfReach: 1 }]);
    assert.deepEqual(value.upgrades[0].levels, [2, 5]);
});
