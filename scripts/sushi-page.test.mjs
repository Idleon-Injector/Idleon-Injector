// World 7 › Sushi Station on the fake game, driven through the listeners a player triggers: its three tabs hold what
// the four old pages held, a slot or sushi pressed shows on the right side, saves run one at a time, and a save that fails
// says so there and on its picture.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
const { requests } = await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const { Sushi } = game.gga;
const { tabRequest } = await importRepo("src/ui/menu/pageRegistry.js");

const PAGE = "src/ui/pages/world-7/sushi-station/sushi.js";
const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const attrOf = (node, name) => {
    const value = node.attributes[name];
    return typeof value === "function" ? value() : value;
};
const classes = (node) => String(attrOf(node, "class") ?? "").split(" ");
const byClass = (root, name) => elements(root).filter((node) => classes(node).includes(name));
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label && !attrOf(node, "hidden"));
const click = (node) =>
    node.listeners.click({ preventDefault() {}, stopPropagation() {}, currentTarget: node, target: node, detail: 1 });
const stateOf = (row) => classes(byClass(row, "save-state")[0]).find((name) => /--(success|error)$/.test(name)) ?? "";
const settled = (row) => until(() => stateOf(row), "the save to end");
const writesSince = (start) => requests.slice(start).filter((entry) => entry.includes("/write"));
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

const type = (input, value) => {
    input.value = String(value);
    input.listeners.input({ target: input, currentTarget: input });
};
const enter = (row, input) => row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });

const open = async (tab = "station") => {
    tabRequest.val = { page: "w7.sushistation", tab };
    const root = (await importRepo(PAGE)).default.component();
    await until(() => byClass(root, "sushi-collection")[0]?.childNodes.length > 0, "the page to load");
    await tick();
    return root;
};
const slotOf = (root, index) => byClass(byClass(root, "sushi-board")[0], "item-slot")[index];
const sushiOf = (root, index) => byClass(byClass(root, "sushi-collection")[0], "press-tile")[index];
const upgradesOf = (root) =>
    elements(root).filter(
        (node) =>
            classes(node).includes("press-tile") &&
            node.nodeName === "button" &&
            !byClass(root, "sushi-collection")[0].childNodes.includes(node)
    );
const upgradeOf = (root, name) =>
    upgradesOf(root).find((node) => text(byClass(node, "press-tile__name")[0]).replace(/\s/g, " ") === name);
const noteOf = (tile) => text(byClass(tile, "press-tile__note")[0]);
/** The right side of what is pressed: the ones pressed before stay, hidden, and what stands there with nothing pressed too. */
const card = (root) =>
    byClass(root, "press-side__one").find((node) => !attrOf(node, "hidden") && byClass(node, "press-head").length);
const rowOf = (root) => byClass(card(root), "account-row")[0];
const rowNamed = (root, word) => byClass(card(root), "account-row").find((row) => text(row).startsWith(word));
const rest = (root) => byClass(root, "press-values--all").find((node) => !attrOf(node, "hidden"));
const openCard = async (root, node) => {
    click(node);
    await until(() => card(root), "the card");
    return rowOf(root);
};
const fields = (row) => elements(row).filter((node) => node.nodeName === "input");
const resource = (root, name) =>
    byClass(root, "sushi-resource").find((row) => text(byClass(row, "account-row__name")[0]) === name);

/** Hold the requests to `part` until released. */
const hold = (part) => {
    const realFetch = globalThis.fetch;
    let release;
    let held = 0;
    const gate = new Promise((resolve) => (release = resolve));
    globalThis.fetch = async (url, options) => {
        if (String(url).includes(part)) {
            held++;
            await gate;
        }
        return realFetch(url, options);
    };
    return {
        held: () => held,
        release: () => {
            globalThis.fetch = realFetch;
            release();
        },
    };
};
/** The game keeps the old value whatever is written there. */
const refuseWrites = (list, index) => {
    const kept = list[index];
    Object.defineProperty(list, index, { get: () => kept, set() {}, configurable: true, enumerable: true });
    return () =>
        Object.defineProperty(list, index, { value: kept, writable: true, configurable: true, enumerable: true });
};

let before;
beforeEach(() => (before = Sushi.map((part) => [...part])));
afterEach(() => before.forEach((part, i) => Sushi[i].splice(0, Sushi[i].length, ...part)));

test("the page says what each tab is, and holds slots, upgrades and every sushi", async () => {
    const root = await open();
    const said = () => text(byClass(root, "account-page-shell__header")[0] ?? root);
    assert.match(said(), /The sushi on your slots now\./);
    click(byClass(root, "tabbed-list__tab")[2]);
    await until(() => /Every sushi you've ever made\./.test(said()), "the collection's words");
    click(byClass(root, "tabbed-list__tab")[1]);
    await until(() => /What you buy with Bucks/.test(said()), "the upgrades' words");
    assert.equal(
        byClass(root, "sushi-board")[0].childNodes.filter((n) => classes(n).includes("item-slot")).length,
        120
    );
    assert.equal(byClass(byClass(root, "sushi-collection")[0], "press-tile").length, 64);
    for (const name of ["Bucks", "Salt", "Pepper", "Saffron", "Fuel"]) assert.ok(resource(root, name), name);
});

test("only unlocked slots can be pressed, and one says its plate, sushi and tier", async () => {
    Sushi[1].fill(-1);
    Object.assign(Sushi[1], [0, 1]);
    Object.assign(Sushi[0], [-1, 4]);
    const root = await open();
    assert.equal(attrOf(slotOf(root, 0), "disabled"), false);
    assert.equal(attrOf(slotOf(root, 2), "disabled"), true);
    assert.match(attrOf(slotOf(root, 0), "aria-label"), /^Slot 1, Empty$/);
    assert.match(attrOf(slotOf(root, 1), "aria-label"), /^Slot 2, Hot Plate, .+, tier 5$/);
});

test("a slot's card saves its tier, fills to the highest and empties; Undo is offered", async () => {
    const root = await open();
    const row = await openCard(root, slotOf(root, 0));
    const [tier] = fields(row);
    type(tier, 9);
    enter(row, tier);
    await until(() => Sushi[0][0] === 8, "tier 9 to save as the game's 8");
    await settled(row);
    assert.equal(attrOf(byClass(row, "save-state__undo")[0], "hidden"), false);
    click(button(row, "Max"));
    await until(() => Sushi[0][0] === 63, "the highest tier");
    click(button(row, "Empty"));
    await until(() => Sushi[0][0] === -1, "an empty slot is the game's -1");
    await until(() => attrOf(slotOf(root, 0), "aria-label").includes("Empty"), "the slot to show it empty");
    assert.equal(attrOf(button(row, "Empty"), "disabled"), true);
});

test("a tier over the highest is refused with the highest named", async () => {
    const root = await open();
    const row = await openCard(root, slotOf(root, 0));
    const kept = Sushi[0][0];
    type(fields(row)[0], 5000);
    enter(row, fields(row)[0]);
    await until(() => /error/.test(stateOf(row)), "the refusal");
    assert.match(text(byClass(row, "save-state__label")[0]), /max 64/);
    assert.equal(Sushi[0][0], kept);
});

test("a slot save the game refuses says why on the card and on the slot, and the next success takes it back", async () => {
    const root = await open();
    const kept = Sushi[0][1];
    const row = await openCard(root, slotOf(root, 1));
    const restore = refuseWrites(Sushi[0], 1);
    try {
        type(fields(row)[0], kept + 3);
        enter(row, fields(row)[0]);
        await until(() => /error/.test(stateOf(row)), "the failure");
        assert.notEqual(text(byClass(row, "save-state__label")[0]).trim(), "");
        assert.equal(attrOf(slotOf(root, 1), "data-failed"), "true");
        assert.equal(Sushi[0][1], kept);
    } finally {
        restore();
    }
    type(fields(row)[0], 3);
    enter(row, fields(row)[0]);
    await until(() => Sushi[0][1] === 2, "the retry");
    await until(() => attrOf(slotOf(root, 1), "data-failed") === "false", "the slot to be fine again");
});

// Review of #125: the earlier save, ending, put its tier over the one the player had typed since.
test("a tier typed while the last one saves stays in the field, and saves on its own Enter", async () => {
    Sushi[0][2] = 1;
    const root = await open();
    const row = await openCard(root, slotOf(root, 2));
    const [tier] = fields(row);
    const wait = hold("/write");
    type(tier, 1);
    enter(row, tier);
    await until(() => wait.held() > 0, "the first save to reach the game");
    type(tier, 7);
    wait.release();
    await until(() => Sushi[0][2] === 0, "tier 1 to save");
    await settled(row);
    assert.equal(tier.value, "7");
    enter(row, tier);
    await until(() => Sushi[0][2] === 6, "tier 7 to save");
});

// #126 (#125): an older save's refusal said "not saved" after a newer save of the slot landed.
test("an older save's failure says nothing once a newer one of the slot saved", async () => {
    const root = await open();
    const row = await openCard(root, slotOf(root, 0));
    const [tier] = fields(row);
    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let first = true;
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("/write") || !first) return realFetch(url, options);
        first = false;
        await gate;
        return new Response(JSON.stringify({ error: "the game refused" }), {
            status: 500,
            headers: { "content-type": "application/json" },
        });
    };
    try {
        type(tier, 3);
        enter(row, tier);
        await until(() => !first, "the first save to reach the game");
        type(tier, 4);
        enter(row, tier);
        release();
        await until(() => Sushi[0][0] === 3, "the newer save");
        await until(() => /success/.test(stateOf(row)), "its mark");
        assert.equal(attrOf(slotOf(root, 0), "data-failed"), "false");
    } finally {
        globalThis.fetch = realFetch;
        release();
    }
});

test("two slots changed one after the other both save, whichever card is open", async () => {
    const root = await open();
    const first = await openCard(root, slotOf(root, 0));
    const wait = hold("/write");
    type(fields(first)[0], 11);
    enter(first, fields(first)[0]);
    await until(() => wait.held() > 0, "the first save to reach the game");
    const second = await openCard(root, slotOf(root, 1));
    assert.notEqual(first, second);
    type(fields(second)[0], 12);
    enter(second, fields(second)[0]);
    wait.release();
    await until(() => Sushi[0][0] === 10 && Sushi[0][1] === 11, "both tiers");
});

test("Refresh while a slot saves waits for it, so no older answer comes back", async () => {
    const root = await open();
    const row = await openCard(root, slotOf(root, 0));
    const wait = hold("/write");
    type(fields(row)[0], 21);
    enter(row, fields(row)[0]);
    await until(() => wait.held() > 0, "the save to reach the game");
    void click(button(root, "Refresh"));
    await tick();
    wait.release();
    await until(() => Sushi[0][0] === 20, "the save");
    await settled(row);
    await tick();
    assert.match(attrOf(slotOf(root, 0), "aria-label"), /tier 21$/);
});

test("fast switching: the last slot pressed is the one open, pressed again it closes", async () => {
    const root = await open();
    [0, 1, 2, 3, 2].forEach((index) => click(slotOf(root, index)));
    await until(() => card(root), "a card");
    assert.match(text(card(root)), /Slot 3/);
    assert.equal(attrOf(slotOf(root, 2), "aria-pressed"), "true");
    assert.equal(attrOf(slotOf(root, 1), "aria-pressed"), "false");
    click(slotOf(root, 2));
    await until(() => !card(root), "nothing open");
});

test("a tab left with a card open comes without it", async () => {
    const root = await open();
    await openCard(root, slotOf(root, 0));
    click(byClass(root, "tabbed-list__tab")[2]);
    await until(() => !card(root), "the slot's card to close");
});

test("arrow keys go to the nearest slot", async () => {
    const root = await open();
    const slots = byClass(byClass(root, "sushi-board")[0], "item-slot");
    // A row of three, 60 apart: the fake page has no layout of its own.
    slots.forEach((slot, i) => {
        slot.getBoundingClientRect = () => ({
            left: (i % 15) * 60,
            top: Math.floor(i / 15) * 80,
            width: 60,
            height: 80,
        });
        slot.focus = () => (focused = i);
    });
    let focused = 0;
    slots[0].focus();
    const key = (name) =>
        slots[focused].listeners.keydown({
            key: name,
            currentTarget: slots[focused],
            preventDefault() {},
            stopPropagation() {},
        });
    Sushi[1].slice(0, 2).forEach((plate) => assert.notEqual(plate, -1));
    key("ArrowRight");
    assert.equal(focused, 1);
    key("ArrowLeft");
    assert.equal(focused, 0);
    key("ArrowUp");
    assert.equal(focused, 0, "nothing above");
});

test("no station yet: the page says so, and its numbers and collection stay", async () => {
    Sushi[0].fill(-1);
    Sushi[1].fill(-1);
    Sushi[3].fill(-1);
    Sushi[5].fill(-1);
    const root = await open();
    assert.match(text(root), /No slots yet/);
    assert.equal(attrOf(byClass(root, "sushi-board")[0], "hidden"), true);
    assert.ok(resource(root, "Fuel"));
    assert.equal(noteOf(sushiOf(root, 0)), "Not made");
});

test("everything unlocked: all 120 slots, with their plates and fires", async () => {
    Sushi[0].splice(0, Sushi[0].length, ...Array.from({ length: 120 }, (_, i) => i % 64));
    Sushi[1].splice(0, Sushi[1].length, ...Array.from({ length: 120 }, (_, i) => i % 4));
    Sushi[3].splice(0, Sushi[3].length, ...Array.from({ length: 15 }, (_, i) => i % 5));
    const root = await open();
    const slots = byClass(byClass(root, "sushi-board")[0], "item-slot");
    assert.equal(slots.filter((slot) => !attrOf(slot, "disabled")).length, 120);
    const fires = byClass(root, "sushi-fire").map((fire) => attrOf(fire, "aria-label"));
    assert.equal(fires.length, 15);
    assert.match(fires[4], /Column 5, Purple fire: makes sparks/);
});

test("a tier and state the game has that the page doesn't know break nothing", async () => {
    Sushi[0][0] = 900;
    Sushi[1][0] = 9;
    Sushi[5][0] = 7;
    Sushi[3][0] = 12;
    const root = await open();
    assert.match(attrOf(slotOf(root, 0), "aria-label"), /Plate 9/);
    assert.match(attrOf(sushiOf(root, 0), "data-search"), /Perfect$/);
});

test("a very big number of Bucks shows short and saves what was typed", async () => {
    Sushi[4][3] = 7.77e120;
    const root = await open();
    const row = resource(root, "Bucks");
    const [field] = fields(row);
    assert.equal(field.value || attrOf(field, "value"), "7.77E120");
    type(field, "3e90");
    enter(row, field);
    await until(() => Sushi[4][3] === 3e90, "the number to save");
});

test("a shaker is whole to a million, where + adds one, then short, where + moves the last digit shown", async () => {
    Sushi[4][5] = 7500;
    Sushi[4][6] = 2147483647;
    const root = await open();
    const shown = (row) => fields(row)[0].value || attrOf(fields(row)[0], "value");
    const salt = resource(root, "Salt");
    assert.equal(shown(salt), "7500");
    click(elements(salt).find((node) => attrOf(node, "aria-label") === "Raise"));
    enter(salt, fields(salt)[0]);
    await until(() => Sushi[4][5] === 7501, "one more Salt");
    const pepper = resource(root, "Pepper");
    assert.equal(shown(pepper), "2.15B");
    click(elements(pepper).find((node) => attrOf(node, "aria-label") === "Raise"));
    enter(pepper, fields(pepper)[0]);
    await until(() => Sushi[4][6] === 2.16e9, "the last digit shown to go up");
    await settled(pepper);
    type(fields(pepper)[0], "3m");
    enter(pepper, fields(pepper)[0]);
    await until(() => Sushi[4][6] === 3e6, "3m to save");
});

test("each of the five numbers saves to its own place", async () => {
    const root = await open();
    for (const [name, index, value] of [
        ["Fuel", 0, 1234],
        ["Bucks", 3, 555],
        ["Salt", 5, 4],
        ["Pepper", 6, 3],
        ["Saffron", 7, 2],
    ]) {
        const row = resource(root, name);
        type(fields(row)[0], value);
        enter(row, fields(row)[0]);
        await until(() => Sushi[4][index] === value, `${name} to save`);
    }
});

test("picking Perfect keeps the XP and level the game gained since the page read", async () => {
    Sushi[5][2] = 0;
    const root = await open("collection");
    await openCard(root, sushiOf(root, 2));
    Sushi[6][2] = 987654;
    Sushi[7][2] = 9;
    click(elements(card(root)).find((node) => node.attributes.role === "radio" && text(node).trim() === "Perfect"));
    await until(() => Sushi[5][2] === 1, "Perfect");
    await tick();
    assert.deepEqual([Sushi[6][2], Sushi[7][2]], [987654, 9]);
});

test("a sushi never made says so, and saving its XP leaves it that way", async () => {
    const index = Sushi[5].indexOf(-1);
    const root = await open("collection");
    await openCard(root, sushiOf(root, index));
    const picked = elements(card(root)).find(
        (node) => node.attributes.role === "radio" && String(attrOf(node, "aria-checked")) === "true"
    );
    assert.equal(text(picked).trim(), "Not made");
    const row = rowNamed(root, "Knowledge XP");
    const [xp] = fields(row);
    type(xp, 500);
    enter(row, xp);
    await until(() => Sushi[6][index] === 500, "the XP");
    assert.equal(Sushi[5][index], -1);
});

const answerWith = (t, answer) => {
    const asked = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("/toggle")) return realFetch(url, options);
        asked.push(JSON.parse(options.body).action);
        return answer();
    };
    t.after(() => (globalThis.fetch = realFetch));
    return asked;
};
const reply = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const UNSURE = "No clear answer. Check the XP before adding more.";
const making = (root) => {
    const make = byClass(card(root), "sushi-make")[0];
    return {
        field: fields(make)[0],
        add: button(make, "Add XP"),
        said: () => text(byClass(make, "sushi-make__said")[0]),
    };
};

test("Add Knowledge XP asks the game for that tier and number, and reads every tier again", async (t) => {
    const asked = answerWith(t, () => {
        for (let i = 0; i <= 3; i++) Sushi[6][i] += 1000;
        Sushi[7][1] = 77;
        return reply({ ok: true, message: JSON.stringify({ message: "Added" }) });
    });
    const root = await open("collection");
    await openCard(root, sushiOf(root, 3));
    const { field, add, said } = making(root);
    type(field, 12);
    click(add);
    await until(() => said(), "the answer");
    assert.deepEqual(asked, ["w7 sushitools knowledge 4 12"]);
    assert.match(said(), /Added, to every tier below it too\./);
    await until(() => noteOf(sushiOf(root, 1)) === "Lv 77", "a lower tier's new level");
});

test("Add Knowledge XP says why it failed beside its button, and takes it back when it works", async (t) => {
    let works = false;
    const asked = answerWith(t, () =>
        works ? reply({ ok: true, message: "{}" }) : reply({ ok: true, message: "not json" })
    );
    const root = await open("collection");
    await openCard(root, sushiOf(root, 0));
    const { field, add, said } = making(root);
    type(field, 0);
    click(add);
    await until(() => said() === "A whole number from 1.", "the number to be refused");
    assert.equal(asked.length, 0, "nothing asked of the game");
    type(field, 1);
    click(add);
    await until(() => said() === UNSURE, "the answer's failure");
    works = true;
    click(add);
    await until(() => said().startsWith("Added"), "it to work");
});

test("Add Knowledge XP pressed again while it runs adds once", async (t) => {
    let answer;
    const gate = new Promise((resolve) => (answer = resolve));
    const asked = answerWith(t, async () => (await gate, reply({ ok: true, message: "{}" })));
    const root = await open("collection");
    await openCard(root, sushiOf(root, 0));
    const { add, said } = making(root);
    click(add);
    click(add);
    await until(() => asked.length > 0, "the first");
    answer();
    await until(() => said().startsWith("Added"), "it to end");
    await tick();
    assert.equal(asked.length, 1);
});

test("All to raises at once and asks before it lowers any", async () => {
    Sushi[5].splice(0, Sushi[5].length, ...Array.from({ length: 64 }, (_, i) => (i < 5 ? 1 : i < 9 ? 0 : -1)));
    const root = await open("collection");
    const start = requests.length;
    click(button(rest(root), "Not made"));
    await until(() => /Lower 9 sushi to Not made\?/.test(text(root)), "the question");
    assert.deepEqual(writesSince(start), []);
    click(button(root, "Cancel"));
    click(button(rest(root), "Perfect"));
    await until(() => Sushi[5].slice(0, 64).every((state) => state === 1), "every sushi to be Perfect");
});

test("a Max upgrade fills to its limit and the shop's order is the game's", async () => {
    const root = await open("upgrades");
    assert.ok(upgradesOf(root).length >= 40);
    await openCard(root, upgradeOf(root, "Sushi Slot"));
    click(button(card(root), "Max"));
    await until(() => Sushi[2][0] === 50, "the 50 slots");
});

test("old places of the four pages open the right tab of the new one", async () => {
    const { MOVED_PAGES, MOVED_TABS } = await importRepo("src/ui/menu/menuModel.js");
    const page = (await importRepo(PAGE)).default;
    for (const [old, tab] of [
        ["general", "collection"],
        ["station", "station"],
        ["shop", "upgrades"],
        ["tools", "collection"],
    ]) {
        const id = `w7.sushistation.${old}`;
        assert.equal(MOVED_PAGES[id], page.id);
        assert.equal(MOVED_TABS[id], tab);
        assert.ok(page.tabs.some((each) => each.id === tab));
    }
});

// Review of #632: the game took over 10 seconds, added the XP, and the page said "Couldn't save. Try again."
test("Add Knowledge XP with no answer never says to try again, and shows what the game has now", async (t) => {
    answerWith(t, () => {
        Sushi[7][0] = 81;
        throw new Error("Couldn't save. Try again.");
    });
    const root = await open("collection");
    await openCard(root, sushiOf(root, 0));
    const { add, said } = making(root);
    click(add);
    await until(() => said(), "the failure");
    assert.equal(said(), UNSURE);
    assert.equal(noteOf(sushiOf(root, 0)), "Lv 81", "read again before it says so");
});

test("Add Knowledge XP the game itself refused says the game's reason", async (t) => {
    answerWith(t, () => reply({ ok: false, message: "Disable Auto Play before adding Knowledge XP." }));
    const root = await open("collection");
    await openCard(root, sushiOf(root, 0));
    const { add, said } = making(root);
    click(add);
    await until(() => said() === "Disable Auto Play before adding Knowledge XP.", "the reason");
});

test("the scrollbar a layout needs doesn't change the layout", async (t) => {
    const Real = globalThis.ResizeObserver;
    let resized;
    globalThis.ResizeObserver = class {
        constructor(changed) {
            this.changed = changed;
        }
        observe(node) {
            if (classes(node).includes("sushi-list")) resized = this.changed;
        }
        disconnect() {}
    };
    globalThis.getComputedStyle = () => ({ overflowY: "auto" });
    t.after(() => {
        globalThis.ResizeObserver = Real;
        delete globalThis.getComputedStyle;
    });
    const root = await open();
    const [list] = byClass(root, "sushi-list");
    const lies = async (inner, outer) => {
        Object.assign(list, { clientWidth: inner, offsetWidth: outer });
        resized();
        await tick();
        return `${attrOf(byClass(root, "sushi-side")[0], "data-fit")} ${attrOf(byClass(root, "sushi-board")[0], "style")}`;
    };
    for (const width of [312, 640, 1000]) {
        const without = await lies(width, width);
        assert.equal(await lies(width - 8, width), without, `${width} px, the slots brought a scrollbar`);
    }
    // On a phone the slots fit beside the bar too.
    const [, across, cell] = (await lies(304, 312)).match(/--across: (\d+); --cell: (\d+)px/);
    assert.ok(across * cell <= 304, `${across} x ${cell} px`);
});

test("without pictures from the game every sushi says its name, the ones after the first 40 too", async () => {
    const root = await open("collection");
    const names = () => byClass(byClass(root, "sushi-collection")[0], "press-tile__name");
    assert.equal(names().length, 64);
    for (const name of names()) assert.notEqual(text(name).trim(), "");
});

test("the 2x that can't be read close only themselves: the tab says so, and Refresh brings them back", async (t) => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (url, options) =>
        /menagerie|computed/.test(`${url} ${options?.body ?? ""}`)
            ? Promise.resolve(reply({ error: "no answer" }, 500))
            : realFetch(url, options);
    t.after(() => (globalThis.fetch = realFetch));
    const root = await open("upgrades");
    const head = () => text(rest(root));
    assert.ok(attrOf(slotOf(root, 0), "aria-label"), "the station is there");
    assert.match(head(), /Couldn't read the 2×\. Refresh tries again/);
    await openCard(root, upgradeOf(root, "Fuel Capacity I"));
    const doubled = () =>
        elements(card(root) ?? root).find((node) => node.nodeName === "input" && attrOf(node, "type") === "checkbox");
    assert.match(text(card(root)), /Fuel/);
    assert.equal(doubled(), undefined, "no switch while the 2x are unknown");
    globalThis.fetch = realFetch;
    click(button(root, "Refresh"));
    await until(() => /\d+ of \d+ doubled/.test(head() || text(root)), "the 2x");
    await until(doubled, "its switch");
});

test("a locked slot isn't seen, so no search finds it", async () => {
    Sushi[1].fill(-1);
    Sushi[1][0] = 0;
    Sushi[0].fill(-1);
    const root = await open();
    assert.match(attrOf(slotOf(root, 0), "data-search"), /^Slot 1 Empty/);
    assert.equal(attrOf(slotOf(root, 1), "data-search"), "");
});

const css = readFileSync(new URL("../src/ui/pages/world-7/sushi-station/sushi.css", import.meta.url), "utf8");
const rule = (selector) => css.split(`${selector} {`)[1]?.split("}")[0] ?? "";

test("a failed save shows on an empty slot, which has no number to turn red", () => {
    const empty = '.sushi-list.bare-slots .item-slot[data-failed="true"]:not(.is-filled):not(.is-closed)::before';
    assert.match(rule(empty), /background: var\(--c-danger-soft-text\);/);
});

test("the longest reason a number's save can fail with has room", () => {
    const label = ".viewport .sushi-resource .save-state .save-state__label.save-state__label";
    assert.match(rule(label), /-webkit-line-clamp: 4;/);
});

test("Max all brings the upgrades with a max to it, and leaves the others", async () => {
    const root = await open("upgrades");
    const kept = [...Sushi[2]];
    click(button(rest(root), "Max all"));
    await until(() => Sushi[2][0] === 50, "the 50 slots");
    await tick();
    assert.ok(Sushi[2].filter((level, i) => level === kept[i]).length > 0, "the ones without a max");
});

test("a save of a sushi that failed is said on its picture too", async () => {
    const root = await open("collection");
    await openCard(root, sushiOf(root, 1));
    const row = rowNamed(root, "Level");
    const restore = refuseWrites(Sushi[7], 1);
    try {
        type(fields(row)[0], 500);
        enter(row, fields(row)[0]);
        await until(() => noteOf(sushiOf(root, 1)) === "Not saved", "the picture to say it");
    } finally {
        restore();
    }
});
