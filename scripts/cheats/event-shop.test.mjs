// Owning an Event Shop item gives what the game's buy gives once: 8 cardifiers (OptionsListAccount[602]), 5 Shells
// (Menagerie[0][1]) and 10 Omega Balls (OptionsListAccount[625]). `unlock eventshop` and the page's plan are one code.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo, loadGame } from "../known-bugs/index.mjs";

const { gga, cheat } = await loadGame();
globalThis.window ??= globalThis; // a path without "gga." starts at the game's window
const { readComputed, writePaths } = await importRepo("src/cheats/api/stateAccessors.js");

const CARDIFIERS = 50;
const SHELL = 63;
const OMEGA = 71;
const letter = (index) => gga.Number2Letter[index];
const owned = () => String(gga.OptionsListAccount[311]);
const counters = () => [gga.OptionsListAccount[602], gga.Menagerie[0][1], gga.OptionsListAccount[625]];
const plan = (indexes) => readComputed("eventShop", "plan", [indexes]);
// As the page sends it: through JSON, then the game's one write call.
const save = ({ writes }) =>
    writePaths(JSON.parse(JSON.stringify(writes)).map((entry) => ({ ...entry, path: `gga.${entry.path}` })));
const own = (...indexes) => save(plan(indexes).value);
const turnOff = (index) => (gga.OptionsListAccount[311] = owned().replace(letter(index), ""));

beforeEach(() => {
    const items = Array.from({ length: 73 }, (_, index) => [`Item_${index}_@_Does_thing_${index}`, "10"]);
    items[CARDIFIERS][0] = "6_Star_Cardifiers_@_Gives_cardifiers";
    items[SHELL][0] = "Menagerie_Shell_@_Gives_Shells";
    items[OMEGA][0] = "Omega_Balls_@_Gives_Omega_Balls";
    gga.CustomLists.h.NinjaInfo = Object.assign([], { 39: items.flat() });
    gga.Number2Letter = Array.from({ length: 80 }, (_, index) => String.fromCharCode(0x100 + index));
    gga.OptionsListAccount = Object.assign(Array(700).fill(0), { 310: 40, 602: 3, 625: "7" });
    gga.Menagerie = [[100, 2.5, 4]];
    gga.DNSM = { h: {} };
});

for (const [name, index, after] of [
    ["6 Star Cardifiers", CARDIFIERS, [11, 2.5, "7"]],
    ["Menagerie Shell", SHELL, [3, 8, "7"]],
    ["Omega Balls", OMEGA, [3, 2.5, 17]],
])
    test(`${name}: owning it gives its own thing, once, and takes no points`, () => {
        assert.equal(own(index).ok, true);
        assert.equal(owned(), letter(index));
        assert.deepEqual(counters(), after);
        assert.equal(gga.OptionsListAccount[310], 40);

        assert.deepEqual(plan([index]).value.writes, [], "owned already: nothing to write");
        turnOff(index);
        assert.equal(own(index).ok, true);
        assert.equal(owned(), letter(index), "off and on again owns it");
        assert.deepEqual(counters(), after, "and gives nothing a second time");
        assert.equal(readComputed("eventShop", "gifts").value.find((gift) => gift.index === index).given, true);
    });

test("an ordinary item gives nothing, and naming an item twice gives once", () => {
    assert.deepEqual(
        plan([5]).value.writes.map(({ path }) => path),
        ["OptionsListAccount[311]"]
    );
    own(OMEGA, OMEGA);
    assert.equal(owned(), letter(OMEGA));
    assert.equal(gga.OptionsListAccount[625], 17);
});

test("a write that puts back what the save changed (an Undo) makes the gift giveable again", () => {
    const { writes } = plan([OMEGA]).value;
    save({ writes });
    save({ writes: writes.map(({ path, value, expect }) => ({ path, value: expect, expect: value, together: true })) });
    assert.equal(owned(), "0");
    assert.equal(gga.OptionsListAccount[625], "7");
    own(OMEGA);
    assert.equal(gga.OptionsListAccount[625], 17);
});

test("all or nothing: a value that moved since the plan, or that the game won't keep, leaves everything as it was", () => {
    const stale = plan([OMEGA]).value;
    gga.OptionsListAccount[625] = 9; // spent or earned meanwhile
    assert.equal(save(stale).ok, false);
    assert.deepEqual([owned(), gga.OptionsListAccount[625], gga.DNSM.h.EventShopGave], ["0", 9, ""]);

    for (const refused of [625, 311]) {
        const kept = gga.OptionsListAccount[refused];
        Object.defineProperty(gga.OptionsListAccount, refused, { get: () => kept, set() {}, configurable: true });
        const result = own(OMEGA);
        assert.ok(result.results.every(({ ok, error }) => !ok && error === "Write mismatch"));
        assert.deepEqual([owned(), gga.OptionsListAccount[625], gga.DNSM.h.EventShopGave], ["0", 9, ""]);
        Object.defineProperty(gga.OptionsListAccount, refused, { value: kept, writable: true, configurable: true });
    }
    assert.equal(own(OMEGA).ok, true, "and it can be tried again");
    assert.equal(gga.OptionsListAccount[625], 19);
});

test("an item whose counter can't be read is left, the others are owned", () => {
    gga.Menagerie = [];
    const result = plan([5, SHELL, OMEGA]).value;
    assert.deepEqual(result.left, [{ index: SHELL, gives: "Shells" }]);
    assert.equal(save(result).ok, true);
    assert.equal(owned(), letter(5) + letter(OMEGA));
});

test("an item the shop doesn't have is refused, and a changed list gives by the item's name", () => {
    for (const index of [73, -1, 1.5, "71"]) assert.match(plan([index]).error, /^The Event Shop has no item/);
    // Another item in Omega Balls' place, Omega Balls in a new one.
    const shop = gga.CustomLists.h.NinjaInfo[39];
    shop.push("Omega_Balls_@_Gives_Omega_Balls", "200");
    shop[2 * OMEGA] = "Other_@_Does_a_thing";
    own(OMEGA);
    assert.equal(gga.OptionsListAccount[625], "7");
    own(73);
    assert.equal(gga.OptionsListAccount[625], 17);
});

test("unlock eventshop owns the rest and gives what it owns, once", async () => {
    gga.OptionsListAccount[311] = letter(SHELL); // bought in the game: it gave its Shells then
    assert.deepEqual(await cheat("unlock eventshop"), {
        ok: true,
        message: "Unlocked all 73 event shop items. You got 8 cardifiers, 10 Omega Balls.",
    });
    assert.equal(owned().length, 73);
    assert.deepEqual(counters(), [11, 2.5, 17]);
    assert.deepEqual(await cheat("unlock eventshop"), {
        ok: true,
        message: "All 73 event shop items were unlocked already.",
    });
    assert.deepEqual(counters(), [11, 2.5, 17]);
});

test("unlock eventshop says what it couldn't do", async () => {
    gga.Menagerie = undefined;
    const partly = await cheat("unlock eventshop");
    assert.equal(partly.ok, false);
    assert.match(partly.message, /^Can't read your Shells, so what gives them stays locked\. The rest is unlocked\.$/);
    assert.equal(owned().length, 72);

    gga.Menagerie = [[0, 0]];
    Object.defineProperty(gga.Menagerie[0], 1, { get: () => 0, set() {} });
    const refused = await cheat("unlock eventshop");
    assert.equal(refused.ok, false);
    assert.match(refused.message, /Nothing changed\. Try again\.$/);
    assert.equal(owned().length, 72);
});
