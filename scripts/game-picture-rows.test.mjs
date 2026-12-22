// The game's pictures on Stamps, Library, Royal Armory and Worlds 1, 2 and 4 (GamePicture), on the fake game with stand-in pictures: no
// game picture is ever in the repo or its tests.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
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
            putImageData: () => {},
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
        if (!OWN_MARK.some((name) => file.endsWith(name)))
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

const W1 = "src/ui/pages/world-1";
const W2 = "src/ui/pages/world-2";

test("Statues: the picture is the statue in its tier, and follows a picked tier", async () => {
    const was = [...game.gga.StatueG];
    try {
        game.gga.StatueG.splice(0, 4, 0, 1, 2, 3);
        const asked = askGame({});
        const root = await open(`${W1}/statues/statues.js`);
        await until(() => drawn(rowsOf(root)[3]).startsWith("painted:"), "the fourth statue");
        assert.deepEqual(
            rowsOf(root).slice(0, 4).map(drawn),
            ["1", "G2", "O3", "Z4"].map((name) => `painted:statue:${name}`)
        );
        // Its other tiers come after, so a pick shows at once.
        await until(() => asked.flatMap(([, ...names]) => names).includes("Z1"), "the other tiers");
        click(button(rowsOf(root)[0], "Zenith"));
        await until(() => drawn(rowsOf(root)[0]) === "painted:statue:Z1", "the picked tier");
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
    const drawnNow = () => rowsOf(root).map((row) => drawn(row).split(":")[2]);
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
        assert.equal(rowsOf(root).filter(shows).length, 0);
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
        rowsOf(root).map((row) => value(row.attributes.class).match(/sigil-row--(-?\d)/)[1]),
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
    const field = () => elements(rowsOf(root)[0]).find((node) => node.nodeName === "input");
    let release;
    try {
        const asked = askGame({ gate: new Promise((resolve) => (release = resolve)) });
        box[0] = level - 7;
        click(button(root, "Refresh"));
        await until(() => String(value(field().attributes.value)) === String(level - 7), "the new level");
        assert.equal(asked.length, 0, "the pictures are still on their way");
        release();
        await until(() => asked.length === 1 && rowsOf(root).every(shows), "the pictures");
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

test("Cauldrons and Islands: only the tab with pictures asks for them, once it opens; the rest keeps its rows", async () => {
    for (const [file, tab, kind, names, without] of [
        [`${W2}/alchemy/2-cauldrons.js`, "Liquids", "liquid", ["1_x1", "2_x1", "3_x1", "4_x1"], "Draconic cauldrons"],
        [`${W2}/islands/islands.js`, "Trash", "island", ["0_x1", "1_x1"], "Emporium Bonus Bribe"],
    ]) {
        const asked = askGame({});
        const root = (await importRepo(file)).default.component();
        await until(() => rowsOf(root).length > 0, "the rows");
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.ok(!asked.some(([k, ...rest]) => k === kind && rest.length > 1), `${tab} isn't open yet`);
        assert.equal(byClass(root, "account-row--picture").length, 0);
        click(button(root, tab));
        await until(() => asked.some(([k]) => k === kind), "its pictures to be asked");
        assert.deepEqual(asked.find(([k, ...rest]) => k === kind && rest.length > 1).slice(1), names);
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
