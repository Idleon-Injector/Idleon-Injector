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
const { startupEntry } = await importRepo("src/ui/menu/pageCheats.js");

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
        cheat: list[1],
    });
    assert.deepEqual(startupEntry("multiply", list), { command: "multiply", value: null, cheat: list[0] });
    assert.equal(startupEntry("w4 chips", list).cheat, list[3], "of two equal commands the first wins");
    assert.deepEqual(startupEntry("not a command", list), { command: "not a command", value: null, cheat: null });
    assert.deepEqual(startupEntry({ odd: 1 }, list), { command: '{"odd":1}', value: null, cheat: null });
});
