// All characters, on the same fake game as the individual talent boards.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { byClass, text, idle, settle, until, tile } = kit;
const { default: page } = await importRepo("src/ui/pages/automation/talents/talents.js");
const tab = page.component();
await until(() => tile(tab, "Power Strike"), "the talent page");
const [roster] = byClass(tab, "talent-roster");
const [filters] = byClass(tab, "talent-filters");
const pick = async (label) => {
    const item = byClass(tab, "picture-row__item").find(
        (node) => text(byClass(node, "picture-row__name")[0]) === label
    );
    item.listeners.click({});
    await settle();
};
const tick = async (name) => {
    await tile(roster, name).listeners.click({ detail: 1, target: { closest: () => ({}) } });
    await idle();
};
const search = async (value) => {
    kit.field(filters).listeners.input({ target: { value } });
    await settle();
};
const saved = () => Object.fromEntries(kit.fileSent("talents").map(({ id, talents }) => [id, talents]));
const selected = (talent) => Object.keys(saved()).filter((name) => saved()[name].includes(talent));

test("the corner fills a mixed talent in one save, then clears only that talent", async () => {
    await pick("All characters");
    assert.equal(kit.note(roster, "Cash Money"), "0 / 11");
    assert.equal(byClass(roster, "talent-page__grid").length, 4);
    await tick("Cash Money");
    const detail = await kit.thing(tab, "Power Strike");
    const owners = byClass(detail, "press-switch");
    assert.equal(owners.length, 5);
    await kit.flip(owners[0], true);
    assert.equal(kit.note(roster, "Power Strike"), "1 / 5");
    assert.equal(kit.isHidden(byClass(tile(roster, "Power Strike"), "talent-partial")[0]), false);
    const list = byClass(tab, "tabbed-list").find((node) => node.listeners.focusin);
    list.listeners.focusin({ target: { closest: () => tile(roster, "Power Strike") } });
    const [circle] = byClass(roster, "press-tile__switch");
    assert.equal(circle.attributes.role, "checkbox");
    assert.equal(circle.attributes["aria-checked"], "mixed");
    const before = kit.saves.length;
    await tick("Power Strike");
    assert.equal(kit.saves.length, before + 1);
    assert.equal(kit.note(roster, "Power Strike"), "5 / 5");
    assert.equal(circle.attributes["aria-checked"], "true");
    assert.equal(selected(90).length, 5);
    await tick("Power Strike");
    assert.deepEqual(selected(90), []);
    assert.equal(circle.attributes["aria-checked"], "false");
    assert.equal(selected(657).length, 11);
    assert.equal(kit.running("automation talents"), false);
    await tick("Cash Money");
});

test("a shared locked talent respects the family and name filters, including Tick all and Tick none", async () => {
    await pick("All characters");
    await pick("Warrior");
    await search("health booster");
    assert.equal(byClass(roster, "press-tile").length, 1);
    assert.equal(kit.note(roster, "Health Booster"), "0 / 6");
    await tick("Health Booster");
    const warriors = ["Lumi_Main", "Lumi_Third", "Lumi_Knight", "Lumi_Reaper", "Lumi_Berserk", "Lumi_Guard"];
    assert.deepEqual(selected(0), warriors);
    await pick("Mage");
    assert.equal(kit.note(roster, "Health Booster"), "0 / 3");
    await kit.button(tab, "Tick all").listeners.click({ preventDefault() {} });
    await idle();
    assert.equal(selected(0).length, 9);
    assert.ok(Object.values(saved()).every((ids) => ids.length === 1));
    await kit.button(tab, "Tick none").listeners.click({ preventDefault() {} });
    await settle();
    await pick("Warrior");
    await byClass(tab, "tabbed-list__yes")[0].listeners.click({});
    await idle();
    assert.equal(selected(0).length, 9, "a late confirmation cannot clear a different family");
    await pick("Mage");
    await kit.askAndConfirm(tab, "Tick none", "Clear 3 ticks for the talents shown?");
    assert.deepEqual(selected(0), warriors);
    await pick("All");
    assert.equal(kit.note(roster, "Health Booster"), "6 / 11");
    await search("");
    await pick("Lumi_Main");
    assert.equal(kit.note(tab, "Health Booster"), "Locked");
    await tile(tab, "Health Booster").listeners.click({ detail: 1, target: { closest: () => ({}) } });
    await idle();
    await pick("All characters");
    assert.equal(kit.note(roster, "Health Booster"), "5 / 11");
    assert.deepEqual(selected(0), warriors.slice(1));
});

const power = "Power Strike";
const preparePower = async () => {
    await pick("Lumi_Main");
    await pick("All characters");
    await pick("All");
    await search(power);
    const n = Number.parseInt(kit.note(roster, power), 10);
    if (n) await kit.askAndConfirm(tab, "Tick none", `Clear ${n} ticks for the talents shown?`);
    assert.equal(kit.note(roster, power), "0 / 5");
};

const holdChanges = (t, refuse) => {
    const before = kit.updates.length;
    let release;
    kit.fake.holdUpdates = new Promise((resolve) => (release = resolve));
    if (refuse) kit.fake.refuseNextUpdates = 1;
    t.after(() => {
        release();
        kit.fake.holdUpdates = null;
        kit.fake.refuseNextUpdates = 0;
    });
    return { release, started: () => until(() => kit.updates.length > before, "the first save to start") };
};

for (const refuse of [true, false]) {
    const earlier = refuse ? "a refused owner tick" : "two quick flips of one owner";
    test(`the corner fills everyone after ${earlier} still in flight`, async (t) => {
        await preparePower();
        const [owner] = byClass(await kit.thing(tab, power), "press-switch");
        const { started, release } = holdChanges(t, refuse);
        const first = kit.flip(owner, true);
        await started();
        const second = !refuse && kit.flip(owner, false);
        const fill = tick(power);
        release();
        await Promise.all([first, second, fill]);
        await idle();
        assert.equal(selected(90).length, 5);
        assert.equal(kit.note(roster, power), "5 / 5");
        assert.doesNotMatch(text(owner), /not saved|game is busy/i);
    });
}

test("a later corner click clears an earlier refusal even when both were in flight", async (t) => {
    await preparePower();
    const { started, release } = holdChanges(t, true);
    const first = tick(power);
    await started();
    const second = tick(power);
    release();
    await Promise.all([first, second]);
    await idle();
    assert.deepEqual(selected(90), []);
    assert.equal(kit.note(roster, power), "0 / 5");
});

test("Save again clears the roster's file error on the tile and in its details", async (t) => {
    await preparePower();
    kit.fake.failSave = true;
    t.after(() => (kit.fake.failSave = false));
    await tick(power);
    assert.equal(kit.note(roster, power), "Not saved");
    const detail = await kit.thing(tab, power);
    assert.match(text(detail), /disk is full/);
    kit.fake.failSave = false;
    await kit.button(detail, "Save again").listeners.click({ preventDefault() {} });
    await idle();
    assert.equal(selected(90).length, 5);
    assert.equal(kit.note(roster, power), "5 / 5");
    assert.doesNotMatch(text(detail), /disk is full/);
});

test("a missing answer and failed read-back leave the roster result unknown until Refresh", async (t) => {
    await preparePower();
    kit.fake.dropNextUpdate = true;
    kit.fake.failConfigReads = 2;
    t.after(() => (kit.fake.failConfigReads = 0));
    await tick(power);
    assert.equal(kit.note(roster, power), "May have saved");
    assert.match(text(await kit.thing(tab, power)), /may have saved/i);
    await kit.button(tab, "Refresh").listeners.click({ preventDefault() {} });
    await idle();
    assert.equal(kit.note(roster, power), "5 / 5");
});
