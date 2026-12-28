// Account › Event Shop: owning an item gives what the game's buy gives once (8 cardifiers, 5 Shells, 10 Omega Balls),
// landing with the item or not at all, once while the game runs, and taken back with it by an Undo.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const classes = (node) => String(typeof node.attributes.class === "function" ? "" : node.attributes.class);
const byClass = (root, name) => elements(root).filter((node) => classes(node).split(" ").includes(name));
const isHidden = (node) =>
    typeof node.attributes.hidden === "function" ? node.attributes.hidden() : node.attributes.hidden;

const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
const { fetchChanges } = await importRepo("src/ui/services/api.js");

const { gga } = game;
const [CARDIFIERS, SHELL, OMEGA] = [50, 63, 71];
const letters = Array.from({ length: 80 }, (_, index) => String.fromCharCode(0x100 + index));
let accounts = 0;
beforeEach(() => {
    const items = Array.from({ length: 73 }, (_, index) => [`Item_${index}_@_Does_thing_${index}`, "10"]);
    items[CARDIFIERS] = ["6_Star_Cardifiers_@_Gives_cardifiers", "200"];
    items[SHELL] = ["Menagerie_Shell_@_Gives_Shells", "250"];
    items[OMEGA] = ["Omega_Balls_@_Gives_Omega_Balls", "200"];
    gga.CustomLists.h.NinjaInfo[39] = items.flat();
    gga.Number2Letter = letters;
    Object.assign(gga.OptionsListAccount, { 310: 40, 311: "", 602: 3, 625: 7 });
    gga.Menagerie = [[100, 2, 4]];
    gga.GetPlayersUsernames = [`Account_${accounts++}`]; // each test is another account: nothing given yet
});

const owned = () => String(gga.OptionsListAccount[311]);
const counters = () => [gga.OptionsListAccount[602], gga.Menagerie[0][1], gga.OptionsListAccount[625]];
const open = async () => {
    const root = (await importRepo("src/ui/pages/account/event-shop/event-shop.js")).default.component();
    const tileOf = (name) =>
        byClass(root, "press-tile").find((tile) => text(byClass(tile, "press-tile__name")[0]) === name);
    await until(() => tileOf("Omega Balls"), "the items to load");
    // A pressed item shows on the right, and keeps what it shows: pressed once, then found again.
    const details = new Map();
    const shown = () => byClass(root, "eventshop-item").find((row) => !isHidden(row.parentNode));
    const press = async (name) => {
        await tileOf(name).listeners.click({ currentTarget: tileOf(name), preventDefault() {} });
        const row = () => byClass(shown() ?? root, "press-head__name").some((node) => text(node) === name) && shown();
        await until(row, `${name} on the right`);
        return row();
    };
    const detail = (name) => details.get(name) ?? details.set(name, press(name)).get(name);
    const inDetail = async (name, part) => byClass(await detail(name), part)[0];
    const says = async (name) => text(await inDetail(name, "state-switch__words"));
    const noteOf = async (name) => {
        const note = await inDetail(name, "eventshop-note");
        return isHidden(note) ? "" : text(note);
    };
    const button = (name) => elements(root).find((node) => /^button$/i.test(node.nodeName) && text(node) === name);
    const box = async (name) => elements(await detail(name)).find((node) => node.attributes.role === "switch");
    return {
        root,
        tileOf,
        detail,
        noteOf,
        button,
        says,
        isOn: async (name) => (await says(name)) === "Owned",
        flip: async (name, on) => (await box(name)).listeners.change({ target: { checked: on } }),
    };
};
const press = { preventDefault() {}, stopPropagation() {}, currentTarget: null };
const newest = async () => (await fetchChanges()).actions[0];

for (const [name, index, gives, after] of [
    ["6 Star Cardifiers", CARDIFIERS, "cardifiers", [11, 2, 7]],
    ["Menagerie Shell", SHELL, "Shells", [3, 7, 7]],
    ["Omega Balls", OMEGA, "Omega Balls", [3, 2, 17]],
])
    test(`${name}: on gives once, off keeps it and says so, on again gives nothing`, async () => {
        const page = await open();
        assert.equal(byClass(page.root, "account-row__warning").length, 0, "no warning: it gives what it should");
        const circles = byClass(page.root, "press-tile").filter((tile) => byClass(tile, "press-tile__tick").length);
        assert.ok(circles.length, "the others go on and off from their pictures");
        assert.ok(!circles.includes(page.tileOf(name)), "this one only on the right, where what stays is said");
        assert.equal(await page.noteOf(name), "");
        await page.flip(name, true);
        assert.equal(owned(), letters[index]);
        assert.deepEqual(counters(), after);
        assert.equal(gga.OptionsListAccount[310], 40, "no points spent");
        assert.equal(await page.noteOf(name), "");

        await page.flip(name, false);
        assert.equal(owned(), "");
        assert.deepEqual(counters(), after, "what it gave stays");
        assert.equal(await page.noteOf(name), `Already gave its ${gives}.`);
        assert.equal(
            await (await open()).noteOf(name),
            `Already gave its ${gives}.`,
            "a page opened again knows it too"
        );

        await page.flip(name, true);
        assert.equal(owned(), letters[index]);
        assert.deepEqual(counters(), after, "nothing a second time");
    });

test("an ordinary item only gets owned", async () => {
    const page = await open();
    await page.flip("Item 5", true);
    assert.equal(owned(), letters[5]);
    assert.deepEqual(counters(), [3, 2, 7]);
});

test("an Undo takes the item and what it gave back as one, and owning it again gives it again", async () => {
    const page = await open();
    await page.flip("Omega Balls", true);
    await until(async () => (await newest())?.entries.length === 2, "the save in History");
    const { id } = await newest();
    gga.OptionsListAccount[625] = 16; // one was used
    await assert.rejects(undoAction(id), /changed since/);
    assert.equal(owned(), letters[OMEGA], "refused whole: the item isn't taken without its balls");

    gga.OptionsListAccount[625] = 17;
    await undoAction(id);
    assert.equal(owned(), "");
    assert.deepEqual(counters(), [3, 2, 7]);
    const again = await open();
    assert.equal(await again.noteOf("Omega Balls"), "");
    await again.flip("Omega Balls", true);
    assert.deepEqual(counters(), [3, 2, 17]);
});

test("Own all gives all three once, Remove all takes nothing back, one Undo takes back Own all", async () => {
    const page = await open();
    const ownAll = () => page.button("Own all").listeners.click(press);
    await ownAll();
    await until(() => owned().length === 73, "every item owned");
    assert.deepEqual(counters(), [11, 7, 17]);
    await until(async () => (await newest())?.entries.length === 4, "one action in History");
    const { id } = await newest();
    await undoAction(id);
    assert.equal(owned(), "");
    assert.deepEqual(counters(), [3, 2, 7]);

    const later = await open();
    await later.button("Own all").listeners.click(press);
    await until(() => owned().length === 73, "every item owned again");
    later.button("Remove all").listeners.click(press);
    await until(() => byClass(later.root, "tabbed-list__yes")[0], "the tray to ask");
    byClass(later.root, "tabbed-list__yes")[0].listeners.click(press);
    await until(() => owned() === "", "every item removed");
    assert.deepEqual(counters(), [11, 7, 17], "Remove all takes nothing back");
    await until(
        async () => (await later.noteOf("Menagerie Shell")) === "Already gave its Shells.",
        "the rows to say so"
    );
    await later.button("Own all").listeners.click(press);
    await until(() => owned().length === 73, "every item owned once more");
    assert.deepEqual(counters(), [11, 7, 17], "nothing twice");
});

test("a gift the game won't keep leaves the item off, says so, and works on the next try", async () => {
    const page = await open();
    const ola = gga.OptionsListAccount;
    Object.defineProperty(ola, 625, { get: () => 7, set() {}, configurable: true, enumerable: true });
    await page.flip("Omega Balls", true);
    assert.equal(owned(), "");
    assert.equal(await page.says("Omega Balls"), "game kept old value");
    Object.defineProperty(ola, 625, { value: 7, writable: true, configurable: true, enumerable: true });
    await page.flip("Omega Balls", true);
    assert.equal(await page.isOn("Omega Balls"), true);
    assert.deepEqual(counters(), [3, 2, 17]);
});

test("a counter that can't be read keeps only its item off", async () => {
    gga.Menagerie = [];
    const page = await open();
    await page.flip("Menagerie Shell", true);
    assert.equal(owned(), "");
    assert.equal(await page.says("Menagerie Shell"), "Can't read your Shells. Menagerie Shell stays off.");
    await page.button("Own all").listeners.click(press);
    await until(() => owned().length === 72, "the others to be owned");
    await until(
        () => /Can't read your Shells\. Menagerie Shell stays off\./.test(text(page.root)),
        "the tray to say so"
    );
});

test("a counter that moves while the save is on its way gives nothing twice and can be tried again", async (t) => {
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    const page = await open();
    globalThis.fetch = (url, options) => {
        if (String(url).endsWith("/gga/write-many")) gga.OptionsListAccount[625] = 8;
        return realFetch(url, options);
    };
    await page.flip("Omega Balls", true);
    assert.equal(await page.says("Omega Balls"), "Changed meanwhile. Try again.");
    assert.deepEqual([owned(), gga.OptionsListAccount[625]], ["", 8]);
    globalThis.fetch = realFetch;
    await page.flip("Omega Balls", true);
    assert.equal(gga.OptionsListAccount[625], 18);
});

// On #649's review: an Undo was refused ("1 of 3 changed since") once the game had emptied its scratch values.
test("an Undo still works after the player was at character select", async () => {
    const page = await open();
    await page.flip("Omega Balls", true);
    await until(async () => (await newest())?.entries.length === 2, "the save in History");
    gga.DNSM = { h: {} };
    await undoAction((await newest()).id);
    assert.deepEqual([owned(), ...counters()], ["", 3, 2, 7]);
});

test("a switch flipped fast, over and over, gives once", async () => {
    const page = await open();
    const flips = [true, false, true, false, true].map((on) => page.flip("Omega Balls", on));
    await Promise.all(flips);
    await until(() => page.isOn("Omega Balls"), "the last flip to land");
    for (const on of [false, true, false, true]) await page.flip("Omega Balls", on);
    assert.equal(owned(), letters[OMEGA]);
    assert.deepEqual(counters(), [3, 2, 17]);
});

test("a lost answer is a save like any other: owned, in History, and Undo takes it all back", async (t) => {
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    const page = await open();
    globalThis.fetch = async (url, options) => {
        const answer = await realFetch(url, options);
        if (!String(url).endsWith("/gga/write-many")) return answer;
        throw new TypeError("connection lost");
    };
    await page.flip("Omega Balls", true);
    assert.equal(await page.isOn("Omega Balls"), true);
    assert.deepEqual(counters(), [3, 2, 17]);
    const first = (await newest()).id;
    await page.button("Own all").listeners.click(press);
    await until(() => owned().length === 73, "every item owned");
    await until(async () => (await newest()).id !== first, "Own all in History");
    assert.equal((await newest()).entries.length, 3);
    globalThis.fetch = realFetch;
    await undoAction((await newest()).id);
    assert.deepEqual([owned(), ...counters()], [letters[OMEGA], 3, 2, 17]);
    await undoAction(first);
    assert.deepEqual([owned(), ...counters()], ["", 3, 2, 7]);
});

test("an answer lost before the game took the writes says so and gives nothing", async (t) => {
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    const page = await open();
    const before = (await newest())?.id;
    globalThis.fetch = async (url, options) =>
        String(url).endsWith("/gga/write-many")
            ? new Response(JSON.stringify({ error: "The game didn't answer" }), { status: 500 })
            : realFetch(url, options);
    await page.flip("Omega Balls", true);
    assert.match(await page.says("Omega Balls"), /./);
    assert.deepEqual([owned(), ...counters()], ["", 3, 2, 7]);
    assert.equal((await newest())?.id, before, "nothing in History");
    globalThis.fetch = realFetch;
    await page.flip("Omega Balls", true);
    assert.deepEqual(counters(), [3, 2, 17]);
});

test("a changed list: another item in Omega Balls' place gives nothing, Omega Balls gives where it is now", async () => {
    const shop = gga.CustomLists.h.NinjaInfo[39];
    shop[2 * OMEGA] = "Other_Item_@_Does_a_thing";
    shop.push("Omega_Balls_@_Gives_Omega_Balls", "200");
    const page = await open();
    await page.flip("Other Item", true);
    assert.deepEqual(counters(), [3, 2, 7]);
    await page.flip("Omega Balls", true);
    assert.deepEqual(counters(), [3, 2, 17]);
});

test("the shop is its pictures' grid: every item in the game's order, the owned ones clear, the others dim", async () => {
    gga.OptionsListAccount[311] = letters[0];
    const page = await open();
    const tiles = byClass(page.root, "press-tile");
    assert.equal(tiles.length, 73);
    assert.deepEqual(
        tiles.slice(0, 3).map((tile) => text(byClass(tile, "press-tile__name")[0])),
        ["Item 0", "Item 1", "Item 2"]
    );
    const dim = (name) => classes(page.tileOf(name)).split(" ").includes("is-bare");
    assert.deepEqual([dim("Item 0"), dim("Item 1")], [false, true]);
    assert.match(text(page.tileOf("Item 1")), /Not owned/, "said in words for a screen reader");
    await page.flip("Item 1", true);
    await until(() => !dim("Item 1"), "the picture to be clear once owned");
});

test("a pressed item says what it does and its price", async () => {
    const page = await open();
    const row = text(await page.detail("Item 5"));
    assert.match(row, /Does thing 5/);
    assert.match(row, /10 points/);
});

test("a save that failed is said on the item's picture too, and Refresh takes it back", async () => {
    gga.Menagerie = [];
    const page = await open();
    await page.flip("Menagerie Shell", true);
    await until(() => /Not saved/.test(text(page.tileOf("Menagerie Shell"))), "the picture to say so");
    await page.button("Refresh").listeners.click(press);
    await until(() => !/Not saved/.test(text(page.tileOf("Menagerie Shell"))), "Refresh to take it back");
});

test("a save nobody could confirm is never called not saved, on the picture or to a screen reader", async (t) => {
    const page = await open();
    const realFetch = globalThis.fetch;
    const kept = gga.OptionsListAccount[311];
    t.after(() => {
        globalThis.fetch = realFetch;
        gga.OptionsListAccount[311] = kept;
    });
    let gone = false;
    globalThis.fetch = async (url, options) => {
        if (!gone && String(url).includes("/gga/write")) {
            gone = true;
            await realFetch(url, options);
        }
        if (gone) throw new TypeError("Failed to fetch");
        return realFetch(url, options);
    };
    await page.flip("Item 5", /Not owned/.test(text(page.tileOf("Item 5"))));
    const detail = await page.detail("Item 5");
    await until(() => /may have saved/.test(text(detail)), "the reason");
    const reason = "No answer from the game. It may have saved. Refresh.";
    const [status] = byClass(detail, "account-write-feedback");
    assert.equal(text(status), reason, "read out as it stands there");
    assert.match(text(page.tileOf("Item 5")), /May have saved/);
    assert.doesNotMatch(text(page.tileOf("Item 5")) + text(detail), /Not saved/);
});

test("after a Refresh, an undo elsewhere leaves why an item wasn't saved", async () => {
    const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
    gga.Menagerie = [];
    gga.OptionsListAccount[311] = letters[0];
    const page = await open();
    const says = (name) => text(page.tileOf(name));
    gga.OptionsListAccount[311] = "";
    await page.button("Refresh").listeners.click(press);
    await until(() => /Not owned/.test(says("Item 0")), "the Refresh");
    await page.flip("Menagerie Shell", true);
    await until(() => /Not saved/.test(says("Menagerie Shell")), "the save to fail");
    gga.OptionsListAccount[311] = letters[0];
    reloadPlace.val = { view: "", page: "" };
    await until(() => !/Not owned/.test(says("Item 0")), "the page to read the game again");
    assert.match(says("Menagerie Shell"), /Not saved/);
});
