// The game's pictures on the pages' rows (GamePicture), on the fake game with stand-in pictures: no game picture is ever
// in the repo or its tests.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { importRepo, loadUi, pressedRow, pressField, pressNamed, pressOne, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

// An automation page keeps a timer; it must not keep this file running.
const setIntervalReal = globalThis.setInterval;
globalThis.setInterval = (...args) => setIntervalReal(...args).unref();
const fixture = fakeGameData();
const { router, game } = await createFakeApi(fixture);
await loadUi(router, { pagesEnd: true });
globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 0);
const { art } = await importRepo("src/ui/services/gamePictures.js");
const { CUTOUTS } = await importRepo("src/ui/components/views/account/components/arcadeCutouts.js");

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
};
// The items and the card beside the pages' titles and in the sidebar (PICTURES in services/pagePictures.js).
const MENU = new Set(["StampA1", "Quest91", "Quest89", "Quest52", "PremiumGem", "PureWater", "Quest57", "A0"]);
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
const askGame = ({ pictures = true, town = [], missing = [], blank = [], gate = null }) => {
    const asked = [];
    const strips = new Map();
    game.page.getGamePictures = (kind, names) => {
        if (kind === "page" || (kind === "town" && !names.some((name) => town.includes(name)))) return null; // the pages' own pictures, beside their titles
        // The menu asks for its own whenever it has a moment, in the middle of any test.
        if (!names.every((name) => MENU.has(name))) asked.push([kind, ...names]);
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
        // The menu's own pictures are cut in between, nameless and never blank.
        // A strip is read whole (`strip`: its things, 10 px each) and cut up, then painted on one sheet and cut up again
        // (`things`: what stands where on it, by its left edge).
        let strip = null;
        const things = {};
        node.getContext = () => ({
            drawImage: (source, x, ...rest) => {
                const cutOut = rest.length > 3 && strips.get(source.src)?.[x / 10]; // one picture straight out of a strip
                if (!cutOut && strips.has(source.src)) strip = strips.get(source.src).slice(-x / 10);
                node.thing = cutOut || source.thing;
                things[rest.length === 3 ? x : 0] = node.thing;
            },
            getImageData: (x, y, w, h) => ({
                data: new Uint8ClampedArray(w * h * 4).map((_, i) =>
                    blank.includes(strip?.[Math.floor(((i >> 2) % w) / 10)]?.split(":")[1]) ? 0 : 255
                ),
                strip,
                things,
            }),
            putImageData: (pixels, x) => (node.thing = pixels.strip?.[Math.floor(-x / 10)] ?? pixels.things[-x]),
            clearRect: () => {},
            fillRect: () => {},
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
    [ARMORY, "Resources", "royal"],
    [ARMORY, "Nodes", "royal"],
    ["src/ui/pages/world-4/cooking/2-meals.js", undefined, "meal"],
    ["src/ui/pages/world-4/cooking/4-spices.js", undefined, "spice"],
    ["src/ui/pages/automation/upgrade-vault/upgrade-vault.js", undefined, "vault"],
    ["src/ui/pages/automation/masterclasses/masterclasses.js", "Compass", "compass"],
    ["src/ui/pages/classes/grimoire/1-grimoire.js", "Upgrades", "grimoire"],
    ["src/ui/pages/classes/compass/compass.js", "Elemental", "compass"],
    ["src/ui/pages/classes/compass/compass.js", "Nomadic", "compass"],
    ["src/ui/pages/classes/tesseract/tesseract.js", "Upgrades", "tesseract"],
    [ARMORY, "Upgrades", "armory"],
    [ARMORY, "Royal Statues", "royal-statue"],
    [FARMING, "Crop Depot", "crop"],
    [FARMING, "Market", "crop"],
    [FARMING, "Exotic Market", "crop"],
    [FARMING, "Stickers", "sticker"],
    [SNEAKING, "Ninja Knowledge", "ninja-upgrade"],
    [SNEAKING, "Jade Emporium", "jade-upgrade"],
    [SNEAKING, "Charms", "charm"],
    [SUMMONING, "Upgrades", "summon-upgrade"],
    [SUMMONING, "Essence", "essence"],
    ["src/ui/pages/world-6/beanstalk/beanstalk.js", undefined, "item"],
    ["src/ui/pages/world-1/statues/statues.js", undefined, "statue"],
    ["src/ui/pages/world-2/alchemy/3-vials.js", undefined, "item"],
    ["src/ui/pages/world-2/alchemy/4-sigils.js", undefined, "sigil"],
    ["src/ui/pages/world-2/post-office/post-office.js", undefined, "post-box"],
    ["src/ui/pages/world-2/weekly-bosses/weekly-bosses.js", undefined, "main-bar"],
];
// Rows of steps or a switch: their save mark never stands over the words, so they need no room for it.
const OWN_MARK = ["statues.js", "4-sigils.js", "weekly-bosses.js"];

for (const [file, tab, kind] of TABS) {
    const page = `${file.split("/").pop()}${tab ? ` ${tab}` : ""}`;

    test(`${page}: without pictures from the game no row shows a box, and one strip is all that's asked`, async () => {
        const seen = askGame({ pictures: false });
        const root = await open(file, tab);
        assert.equal(rowsOf(root).filter(shows).length, 0);
        // The menu's own pictures (Stamps' is a stamp, Bundles' an item) are asked beside it, and again while missing.
        const strips = () =>
            seen.filter(
                ([k, ...names]) =>
                    k === kind && !names.every((name) => MENU.has(name)) && !(k === "class" && names[0] === "1")
            ).length;
        await until(() => strips() > 0, "the strip");
        assert.equal(strips(), 1);
        assert.ok(rowsOf(root).every((row) => text(byClass(row, "account-row__info")[0]).trim()));
        assert.equal(byClass(root, "account-row--picture").length, 0, "the save mark stays where it was");
    });

    test(`${page}: every row shows its own picture; the first are in before the rows show`, async () => {
        const asked = askGame({});
        const root = await open(file, tab);
        const rows = rowsOf(root);
        assert.ok(rows.length);
        assert.equal(rows.filter(shows).length, rows.length, "each row has its box from the start");
        // A row of one value makes room for its save mark on a phone (account.css); a node's table row has its own.
        const has = (row, name) => String(value(row.attributes.class)).split(" ").includes(name);
        if (!OWN_MARK.some((name) => file.endsWith(name)))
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

// World 3's pages show what they have as pictures; a pressed one is big on the right.
const tilesOf = (root) => byClass(root, "press-tile");
const openTiles = async (file) => {
    const root = (await importRepo(file)).default.component();
    const ready = () =>
        tilesOf(root).length > 0 &&
        !byClass(root, "account-page-shell__body").some((n) =>
            String(value(n.attributes.class)).includes("is-hidden-until-ready")
        );
    await until(ready, `${file} to load`);
    return root;
};
for (const [name, kind] of [
    ["atom-collider/atom-collider.js", "atom"],
    ["prayers/prayers.js", "prayer"],
    ["construction/1-buildings.js", "building"],
    ["refinery/refinery.js", "item"],
    ["worship/worship.js", "item"],
    ["armor-smithy/armor-smithy.js", "item"],
    ["traps/traps.js", "item"],
    ["salt-lick/salt-lick.js", "item"],
    ["library/library.js", "talent"],
    ["equinox/equinox.js", "dream"],
]) {
    const file = `src/ui/pages/world-3/${name}`;
    test(`${name}: pictures are asked before the tiles show, each once and at most 40 at a time`, async () => {
        const asked = askGame({});
        const root = await openTiles(file);
        assert.ok(asked.some(([of]) => of === kind));
        assert.ok(asked.every((batch) => batch.length - 1 <= 40));
        const names = asked.flatMap(([of, ...batch]) => batch.map((each) => `${of}:${each}`));
        assert.equal(new Set(names).size, names.length, "each picture asked once");
        assert.equal(byClass(root, "no-pictures").length, 0);
    });
    test(`${name}: without pictures from the game the names stand alone, with no room kept for one`, async () => {
        askGame({ pictures: false });
        const root = await openTiles(file);
        const boxed = byClass(root, "press-boxed")[0];
        assert.ok(byClass(boxed, "no-pictures").includes(boxed));
    });
}

test("Library: another class's talents bring their own pictures, and only the new ones are asked", async () => {
    const asked = askGame({});
    const root = await openTiles(LIBRARY);
    const first = new Set(asked.filter(([kind]) => kind === "talent").flatMap(([, ...names]) => names));
    const was = game.gga.CharacterClass;
    asked.length = 0;
    try {
        game.gga.CharacterClass = was === 8 ? 20 : 8;
        click(button(root, "Refresh"));
        const talents = () => asked.filter(([kind]) => kind === "talent").flatMap(([, ...names]) => names);
        await until(() => talents().length > 0, "the new talents to be asked");
        assert.ok(talents().every((name) => !first.has(name)));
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

test("a closed tab asks for its pictures once it opens; its rows have their room before that", async () => {
    const asked = askGame({});
    const root = await open("src/ui/pages/classes/grimoire/1-grimoire.js", "Upgrades");
    const bones = () => asked.filter(([kind]) => kind === "bone").map(([, ...names]) => names);
    await until(() => rowsOf(root).every((row) => drawn(row).startsWith("painted:")), "the upgrades");
    assert.deepEqual(bones(), []);
    const closed = allRowsOf(root).filter((row) => !rowsOf(root).includes(row));
    assert.equal(closed.length, 6);
    assert.ok(closed.every(shows), "nothing moves when the tab opens");
    click(button(root, "Bones"));
    await until(() => bones().length > 0, "the bones");
    assert.deepEqual(bones(), [["0_x1", "1_x1", "2_x1", "3_x1"]]);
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
    assert.equal(mobs().length, 0);
    click(button(root, "Medallions"));
    const ids = game.gga.CustomLists.h.RANDOlist[112];
    await until(() => mobs().length === ids.length, "every monster");
    const painted = () =>
        byClass(root, "monster-picture__art").filter((art) => String(value(art.attributes.src ?? art.src)).length);
    await until(() => painted().length === ids.length, "their stills");
});

test("Bubba: every upgrade, mood, gift, side of a die and meat asks for its own", async () => {
    const asked = askGame({});
    const bubba = (await importRepo("src/ui/pages/account/clickers/3-bubba.js")).default.component();
    const names = (kind) => asked.filter(([each]) => each === kind).flatMap(([, ...each]) => each);
    await until(() => byClass(bubba, "press-tile").length > 0 && names("bubba").includes("Dice20"), "Bubba");
    for (let i = 0; i < 28; i++) assert.ok(names("clicker").includes(`Bubba${i}`), `Bubba${i}`);
    for (const [name, count] of [
        ["HappyIcon", 5],
        ["Gift", 6],
        ["Smokedmeat", 5],
    ])
        for (let i = 0; i < count; i++) assert.ok(names("bubba").includes(name + i), name + i);
});

test("Orion and Poppy: every upgrade, fish and Spiral asks for its own, and each kind once", async () => {
    const asked = askGame({});
    const poppy = (await importRepo("src/ui/pages/account/clickers/2-poppy.js")).default.component();
    const names = (kind) => asked.filter(([each]) => each === kind).flatMap(([, ...each]) => each);
    await until(() => byClass(poppy, "press-tile").length > 0 && names("poppy").includes("Reset4"), "Poppy");
    for (let i = 0; i < 12; i++) assert.ok(names("clicker").includes(`Poppy${i}`), `Poppy${i}`);
    for (let i = 0; i < 8; i++) assert.ok(names("clicker").includes(`TarPit${i}`), `TarPit${i}`);
    assert.deepEqual(
        names("poppy").sort(),
        [0, 1, 2, 3, 4, 5].map((i) => `FishS${i}`).concat([0, 1, 2, 3, 4].map((i) => `Reset${i}`))
    );
    const orion = (await importRepo("src/ui/pages/account/clickers/1-orion.js")).default.component();
    await until(() => byClass(orion, "press-tile").length > 0 && names("clicker").includes("Orion8"), "Orion");
    for (let i = 0; i < 9; i++) assert.ok(names("clicker").includes(`Orion${i}`), `Orion${i}`);
});

test("Levels: the class for the main level and the skill's icon for its own, big on the right", async () => {
    askGame({});
    const root = (await importRepo("src/ui/pages/account/player/1-levels.js")).default.component();
    for (const [name, picture] of [
        ["Main level", game.gga.CharacterClass],
        ["Mining level", 42 + game.gga.CustomLists.h.SkillNames.indexOf("Mining")],
    ]) {
        const drawn = () => {
            const row = pressedRow(root, name);
            return row && value(elements(row).find(({ nodeName }) => nodeName === "img").attributes.src);
        };
        await until(
            () => drawn() === `painted:class:${picture}`,
            () => `${name}'s picture (${drawn()})`
        );
    }
});

test("World 3: a pressed one's picture is its own, by the place the game draws it from", async () => {
    askGame({});
    for (const [file, name, picture] of [
        ["atom-collider/atom-collider.js", "Helium", "atom:1"],
        ["prayers/prayers.js", "Big Brain Time", "prayer:0"],
        ["construction/1-buildings.js", "Talent Book Library", "building:1"],
        ["refinery/refinery.js", "Dioxide Synthesis", "item:Refinery4"],
        ["worship/worship.js", "Pufferblob Brawl", "item:Soul8"],
        ["salt-lick/salt-lick.js", "Printer Samples", "item:Refinery1"],
        ["armor-smithy/armor-smithy.js", "Copper Set", "item:SetPiece0"],
        ["equinox/equinox.js", "Equinox Dreams", "dream:Upg0"],
    ]) {
        const right = await pressNamed(await openTiles(`src/ui/pages/world-3/${file}`), name);
        const src = () => value(elements(right).find(({ nodeName }) => nodeName === "img").attributes.src);
        await until(
            () => src() === `painted:${picture}`,
            () => `${name}'s picture (${src()})`
        );
    }
});

// World 5's: [page, [tab, thing, its picture] ...].
const WORLD_5 = [
    ["divinity/god.js", [[null, "Bagur", "god:9"]]],
    [
        "sailing/sailing.js",
        [
            ["Boats", "Boat 13", "boat:0"],
            ["Captains", "Captain 7", "captain:6"],
            // Every island's first treasure is its mark on Islands.
            ["Islands", "Beachy Coast", "treasure:3"],
            ["Artifacts", "Moai Head", "artifact:0"],
            ["Loot Pile", "Gold Bars", "treasure:0"],
        ],
    ],
    [
        "gaming/gaming.js",
        [
            ["Garden", "Evolve", "garden:evolve"],
            // Its shell grows, and each size has a picture of its own.
            ["Imports", "Elegant Seashell", "import:3_9"],
            ["Rat King", "Crown Chance", "gaming:Crown"],
        ],
    ],
];
for (const [name, tabs] of WORLD_5) {
    const file = `src/ui/pages/world-5/${name}`;
    test(`${name}: pictures are asked once, at most 40 at a time, and a pressed one has its own on the right`, async () => {
        const asked = askGame({});
        const root = await openTiles(file);
        for (const [tab, thing, picture] of tabs) {
            if (tab) click(button(root, tab));
            const right = await pressNamed(root, thing);
            const src = () => value(elements(right).find(({ nodeName }) => nodeName === "img").attributes.src);
            await until(
                () => src() === `painted:${picture}`,
                () => `${thing}'s picture (${src()})`
            );
        }
        assert.ok(asked.every((batch) => batch.length - 1 <= 40));
        const names = asked.flatMap(([of, ...batch]) => batch.map((each) => `${of}:${each}`));
        assert.equal(new Set(names).size, names.length, "each picture asked once");
    });
    test(`${name}: without pictures from the game the names stand alone`, async () => {
        askGame({ pictures: false });
        assert.ok(byClass(await openTiles(file), "no-pictures").length);
    });
}

test("World 6: each row's picture is its own thing's, by the place the game draws it from", async () => {
    // [page, tab, row, picture]
    for (const [file, tab, name, picture] of [
        ["world-6/farming/farming.js", "Crop Depot", "Apple", "crop:0"],
        ["world-6/farming/farming.js", "Market", "Land Plots", "crop:0"],
        ["world-6/farming/farming.js", "Market", "Smarter Seeds", "crop:21"],
        ["world-6/farming/farming.js", "Market", "Overgrowth", "crop:Bean"],
        ["world-6/farming/farming.js", "Exotic Market", "Sproutluck II", "crop:5"],
        ["world-6/summoning/1-summoning.js", "Essence", "Green Essence", "essence:2"],
    ]) {
        askGame({});
        const root = await open(`src/ui/pages/${file}`, tab);
        const row = () => rowsOf(root).find((r) => text(byClass(r, "account-row__info")[0]).includes(name));
        await until(() => row() && drawn(row()).startsWith("painted:"), `${name}'s picture`);
        assert.equal(drawn(row()), `painted:${picture}`, name);
    }
});

test("Armor Smithy: a set the game no longer lists stays, without a picture's room on the right", async () => {
    const options = game.gga.OptionsListAccount;
    const was = options[379];
    try {
        options[379] = "0,OLD_SET";
        askGame({});
        const right = await pressNamed(await openTiles("src/ui/pages/world-3/armor-smithy/armor-smithy.js"), "Old Set");
        assert.ok(right);
    } finally {
        options[379] = was;
    }
});

test("Farming, Sneaking and Summoning ask only for the open tab's pictures; the next tab has its boxes at once", async () => {
    for (const [file, tabs] of [
        [FARMING, { "Crop Depot": "crop", Stickers: "sticker" }],
        [SNEAKING, { "Ninja Knowledge": "ninja-upgrade", "Jade Emporium": "jade-upgrade", Charms: "charm" }],
        [SUMMONING, { Upgrades: "summon-upgrade", Essence: "essence", Battles: "mob" }],
    ]) {
        art.clear();
        const asked = askGame({});
        const kinds = () => new Set(asked.map(([kind]) => kind).filter((kind) => Object.values(tabs).includes(kind)));
        const [first, ...rest] = Object.keys(tabs);
        const root = await open(file, first);
        await until(() => rowsOf(root).every((row) => drawn(row).startsWith("painted:")), `${first}'s pictures`);
        const before = [tabs[first]];
        assert.deepEqual([...kinds()], before);
        for (const tab of rest) {
            click(button(root, tab));
            const boxes = () => [
                ...rowsOf(root).map(box),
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
        [FARMING, ["Crop Depot", "Market", "Exotic Market", "Stickers"]],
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
            await until(() => rowsOf(root).length > 0, `${tab}'s rows`);
            list.scrollTop = 500;
            // The pictures are asked for again once the page has read everything.
            art.clear();
            click(button(root, "Refresh"));
            await until(() => art.size > 0 && ![...art.values()].includes(undefined), `${tab} to be read again`);
            assert.equal(list.scrollTop, 500, `${tab} jumped to its top`);
        }
    }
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

const W1 = "src/ui/pages/world-1";
const W2 = "src/ui/pages/world-2";

test("Statues: the picture is the statue in its tier, and follows a picked tier", async () => {
    const was = [...game.gga.StatueG];
    try {
        game.gga.StatueG.splice(0, 4, 0, 1, 2, 3);
        const asked = askGame({});
        const root = await open(`${W1}/statues/statues.js`);
        await until(() => drawn(allRowsOf(root)[3]).startsWith("painted:"), "the fourth statue");
        assert.deepEqual(
            allRowsOf(root).slice(0, 4).map(drawn),
            ["1", "G2", "O3", "Z4"].map((name) => `painted:statue:${name}`)
        );
        // Its other tiers come after, so a pick shows at once.
        await until(() => asked.flatMap(([, ...names]) => names).includes("Z1"), "the other tiers");
        click(button(allRowsOf(root)[0], "Zenith"));
        await until(() => drawn(allRowsOf(root)[0]) === "painted:statue:Z1", "the picked tier");
    } finally {
        game.gga.StatueG.splice(0, was.length, ...was);
    }
});

test("Ore Munchers: a tab asks for its own ores and muncher once it opens", async () => {
    const asked = askGame({});
    const root = await open(`${W1}/ore-munchers/ore-munchers.js`);
    const ores = () => asked.filter(([kind]) => kind === "item").map(([, ...names]) => names);
    await until(() => ores().length > 0, "Sparkie's ores");
    assert.deepEqual(ores(), [["Ore1", "Ore2"]]);
    click(button(root, "Lunarite"));
    await until(() => ores().length > 1, "Lunarite's ores");
    assert.deepEqual(ores()[1], ["Ore3", "Ore4"]);
});

test("Resource Fund: a row shows the resource its upgrade costs, the open tab's only", async () => {
    const asked = askGame({});
    const root = await open(`${W1}/resource-fund/resource-fund.js`);
    const [mining, , , , classes] = game.gga.CustomLists.h.ResourceFund.map((rows) =>
        rows.map((row) => String(row[1]))
    );
    const drawnNow = () => allRowsOf(root).map((row) => drawn(row).split(":")[2]);
    await until(() => drawnNow()[mining.length - 1], "the mining upgrades");
    assert.deepEqual(drawnNow().slice(0, mining.length), mining);
    const names = () => asked.filter(([kind]) => kind === "item").flatMap(([, ...batch]) => batch);
    assert.ok(names().every((name) => mining.includes(name)));
    click(button(root, "Class"));
    await until(() => drawnNow().every(Boolean), "the class upgrades");
    assert.deepEqual(drawnNow(), [...mining, ...classes]);
});

test("Bubbles and the Resource Fund without pictures from the game: no row shows a box", async () => {
    for (const file of [`${W2}/alchemy/1-bubbles.js`, `${W1}/resource-fund/resource-fund.js`]) {
        askGame({ pictures: false });
        const root = await open(file);
        assert.equal(allRowsOf(root).filter(shows).length, 0);
        assert.equal(byClass(root, "account-row--picture").length, 0);
    }
});

test("Bubbles: only the open cauldron's are asked; the others when their tab opens", async () => {
    const asked = askGame({});
    const root = await open(`${W2}/alchemy/1-bubbles.js`);
    const letters = () =>
        new Set(asked.filter(([k]) => k === "bubble").flatMap(([, ...names]) => names.map((n) => n[0])));
    await until(() => letters().has("O"), "the orange bubbles");
    assert.deepEqual([...letters()], ["O"]);
    click(button(root, "Purple"));
    await until(() => letters().has("P"), "the purple bubbles");
    assert.deepEqual([...letters()], ["O", "P"]);
});

test("Vials: a vial shows the item it's made of", async () => {
    askGame({});
    const root = await open(`${W2}/alchemy/3-vials.js`);
    await until(() => drawn(rowNamed(root, "Copper Corona")).startsWith("painted:"), "the vials");
    assert.equal(drawn(rowNamed(root, "Copper Corona")), "painted:item:Copper");
    assert.equal(drawn(rowNamed(root, "Sippy Splinters")), "painted:item:OakTree");
});

test("Sigils: a row says its tier, for the game's colour of it", async () => {
    askGame({});
    const root = await open(`${W2}/alchemy/4-sigils.js`);
    const tiers = game.gga.CauldronP2W[4].filter((_, i) => i % 2);
    assert.deepEqual(
        allRowsOf(root).map((row) => value(row.attributes.class).match(/sigil-row--(-?\d)/)[1]),
        tiers.map(String)
    );
});

test("Arcade: balls and upgrades show their own; the game's unused places keep the room, with nothing in it", async () => {
    const asked = askGame({});
    const root = await open(`${W2}/arcade-shop/arcade-shop.js`);
    await until(() => drawn(rowNamed(root, "Omega balls dropped")).startsWith("painted:"), "the balls");
    assert.equal(drawn(rowNamed(root, "Golden balls")), "painted:arcade-ball:gold");
    assert.equal(drawn(rowNamed(root, "Omega balls dropped")), "painted:arcade-ball:omega");
    const unused = rowNamed(root, "who knows") ?? rowNamed(root, "Who knows");
    assert.ok(shows(unused) && drawn(unused).startsWith("data:image/gif"));
    const names = asked.filter(([kind]) => kind === "arcade").flatMap(([, ...batch]) => batch);
    assert.equal(names[0], "0");
    const place = game.gga.CustomLists.h.ArcadeShopInfo.findIndex(([name]) => /who_knows/.test(name));
    assert.ok(!names.includes(String(place)));
});

// Review of #619: with the pictures asked again on each Refresh, the rows kept the last character's levels meanwhile.
test("Post Office: a box shows the game's level before its picture is in", async () => {
    askGame({ pictures: false });
    const root = await open("src/ui/pages/world-2/post-office/post-office.js");
    const [box] = game.gga.PostOfficeInfo[3];
    const level = box[0];
    const field = () => elements(allRowsOf(root)[0]).find((node) => node.nodeName === "input");
    let release;
    try {
        const asked = askGame({ gate: new Promise((resolve) => (release = resolve)) });
        box[0] = level - 7;
        click(button(root, "Refresh"));
        await until(() => String(value(field().attributes.value)) === String(level - 7), "the new level");
        assert.equal(asked.length, 0, "the pictures are still on their way");
        release();
        await until(() => asked.length === 1 && allRowsOf(root).every(shows), "the pictures");
    } finally {
        release?.();
        box[0] = level;
    }
});

test("Weekly Bosses: a skin shows a piece of its own bar", async () => {
    askGame({});
    const root = await open(`${W2}/weekly-bosses/weekly-bosses.js`);
    await until(() => drawn(rowNamed(root, "Hardwood UI")).startsWith("painted:"), "the skins");
    assert.equal(drawn(rowNamed(root, "Galaxy UI")), "painted:main-bar:a");
    assert.equal(drawn(rowNamed(root, "Hardwood UI")), "painted:main-bar:b");
});

test("Cauldrons and Islands: the tab with pictures asks for them once it opens, and has their room before that", async () => {
    for (const [file, tab, kind, names, without] of [
        [`${W2}/alchemy/2-cauldrons.js`, "Liquids", "liquid", ["1_x1", "2_x1", "3_x1", "4_x1"], "Draconic cauldrons"],
        [`${W2}/islands/islands.js`, "Trash", "island", ["0_x1", "1_x1"], "Emporium Bonus Bribe"],
    ]) {
        const asked = askGame({});
        const root = (await importRepo(file)).default.component();
        await until(() => allRowsOf(root).length > 0, "the rows");
        await new Promise((resolve) => setTimeout(resolve, 50));
        const own = () => asked.filter(([k]) => k === kind).flatMap(([, ...batch]) => batch);
        assert.deepEqual(own(), names.slice(0, 1), "one tells whether the game hands them over");
        assert.ok(allRowsOf(root).every(shows), "nothing moves when the tab opens");
        click(button(root, tab));
        await until(() => own().length >= names.length, "its pictures to be asked");
        assert.deepEqual(own(), names);
        await until(() => shows(rowNamed(root, without)), "the room of the row without one");
        assert.ok(drawn(rowNamed(root, without)).startsWith("data:image/gif"));
    }
});

test("Killroy: the mobs' room is there from the start, their pictures come with Best kills", async () => {
    const asked = askGame({});
    const root = (await importRepo(`${W2}/killroy/killroy.js`)).default.component();
    const mobs = () => asked.filter(([kind]) => kind === "mob").flatMap(([, ...names]) => names);
    await until(() => byClass(root, "monster-picture").length > 1, "the mobs' rows");
    assert.equal(mobs().length, 1, "one mob tells whether the game hands them over");
    click(button(root, "Best kills"));
    const count = byClass(root, "monster-picture").length;
    await until(() => mobs().length === count, "every mob");
    assert.equal(new Set(mobs()).size, count, "none is asked twice");

    askGame({ pictures: false });
    art.clear();
    const plain = (await importRepo(`${W2}/killroy/killroy.js`)).default.component();
    await until(() => byClass(plain, "account-row").length > count, "the rows");
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(byClass(plain, "monster-picture").length, 0);
});

// A 10x10 picture: `ground` with a 4x4 block of `thing` in the middle.
const onGround = (ground, thing) =>
    Uint8ClampedArray.from({ length: 400 }, (_, i) => {
        const [x, y] = [Math.floor(i / 4) % 10, Math.floor(i / 40)];
        return (x > 2 && x < 7 && y > 2 && y < 7 ? thing : ground)[i % 4];
    });
const seen = (pixels) => [...pixels].filter((_, i) => i % 4 === 3 && pixels[i] > 0).length;

test("Arcade: an upgrade loses its slate tile and a ball its panel, the thing itself stays whole", () => {
    const upgrade = onGround([67, 73, 86, 255], [200, 30, 30, 255]);
    CUTOUTS.arcade(upgrade, 10, 10);
    assert.equal(seen(upgrade), 16);
    // Slate inside the thing that the ground doesn't reach by colour (its dark outline) stays, unless it's the tile's own.
    const empty = onGround([67, 73, 86, 255], [67, 73, 86, 255]);
    CUTOUTS.arcade(empty, 10, 10);
    assert.equal(seen(empty), 0);
    const nothing = new Uint8ClampedArray(400);
    CUTOUTS.arcade(nothing, 10, 10);
    assert.equal(seen(nothing), 0);

    const ball = onGround([107, 115, 130, 255], [240, 180, 40, 255]);
    CUTOUTS["arcade-ball"](ball, 10, 10);
    assert.equal(seen(ball), 16);
    // The normal ball stands on nothing, its dark rim at the picture's edge: all of it stays.
    const plain = onGround([10, 10, 12, 255], [90, 90, 90, 255]);
    CUTOUTS["arcade-ball"](plain, 10, 10);
    assert.equal(seen(plain), 100);
});

// Each of these pages' tabs (the first one opens with the page), the pictures asked when it opens, and one row's own.
const WORLDS = [
    [
        "world-5/hole/1-villagers.js",
        [
            ["Villagers", { hole: 6 }, "Engineer", "hole:UIvillager1"],
            ["Opals", { hole: 18 }, "The Cove", "hole:POI17"],
            ["Engineer", { hole: 107 }],
            ["Conjuror", {}],
        ],
    ],
    [
        "world-5/hole/2-caverns.js",
        [
            ["The Well", { hole: 10 }, "Hyper Coral", "hole:WellFill10"],
            ["Motherlode", {}],
            ["The Harp", { hole: 10 }],
            ["The Lamp", { hole: 12 }],
            ["The Jars", { hole: 62 }, "Black rupies found", "hole:JarR11"],
            ["Fountain", { hole: 69 }],
            ["The Cove", { hole: 12 }],
        ],
    ],
    [
        "world-7/sushi-station/sushi.js",
        [
            ["Station", { sushi: 81 }],
            ["Upgrades", { sushi: 46 }, "Faster Fuel generation", "sushi:Upg8"],
            // Every sushi's picture is there already: the slots use them too.
            ["Collection", {}],
        ],
    ],
];

for (const [file, tabs] of WORLDS) {
    const page = `src/ui/pages/${file}`;

    test(`${file}: only the open tab's pictures are asked, each once, and each row has its own`, async () => {
        const asked = askGame({});
        const root = (await importRepo(page)).default.component();
        await until(() => allRowsOf(root).length > 0, "the rows");
        // The menu asks for a mob of its own now and then, and Caverns for its row of caverns.
        const names = () =>
            asked
                .flatMap(([kind, ...batch]) => (kind === "mob" ? [] : batch.map((name) => `${kind}:${name}`)))
                .filter((name) => !(file.endsWith("caverns.js") && name.startsWith("hole:POI")));
        for (const [i, [tab, wanted, name, picture]] of tabs.entries()) {
            if (i) {
                asked.length = 0;
                click(button(root, tab));
            }
            const count = Object.values(wanted).reduce((sum, n) => sum + n, 0);
            await until(() => names().length >= count, `${tab ?? "the page"}'s pictures`);
            await new Promise((resolve) => setTimeout(resolve, 20));
            const seen = {};
            for (const each of new Set(names())) seen[each.split(":")[0]] = (seen[each.split(":")[0]] ?? 0) + 1;
            assert.deepEqual(seen, wanted, `${tab ?? file}`);
            assert.equal(new Set(names()).size, names().length, "each picture asked once");
            const isDrawn = (each) => shows(each) && drawn(each).startsWith("painted:");
            if (name) await until(() => isDrawn(rowNamed(root, name)), `${name}'s picture`);
            if (name) assert.equal(drawn(rowNamed(root, name)), `painted:${picture}`);
        }
        // With every tab opened, no row is left with an empty box.
        const empty = allRowsOf(root).filter((row) => shows(row) && !drawn(row).startsWith("painted:"));
        assert.deepEqual(empty.map(text), []);
    });

    test(`${file}: without pictures from the game no row shows a box`, async () => {
        const asked = askGame({ pictures: false });
        const root = (await importRepo(page)).default.component();
        await until(() => allRowsOf(root).length > 0, "the rows");
        for (const [i, [tab, wanted]] of tabs.entries()) {
            // The page opens on the tab the test above left it on.
            if (i) asked.length = 0;
            if (tab) click(button(root, tab));
            if (Object.keys(wanted).length) await until(() => asked.length > 0, "the pictures to be asked");
            await new Promise((resolve) => setTimeout(resolve, 20));
            assert.equal(allRowsOf(root).filter(shows).length, 0);
        }
    });
}

test("Caverns and Villagers opened on a tab without pictures: the next tab has its boxes before its pictures", async () => {
    for (const [file, tab, next, count] of [
        ["world-5/hole/2-caverns.js", "Motherlode", "The Well", 10],
        ["world-5/hole/1-villagers.js", "Conjuror", "Villagers", 6],
        ["world-5/hole/1-villagers.js", "Measurer", "Opals", 18],
    ]) {
        // The page is built again on the tab it was left on.
        askGame({});
        const before = (await importRepo(`src/ui/pages/${file}`)).default.component();
        await until(() => allRowsOf(before).length > 0 && allRowsOf(before).every(shows), "the rows");
        // Its own pictures are in first, so they don't count as the next page's.
        await until(() => rowsOf(before).every((row) => drawn(row).startsWith("painted:")), "its own pictures");
        click(button(before, tab));
        art.clear();
        const asked = askGame({});
        // Not the row of caverns' own.
        const holes = () =>
            asked
                .filter(([kind]) => kind === "hole")
                .flatMap(([, ...names]) => names)
                .filter((name) => !(file.endsWith("caverns.js") && name.startsWith("POI")));
        const root = (await importRepo(`src/ui/pages/${file}`)).default.component();
        await until(() => holes().length > 0, `${tab}: whether the game hands pictures over`);
        await until(() => allRowsOf(root).length > 0 && allRowsOf(root).every(shows), "every tab's boxes");
        assert.equal(holes().length, 1, `${tab}: one picture tells`);
        assert.equal(rowsOf(root).length, 0, `${tab}'s own rows have none`);
        click(button(root, next));
        await until(() => rowsOf(root).length > 0, `${next} to open`);
        assert.ok(rowsOf(root).every(shows), `${next}'s boxes are there at once`);
        await until(() => rowsOf(root).every((row) => drawn(row).startsWith("painted:hole:")), `${next}'s pictures`);
        assert.ok(holes().length >= count);
        assert.equal(new Set(holes()).size, holes().length, "each asked once");
    }
});

test("Slab: 1983 items ask only for the pictures near the rows on screen; one without a picture keeps its room", async () => {
    const watch = globalThis.IntersectionObserver;
    const list = game.cList?.SlabItemSort ?? game.gga.CustomLists.h.SlabItemSort;
    const was = [...list];
    const watched = [];
    let seen;
    globalThis.IntersectionObserver = class {
        constructor(call) {
            seen ??= (rows) => call(rows);
        }
        observe(row) {
            watched.push(row);
        }
        unobserve() {}
        disconnect() {}
    };
    try {
        const items = Array.from({ length: 1983 }, (_, i) => `Slab${i}`);
        list.splice(0, list.length, ...items);
        const asked = askGame({ missing: ["Slab1001"] });
        const root = (await importRepo("src/ui/pages/world-5/slab/slab.js")).default.component();
        await until(() => allRowsOf(root).length >= items.length, "the rows");
        const names = () => asked.flatMap(([kind, ...batch]) => (kind === "item" ? batch : []));
        await until(() => names().length > 0, "the first pictures");
        assert.ok(names().length <= 20, "the first rows' only");

        const rowOf = (name) => watched.find((row) => text(row).includes(name));
        const scroll = (from, to, isIntersecting) =>
            seen(items.slice(from, to).map((name) => ({ target: rowOf(name), isIntersecting })));
        scroll(1000, 1010, true);
        await until(() => names().includes("Slab1029"), "the rows close by");
        const near = names().filter((name) => Number(name.slice(4)) >= 20);
        assert.deepEqual(near.map((name) => Number(name.slice(4))).sort((a, b) => a - b)[0], 980);
        assert.equal(near.length, 50, "the ten on screen, and twenty each way");
        assert.equal(near[0], "Slab1000", "the ones on screen first");
        const rowAt = (name) => allRowsOf(rowOf(name))[0];
        const art_ = (name) => byClass(rowAt(name), "game-picture__art").map((node) => value(node.attributes.src));
        await until(() => art_("Slab1005")[0] === "painted:item:Slab1005", "a row's picture");
        assert.ok(shows(rowAt("Slab1001")), "no icon in the game: its room stays");
        assert.ok(!art_("Slab1001")[0]?.startsWith("painted:"));

        // Rows that have left the screen before the next look aren't asked for.
        scroll(1000, 1010, false);
        scroll(400, 405, true);
        scroll(400, 405, false);
        scroll(1500, 1505, true);
        await until(() => names().includes("Slab1524"), "the new rows");
        assert.ok(!names().includes("Slab402"));
        assert.equal(new Set(names()).size, names().length, "none is asked twice");

        // One that didn't come is asked again after a Refresh, once it's near; not by scrolling alone.
        const before = names().length;
        scroll(1500, 1505, false);
        scroll(1000, 1010, true);
        await new Promise((resolve) => setTimeout(resolve, 150));
        assert.equal(names().length, before);
        const later = askGame({});
        click(button(root, "Refresh"));
        await until(() => art_("Slab1001")[0] === "painted:item:Slab1001", "the picture that failed");
        assert.deepEqual(
            later.flatMap(([kind, ...batch]) => (kind === "item" ? batch : [])),
            ["Slab1001"]
        );
    } finally {
        globalThis.IntersectionObserver = watch;
        list.splice(0, list.length, ...was);
    }
});

test("Boats: a boat whose levels change shows its next look at once", async () => {
    const computed = fixture.computed;
    const was = computed._customBlock_Sailing;
    const boats = game.gga.Boats.map((boat) => [...boat]);
    computed._customBlock_Sailing = {
        ...was,
        BoatFrame: (boat) => (game.gga.Boats[boat][3] + game.gga.Boats[boat][5] >= 500 ? 5 : 1),
    };
    try {
        askGame({});
        const root = await openTiles("src/ui/pages/world-5/sailing/sailing.js");
        const src = (right) => value(elements(right).find(({ nodeName }) => nodeName === "img").attributes.src);
        const right = await pressNamed(root, "Boat 2");
        await until(() => src(right) === "painted:boat:1", "the first look");
        const row = await pressField(root, "Boat 2", "Loot Value");
        const input = elements(row).find((node) => node.nodeName === "input");
        input.listeners.focus?.({ target: input });
        input.value = "900";
        input.listeners.input({ target: input });
        row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        await until(() => src(right) === "painted:boat:5", "the next look");
        assert.equal(src(await pressNamed(root, "Boat 3")), "painted:boat:1");
    } finally {
        computed._customBlock_Sailing = was;
        boats.forEach((boat, i) => game.gga.Boats[i].splice(0, boat.length, ...boat));
    }
});

test("a strip's pictures are painted together, each its own; at another size only the one that's asked", async () => {
    askGame({ missing: ["Own2"], blank: ["Own3"] });
    const { GamePicture, loadPictures } = await importRepo("src/ui/components/views/account/components/GamePicture.js");
    let painted = 0;
    const make = globalThis.document.createElement;
    globalThis.document.createElement = (name) => {
        const node = make(name);
        const url = node.toDataURL;
        if (url) node.toDataURL = () => (painted++, url());
        return node;
    };
    const shown = { val: false };
    await loadPictures("item", ["Own0", "Own1", "Own2", "Own3", "Own4"], shown);
    const src = (name, size) =>
        value(
            byClass(GamePicture({ kind: "item", name, shown, box: 100, size }), "game-picture__art")[0].attributes.src
        );
    assert.equal(src("Own4", 40), "painted:item:Own4");
    assert.equal(painted, 3, "the three with something on them");
    assert.equal(src("Own0", 40), "painted:item:Own0");
    assert.equal(src("Own1", 40), "painted:item:Own1");
    assert.ok(!src("Own2", 40).startsWith("painted:") && !src("Own3", 40).startsWith("painted:"));
    assert.equal(painted, 3);
    assert.equal(src("Own4", 96), "painted:item:Own4");
    assert.equal(painted, 4);
});

// The pages that show what is pressed on the right: their things are pictures in a grid, asked as they come near.
for (const [file, kind, page] of [
    ["src/ui/pages/account/upgrade-vault/upgrade-vault.js", "vault", "vault-page"],
    ["src/ui/pages/account/task-board/tasks.js", "task", "task-board"],
    ["src/ui/pages/account/event-shop/event-shop.js", "event-shop", "eventshop-page"],
    ["src/ui/pages/account/player/1-levels.js", "class", "levels-page"],
    ["src/ui/pages/account/player/2-attire-rack.js", "item", "attire-page"],
])
    test(`${page}: a picture is asked near the screen, once; without any, no room is kept`, async () => {
        const load = async () => {
            const root = (await importRepo(file)).default.component();
            await until(() => byClass(root, "press-tile").length > 0, "the grid");
            return root;
        };
        const roomKept = (root) => !byClass(root, "no-pictures").length;
        askGame({ pictures: false });
        assert.ok(!roomKept(await load()));
        art.clear();
        const asked = askGame({});
        const root = await load();
        await until(() => roomKept(root), "the pictures");
        const names = asked.filter(([of]) => of === kind).flatMap(([, ...batch]) => batch);
        assert.ok(names.length <= 40, "only what the first screen shows");
        assert.equal(new Set(names).size, names.length, "each asked once");
    });

test("task board: each world's keeper at the game's own size, its portal where the game has none for it", async () => {
    art.clear();
    askGame({ town: ["Desert_Davey"], missing: ["Grasslands_Gary", "Lava_Larry"] });
    const root = (await importRepo("src/ui/pages/account/task-board/tasks.js")).default.component();
    const keepers = () => byClass(root, "task-board-keeper");
    const drawn = (node) => elements(node).filter(({ nodeName }) => nodeName === "img");
    await until(() => drawn(keepers()[1]).length === 1, "the keepers");
    assert.equal(drawn(keepers()[1])[0].attributes.width, 10);
    assert.equal(byClass(keepers()[4], "page-picture").length, 1, "Lava Larry's world keeps its portal");
});

// World 7's pages of pictures (UpgradesPage.js): a thing by the place the game draws it from, on every tab.
for (const [file, name, picture] of [
    ["clam-work/clam-work.js", "Pearls", "item:ClamPearl0"],
    ["coral-reef/1-coral.js", "Paragorgia Coral", "reef:D1"],
    ["gallery/1-trophy.js", null, "item:Trophy1"],
    ["gallery/2-nametag.js", null, "item:EquipmentNametag1"],
    ["legend-talents/legend-talents.js", "Super Duper Talents", "legend-talent:1"],
    ["menagerie/menagerie.js", "Cave Shortcuts", "menagerie:IconO1"],
    ["minehead/minehead.js", "Base Damage I", "minehead:0"],
    ["research/observations.js", "Bored Tree", "observation:0"],
    ["spelunking/1-caves.js", "Sedimeadow", "cave:Door1"],
    ["spelunking/2-shop.js", "Discovering the POW", "cave:ShopUpg1"],
    ["spelunking/3-lore.js", null, "cave:Boss0"],
])
    test(`${file}: each thing has its own picture, one that didn't come has it after Refresh, and none keep no room`, async () => {
        const load = async () => {
            const root = (await importRepo(`src/ui/pages/world-7/${file}`)).default.component();
            await until(() => byClass(root, "press-tile").length > 0, "the grid");
            return root;
        };
        // Pressed, it is big on the right (a tile paints only near the screen).
        const nameOf = (tile) => text(byClass(tile, "press-tile__name")[0]);
        const shown = async (root) => {
            const { one } = await pressOne(root, name ?? nameOf(byClass(root, "press-tile")[0]));
            return elements(one)
                .filter(({ nodeName }) => nodeName === "img")
                .map((node) => value(node.attributes.src));
        };
        art.clear();
        askGame({ pictures: false });
        assert.ok(byClass(await load(), "no-pictures").length, "names and numbers stand alone");

        art.clear();
        const [kind, own] = picture.split(":");
        askGame({ missing: [own] });
        const root = await load();
        await until(() => !byClass(root, "no-pictures").length, "the pictures");
        assert.ok(!(await shown(root)).includes(`painted:${picture}`), `${kind} ${own} didn't come`);
        const asked = askGame({});
        click(button(root, "Refresh"));
        await until(async () => (await shown(root)).includes(`painted:${picture}`), picture);
        const names = asked.flatMap(([of, ...batch]) => batch.map((each) => `${of}:${each}`));
        assert.equal(new Set(names).size, names.length, "each asked once");
    });

test("a grid's pictures are asked a lot after another, without the ones scrolled past meanwhile", async () => {
    const { usePress, PressTile } = await importRepo("src/ui/components/views/account/components/PressPage.js");
    const watch = globalThis.IntersectionObserver;
    let scroll;
    globalThis.IntersectionObserver = class {
        constructor(call) {
            scroll = (tiles, isIntersecting) => call(tiles.map((target) => ({ target, isIntersecting })));
        }
        observe() {}
        disconnect() {}
    };
    try {
        const asked = [];
        const answers = [];
        const want = (names) => (asked.push(names), new Promise((resolve) => answers.push(resolve)));
        const press = usePress({ want, whose: () => "the account" });
        const [a, b, c, d] = ["a", "b", "c", "d"].map((id) =>
            PressTile({ press, id, name: id, picture: `item:${id}` })
        );
        press.lookIn({ contains: () => true });
        scroll([a], true);
        await until(() => asked.length, "the first lot");
        scroll([b, c], true); // while the first is on its way
        scroll([b], false);
        scroll([d], true);
        answers.shift()();
        await until(() => asked.length === 2, "the second lot");
        assert.deepEqual(asked, [["item:a"], ["item:c"]], "b was scrolled past");
        assert.equal(press.tiles.get("a").near.val, true);
        // Back at b: it is asked now.
        answers.shift()();
        await until(() => asked.length === 3, "the third lot");
        scroll([b], true);
        answers.shift()();
        await until(() => asked.length === 4, "b's");
        assert.deepEqual(asked.slice(2), [["item:d"], ["item:b"]]);
    } finally {
        globalThis.IntersectionObserver = watch;
    }
});
