// A page of upgrades (UpgradesPage.js, World 7's): what it says of an upgrade, and what one press for all changes,
// asks first and leaves alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressOne, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const { UpgradesPage, upgradeWords } = await importRepo("src/ui/components/views/account/components/UpgradesPage.js");

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node) => (node?.nodeType === 1 ? [node, ...node.childNodes.flatMap(elements)] : []);
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));
const input = (row) => elements(row).find((node) => node.nodeName.toLowerCase() === "input");
const button = (root, label) =>
    elements(root).find(
        (node) => node.nodeName.toLowerCase() === "button" && text(node).trim() === label && !node.attributes.hidden
    );
const click = (node) => node.listeners.click({ detail: 1, preventDefault() {}, currentTarget: node });
const restOf = (root) => byClass(root, "press-values--all")[0];
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const held = game.gga.Spelunk;
const [LEVELS, OWNED, BESIDE] = [70, 71, 72]; // rows of a save the game leaves empty
const word = (n) => (n === 1 ? "upgrade" : "upgrades");
const upgrade = (i, max, more = {}) => ({
    id: `u${i}`,
    name: `Upgrade ${i}`,
    picture: "",
    fields: [{ path: `Spelunk[${LEVELS}][${i}]`, value: held[LEVELS][i], max }],
    ...more,
});
const open = async (groups, more = {}) => {
    let reads = 0;
    const root = UpgradesPage({
        title: "Test Upgrades",
        description: "For a test.",
        word,
        read: async () => (reads++, groups()),
        ...more,
    });
    await until(() => byClass(root, "press-tile").length, "the pictures");
    return { root, rest: restOf(root), reads: () => reads };
};
const failWrites = (t, unless = () => false) => {
    const real = globalThis.fetch;
    t.after(() => (globalThis.fetch = real));
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("/write") || unless(options)) return real(url, options);
        return new Response(JSON.stringify({ error: "refused" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
        });
    };
};

test("an upgrade says the game's sentence with its number at this level, and only the words where it isn't known", () => {
    const damage = upgradeWords("+{% Damage. Total Bonus:+$%", (level) => 2.5 * level);
    assert.equal(damage.now(4), "+10% Damage");
    assert.doesNotMatch(damage.short, /[{}$]|\d/);
    assert.doesNotMatch(damage.now(4) + damage.more, /Total Bonus/, "a number nobody can work out isn't said");
    assert.equal(upgradeWords("}x Pearl gain", (level) => 25 * level).now(2), "1.5x Pearl gain");
    const linked = upgradeWords("Links all players! Also, }x Divinity EXP!", (level) => 10 * level);
    assert.deepEqual([linked.now(4), linked.more], ["1.4x Divinity EXP!", "Links all players!"]);
    assert.doesNotMatch(upgradeWords("+{% Damage").now(4), /[{}]|\d/, "no number without the game's sum");
    assert.equal(upgradeWords(undefined).now(1), "");
});

test("Max all raises, brings one above its max down to it, and leaves what has no max or stands beside alone", async () => {
    [held[LEVELS], held[BESIDE]] = [[3, 99, 7], [5]];
    const { root, rest } = await open(() => [
        {
            id: "stats",
            small: true,
            things: [
                {
                    id: "tries",
                    name: "Tries",
                    picture: "",
                    fields: [{ path: `Spelunk[${BESIDE}][0]`, value: 5, max: 50 }],
                },
            ],
        },
        { id: "all", label: "Upgrades", things: [upgrade(0, 50), upgrade(1, 20), upgrade(2, null)] },
    ]);
    assert.match(text(rest), /3 upgrades/);
    click(button(rest, "Max all"));
    await until(() => held[LEVELS][0] === 50, "the levels to save");
    await settle();
    assert.deepEqual([held[LEVELS], held[BESIDE]], [[50, 20, 7], [5]]);
    assert.match(text(byClass(root, "press-tile")[1]), /50 \/ 50/);
});

test("Set all asks before it lowers, and its question goes with the group it was asked for", async () => {
    [held[LEVELS], held[OWNED]] = [[30, 5, 1, 1], [4]];
    const { rest, root } = await open(
        () => [
            { id: "a", tab: "a", label: "First", things: [upgrade(0, null), upgrade(1, null)] },
            { id: "b", tab: "a", label: "Second", things: [upgrade(2, null), upgrade(3, null)] },
        ],
        { tabs: [{ id: "a", label: "A" }] }
    );
    const field = input(rest);
    field.value = "10";
    field.listeners.input({ target: field });
    click(button(rest, "Set all"));
    await until(() => /Lower 1 upgrade to/.test(text(rest)), "the question");
    assert.deepEqual(held[LEVELS], [30, 5, 1, 1], "nothing is saved yet");
    const second = byClass(root, "press-choice").find((node) => text(node).includes("Second"));
    click(second);
    await until(() => !/Lower 1 upgrade/.test(text(rest)), "the question to go");
    await settle();
    assert.deepEqual(held[LEVELS], [30, 5, 1, 1]);
});

test("one the game never gives a level is a picture and its words, with no field", async () => {
    held[LEVELS] = [1];
    const { root } = await open(() => [
        {
            id: "all",
            things: [upgrade(0, 5), { id: "joke", name: "Joke", picture: "", words: upgradeWords("Does nothing") }],
        },
    ]);
    const { one, rows } = await pressOne(root, "Joke");
    assert.equal(rows.length, 0);
    assert.match(text(one), /Does nothing/);
    assert.equal(input(one), undefined);
});

test("a thing pressed stays open over a read, and closes once the game has it no more", async () => {
    held[LEVELS] = [1, 2];
    let gone = false;
    const { root } = await open(() => [{ id: "all", things: gone ? [upgrade(0, 5)] : [upgrade(0, 5), upgrade(1, 5)] }]);
    const { rows } = await pressOne(root, "Upgrade 1");
    held[LEVELS][1] = 4;
    const refresh = button(root, "Refresh");
    click(refresh);
    await until(() => input(rows[0]).attributes.value === "4", "the new level in the same field");
    gone = true;
    await until(() => !refresh.attributes.disabled, "the first read");
    click(refresh);
    await until(() => byClass(root, "press-tile").length === 1, "the read");
    await settle();
    assert.equal(byClass(root, "is-open").length, 0);
});

test("Unlock all takes only what is off and allowed, and one that stopped shows what the game holds", async (t) => {
    held[OWNED] = [1, 0, 0];
    const thing = (i, more = {}) => ({
        id: `o${i}`,
        name: `Thing ${i}`,
        picture: "",
        on: { label: "Unlocked", path: `Spelunk[${OWNED}][${i}]`, value: held[OWNED][i] === 1, ...more },
    });
    const { root, rest, reads } = await open(() => [
        {
            id: "all",
            label: "Unlocks",
            flip: { on: "Unlock all", did: "unlocked" },
            things: [thing(0), thing(1), thing(2, { disabled: () => true })],
        },
    ]);
    assert.match(text(rest), /1 unlocked/);
    const real = globalThis.fetch;
    failWrites(t);
    const before = reads();
    click(button(rest, "Unlock all"));
    await until(() => reads() > before, "the page to read again");
    await settle();
    assert.deepEqual(held[OWNED], [1, 0, 0]);
    assert.match(text(rest), /1 unlocked/);
    globalThis.fetch = real;
    await until(() => !button(rest, "Unlock all").attributes.disabled, "the button");
    click(button(rest, "Unlock all"));
    await until(() => held[OWNED][1] === 1, "the unlock");
    await settle();
    assert.deepEqual(held[OWNED], [1, 1, 0]);
    assert.match(text(byClass(root, "press-tile")[2]), /Not Unlocked/);
});

test("a refused level goes back, and says so on its picture until the player's own Refresh", async (t) => {
    held[LEVELS] = [3];
    const { root } = await open(() => [{ id: "all", things: [upgrade(0, 50)] }]);
    const { tile, rows } = await pressOne(root, "Upgrade 0");
    const real = globalThis.fetch;
    failWrites(t);
    const field = input(rows[0]);
    field.value = "9";
    field.listeners.input({ target: field });
    rows[0].listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
    await until(() => /Not saved/.test(text(tile)), "the picture to say it");
    assert.equal(held[LEVELS][0], 3);
    globalThis.fetch = real;
    await until(() => !button(root, "Refresh").attributes.disabled, "the save to end");
    click(button(root, "Refresh"));
    await until(() => !/Not saved/.test(text(tile)), "it to go");
});
