// The cheats a player starred in 2.5.3 (localStorage.favoriteCheats) become pins the first time 3.0's menu starts. A star
// with a value pins the command that takes it, a star 3.0 has no cheat for is left out, a pin isn't doubled, and the
// stars go only once the save worked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
// The next `failSaves` file saves fail, as a locked config.custom.js does.
let failSaves = 0;
let saves = 0;
const save = router.routes.POST.get("/api/config/save");
router.routes.POST.set("/api/config/save", async (req, res) => {
    saves++;
    if (failSaves > 0) {
        failSaves--;
        return res.status(500).json({ error: "The config file is locked" });
    }
    return save(req, res);
});
await loadUi(router);
const { fetchConfig, saveConfigPart } = await importRepo("src/ui/services/api.js");
const { pins, takePins, takeStars } = await importRepo("src/ui/menu/pins.js");

const filePins = async () => (await fetchConfig()).injectorConfig.pinnedCheats ?? [];
const startWith = async (stars, pinned = []) => {
    takePins((await saveConfigPart(() => ({ injectorConfig: { pinnedCheats: pinned } }))).config);
    if (stars === undefined) localStorage.removeItem("favoriteCheats");
    else localStorage.setItem("favoriteCheats", typeof stars === "string" ? stars : JSON.stringify(stars));
    saves = 0;
};

test("starred cheats become pins, and the stars go", async () => {
    await startWith(["godlike crit", "godlike reach"]);
    await takeStars();
    assert.deepEqual(await filePins(), ["godlike crit", "godlike reach"]);
    assert.deepEqual(pins.val, ["godlike crit", "godlike reach"], "Pinned shows them without a reload");
    assert.equal(localStorage.getItem("favoriteCheats"), null);
});

test("a cheat already pinned isn't pinned twice, and a pin keeps its place", async () => {
    await startWith(["godlike reach", "godlike crit", "godlike crit"], ["godlike reach"]);
    await takeStars();
    assert.deepEqual(await filePins(), ["godlike reach", "godlike crit"]);
});

test("a second start does nothing", async () => {
    await startWith(["godlike crit"]);
    await takeStars();
    await takeStars();
    assert.equal(saves, 1);
    assert.deepEqual(await filePins(), ["godlike crit"]);
});

test("a star with a value pins the command that takes it; one 3.0 doesn't have is left out", async () => {
    await startWith(["godlike speed 5", "drop item0 3", "drop item1", "godlike nothingnew", "w9 gone", 7, ""]);
    await takeStars();
    assert.deepEqual(await filePins(), ["godlike speed", "drop"]);
    assert.equal(localStorage.getItem("favoriteCheats"), null);
});

test("stars 3.0 has no cheat for save nothing and still go", async () => {
    await startWith(["w9 gone"]);
    await takeStars();
    assert.equal(saves, 0);
    assert.deepEqual(await filePins(), []);
    assert.equal(localStorage.getItem("favoriteCheats"), null);
});

test("a failed save keeps the stars for the next start", async () => {
    await startWith(["godlike crit"]);
    failSaves = 1;
    await takeStars();
    assert.deepEqual(await filePins(), []);
    assert.deepEqual(pins.val, [], "Pinned shows the file's pins");
    assert.equal(localStorage.getItem("favoriteCheats"), '["godlike crit"]');
    await takeStars();
    assert.deepEqual(await filePins(), ["godlike crit"]);
    assert.equal(localStorage.getItem("favoriteCheats"), null);
});

test("no stars, or stars that aren't a list, do nothing", async () => {
    for (const stars of [undefined, "not json", '"godlike crit"', "{}", "null", "[]"]) {
        await startWith(stars);
        await takeStars();
        assert.equal(saves, 0, `${stars}`);
        assert.deepEqual(await filePins(), []);
    }
});

test("a browser that won't give its storage does nothing", async () => {
    await startWith(["godlike crit"]);
    const storage = globalThis.localStorage;
    Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        get() {
            throw new Error("Access is denied");
        },
    });
    try {
        await takeStars();
    } finally {
        Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
    }
    assert.equal(saves, 0);
});
