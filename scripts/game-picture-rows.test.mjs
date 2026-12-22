// The game's pictures on the pages' rows (GamePicture), on the fake game with stand-in pictures: no game picture is ever
// in the repo or its tests.
// The game's pictures on Stamps, Library, Royal Armory and Worlds 3, 4 and 6 (GamePicture), on the fake game with
// stand-in pictures: no game picture is ever in the repo or its tests.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

// An automation page keeps a timer; it must not keep this file running.
const setIntervalReal = globalThis.setInterval;
globalThis.setInterval = (...args) => setIntervalReal(...args).unref();
const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 0);
const { art } = await importRepo("src/ui/services/gamePictures.js");

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const value = (attr) => (typeof attr === "function" ? attr() : attr) ?? "";
const byClass = (root, name) =>
    elements(root).filter((node) => String(value(node.attributes?.class)).split(" ").includes(name));
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const click = (node) => node.listeners.click({ preventDefault() {}, stopPropagation() {}, clientX: 0, clientY: 0 });

const allRowsOf = (root) => byClass(root, "account-row").filter((row) => byClass(row, "game-picture").length);
// The open tab's: a closed tab's may wait for their pictures until it opens.
const rowsOf = (root) => {
    const closed = new Set(byClass(root, "account-page-pane--hidden").flatMap((pane) => byClass(pane, "account-row")));
    return allRowsOf(root).filter((row) => !closed.has(row));
const rowsOf = (root) => byClass(root, "account-row").filter((row) => byClass(row, "game-picture").length);
// The open tab's: another tab's pictures wait until it opens.
const openRows = (root) => {
    const hidden = new Set(byClass(root, "account-page-pane--hidden").flatMap(rowsOf));
    return rowsOf(root).filter((row) => !hidden.has(row));
};
const box = (row) => byClass(row, "game-picture")[0];
const shows = (row) => !value(box(row).attributes.hidden);
const drawn = (row) => value(byClass(row, "game-picture__art")[0].attributes.src);
const rowNamed = (root, name) => rowsOf(root).find((row) => text(byClass(row, "account-row__info")[0]).includes(name));

// The game's helper, wrapped so a test sees what was asked and (with `pictures`) answers with 10x10 stand-ins. A name
// in `missing` has no picture; one in `blank` has a file with nothing painted. `gate` holds the answers back.
const real = {
    helper: game.page.getGamePictures,
    create: globalThis.document.createElement,
    image: globalThis.Image,
    fetch: globalThis.fetch,
};
const askGame = ({ pictures = true, missing = [], blank = [], gate = null }) => {
    const asked = [];
    const strips = new Map();
    game.page.getGamePictures = (kind, names) => {
        if (kind === "page" || kind === "town") return null; // the pages' own pictures, beside their titles
        asked.push([kind, ...names]);
        if (!pictures) return null;
        const png = `data:image/png;base64,${Buffer.from(`${kind}:${names.join(",")}`).toString("base64")}`;
        strips.set(
            png,
            names.map((name) => `${kind}:${name}`)
        );
        return {
            png,
            pictures: names.map((name, i) => (missing.includes(name) ? null : { x: i * 10, width: 10, height: 10 })),
        };
    };
    if (gate)
        globalThis.fetch = async (url, options) => {
            if (String(url).includes("/game/pictures")) await gate;
            return real.fetch(url, options);
        };
    globalThis.Image = class {
        decode() {
            return Promise.resolve();
        }
    };
    globalThis.document.createElement = (name) => {
        const node = real.create(name);
        if (name !== "canvas") return node;
        node.getContext = () => ({
            drawImage: (source, sx) => (node.thing = source.thing ?? strips.get(source.src)[sx / 10]),
            getImageData: (x, y, w, h) => ({
                data: new Uint8ClampedArray(w * h * 4).fill(blank.includes(node.thing.split(":")[1]) ? 0 : 255),
            }),
            clearRect: () => {},
        });
        node.toDataURL = () => `painted:${node.thing}`;
        return node;
    };
    return asked;
};
// The pictures stay in the menu's memory for its session: each test starts with none.
afterEach(() => {
    game.page.getGamePictures = real.helper;
    globalThis.document.createElement = real.create;
    globalThis.Image = real.image;
    globalThis.fetch = real.fetch;
    art.clear();
});

const open = async (file, tab) => {
    const root = (await importRepo(file)).default.component();
    if (tab) {
        await until(() => button(root, tab), `the ${tab} tab`);
        click(button(root, tab));
    }
    const ready = () =>
        rowsOf(root).length > 0 &&
        !byClass(root, "account-page-shell__body").some((n) =>
            String(value(n.attributes.class)).includes("is-hidden-until-ready")
        );
    await until(ready, `${file} ${tab ?? ""} to load`);
    return root;
};

const STAMPS = "src/ui/pages/world-1/stamps/stamps.js";
const LIBRARY = "src/ui/pages/world-3/library/library.js";
const ARMORY = "src/ui/pages/classes/royal-armory/royal-armory.js";
const FARMING = "src/ui/pages/world-6/farming/farming.js";
const SNEAKING = "src/ui/pages/world-6/sneaking/1-sneaking.js";
const SUMMONING = "src/ui/pages/world-6/summoning/1-summoning.js";
const TABS = [
    [STAMPS, undefined, "item"],
    [LIBRARY, undefined, "talent"],
    [ARMORY, "Resources", "royal"],
    [ARMORY, "Nodes", "royal"],
    ["src/ui/pages/world-4/cooking/2-meals.js", undefined, "meal"],
    ["src/ui/pages/world-4/cooking/4-spices.js", undefined, "spice"],
    ["src/ui/pages/account/upgrade-vault/upgrade-vault.js", undefined, "vault"],
    ["src/ui/pages/account/event-shop/event-shop.js", undefined, "event-shop"],
    ["src/ui/pages/account/storage/2-bags-chests.js", "Bags", "item"],
    ["src/ui/pages/account/storage/2-bags-chests.js", "Chests", "item"],
    ["src/ui/pages/account/player/1-levels.js", undefined, "class"],
    ["src/ui/pages/account/player/2-attire-rack.js", "Outfit bonuses", "item"],
    ["src/ui/pages/account/task-board/tasks.js", "Achievements", "task"],
    ["src/ui/pages/account/ballot-meritocracy/ballot-meritocracy.js", "Ballot", "ballot"],
    ["src/ui/pages/account/ballot-meritocracy/ballot-meritocracy.js", "Meritocracy", "meritocracy"],
    ["src/ui/pages/automation/upgrade-vault/upgrade-vault.js", undefined, "vault"],
    ["src/ui/pages/automation/masterclasses/masterclasses.js", "Compass", "compass"],
    ["src/ui/pages/classes/grimoire/1-grimoire.js", "Upgrades", "grimoire"],
    ["src/ui/pages/classes/compass/compass.js", "Elemental", "compass"],
    ["src/ui/pages/classes/compass/compass.js", "Nomadic", "compass"],
    ["src/ui/pages/classes/tesseract/tesseract.js", "Upgrades", "tesseract"],
    [ARMORY, "Upgrades", "armory"],
    [ARMORY, "Royal Statues", "royal-statue"],
    ["src/ui/pages/world-3/atom-collider/atom-collider.js", undefined, "atom"],
    ["src/ui/pages/world-3/prayers/prayers.js", undefined, "prayer"],
    ["src/ui/pages/world-3/construction/1-buildings.js", undefined, "building"],
    ["src/ui/pages/world-3/refinery/refinery.js", undefined, "item"],
    ["src/ui/pages/world-3/refinery/refinery.js", "Synthesis", "item"],
    ["src/ui/pages/world-3/worship/worship.js", undefined, "item"],
    ["src/ui/pages/world-3/armor-smithy/armor-smithy.js", undefined, "item"],
    ["src/ui/pages/world-3/traps/traps.js", undefined, "item"],
    ["src/ui/pages/world-3/salt-lick/salt-lick.js", undefined, "item"],
    [FARMING, "Crop Depot", "crop"],
    [FARMING, "Market", "crop"],
    [FARMING, "Exotic Market", "crop"],
    [FARMING, "Land Rank", "land-rank"],
    [FARMING, "Stickers", "sticker"],
    [SNEAKING, "Ninja Knowledge", "ninja-upgrade"],
    [SNEAKING, "Jade Emporium", "jade-upgrade"],
    [SNEAKING, "Charms", "charm"],
    [SUMMONING, "Upgrades", "summon-upgrade"],
    [SUMMONING, "Essence", "essence"],
    ["src/ui/pages/world-6/beanstalk/beanstalk.js", undefined, "item"],
];

for (const [file, tab, kind] of TABS) {
    const page = `${file.split("/").pop()}${tab ? ` ${tab}` : ""}`;

    test(`${page}: without pictures from the game no row shows a box, and one strip is all that's asked`, async () => {
        const seen = askGame({ pictures: false });
        const root = await open(file, tab);
        assert.equal(rowsOf(root).filter(shows).length, 0);
        // Stamps' own picture, beside its title, is a stamp too, asked on its own.
        const strips = () => seen.filter(([k, ...names]) => k === kind && names.length > 1).length;
        await until(() => strips() > 0, "the strip");
        assert.equal(strips(), 1);
        assert.ok(rowsOf(root).every((row) => text(byClass(row, "account-row__info")[0]).trim()));
        assert.equal(byClass(root, "account-row--picture").length, 0, "the save mark stays where it was");
    });

    test(`${page}: every row shows its own picture; the first are in before the rows show`, async () => {
        const asked = askGame({});
        const root = await open(file, tab);
        const rows = openRows(root);
        assert.ok(rows.length);
        assert.equal(rows.filter(shows).length, rows.length, "each row has its box from the start");
        // A row of one value makes room for its save mark on a phone (account.css); a node's table row has its own.
        const has = (row, name) => String(value(row.attributes.class)).split(" ").includes(name);
        assert.ok(rows.every((row) => has(row, "account-row--picture") !== has(row, "value-row")));
        await until(() => rows.every((row) => drawn(row).startsWith(`painted:${kind}:`)), "every picture");
        assert.ok(asked.every((batch) => batch.length - 1 <= 40));
        const names = asked.flatMap(([of, ...batch]) => batch.map((name) => `${of}:${name}`));
        assert.equal(new Set(names).size, names.length, "each picture asked once");
    });
}

test("each row's picture is its own: a stamp by its place, a talent by its number, a node by its resource", async () => {
    askGame({});
    const stamps = await open(STAMPS);
    await until(() => rowsOf(stamps).every((row) => drawn(row).startsWith("painted:")), "the stamps");
    assert.equal(drawn(rowNamed(stamps, "Heart Stamp")), "painted:item:StampA2");
    assert.equal(value(box(rowNamed(stamps, "Heart Stamp")).attributes["aria-hidden"]), "true");
    // 10x10 at the area of a 46.5 px square, in the 48 px box.
    assert.match(
        value(box(rowNamed(stamps, "Heart Stamp")).attributes.style),
        /^--picture-box: 48px; --picture-w: 4[67]/
    );

    const nodes = await open(ARMORY, "Nodes");
    const raw = game.gga.CustomLists.h.RoyalResources;
    const wanted = raw.map((node) => Number(node[3])).filter((resource) => resource >= 0);
    const shown = rowsOf(nodes)
        .filter((row) => /^Node \d+$/.test(text(byClass(row, "account-row__name")[0])))
        .map((row) => Number(drawn(row).split(":")[2]));
    assert.deepEqual(shown, wanted);
});

test("a stamp the game has no picture of, or a blank one, shows no box; Refresh asks for the missing one only", async () => {
    const asked = askGame({ missing: ["StampA3"], blank: ["StampA4"] });
    // Another screen scale, so the stamps painted by the tests above are painted again.
    globalThis.window.devicePixelRatio = 2;
    const root = await open(STAMPS);
    const every = () => allRowsOf(root).every((row) => !shows(row) || drawn(row).startsWith("painted:"));
    await until(every, "every picture");
    const without = allRowsOf(root).filter((row) => !shows(row));
    assert.deepEqual(
        without.map((row) => text(byClass(row, "account-row__name")[0])),
        ["Mana Stamp", "Tomahawk Stamp"]
    );

    // While the game is asked again the row keeps its look; with the picture in, it gets its box.
    let answer;
    const before = asked.length;
    const again = askGame({ gate: new Promise((resolve) => (answer = resolve)) });
    click(button(root, "Refresh"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(!shows(rowNamed(root, "Mana Stamp")), "no empty box while the answer is on its way");
    answer();
    await until(() => shows(rowNamed(root, "Mana Stamp")), "the picture");
    // The menu asks for its own pictures again too, on a timer.
    const stamps = again.filter(([, name]) => name.startsWith("Stamp"));
    assert.deepEqual([asked.length, stamps], [before, [["item", "StampA3"]]]);
});

test("Library: another class's talents bring their own pictures, and only the new ones are asked", async () => {
    const asked = askGame({});
    const root = await open(LIBRARY);
    await until(() => rowsOf(root).every((row) => drawn(row).startsWith("painted:")), "every picture");
    const first = new Set(asked.flatMap(([, ...names]) => names));
    const was = game.gga.CharacterClass;
    asked.length = 0;
    try {
        game.gga.CharacterClass = was === 8 ? 20 : 8;
        click(button(root, "Refresh"));
        await until(() => asked.length > 0, "the new talents to be asked");
        await until(
            () => rowsOf(root).every((row) => shows(row) && drawn(row).startsWith("painted:")),
            "every picture"
        );
        assert.ok(asked.flatMap(([, ...names]) => names).every((name) => !first.has(name)));
    } finally {
        game.gga.CharacterClass = was;
    }
});

test("Mobs: a picture that failed to come shows after Refresh", async () => {
    const missing = ["frogG"];
    askGame({ missing });
    const root = (await importRepo("src/ui/pages/world-4/breeding/3-pets.js")).default.component();
    const boxOf = (name) =>
        byClass(
            byClass(root, "account-row").find((row) => text(row).includes(name)),
            "monster-picture"
        )[0];
    await until(() => byClass(root, "account-row").length > 0, "the rows");
    await until(() => boxOf("Frog") && boxOf("Frog").hidden === true, "Frog without a picture");
    missing.length = 0;
    art.delete("mob:frogG");
    click(button(root, "Refresh"));
    await until(() => boxOf("Frog").hidden === false, "Frog's picture");
});

test("Mobs: only the open world's mobs are asked, eight to a strip; another world's when its tab opens", async () => {
    const asked = askGame({});
    const root = (await importRepo("src/ui/pages/world-4/breeding/3-pets.js")).default.component();
    const mobs = () => asked.filter(([kind]) => kind === "mob");
    const seen = () => new Set(mobs().flatMap(([, ...names]) => names));
    await until(() => seen().has("mushG"), "World 1's mobs");
    await until(() => byClass(root, "account-row").length > 0, "the rows");
    const before = seen();
    assert.ok(mobs().every(([, ...names]) => names.length <= 8));
    assert.ok(!before.has("jarSand"), "World 2 waits for its tab");
    click(button(root, "World 2"));
    await until(() => seen().has("jarSand"), "World 2's mobs");
    assert.equal(mobs().flatMap(([, ...names]) => names).length, seen().size, "none is asked twice");
});

test("Tables: a kitchen shows the meal it cooks, and one that cooks none keeps the picture's room", async () => {
    const kitchens = game.gga.Cooking;
    const was = kitchens.map((kitchen) => [...kitchen]);
    try {
        kitchens[0].splice(0, 2, 2, 5);
        kitchens[1].splice(0, 2, 0, 5);
        const asked = askGame({});
        const root = await open("src/ui/pages/world-4/cooking/1-tables.js");
        await until(() => drawn(rowNamed(root, "Kitchen 1")).startsWith("painted:"), "the meal");
        assert.equal(drawn(rowNamed(root, "Kitchen 1")), "painted:meal:5");
        assert.ok(shows(rowNamed(root, "Kitchen 2")), "its room stays");
        assert.ok(drawn(rowNamed(root, "Kitchen 2")).startsWith("data:image/gif"), "with nothing in it");
        assert.ok(asked.some(([kind, ...names]) => kind === "meal" && names.includes("5")));
    } finally {
        was.forEach((kitchen, i) => kitchens[i].splice(0, kitchen.length, ...kitchen));
    }
});

const openTab = async (file, tab, ready = "painted:") => {
    const root = await open(file, tab);
    await until(() => rowsOf(root).some((row) => drawn(row).startsWith(ready)), `the ${tab} tab's pictures`);
    return root;
};

test("a closed tab asks for its first picture only, and for the rest once it opens; its rows have their room", async () => {
    const asked = askGame({});
    const root = await open("src/ui/pages/classes/grimoire/1-grimoire.js", "Upgrades");
    const bones = () => asked.filter(([kind]) => kind === "bone").map(([, ...names]) => names);
    await until(() => rowsOf(root).every((row) => drawn(row).startsWith("painted:")), "the upgrades");
    assert.deepEqual(bones(), [["0_x1"]]);
    const closed = allRowsOf(root).filter((row) => !rowsOf(root).includes(row));
    assert.equal(closed.length, 6);
    assert.ok(closed.every(shows), "nothing moves when the tab opens");
    click(button(root, "Bones"));
    await until(() => bones().length > 1, "the bones");
    assert.deepEqual(bones()[1], ["1_x1", "2_x1", "3_x1"]);
});

test("a line the game draws nothing for keeps the room: the total, AFK Bones", async () => {
    askGame({});
    const root = await openTab("src/ui/pages/classes/grimoire/1-grimoire.js", "Bones");
    await until(() => drawn(rowNamed(root, "Bovinae")) === "painted:bone:3_x1", "Bovinae");
    for (const name of ["Bones collected", "AFK Bones"]) {
        assert.ok(shows(rowNamed(root, name)), name);
        assert.ok(drawn(rowNamed(root, name)).startsWith("data:image/gif"), name);
    }
});

test("Compass: an upgrade shows its own picture, and one past the 106th the picture its kind shares", async () => {
    askGame({});
    const first = await openTab("src/ui/pages/classes/compass/compass.js", "Elemental");
    await until(() => drawn(rowNamed(first, "Pathfinder")).startsWith("painted:"), "Pathfinder");
    assert.equal(drawn(rowNamed(first, "Pathfinder")), "painted:compass:0");
    const root = await openTab("src/ui/pages/classes/compass/compass.js", "Survival");
    const row = () => rowNamed(root, "De Dust I");
    await until(() => row() && drawn(row()).startsWith("painted:"), "De Dust I");
    assert.equal(drawn(row()), "painted:compass:106");
});

test("Compass: each medallion shows its monster, asked once its tab opens", async () => {
    const asked = askGame({});
    const root = (await importRepo("src/ui/pages/classes/compass/compass.js")).default.component();
    const mobs = () => asked.filter(([kind]) => kind === "mob").flatMap(([, ...names]) => names);
    await until(() => byClass(root, "monster-picture").length > 0, "the medallions");
    assert.equal(mobs().length, 1);
    click(button(root, "Medallions"));
    const ids = game.gga.CustomLists.h.RANDOlist[112];
    await until(() => mobs().length === ids.length, "every monster");
    const painted = () =>
        byClass(root, "monster-picture__art").filter((art) => String(value(art.attributes.src ?? art.src)).length);
    await until(() => painted().length === ids.length, "their stills");
});

test("Bubba: a die shows the side it is on, a gift slot the gift in it, and None none", async () => {
    const save = game.gga.Bubba;
    const [gift, die, blank] = [save[0][2], save[4][0], save[4][1]];
    try {
        [save[0][2], save[4][0], save[4][1]] = [3, 7, 0];
        askGame({});
        const dice = await openTab("src/ui/pages/account/clickers/3-bubba.js", "Dice");
        await until(() => drawn(rowNamed(dice, "Die 1")) === "painted:bubba:Dice7", "the die");
        assert.ok(shows(rowNamed(dice, "Die 2")) && drawn(rowNamed(dice, "Die 2")).startsWith("data:image/gif"));
        const gifts = await openTab("src/ui/pages/account/clickers/3-bubba.js", "Gifts");
        await until(() => drawn(rowNamed(gifts, "Gift slot 1")) === "painted:bubba:Gift2", "the gift");
        const meat = await openTab("src/ui/pages/account/clickers/3-bubba.js", "Meat");
        await until(() => drawn(rowNamed(meat, "Smoked Meat 5")) === "painted:bubba:Smokedmeat4", "the meat");
        assert.equal(rowNamed(meat, "Pennies"), undefined, "a coin has no picture and no box");
    } finally {
        [save[0][2], save[4][0], save[4][1]] = [gift, die, blank];
    }
});

test("Poppy: the shiny fish and the Spiral upgrades have theirs, the rest stay as they were", async () => {
    const asked = askGame({});
    const root = await open("src/ui/pages/account/clickers/2-poppy.js", "Poppy");
    await until(() => drawn(rowNamed(root, "Spiral Upgrade 5")) === "painted:poppy:Reset4", "the last one");
    assert.equal(drawn(rowNamed(root, "Yellow Shiny Fish")), "painted:poppy:FishS0");
    assert.equal(rowNamed(root, "Tasty Fishbait"), undefined);
    assert.equal(asked.filter(([kind]) => kind === "poppy").length, 1);
});

test("Levels: the class beside the main level, the skill's icon beside its own", async () => {
    askGame({});
    const root = await open("src/ui/pages/account/player/1-levels.js");
    await until(() => rowsOf(root).every((row) => drawn(row).startsWith("painted:")), "every picture");
    assert.equal(drawn(rowNamed(root, "Main level")), `painted:class:${game.gga.CharacterClass}`);
    assert.equal(
        drawn(rowNamed(root, "Mining level")),
        `painted:class:${42 + game.gga.CustomLists.h.SkillNames.indexOf("Mining")}`
    );
    assert.equal(rowNamed(root, "Money"), undefined);
});

test("Worlds 3 and 6: each row's picture is its own thing's, by the place the game draws it from", async () => {
    // [page, tab, row, picture]
    for (const [file, tab, name, picture] of [
        ["world-3/atom-collider/atom-collider.js", undefined, "Hydrogen", "atom:0"],
        ["world-3/atom-collider/atom-collider.js", undefined, "Helium", "atom:1"],
        ["world-3/prayers/prayers.js", undefined, "Big Brain Time", "prayer:0"],
        ["world-3/construction/1-buildings.js", undefined, "Talent Book Library", "building:1"],
        ["world-3/refinery/refinery.js", "Synthesis", "Dioxide", "item:Refinery4"],
        ["world-3/worship/worship.js", undefined, "Goblin Gorefest", "item:Soul1"],
        ["world-3/worship/worship.js", undefined, "Pufferblob Brawl", "item:Soul8"],
        ["world-3/salt-lick/salt-lick.js", undefined, "3D printer", "item:Refinery1"],
        ["world-6/farming/farming.js", "Crop Depot", "Apple", "crop:0"],
        ["world-6/farming/farming.js", "Market", "Land Plots", "crop:0"],
        ["world-6/farming/farming.js", "Market", "Smarter Seeds", "crop:21"],
        ["world-6/farming/farming.js", "Market", "Overgrowth", "crop:Bean"],
        ["world-6/farming/farming.js", "Exotic Market", "Sproutluck II", "crop:5"],
        ["world-6/summoning/1-summoning.js", "Essence", "Green Essence", "essence:2"],
    ]) {
        askGame({});
        const root = await open(`src/ui/pages/${file}`, tab);
        const row = () => openRows(root).find((r) => text(byClass(r, "account-row__info")[0]).includes(name));
        await until(() => row() && drawn(row()).startsWith("painted:"), `${name}'s picture`);
        assert.equal(drawn(row()), `painted:${picture}`, name);
    }
});

test("Armor Smithy: a set shows its helmet; one the game no longer lists keeps the picture's room", async () => {
    const options = game.gga.OptionsListAccount;
    const was = options[379];
    try {
        options[379] = "0,OLD_SET";
        askGame({});
        const root = await open("src/ui/pages/world-3/armor-smithy/armor-smithy.js");
        await until(() => drawn(rowsOf(root)[0]).startsWith("painted:"), "the first set's");
        assert.equal(drawn(rowsOf(root)[0]), "painted:item:SetPiece0");
        assert.equal(drawn(rowsOf(root)[1]), "painted:item:SetPiece3");
        const old = rowNamed(root, "Old Set");
        assert.ok(shows(old) && drawn(old).startsWith("data:image/gif"), "its room, with nothing in it");
    } finally {
        options[379] = was;
    }
});

test("Farming, Sneaking and Summoning ask only for the open tab's pictures; the next tab has its boxes at once", async () => {
    for (const [file, tabs] of [
        [FARMING, { "Crop Depot": "crop", "Land Rank": "land-rank", Stickers: "sticker" }],
        [SNEAKING, { "Ninja Knowledge": "ninja-upgrade", "Jade Emporium": "jade-upgrade", Charms: "charm" }],
        [SUMMONING, { Upgrades: "summon-upgrade", Essence: "essence", Battles: "mob" }],
    ]) {
        art.clear();
        const asked = askGame({});
        const kinds = () => new Set(asked.map(([kind]) => kind).filter((kind) => Object.values(tabs).includes(kind)));
        const [first, ...rest] = Object.keys(tabs);
        const root = await open(file, first);
        await until(() => openRows(root).every((row) => drawn(row).startsWith("painted:")), `${first}'s pictures`);
        const before = [tabs[first]];
        assert.deepEqual([...kinds()], before);
        for (const tab of rest) {
            click(button(root, tab));
            const boxes = () => [
                ...openRows(root).map(box),
                ...byClass(root, "monster-picture").filter(() => tab === "Battles"),
            ];
            await until(() => boxes().length > 0, `${tab}'s rows`);
            assert.ok(
                boxes().every((node) => !value(node.attributes.hidden) && node.hidden !== true),
                `${tab}'s boxes are there before its pictures`
            );
            before.push(tabs[tab]);
            await until(() => kinds().has(tabs[tab]), `${tab}'s pictures to be asked`);
            assert.deepEqual([...kinds()], before);
        }
    }
});

test("a tab opened later keeps its place in the list when the page reads the game again", async () => {
    for (const [file, tabs] of [
        [FARMING, ["Crop Depot", "Market", "Exotic Market", "Land Rank", "Stickers"]],
        [SNEAKING, ["Jade Emporium", "Charms"]],
        [SUMMONING, ["Essence", "Battles"]],
    ]) {
        askGame({});
        const root = await open(file, tabs[0]);
        const list = byClass(root, "tabbed-list__body")[0];
        for (const tab of tabs) {
            click(
                button(
                    root,
                    tabs.find((other) => other !== tab)
                )
            );
            click(button(root, tab));
            await until(() => openRows(root).length > 0, `${tab}'s rows`);
            list.scrollTop = 500;
            // The pictures are asked for again once the page has read everything.
            art.clear();
            click(button(root, "Refresh"));
            await until(() => art.size > 0 && ![...art.values()].includes(undefined), `${tab} to be read again`);
            assert.equal(list.scrollTop, 500, `${tab} jumped to its top`);
        }
    }
});

test("Farming: Plots asks for one crop, to know whether the game hands pictures over, and shows none", async () => {
    const asked = askGame({});
    const root = (await importRepo(FARMING)).default.component();
    await until(() => button(root, "Plots"), "the tabs");
    click(button(root, "Plots"));
    const crops = () => asked.filter(([kind]) => kind === "crop");
    await until(() => crops().length > 0, "the crop");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(crops(), [["crop", "0"]]);
    assert.equal(openRows(root).length, 0);
});

test("Battles: the opponents come eight to a strip, each asked once, and Endless wins has no picture", async () => {
    const asked = askGame({});
    const root = (await importRepo(SUMMONING)).default.component();
    await until(() => button(root, "Battles"), "the tabs");
    click(button(root, "Battles"));
    const boxes = () => byClass(root, "monster-picture");
    await until(() => boxes().length > 0, "the opponents' boxes");
    const mobs = () => asked.filter(([kind]) => kind === "mob");
    await until(() => mobs().flatMap(([, ...names]) => names).length === boxes().length, "every opponent");
    assert.ok(mobs().every(([, ...names]) => names.length <= 8));
    const endless = byClass(root, "account-row").find((row) => text(row).includes("Endless wins"));
    assert.equal(byClass(endless, "monster-picture").length + byClass(endless, "game-picture").length, 0);
});

test("Battles: without pictures from the game no opponent has a box", async () => {
    askGame({ pictures: false });
    const root = (await importRepo(SUMMONING)).default.component();
    await until(() => button(root, "Battles"), "the tabs");
    click(button(root, "Battles"));
    await until(() => byClass(root, "account-row").length > 100, "the rows");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(byClass(root, "monster-picture").length, 0);
});
