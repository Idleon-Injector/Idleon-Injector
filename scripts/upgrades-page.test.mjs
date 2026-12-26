// A page of upgrades (UpgradesPage.js, World 7's): what it says of an upgrade, and what one press for all changes,
// asks first and leaves alone.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { importRepo, loadUi, pressOne, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
Object.getPrototypeOf(globalThis.document.createElement("i")).closest ??= () => null;
const { openedBy, UpgradesPage, upgradeWords } = await importRepo(
    "src/ui/components/views/account/components/UpgradesPage.js"
);

const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");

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
        on: { label: "Unlocked", off: "Locked", path: `Spelunk[${OWNED}][${i}]`, value: held[OWNED][i] === 1, ...more },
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
    assert.match(text(byClass(root, "press-tile")[2]), /Locked/);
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

// Review of #726: what a press started stays with what it was for, whatever is picked or read meanwhile.
const type = (row, value) => {
    const field = input(row);
    field.value = String(value);
    field.listeners.input({ target: field });
};
const enter = (row) => row.listeners.keydown({ key: "Enter", target: input(row), preventDefault() {} });
const choice = (root, label) => byClass(root, "press-choice").find((node) => text(node).includes(label));
const tileOf = (root, name) => byClass(root, "press-tile").find((node) => text(node).includes(name));
const refreshed = async (root, isIn) => {
    const refresh = button(root, "Refresh");
    await until(() => !refresh.attributes.disabled, "Refresh to be free");
    click(refresh);
    await until(isIn, "the new read");
    await settle();
};
const holdWrites = (t) => {
    const real = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    t.after(() => (globalThis.fetch = real));
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write")) await gate;
        return real(url, options);
    };
    return () => {
        globalThis.fetch = real;
        release();
    };
};

test("every number of a text is the same bonus, as in the game, and no mark is left where it isn't known", () => {
    const both = "Regenerate Stamina +{%_faster, and get +{ Max Stamina. @ The rate is $/hr";
    assert.equal(
        upgradeWords(both, (level) => 5 * level).now(2),
        "Regenerate Stamina +10% faster, and get +10 Max Stamina"
    );
    const also = upgradeWords("}x higher bonuses! Also, -{% Travel Time", (level) => 50 * level);
    assert.deepEqual([also.now(1), also.also(1)], ["1.5x higher bonuses!", "Also, -50% Travel Time"]);
    for (const raw of [
        both,
        "The Gallery gives +{% higher bonuses, @ and has +} more slots",
        "}x a! Also, -{% Travel Time",
    ]) {
        const words = upgradeWords(raw);
        assert.doesNotMatch([words.now(3), words.short, words.also(3)].join(" | "), /[{}$]/, raw);
    }
});

test("Unlock all is for the group it was pressed on, also when another one is picked while it waits for its turn", async (t) => {
    held[OWNED] = [0, 0, 0];
    const asked = [];
    const thing = (i) => ({
        id: `o${i}`,
        name: `Thing ${i}`,
        picture: "",
        on: { label: "Unlocked", off: "Locked", path: `Spelunk[${OWNED}][${i}]`, value: held[OWNED][i] === 1 },
    });
    const { root, rest } = await open(() => [
        {
            id: "a",
            label: "First",
            flip: {
                on: "Unlock all",
                did: "unlocked",
                write: async (things) => void asked.push(things.map(({ id }) => id)),
            },
            things: [thing(0), thing(1)],
        },
        { id: "b", label: "Second", flip: { on: "Unlock all", did: "unlocked" }, things: [thing(2)] },
    ]);
    const { switches } = await pressOne(root, "Thing 0");
    const release = holdWrites(t);
    switches.Unlocked.box.listeners.change({ target: { checked: true } });
    await settle();
    click(button(rest, "Unlock all"));
    click(choice(root, "Second"));
    await settle();
    release();
    await until(() => asked.length, "the unlock");
    assert.deepEqual(asked, [["o1"]], "the first is on by now, and the second group wasn't asked for");
});

test("Max all takes back Not saved where it saved, not on the group picked meanwhile", async (t) => {
    held[LEVELS] = [3, 4];
    const { root, rest } = await open(() => [
        { id: "a", label: "First", things: [upgrade(0, 50)] },
        { id: "b", label: "Second", things: [upgrade(1, 50)] },
    ]);
    const real = globalThis.fetch;
    failWrites(t);
    for (const name of ["Upgrade 0", "Upgrade 1"]) {
        const { rows, tile } = await pressOne(root, name);
        type(rows[0], 9);
        enter(rows[0]);
        await until(() => /Not saved/.test(text(tile)), `${name} to fail`);
    }
    globalThis.fetch = real;
    const release = holdWrites(t);
    click(button(rest, "Max all"));
    click(choice(root, "Second"));
    await settle();
    release();
    await until(() => held[LEVELS][0] === 50, "the save");
    await settle();
    assert.doesNotMatch(text(tileOf(root, "Upgrade 0")), /Not saved/);
    assert.match(text(tileOf(root, "Upgrade 1")), /Not saved/);
    assert.equal(held[LEVELS][1], 4);
});

test("Set all's question calls a number a level only where it is one", async () => {
    held[LEVELS] = [7, 9];
    const amount = (i) => ({ ...upgrade(i, null), fields: [{ ...upgrade(i, null).fields[0], label: "Amount" }] });
    const { rest } = await open(() => [{ id: "a", things: [amount(0), amount(1)] }]);
    const field = input(rest);
    field.value = "1";
    field.listeners.input({ target: field });
    click(button(rest, "Set all"));
    await until(
        () => /Lower 2 upgrades to 1\?/.test(text(rest)),
        () => `the question (${text(rest)})`
    );
});

test("a Set all question goes with a Refresh: its levels may be others by then", async () => {
    held[LEVELS] = [30, 5];
    const { root, rest } = await open(() => [{ id: "a", things: [upgrade(0, null), upgrade(1, null)] }]);
    type(rest, 10);
    click(button(rest, "Set all"));
    await until(() => /Lower 1 upgrade to/.test(text(rest)), "the question");
    held[LEVELS][1] = 6;
    await refreshed(root, () => /Lv 6/.test(text(tileOf(root, "Upgrade 1"))));
    assert.doesNotMatch(text(rest), /Lower 1 upgrade/);
    assert.deepEqual(held[LEVELS], [30, 6]);
});

test("the thing a page opens by itself is only opened on its own tab, and stays closed once closed", async () => {
    held[LEVELS] = [1, 2];
    let more = false;
    const { root } = await open(
        () => [
            { id: "a", tab: "a", sets: [], things: [upgrade(0, 5), ...(more ? [upgrade(2, 5)] : [])] },
            { id: "b", tab: "b", things: [upgrade(1, 5)] },
        ],
        { tabs: ["a", "b"].map((id) => ({ id, label: id.toUpperCase() })), opens: "u0" }
    );
    const isOpen = (name) => /is-open/.test(String(tileOf(root, name).attributes.class));
    const tab = (label) => elements(root).find((node) => node.attributes.role === "tab" && text(node).trim() === label);
    assert.ok(isOpen("Upgrade 0"));
    click(tab("B"));
    await settle();
    assert.ok(!isOpen("Upgrade 0"), "another tab closes it");
    more = true;
    held[LEVELS][2] = 1;
    await refreshed(root, () => tileOf(root, "Upgrade 2"));
    assert.ok(!isOpen("Upgrade 0"), "a read on another tab leaves it closed");
    click(tab("A"));
    await settle();
    assert.ok(isOpen("Upgrade 0"), "nothing else would stand on the right there");
    click(tileOf(root, "Upgrade 0"));
    await settle();
    more = false;
    await refreshed(root, () => !tileOf(root, "Upgrade 2"));
    assert.ok(!isOpen("Upgrade 0"), "the player closed it");
});

test("a thing's own switch that fails says so on its picture until the player's Refresh", async () => {
    held[LEVELS] = [3];
    const own = {
        label: "Doubled",
        checked: () => false,
        onFlip: async () => ({ ok: false, error: new Error("No doubler left.") }),
    };
    const { root } = await open(() => [{ id: "a", things: [upgrade(0, 50, { switches: [own] })] }]);
    const { tile, one, switches } = await pressOne(root, "Upgrade 0");
    const { box } = switches.Doubled;
    box.listeners.change({ target: { checked: true } });
    await until(() => /No doubler left/.test(text(one)), "the reason");
    assert.match(text(tile), /Not saved/);
    held[LEVELS][0] = 4;
    await refreshed(root, () => /4 \/ 50/.test(text(tile)));
    assert.doesNotMatch(text(tile) + text(one), /Not saved|No doubler left/);
});

test("a read with another bonus or another place for a switch makes the page's things again", async () => {
    [held[LEVELS], held[OWNED]] = [[5], [0, 0, 0]];
    let second = false;
    const { root } = await open(() => [
        {
            id: "a",
            things: [
                upgrade(0, 50, {
                    words: upgradeWords("+{% damage", (level) => (second ? 10 : 2) * level),
                    on: {
                        label: "Unlocked",
                        off: "Locked",
                        path: `Spelunk[${OWNED}][${second ? 2 : 1}]`,
                        value: false,
                    },
                }),
            ],
        },
    ]);
    assert.match(text((await pressOne(root, "Upgrade 0")).one), /\+10% damage/);
    second = true;
    held[LEVELS][0] = 6;
    await refreshed(root, () => /6 \/ 50/.test(text(byClass(root, "press-tile")[0])));
    const { one, switches } = await pressOne(root, "Upgrade 0");
    assert.match(text(one), /\+60% damage/);
    const { box } = switches.Unlocked;
    box.listeners.change({ target: { checked: true } });
    await until(() => held[OWNED][2] === 1, "the switch to save at its new place");
    assert.equal(held[OWNED][1], 0);
});

const yesOf = (rest) => byClass(rest, "tabbed-list__yes")[0];

test("Reset all takes the numbers to 0 once answered, and not one that rose after it asked", async () => {
    held[LEVELS] = [3, 0, 7];
    const { rest } = await open(() => [
        {
            id: "all",
            reset: { label: "Reset all", verb: "Reset", to: "to 0" },
            things: [upgrade(0, 50), upgrade(1, 20), upgrade(2, 9)],
        },
    ]);
    click(button(rest, "Reset all"));
    await until(() => /Reset 2 upgrades to 0\?/.test(text(rest)), "the question");
    assert.deepEqual(held[LEVELS], [3, 0, 7], "nothing is saved yet");
    held[LEVELS][1] = 5;
    click(yesOf(rest));
    await until(() => held[LEVELS][0] === 0, "the reset");
    await settle();
    assert.deepEqual(held[LEVELS], [0, 5, 0]);
});

test("Lock all turns off what is on, asking first, through the page's own write", async () => {
    held[LEVELS] = [1, 0, 1];
    const wrote = [];
    const lock = (i) => ({
        id: `u${i}`,
        name: `Upgrade ${i}`,
        picture: "",
        on: { label: "Unlocked", off: "Locked", path: `Spelunk[${LEVELS}][${i}]`, value: held[LEVELS][i] === 1 },
    });
    const { rest, root } = await open(() => [
        {
            id: "all",
            things: [lock(0), lock(1), lock(2)],
            flip: {
                on: "Unlock all",
                did: "unlocked",
                off: { label: "Lock all", verb: "Lock" },
                write: async (things, on) => {
                    wrote.push([things.map(({ id }) => id), on]);
                    return things.slice(0, 1);
                },
            },
        },
    ]);
    assert.match(text(rest), /2 unlocked/);
    click(button(rest, "Lock all"));
    await until(() => /Lock 2 upgrades\?/.test(text(rest)), "the question");
    assert.equal(wrote.length, 0);
    click(yesOf(rest));
    await until(() => wrote.length === 1 && /1 unlocked/.test(text(rest)), "the locks");
    assert.deepEqual(wrote, [[["u0", "u2"], false]]);
    assert.match(text(byClass(root, "press-tile")[0]), /Locked/, "only what the write took shows it");
});

test("a pick in a number's place saves its step, the same for all asks where it lowers, and its clean-up runs", async () => {
    held[LEVELS] = [2, 0];
    const steps = [
        { value: 0, label: "None" },
        { value: 1, label: "One" },
        { value: 2, label: "Two" },
    ];
    let cleaned = 0;
    const star = (i) => ({
        id: `u${i}`,
        name: `Upgrade ${i}`,
        picture: "",
        fields: [{ key: "stars", label: "Stars", path: `Spelunk[${LEVELS}][${i}]`, value: held[LEVELS][i], steps }],
    });
    const { rest, root } = await open(() => [
        {
            id: "all",
            sets: [{ field: "stars", label: "Stars", after: async () => cleaned++, behind: () => false }],
            things: [star(0), star(1)],
        },
    ]);
    const radio = (node, label) =>
        elements(node).find(
            (each) => /radio|button/.test(each.attributes.role ?? each.nodeName) && text(each).trim() === label
        );
    click(radio(rest, "One"));
    await until(() => /Lower 1 upgrade/.test(text(rest)), "the question about the one that goes down");
    assert.deepEqual(held[LEVELS], [2, 0]);
    click(yesOf(rest));
    await until(() => held[LEVELS].every((n) => n === 1) && cleaned === 1, "both at the step, cleaned up once");

    const { one } = await pressOne(root, "Upgrade 1");
    click(radio(one, "Two"));
    await until(() => held[LEVELS][1] === 2, "its own pick");
    assert.equal(held[LEVELS][0], 1);
});

test("a field keeps to its own lowest number and to a max that follows another field", async () => {
    [held[LEVELS], held[OWNED]] = [[-1], [1]];
    const { root, rest } = await open(() => [
        {
            id: "all",
            sets: [{ field: "amount", label: "Amount" }],
            things: [
                {
                    id: "one",
                    name: "Coin",
                    picture: "",
                    fields: [
                        {
                            key: "amount",
                            label: "Amount",
                            path: `Spelunk[${LEVELS}][0]`,
                            value: held[LEVELS][0],
                            min: -1,
                            max: () => 10 * Number(held[OWNED][0]),
                        },
                        { key: "rarity", label: "Rarity", path: `Spelunk[${OWNED}][0]`, value: 1, max: 6 },
                    ],
                },
            ],
        },
    ]);
    held[OWNED][0] = 3;
    click(button(rest, "Max all"));
    await until(() => held[LEVELS][0] === 30, "the max of now, not of the read");
    const { one } = await pressOne(root, "Coin");
    const row = elements(one).find((node) => node.attributes["data-change-label"] === "Coin · Amount");
    const field = input(row);
    field.value = "-1";
    field.listeners.input({ target: field });
    row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
    await until(() => held[LEVELS][0] === -1, "its lowest number");
});

test("a page's own nodes stand under a thing's fields, and a picture may follow what the page holds", async () => {
    held[LEVELS] = [1];
    const { root } = await open(() => [
        {
            id: "all",
            picture: "",
            words: true,
            things: [
                upgrade(0, 5, { picture: () => "", looks: [], more: () => globalThis.document.createElement("hr") }),
            ],
        },
    ]);
    assert.equal(byClass(root, "press-grid--words").length, 1);
    const { one } = await pressOne(root, "Upgrade 0");
    assert.ok(elements(one).some((node) => node.nodeName.toLowerCase() === "hr"));
    assert.ok(input(one), "with its level");
});

test("a tab's \"All\" is its first pick and changes every group of that tab, no other tab's", async () => {
    held[LEVELS] = [1, 2, 3];
    const { root, rest } = await open(
        () => [
            { id: "a", tab: "one", label: "First", things: [upgrade(0, 10)] },
            { id: "b", tab: "one", label: "Second", things: [upgrade(1, 20)] },
            { id: "c", tab: "two", label: "Third", things: [upgrade(2, 30)] },
        ],
        {
            title: "Test Tabs", // the tab a page was left on is kept by its title
            tabs: [
                { id: "one", label: "One", all: "All" },
                { id: "two", label: "Two", all: "All" },
            ],
        }
    );
    const picks = () => byClass(root, "press-choice").map((node) => text(node).trim());
    await until(
        () => picks().join() === "All,First,Second",
        () => `the picks (${picks()})`
    );
    assert.match(text(rest), /2 upgrades/);
    click(button(rest, "Max all"));
    await until(() => held[LEVELS][1] === 20, "both groups");
    await settle();
    assert.deepEqual(held[LEVELS], [10, 20, 3]);
    elements(root)
        .find((node) => node.attributes.role === "tab" && text(node) === "Two")
        .listeners.click({});
    await until(() => !picks().length, "a tab of one group has nothing to pick");
    assert.match(text(rest), /All 1 upgrade/);
});

test("a tab that is a page of its own loads with the page, and Refresh reads it again", async () => {
    held[LEVELS] = [1];
    let loads = 0;
    const content = globalThis.document.createElement("hr");
    const { root } = await open(() => [{ id: "a", tab: "things", things: [upgrade(0, 10)] }], {
        title: "Test Part",
        tabs: [
            { id: "own", label: "Own", part: { content, load: async () => loads++ } },
            { id: "things", label: "Things" },
        ],
    });
    assert.ok(elements(root).includes(content));
    assert.equal(loads, 1);
    const refresh = button(root, "Refresh");
    await until(() => !refresh.attributes.disabled, "the first read");
    click(refresh);
    await until(() => loads === 2, "its second read");
    assert.equal(byClass(root, "press-tile").length, 1, "the other tab's things are there");
});

test("a tab of its own that can't be read says so there, and the other tabs work on", async () => {
    held[LEVELS] = [1];
    let broken = true;
    const content = globalThis.document.createElement("hr");
    const load = async () => {
        if (broken) throw new Error("The field is gone");
    };
    let all = null; // what its rest is made with
    const rest = (opts) => {
        all = opts;
        return Object.assign(globalThis.document.createElement("hr"), { drop() {}, clear() {} });
    };
    const { root } = await open(() => [{ id: "a", tab: "things", things: [upgrade(0, 10)] }], {
        title: "Test Broken Part",
        tabs: [
            { id: "own", label: "Own", part: { content, load, rest } },
            { id: "things", label: "Things" },
        ],
    });
    const refresh = button(root, "Refresh");
    const read = () => until(() => !refresh.attributes.disabled, "the read");
    await read();
    assert.match(text(root), /Couldn't read OwnThe field is gone/);
    assert.equal(content.hidden, true);
    assert.equal(all.hidden(), true, "what changes all of it goes too");
    elements(root)
        .find((node) => node.attributes.role === "tab" && text(node) === "Things")
        .listeners.click({});
    const things = byClass(root, "press-values--all")[0];
    await until(() => button(things, "Max all") && !button(things, "Max all").attributes.disabled, "Max all to be on");
    click(button(things, "Max all"));
    await until(() => held[LEVELS][0] === 10, "the other tab to save");
    await read();

    broken = false;
    click(refresh);
    await until(() => !/Couldn't read Own/.test(text(root)), "the next read to clear it");
    assert.equal(content.hidden, false);
    assert.equal(all.hidden(), true, "another tab is open");
    elements(root)
        .find((node) => node.attributes.role === "tab" && text(node) === "Own")
        .listeners.click({});
    assert.equal(all.hidden(), false);
});

// Three doors that open as Spelunk[72][0] goes up: at 1, 5 and 9.
const doors = async () => {
    held[BESIDE] = [0];
    const path = `Spelunk[${BESIDE}][0]`;
    return open(null, {
        read: async (ctx) => {
            const opened = openedBy(ctx, { id: "count", path, needOf: ({ need }) => need });
            return [
                {
                    id: "stats",
                    small: true,
                    things: [{ id: "count", name: "Count", picture: "", fields: [{ path, value: held[BESIDE][0] }] }],
                },
                {
                    id: "doors",
                    label: "Doors",
                    flip: {
                        on: "Unlock all",
                        did: "unlocked",
                        off: { label: "Lock all", verb: "Lock" },
                        ...opened.flip,
                    },
                    things: [1, 5, 9].map((need) => ({
                        id: `door${need}`,
                        name: `Door ${need}`,
                        picture: "",
                        need,
                        on: opened.on(need),
                    })),
                },
            ];
        },
    });
};
const openDoors = (root) =>
    byClass(root, "press-tile")
        .slice(1)
        .filter((node) => !String(node.attributes.class).includes("is-bare")).length;

test("things that open as a number goes up: a switch moves the number, and the count's own tile follows", async () => {
    const { root } = await doors();
    const turn = async (name, on) =>
        (await pressOne(root, name)).switches.Unlocked.box.listeners.change({ target: { checked: on } });
    assert.equal(openDoors(root), 0);
    await turn("Door 5", true);
    await until(() => openDoors(root) === 2, "the one before it to open too");
    assert.equal(held[BESIDE][0], 5);
    assert.match(text(tileOf(root, "Count")), /5/);
    await turn("Door 1", false);
    await until(() => openDoors(root) === 0, "the one after it to close too");
    assert.equal(held[BESIDE][0], 0);
});

test("Unlock all goes up to the last one's need, and Lock all asks before it goes under the first one's", async () => {
    const { root, rest } = await doors();
    click(button(rest, "Unlock all"));
    await until(() => openDoors(root) === 3, "all to open");
    assert.equal(held[BESIDE][0], 9);
    click(button(rest, "Lock all"));
    await until(() => /Lock 3 upgrades\?/.test(text(rest)), "the question");
    assert.equal(held[BESIDE][0], 9, "nothing written yet");
    click(yesOf(rest));
    await until(() => openDoors(root) === 0, "all to close");
    assert.equal(held[BESIDE][0], 0);
});

const turnDoor = async (root, name, on) =>
    (await pressOne(root, name)).switches.Unlocked.box.listeners.change({ target: { checked: on } });

test("two doors turned one right after the other never undo each other", async () => {
    const { root } = await doors();
    await turnDoor(root, "Door 9", true);
    await turnDoor(root, "Door 5", true);
    await settle();
    await until(() => openDoors(root) === 3, "all three to open");
    assert.equal(held[BESIDE][0], 9);
    await turnDoor(root, "Door 1", false);
    await turnDoor(root, "Door 9", false);
    await settle();
    await until(() => openDoors(root) === 0, "all three to close");
    assert.equal(held[BESIDE][0], 0);
});

test("a door turned on, or all of them, never lowers a number the game raised meanwhile", async () => {
    const { root, rest } = await doors();
    held[BESIDE][0] = 60;
    await turnDoor(root, "Door 5", true);
    await until(() => openDoors(root) === 3, "what the game holds to show");
    assert.equal(held[BESIDE][0], 60);
    await turnDoor(root, "Door 5", false);
    await until(() => openDoors(root) === 1, "it and the one after it to close");
    held[BESIDE][0] = 60;
    click(button(rest, "Unlock all"));
    await until(() => openDoors(root) === 3, "all to open");
    assert.equal(held[BESIDE][0], 60);
});

test("Lock all counts the later ones that go too, also when a search shows only the first", async (t) => {
    t.after(() => (searchHits.val = null));
    const { root, rest } = await doors();
    held[BESIDE][0] = 9;
    await turnDoor(root, "Door 9", true);
    await until(() => openDoors(root) === 3, "all three open");
    searchHits.val = new Set([tileOf(root, "Door 5")]);
    await settle();
    click(button(rest, "Lock all"));
    await until(() => /Lock 2 upgrades\?/.test(text(rest)), "the question with both");
    click(yesOf(rest));
    await until(() => openDoors(root) === 1, "the two to close");
    assert.equal(held[BESIDE][0], 4);
});

test("a least number that changes is asked for again, and a line that says the state says it once", async () => {
    [held[LEVELS], held[OWNED]] = [[7], [1]];
    let least = 5;
    const { root } = await open(() => [
        {
            id: "all",
            things: [
                upgrade(0, 10, { fields: [{ path: `Spelunk[${LEVELS}][0]`, value: 7, max: 10, min: () => least }] }),
                {
                    id: "kid",
                    name: "Kid",
                    picture: "",
                    note: (on) => (on ? "Unlocked" : "Locked"),
                    on: { label: "Unlocked", off: "Locked", path: `Spelunk[${OWNED}][0]`, value: true },
                },
            ],
        },
    ]);
    assert.equal(text(tileOf(root, "Kid")).match(/Unlocked/g).length, 1);
    const { rows } = await pressOne(root, "Upgrade 0");
    least = 6;
    type(rows[0], "5");
    enter(rows[0]);
    await settle();
    assert.equal(held[LEVELS][0], 7);
    assert.match(text(rows[0]), /min 6/);
});

test("a field with a least number refuses less", async () => {
    held[LEVELS] = [7];
    const least = () => 5;
    const { root } = await open(() => [
        {
            id: "all",
            label: "Upgrades",
            things: [upgrade(0, 10, { fields: [{ path: `Spelunk[${LEVELS}][0]`, value: 7, max: 10, min: least }] })],
        },
    ]);
    const { rows } = await pressOne(root, "Upgrade 0");
    type(rows[0], "3");
    enter(rows[0]);
    await settle();
    assert.equal(held[LEVELS][0], 7);
    assert.match(text(rows[0]), /min 5/);
});

test("a pick with its own picture has it asked for with the first ones, however far down its group stands", async (t) => {
    const helper = game.page.getGamePictures;
    t.after(() => (game.page.getGamePictures = helper));
    const asked = [];
    game.page.getGamePictures = (kind, names) => (asked.push(...names.map((name) => `${kind}:${name}`)), null);
    held[LEVELS] = [1, 2];
    const field = (i) => ({ key: `f${i}`, label: `F${i}`, path: `Spelunk[${LEVELS}][${i}]`, value: 1 });
    await open(() => [
        {
            id: "all",
            sets: [
                { field: "f0", label: "F0", picture: "spice:7" },
                { field: "f1", label: "F1", picture: "spice:8" },
            ],
            things: [upgrade(0, null, { fields: [field(0), field(1)] })],
        },
    ]);
    assert.deepEqual(asked.filter((name) => /^spice:/.test(name)).sort(), ["spice:7", "spice:8"]);
});

const at = (i) => `Spelunk[${LEVELS}][${i}]`;
const NONE_ONE = [
    { value: -1, label: "None" },
    { value: 1, label: "Loot" },
];
const starsOf = (root, label) =>
    elements(root).find(
        (each) => /radio|button/.test(each.attributes.role ?? each.nodeName) && text(each).trim() === label
    );

test("a number under 0 can be typed for all where they go that low", async () => {
    held[LEVELS] = [5, 7];
    const low = (i) => upgrade(i, null, { fields: [{ path: at(i), value: held[LEVELS][i], min: -1 }] });
    const { rest } = await open(() => [{ id: "all", things: [low(0), low(1)] }]);
    type(rest, "-1");
    click(button(rest, "Set all"));
    await until(() => /Lower 2 upgrades to level -1\?/.test(text(rest)), "the question");
    click(yesOf(rest));
    await until(() => held[LEVELS].every((n) => n === -1), "both at -1");
});

test("a max that is Infinity for now is none: Max all leaves that one alone", async () => {
    held[LEVELS] = [3, 4];
    const { root, rest } = await open(() => [{ id: "all", things: [upgrade(0, () => Infinity), upgrade(1, 10)] }]);
    assert.doesNotMatch(text(tileOf(root, "Upgrade 0")), /∞/);
    click(button(rest, "Max all"));
    await until(() => held[LEVELS][1] === 10, "the one with a max");
    await settle();
    assert.equal(held[LEVELS][0], 3);
});

test("a max that follows a field listed after it counts from the first read, and where there was none", async () => {
    held[LEVELS] = [3, 2];
    const { root } = await open(null, {
        read: async ({ held: now }) => [
            {
                id: "all",
                things: [
                    upgrade(0, null, {
                        fields: [
                            {
                                key: "amount",
                                label: "Amount",
                                path: at(0),
                                value: held[LEVELS][0],
                                max: () => (now("u0", "rarity") ? 10 * now("u0", "rarity") : null),
                            },
                            { key: "rarity", label: "Rarity", path: at(1), value: held[LEVELS][1] },
                        ],
                    }),
                ],
            },
        ],
    });
    assert.match(text(tileOf(root, "Upgrade 0")), /3 \/ 20/);
    const { rows } = await pressOne(root, "Upgrade 0");
    type(rows[0], "999");
    enter(rows[0]);
    await settle();
    assert.equal(held[LEVELS][0], 3);
    assert.match(text(rows[0]), /max 20/);
});

test("Lock all counts only the switches it may turn, and is off when none is left", async () => {
    held[LEVELS] = [1, 1, 1];
    const lock = (i) => ({
        id: `u${i}`,
        name: `Upgrade ${i}`,
        picture: "",
        on: { label: "Unlocked", off: "Locked", path: at(i), value: true, disabled: () => i > 0 },
    });
    const { rest } = await open(() => [
        {
            id: "all",
            flip: { on: "Unlock all", did: "unlocked", off: { label: "Lock all", verb: "Lock" } },
            things: [lock(0), lock(1), lock(2)],
        },
    ]);
    click(button(rest, "Lock all"));
    await until(() => /Lock 1 upgrade\?/.test(text(rest)), "the question");
    click(yesOf(rest));
    await until(() => held[LEVELS][0] === 0, "the lock");
    await until(() => button(rest, "Lock all").attributes.disabled, "nothing left to lock");
});

test("two quick picks save one after the other, and the game ends on the last", async (t) => {
    held[LEVELS] = [0];
    const steps = [0, 1, 2].map((value) => ({ value, label: ["None", "One", "Two"][value] }));
    const { root } = await open(() => [
        { id: "all", things: [upgrade(0, null, { fields: [{ label: "Stars", path: at(0), value: 0, steps }] })] },
    ]);
    const { one } = await pressOne(root, "Upgrade 0");
    const real = globalThis.fetch;
    t.after(() => (globalThis.fetch = real));
    let [running, most, first] = [0, 0, true];
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("/write")) return real(url, options);
        most = Math.max(most, ++running);
        if (first) await new Promise((resolve) => ((first = false), setTimeout(resolve, 60)));
        return real(url, options).finally(() => running--);
    };
    click(starsOf(one, "One"));
    click(starsOf(one, "Two"));
    await until(() => held[LEVELS][0] === 2, "the last pick");
    await new Promise((resolve) => setTimeout(resolve, 90));
    assert.deepEqual([held[LEVELS][0], most], [2, 1]);
});

test("Reset all goes to the least a number can be, and leaves picks alone, as a number for all does", async () => {
    held[LEVELS] = [5, 1, 1, 4];
    const both = (i, more) => ({
        id: `u${i}`,
        name: `Upgrade ${i}`,
        picture: "",
        fields: [
            { key: "n", label: "Level", path: at(i), value: held[LEVELS][i], min: 1 },
            ...(more ? [{ key: "p", label: "Pick", path: at(2), value: 1, steps: NONE_ONE }] : []),
        ],
    });
    const { rest } = await open(() => [
        {
            id: "all",
            sets: [{ field: "*", label: "All" }],
            reset: { label: "Reset all", verb: "Reset" },
            things: [both(0, true), both(1), both(3)],
        },
    ]);
    click(button(rest, "Reset all"));
    await until(() => /Reset 2 upgrades\?/.test(text(rest)), "the question, without the one at its least");
    click(yesOf(rest));
    await until(() => held[LEVELS][0] === 1 && held[LEVELS][3] === 1, "both at 1");
    assert.deepEqual(held[LEVELS], [1, 1, 1, 1]);
    type(rest, "50");
    click(button(rest, "Set all"));
    await until(() => held[LEVELS][0] === 50, "the number for all");
    await settle();
    assert.deepEqual(held[LEVELS], [50, 50, 1, 50]);
});

test("a pick without a key has its All to, asks with its set's word, and its tile says the step", async () => {
    held[LEVELS] = [1, -1];
    const pick = (i) =>
        upgrade(i, null, { fields: [{ label: "Bonus", path: at(i), value: held[LEVELS][i], steps: NONE_ONE }] });
    const { root, rest } = await open(() => [{ id: "all", things: [pick(0), pick(1)] }]);
    assert.match(text(tileOf(root, "Upgrade 0")), /Loot/);
    assert.match(text(tileOf(root, "Upgrade 1")), /None/);
    assert.match(String(tileOf(root, "Upgrade 1").attributes.class), /is-bare/);
    click(starsOf(rest, "None"));
    await until(() => /Lower 1 upgrade to None\?/.test(text(rest)), "the question");

    const named = await open(() => [
        { id: "all", sets: [{ field: null, label: "Bonus", word: () => "colour" }], things: [pick(0), pick(1)] },
    ]);
    click(starsOf(named.rest, "None"));
    await until(() => /Lower 1 colour to None\?/.test(text(named.rest)), "the set's own word");
});

test("a picture that follows a level is asked for at the level read, before the tiles show", async (t) => {
    const helper = game.page.getGamePictures;
    t.after(() => (game.page.getGamePictures = helper));
    const asked = [];
    game.page.getGamePictures = (kind, names) => (asked.push(...names.map((name) => `${kind}:${name}`)), null);
    held[LEVELS] = [5];
    await open(null, {
        read: async ({ held: now }) => [
            { id: "all", things: [upgrade(0, 9, { picture: () => `spice:${now("u0", at(0))}`, looks: [] })] },
        ],
    });
    assert.deepEqual([asked.includes("spice:5"), asked.includes("spice:0")], [true, false]);
});

test("steps that change with a read are made again", async () => {
    held[LEVELS] = [1];
    let steps = [...NONE_ONE];
    const { root, rest } = await open(() => [
        { id: "all", things: [upgrade(0, null, { fields: [{ label: "Bonus", path: at(0), value: 1, steps }] })] },
    ]);
    assert.equal(starsOf(rest, "More"), undefined);
    steps = [...steps, { value: 2, label: "More" }];
    click(button(root, "Refresh"));
    await until(() => starsOf(rest, "More"), "the new step");
});

test("on a page of names a screen reader still hears the level", async () => {
    const css = await readFile(new URL("../src/ui/styles/upgrades-page.css", import.meta.url), "utf8");
    const rules = css.match(/[^{}]*press-grid--words[^{}]*press-tile__note[^{}]*\{[^}]*\}/g) ?? [];
    assert.ok(rules.length);
    for (const rule of rules) assert.doesNotMatch(rule, /display:\s*none/);
});

test("a number whose save failed takes what a switch saved after it, and its Not saved goes", async (t) => {
    const { root, rest } = await doors();
    const count = await pressOne(root, "Count");
    const field = count.rows?.[0] ?? count.one;
    const real = globalThis.fetch;
    failWrites(t);
    type(field, "3");
    enter(field);
    await until(() => /Not saved/.test(text(tileOf(root, "Count"))), "the number not saved");
    globalThis.fetch = real;
    await turnDoor(root, "Door 5", true);
    await until(() => openDoors(root) === 2, "the doors to open");
    assert.doesNotMatch(text(tileOf(root, "Count")), /Not saved/);
    const again = await pressOne(root, "Count");
    assert.equal(String(input(again.rows?.[0] ?? again.one).value), "5");
    assert.equal(held[BESIDE][0], 5);
    assert.ok(rest);
});

test("a page's own switch for some of a group turns those on and leaves the others", async (t) => {
    held[OWNED] = [0, 0, 0];
    const names = ["One", "Two", "Three"];
    let flips = null;
    const { root } = await open(null, {
        read: async ({ held: holds, flip }) => {
            flips = (on = true) => flip(["o0", "o1"], on);
            return [
                {
                    id: "all",
                    flip: { on: "Own all", did: "owned" },
                    things: names.map((name, i) => ({
                        id: `o${i}`,
                        name,
                        picture: "",
                        note: () => (holds(`o${i}`, "on") ? "owned" : "not owned"),
                        on: { label: "Owned", off: "Not owned", path: `Spelunk[${OWNED}][${i}]`, value: false },
                    })),
                },
            ];
        },
    });
    assert.deepEqual((await flips()).ok, true);
    assert.deepEqual(held[OWNED], [1, 1, 0]);
    await until(() => /^Two\s*owned/.test(text(byClass(root, "press-tile")[1])), "the tiles to follow");
    assert.match(text(byClass(root, "press-tile")[2]), /not owned/);

    // Refused, the page reads again; flipped once more meanwhile, it still saves.
    let isRefused = true;
    failWrites(t, () => !isRefused);
    assert.equal((await flips(false)).ok, false);
    isRefused = false;
    assert.equal((await flips(false)).ok, true);
    assert.deepEqual(held[OWNED], [0, 0, 0]);
});

test("with Missing only, one turned on stays where it is until the next read or change for all", async () => {
    held[OWNED] = [0, 0, 1, 0];
    const { root, rest } = await open(() => [
        {
            id: "all",
            missing: "Missing only",
            flip: { on: "Own all", did: "owned" },
            things: ["One", "Two", "Three", "Four"].map((name, i) => ({
                id: `m${i}`,
                name,
                picture: "",
                on: {
                    label: "Owned",
                    off: "Not owned",
                    path: `Spelunk[${OWNED}][${i}]`,
                    held: [0, 1],
                    value: held[OWNED][i] === 1,
                },
            })),
        },
    ]);
    const shown = () =>
        byClass(root, "press-tile")
            .filter((tile) => !tile.hidden && !tile.attributes.hidden)
            .map((tile) => text(byClass(tile, "press-tile__name")[0]));
    const only = elements(root).find((node) => node.attributes.type === "checkbox" && !node.attributes.role);
    only.checked = true;
    only.listeners.change({ target: only });
    await until(
        () => shown().join() === "One,Two,Four",
        () => `only the missing ones (${shown()})`
    );

    const { one, switches } = await pressOne(root, "One");
    switches.Owned.box.listeners.change({ target: { checked: true } });
    await until(() => held[OWNED][0] === 1, "it to save");
    await settle();
    assert.equal(shown().join(), "One,Two,Four", "it stays while its page is open");
    assert.ok(one);
    await pressOne(root, "Two");
    assert.equal(shown().join(), "One,Two,Four", "and after it");
    click(button(rest, "Own all"));
    await until(() => held[OWNED].join() === "1,1,1,1", "the others");
    await until(
        () => !shown().length,
        () => `none missing (${shown()})`
    );
    click(button(root, "Refresh"));
    await settle();
    assert.equal(shown().length, 0);
});

test("one thing removed leaves what is typed at another one, and the next with its id starts clean", async (t) => {
    held[LEVELS] = [5, 6, 7];
    let gone = [];
    let land;
    const landed = new Promise((resolve) => (land = resolve));
    const { root } = await open(() => [
        {
            id: "all",
            things: [0, 1, 2]
                .filter((i) => !gone.includes(i))
                .map((i) =>
                    upgrade(i, 50, {
                        search: () => `level ${held[LEVELS][i]}`,
                        remove: {
                            label: "Remove",
                            question: "Remove it?",
                            yes: "Remove it",
                            write: async () => {
                                await landed;
                                gone = [...gone, i];
                            },
                        },
                    })
                ),
        },
    ]);
    assert.match(byClass(root, "press-tile")[1].attributes["data-search"], /level 6/);
    let isRefused = true;
    failWrites(t, () => !isRefused);
    const { one: first, rows } = await pressOne(root, "Upgrade 0");
    type(rows[0], 9);
    enter(rows[0]);
    await until(() => /Not saved/.test(text(byClass(root, "press-tile")[0])), "the refused save on its picture");
    isRefused = false;
    click(button(first, "Remove"));
    await until(() => button(first, "Remove it"), "the question");
    click(button(first, "Remove it"));
    const { one: second } = await pressOne(root, "Upgrade 1");
    input(second).value = "33";
    land();
    await until(() => byClass(root, "press-tile").length === 2, "the first one gone");
    const still = byClass(root, "press-side__one").find((node) => !node.hidden && !node.attributes.hidden);
    assert.equal(input(still), input(second), "the same field");
    assert.equal(input(still).value, "33");
    gone = [];
    click(button(root, "Refresh"));
    await until(() => byClass(root, "press-tile").length === 3, "a new one in its place");
    assert.doesNotMatch(text(byClass(root, "press-tile")[0]), /Not saved/);
});
