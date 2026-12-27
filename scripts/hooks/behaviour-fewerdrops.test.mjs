// A crowded floor draws only some of its items, and loses none of them.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { loadHookGame } from "./game-double.mjs";

const { context, game, methods, setup, state } = await loadHookGame();
const { cheatConfig } = state;
context["com.stencyl.Engine"].prototype = methods();
let floor = []; // the game's own list of the item actors: lying ones, and picked-up ones waiting for reuse
game.returns.getActorsOfType = () => floor;
game.returns.draw = () => "drawn";
const { hookFailures, error } = await setup();

function item(type = "Copper", fields = {}) {
    const drop = { _DropType: type, _ItemNODE: 0, _DungItemStatus: 0, _CollectedStatus: 0, ...fields };
    return {
        drop,
        dead: false,
        recycled: false,
        visible: true,
        changes: 0,
        behaviors: { getBehavior: () => drop },
        set_visible(on) {
            this.changes++;
            this.visible = on;
        },
    };
}
const items = (count, type, fields) => Array.from({ length: count }, () => item(type, fields));
const frame = () => context["com.stencyl.Engine"].prototype.draw();
const seen = (list = floor) => list.filter((one) => one.visible && !one.recycled).length;

beforeEach(() => {
    floor = [];
    frame();
    cheatConfig.fewerDrops = true;
});

test("the hook installs, and the game's drawing goes on", () => {
    assert.deepEqual([hookFailures, error], [[], undefined]);
    assert.equal(frame(), "drawn");
});

test("a normal floor is left alone, up to 60 items", () => {
    floor = items(60);
    frame();
    assert.equal(seen(), 60);
    assert.ok(floor.every((one) => one.changes === 0));
});

test("a crowded floor shows 60 and keeps every item", () => {
    floor = items(250);
    const before = floor.slice();
    frame();
    assert.equal(seen(), 60);
    assert.deepEqual(floor, before);
    assert.ok(floor.every((one) => !one.dead && !one.recycled && one.drop._CollectedStatus === 0));
});

test("picked-up items make room: hidden ones show until all that is left is seen", () => {
    floor = items(100);
    frame();
    for (let picked = 0; picked < 100; picked++) {
        floor.find((one) => one.visible && !one.recycled).recycled = true;
        frame();
        assert.equal(seen(), Math.min(60, 99 - picked));
    }
});

test("a hidden item can be picked up, and what is seen stays as it was", () => {
    floor = items(100);
    frame();
    const shown = floor.filter((one) => one.visible);
    floor.find((one) => !one.visible).recycled = true;
    frame();
    assert.ok(shown.every((one) => one.visible));
    assert.equal(seen(), 60);
});

test("nothing flickers: a new drop on a full floor changes no other item", () => {
    floor = items(100);
    frame();
    const changes = floor.map((one) => one.changes);
    const drop = item();
    floor.unshift(drop); // wherever the game puts it
    for (let i = 0; i < 5; i++) frame();
    assert.equal(drop.visible, false);
    assert.equal(drop.changes, 1);
    assert.deepEqual(
        floor.slice(1).map((one) => one.changes),
        changes
    );
});

test("a rare drop shows on the fullest floor, on every platform", () => {
    floor = [...items(200, "Copper"), item("Rare"), item("Copper", { _ItemNODE: 3 })];
    frame();
    assert.ok(floor[200].visible);
    assert.ok(floor[201].visible);
    assert.equal(seen(), 60);
});

test("the piles share the room", () => {
    floor = [...items(200, "Copper"), ...items(30, "Oak"), ...items(5, "Card")];
    frame();
    assert.equal(seen(floor.slice(0, 200)), 28);
    assert.equal(seen(floor.slice(200, 230)), 27);
    assert.equal(seen(floor.slice(230)), 5);
});

test("more than 60 kinds: one of each shows", () => {
    floor = Array.from({ length: 160 }, (_, i) => item(`Item${i % 80}`));
    frame();
    assert.equal(seen(), 80);
    assert.ok(floor.slice(0, 80).every((one) => one.visible));
});

test("a new pile on a full floor shows one item and hides no other", () => {
    floor = [...items(100, "Copper"), ...items(100, "Oak")];
    frame();
    const shown = floor.filter((one) => one.visible);
    const rare = item("Rare");
    floor.push(rare);
    frame();
    assert.ok(rare.visible);
    assert.ok(shown.every((one) => one.visible));
    rare.recycled = true;
    frame();
    assert.equal(seen(), 60);
});

test("in a long fight an item once seen stays in sight, every pile shows, and few more than 60 are drawn", () => {
    let last = 7;
    const random = (n) => (last = (last * 48271) % 2147483647) % n; // the same fight every time
    const everSeen = new Set();
    for (let i = 0; i < 3000; i++) {
        for (let n = random(3); n > 0; n--) floor.push(item(`Item${random(6) * random(3)}`, { _ItemNODE: random(3) }));
        if (floor.length > 220) for (let n = 0; n < 12; n++) floor.splice(random(floor.length), 1);
        frame();
        for (const one of everSeen) assert.ok(one.visible);
        const piles = new Map();
        for (const one of floor) {
            const name = `${one.drop._ItemNODE} ${one.drop._DropType}`;
            piles.set(name, piles.get(name) || one.visible);
            if (one.visible) everSeen.add(one);
        }
        assert.ok([...piles.values()].every((inSight) => inSight));
        assert.ok(seen() <= 60 + piles.size);
        assert.ok(seen() >= Math.min(60, floor.length));
    }
});

test("an actor reused for a new drop before the next frame counts as a new item", () => {
    floor = items(200);
    frame();
    for (let time = 1; time < 100; time++) {
        const actor = floor.find((one) => one.visible);
        actor.drop._CollectedStatus = 2; // on its way to the player
        frame();
        actor.drop._CollectedStatus = 0;
        actor.createTime = time;
        frame();
        assert.equal(seen(), 60);
    }
});

test("free room goes to the pile with the fewest in sight", () => {
    floor = items(200, "Copper");
    frame();
    floor.push(...items(30, "Oak"));
    frame();
    assert.equal(seen(floor.slice(200)), 1);
    for (const one of floor.slice(0, 11)) one.recycled = true;
    frame();
    assert.equal(seen(floor.slice(200)), 11);
});

test("dungeon items and items on their way to the player always show", () => {
    floor = [
        ...items(100),
        ...items(10, "Copper", { _DungItemStatus: 1 }),
        ...items(10, "Copper", { _CollectedStatus: 1 }),
    ];
    frame();
    assert.equal(seen(floor.slice(0, 100)), 60);
    assert.equal(seen(floor.slice(100)), 20);
});

test("an item the player dropped by hand always shows, also on a full floor and as the newest of its pile", () => {
    floor = items(100);
    frame();
    const own = item("Copper", { _PlayerDroppedItem: 1 });
    floor.push(own);
    frame();
    assert.deepEqual([own.visible, own.changes], [true, 0]);
    assert.equal(seen(floor.slice(0, 100)), 60);
});

const Script = () => context["com.stencyl.behavior.Script"];
for (const name of ["getActorsOfType", "getActorType", "getBehavior"]) {
    test(`without ${name} after a game update, the game goes on with all items drawn, and it is said once`, (t) => {
        const said = t.mock.method(console, "error", () => {});
        floor = items(100);
        frame();
        assert.equal(seen(), 60);
        const owners = name === "getBehavior" ? floor.map((one) => one.behaviors) : [Script()];
        // A value of undefined, since the double makes up a method for every name it doesn't have.
        for (const owner of owners) Object.defineProperty(owner, name, { value: undefined, configurable: true });
        for (let i = 0; i < 3; i++) assert.equal(frame(), "drawn");
        for (const owner of owners) delete owner[name];
        assert.equal(said.mock.callCount(), 1);
        assert.equal(seen(), 100);
        floor = items(100);
        frame();
        assert.equal(seen(), 60, "it works again once it can");
    });
}

test("a hidden item's actor, picked up and reused for a new drop, is visible again", () => {
    floor = items(100);
    frame();
    const actor = floor.at(-1);
    assert.equal(actor.visible, false);
    actor.recycled = true;
    frame();
    assert.equal(actor.visible, true);
    // Picked up and reused between two frames, on a floor that emptied meanwhile.
    const quick = floor.at(-2);
    floor = [quick];
    frame();
    assert.equal(quick.visible, true);
});

test("another map starts anew: the old map's items don't count, though the game never marked them as gone", () => {
    floor = items(200);
    frame();
    floor = items(50);
    frame();
    assert.equal(seen(), 50);
});

test("off: everything shows again at once", () => {
    floor = items(100);
    frame();
    cheatConfig.fewerDrops = false;
    frame();
    assert.equal(seen(), 100);
    cheatConfig.fewerDrops = true;
    frame();
    assert.equal(seen(), 60, "and on again");
});

test("holes in the game's list and an actor without its item script are passed over", () => {
    const odd = item();
    odd.behaviors.getBehavior = () => null;
    floor = [null, odd, ...items(100)];
    assert.equal(frame(), "drawn");
    assert.ok(odd.visible);
});
