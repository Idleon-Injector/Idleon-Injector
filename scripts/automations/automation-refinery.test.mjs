// Automation: "automation refinery" claims the full bar of every switched-on W3 refinery salt, the way the menu's claim
// button does, so the salt ranks up (decided with Lumi on 2026-12-02; a switch per salt the same day, picks stored
// like Shops'). A salt with auto-refine on is left alone; when the 8 storage
// slots all hold other salts, storage goes to the chest as the "send to chest" button sends it; the refinery menu
// open pauses it.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadCommonJs, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");
const { readComputed } = await importRepo("src/cheats/api/stateAccessors.js");

const CAPS = [50, 50, 200, 800, 3000]; // RANDOlist[18] by rank
// The first four are the game's names; the rest stand in.
const NAMES = [
    "Redox_Salts",
    "Explosive_Salts",
    "Spontaneity_Salts",
    "Dioxide_Synthesis",
    ...[5, 6, 7, 8, 9].map((n) => `Salt_${n}`),
];
let tasks; // TaskProgress calls
let given; // GiveItem calls
let redraws; // the refinery actor's RefineryStuff calls, by _TRIGGEREDtext
let building;

// A salt row: [charge, rank, (unread), power, auto-refine].
const salt = (charge, rank, autoRefine = 0) => [charge, rank, 0, 1, autoRefine];
// The salts switched on, by item code; the rest are switched off.
const setPicks = (ids) => state.updateCheatConfig({ automation: { refinery: ids.map((id) => ({ id, on: true })) } });
const setRefinery = (salts, unlocked = salts.length) => {
    context["com.stencyl.Engine"].engine.scene = { name: "W3_Town" };
    Object.assign(gga.CustomLists.h, {
        MapName: Object.assign(Array(400).fill("Other"), { 100: "W3_Town" }),
        RefineryInfo: Array.from({ length: 9 }, (_, i) => [...Array(12).fill("1"), `Refinery${i + 1}`]),
    });
    NAMES.forEach((name, i) => (gga.ItemDefinitionsGET.h[`Refinery${i + 1}`] = { h: { displayName: name } }));
    Object.assign(gga, {
        CurrentMap: 100,
        MenuType: 0,
        MenuType2: 0,
        Refinery: [
            [unlocked, 0, 0, 0],
            Array(8).fill("Blank"),
            Array(8).fill(0),
            ...salts,
            ...Array.from({ length: 9 - salts.length }, () => salt(0, 1)),
        ],
        Tasks: [[], [], [], [], [], [0, 0, 0]],
        ChestOrder: ["Copper", "Blank", "Blank"],
        ChestQuantity: [5, 0, 0],
        DummyText2: "",
    });
    // Every salt switched on, unless a test picks its own.
    setPicks(Array.from({ length: 9 }, (_, i) => `Refinery${i + 1}`));
    tasks = [];
    given = [];
    redraws = [];
    building = {
        _UIinventoryOn8: Array(50).fill(0),
        _customEvent_RefineryStuff() {
            redraws.push(this._TRIGGEREDtext);
        },
    };
    gga.PixelHelperActor[7] = { behaviors: { getBehavior: (name) => (name === "ActorEvents_340" ? building : null) } };
    context["scripts.ActorEvents_345"]._customBlock_Refinery = (kind, value) => {
        if (kind === "PowerCAP") return CAPS[value];
        if (kind === "PowerPerCycle") return Math.floor(value ** 1.3);
        if (kind === "RewardPct") return Math.floor(value);
        return 0;
    };
    context["scripts.ActorEvents_266"]._customBlock_TaskProgress = (...args) => tasks.push(args);
    // The chest takes a stack into the slot holding that item, or the first Blank one.
    context["scripts.ActorEvents_124"]._customBlock_GiveItem = (item, amount) => {
        given.push([item, amount, gga.DummyText2]);
        let slot = gga.ChestOrder.indexOf(item);
        if (slot < 0) slot = gga.ChestOrder.indexOf("Blank");
        gga.ChestOrder[slot] = item;
        gga.ChestQuantity[slot] = Number(gga.ChestQuantity[slot]) + amount;
        return "done";
    };
};
const automation = () => getAutomations().find(({ id }) => id === "w3.automation.refinery");
const status = () => readComputed("automation", "refinery").value.status;
const second = () => mock.timers.tick(1000);
const storage = () =>
    gga.Refinery[1].map((item, slot) => (item === "Blank" ? null : `${item} ${gga.Refinery[2][slot]}`));
const stored = () => storage().filter(Boolean);

test("off: nothing changes, and the status says Off", () => {
    setRefinery([salt(50, 1)]);
    second();
    assert.deepEqual(gga.Refinery[3], salt(50, 1));
    assert.equal(automation().on, false);
    assert.equal(status(), "Off");
});

test("a full bar is claimed as the button does: rank up, salts to storage, task progress, charge 0", async () => {
    setRefinery([salt(50.7, 1)]);
    assert.equal((await cheat("automation refinery", true)).ok, true);
    assert.equal(status(), "Waiting for a full bar.");
    second();
    assert.deepEqual(gga.Refinery[3], [0, 2, 0, 1, 0]);
    assert.deepEqual(stored(), ["Refinery1 50"], "the menu sets a full bar to its cap first");
    assert.deepEqual(tasks, [[2, 0, "add", 50]]);
    assert.deepEqual(redraws, ["z"], "the owned-items count is redone, as after the click");
    assert.equal(status(), "Ranked up Redox Salts to 2, 0m ago.");
    assert.equal(automation().status, "Ranked up Redox Salts to 2, 0m ago.");
    assert.deepEqual(didOf("w3.automation.refinery"), ["Ranked up Redox Salts to 2"]);
    assert.deepEqual(standsOf("w3.automation.refinery").picks, [{ what: "salt", on: 9, total: 9 }]);

    // A second claim adds to the salt's own slot, and the task at step 13 counts one more.
    gga.Tasks[5][2] = 13;
    gga.Refinery[3][0] = 200;
    second();
    assert.deepEqual(gga.Refinery[3], [0, 3, 0, 1, 0]);
    assert.deepEqual(stored(), ["Refinery1 250"]);
    assert.deepEqual(tasks.slice(1), [
        [2, 0, "add", 200],
        [2, 8, "add", 1],
    ]);
    await cheat("automation refinery", false);
    assert.equal(status(), "Off");
});

test("a bar stalled less than one cycle below its cap counts as full; one further below waits", async () => {
    // Rank 3 makes 4 a cycle with a cap of 800. At 799 the room left rounds to 0 cycles, so the bar never moves again;
    // the menu shows it full (charge + one cycle is past the cap) and so does the automation.
    setRefinery([salt(799, 3), salt(796, 3)]);
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(gga.Refinery[3], [0, 4, 0, 1, 0]);
    assert.deepEqual(gga.Refinery[4], salt(796, 3), "796 + 4 isn't past 800: its next cycle fills it");
    assert.deepEqual(stored(), ["Refinery1 800"]);
    await cheat("automation refinery", false);
});

test("a salt at or past its stop-at rank goes on auto-refine, as the menu's button sets it; the rest rank", async () => {
    setRefinery([salt(50, 1), salt(50, 1), salt(200, 2), salt(800, 3), salt(50, 1)]);
    state.updateCheatConfig({
        automation: {
            refinery: [
                { id: "Refinery1", on: true, stopAt: 1 }, // at
                { id: "Refinery2", on: true, stopAt: 0 }, // above
                { id: "Refinery3", on: true, stopAt: 3 }, // below: one more rank
                { id: "Refinery4", on: true, stopAt: null }, // empty: no limit
                { id: "Refinery5", on: true },
            ],
        },
    });
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(gga.Refinery[3], salt(50, 1, 0.01), "at its stop-at: auto-refine on, bar left to the game");
    assert.deepEqual(gga.Refinery[4], salt(50, 1, 0.01), "past its stop-at");
    assert.deepEqual(gga.Refinery[5], salt(0, 3, 0.01), "the claim that reaches its stop-at puts it on auto-refine");
    assert.deepEqual(gga.Refinery[6], salt(0, 4));
    assert.deepEqual(gga.Refinery[7], salt(0, 2));
    assert.deepEqual(stored(), ["Refinery3 200", "Refinery4 800", "Refinery5 50"], "nothing claimed from 1 and 2");
    // Refinery3 is on auto-refine now: its next full bar is the game's, not claimed.
    gga.Refinery[5][0] = 800;
    second();
    assert.deepEqual(gga.Refinery[5], salt(800, 3, 0.01));
    await cheat("automation refinery", false);
});

test("auto-refine is never switched off: a raised or emptied stop-at leaves the salt alone", async () => {
    setRefinery([salt(50, 1), salt(50, 1)]);
    state.updateCheatConfig({ automation: { refinery: [{ id: "Refinery1", on: true, stopAt: 1 }] } });
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(gga.Refinery[3], salt(50, 1, 0.01));
    assert.deepEqual(gga.Refinery[4], salt(50, 1), "a switched-off salt keeps its auto-refine as it is");
    state.updateCheatConfig({ automation: { refinery: [{ id: "Refinery1", on: true, stopAt: 5 }] } });
    second();
    assert.deepEqual(gga.Refinery[3], salt(50, 1, 0.01));
    state.updateCheatConfig({ automation: { refinery: [{ id: "Refinery1", on: true }] } });
    second();
    assert.deepEqual(gga.Refinery[3], salt(50, 1, 0.01));
    // The player turns it off in the game: the salt ranks again.
    gga.Refinery[3][4] = 0;
    second();
    assert.deepEqual(gga.Refinery[3], salt(0, 2));
    await cheat("automation refinery", false);
});

test("with every switched-on salt at its stop-at or on auto-refine, the status says so", async () => {
    setRefinery([salt(50, 2), salt(50, 1), salt(0, 1, 0.01)]);
    state.updateCheatConfig({
        automation: {
            refinery: [
                { id: "Refinery1", on: true, stopAt: 2 },
                { id: "Refinery2", on: true, stopAt: 2 },
                { id: "Refinery3", on: true },
            ],
        },
    });
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(gga.Refinery[4], salt(0, 2, 0.01), "ranked to its stop-at and on auto-refine in the same tick");
    assert.equal(status(), "Switched-on salts are at their stop-at or on auto-refine.");
    second();
    assert.equal(
        status(),
        "Switched-on salts are at their stop-at or on auto-refine.",
        "still, once all are on auto-refine"
    );
    await cheat("automation refinery", false);
});

test("a locked salt switched on (Enable all) keeps the all-stopped status off", async () => {
    setRefinery([salt(50, 2), salt(0, 0)], 1);
    state.updateCheatConfig({
        automation: {
            refinery: [
                { id: "Refinery1", on: true, stopAt: 2 },
                { id: "Refinery2", on: true },
            ],
        },
    });
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(gga.Refinery[3], salt(50, 2, 0.01));
    assert.equal(status(), "Waiting for a full bar.");
    await cheat("automation refinery", false);
});

test("a locked salt, a rank-0 salt and a salt with auto-refine on stay as they are", async () => {
    setRefinery([salt(50, 0), salt(50, 1, 0.01), salt(50, 1)], 2);
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(gga.Refinery.slice(3, 6), [salt(50, 0), salt(50, 1, 0.01), salt(50, 1)]);
    assert.deepEqual(stored(), []);
    assert.deepEqual(redraws, []);
    assert.equal(status(), "Waiting for a full bar.");
    await cheat("automation refinery", false);
});

test("several full bars in one tick are claimed in tab order, once each", async () => {
    setRefinery([salt(50, 1), salt(200, 2), salt(800, 3)]);
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(
        gga.Refinery.slice(3, 6).map(([charge, rank]) => [charge, rank]),
        [
            [0, 2],
            [0, 3],
            [0, 4],
        ]
    );
    assert.deepEqual(stored(), ["Refinery1 50", "Refinery2 200", "Refinery3 800"]);
    assert.equal(status(), "Ranked up Spontaneity Salts to 4, 0m ago.");
    assert.equal(didOf("w3.automation.refinery")[0], "Ranked up 3 salts");
    second();
    assert.deepEqual(stored(), ["Refinery1 50", "Refinery2 200", "Refinery3 800"], "nothing is claimed twice");
    assert.deepEqual(redraws, ["z"]);
    await cheat("automation refinery", false);
});

test("storage full of other salts: storage goes to the chest by the button's rule, then the claim", async () => {
    setRefinery([salt(50, 1)]);
    gga.Refinery[1] = [
        "Refinery2",
        "Refinery3",
        "Refinery4",
        "Refinery5",
        "Refinery6",
        "Refinery7",
        "Refinery8",
        "Refinery9",
    ];
    gga.Refinery[2] = [5, 6, 0, 8, 9, 10, 11, 12];
    // The chest has one free slot and holds Refinery5 already.
    gga.ChestOrder = ["Refinery5", "Blank", "Copper"];
    gga.ChestQuantity = [1, 0, 3];
    await cheat("automation refinery", true);
    second();
    // Refinery2 takes the free slot; then only Refinery5 (held) fits. Refinery4 has 0, which the button leaves.
    assert.deepEqual(given, [
        ["Refinery2", 5, "YESputInChest8910nocap"],
        ["Refinery5", 8, "YESputInChest8910nocap"],
    ]);
    assert.equal(gga.DummyText2, "done");
    assert.deepEqual(gga.ChestOrder, ["Refinery5", "Refinery2", "Copper"]);
    assert.deepEqual(gga.ChestQuantity, [9, 5, 3]);
    assert.deepEqual(storage(), [
        "Refinery1 50",
        "Refinery3 6",
        "Refinery4 0",
        null,
        "Refinery6 9",
        "Refinery7 10",
        "Refinery8 11",
        "Refinery9 12",
    ]);
    assert.deepEqual(gga.Refinery[3], [0, 2, 0, 1, 0]);
    assert.equal(status(), "Ranked up Redox Salts to 2, 0m ago.");
    await cheat("automation refinery", false);
});

test("storage and chest both full: nothing moves, nothing is claimed, and the status says so", async () => {
    setRefinery([salt(50, 1)]);
    const full = [
        "Refinery2",
        "Refinery3",
        "Refinery4",
        "Refinery5",
        "Refinery6",
        "Refinery7",
        "Refinery8",
        "Refinery9",
    ];
    gga.Refinery[1] = [...full];
    gga.Refinery[2] = [5, 6, 7, 8, 9, 10, 11, 12];
    gga.ChestOrder = ["Copper", "Iron"];
    gga.ChestQuantity = [3, 4];
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(given, []);
    assert.deepEqual(gga.Refinery[1], full);
    assert.deepEqual(gga.Refinery[2], [5, 6, 7, 8, 9, 10, 11, 12]);
    assert.deepEqual(gga.Refinery[3], salt(50, 1));
    assert.deepEqual(tasks, []);
    assert.deepEqual(redraws, []);
    assert.equal(status(), "Refinery storage is full.");

    // Once the player frees a slot, the claim goes through.
    gga.Refinery[1][0] = "Blank";
    gga.Refinery[2][0] = 0;
    second();
    assert.deepEqual(gga.Refinery[3], [0, 2, 0, 1, 0]);
    assert.equal(status(), "Ranked up Redox Salts to 2, 0m ago.");
    await cheat("automation refinery", false);
});

test("the refinery menu open, or no refinery actor: nothing happens", async () => {
    setRefinery([salt(50, 1)]);
    gga.MenuType2 = 26;
    building._UIinventoryOn8[21] = 1;
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(gga.Refinery[3], salt(50, 1), "menu open");
    assert.equal(standsOf("w3.automation.refinery").waiting, "Waiting for the refinery menu to close");

    // Another menu over the refinery's drawn screen isn't the refinery menu.
    gga.MenuType = 1;
    second();
    assert.deepEqual(gga.Refinery[3], [0, 2, 0, 1, 0], "MenuType 1 is another menu");

    setRefinery([salt(50, 1)]);
    gga.PixelHelperActor[7] = 0; // the game's "not created yet"
    second();
    assert.deepEqual(gga.Refinery[3], salt(50, 1), "no refinery actor");
    assert.equal(automation().error, null);
    await cheat("automation refinery", false);
});

test("the status shows the time since the last rank-up in minutes, then hours and minutes", async () => {
    const now = mock.method(Date, "now", () => 0);
    setRefinery([salt(50, 1)]);
    await cheat("automation refinery", true);
    second();
    now.mock.mockImplementation(() => 5 * 60000 + 59000);
    assert.equal(status(), "Ranked up Redox Salts to 2, 5m ago.");
    now.mock.mockImplementation(() => (2 * 60 + 7) * 60000);
    assert.equal(status(), "Ranked up Redox Salts to 2, 2h 7m ago.");
    now.mock.restore();
    await cheat("automation refinery", false);
});

test("only switched-on salts are claimed: a switched-off full bar is left alone", async () => {
    setRefinery([salt(50, 1), salt(200, 2), salt(800, 3)]);
    setPicks(["Refinery2"]);
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(gga.Refinery[3], salt(50, 1), "Redox is switched off");
    assert.deepEqual(gga.Refinery[4], [0, 3, 0, 1, 0], "Explosive is switched on");
    assert.deepEqual(gga.Refinery[5], salt(800, 3), "Spontaneity is switched off");
    assert.deepEqual(stored(), ["Refinery2 200"]);
    assert.equal(status(), "Ranked up Explosive Salts to 3, 0m ago.");

    // A salt switched off ({ on: false }) is the same as one not listed.
    state.updateCheatConfig({ automation: { refinery: [{ id: "Refinery1", on: false }] } });
    second();
    assert.deepEqual(gga.Refinery[3], salt(50, 1));
    assert.equal(status(), "No salt is switched on.");
    await cheat("automation refinery", false);
});

test("the page's read: every salt with its name, tab, rank, bar and lock", () => {
    setRefinery([salt(797.6, 3), salt(12, 2)], 2);
    const { salts } = readComputed("automation", "refinery").value;
    assert.equal(salts.length, 9);
    assert.deepEqual(salts[0], {
        id: "Refinery1",
        name: "Redox Salts",
        tab: 0,
        rank: 3,
        charge: 797.6,
        cap: 800,
        locked: false,
    });
    assert.deepEqual(salts[1], {
        id: "Refinery2",
        name: "Explosive Salts",
        tab: 0,
        rank: 2,
        charge: 12,
        cap: 200,
        locked: false,
    });
    assert.deepEqual(salts.map(({ tab, locked }) => [tab, locked]).slice(2, 7), [
        [0, true],
        [1, true],
        [1, true],
        [1, true],
        [2, true],
    ]);
});

test("picks from a config file, a plain list like Shops', load through the injector's merge and claim", async () => {
    setRefinery([salt(50, 1), salt(200, 2)]);
    const { deepMerge } = loadCommonJs("src/modules/utils/objectUtils.js");
    const { validateConfig } = loadCommonJs("src/modules/utils/helpers.js");
    const defaults = loadCommonJs("config.js").cheatConfig;
    assert.deepEqual(defaults.automation.refinery, [], "nothing is switched on by default");
    const custom = { automation: { refinery: [{ id: "Refinery1", on: true }] } };
    validateConfig(defaults, custom, "");
    state.updateCheatConfig({ automation: deepMerge(defaults, custom).automation });
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(gga.Refinery[3], [0, 2, 0, 1, 0]);
    assert.deepEqual(gga.Refinery[4], salt(200, 2));
    await cheat("automation refinery", false);
});

test("a task count that throws leaves the claim whole: the bar is empty, so the next tick claims nothing", async () => {
    setRefinery([salt(50, 1)]);
    context["scripts.ActorEvents_266"]._customBlock_TaskProgress = () => {
        throw new Error("task list broke");
    };
    await cheat("automation refinery", true);
    second();
    assert.deepEqual(gga.Refinery[3], [0, 2, 0, 1, 0]);
    assert.deepEqual(stored(), ["Refinery1 50"]);
    assert.match(automation().error, /task list broke/);
    second();
    assert.deepEqual(gga.Refinery[3], [0, 2, 0, 1, 0], "no second claim");
    assert.deepEqual(stored(), ["Refinery1 50"]);
    await cheat("automation refinery", false);
});
