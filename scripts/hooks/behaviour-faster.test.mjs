// w5 instantjars, w7 fastclusters and wide fastballoons: what the game does slowly happens sooner or more at once, by the
// game's own methods, so what the player gets stays the same.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadHookGame } from "./game-double.mjs";

const { context, game, gga, actor, set, setup } = await loadHookGame();
const script = context["com.stencyl.behavior.Script"];
let cuts = 0; // shards cut out of a jar's picture
const removed = [];
const timers = [];
const created = [];
Object.assign(game.returns, {
    runLater: (delay, callback) => timers.push({ delay, callback }),
    runPeriodically: (interval, callback) => timers.push({ interval, callback }),
    clearImageUsingMask: () => cuts++,
    removeImage: (image) => removed.push(image),
    createRecycledActor: (type) => created.push(type.ID),
});
// Break all: one timer a jar, 70 ms apart, and one of the game's others.
game.returns._event_caverns617 = function () {
    for (let i = 0; i < 4; i++) script.runLater(70 * i, () => {}, this.actor);
    script.runLater(500, () => {}, this.actor);
};
// A broken jar pays out, then queues its pictures; "i" draws the jars.
game.returns._customEvent_CavernStuffz2 = function () {
    if (this._TRIGGEREDtext !== "j") return;
    this.paid++;
    script.clearImageUsingMask("shard");
    for (const kind of [0, 0, 1, 3, 1, 2]) this._GenINFO[177].push([`image${kind}`, 1, 0, 0, 0, 0, kind]);
};
// Holding an item: one use when the count is full, while there are some and the mouse is on it.
game.returns._event_EveryNsecs = function () {
    this._PersonalNum += 0.1;
    if (this._PersonalNum < -1) return;
    this._PersonalNum = -1.29;
    if (this.items < 1) return;
    this._PersonalNum2++;
    this.items--;
    gga.Exp0[5] += 10;
    for (const ID of [38, 34, 44]) script.createRecycledActor({ ID });
};
gga.CustomLists = { h: {} };
gga.ItemDefinitionsGET = {
    h: { ExpBalloon1: { h: { Type: "EXP_BALLOON" } }, Quest113: { h: { Type: "GIFT" } } },
};
Object.assign(gga, { InventoryOrder: ["Quest113", "ExpBalloon1"], DummyNumber3: 5, ExpReq0: Array(8).fill(1e6) });
const { hookFailures, error } = await setup();

test("every hook these tests use installs", () => assert.deepEqual([hookFailures, error], [[], undefined]));

test("instant jars: Break all queues every jar at once; its other timers keep their delay", () => {
    const cavern = actor(670, { actor: {} });
    const delays = () => {
        timers.length = 0;
        cavern._event_caverns617();
        return timers.map(({ delay }) => delay);
    };
    assert.deepEqual(delays(), [0, 70, 140, 210, 500]);
    set("w5.instantjars");
    assert.deepEqual(delays(), [0, 0, 0, 0, 500]);
    timers.length = 0;
    script.runLater(70, () => {}, {});
    assert.equal(timers[0].delay, 70, "a timer from elsewhere");
    set("w5.instantjars", false);
});

test("instant jars: a jar pays out as before, and only its shards and rupies go", () => {
    const cavern = actor(670, { _TRIGGEREDtext: "j", _GenINFO: { 177: [] }, paid: 0 });
    cavern._customEvent_CavernStuffz2();
    assert.equal(cavern._GenINFO[177].length, 6, "off, all of them fly");
    set("w5.instantjars");
    cavern._TRIGGEREDtext = "i";
    cavern._customEvent_CavernStuffz2();
    assert.equal(cavern._GenINFO[177].length, 6, "not a break");
    cavern._GenINFO[177] = [];
    cavern._TRIGGEREDtext = "j";
    cavern._customEvent_CavernStuffz2();
    assert.equal(cavern.paid, 2);
    assert.equal(cuts, 1, "only the first break cut its shards");
    script.clearImageUsingMask("elsewhere");
    assert.equal(cuts, 2);
    assert.deepEqual(removed, ["image1", "image1", "image0", "image0"]);
    assert.deepEqual(
        cavern._GenINFO[177].map((picture) => picture[6]),
        [3, 2]
    );
    set("w5.instantjars", false);
});

test("fast clusters: the 5 s timer runs 20 times as often, and does the game's turn every 20th while off", () => {
    const zenith = { behaviors: { behaviors: [{ name: "ActorEvents_713" }] } };
    timers.length = 0;
    let turns = 0;
    const bag = gga.InventoryOrder;
    gga.InventoryOrder = ["EquipmentStatues1", "Quest110", "LockedInvSpace"];
    script.runPeriodically(5000, () => (turns += gga.InventoryOrder[0].startsWith("EquipmentStatues") ? 1 : 0), zenith);
    script.runPeriodically(1000, () => {}, zenith);
    script.runPeriodically(5000, () => {}, { behaviors: { behaviors: [{ name: "ActorEvents_34" }] } });
    assert.deepEqual(
        timers.map(({ interval }) => interval),
        [250, 1000, 5000]
    );
    script.runPeriodically(5000, () => "an abomination attacks", zenith);
    assert.equal(timers.at(-1).interval, 5000, "another 5 s timer of the same actor");
    const run = (times) => {
        turns = 0;
        for (let i = 0; i < times; i++) timers[0].callback();
        return turns;
    };
    assert.equal(run(40), 2);
    set("w7.fastclusters");
    assert.equal(run(40), 40);
    gga.InventoryOrder[1] = "Copper";
    assert.equal(run(40), 2, "a full bag without clusters");
    gga.InventoryOrder[1] = "Blank";
    assert.equal(run(40), 40);
    set("w7.fastclusters", false);
    assert.equal(run(40), 2);
    gga.InventoryOrder = bag;
});

test("fast balloons: 50 at a time, never more than there are, with one balloon's sparks and EXP popup", () => {
    const hold = (items, { start = -1.05, slot = 1 } = {}) => {
        created.length = 0;
        gga.Exp0 = Array(8).fill(0);
        const box = actor(38, { _PersonalNum: start, _PersonalNum2: 0, _ItemDragID: slot, items });
        box._event_EveryNsecs();
        return box._PersonalNum2;
    };
    assert.equal(hold(100), 1);
    set("wide.fastballoons");
    assert.equal(hold(100, { start: -1.3 }), 0, "the count isn't full yet");
    assert.equal(hold(100), 50);
    assert.equal(created.filter((id) => id === 44).length, 50, "nothing else is held back");
    assert.equal(created.length, 52);
    assert.equal(hold(100, { slot: 0 }), 1, "a gift box");
    gga.ExpReq0[5] = 75;
    assert.equal(hold(100), 8, "the skill levels up before the next one");
    gga.ExpReq0[5] = 1e6;
    assert.equal(hold(7), 7);
    assert.equal(hold(0), 0);
    created.length = 0;
    script.createRecycledActor({ ID: 38 });
    assert.deepEqual(created, [38], "sparks from anywhere else stay");
    set("wide.fastballoons", false);
});
