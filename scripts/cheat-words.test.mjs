// What a cheat does, under its name (menu/cheatWords.js): a cheat of a written world can't be without its line, a line can't
// be for a cheat that isn't there, and it stays short.
import assert from "node:assert/strict";
import { test } from "node:test";
import { captureLogger, importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { byClass, elements, text } from "./page-standards/checks.mjs";

const { CHEAT_WORDS, cheatWordsOf } = await importRepo("src/ui/menu/cheatWords.js");
const { router } = await createFakeApi();
const { store } = await loadUi(router);
globalThis.CSS = { escape: (s) => s };
await store.loadCheats();
const { SystemCheats } = await importRepo("src/ui/components/SystemCheats.js");
const { PAGE_CHEATS } = await importRepo("src/ui/menu/pageCheats.js");
const { rowCommandsOf } = await importRepo("src/ui/menu/cheatIndex.js");
const { cheatSearchEntries, searchMenu } = await importRepo("src/ui/menu/menuModel.js");

/** Whose cheats still have only their command. Take a world off once it is written; nothing goes back on. */
const NOT_WRITTEN = ["classes"];
// One line beside a page at 960 px holds about 46 letters; two are the most.
const LONGEST = 56;

const worldOf = (key) => key.split(":")[0];
const missing = (world) =>
    Object.entries(PAGE_CHEATS)
        .filter(([key]) => worldOf(key) === world)
        .flatMap(([, rows]) => rows.map((row) => row.cheat).filter((cheat) => !cheatWordsOf(cheat)));

test("every cheat of a written world says what it does", () => {
    for (const world of new Set(Object.keys(PAGE_CHEATS).map(worldOf)))
        if (!NOT_WRITTEN.includes(world))
            assert.deepEqual(missing(world), [], `write their lines in src/ui/menu/cheatWords.js (world ${world})`);
});

test("a world with all its lines is off the list of those still to write", () => {
    for (const world of NOT_WRITTEN)
        assert.ok(missing(world).length, `every cheat of ${world} has its line: take it off NOT_WRITTEN`);
});

test("every line is for a cheat that exists", () => {
    // The list has one entry per pack ("buy bun_a"), but the words belong to their shared row ("buy").
    const cheats = new Set(rowCommandsOf(store.data.cheats));
    assert.deepEqual(
        Object.keys(CHEAT_WORDS).filter((command) => !cheats.has(command)),
        []
    );
});

test("menu search keeps each row's line even when the command has its own label", () => {
    const entries = cheatSearchEntries(store.data.cheats, {});
    const descriptions = new Map(entries.map(({ command, description }) => [command, description]));
    for (const [command, { line }] of Object.entries(CHEAT_WORDS))
        assert.ok(descriptions.get(command)?.includes(line), command);
    const matches = searchMenu(entries, "this character's card presets");
    assert.ok(matches.some((entry) => entry.command === "wide cardcopy" && entry.mentions));
});

test("a line is one short plain sentence or two", () => {
    for (const [command, { line, stays = "", more = [] }] of Object.entries(CHEAT_WORDS)) {
        assert.ok(line, `${command} has no line`);
        for (const each of [line, stays])
            assert.ok(each.length <= LONGEST, `${command}: ${each.length} letters, ${LONGEST} at most: "${each}"`);
        for (const each of [line, ...(stays ? [stays] : []), ...more]) {
            assert.match(each, /^[A-Z].*[.]$/, `${command}: "${each}"`);
            assert.doesNotMatch(each, /[\u2013\u2014!]/, `${command}: no dash or "!": "${each}"`);
        }
        assert.ok(!line.includes(command), `${command}: its command stands in its details`);
    }
});

const panelOf = (system, world = 3) => {
    const content = globalThis.document.createElement("div");
    globalThis.document.body.append(content);
    const panel = SystemCheats({ world, system, id: `${world}:${system}` }, content);
    // Only what stands on the page follows its values (VanJS lets go of the rest).
    globalThis.document.body.append(panel);
    return panel;
};
const rowOf = (panel, cheat) => elements(panel).find((node) => node.attributes["data-cheat"] === cheat);
const wordsIn = (row, name) => text(byClass(row, `account-row__${name}`)[0]);

test("a row says what the cheat does, its details the rest, how strong it is and its command", async () => {
    const row = rowOf(panelOf("Library"), "w3 bookcap");
    const words = cheatWordsOf("w3 bookcap");
    assert.equal(wordsIn(row, "name"), words.line);
    assert.equal(wordsIn(row, "note"), words.stays);
    assert.ok(!text(row).includes("w3 bookcap"), "the command isn't on the row");
    assert.equal(row.attributes["data-search"], "w3 bookcap", "the page's search still finds it by the command");

    const panel = panelOf("Refinery");
    byClass(rowOf(panel, "w3 refineryspeed"), "row-opener")[0].listeners.click();
    const [pane] = byClass(panel, "strength-pane");
    await until(() => byClass(pane, "strength__row").length, "how strong it is");
    const said = text(pane);
    const places = [cheatWordsOf("w3 refineryspeed").line, "Refinery cycles", "w3 refineryspeed"].map((part) =>
        said.lastIndexOf(part)
    );
    assert.ok(places[0] >= 0 && places[0] < places[1] && places[1] < places[2], said);
});

test("Run carries the save note on permanent commands", () => {
    for (const [world, system, command] of [
        [1, "Anvil", "unlock storagecrafting"],
        [2, "Arcade Shop", "jackpot"],
        [2, "Killroy", "w2 killroyreset"],
        [2, "Islands", "unlock islands"],
        [3, "Construction", "unlock construct"],
        [5, "Hole", "w5 lanternreset"],
        [7, "Research", "fix_magnifier"],
        ["account", "Cards", "wide cardcopy"],
        ["account", "Event Shop", "unlock eventshop"],
    ]) {
        const row = rowOf(panelOf(system, world), command);
        const [run] = byClass(row, "system-cheats__run");
        const note = wordsIn(row, "note");
        assert.ok(note && run.attributes["aria-label"].includes(note), command);
        assert.equal(byClass(row, "has-save-note").length, 1, command);
    }
});

test("commands with values keep their fields and save notes above Run", () => {
    for (const [world, system, command, field] of [
        [4, "Laboratory", "w4 chips", "value-fields"],
        [4, "Cooking", "w4 ribbon", "system-cheats__value"],
        [5, "Hole", "w5 jargems", "value-fields"],
        [6, "Sneaking", "w6 ninjaItem", "system-cheats__value"],
        ["account", "Bundles", "buy", "value-fields"],
        ["account", "Bundles", "unbuy", "value-fields"],
        ["account", "Daily Gifts", "giftcode", "system-cheats__value"],
        ["account", "Daily Gifts", "giftbox", "system-cheats__value"],
    ]) {
        const row = rowOf(panelOf(system, world), command);
        const [run] = byClass(row, "system-cheats__run");
        const note = wordsIn(row, "note");
        assert.ok(note && run.attributes["aria-label"].includes(note), command);
        assert.equal(byClass(row, field).length, 1, command);
        assert.deepEqual(byClass(row, "has-save-note"), [], "Run stays with the fields");
    }
});

test("Buy and Un-buy offer the same packs and each runs with its own selection", async (t) => {
    const panel = panelOf("Bundles", "account");
    const picker = (command) => {
        const row = rowOf(panel, command);
        const [field] = byClass(row, "value-fields__choice");
        const [run] = byClass(row, "system-cheats__run");
        const names = elements(row)
            .filter((node) => node.nodeName === "option")
            .map((node) => node.attributes.value);
        return {
            names,
            pick: (value) => field.listeners.input({ target: { value } }),
            run: () => run.listeners.click({ currentTarget: run }),
        };
    };
    const buy = picker("buy");
    const unbuy = picker("unbuy");
    assert.ok(buy.names.includes("Lava Supporter Pack"));
    assert.deepEqual(unbuy.names, buy.names);
    const actions = [];
    const { executeCheat } = store;
    t.after(() => (store.executeCheat = executeCheat));
    store.executeCheat = async (action) => {
        actions.push(action);
        return { ok: true, message: "Done." };
    };
    await unbuy.run();
    unbuy.pick("No such pack");
    await unbuy.run();
    assert.deepEqual(actions, []);
    buy.pick("bun_b");
    unbuy.pick("Lava Supporter Pack");
    await unbuy.run();
    await buy.run();
    unbuy.pick("bun_b");
    await unbuy.run();
    assert.deepEqual(actions, ["unbuy bun_a", "buy bun_b", "unbuy bun_b"]);
});

test("the Summoning unit picker changes draws without a permanent save note", () => {
    const row = rowOf(panelOf("Summoning", 6), "w6 sumunit");
    assert.equal(wordsIn(row, "name"), cheatWordsOf("w6 sumunit").line);
    assert.equal(byClass(row, "value-fields").length, 1);
    assert.equal(byClass(row, "system-cheats__run").length, 1);
    assert.deepEqual(byClass(row, "account-row__note"), []);
});

test("Set the depth runs once with the number in its field", async (t) => {
    const row = rowOf(panelOf("Spelunking", 7), "w7 spelunkdepth");
    const [field] = byClass(row, "system-cheats__value");
    const [run] = byClass(row, "system-cheats__run");
    assert.equal(field.attributes.placeholder, "Depth");
    assert.equal(field.attributes.inputmode, "decimal");
    const actions = [];
    const { executeCheat } = store;
    t.after(() => (store.executeCheat = executeCheat));
    store.executeCheat = async (action) => {
        actions.push(action);
        return { ok: true, message: "Done." };
    };
    for (const value of ["", "abc", "12", "0"]) {
        field.value = value;
        await run.listeners.click({ currentTarget: run });
    }
    assert.deepEqual(actions, ["w7 spelunkdepth 12", "w7 spelunkdepth 0"]);
});

test("a cheat still waiting for its words shows the command and keeps its strength settings", () => {
    const row = rowOf(panelOf("Compass", "classes"), "w6 windwalker");
    assert.equal(wordsIn(row, "name"), "w6 windwalker");
    assert.equal(byClass(row, "row-opener").length, 1);
});

test("a switch that fails says why, and the words stay", async (t) => {
    captureLogger(t);
    const row = rowOf(panelOf("Library"), "w3 book");
    const { executeCheat } = store;
    t.after(() => (store.executeCheat = executeCheat));
    store.executeCheat = async () => ({ ok: false, message: "Open the town first." });
    const flip = () => elements(row).find((node) => node.attributes.role === "switch");
    await until(flip, "its switch");
    void flip().listeners.change({ target: { checked: true } });
    await until(() => text(byClass(row, "system-cheats__said")[0]).includes("Open the town first"), "the reason");
    assert.equal(wordsIn(row, "name"), cheatWordsOf("w3 book").line);
});
