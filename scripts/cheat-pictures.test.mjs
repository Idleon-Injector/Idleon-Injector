// Each cheat's picture (menu/cheatPictures.js): every cheat the menu names has one of its own, no two share one, and none
// has an automation's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
await loadUi(router);
globalThis.window ??= {};
const { CHEAT_PICTURES, cheatPicture } = await importRepo("src/ui/menu/cheatPictures.js");
const { AUTOMATIONS } = await importRepo("src/ui/menu/automations.js");
const { rowCommandsOf } = await importRepo("src/ui/menu/cheatIndex.js");
const { CHEAT_NAMES } = await importRepo("src/ui/menu/cheatNames.js");
const { hasPicture } = await importRepo("src/ui/services/pagePictures.js");
const { fetchCheatsData } = await importRepo("src/ui/services/api.js");

const pictureOf = (command) => cheatPicture(command).picture;

test("no two cheats share a picture, and none has an automation's", () => {
    const wearer = new Map();
    for (const command of [...Object.keys(AUTOMATIONS), ...Object.keys(CHEAT_PICTURES)]) {
        const picture = pictureOf(command);
        assert.equal(wearer.get(picture), undefined, `${command} has ${wearer.get(picture)}'s picture`);
        wearer.set(picture, command);
    }
});

test("every cheat of the game's list has a picture of its own", async () => {
    const own = (command) =>
        command
            .split(" ")
            .map((_, i, words) => words.slice(0, i + 1).join(" "))
            .some((cheat) => cheat in CHEAT_PICTURES || cheat in AUTOMATIONS);
    assert.deepEqual(
        rowCommandsOf(await fetchCheatsData()).filter((command) => !own(command)),
        []
    );
});

test("a longer command has its cheat's picture; one of no table its page's, its world's, or the one for the rest", () => {
    assert.equal(pictureOf("map openall"), "Map");
    assert.equal(pictureOf("w3 newcheat"), "World 3");
    assert.equal(pictureOf("brand new"), "item:Quest120");
    for (const command of Object.keys(CHEAT_NAMES)) assert.ok(hasPicture(pictureOf(command)), command);
});
