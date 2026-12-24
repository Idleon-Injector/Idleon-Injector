// The 3.0.0 menu freeze: Home's Autostart asked, for every startup cheat on every row, which cheat it runs by scanning
// the whole cheat list (about 9,500 entries in game), and the list's items were reactive, so every scan read thousands of
// states. With 20 startup cheats each menu open and page change froze the menu for 6-8 s on Steam. These count work,
// not time, so a slow or fast machine can't hide a regression.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store } = await loadUi(router);
const { default: vanX } = await importRepo("src/ui/vendor/van-x-0.6.3.js");
const { PAGE_CHEATS, startupEntry } = await importRepo("src/ui/menu/pageCheats.js");
const { SystemCheats, useCheatsConfig } = await importRepo("src/ui/components/SystemCheats.js");
const { HomeLists } = await importRepo("src/ui/components/HomeLists.js");

const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
/** `list` with every read of an item counted in `reads.n`. */
const countedList = (list, reads) =>
    new Proxy(list, {
        get(target, key, receiver) {
            if (typeof key === "string" && /^\d+$/.test(key)) reads.n++;
            return Reflect.get(target, key, receiver);
        },
    });
/** Cheat states ("w1 anvil" -> { w1: { anvil: true } }) that count each walk of them in `walks.n`. */
const countedStates = (commands, walks) => {
    const states = {};
    for (const command of commands) {
        const [group, name] = command.split(" ");
        (states[group] ??= {})[name] = true;
    }
    return vanX.noreactive(
        new Proxy(states, {
            ownKeys(target) {
                walks.n++;
                return Reflect.ownKeys(target);
            },
        })
    );
};
// Every page's cheats panel (114 rows) and Home, as a player who has opened them all.
const twoWords = Object.values(PAGE_CHEATS)
    .flat()
    .map((row) => row.cheat)
    .filter((command) => command.split(" ").length === 2);
let rendered = false;
const renderAll = () => {
    if (rendered) return;
    rendered = true;
    for (const key of Object.keys(PAGE_CHEATS)) {
        const [world, system] = key.split(":");
        SystemCheats({ world, system, id: key }, globalThis.document.createElement("div"));
    }
    HomeLists(useCheatsConfig());
};

test("the cheat list's items stay plain objects, not reactive states", async () => {
    await store.loadCheats();
    assert.ok(store.data.cheats.length > 0, "the fake game lists cheats");
    assert.equal(vanX.stateFields(store.data.cheats), undefined, "the list itself isn't reactive");
    assert.equal(vanX.stateFields(store.data.cheats[0]), undefined, "an item isn't reactive");
});

test("a startup entry finds its cheat without reading the list again", () => {
    const list = [{ value: "multiply" }, { value: "multiply damage", needsParam: true }, { value: "w4 chips" }];
    for (let i = 0; i < 9500; i++) list.push({ value: `drop Item${i}`, needsParam: true });
    let reads = 0;
    const counted = new Proxy(list, {
        get(target, key, receiver) {
            if (typeof key === "string" && /^\d+$/.test(key)) reads++;
            return Reflect.get(target, key, receiver);
        },
    });
    startupEntry("godlike", counted); // the first call reads the list once, to index it
    reads = 0;
    for (let i = 0; i < 20; i++) startupEntry(`drop Item${i * 7} 5`, counted);
    assert.equal(reads, 0, "later entries are looked up, not scanned");
});

test("a startup entry still splits off the longest command it starts with", () => {
    const list = [
        { value: "multiply" },
        { value: "multiply damage", needsParam: true },
        { value: "w4" },
        { value: "w4 chips" },
        { value: "w4 chips", needsParam: true, message: "a second, later copy" },
    ];
    assert.deepEqual(startupEntry("multiply damage 3", list), {
        command: "multiply damage",
        value: "3",
    });
    assert.deepEqual(startupEntry("multiply", list), { command: "multiply", value: null });
    const chips = startupEntry("w4 chips 5", list);
    assert.deepEqual(chips, { command: "w4 chips 5", value: null }, "of two equal commands the first wins");
    assert.deepEqual(startupEntry("not a command", list), { command: "not a command", value: null });
    assert.deepEqual(startupEntry({ odd: 1 }, list), { command: '{"odd":1}', value: null });
});

test("a cheat click works out the cheats that are on once, not once per row", async () => {
    await store.loadCheats();
    renderAll();
    const walks = { n: 0 };
    const on = twoWords.slice(0, 20);
    store.data.activeCheatStates = countedStates(on, walks);
    await settle();
    assert.ok(store.isCheatOn(on[0]), "a cheat that is on reads as on");
    assert.ok(!store.isCheatOn(twoWords[25]), "one that is off reads as off");
    assert.deepEqual(store.getActiveCheats().sort(), [...on].sort());
    walks.n = 0;
    for (let i = 0; i < 4; i++) {
        store.data.activeCheatStates = countedStates(i % 2 ? on : [...on, twoWords[25]], walks);
        await settle();
    }
    // Every row asked; the states were walked once per broadcast (114 panel rows and Home's walked them 500 times).
    assert.equal(walks.n, 4);
});

test("with 9,500 cheats, a cheat click or a page change reads none of the list", async () => {
    const reads = { n: 0 };
    const walks = { n: 0 };
    const list = [...store.data.cheats];
    for (const command of twoWords)
        if (!list.some((cheat) => cheat.value === command)) list.push({ value: command, toggle: true });
    for (let i = 0; i < 9500; i++) list.push({ value: `drop Item${i}`, needsParam: true, message: `Item ${i}` });
    store.data.cheats = vanX.noreactive(countedList(list, reads));
    renderAll();
    const on = twoWords.slice(0, 20);
    store.data.activeCheatStates = countedStates(on, walks);
    await settle(50);
    reads.n = 0;
    // A cheat turned on and off: Home adds its row and takes it away, the panels' switches follow.
    for (let i = 0; i < 4; i++) {
        store.data.activeCheatStates = countedStates(i % 2 ? on : [...on, twoWords[25]], walks);
        await settle();
    }
    assert.equal(reads.n, 0, "a broadcast looks cheats up, it doesn't scan the list");
    // Home reads the startup cheats and pins again on each page change (Pin a cheat lists every command).
    for (let i = 0; i < 3; i++) {
        store.app.menuPage = `freeze ${i}`;
        await settle(50);
    }
    assert.equal(reads.n, 0, "a page change reads none of the list");
});
