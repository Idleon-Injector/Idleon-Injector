// The game's pictures on Stamps, Library, Royal Armory and Worlds 4, 5 and 7 (GamePicture), on the fake game with
// stand-in pictures: no game picture is ever in the repo or its tests.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
const { router, game } = await createFakeApi(fixture);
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

const rowsOf = (root) => byClass(root, "account-row").filter((row) => byClass(row, "game-picture").length);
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
const TABS = [
    [STAMPS, undefined, "item"],
    [LIBRARY, undefined, "talent"],
    [ARMORY, "Resources", "royal"],
    [ARMORY, "Nodes", "royal"],
    ["src/ui/pages/world-4/cooking/2-meals.js", undefined, "meal"],
    ["src/ui/pages/world-4/cooking/4-spices.js", undefined, "spice"],
];

for (const [file, tab, kind] of TABS) {
    const page = `${file.split("/").pop()}${tab ? ` ${tab}` : ""}`;

    test(`${page}: without pictures from the game no row shows a box, and one strip is all that's asked`, async () => {
        const seen = askGame({ pictures: false });
        const root = await open(file, tab);
        assert.equal(rowsOf(root).filter(shows).length, 0);
        // Stamps' own picture, beside its title, is a stamp too, asked on its own.
        assert.equal(seen.filter(([k, ...names]) => k === kind && names.length > 1).length, 1);
        assert.ok(rowsOf(root).every((row) => text(byClass(row, "account-row__info")[0]).trim()));
        assert.equal(byClass(root, "account-row--picture").length, 0, "the save mark stays where it was");
    });

    test(`${page}: every row shows its own picture; the first are in before the rows show`, async () => {
        const asked = askGame({});
        const root = await open(file, tab);
        const rows = rowsOf(root);
        assert.equal(rows.filter(shows).length, rows.length, "each row has its box from the start");
        // A row of one value makes room for its save mark on a phone (account.css); a node's table row has its own.
        const has = (row, name) => String(value(row.attributes.class)).split(" ").includes(name);
        assert.ok(rows.every((row) => has(row, "account-row--picture") !== has(row, "value-row")));
        await until(() => rows.every((row) => drawn(row).startsWith(`painted:${kind}:`)), "every picture");
        assert.ok(asked.every((batch) => batch.length - 1 <= 40));
        const names = asked.flatMap(([, ...batch]) => batch);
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
    await until(() => rowsOf(root).every((row) => !shows(row) || drawn(row).startsWith("painted:")), "every picture");
    const without = rowsOf(root).filter((row) => !shows(row));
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

// Each of these pages' tabs (the first one opens with the page), the pictures asked when it opens, and one row's own.
const WORLDS = [
    ["world-5/divinity/god.js", [[null, { god: 10 }, "Bagur", "god:9"]]],
    [
        "world-5/gaming/gaming.js",
        [
            ["Garden", { plant: 10 }, "Plant 2", "plant:b5"],
            ["Imports", { import: 9 }],
            ["Rat King", { plant: 90 }, "Mutation 9", "plant:a9"],
            ["Superbits", {}],
        ],
    ],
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
        "world-5/sailing/sailing.js",
        [
            ["Boats", { boat: 8 }, "Boat 13", "boat:0"],
            ["Captains", { captain: 7 }],
            ["Islands", { treasure: 17 }],
            ["Artifacts", { artifact: 41 }],
            // Every island's first treasure is its mark on Islands.
            ["Loot Pile", { treasure: 18 }, "The Maw treasure 2", "treasure:34"],
        ],
    ],
    ["world-7/clam-work/clam-work.js", [[null, { item: 1 }, "Pearls", "item:ClamPearl0"]]],
    ["world-7/coral-reef/1-coral.js", [[null, { reef: 5 }, "The Gallery gives higher", "reef:D1"]]],
    ["world-7/gallery/1-trophy.js", [[null, { item: 10 }, "Trophy", "item:Trophy1"]]],
    ["world-7/gallery/2-nametag.js", [[null, { item: 10 }, "Nametag", "item:EquipmentNametag1"]]],
    ["world-7/glimbo/glimbo.js", [[null, { item: 22 }]]],
    [
        "world-7/jelly-operator/jelly-operator.js",
        [
            ["Upgrades", { jelly: 40 }, "Unlock the Amoeba Cell!", "jelly:Upg0"],
            ["Cells", { jelly: 8 }],
        ],
    ],
    [
        "world-7/legend-talents/legend-talents.js",
        [[null, { "legend-talent": 40 }, "Super Talent PTS", "legend-talent:1"]],
    ],
    [
        "world-7/menagerie/menagerie.js",
        [
            ["Overview", {}],
            ["Unlocks", { menagerie: 25 }],
            ["Boosts", { menagerie: 25 }, "Drop Rate", "menagerie:IconP24"],
            ["Missions", { menagerie: 34 }],
            ["Side jellies", { menagerie: 6, cave: 14 }, "Spelunking progress", "menagerie:Jelly6"],
        ],
    ],
    ["world-7/minehead/minehead.js", [[null, { minehead: 30 }]]],
    ["world-7/research/observations.js", [[null, { observation: 43 }, "Happy Tree", "observation:42"]]],
    ["world-7/spelunking/1-caves.js", [[null, { cave: 115 }, "Sedimeadow", "cave:Door1"]]],
    ["world-7/spelunking/2-shop.js", [[null, { cave: 68 }, "Discovering the POW", "cave:ShopUpg1"]]],
    ["world-7/spelunking/3-lore.js", [[null, { cave: 7 }]]],
    ["world-7/sushi-station/1-general.js", [[null, { sushi: 67 }, "Chromatic Nigiri", "sushi:63"]]],
    ["world-7/sushi-station/3-shop.js", [[null, { sushi: 46 }, "Faster Fuel generation", "sushi:Upg8"]]],
];

for (const [file, tabs] of WORLDS) {
    const page = `src/ui/pages/${file}`;

    test(`${file}: only the open tab's pictures are asked, each once, and each row has its own`, async () => {
        const asked = askGame({});
        const root = (await importRepo(page)).default.component();
        await until(() => rowsOf(root).length > 0, "the rows");
        // The menu asks for a mob of its own now and then.
        const names = () =>
            asked.flatMap(([kind, ...batch]) => (kind === "mob" ? [] : batch.map((name) => `${kind}:${name}`)));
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
        // With every tab opened, no row is left with an empty box, but Sushi's Fuel and Bucks: they have none.
        const empty = rowsOf(root).filter((row) => shows(row) && !drawn(row).startsWith("painted:"));
        assert.ok(empty.length <= (file.includes("1-general") ? 2 : 0), empty.map(text).join());
    });

    test(`${file}: without pictures from the game no row shows a box`, async () => {
        const asked = askGame({ pictures: false });
        const root = (await importRepo(page)).default.component();
        await until(() => rowsOf(root).length > 0, "the rows");
        for (const [i, [tab, wanted]] of tabs.entries()) {
            // The page opens on the tab the test above left it on.
            if (i) asked.length = 0;
            if (tab) click(button(root, tab));
            if (Object.keys(wanted).length) await until(() => asked.length > 0, "the pictures to be asked");
            await new Promise((resolve) => setTimeout(resolve, 20));
            assert.equal(rowsOf(root).filter(shows).length, 0);
        }
    });
}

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
        await until(() => rowsOf(root).length >= items.length, "the rows");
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
        const rowAt = (name) => rowsOf(rowOf(name))[0];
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
        const root = (await importRepo("src/ui/pages/world-5/sailing/sailing.js")).default.component();
        await until(() => button(root, "Boats") && rowsOf(root).length > 0, "the rows");
        click(button(root, "Boats"));
        await until(() => drawn(rowNamed(root, "Boat 2")) === "painted:boat:1", "the first look");
        const row = rowNamed(root, "Boat 2");
        const input = elements(row).find((node) => node.nodeName === "input");
        input.listeners.focus?.({ target: input });
        input.value = "900";
        input.listeners.input({ target: input });
        row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        await until(() => drawn(row) === "painted:boat:5", "the next look");
        assert.equal(drawn(rowNamed(root, "Boat 3")), "painted:boat:1");
    } finally {
        computed._customBlock_Sailing = was;
        boats.forEach((boat, i) => game.gga.Boats[i].splice(0, boat.length, ...boat));
    }
});

test("Lore: a boss that didn't come shows after Refresh", async () => {
    askGame({ missing: ["Boss1"] });
    const root = await open("src/ui/pages/world-7/spelunking/3-lore.js");
    const hidden = () => rowsOf(root).filter((row) => !shows(row)).length;
    await until(() => hidden() > 0, "a chapter without its boss");
    askGame({});
    click(button(root, "Refresh"));
    await until(() => hidden() === 0, "its picture");
});
