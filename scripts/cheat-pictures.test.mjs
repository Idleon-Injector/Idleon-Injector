// What stands before each cheat's name (menu/cheatPictures.js): the game's picture of the very thing the cheat is about,
// or a line icon that says what it does. Two cheats may share one; none may have a stand-in.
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
const { cheatSearchEntries } = await importRepo("src/ui/menu/menuModel.js");
const { isLeftover } = await importRepo("src/ui/menu/valueCommands.js");
const { hasPicture } = await importRepo("src/ui/services/pagePictures.js");
const { fetchCheatsData } = await importRepo("src/ui/services/api.js");
const { Icons } = await importRepo("src/ui/assets/icons.js");

const lineOf = (command) => {
    const { picture, drawing } = cheatPicture(command);
    return picture ? null : drawing;
};

test("every cheat of the game's list has a picture or a line icon of its own", async () => {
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

test("each picture is one the game can give, and each line icon is drawn", () => {
    for (const command of [...Object.keys(CHEAT_PICTURES), ...Object.keys(CHEAT_NAMES), ...Object.keys(AUTOMATIONS)]) {
        const { picture, drawing } = cheatPicture(command);
        if (picture) assert.ok(hasPicture(picture), command);
        else assert.ok(Icons.System({ name: drawing }), `${command}: no drawing "${drawing}"`);
    }
});

// The game's things that are no sign of a cheat: stamps, foods, trophies. A quest item, a material or a piece of gear is
// one only where the cheat is about that very item, named here.
const THE_THING = {
    "unlock teleports": "item:Quest67", // Bottled World: what a teleport costs
    "minigame valentine": "item:Quest40", // Choco Box
    "w7 fastclusters": "item:Quest110", // Zenith Cluster
    keychain: "item:EquipmentKeychain5",
};
test("no stamp, food, trophy, quest item or gear stands in for a cheat", () => {
    const standIns = Object.entries(CHEAT_PICTURES).filter(
        ([command, picture]) =>
            /^item:(Stamp|Food|Trophy|Quest|Equipment|Craft|MaxCap|Desert|Snow|Grass)/.test(picture) &&
            THE_THING[command] !== picture
    );
    assert.deepEqual(standIns, []);
});

test("an icon says what the cheat does: every wipe the trash, every free thing the tag or the thing itself", () => {
    for (const command of Object.keys(CHEAT_PICTURES).filter((each) => /^wipe /.test(each)))
        assert.equal(lineOf(command), command === "wipe overpurchases" ? "Fix" : "Wipe", command);
    assert.equal(lineOf("drop"), "Drop");
    assert.equal(lineOf("multiply drop"), "More");
    assert.equal(lineOf("godlike hitchance"), "Sure");
    assert.equal(cheatPicture("w1 owl").picture, "Orion");
});

test("a command that ends in a thing has that thing's picture, one of no list its page's or the cheats' drawing", () => {
    assert.deepEqual(cheatPicture("drop Copper"), { picture: "item:Copper", drawing: "Drop" });
    assert.equal(cheatPicture("bags on InvBag3").picture, "item:InvBag3");
    assert.equal(cheatPicture("spawn mushG").picture, "mob:mushG");
    assert.equal(cheatPicture("map openall").picture, "Map");
    assert.deepEqual(cheatPicture("brand new"), { picture: null, drawing: "Cheats" });
});

test("the search leaves out the game's leftovers and nothing else", () => {
    const cheat = (value, message) => ({ value, message, needsParam: true });
    const leftovers = [
        cheat("drop Blank", "ERROR"),
        cheat("drop null", "NULL"),
        cheat("drop W6item0", "Error Item"),
        cheat("drop CraftMat15", "Filler"),
        cheat("drop Quest8", "Filler bc I messed up"),
        cheat("drop FillerMaterial", "Not Yet"),
        cheat("nomore CardsD12", "_"),
        cheat("spawn behemoth", "Error"),
    ];
    // Real ones with odd names, and an item the game gives no name.
    const real = [
        cheat("drop Quest13", "Empty Box"),
        cheat("drop Refinery6", "Nullo Salt"),
        cheat("drop Weight11", "Not Dynamite"),
        cheat("drop CardsG2", "TV"),
        cheat("drop Odd", ""),
        cheat("wide mtx", "Error"),
    ];
    assert.deepEqual([...leftovers, ...real].filter(isLeftover), leftovers);
    const found = cheatSearchEntries([...leftovers, ...real], {}, null).map(({ command }) => command);
    assert.deepEqual(
        found.filter((command) => leftovers.some(({ value }) => value === command)),
        []
    );
    for (const { value } of real) assert.ok(found.includes(value), value);
});
