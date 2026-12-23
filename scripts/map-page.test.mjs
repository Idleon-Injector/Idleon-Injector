// Account › Map on the fake game with some of the game's real maps: the places of a world for one character or all, a
// place's card and what it asks, the whole world at once, Undo, and what it says when something doesn't work.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { KILLS, MAPS, addMaps, byMap, map } from "./map-places-fixture.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
const NAMES = Object.keys(KILLS);
const [ME, OTHER] = NAMES;
// The other character never went past the Dwarven Upper Village, so the places after it are locked for it.
const NEVER = { 33: [350], 34: [500], 35: [750], 44: [1000], 45: [1500] };
const killsOf = (name) => byMap((row) => row && [...((name === OTHER && NEVER[row[0]]) || KILLS[name][row[0]])], [0]);
addMaps(fixture.gga);
fixture.computed._customBlock_GetBuffBonuses = { 45: 0 };
fixture.computed._customBlock_Windwalker = { CompassTempest: 0 };
fixture.computed._customBlock_ArcaneType = { TesseractArcanist: 0 };
const { router, game } = await createFakeApi(fixture);
const { requests } = await loadUi(router);
const { gga } = game;
const { behavior } = await importRepo("src/cheats/core/globals.js");
behavior.getValueForScene = () => undefined;
const page = (await importRepo("src/ui/pages/account/map/map.js")).default;
const { openTab } = await importRepo("src/ui/menu/pageRegistry.js").then((m) => ({
    openTab: (tab, pick) => (m.tabRequest.val = { page: "account.map", tab, pick }),
}));

/** The account as it was, so no test leans on the one before it. */
const reset = () =>
    Object.assign(gga, {
        KillsLeft2Advance: killsOf(ME),
        UserInfo: [ME],
        GetPlayersUsernames: [...NAMES],
        PlayerDATABASE: map(
            Object.fromEntries(
                NAMES.map((name) => [
                    name,
                    map({ KillsLeft2Advance: killsOf(name), Lv0: Array(25).fill(1), NPCdialogue: map() }),
                ])
            )
        ),
        Lv0: Array(25).fill(1),
        NPCdialogue: map(),
        CharacterClass: 1,
        NONdummies: Array(70).fill(0),
        CurrentMap: 0,
        SceneEvents_n: "SceneEvents_0",
    });
const listOf = (name) => (name === ME ? gga : gga.PlayerDATABASE.h[name].h).KillsLeft2Advance;

const FAILED = { status: 500, headers: { "content-type": "application/json" } };
const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));
const shows = (work) => Promise.resolve(work).then(() => new Promise((resolve) => setTimeout(resolve)));
const button = (root, name) => elements(root).find((node) => node.nodeName === "button" && text(node) === name);
const press = (node) => shows(node.listeners.click({ preventDefault() {}, currentTarget: node, target: node }));
const dots = (root) => byClass(root, "map-dot");
const dot = (root, id) => dots(root).find((node) => node.attributes["data-place"] === id);
const said = (root, id) => dot(root, id).attributes["aria-label"];
const card = (root) => byClass(root, "map-card")[0];
const line = (root) => text(byClass(card(root), "map-card__line")[0]);
const flip = (root, on) =>
    shows(
        elements(card(root))
            .find((node) => node.attributes.role === "switch")
            .listeners.change({ target: { checked: on } })
    );
const pickWho = async (root, name) => {
    await press(
        byClass(root, "picture-row__item").find((node) => text(byClass(node, "picture-row__name")[0]) === name)
    );
};
const opened = async () => {
    reset();
    openTab("1");
    const root = page.component();
    // The fake DOM has no matches(); only a keyboard's focus answers it.
    Object.getPrototypeOf(Object.getPrototypeOf(root)).matches ??= () => false;
    await until(() => dots(root).length && !byClass(root, "map-dots")[0].attributes.hidden, "World 1's places");
    await pickWho(root, ME);
    return root;
};

test("a world shows its places on its map, each open or locked, for the character in play first", async () => {
    const root = await opened();
    // What no portal opens, and what the game keeps off its map, is left off: 36, 37, 38, 43.
    const ids = MAPS.map(([id]) => id).filter((id) => id < 50 && ![4, 36, 37, 38, 43].includes(id));
    assert.deepEqual(dots(root).map((node) => node.attributes["data-place"]).sort((a, b) => a - b), ids); // prettier-ignore
    assert.equal(said(root, 1), "Spore Meadows, open");
    assert.deepEqual(byClass(root, "is-picked").map((node) => node.attributes["data-id"]), ["1", ME]); // prettier-ignore
    await press(byClass(root, "picture-row__item").find((node) => node.attributes["data-id"] === "6"));
    await until(() => dot(root, 251), "World 6's places");
    assert.equal(dot(root, 1), undefined);
    openTab("2");
    await until(() => dot(root, 51), "World 2, from a search hit");
    assert.equal(card(root), undefined);
    openTab("1", "Jungle Perimeter");
    await until(() => card(root), "a place's card, from a search hit in another world");
    assert.equal(card(root).attributes["aria-label"], "Jungle Perimeter");
    openTab("1", "Spore Meadows");
    await until(() => card(root)?.attributes["aria-label"] === "Spore Meadows", "a place of the world shown already");
    openTab("1", "Blunder Hills");
    await until(() => card(root)?.attributes["aria-label"] === "Blunder Hills", "the town, the game's map 0");
});

test("a place with nothing locked before it opens and locks with its switch, and Undo takes it back", async () => {
    const root = await opened();
    await press(dot(root, 16));
    assert.match(line(root), /^Locking clears [\d,]+ Bored Bean kills in Death Note$/);
    const before = structuredClone(listOf(ME));
    await flip(root, false);
    await until(() => said(root, 16) === "Jungle Perimeter, locked", "the place to lock");
    assert.match(line(root), /^[\d,]+ kills left$/);
    await press(button(root, "Undo"));
    await until(() => said(root, 16) === "Jungle Perimeter, open", "Undo to open it again");
    assert.deepEqual(listOf(ME), before);
});

test("locked places on the way: the card asks, and only the place clicked opens or all up to it", async () => {
    const root = await opened();
    await pickWho(root, OTHER);
    const last = 45;
    await press(dot(root, last));
    await flip(root, true);
    assert.equal(line(root), "7 places on the way are locked");
    assert.equal(said(root, last).endsWith("locked"), true, "nothing opens before the answer");
    // A double click on the switch is no answer.
    await press(button(card(root), "Only this one"));
    assert.equal(said(root, last).endsWith("locked"), true);
    await new Promise((resolve) => setTimeout(resolve, 360));
    const wayButton = button(card(root), "All up to here");
    await shows(wayButton.listeners.pointerenter({}));
    assert.equal(byClass(root, "map-ring").length, 8, "the places it means have the ring");
    await press(button(card(root), "Only this one"));
    await until(() => said(root, last).endsWith("open"), "the Core to open");
    assert.ok(said(root, 44).endsWith("locked"), "the one before it stays locked");
    await flip(root, false);
    await until(() => said(root, last).endsWith("locked"), "the Core to lock");
    await flip(root, true);
    await new Promise((resolve) => setTimeout(resolve, 360));
    await press(button(card(root), "All up to here"));
    await until(() => said(root, 44).endsWith("open") && said(root, last).endsWith("open"), "the way to open");
    assert.deepEqual(listOf(ME), killsOf(ME), "nobody else's portals change");
});

test("for all characters a place says how many have it, and opens for all of them", async () => {
    const root = await opened();
    await pickWho(root, "All characters");
    await press(dot(root, 24));
    assert.match(line(root), /^(Open for \d of 3|Locked for all 3|Locking clears .*)$/);
    await press(button(root, "Open all"));
    await until(() => dots(root).every((node) => node.attributes["aria-label"].endsWith("open")), "World 1 to open");
    for (const name of NAMES) assert.ok(listOf(name)[45][0] <= 0, `${name} has the Core open`);
});

test("Lock all asks first, says what it clears, and forgets the question in another world", async () => {
    const root = await opened();
    const lock = byClass(root, "map-lock")[0];
    await press(lock);
    assert.match(
        lock.attributes["aria-label"],
        new RegExp(`^Click again to lock World 1 for ${ME}\\. .* Death Note kills go too$`)
    );
    assert.equal(said(root, 16), "Jungle Perimeter, open");
    openTab("2");
    await until(() => dot(root, 51), "World 2");
    assert.equal(lock.attributes["data-again"], undefined);
    openTab("1");
    await until(() => dot(root, 16), "World 1");
    await press(lock);
    await press(lock);
    await until(() => said(root, 16) === "Jungle Perimeter, locked", "World 1 to lock");
    assert.equal(said(root, 1), "Spore Meadows, open");
});

test("Lock all's question counts every kill the lock clears, also of places without a dot", async () => {
    const root = await opened();
    const lock = byClass(root, "map-lock")[0];
    await press(lock);
    const asked = lock.attributes["aria-label"].match(/([\d.]+M) Death Note/)[1];
    const { runCheat } = await importRepo("src/cheats/core/registration.js");
    const { message } = await runCheat("map lockall 1");
    const cleared = Number(message.match(/([\d,]+) Death Note kills cleared/)[1].replace(/,/g, ""));
    assert.equal(asked, `${(cleared / 1e6).toFixed(1)}M`);
});

test("a second flip that waited for the first one's save never lands on another character", async (t) => {
    const root = await opened();
    await press(dot(root, 16));
    await flip(root, false);
    await until(() => said(root, 16) === "Jungle Perimeter, locked", "it to lock for the first character");
    const box = elements(card(root)).find((node) => node.attributes.role === "switch");
    const before = structuredClone(listOf(OTHER));
    // The first save waits until the other character is picked.
    const fetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = fetch));
    let letGo;
    const held = new Promise((resolve) => (letGo = resolve));
    globalThis.fetch = async (url, options) => {
        if (String(url).endsWith("/toggle")) await held;
        return fetch(url, options);
    };
    // On and off again before the first save is in, then another character, who has it open.
    const saving = box.listeners.change({ target: { checked: true } });
    void box.listeners.change({ target: { checked: false } });
    await pickWho(root, OTHER);
    letGo();
    await saving;
    await until(() => said(root, 16) === "Jungle Perimeter, open", "the other character's place, still open");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(listOf(OTHER), before);
});

test("a place without a switch says why: always open, with another one, or for want of characters", async () => {
    const root = await opened();
    const noSwitch = () => assert.equal(byClass(card(root), "map-card__do")[0].attributes.hidden, true);
    await press(dot(root, 1));
    assert.equal(line(root), "Always open");
    noSwitch();
    await press(dot(root, 8));
    assert.equal(line(root), "Opens and locks with Rats Nest");
    noSwitch();
    openTab("6");
    await until(() => dot(root, 256), "World 6");
    await press(dot(root, 256));
    assert.equal(line(root), "Needs 2 characters, 1 has it open");
    noSwitch();
    await pickWho(root, "All characters");
    assert.doesNotMatch(line(root), /^Needs/);
});

test("a change that doesn't work is said in the card, and the place stays as the game has it", async (t) => {
    const root = await opened();
    await press(dot(root, 16));
    const fetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = fetch));
    globalThis.fetch = async (url, options) =>
        String(url).endsWith("/toggle")
            ? new Response(JSON.stringify({ error: "The game is busy" }), FAILED)
            : fetch(url, options);
    await flip(root, false);
    await until(() => line(root) === "The game is busy.", "the reason in the card");
    assert.equal(said(root, 16), "Jungle Perimeter, open");
    globalThis.fetch = fetch;
    await flip(root, false);
    await until(() => said(root, 16) === "Jungle Perimeter, locked", "the next try");
    assert.match(line(root), /kills left$/);
});

test("no answer from the game: the page says so and reads again on Try again", async (t) => {
    const root = await opened();
    const fetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = fetch));
    globalThis.fetch = async () => new Response(JSON.stringify({ error: "The game isn't running" }), FAILED);
    openTab("2");
    await until(() => text(root).includes("Couldn't read the map"), "the error");
    globalThis.fetch = fetch;
    requests.length = 0;
    await press(button(root, "Try again"));
    await until(() => dot(root, 51), "World 2 after another try");
    assert.equal(byClass(root, "map-frame")[0].attributes.hidden, false);
});
