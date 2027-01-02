// World 7 > Jelly Operator's planner: the operation it works out against one stepped tick by tick, the layout search,
// the operations it plans, and the tab itself on the fake game.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fillGame, jellyAnswers, stateOf } from "./jelly-dish.mjs";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
const { router, game } = await createFakeApi(fixture);
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const gga = game.gga;
const P = await importRepo("src/ui/components/views/account/jellyPlan.js");
const { workOut } = await importRepo("src/ui/components/views/account/JellyPlanner.js");

const levelsOf = (state) => Object.fromEntries(state.upgrades.map(({ id, level }) => [id, level]));
const cell = (state, type, core) => ({ type, core, slots: P.footprint(state, type, core) });

const autoplayPlan = new URL("../src/cheats/helpers/jellyPlan.js", import.meta.url);
test("the menu and autoplay use the same planner", { skip: !existsSync(autoplayPlan) }, () => {
    const menuPlan = new URL("../src/ui/components/views/account/jellyPlan.js", import.meta.url);
    assert.equal(readFileSync(menuPlan, "utf8"), readFileSync(autoplayPlan, "utf8"));
});

test("a cell stands only on open slots, off the obstruction, and never wraps round the dish", () => {
    const state = stateOf();
    assert.deepEqual(P.footprint(state, 1, 5), [5, 6]);
    assert.equal(P.footprint(state, 1, 6), null, "slot 7 is locked");
    assert.equal(P.footprint(state, 0, 61), null, "the obstruction");
    assert.equal(P.footprint(state, 3, 18), null, "its left slot would be on the row above's far side");
    assert.equal(P.footprint(stateOf({ slots: Array(180).fill(1) }), 3, 18), null);
    assert.equal(P.footprint(state, 2, 162), null, "past the bottom");
});

test("an operation's damage is what stepping it 60 times a second gives", () => {
    const state = stateOf();
    // One of most kinds: an Organelle and a Virus reaching neighbours, a Mitochondria, and a core by the obstruction.
    const cells = [
        cell(state, 6, 0),
        cell(state, 3, 23),
        cell(state, 5, 73),
        ...[72, 74, 91, 60, 78].map((core) => cell(state, 0, core)),
        cell(state, 1, 126),
    ];
    assert.ok(cells.every(({ slots }) => slots));
    const levels = { ...levelsOf(state), 36: 0 }; // no critical condition, whose dying slots are random
    const fever = P.FEVERS[1];
    const planned = P.outcome(state, cells, { levels, fever });

    // By hand: the passives, who is on a ring or beside the Virus, and each attack's flight.
    const ring = new Set([23 - 19, 23 - 17, 23 + 17, 23 + 19, 23 + 36, 21, 25]);
    const viral = new Set([55, 91, 72, 74]);
    const infected = cells
        .filter(({ slots }) => slots.some((s) => viral.has(s)))
        .reduce((n, c) => n + c.slots.length, 0);
    const amoebas = 5 + 1; // every third counts twice
    const speed = 1.5 * (1 + (25 + 15) / 100);
    const power = (1 + (10 * amoebas) / 100) * (1 + infected / 10) * 5 * 2;
    const wait = [145, 60, 400, 160, 750, 200, 10, 20];
    const hit = [1, 1.2, 12, 6, 20, 1, 2, 4];
    let [total, landed] = [0, 0];
    const flying = [];
    const charge = cells.map(({ core }) => (core * 37) % 60);
    const roid = 300 / 0.61;
    for (let tick = 0; tick < state.seconds * 60; tick++) {
        const boosted = tick < roid ? state.steroid : 1; // pressed right at the start
        cells.forEach(({ type, core, slots }, i) => {
            const near = [60, 78].includes(core) ? 1.2 : 1;
            charge[i] += 0.65 * boosted * near * (slots.some((s) => ring.has(s)) ? 1.5 : 1);
            if (charge[i] < (wait[type] * 1.5) / speed) return;
            charge[i] = 0;
            const level = 1 + (state.cellLevels[type] * (1 + 5)) / 100; // upgrade 17: +1% a level, 5 bought
            flying.push([tick + 66, power * hit[type] * near * level, type]);
        });
        while (flying.length && flying[0][0] <= tick) {
            const [, damage, type] = flying.shift();
            total += damage * (1 + landed / 100);
            if (type === 0) landed++;
        }
    }
    assert.ok(Math.abs(planned.damage / total - 1) < 0.06, `planned ${planned.damage}, stepped ${total}`);
});

test("the search keeps to the rules and never gives less than the player's own layout", async () => {
    const state = stateOf();
    const options = { fever: P.FEVERS[4] };
    const own = P.outcome(state, P.cellsOf(state), options).damage;
    const { cells } = await P.bestLayout(state, options, { steps: 1500 });
    const found = P.outcome(state, cells, options).damage;
    assert.ok(found > own * 1.5, `${found} against ${own}`);

    const slots = cells.flatMap((one) => one.slots);
    assert.equal(new Set(slots).size, slots.length, "no two cells share a slot");
    for (const { type, core } of cells) assert.ok(P.footprint(state, type, core), `cell ${type} on ${core}`);
    assert.ok(cells.filter(({ type }) => type === 5).length <= state.virusLimit);
    assert.deepEqual(P.cellsOf(state, P.layoutOf(cells)).length, cells.length);

    // Starting from its own answer, a short search can't end below it.
    const again = await P.bestLayout({ ...state, layout: P.layoutOf(cells) }, options, { steps: 50 });
    assert.ok(P.outcome(state, again.cells, options).damage >= found * (1 - 1e-9));
});

test("only cells the account owns are placed", async () => {
    const { cells } = await P.bestLayout(stateOf({ cellsOwned: 2 }), {}, { steps: 500 });
    assert.ok(cells.length > 0 && cells.every(({ type }) => type < 2));
});

test("the plan wins at once when it can, buying only what the win needs", async () => {
    const state = stateOf();
    const cells = P.cellsOf(state);
    const damage = Math.max(...P.FEVERS.slice(1).map((fever) => P.outcome(state, cells, { fever }).damage));

    const easy = await P.planOperations({ ...state, hp: damage / 2 }, cells);
    assert.deepEqual([easy.wins, easy.steps.length, easy.steps[0].buy], [true, 1, []]);

    const close = await P.planOperations({ ...state, hp: damage }, cells);
    assert.deepEqual([close.wins, close.steps.length], [true, 1]);
    assert.ok(close.steps[0].buy.length > 0);
    const spent = close.steps[0].buy.reduce((sum, { cost }) => sum + cost, 0);
    assert.ok(spent <= state.blood);
});

test("early shelf: budget for every prerequisite and buy them before the damage upgrade", async () => {
    const state = stateOf({ blood: 135, hp: 1e15 });
    const template = state.upgrades.find(({ id }) => id === 18);
    state.upgrades = [0, 23, 39, 1, 18].map((id, i) => ({
        ...template,
        id,
        level: i === 0 ? 1 : 0,
        cost: [0, 10, 15, 10, 100][i],
        max: 1,
    }));
    const buys = async () => (await P.planOperations(state, P.cellsOf(state), { most: 0 })).steps[0].buy;
    const lines = await buys();
    assert.deepEqual(
        lines.map(({ id }) => id),
        [23, 39, 1, 18]
    );
    assert.equal(
        lines.reduce((sum, line) => sum + line.cost, 0),
        state.blood
    );
    state.blood--;
    assert.deepEqual(await buys(), [], "no partial shopping trip");
    state.blood++;
    state.upgrades[2].open = false;
    assert.deepEqual(await buys(), [], "research level too low for a prerequisite");
});

test("a higher fever and Critical Status are bought for their damage", async () => {
    const shelf = (id) => {
        const state = stateOf({ blood: 1e6, hp: 1e15 });
        for (const upgrade of state.upgrades) if (upgrade.id === id) upgrade.level = id === 16 ? 1 : 0;
        return state;
    };
    for (const id of [16, 36]) {
        const state = shelf(id);
        const [{ buy }] = (await P.planOperations(state, P.cellsOf(state), { most: 0 })).steps;
        assert.ok(
            buy.some((line) => line.id === id),
            `upgrade ${id}`
        );
    }
});

test("a stronger obstruction takes earning first, never spends more than it has, and counts the days", async () => {
    const state = stateOf({ bloodPerDamage: 0.02 });
    const cells = P.cellsOf(state);
    const damage = Math.max(...P.FEVERS.slice(1).map((fever) => P.outcome(state, cells, { fever }).damage));
    const plan = await P.planOperations({ ...state, hp: damage * 3 }, cells);
    assert.ok(plan.wins && plan.steps.length > 1, `${plan.steps.length} operations, ${plan.ratio}`);
    assert.ok(!plan.now.wins);
    let blood = state.blood;
    plan.steps.forEach((step, i) => {
        blood -= step.buy.reduce((sum, { cost }) => sum + cost, 0);
        assert.ok(blood >= -1e-6, `operation ${i + 1} overspends`);
        assert.equal(step.day, Math.max(0, Math.floor((i - state.operations) / state.dailyOperations) + 1));
        blood += step.blood;
    });

    const hopeless = await P.planOperations({ ...state, hp: damage * 1e12 }, cells, { most: 5 });
    assert.equal(hopeless.wins, false);
});

test("what the last operation needs is bought as soon as it can be paid for, not saved up for", async () => {
    const state = stateOf({ bloodPerDamage: 0.02 });
    const cells = P.cellsOf(state);
    const { damage } = P.outcome(state, cells, { fever: P.FEVERS[1] });
    const plan = await P.planOperations({ ...state, hp: damage * 3 }, cells);
    assert.ok(plan.wins && plan.steps.length > 2);
    const early = plan.steps.slice(0, -1).flatMap(({ buy }) => buy);
    const late = plan.steps.at(-1).buy;
    const spent = (lines) => lines.reduce((total, { cost }) => total + cost, 0);
    assert.ok(spent(early) > spent(late), `${spent(early)} before the last operation, ${spent(late)} at it`);
    // Bought early, the damage earns more in every operation until the last.
    const earned = plan.steps.slice(0, -1).map(({ blood }) => blood);
    assert.ok(earned.at(-1) > earned[0]);
});

test("an extra slot group is filled where it adds the most", () => {
    const state = stateOf({
        groups: [
            [7, 1, 1],
            [7, 2, 3],
        ],
        groupsLeft: 1,
    });
    assert.deepEqual(P.bestGroups(state, P.cellsOf(state), 1, { fever: P.FEVERS[1] }), [1]);
});

test("Revival Shots go to the strongest cells, and each one adds damage", () => {
    const state = stateOf();
    const shelf = (level) => state.upgrades.map((u) => (u.id === 35 ? { ...u, level } : u));
    const cells = [cell(state, 7, 128), cell(state, 6, 3), cell(state, 0, 0), cell(state, 0, 1)];
    assert.ok(cells.every(({ slots }) => slots));
    const done = [0, 1, 3].map(
        (level) => P.outcome({ ...state, upgrades: shelf(level) }, cells, { fever: P.FEVERS[1] }).damage
    );
    assert.ok(done[0] < done[1] && done[1] < done[2], String(done));
    const cores = P.coresToRevive({ ...state, upgrades: shelf(1), layout: P.layoutOf(cells) });
    assert.ok(cores.length >= 1 && cores.every((core) => [128, 3].includes(core)), String(cores));
    assert.deepEqual(
        P.coresToRevive({ ...state, upgrades: shelf(0), layout: P.layoutOf(cells) }),
        [],
        "none without the upgrade"
    );
});

test("the plan buys a slot unlock when the bigger dish is worth it, and says how to lay it out", async () => {
    const upgrades = stateOf().upgrades.map((u) => ({
        ...u,
        cost: u.id === 8 ? 100 : 1e12,
        max: u.id === 8 ? 2 : u.max,
    }));
    const easy = stateOf({ upgrades, groups: [[7, 6, 10]], blood: 150, operations: 1 });
    const cells = P.cellsOf(easy);
    const fever = P.FEVERS[1];
    const dishes = await P.betterDishes(easy, cells, [], { fever, steps: 1500 });
    assert.equal(dishes.length, 2, "one unlock left on the shelf");
    const most = (dish) => P.outcome(easy, dish.cells, { fever }).damage;
    const [small, big] = [most(dishes[0][0]), most(dishes[1][0])];
    assert.ok(big > small * 1.2, `${small} then ${big}`);

    const state = { ...easy, hp: big / 1.3 };
    const { steps } = await P.planOperations(state, cells, { dishes, most: 0 });
    assert.deepEqual(
        steps[0].buy.map(({ id, to }) => [id, to]),
        [[8, 2]]
    );
    assert.deepEqual(steps[0].dish.groups, [0]);
    const fixed = await P.planOperations(state, cells, { most: 0 });
    assert.ok(!fixed.steps[0].buy.some(({ id }) => id === 8), "a dish that stays as it is gains nothing from slots");
});

// The tab, on the fake game.
const answers = (state) => {
    fillGame(gga, state);
    fixture.computed._customBlock_JellyOperation = jellyAnswers(state);
};

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const button = (root, label) => elements(root).find((node) => node.nodeName === "button" && text(node).includes(label));
const press = (root, label) => {
    const found = button(root, label);
    assert.ok(found, `a "${label}" button`);
    return found.listeners.click({ preventDefault() {}, stopPropagation() {}, currentTarget: found, target: found });
};

test("reading the dish gives the planner the game's own numbers and changes nothing", async () => {
    const state = stateOf();
    answers(state);
    const before = JSON.stringify(gga.Research);
    const { readComputed } = await importRepo("src/ui/services/api.js");
    const read = await readComputed("jelly", "state");
    assert.equal(JSON.stringify(gga.Research), before);
    assert.deepEqual({ ...read, cellDamage: 1 }, state);
});

test("the tab works out a plan and places its layout, but not over a dish that changed since", async () => {
    const state = stateOf();
    answers(state);
    const { JellyPlanner } = await importRepo("src/ui/components/views/account/JellyPlanner.js");
    const tab = JellyPlanner();
    await press(tab, "Work it out");
    await until(() => button(tab, "Place this layout"), "the plan", 60_000);
    assert.match(text(tab), /Big Rock (falls in|is out of reach)/);
    assert.match(text(tab), /Operation 1/);

    // The player moved a cell in the game: nothing is overwritten.
    gga.Research[14][0] = -1;
    const moved = JSON.stringify(gga.Research[14]);
    const place = async () => {
        await press(tab, "Place this layout"); // the first press asks
        assert.equal(JSON.stringify(gga.Research[14]), moved, "nothing is placed on one press");
        await press(tab, "Place this layout");
    };
    await place();
    await until(() => /The dish changed since this plan/.test(text(tab)), "the refusal");
    assert.equal(JSON.stringify(gga.Research[14]), moved);

    // Worked out again for the dish as it is, it is placed whole.
    await press(tab, "Work it out again");
    await until(() => !/The dish changed/.test(text(tab)) && button(tab, "Work it out again"), "the new plan", 60_000);
    await until(() => button(tab, "Place this layout"), "its button");
    await place();
    await until(() => /Close and reopen Jelly Operator/.test(text(tab)), "it to be placed");
    assert.equal(gga.Research[14].length, 180);
    const placed = P.outcome(state, P.cellsOf(state, gga.Research[14]), { fever: P.FEVERS[4] }).damage;
    assert.ok(placed > P.outcome(state, P.cellsOf(state), { fever: P.FEVERS[4] }).damage);
});

test("a whole plan is the same every time for the same dish", async () => {
    const [a, b] = await Promise.all([1, 2].map(() => workOut(stateOf(), { steps: 300 })));
    assert.deepEqual(P.layoutOf(a.cells), P.layoutOf(b.cells));
    assert.deepEqual(a.plan.steps, b.plan.steps);
});
