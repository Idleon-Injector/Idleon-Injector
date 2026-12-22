// Automation › Gaming, the Gaming Loop: "automation gamingloop" presses Harvest All, the shovel, the squirrel and the
// sprinkler in turn while the garden is open, notes what it harvests in the Log Book, and waits like a player while the Log
// Book, the Log Minigame, the acorn shop (or another import's panel) or a right-hand tab covers the garden.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";
import { didOf, standsOf } from "./did.mjs";

mock.timers.enable({ apis: ["setInterval"] });
mock.method(Math, "random", () => 0.5); // no "look away" pauses
const { gga, context, cheat, state } = await loadGame();
const { getAutomations } = await importRepo("src/cheats/core/automations.js");

const pressed = [];
const noted = []; // [species, evolution + 1] noted in the Log Book
let station;
const setGame = ({ plants = 0, squirrel = 0, panel = 0, tab = -1, minigame = -1, logBook = 0 } = {}) => {
    context["com.stencyl.Engine"].engine.scene = { name: "Town" };
    gga.CustomLists.h.MapName = Object.assign(Array(10).fill("Other"), { 3: "Town" });
    pressed.length = noted.length = 0;
    station = {
        _UIinventory13On: Object.assign([], { 37: 1 }),
        _GenINFO: Object.assign([], {
            36: tab,
            42: -1,
            43: [0, 0, 0],
            51: panel,
            53: minigame,
            57: -1,
            70: logBook,
            172: 0,
        }),
        _TRIGGEREDtext: "",
        _customEvent_GardenETC() {
            // The Log Book's note, as the game's: the species in _DN1, one past its evolution in _DN2.
            if (this._TRIGGEREDtext === "a123") return void noted.push([this._DN1, this._DN2]);
            pressed.push(this._TRIGGEREDtext);
            gga.GamingSprout[Number(this._TRIGGEREDtext.slice(1))][1] = 0;
        },
        // As the game's: the squirrel's press toggles its acorn shop open.
        _customEvent_W5stuffzz() {
            pressed.push(this._TRIGGEREDtext);
            if (this._TRIGGEREDtext === "j2") this._GenINFO[51] = this._GenINFO[51] !== 0 ? 0 : 1;
        },
    };
    Object.assign(gga, {
        CurrentMap: 3,
        MenuType2: 45,
        OptionsListAccount: Array(700).fill(0),
        Number2Letter: "_abcdefghijk".split(""),
        Gaming: [0, 1, 1, 0, 0, 0, "_ab", 1, 0, 0],
        GamingSprout: Array.from({ length: 36 }, (_, i) => [0, i < plants ? 1 : 0, 0, 0]),
        PixelHelperActor: Object.assign([], { 23: { behaviors: { getBehavior: () => station } } }),
    });
    gga.GamingSprout[27] = [0, squirrel, 0, 0];
    context["scripts.ActorEvents_579"]._customBlock_GamingStatType = () => 0;
};
const loop = () => getAutomations().find(({ id }) => id === "w5.automation.gamingloop");
const ticks = (n) => mock.timers.tick(100 * n);
const turnOn = async () => {
    state.updateCheatConfig({ automation: { gamingLoopDelayMin: 0, gamingLoopDelayMax: 0 } });
    if (!loop().on) assert.equal((await cheat("automation gamingloop")).ok, true);
};
const turnOff = async () => {
    if (loop().on) await cheat("automation gamingloop");
};

test("with the garden clear it presses the sprinkler round and round", async () => {
    setGame();
    await turnOn();
    ticks(3);
    assert.deepEqual(pressed, ["j0", "j0", "j0"]);
    await turnOff();
});

test("it presses nothing while the acorn shop is open, so MAX stays usable, and goes on once it closes", async () => {
    setGame({ plants: 5, squirrel: 7200, panel: 1 });
    await turnOn();
    ticks(10);
    assert.deepEqual(pressed, [], "no press, and no Harvest All under the panel");
    assert.equal(station._GenINFO[51], 1, "the panel stays open");
    assert.equal(loop().status, "Waiting while the acorn shop is open");
    station._GenINFO[51] = 0;
    ticks(10);
    assert.ok(pressed.includes("z0"), "Harvest All once the panel closed");
    assert.ok(pressed.includes("j2") && pressed.includes("j0"));
    await turnOff();
});

test("another import's panel holds it too", async () => {
    setGame({ panel: 3 });
    await turnOn();
    ticks(5);
    assert.deepEqual(pressed, []);
    assert.equal(loop().status, "Waiting while an import's panel is open");
    await turnOff();
});

test("the loop's own squirrel press leaves the acorn shop closed, as the player's next click would", async () => {
    setGame({ squirrel: 7200 });
    await turnOn();
    ticks(3);
    assert.ok(pressed.includes("j2"));
    assert.equal(station._GenINFO[51], 0);
    assert.ok(pressed.indexOf("j0") > pressed.indexOf("j2"), "and it goes on to the sprinkler");
    await turnOff();
});

for (const [cover, name, slot, clear] of [
    [{ logBook: 1 }, "Log Book", 70, 0],
    [{ minigame: 0 }, "Log Minigame", 53, -1],
])
    test(`it waits while the ${name} covers the garden, and goes on once it closes`, async () => {
        setGame({ plants: 5, ...cover });
        await turnOn();
        ticks(10);
        assert.deepEqual(pressed, []);
        assert.equal(loop().status, `Waiting while the ${name} is open`);
        station._GenINFO[slot] = clear;
        ticks(3);
        assert.ok(pressed.length > 0);
        await turnOff();
    });

test("each plant it harvests is noted in the Log Book first, as the game's mouse release does", async () => {
    setGame({ plants: 4 });
    gga.GamingSprout[1] = [0, 3, 0, 2]; // a third species, evolved twice
    await turnOn();
    ticks(6);
    assert.deepEqual(pressed.slice(0, 4), ["z0", "z1", "z2", "z3"]);
    assert.deepEqual(noted, [[0, 1], [2, 3], [0, 1], [0, 1]]); // prettier-ignore
    await turnOff();
});

test("it notes one harvest for all its plants, and an import only once the game took the press", async () => {
    setGame({ plants: 4, squirrel: 7200 });
    station._customEvent_W5stuffzz = () => {}; // the game takes no press
    const did = didOf("w5.automation.gamingloop");
    await turnOn();
    ticks(3);
    station._GenINFO[43] = [0, 0, 0];
    await turnOff();
    assert.deepEqual(didOf("w5.automation.gamingloop"), ["Harvested 2 plants", ...did].slice(0, 3));

    setGame({ squirrel: 7200 });
    // As the game's: an import it has pressed is locked for a few seconds.
    station._customEvent_W5stuffzz = function () {
        this._GenINFO[43][Number(this._TRIGGEREDtext[1])] = 1;
    };
    await turnOn();
    ticks(10);
    assert.deepEqual(didOf("w5.automation.gamingloop").slice(0, 2), [
        "Watered with the sprinkler",
        "Collected acorns with the squirrel",
    ]);
    station._GenINFO[36] = 0;
    assert.equal(standsOf("w5.automation.gamingloop").waiting, "Waiting while a tab is open");
    await turnOff();
});

test("leaving the map mid-harvest notes what was picked, so another account never gets it", async () => {
    setGame({ plants: 5 });
    gga.GetPlayersUsernames = ["Ann"];
    await turnOn();
    ticks(3);
    context["com.stencyl.Engine"].engine.scene.name = "PlayerSelect";
    ticks(1);
    assert.match(didOf("w5.automation.gamingloop")[0], /^Harvested \d plants?$/);
    gga.GetPlayersUsernames = ["Cid"];
    context["com.stencyl.Engine"].engine.scene.name = "Town";
    gga.GamingSprout.forEach((plot) => (plot[1] = 0));
    ticks(5);
    await turnOff();
    assert.deepEqual(didOf("w5.automation.gamingloop"), []);
});

test("it waits while a right-hand tab such as Fertilizer covers the garden", async () => {
    setGame({ plants: 5, tab: 0 });
    await turnOn();
    ticks(10);
    assert.deepEqual(pressed, []);
    assert.equal(loop().status, "Waiting while a tab is open");
    station._GenINFO[36] = -1;
    ticks(3);
    assert.ok(pressed.length > 0, "it goes on once the tab is closed");
    await turnOff();
});
