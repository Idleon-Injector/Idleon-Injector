// The circle in a picture's corner (PressPage.js): it turns the thing on or off from the grid, as its switch on the
// right does, and a press anywhere else on the tile still only opens it. Which pages have it is held here too: a thing
// with one plain on and off has it, one with levels or whose switch leaves something else behind never.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { byClass, elements, loadPage, text } from "./page-standards/checks.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const { router } = await createFakeApi(fakeGameData());
await loadUi(router);
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { failedFlip, notSaved, PressSide, PressSwitch, PressTile, tileSwitch, usePress } = await importRepo(
    "src/ui/components/views/account/components/PressPage.js"
);
const { div } = van.tags;

const classOf = (node) => String(node.attributes.class).split(" ");
const circleOf = (tile) => byClass(tile, "press-tile__tick")[0];
const isTicked = (tile) => classOf(circleOf(tile)).includes("is-on");
/** A press on the circle, or beside it. */
const pressCircle = (tile) =>
    tile.listeners.click({ detail: 1, target: { closest: (part) => (part === ".press-tile__tick" ? {} : null) } });
const pressTile = (tile) => tile.listeners.click({ detail: 1, target: { closest: () => null } });

/** Things that are on or off, each saved by `save(id, on)`. */
const pageOf = (names, save) => {
    const press = usePress();
    const things = new Map(names.map((name) => [name, { held: van.state(false), failed: van.state(null) }]));
    const switchOf = (name) => ({
        thing: name,
        checked: () => things.get(name).held.val,
        failed: things.get(name).failed,
        onFlip: async (on) => {
            await save(name, on);
            things.get(name).held.val = on;
            return { ok: true };
        },
    });
    const tiles = names.map((name) =>
        PressTile({
            press,
            id: name,
            name,
            note: () => (things.get(name).held.val ? "On" : "Off"),
            art: () => "",
            failed: () => notSaved(failedFlip(things.get(name).failed, things.get(name).held.val)),
            bare: () => !things.get(name).held.val,
            ...tileSwitch(switchOf(name)),
        })
    );
    const box = (name) => byClass(PressSwitch({ ...switchOf(name), label: "Owned" }), "toggle-switch")[0];
    return { press, things, tiles, switchOf, box };
};
const checkbox = (root) => elements(root).find((el) => el.nodeName === "input");

test("a press on the circle flips its thing and opens nothing; one beside it only opens", async () => {
    const saved = [];
    const { press, tiles } = pageOf(["Ash", "Birch"], async (...asked) => saved.push(asked));
    const [ash, birch] = tiles;
    assert.equal(isTicked(ash), false, "off");
    pressCircle(ash);
    await until(() => isTicked(ash), "the circle ticked");
    await until(() => !classOf(ash).includes("is-bare"), "and the picture clear");
    assert.deepEqual([saved, press.open.val], [[["Ash", true]], null]);
    pressCircle(ash);
    await until(() => classOf(ash).includes("is-bare"), "off again");
    pressTile(birch);
    assert.equal(press.open.val, "Birch");
    pressCircle(birch);
    await until(() => isTicked(birch), "the open one's circle");
    assert.equal(press.open.val, "Birch", "it stays open");
    assert.deepEqual(saved.slice(1), [
        ["Ash", false],
        ["Birch", true],
    ]);
});

test("the circle says a press at once, and presses made while it saves end as the last one asked", async () => {
    const saved = [];
    const ends = [];
    const { tiles, things } = pageOf(["Ash"], (name, on) => {
        saved.push(on);
        return new Promise((resolve) => ends.push(resolve));
    });
    const [ash] = tiles;
    pressCircle(ash);
    await until(() => isTicked(ash), "ticked before the save ends");
    assert.equal(things.get("Ash").held.val, false);
    pressCircle(ash);
    pressCircle(ash);
    pressCircle(ash);
    await until(() => !isTicked(ash), "the fourth press: off");
    assert.deepEqual(saved, [true], "one save at a time");
    ends.shift()();
    await until(() => saved.length === 2, "the newest one is saved after it");
    ends.shift()();
    await until(() => !things.get("Ash").held.val, "off");
    assert.deepEqual([saved, isTicked(ash)], [[true, false], false]);
});

test("the circle and the switch on the right are one: a press on either while the other saves is kept", async () => {
    const saved = [];
    const ends = [];
    const { tiles, box } = pageOf(["Ash"], (name, on) => {
        saved.push(on);
        return new Promise((resolve) => ends.push(resolve));
    });
    const side = checkbox(box("Ash"));
    pressCircle(tiles[0]);
    await until(() => side.attributes.checked === true, "the switch shows what the circle asked for");
    side.listeners.change({ target: { checked: false } });
    assert.deepEqual(saved, [true], "not two saves at once");
    ends.shift()();
    await until(() => saved.length === 2, "then the switch's");
    ends.shift()();
    await until(() => !isTicked(tiles[0]), "off on the tile too");
    assert.deepEqual(saved, [true, false]);
});

test("a save that fails: the circle goes back, the tile says so, and the next press tries again", async () => {
    let refuse = true;
    const { tiles } = pageOf(["Ash"], async () => {
        if (refuse) throw new Error("No answer from the game");
    });
    const [ash] = tiles;
    pressCircle(ash);
    await until(() => text(byClass(ash, "press-tile__note")[0]) === "Not saved", "the tile says it");
    assert.equal(isTicked(ash), false);
    refuse = false;
    pressCircle(ash);
    await until(() => text(byClass(ash, "press-tile__note")[0]) === "On", "saved");
});

test("the keys reach the circle beside its tile, as a switch with the thing's name", async () => {
    const saved = [];
    const { press, tiles } = pageOf(["Ash", "Birch"], async (...asked) => saved.push(asked));
    const plain = PressTile({ press, id: "Dust", name: "Dust", art: () => "" });
    const list = div(div(...tiles, plain));
    van.add(
        globalThis.document.body,
        list,
        PressSide({ press, list, name: "Thing", rest: div(), detail: () => div() })
    );
    const switches = () => byClass(list, "press-tile__switch");
    const focus = (tile) => list.listeners.focusin({ target: { closest: () => tile } });
    assert.equal(switches().length, 0, "none at rest");
    focus(tiles[0]);
    focus(tiles[1]);
    const [circle, ...more] = switches();
    assert.deepEqual([more.length, tiles[1].nextSibling === circle], [0, true], "one, right after its tile");
    const says = () => ["role", "aria-label", "aria-checked"].map((name) => circle.attributes[name]);
    assert.deepEqual(says(), ["switch", "Birch", "false"]);
    circle.listeners.click({ detail: 0 });
    await until(() => says()[2] === "true", "on");
    assert.deepEqual(saved, [["Birch", true]]);
    focus(plain);
    assert.equal(switches().length, 0, "a thing without a switch has none");
    // What a flip brings over the tiles (the Royal Armory's resources) waits, so the next circle stays under the pointer.
    assert.equal(press.still(), true, "after a press on a circle");
    list.listeners.pointerleave({});
    assert.equal(press.still(), false, "until the pointer leaves the pictures");
});

// [page, whether its pictures have a circle]; a number: this many of them don't.
const ALL = 0;
const PAGES = [
    ["account/ballot-meritocracy/ballot-meritocracy.js", ALL],
    ["account/event-shop/event-shop.js", ALL], // event-shop-page.test.mjs has the ones that give something once
    ["account/player/2-attire-rack.js", null], // the characters have none
    ["automation/shops/shops.js", ALL],
    ["automation/upgrade-vault/upgrade-vault.js", ALL],
    ["automation/farming/farming.js", ALL],
    ["classes/compass/compass.js", null],
    ["world-1/resource-fund/resource-fund.js", ALL],
    ["world-1/bribes/bribes.js", null], // not the ones that open the next set
    ["world-2/islands/islands.js", null],
    ["world-2/weekly-bosses/weekly-bosses.js", 2], // the trophies, and the game's own bar
    ["world-3/armor-smithy/armor-smithy.js", ALL],
    ["world-4/laboratory/jewels.js", ALL],
    ["world-5/slab/slab.js", ALL],
];
// Levels, tiers and amounts, and switches that leave something else behind.
const WITHOUT = [
    "account/bundles/bundles.js",
    "account/cards/cards.js",
    "account/storage/storage.js",
    "world-1/stamps/stamps.js",
    "world-1/star-signs/star-signs.js",
    "world-2/alchemy/1-bubbles.js",
    "world-3/hat-rack/hat-rack.js",
    "world-4/cape-vine/cape-vine.js",
    "world-4/breeding/5-territory.js",
    "world-4/rift/rift.js",
    "world-7/research/observations.js",
    "world-7/gallery/1-trophy.js", // off and on again takes it off its podium
    // Automations without Enable all: what they spend doesn't come back, or the player says which.
    "automation/gem-shop/gem-shop.js",
    "automation/outposts/outposts.js",
    "automation/daily-gifts/daily-gifts.js",
    "automation/pets/pets.js",
];
const tilesOn = async (file) => {
    const node = (await loadPage(`src/ui/pages/${file}`)).component();
    const least = file.includes("/pets/") ? 1 : 2;
    await until(() => byClass(node, "press-tile").length >= least, `${file}'s pictures`);
    return byClass(node, "press-tile");
};
for (const [file, without] of PAGES)
    test(`${file}: its pictures have the circle`, async () => {
        const tiles = await tilesOn(file);
        const bare = tiles.filter((tile) => !circleOf(tile));
        if (without === null) assert.ok(bare.length < tiles.length);
        else assert.equal(bare.length, without, bare.map(text).join(", "));
    });
for (const file of WITHOUT)
    test(`${file}: no circle`, async () => {
        assert.deepEqual((await tilesOn(file)).filter(circleOf).map(text), []);
    });
