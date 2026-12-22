// Farming's field on the fake game, driven through the listeners a player triggers: what each plot says, and that every
// change in its card reaches the game whole, starts from what the game holds then, and says where it failed.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

// A page keeps its poll; the test's end doesn't wait for it.
const setIntervalReal = globalThis.setInterval;
globalThis.setInterval = (...args) => setIntervalReal(...args).unref();

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
// The page's Escape and press outside are heard on the document.
const heard = new Map();
globalThis.document.addEventListener = (type, listener) => heard.set(type, [...(heard.get(type) ?? []), listener]);
const gga = game.gga;

const first = JSON.stringify([gga.FarmPlot, gga.FarmRank, gga.Research[10]]);
const realFetch = globalThis.fetch;
beforeEach(() => {
    globalThis.fetch = realFetch;
    [gga.FarmPlot, gga.FarmRank, gga.Research[10]] = JSON.parse(first);
});
after(() => (globalThis.fetch = realFetch));

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const value = (attribute) => (typeof attribute === "function" ? attribute() : attribute);
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const byClass = (root, name) =>
    elements(root).filter((node) => String(value(node.attributes.class)).split(" ").includes(name));
const inputs = (root) => elements(root).filter((node) => node.nodeName === "input");
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const click = (node) =>
    node.listeners.click({ preventDefault() {}, stopPropagation() {}, currentTarget: node, target: node, detail: 1 });
const isHidden = (node) => value(node.attributes.hidden) === true || node.hidden === true;
/** The one card that's open, by the tile that says so. */
const shownCard = (root) => byClass(root, "field-card__view").filter((view) => !isHidden(view))[0];
const isOff = (node) => value(node.attributes.disabled) === true || node.disabled === true;

/** The Plots tab, read from the game; the tab is asked for as a player who left another one open would. */
async function openField() {
    const root = (await importRepo("src/ui/pages/world-6/farming/farming.js")).default.component();
    await until(
        () =>
            byClass(root, "plot").length === 36 &&
            byClass(root, "plot").some((tile) => says(tile).includes("Rank ")) &&
            !byClass(root, "account-page-shell__body").some((node) =>
                String(value(node.attributes.class)).includes("is-hidden-until-ready")
            ),
        "the field to load"
    );
    return root;
}
const says = (tile) => value(tile.attributes["aria-label"]);
const plot = (root, n) => byClass(root, "plot")[n - 1];
const upgrade = (root, name) => byClass(root, "land-up").find((tile) => says(tile).startsWith(name));
/** The card a press on the tile opens. */
const openCard = async (root, tile) => {
    click(tile);
    await until(() => value(tile.attributes["aria-expanded"]) === "true" && shownCard(root), "the card");
    return shownCard(root);
};
const row = (card, name) => byClass(card, "account-row").find((node) => text(node).startsWith(name));
const field = (card, name) => inputs(row(card, name))[0];
const type = (card, name, typed) => {
    const input = field(card, name);
    input.value = String(typed);
    input.listeners.input({ target: input });
    row(card, name).listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
};
const stateOf = (node) => String(value(byClass(node, "save-state")[0]?.attributes.class));
const reasonOf = (node) => text(byClass(node, "save-state__label")[0]);
const saved = (node, how = "success") => until(() => stateOf(node).includes(`--${how}`), `a save to end in ${how}`);
const undo = (node) => click(byClass(node, "save-state__undo")[0]);
const head = (card) => byClass(card, "field-card__state")[0];
const step = (card, n) => click(byClass(card, "step-picker__step")[n]);
const picked = (card, n) =>
    until(
        () =>
            byClass(card, "step-picker__step").findIndex((node) =>
                value(node.attributes.class).includes("is-picked")
            ) === n,
        `step ${n} to be picked`
    );
const pickCrop = async (card, name) => {
    click(byClass(card, "field-card__crop")[0]);
    await until(() => byClass(card, "pick-in-place__option").length > 100, "the crops");
    click(byClass(card, "pick-in-place__option").find((option) => text(option).trim() === name));
};

/** Every write waits until release(), or fails. */
const onWrite = (what) => {
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("write-many")) await what();
        return realFetch(url, options);
    };
    return () => (globalThis.fetch = realFetch);
};
const hold = () => {
    let release;
    let held = 0;
    const gate = new Promise((resolve) => (release = resolve));
    const back = onWrite(() => (held++, gate));
    return { held: () => held, release: () => (back(), release()) };
};

// ---- What the field shows ----------------------------------------------------------------------------------------

test("each plot says its crop, how far it has grown, its overgrowth and its rank", async () => {
    gga.FarmRank[0][0] = 118;
    const root = await openField();
    assert.equal(says(plot(root, 1)), "Plot 1, Medal 14, Ready to harvest, 128× overgrown, Rank 118");
    assert.match(says(plot(root, 3)), /^Plot 3, Medal 9, 86% grown, Rank/);
    assert.match(says(plot(root, 33)), /Just planted/);
    assert.match(says(plot(root, 34)), /^Plot 34, Nothing planted, Rank/);
    assert.match(says(plot(root, 35)), /^Plot 35, Not yours yet, Rank/);
    assert.equal(byClass(root, "plot__mega").length, 1, "the plot with a megacrop shows the one");
    assert.match(says(upgrade(root, "Seed Of Stealth")), /, .+, Level \d+ of 50$/, "name, bonus and level");
});

test("no plot yet: 36 dots, nothing to grow, and a card with the rank only", async () => {
    gga.FarmPlot = [];
    const root = await openField();
    assert.equal(byClass(root, "plot__dot").length, 36);
    assert.ok(isOff(button(root, "Grow all")));
    const card = await openCard(root, plot(root, 1));
    assert.ok(byClass(card, "field-card__growth")[0].attributes.hidden === true, "no growth to pick");
    type(card, "Rank", 7);
    await until(() => gga.FarmRank[0][0] === 7, "the rank");
    assert.deepEqual(gga.FarmPlot, [], "the game's plots are left alone");
});

test("bare soil has nothing to grow, keep or clear; picking a crop plants it", async () => {
    const root = await openField();
    const card = await openCard(root, plot(root, 34));
    assert.ok(byClass(card, "step-picker__step").every(isOff));
    assert.ok(isOff(button(card, "Clear")));
    assert.ok(isOff(field(card, "Overgrowth")));
    await pickCrop(card, "Apple");
    await saved(head(card));
    assert.deepEqual(gga.FarmPlot[33].slice(0, 6), [0, 0, 0, 0, 0, 0]);
    assert.match(says(plot(root, 34)), /Apple, Just planted/);
});

test("a crop that ripens, is harvested or goes while its card is open shows so", async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const root = await openField();
    byClass(root, "field")[0].offsetParent = {};
    const card = await openCard(root, plot(root, 3));
    await picked(card, 4);
    assert.ok(isOff(field(card, "Overgrowth")), "not before it's ripe");
    gga.FarmPlot[2] = [6, 100800, 8, 0, 5, 1, 3];
    t.mock.timers.tick(5000);
    await picked(card, 5);
    assert.match(says(plot(root, 3)), /Ready to harvest, 2× overgrown/);
    assert.ok(!isOff(field(card, "Overgrowth")));
    gga.FarmPlot[2] = [6, 0, 9, 0, 0, 0, 0];
    t.mock.timers.tick(5000);
    await until(() => /Just planted/.test(says(plot(root, 3))), "the next crop");
    gga.FarmPlot[2] = null;
    t.mock.timers.tick(5000);
    await until(() => /Not yours yet/.test(says(plot(root, 3))), "the plot to go");
});

// ---- Changing a plot ---------------------------------------------------------------------------------------------

test("a step back takes the crops off, and ripe again puts the overgrowth back", async () => {
    const root = await openField();
    const card = await openCard(root, plot(root, 1));
    step(card, 2);
    await saved(head(card));
    const [seed, grown, crop, keep, vine, over, time] = gga.FarmPlot[0];
    assert.deepEqual([seed, crop, keep, vine, over, time], [6, 13, 0, 0, 0, 0]);
    assert.equal(Math.floor((grown / 100800) * 5), 2);
    step(card, 5);
    await until(() => gga.FarmPlot[0][5] === 7, "its overgrowth");
    assert.deepEqual(gga.FarmPlot[0].slice(0, 6), [6, 100800, 13, 0, 5, 7]);
});

test("a step to ripe that can't be saved keeps the overgrowth for the next press", async () => {
    const root = await openField();
    const card = await openCard(root, plot(root, 1));
    step(card, 0);
    await saved(head(card));
    const back = onWrite(() => Promise.reject(new Error("offline")));
    step(card, 5);
    await saved(head(card), "error");
    assert.match(reasonOf(head(card)), /offline/);
    await picked(card, 0);
    back();
    step(card, 5);
    await saved(head(card));
    assert.equal(gga.FarmPlot[0][5], 7);
});

test("a megacrop goes when its plant steps back or is cleared", async () => {
    const root = await openField();
    const card = await openCard(root, plot(root, 22));
    step(card, 3);
    await until(() => gga.Research[10][21] === 0, "the megacrop to go");
    assert.equal(byClass(root, "plot__mega").length, 0);
});

test("steps pressed fast: the last one shows at once and is what the game ends with", async () => {
    const root = await openField();
    const card = await openCard(root, plot(root, 1));
    const gate = hold();
    step(card, 1);
    step(card, 3);
    step(card, 2);
    await picked(card, 2);
    await until(() => gate.held() === 1, "the first save");
    gate.release();
    await until(() => Math.floor((gga.FarmPlot[0][1] / 100800) * 5) === 2, "the last step");
    await saved(head(card));
    await picked(card, 2);
});

test("another crop stands as far grown as the one before, with its crops and overgrowth", async () => {
    const root = await openField();
    const ripe = await openCard(root, plot(root, 5));
    await pickCrop(ripe, "Strawberry");
    await saved(head(ripe));
    assert.deepEqual(gga.FarmPlot[4].slice(0, 6), [0, 14400, 4, 1, 5, 8], "and stays kept");
    const growing = await openCard(root, plot(root, 3));
    await pickCrop(growing, "Apple");
    await saved(head(growing));
    assert.equal(gga.FarmPlot[2][0], 0);
    assert.ok(Math.abs(gga.FarmPlot[2][1] / 14400 - 0.86) < 0.001);
});

test("an overgrowth goes to the nearest double, up to the game's billion", async () => {
    const root = await openField();
    const card = await openCard(root, plot(root, 1));
    const over = row(card, "Overgrowth");
    type(card, "Overgrowth", 5000);
    await saved(over);
    assert.equal(gga.FarmPlot[0][5], 12);
    assert.equal(field(card, "Overgrowth").value, "4096");
    undo(over);
    await until(() => gga.FarmPlot[0][5] === 7, "Undo");
    type(card, "Overgrowth", "1b");
    await until(() => gga.FarmPlot[0][5] === 30, "a billion");
    type(card, "Overgrowth", "2b");
    await saved(over, "error");
    assert.match(reasonOf(over), /max 1B/i);
    assert.equal(gga.FarmPlot[0][5], 30);
});

test("an overgrowth past what counts shows the billion and is left as it is", async () => {
    gga.FarmPlot[0][5] = 45;
    const root = await openField();
    assert.match(says(plot(root, 1)), /1B× overgrown/i);
    await openCard(root, plot(root, 1));
    assert.equal(gga.FarmPlot[0][5], 45);
});

test("Clear leaves bare soil, and its Undo brings the whole plant back", async () => {
    const was = [...gga.FarmPlot[4]];
    const root = await openField();
    const card = await openCard(root, plot(root, 5));
    click(button(card, "Clear"));
    await saved(head(card));
    assert.deepEqual(gga.FarmPlot[4], [-1, 0, 0, 0, 0, 0, 0]);
    assert.match(says(plot(root, 5)), /Nothing planted/);
    undo(head(card));
    await until(() => gga.FarmPlot[4][0] === 5, "the plant");
    assert.deepEqual(gga.FarmPlot[4], was);
    await until(() => /Glassy|Mango/.test(says(plot(root, 5))), "the field to show it");
});

test("Keep this crop turns the game's lock on and off, also with every plot locked", async () => {
    gga.FarmPlot.forEach((bed) => (bed[3] = 1));
    const root = await openField();
    const card = await openCard(root, plot(root, 3));
    const flip = field(card, "Keep this crop");
    flip.listeners.change({ target: Object.assign(flip, { checked: false }), currentTarget: flip });
    await until(() => gga.FarmPlot[2][3] === 0, "the lock to go");
    assert.ok(
        gga.FarmPlot.every((bed, p) => p === 2 || bed[3] === 1),
        "the others keep theirs"
    );
    click(button(root, "Grow all"));
    await until(() => gga.FarmPlot[2][1] === 100800, "a locked farm still grows");
});

test("harvested in the game meanwhile: nothing is written over it, the card says so and shows the new crop", async () => {
    const root = await openField();
    const card = await openCard(root, plot(root, 1));
    const gate = hold();
    type(card, "Overgrowth", 16);
    await until(() => gate.held() === 1, "the save");
    gga.FarmPlot[0] = [6, 0, 13, 0, 0, 0, 0];
    gate.release();
    await saved(row(card, "Overgrowth"), "error");
    assert.deepEqual(gga.FarmPlot[0], [6, 0, 13, 0, 0, 0, 0]);
    assert.match(says(plot(root, 1)), /Just planted/);
});

test("a failed save says so where it was made, and the next one clears it", async () => {
    const root = await openField();
    const card = await openCard(root, plot(root, 1));
    const back = onWrite(() => Promise.reject(new Error("offline")));
    click(button(card, "Clear"));
    await saved(head(card), "error");
    assert.match(reasonOf(head(card)), /offline/);
    assert.match(says(plot(root, 1)), /Medal 14/, "the plant still stands");
    back();
    click(button(card, "Clear"));
    await saved(head(card));
    assert.equal(gga.FarmPlot[0][0], -1);
});

test("Grow all ripens every plant at once, and leaves the ripe ones and the bare soil", async () => {
    const was = JSON.parse(JSON.stringify(gga.FarmPlot));
    const root = await openField();
    click(button(root, "Grow all"));
    await until(() => gga.FarmPlot[2][1] === 100800 && gga.FarmPlot[32][4] === 5, "the plants");
    assert.deepEqual(gga.FarmPlot[0], was[0]);
    assert.deepEqual(gga.FarmPlot[33], was[33]);
    await until(() => isOff(button(root, "Grow all")), "nothing left to grow");
});

// ---- Ranks -------------------------------------------------------------------------------------------------------

test("saving a plot's rank keeps the rank EXP it earned in game since", async () => {
    const root = await openField();
    const card = await openCard(root, plot(root, 2));
    gga.FarmRank[1][1] += 500;
    const exp = gga.FarmRank[1][1];
    type(card, "Rank", 12);
    await saved(row(card, "Rank"));
    assert.equal(gga.FarmRank[0][1], 12);
    assert.equal(gga.FarmRank[1][1], exp);
    assert.match(says(plot(root, 2)), /Rank 12$/);
});

test("Set all gives every plot the rank and leaves the rank EXP and Land Rank as they are (#241)", async () => {
    const root = await openField();
    const tray = byClass(root, "tabbed-list__tools")[0];
    const setAll = byClass(tray, "account-setall-row")[0];
    assert.match(text(tray), /All 36 plots/);
    const [, exp, levels] = JSON.parse(JSON.stringify(gga.FarmRank));
    const top = Math.max(...gga.FarmRank[0]) + 5;
    const input = inputs(setAll)[0];
    input.value = String(top);
    input.listeners.input({ target: input });
    click(button(setAll, "Set all"));
    await until(() => gga.FarmRank[0].slice(0, 36).every((rank) => rank === top), "every plot's rank");
    assert.deepEqual(gga.FarmRank.slice(1, 3), [exp, levels]);
});

test("Set all on Land Rank sets the 20 levels, asks before lowering and leaves the plots", async () => {
    const root = await openField();
    const tray = byClass(root, "tabbed-list__tools")[0];
    click(byClass(tray, "step-picker__step").find((node) => text(node) === "Land Rank"));
    await until(() => /All 20 upgrades/.test(text(tray)), "the tray to say so");
    const ranks = [...gga.FarmRank[0]];
    const input = inputs(byClass(tray, "account-setall-row")[0])[0];
    input.value = "1";
    input.listeners.input({ target: input });
    click(button(tray, "Set all"));
    await until(() => button(root, "Lower them"), "the question");
    assert.notEqual(gga.FarmRank[2][0], 1, "nothing before the answer");
    click(button(root, "Lower them"));
    await until(() => gga.FarmRank[2].slice(0, 20).every((level) => level === 1), "the levels");
    assert.deepEqual(gga.FarmRank[0], ranks);
});

test("Land Rank: only the 5th column has a max; a level over it is refused, any other saves", async () => {
    const root = await openField();
    const capped = await openCard(root, upgrade(root, "Seed Of Stealth"));
    assert.ok(button(capped, "Max"));
    type(capped, "Level", 51);
    await saved(row(capped, "Level"), "error");
    assert.notEqual(gga.FarmRank[2][4], 51);
    const free = await openCard(root, upgrade(root, "Evolution Boost"));
    assert.equal(button(free, "Max"), undefined);
    type(free, "Level", 500);
    await saved(row(free, "Level"));
    assert.equal(gga.FarmRank[2][0], 500);
    assert.match(says(upgrade(root, "Evolution Boost")), /Level 500$/);
});

// ---- Getting around ----------------------------------------------------------------------------------------------

test("arrow keys go to the tile that lies that way, and stay at the edge", async () => {
    const root = await openField();
    byClass(root, "plot").forEach((tile, p) => {
        const [x, y] = [(p % 9) * 100, (3 - Math.floor(p / 9)) * 100];
        tile.getBoundingClientRect = () => ({ left: x, top: y, width: 100, height: 100 });
    });
    byClass(root, "land-up").forEach((tile, n) => {
        const [x, y] = [950 + (n % 5) * 50, Math.floor(n / 5) * 100];
        tile.getBoundingClientRect = () => ({ left: x, top: y, width: 50, height: 100 });
    });
    const key = (tile, name) => {
        let went = tile;
        for (const other of [...byClass(root, "plot"), ...byClass(root, "land-up")]) other.focus = () => (went = other);
        tile.listeners.keydown({ key: name, currentTarget: tile, preventDefault() {} });
        return says(went).split(",")[0];
    };
    assert.equal(key(plot(root, 1), "ArrowUp"), "Plot 10");
    assert.equal(key(plot(root, 1), "ArrowRight"), "Plot 2");
    assert.equal(key(plot(root, 1), "ArrowLeft"), "Plot 1");
    assert.equal(key(plot(root, 1), "ArrowDown"), "Plot 1");
    assert.equal(key(plot(root, 36), "ArrowRight"), "Evolution Boost");
});

test("a tile's second press, Escape and a press outside close its card", async () => {
    // Only this page listens: the ones the other tests opened are still there.
    heard.clear();
    const root = await openField();
    const card = byClass(root, "field-card")[0];
    card.getClientRects = () => [{}];
    const isOpen = () => !isHidden(card);
    const settled = (open) => until(() => isOpen() === open, `the card to ${open ? "open" : "close"}`);
    click(plot(root, 1));
    await settled(true);
    click(plot(root, 2));
    assert.ok(isOpen(), "another plot takes the card over");
    assert.equal(card.getAttribute?.("aria-label") ?? card.attributes["aria-label"], "Plot 2");
    click(plot(root, 2));
    await settled(false);
    const keydown = { key: "Escape", preventDefault() {} };
    click(plot(root, 1));
    await settled(true);
    const send = (type, e) => heard.get(type).forEach((listener) => listener(e));
    send("keydown", { ...keydown, defaultPrevented: true });
    assert.ok(isOpen(), "an Escape something in the card took is not for the card");
    send("keydown", { ...keydown, defaultPrevented: false });
    await settled(false);
    click(plot(root, 1));
    await settled(true);
    send("pointerdown", { target: root });
    await settled(false);
});
