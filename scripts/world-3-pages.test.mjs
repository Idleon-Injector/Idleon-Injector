// World 3 pages on the fake game (review sweep, world-3a): a change starts from what the game holds now, goes to the
// character or slot it was asked for, and its result shows where the player acted.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { importRepo, loadUi, pathsRead, pressField, pressNamed, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
// An Undo reloads the open page. Pages from earlier tests must not join its reads.
const { store } = await loadUi(router, { pagesEnd: true });
// The change log hears a click before the row does. Its root lives for the whole file.
const { startChangeLog } = await importRepo("src/ui/services/changeLog.js");
const clicks = globalThis.document.createElement("div");
startChangeLog(store.app, clicks);
const gga = game.gga;
globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 0);

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const classes = (node) => {
    const value = node?.attributes?.class;
    return String((typeof value === "function" ? value() : value) ?? "");
};
const byClass = (root, name) => elements(root).filter((node) => classes(node).split(" ").includes(name));
const buttonIn = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const click = (node) => node.listeners.click({ preventDefault() {}, stopPropagation() {}, clientX: 0, clientY: 0 });

const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) => classes(node).includes("is-hidden-until-ready"));
const openPage = async (file, ready) => {
    const root = (await importRepo(file)).default.component();
    await until(() => ready(root) && pageRead(root), `${file} to load`);
    return root;
};

// The game answers the write requests whose body matches with a failure, as when the connection drops.
const failWrites = (pattern) => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write") && pattern.test(options.body)) {
            return new Response(JSON.stringify({ error: "the game refused" }), {
                status: 500,
                headers: { "content-type": "application/json" },
            });
        }
        return realFetch(url, options);
    };
    return () => (globalThis.fetch = realFetch);
};
const quietly = async (task) => {
    const realError = console.error;
    console.error = () => {};
    try {
        return await task();
    } finally {
        console.error = realError;
    }
};
const settledButton = (node) => /account-btn--(success|error)/.test(classes(node));

// A hat or a set is one row with a switch: flipping it saves at once, and a refused save says why on the switch.
const switchOf = (row) => elements(row).find((node) => node.nodeName === "input" && node.attributes.role === "switch");
const flip = (row, on) => switchOf(row).listeners.change({ target: { checked: on } });
const switchFailed = (row) => classes(byClass(row, "state-switch")[0]).includes("is-failed");

const HAT_RACK = "src/ui/pages/world-3/hat-rack/hat-rack.js";
const { PREMIUM_HATS } = await import("./page-shots/data/world-3-game.mjs");
const hat = (n) => PREMIUM_HATS[n - 1][0];
const spaced = (words) => words.replace(/\s/g, " "); // a % stays with its word by a no-break space
const hatTiles = (root) => byClass(root, "press-tile");
/** A hat's picture, found by the id its search words end with; and what stands on the right for it once pressed. */
const hatTile = (root, itemId) => hatTiles(root).find((tile) => tile.attributes["data-search"].endsWith(` ${itemId}`));
const pressHat = async (root, itemId) => {
    const tile = hatTile(root, itemId);
    const name = text(byClass(tile, "press-tile__name")[0]);
    if (tile.attributes["aria-pressed"] !== "true") tile.listeners.click({ detail: 1, currentTarget: tile });
    const side = () =>
        byClass(root, "press-side__one")
            .slice(1)
            .find((one) => !one.attributes.hidden && text(byClass(one, "press-head__name")[0]) === name);
    await until(side, `${name} on the right`);
    return side();
};
const onRack = (root, itemId) => !classes(hatTile(root, itemId)).includes("is-bare");
const setRack = (rack, slab) => {
    gga.Spelunk[46] = rack;
    gga.Cards[1] = slab;
};

test("Hat Rack: every premium hat is a picture, and its switch takes it off the rack and the Slab at once", async () => {
    setRack([hat(1), hat(2)], [hat(1)]);
    const root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 12);
    flip(await pressHat(root, hat(1)), false);
    await until(() => !gga.Spelunk[46].includes(hat(1)), "the hat to come off");
    assert.deepEqual([...gga.Spelunk[46]], [hat(2)]);
    assert.deepEqual([...gga.Cards[1]], []);

    flip(await pressHat(root, hat(5)), true);
    await until(() => gga.Spelunk[46].includes(hat(5)), "the hat to go on");
    assert.deepEqual([...gga.Spelunk[46]], [hat(2), hat(5)]);
    // Every premium hat on the rack goes in the Slab with an add, the one already there too.
    assert.deepEqual([...gga.Cards[1]], [hat(2), hat(5)]);
});

test("Hat Rack: Add all and a switch keep what the game added after the page read it", async () => {
    setRack([hat(1), hat(2)], [hat(6), hat(7)]);
    const root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 12);

    // The player keeps playing: the game adds loot to the Slab and a hat to the rack.
    gga.Cards[1].push("NewLoot");
    gga.Spelunk[46].push(hat(3));

    const addAll = buttonIn(root, "Add all");
    click(addAll);
    await until(() => settledButton(addAll), "Add all to finish");
    assert.match(classes(addAll), /account-btn--success/);
    assert.ok(gga.Cards[1].includes("NewLoot"), "the loot the game added stays in the Slab");
    assert.equal(gga.Spelunk[46][2], hat(3), "the hat the game added stays on the rack");
    assert.equal(gga.Spelunk[46].length, 12, "every premium hat is on the rack");

    gga.Cards[1].push("LaterLoot");
    gga.Spelunk[46].push("InGameHat");
    flip(await pressHat(root, hat(1)), false);
    await until(() => !gga.Spelunk[46].includes(hat(1)), "the hat to come off");
    assert.ok(gga.Spelunk[46].includes("InGameHat"), "the hat the game added stays on the rack");
    assert.ok(gga.Cards[1].includes("LaterLoot"), "the loot the game added stays in the Slab");
    await until(() => hatTile(root, "InGameHat"), "the page to show the other hat the rack holds");
});

// Review of #207: a hat the game added rebuilt every line, so a switch lost its focus and its save's state.
test("Hat Rack: a hat the game adds gets its own picture, and the pressed one's right side stays as it is", async () => {
    setRack([hat(1), hat(2)], [hat(1), hat(2)]);
    const root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 12);
    const before = await pressHat(root, hat(1));

    gga.Spelunk[46].push("InGameHat");
    click(buttonIn(root, "Refresh"));
    await until(() => hatTile(root, "InGameHat"), "the page to show the hat the game added");
    assert.equal(await pressHat(root, hat(1)), before, "the pressed hat keeps its switch");
    assert.equal(hatTiles(root).at(-1), hatTile(root, "InGameHat"), "the new hat comes last");
});

test("Hat Rack: only the hats are read, never the game's whole item list, and another item on the rack by its id", async () => {
    setRack([hat(1), "Copper"], [hat(1)]);
    const realFetch = globalThis.fetch;
    const reads = [];
    globalThis.fetch = (url, options) => {
        if (/ItemDefinitionsGET/.test(options?.body)) reads.push([String(url), JSON.parse(options.body)]);
        return realFetch(url, options);
    };
    let root;
    try {
        root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 13);
    } finally {
        globalThis.fetch = realFetch;
    }
    assert.ok(
        reads.every(([url, body]) => url.endsWith("/read-entries") && body.fields.length),
        "a read of the whole list stops the game while it is copied"
    );
    assert.deepEqual(reads.at(-1)[1].keys, ["Copper"]);
    assert.match(text(hatTile(root, "Copper")), /Copper Ore.*Not a premium hat/);
});

test("Hat Rack: a saved change shows even when another item's name can't be read, and Refresh gets the name", async () => {
    setRack([hat(1), hat(2)], [hat(1), hat(2)]);
    const root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 12);
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        if (/ItemDefinitionsGET/.test(options?.body)) throw new Error("the connection dropped");
        return realFetch(url, options);
    };
    try {
        gga.Spelunk[46].push("Copper");
        await quietly(async () => {
            flip(await pressHat(root, hat(1)), false);
            await until(() => hatTile(root, "Copper"), "the page to show what the rack holds");
        });
    } finally {
        globalThis.fetch = realFetch;
    }
    assert.deepEqual([...gga.Spelunk[46]], [hat(2), "Copper"]);
    assert.deepEqual(
        [hat(1), hat(2), "Copper"].map((itemId) => onRack(root, itemId)),
        [false, true, true]
    );
    assert.doesNotMatch(text(hatTile(root, "Copper")), /Copper Ore/);

    click(buttonIn(root, "Refresh"));
    await until(() => /Copper Ore/.test(text(hatTile(root, "Copper"))), "the item's name");
    assert.equal(hatTiles(root).length, 13, "the item has one picture");
});

test("Hat Rack: the menu's search finds every premium hat, the one with a name for an id too", async () => {
    const lines = await (await importRepo(HAT_RACK)).default.lines();
    assert.equal(lines.length, PREMIUM_HATS.length);
    assert.ok(
        lines.some(([name]) => name === "Ice Cream Sundae"),
        "EquipmentHatsBeg1 is one of them"
    );
});

test("Hat Rack: an Add all the game refuses leaves the rack alone, and one that lands can be undone", async () => {
    setRack([hat(1), hat(2)], []);
    const root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 12);
    const addAll = buttonIn(root, "Add all");

    const restore = failWrites(/"gga\.Spelunk\[46\]"/);
    try {
        await quietly(async () => {
            click(addAll);
            await until(() => settledButton(addAll), "Add all to finish");
        });
    } finally {
        restore();
    }
    assert.match(classes(addAll), /account-btn--error/);
    assert.deepEqual([...gga.Spelunk[46]], [hat(1), hat(2)]);

    click(addAll);
    await until(
        () => gga.Spelunk[46].length === 12 && gga.Cards[1].length === 12,
        "every hat on the rack and in the Slab"
    );
    assert.deepEqual([...gga.Spelunk[46]].slice(0, 2), [hat(1), hat(2)], "the ones on it stay first");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const rackChange = (await fetchChanges()).actions[0].entries.find(({ path }) => /Spelunk\[46\]/.test(path));
    assert.deepEqual(rackChange.before, [hat(1), hat(2)], "Undo all has the old rack to put back");
});

test("Hat Rack: a hat a flip put on the rack but couldn't put in the Slab goes there with the next add", async () => {
    setRack([hat(1)], [hat(1)]);
    const root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 12);
    const row = await pressHat(root, hat(2));

    const restore = failWrites(/"gga\.Cards\[1\]"/);
    try {
        await quietly(async () => {
            flip(row, true);
            await until(() => switchFailed(row), "the switch to say why");
        });
    } finally {
        restore();
    }
    assert.ok(gga.Spelunk[46].includes(hat(2)), "the hat landed on the rack");
    assert.ok(!gga.Cards[1].includes(hat(2)), "the Slab refused it");

    flip(await pressHat(root, hat(3)), true);
    await until(() => gga.Cards[1].includes(hat(3)), "the next add to finish");
    assert.ok(gga.Cards[1].includes(hat(2)), "the earlier hat is in the Slab now");
});

test("Hat Rack: loot the game adds to the Slab while a flip writes it is kept", async () => {
    setRack([hat(1)], [hat(1)]);
    const root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 12);
    const row = await pressHat(root, hat(2));
    const realFetch = globalThis.fetch;
    let added = false;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write") && /"gga\.Cards\[1\]"/.test(options.body) && !added) {
            added = true;
            gga.Cards[1].push("NewLoot"); // the game found loot after the page read the Slab
        }
        return realFetch(url, options);
    };
    try {
        await quietly(async () => {
            flip(row, true);
            await until(() => switchFailed(row), "the Slab write to be refused");
        });
    } finally {
        globalThis.fetch = realFetch;
    }
    assert.ok(gga.Cards[1].includes("NewLoot"), "the loot stays in the Slab");

    flip(await pressHat(root, hat(3)), true);
    await until(() => gga.Cards[1].includes(hat(2)), "the next add to put the earlier hat in the Slab");
    assert.ok(gga.Cards[1].includes("NewLoot"), "the loot is still there");
});

test("Hat Rack: a removal the Slab refuses says why on its switch, and the next flip takes it off", async () => {
    setRack([hat(1), hat(2)], [hat(1)]);
    const root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 12);
    gga.Spelunk[46].push(hat(3)); // the game changed the rack meanwhile

    const restore = failWrites(/"gga\.Cards\[1\]"/);
    const row = await pressHat(root, hat(1));
    try {
        await quietly(async () => {
            flip(row, false);
            await until(() => switchFailed(row), "the switch to say why");
        });
    } finally {
        restore();
    }
    assert.deepEqual([...gga.Spelunk[46]], [hat(1), hat(2), hat(3)], "the hats are still on the rack");

    flip(row, false);
    await until(() => !gga.Spelunk[46].includes(hat(1)), "the next flip to take it off");
    assert.deepEqual([...gga.Spelunk[46]], [hat(2), hat(3)]);
    assert.deepEqual([...gga.Cards[1]], []);
    await until(() => !switchFailed(row), "the reason to go");
});

// Hat pictures come from the player's running game. The game's helper is wrapped so a test sees what was asked, and
// (with `pictures`) answers with stand-ins: every hat is 20x10 with its hat in the middle 10x6, but hat 12 is a tall
// 4x60 hat and the game has no picture of hat 3. A canvas's data URL names the hat drawn into it. The pictures stay in
// the menu's memory for its session, so the test without pictures comes first.
const hatStrips = new Map();
const askGame = ({ pictures }) => {
    const asked = [];
    const realHelper = game.page.getGamePictures;
    const realCreate = globalThis.document.createElement;
    const realImage = globalThis.Image;
    game.page.getGamePictures = (kind, names) => {
        if (kind !== "item") return realHelper(kind, names); // the page's own picture, beside its title
        asked.push([kind, ...names]);
        if (!pictures) return realHelper(kind, names);
        const png = `data:image/png;base64,${Buffer.from(names.join(",")).toString("base64")}`;
        hatStrips.set(png, names);
        return {
            png,
            pictures: names.map((name, i) =>
                name === hat(3)
                    ? null
                    : { x: i * 100, ...(name === hat(12) ? { width: 4, height: 60 } : { width: 20, height: 10 }) }
            ),
        };
    };
    if (pictures) {
        globalThis.Image = class {
            decode() {
                return Promise.resolve();
            }
        };
        globalThis.document.createElement = (name) => {
            const node = realCreate(name);
            if (name !== "canvas") return node;
            // A canvas holds a strip (`strip`: its hats, 100 px each) or one hat out of one.
            node.getContext = () => ({
                drawImage: (source, x, ...rest) => {
                    const strip = hatStrips.get(source.src) ?? source.strip;
                    const cutOut = rest.length > 3 && strip?.[Math.floor(x / 100)];
                    node.strip = cutOut ? null : strip?.slice(-x / 100);
                    node.hat = cutOut || source.hat;
                },
                putImageData: () => {},
                // The tall hat fills its picture; the others fill the middle 10x6 of theirs.
                getImageData: (x, y, w, h) => {
                    const data = new Uint8ClampedArray(w * h * 4);
                    for (let py = 0; py < h; py++)
                        for (let px = 0; px < w; px++) {
                            const at = px % 100;
                            const full = node.strip?.[Math.floor(px / 100)] === hat(12) && at < 4;
                            if (full || (at >= 5 && at < 15 && py >= 2 && py < 8)) data[(py * w + px) * 4 + 3] = 255;
                        }
                    return { data };
                },
                clearRect: () => {},
            });
            node.toDataURL = () => `painted:${node.hat}`;
            return node;
        };
    }
    return {
        asked,
        restore: () => {
            game.page.getGamePictures = realHelper;
            globalThis.document.createElement = realCreate;
            globalThis.Image = realImage;
        },
    };
};

test("Hat Rack: a hat's name leads its picture and its big one, and what it adds is under it", async () => {
    setRack(["InGameHat", hat(11)], []);
    const root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 13);
    const words = (tile) =>
        ["press-tile__name", "press-tile__note"].map((name) => spaced(text(byClass(tile, name)[0])).trim());
    const topper = "3rd Anniversary Ice Cream Topper";
    assert.deepEqual(words(hatTile(root, hat(11))), [topper, "XP From Monsters · Drop Rate"]);
    assert.deepEqual(words(hatTile(root, "InGameHat")), ["InGameHat", "Not a premium hat"]);
    assert.deepEqual(
        [hat(11), hat(1)].map((itemId) => onRack(root, itemId)),
        [true, false]
    );
    const side = await pressHat(root, hat(11));
    assert.equal(byClass(side, "press-switch")[0].attributes["data-change-label"], `${topper} · On rack`);
    assert.match(spaced(text(byClass(side, "press-head")[0])), /Drop Rate %$/);
});

test("Hat Rack: without pictures from the game the names stand alone, and the switches work as before", async () => {
    setRack([hat(1)], [hat(1)]);
    const { asked, restore } = askGame({ pictures: false });
    try {
        const root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 12);
        assert.deepEqual(new Set(asked[0]), new Set(["item", ...PREMIUM_HATS.map(([id]) => id)]));
        assert.equal(byClass(root, "no-pictures").length, 1);
        flip(await pressHat(root, hat(2)), true);
        await until(() => gga.Spelunk[46].includes(hat(2)), "the hat to go on");
        assert.ok(gga.Cards[1].includes(hat(2)));
    } finally {
        restore();
    }
});

test("Hat Rack: pictures from the game stand in the boxes, and a page read again asks only for the missing one", async () => {
    setRack([hat(1)], [hat(1)]);
    const { asked, restore } = askGame({ pictures: true });
    try {
        const root = await openPage(HAT_RACK, (r) => hatTiles(r).length === 12);
        assert.equal(byClass(root, "no-pictures").length, 0);
        assert.equal(asked.length, 1, "12 hats: one strip");
        click(buttonIn(root, "Refresh"));
        await until(() => asked.length === 2, "the refresh to ask again");
        assert.deepEqual(asked[1], ["item", hat(3)]);
    } finally {
        restore();
    }
});

test("Pictures are asked 40 at a time, each once, also by two pages at the same time", async () => {
    const { art, loadArt } = await importRepo("src/ui/services/gamePictures.js");
    const { asked, restore } = askGame({ pictures: true });
    const many = Array.from({ length: 95 }, (_, i) => `EquipmentHats${201 + i}`);
    try {
        await Promise.all([loadArt("item", many), loadArt("item", many)]);
        assert.deepEqual(
            asked.map((batch) => batch.length - 1),
            [40, 40, 15]
        );
        assert.deepEqual(
            asked.flatMap(([, ...batch]) => batch),
            many
        );
        assert.ok(many.every((id) => art.get(`item:${id}`)));
    } finally {
        for (const id of many) art.delete(`item:${id}`);
        restore();
    }
});

test("Loading leaves another page's missing pictures missing", async () => {
    const { art, loadArt } = await importRepo("src/ui/services/gamePictures.js");
    const { restore } = askGame({ pictures: true });
    art.set("card:Z9", null);
    try {
        await loadArt("item", [hat(3)]);
        assert.equal(art.get("card:Z9"), null);
    } finally {
        art.delete("card:Z9");
        restore();
    }
});

const SMITHY = "src/ui/pages/world-3/armor-smithy/armor-smithy.js";
const smithySets = (root) => byClass(root, "press-tile");
// "GOLD_SET": the page names it as a player reads it.
const pressSet = (root, setKey) => {
    const name = setKey.replace("_SET", "").toLowerCase();
    return pressNamed(root, `${name.charAt(0).toUpperCase()}${name.slice(1)} Set`);
};

test("Smithy: every set is a picture, and its Unlocked switch takes it out of the Smithy at once", async () => {
    gga.OptionsListAccount[379] = "0,COPPER_SET,GOLD_SET";
    const root = await openPage(SMITHY, (r) => smithySets(r).length === 4);
    flip(await pressSet(root, "GOLD_SET"), false);
    await until(() => gga.OptionsListAccount[379] === "0,COPPER_SET", "the set to come out");
    flip(await pressSet(root, "IRON_SET"), true);
    await until(() => gga.OptionsListAccount[379] === "0,COPPER_SET,IRON_SET", "the set to go in");
});

test("Smithy: a switch and Unlock all keep a set the game stored after the page read the list", async () => {
    gga.OptionsListAccount[379] = "0,COPPER_SET,GOLD_SET";
    const root = await openPage(SMITHY, (r) => smithySets(r).length === 4);

    // In game, the player completes a set and the game stores it.
    gga.OptionsListAccount[379] += ",IRON_SET";
    flip(await pressSet(root, "GOLD_SET"), false);
    await until(() => gga.OptionsListAccount[379] === "0,COPPER_SET,IRON_SET", "the set to come out");

    // It waits for the read after the switch.
    const unlockAll = buttonIn(root, "Unlock all");
    await until(() => !unlockAll.attributes.disabled, "Unlock all to be ready");
    gga.OptionsListAccount[379] += ",PLATINUM_SET";
    click(unlockAll);
    await until(() => settledButton(unlockAll), "Unlock all to finish");
    for (const setKey of ["COPPER_SET", "IRON_SET", "PLATINUM_SET", "GOLD_SET", "AMAROK_SET"]) {
        assert.ok(gga.OptionsListAccount[379].split(",").includes(setKey), `${setKey} is stored`);
    }
});

test("Smithy: a switch that can't read the stored sets says why on its row, and nothing changes", async () => {
    gga.OptionsListAccount[379] = "0,COPPER_SET,GOLD_SET";
    const root = await openPage(SMITHY, (r) => smithySets(r).length === 4);

    const realFetch = globalThis.fetch;
    let failed = 0;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/gga/read") && /OptionsListAccount\[379\]/.test(options.body) && failed++ === 0) {
            return new Response(JSON.stringify({ error: "the game is busy" }), {
                status: 500,
                headers: { "content-type": "application/json" },
            });
        }
        return realFetch(url, options);
    };
    const row = await pressSet(root, "GOLD_SET");
    try {
        await quietly(async () => {
            flip(row, false);
            await until(() => switchFailed(row), "the switch to say why");
        });
    } finally {
        globalThis.fetch = realFetch;
    }
    assert.equal(gga.OptionsListAccount[379], "0,COPPER_SET,GOLD_SET");
});

// The game switches characters: the one in play saves its live copy, and the next one's copy becomes the live one.
const switchCharacter = (name) => {
    const db = gga.PlayerDATABASE.h;
    const from = gga.UserInfo[0];
    for (const key of Object.keys(db[from].h)) if (key in gga) db[from].h[key] = structuredClone(gga[key]);
    for (const key of Object.keys(db[name].h)) if (key in gga) gga[key] = structuredClone(db[name].h[key]);
    gga.UserInfo[0] = name;
};
const typeAndEnter = async (row, value) => {
    const [input] = elements(row).filter((node) => node.nodeName === "input");
    input.value = String(value);
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => /save-state--(success|error)/.test(classes(byClass(row, "save-state")[0])), "the save to finish");
};

// A pressed mob stands on the right with its characters' kills. The grids: the minibosses, the skulls, then W1 to W7.
const mobTiles = (root, world) => byClass(byClass(root, "press-grid")[world && world + 1], "press-tile");
const openDeathNote = () =>
    openPage("src/ui/pages/world-3/death-note/death-note.js", (r) => byClass(r, "press-grid").length === 9);
/** Presses a tile and hands back what stands on the right for it. */
const pressTile = async (root, tile) => {
    if (tile.attributes["aria-pressed"] !== "true") tile.listeners.click({ detail: 1, currentTarget: tile });
    const name = text(byClass(tile, "press-tile__name")[0]);
    const side = () =>
        byClass(root, "press-side__one")
            .slice(1)
            .find((one) => !one.attributes.hidden && text(byClass(one, "press-head__name")[0]) === name);
    await until(side, `${name} on the right`);
    return byClass(side(), "press-lines")[0];
};
const pressMob = (root, world = 1, i = 0) => pressTile(root, mobTiles(root, world)[i]);
const playerRow = (row, name) =>
    byClass(row, "dn-player-row").find((r) => text(byClass(r, "account-row__name")[0]).replace("In play", "") === name);

test("Death Note: a kill count saves to the character on its row, whoever is in play now", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    // The real game keeps numbers for the kill requirement.
    gga.CustomLists.h.MapDetails = gga.CustomLists.h.MapDetails.map((map) => [[Number(map[0][0]), 0, 0]]);
    const required = gga.CustomLists.h.MapDetails[0][0][0];
    const db = gga.PlayerDATABASE.h;
    gga.KillsLeft2Advance[0][0] = required - 2;
    db.Lumi_Main.h.KillsLeft2Advance[0][0] = required - 2;
    db.Lumi_Alt.h.KillsLeft2Advance[0][0] = required - 5;
    const row = await pressMob(await openDeathNote());
    const mainRow = playerRow(row, "Lumi_Main");
    const altRow = playerRow(row, "Lumi_Alt");
    assert.match(text(mainRow), /In play/);

    switchCharacter("Lumi_Alt");
    await typeAndEnter(mainRow, 7);
    assert.match(classes(byClass(mainRow, "save-state")[0]), /save-state--success/);
    assert.equal(db.Lumi_Main.h.KillsLeft2Advance[0][0], required - 7, "Main's kills changed");
    assert.equal(gga.KillsLeft2Advance[0][0], required - 5, "Alt, in play, keeps its kills");

    await typeAndEnter(altRow, 9);
    assert.equal(gga.KillsLeft2Advance[0][0], required - 9, "Alt's live kills, the copy the game keeps, changed");
    assert.equal(db.Lumi_Alt.h.KillsLeft2Advance[0][0], required - 9);
    switchCharacter("Lumi_Main");
});

test("Death Note: History says a mob's kills as the page shows them, not the game's countdown", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    gga.CustomLists.h.MapDetails = gga.CustomLists.h.MapDetails.map((map) => [[Number(map[0][0]), 0, 0]]);
    const required = gga.CustomLists.h.MapDetails[0][0][0];
    gga.KillsLeft2Advance[0][0] = required - 2;
    gga.PlayerDATABASE.h.Lumi_Main.h.KillsLeft2Advance[0][0] = required - 2;
    const row = playerRow(await pressMob(await openDeathNote()), "Lumi_Main");
    const [input] = elements(row).filter((node) => node.nodeName === "input");
    // Key by key, as a player types it: more than the map asks for, so the game's counter goes below 0.
    const kills = String(required + 5000);
    for (let n = 1; n <= kills.length; n++) {
        input.value = kills.slice(0, n);
        input.listeners.input({ target: input });
    }
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => gga.KillsLeft2Advance[0][0] === -5000, "the kills to save");

    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const { lineOf } = await importRepo("src/ui/services/changeWords.js");
    const { formatNumber } = await importRepo("src/ui/utils/numberFormat.js");
    const line = lineOf((await fetchChanges()).actions[0], { cheats: [] });
    assert.deepEqual(line.change, { before: "2", after: formatNumber(Number(kills)) });
    assert.match(line.picture, /^mob:/);
});

// A talent is named once in the game's list, so its name finds its id; a book row is one with a field.
const { normalCase } = await importRepo("src/ui/components/views/account/accountShared.js");
const talentNames = gga.CustomLists.h.TalentIconNames.map(normalCase);
const tileName = (tile) => text(byClass(tile, "press-tile__name")[0]);
const bookTile = (root) =>
    byClass(root, "press-tile").find(
        (tile) => !/Locked/.test(text(tile)) && talentNames.filter((name) => name === tileName(tile)).length === 1
    );
const LIBRARY = "src/ui/pages/world-3/library/library.js";
const openLibrary = async () => {
    const root = await openPage(LIBRARY, bookTile);
    const name = tileName(bookTile(root));
    return { root, name, row: await pressField(root, name), id: talentNames.indexOf(name) };
};

test("Library: after a character switch, saves and Max all refuse instead of changing the new character", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    const { root, name, row, id } = await openLibrary();
    const mainBooks = structuredClone(gga.SkillLevelsMAX);

    // In game, the player switches to another character of the same class: its own books are live now.
    gga.UserInfo[0] = "Lumi_Alt";
    gga.SkillLevelsMAX = mainBooks.map((level) => (level > 0 ? 1 : level));
    const altBooks = structuredClone(gga.SkillLevelsMAX);

    await typeAndEnter(row, 5);
    assert.match(classes(byClass(row, "save-state")[0]), /save-state--error/);
    assert.match(text(byClass(row, "save-state__label")[0]), /^Character changed\. Refresh\.$/);
    assert.deepEqual(gga.SkillLevelsMAX, altBooks, "the character in play keeps its books");

    const maxBooks = buttonIn(root, "Max all");
    click(maxBooks);
    await until(() => settledButton(maxBooks), "Max all to finish");
    assert.match(classes(maxBooks), /account-btn--error/);
    assert.deepEqual(gga.SkillLevelsMAX, altBooks, "the character in play keeps its books");

    // The page read the game again and shows the character in play, so the next save goes to it.
    await until(() => !byClass(root, "press-values").includes(row), "the talents to be the new character's");
    const altRow = await pressField(root, name);
    assert.notEqual(altRow, row, "the talent is the new character's");
    await typeAndEnter(altRow, 5);
    await until(() => classes(byClass(altRow, "save-state")[0]).includes("save-state--success"), "the save to land");
    assert.equal(gga.SkillLevelsMAX[id], 5);
    gga.UserInfo[0] = "Lumi_Main";
    gga.SkillLevelsMAX = mainBooks;
});

// Review of #116: the live kills went to whoever was in play when the game wrote, checked only before the awaits.
test("Death Note: a switch while the live kills save leaves the new character's kills alone", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    gga.CustomLists.h.MapDetails = gga.CustomLists.h.MapDetails.map((map) => [[Number(map[0][0]), 0, 0]]);
    const required = gga.CustomLists.h.MapDetails[0][0][0];
    const db = gga.PlayerDATABASE.h;
    gga.KillsLeft2Advance[0][0] = required - 2;
    db.Lumi_Main.h.KillsLeft2Advance[0][0] = required - 2;
    db.Lumi_Alt.h.KillsLeft2Advance[0][0] = required - 5;
    const row = await pressMob(await openDeathNote());
    const mainRow = playerRow(row, "Lumi_Main");
    const hold = holdWrites();
    try {
        const save = quietly(() => typeAndEnter(mainRow, 7));
        await until(() => hold.held() === 1, "the live kills to reach the game");
        switchCharacter("Lumi_Alt");
        hold.release();
        await save;
        assert.equal(gga.KillsLeft2Advance[0][0], required - 5, "Alt, in play now, keeps its kills");
    } finally {
        hold.release();
        switchCharacter("Lumi_Main");
    }
});

// Celestial Skulls: one capped number, a small picture under the minibosses, the Crystal Skulls toward the next under its name.
const DEATH_NOTE = "src/ui/pages/world-3/death-note/death-note.js";
const openSkulls = async () => {
    const root = await openDeathNote();
    const [tile] = byClass(byClass(root, "press-grid")[1], "press-tile");
    assert.match(text(tile), /^Celestial Skulls\d+ \/ 28$/);
    const side = await pressTile(root, tile);
    return { root, side, tile, row: byClass(side, "account-row")[0] };
};
// Its line under the name; hidden once the skulls run out.
const skullNote = (side) => {
    const [line] = byClass(side, "press-head__line");
    return line.attributes.hidden ? "" : text(line);
};
const setSkulls = (skulls, crystal) => {
    gga.OptionsListAccount[670] = skulls;
    gga.OptionsListAccount[671] = crystal;
};

test("Death Note: the skulls show capped at the Death Note mobs, with the Crystal Skulls toward the next", async () => {
    setSkulls(3, 2);
    const { row, side } = await openSkulls();
    // 28 mobs in the fake game's Death Note; the next skull needs 1 + 3 + 2·floor(3/10) = 4.
    assert.equal(skullNote(side), "Crystal Skulls · 2 of 4");
    assert.ok(buttonIn(row, "Max"), "a capped value has Max");
});

test("Death Note: a typed skull count saves, starts its Crystal Skulls at 0 and lets the game work out the next mob", async () => {
    setSkulls(3, 2);
    gga.DNSM.h.CelSkl_T = "mob3";
    const { row, side } = await openSkulls();
    await typeAndEnter(row, 12);
    assert.match(classes(byClass(row, "save-state")[0]), /save-state--success/);
    assert.equal(gga.OptionsListAccount[670], 12);
    assert.equal(gga.OptionsListAccount[671], 0);
    assert.ok(!("CelSkl_T" in gga.DNSM.h), "the game works out the next skull's mob again once its copy is gone");
    assert.equal(skullNote(side), "Crystal Skulls · 0 of 15");
});

test("Death Note: Max fills the skulls to the mobs' count, past which there's no target and no progress", async () => {
    setSkulls(3, 2);
    const { row, side } = await openSkulls();
    click(buttonIn(row, "Max"));
    await until(() => gga.OptionsListAccount[670] === 28, "Max to save");
    await until(() => skullNote(side) === "", "the progress to go once the skulls run out");
});

test("Death Note: a skull count over the cap is refused beside the field and writes nothing", async () => {
    setSkulls(3, 2);
    const { row } = await openSkulls();
    await typeAndEnter(row, 29);
    assert.match(text(byClass(row, "save-state__label")[0]), /max 28/);
    assert.equal(gga.OptionsListAccount[670], 3);
    assert.equal(gga.OptionsListAccount[671], 2);
});

test("Death Note: the same count the game holds keeps its Crystal Skulls", async () => {
    setSkulls(3, 2);
    const { row, side } = await openSkulls();
    gga.OptionsListAccount[670] = 7; // the player claims skulls meanwhile
    gga.OptionsListAccount[671] = 5;
    const [input] = elements(row).filter((node) => node.nodeName === "input");
    input.value = "7";
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => skullNote(side) === "Crystal Skulls · 5 of 8", "the game's Crystal Skulls to show");
    assert.equal(gga.OptionsListAccount[671], 5);
});

test("Death Note: trying again after the count saved but the old mob stayed clears the mob", async () => {
    setSkulls(3, 2);
    const { row, side } = await openSkulls();
    setSkulls(12, 0); // the try before saved the count, and the old mob stayed
    gga.DNSM.h.CelSkl_T = "mob3";
    const [input] = elements(row).filter((node) => node.nodeName === "input");
    input.value = "12";
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => skullNote(side) === "Crystal Skulls · 0 of 15", "the game's count to show");
    assert.ok(!("CelSkl_T" in gga.DNSM.h), "the old mob goes");
    assert.equal(gga.OptionsListAccount[670], 12);
});

test("Death Note: Undo of a skull save puts the count and Crystal Skulls back and clears the mob again", async () => {
    setSkulls(3, 2);
    const { row } = await openSkulls();
    await typeAndEnter(row, 12);
    assert.match(classes(byClass(row, "save-state")[0]), /save-state--success/);
    gga.DNSM.h.CelSkl_T = "mob12"; // the game worked out the new mob meanwhile
    await byClass(row, "save-state__undo")[0].listeners.click({});
    await until(() => gga.OptionsListAccount[670] === 3 && !("CelSkl_T" in gga.DNSM.h), "the undo to land");
    assert.equal(gga.OptionsListAccount[671], 2);
});

test("Death Note: a refused skull save says so on the row and shows what the game holds", async () => {
    setSkulls(3, 2);
    const { row, side } = await openSkulls();
    const restore = failWrites(/OptionsListAccount/);
    try {
        await quietly(() => typeAndEnter(row, 10));
    } finally {
        restore();
    }
    assert.match(classes(byClass(row, "save-state")[0]), /save-state--error/);
    assert.equal(gga.OptionsListAccount[670], 3);
    assert.equal(skullNote(side), "Crystal Skulls · 2 of 4");
    await typeAndEnter(row, 10); // returns at once: the row still shows the error
    await until(() => classes(byClass(row, "save-state")[0]).includes("save-state--success"), "trying again to work");
    assert.equal(gga.OptionsListAccount[670], 10);
});

test("Death Note: Set all sets the minibosses' kills and leaves the skulls alone", async () => {
    setSkulls(3, 2);
    const { root } = await openSkulls();
    byClass(root, "press-side__close")[0].listeners.click({});
    const setAllRow = byClass(root, "account-setall-row")[0];
    const button = buttonIn(setAllRow, "Set all");
    setAllRow.querySelector = () => button; // the fake DOM has no selectors; the page asks for its button
    const [input] = elements(setAllRow).filter((node) => node.nodeName === "input");
    input.value = "500";
    input.listeners.input({ target: input });
    click(button);
    await until(() => gga.Ninja[105].every((kills) => kills === 500), "Set all to land");
    assert.equal(gga.OptionsListAccount[670], 3);
    assert.equal(gga.OptionsListAccount[671], 2);
});

// Death Note skulls (3.1): each mob's skull is the opener of a pick of the skulls; a pick sets its kills to that skull's
// step. A world's mob's kills are its characters', each keeping its share; lowering asks in place first.
const { PLAYERS } = await import("./page-shots/data/shared.mjs");
const firstMap = () => {
    gga.CustomLists.h.MapDetails = gga.CustomLists.h.MapDetails.map((map) => [[Number(map[0][0]), 0, 0]]);
    return gga.CustomLists.h.MapDetails[0][0][0];
};
// The first World 1 mob's kills (its map is map 0) on each character: `kills` by name, 0 for the rest.
const setMobKills = (kills) => {
    const required = firstMap();
    for (const name of PLAYERS) gga.PlayerDATABASE.h[name].h.KillsLeft2Advance[0][0] = required - (kills[name] ?? 0);
    gga.KillsLeft2Advance[0][0] = required - (kills[gga.UserInfo[0]] ?? 0);
};
const dbKills = (name) => gga.CustomLists.h.MapDetails[0][0][0] - gga.PlayerDATABASE.h[name].h.KillsLeft2Advance[0][0];
const liveKills = () => gga.CustomLists.h.MapDetails[0][0][0] - gga.KillsLeft2Advance[0][0];
const isHidden = (node) => Boolean(node.attributes.hidden);
const skullOpener = (row) => byClass(row, "dn-skull-opener")[0];
const skullOption = (row, id) =>
    elements(row).find((node) => node.attributes.role === "option" && node.attributes["data-id"] === id);
// The skulls are made when the pick first opens.
const openSkullPick = (row) => {
    click(skullOpener(row));
    return until(() => skullOption(row, "0"), "the skulls to pick from");
};
const pickSkull = async (row, id) => {
    await openSkullPick(row);
    return click(skullOption(row, id));
};
const rowSaved = (row) => /save-state--success/.test(classes(byClass(row, "save-state")[0]));
const question = (row) => byClass(row, "dn-ask")[0];
const total = (row) => text(byClass(row, "dn-mob__total")[0]);

test("Death Note: a mob's skull shows what its kills earned on every character, and an empty slot below the first", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    gga.Rift[0] = 0; // Eclipse skulls not unlocked
    setMobKills({ Lumi_Main: 20_000, Lumi_Alt: 10_000 });
    const root = await openDeathNote();
    const row = await pressMob(root);
    // Without pictures from the game (the fake game has none) a skull says its name, on the picture and on the right.
    const note = (i) => byClass(mobTiles(root, 1)[i], "press-tile__note")[0];
    assert.equal(text(note(0)), "Normal30K");
    assert.equal(text(skullOpener(row)), "Normal");
    assert.equal(
        skullOpener(row).attributes["aria-label"],
        `${text(byClass(row, "press-head__name")[0])} skull: Normal`
    );
    assert.equal(total(row), "30K");
    // Every mob has its slot, a skull or not: the second mob has too few kills for one.
    assert.ok(classes(byClass(note(1), "dn-skull")[0]).includes("is-none"));
    assert.equal(text(skullOpener(await pressMob(root, 1, 1))), "None");
    await pressMob(root);
    assert.equal(skullOption(row, "0"), undefined, "a pick nobody opened has no skulls to draw");
    await openSkullPick(row);
    // The pick lists none and the seven skulls, each with the kills it needs; the earned one is marked.
    const options = elements(row).filter((node) => node.attributes.role === "option");
    assert.deepEqual(
        options.map((node) => text(node)),
        ["None0", "Normal25K", "Copper100K", "Iron250K", "Gold500K", "Platinum1M", "Dementia5M", "Lava100M"]
    );
    assert.equal(skullOption(row, "0").attributes["aria-selected"], "true");
});

test("Death Note: past 1B kills a mob's skull is Eclipse once the rift's bonus is on (Rift 20), else Lava", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 1_500_000_000 });
    const skullWord = async (root) => text(skullOpener(await pressMob(root)));
    try {
        gga.Rift[0] = 19;
        assert.equal(await skullWord(await openDeathNote()), "Lava");
        gga.Rift[0] = 20;
        const root = await openDeathNote();
        assert.equal(await skullWord(root), "Eclipse");
        await openSkullPick(await pressMob(root));
        assert.equal(text(skullOption(await pressMob(root), "7")), "Eclipse1B");
    } finally {
        gga.Rift[0] = 0;
    }
});

test("Death Note: picking a higher skull sets the mob's total to its step, each character keeping its share", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 20_000, Lumi_Alt: 10_000 });
    const root = await openDeathNote();
    const row = await pressMob(root);
    await pickSkull(row, "1"); // Copper: 100K
    await until(() => rowSaved(row), "the skull's kills to save");
    assert.equal(dbKills("Lumi_Main"), 66_667, "two thirds, and the spare kill to the bigger share");
    assert.equal(liveKills(), 66_667, "Main is in play: its live kills, the ones the game counts, too");
    assert.equal(dbKills("Lumi_Alt"), 33_333);
    assert.equal(dbKills("Lumi_Third"), 0, "a character with none keeps none");
    assert.equal(total(row), "100K");
    assert.equal(text(skullOpener(row)), "Copper");
    assert.ok(isHidden(question(row)), "raising asks nothing");
});

test("Death Note: kills on no character split evenly when a skull is picked", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({});
    const root = await openDeathNote();
    const row = await pressMob(root);
    await pickSkull(row, "0"); // Normal: 25K over the 11 characters
    await until(() => rowSaved(row), "the skull's kills to save");
    const each = PLAYERS.map((name) => (name === "Lumi_Main" ? liveKills() : dbKills(name)));
    assert.equal(
        each.reduce((a, b) => a + b, 0),
        25_000
    );
    assert.ok(Math.max(...each) - Math.min(...each) <= 1, `even: ${each}`);
});

test("Death Note: a lower skull asks in place first; Cancel changes nothing, Lower it saves", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 300_000, Lumi_Alt: 100_000 }); // Iron
    const root = await openDeathNote();
    const row = await pressMob(root);
    await pickSkull(row, "0");
    await until(() => !isHidden(question(row)), "the question to show under the row");
    assert.equal(
        text(byClass(question(row), "dn-ask__question")[0]),
        `Lower ${text(byClass(row, "account-row__name")[0])} to 25K kills?`
    );
    assert.equal(dbKills("Lumi_Main"), 300_000, "nothing written yet");
    click(buttonIn(question(row), "Cancel"));
    await until(() => isHidden(question(row)), "Cancel to close the question");
    assert.equal(dbKills("Lumi_Main"), 300_000);

    await pickSkull(row, NONE_ID);
    await click(buttonIn(question(row), "Lower it"));
    await until(() => rowSaved(row), "the lowered kills to save");
    assert.deepEqual([liveKills(), dbKills("Lumi_Main"), dbKills("Lumi_Alt")], [0, 0, 0], "none: no kills left");
    assert.ok(classes(byClass(skullOpener(row), "dn-skull")[0]).includes("is-none"));
});
const NONE_ID = "none";

test("Death Note: the skull a mob has changes nothing when picked again", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 30_000 }); // Normal, above its 25K
    const root = await openDeathNote();
    const row = await pressMob(root);
    const writes = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (url, options) => {
        if (String(url).includes("/write")) writes.push(url);
        return realFetch(url, options);
    };
    try {
        await pickSkull(row, "0");
    } finally {
        globalThis.fetch = realFetch;
    }
    assert.equal(writes.length, 0);
    assert.ok(isHidden(question(row)), "nor asks");
    assert.equal(liveKills(), 30_000);
});

test("Death Note: a refused skull save says why under the row, shows what the game holds, and can be tried again", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 20_000 });
    const root = await openDeathNote();
    const row = await pressMob(root);
    const restore = failWrites(/KillsLeft2Advance/);
    try {
        await quietly(() => pickSkull(row, "2"));
        await until(() => text(byClass(row, "dn-failed")[0]), "the failure to show");
    } finally {
        restore();
    }
    assert.match(text(byClass(row, "dn-failed")[0]), /\.$/);
    assert.equal(total(row), "20K", "what the game still holds");
    await pickSkull(row, "2");
    await until(() => rowSaved(row), "trying again to work");
    assert.ok(!text(byClass(row, "dn-failed")[0]), "the next try takes the failure away");
    assert.equal(liveKills(), 250_000);
});

test("Death Note: a character switch while a skull saves leaves the new character's kills alone", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 20_000, Lumi_Alt: 5_000 });
    const root = await openDeathNote();
    const row = await pressMob(root);
    const hold = holdWrites();
    try {
        const save = quietly(() => pickSkull(row, "1"));
        await until(() => hold.held() === 1, "the kills to reach the game");
        switchCharacter("Lumi_Alt");
        hold.release();
        await save;
        await until(() => text(byClass(row, "dn-failed")[0]), "the refusal to show");
        assert.equal(liveKills(), 5_000, "Alt, in play now, keeps its kills");
        assert.equal(dbKills("Lumi_Main"), 20_000);
    } finally {
        hold.release();
        switchCharacter("Lumi_Main");
    }
});

test("Death Note: picks made quickly one after another end on the last one", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 1_000 });
    const root = await openDeathNote();
    const row = await pressMob(root);
    await openSkullPick(row);
    const picks = ["1", "3", "5", "4"].map((id) => click(skullOption(row, id))); // Copper, Gold, Dementia, then Platinum
    await Promise.all(picks);
    await until(() => liveKills() === 1_000_000 && rowSaved(row), "the last pick to land");
    assert.equal(total(row), "1M");
});

// Minibosses: account-wide kills, the skull's pick saves through the row's own field.
const setMinibosses = (kills) => {
    gga.CustomLists.h.NinjaInfo[30] = kills.map((_, i) => `mob${i + 1}`);
    gga.Ninja[105] = [...kills];
};
const bossTiles = (root) => mobTiles(root, 0);
const bossesRead = (n) => (root) => byClass(root, "press-grid").length === 9 && bossTiles(root).length === n;
const killsRow = (side) => byClass(side, "account-row")[0];

const pressed = (node) => {
    clicks.listeners.pointerdown({ target: node });
    return click(node);
};
const undoOn = (row) => byClass(row, "save-state__undo").some((button) => !isHidden(button));
// The fake page has no closest(): a skull option answers for the pick it sits in, as in the menu.
const inPick = (option) =>
    Object.assign(option, {
        closest: (selector) =>
            selector === ".pick-in-place__option" ? option : /\.pick-in-place(,|$)/.test(selector) ? {} : null,
    });

test("Death Note: a miniboss's skull follows its own steps, and every miniboss has its slot", async () => {
    setMinibosses([0, 99, 100, 1_000_000]);
    try {
        const root = await openPage(DEATH_NOTE, bossesRead(4));
        const skull = (tile) => byClass(tile, "dn-skull")[0];
        assert.deepEqual(
            bossTiles(root).map((tile) => (classes(skull(tile)).includes("is-none") ? "none" : text(skull(tile)))),
            ["none", "none", "Normal", "Lava"]
        );
        const rows = [];
        for (const tile of bossTiles(root)) rows.push(await pressTile(root, tile));
        await openSkullPick(rows[0]);
        assert.deepEqual(
            elements(rows[0])
                .filter((node) => node.attributes.role === "option")
                .map((node) => text(node)),
            ["None0", "Normal100", "Copper250", "Iron1K", "Gold5K", "Platinum25K", "Dementia100K", "Lava1M"]
        );
        // Up: saves at once, said by the row.
        await pressed(inPick(skullOption(rows[0], "3")));
        await until(() => gga.Ninja[105][0] === 5_000, "Gold's kills");
        // Down: asks first.
        await openSkullPick(rows[3]);
        clicks.listeners.pointerdown({ target: inPick(skullOption(rows[3], "0")) });
        await click(skullOption(rows[3], "0"));
        await until(() => !isHidden(question(rows[3])), "the question");
        assert.equal(gga.Ninja[105][3], 1_000_000);
        await pressed(buttonIn(question(rows[3]), "Lower it"));
        await until(() => gga.Ninja[105][3] === 100, "Normal's kills");
        // A skull is a pick from a list: picking the old one puts it back, so its save offers no row Undo (#81),
        // asked first or not.
        await until(() => rowSaved(rows[3]), "the lowered row saved");
        assert.equal(undoOn(rows[3]), false);
        assert.equal(undoOn(rows[0]), false);
        // Typing still works.
        clicks.listeners.pointerdown({ target: root }); // the field, not a pick
        await typeAndEnter(killsRow(rows[1]), 250);
        assert.equal(gga.Ninja[105][1], 250);
        assert.equal(text(skull(bossTiles(root)[1])), "Copper");
        assert.equal(undoOn(rows[1]), true);
    } finally {
        clicks.listeners.pointerdown({ target: clicks });
        setMinibosses([]);
    }
});

// All to: every mob on the open tab to one skull, from the tray.
const openTab = (root, label) =>
    click(elements(root).find((node) => node.attributes.role === "tab" && text(node).trim() === label));
const trayLine = (root) => text(byClass(root, "tabbed-list__tools-label")[0]);
const allToOption = (root, id) =>
    elements(byClass(root, "dn-skull-pick--tray")[0]).find((node) => node.attributes["data-id"] === id);

test("Death Note: All to raises every mob on a world's tab at once, and asks before it lowers any", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 600_000 }); // the first mob: Gold
    const root = await openDeathNote();
    openTab(root, "W1");
    const w1 = DN_MOBS_W1();
    await until(() => trayLine(root) === `All ${w1} mobs`, "the W1 tab's tray");
    const notes = () => mobTiles(root, 1).map((tile) => text(byClass(tile, "press-tile__note")[0]));
    // Copper for all: the first mob is above it, so the tray asks.
    await click(allToOption(root, "1"));
    await until(() => trayLine(root) === "Lower 1 mob to 100K kills?", "the tray's question");
    assert.equal(liveKills(), 600_000);
    click(buttonIn(root, "Cancel"));
    await until(() => trayLine(root) === `All ${w1} mobs`, "Cancel to drop the question");

    await click(allToOption(root, "1"));
    await byClass(root, "tabbed-list__yes")[0].listeners.click({});
    await until(() => notes().every((note) => note === "Copper100K"), "every W1 mob at Copper");
    assert.equal(liveKills(), 100_000);
    // The tab's mobs now share Copper: the pick marks it.
    await until(() => allToOption(root, "1").attributes["aria-selected"] === "true", "Copper marked for all");
});

test("Death Note: All to on the Minibosses tab sets their kills to the skull's step", async () => {
    setMinibosses([0, 300, 2_000_000]);
    try {
        const root = await openPage(DEATH_NOTE, bossesRead(3));
        openTab(root, "Minibosses");
        await until(() => trayLine(root) === "All 3 minibosses", "the Minibosses tab's tray");
        // Normal for all: the second and third are above it.
        await click(allToOption(root, "0"));
        await until(() => trayLine(root) === "Lower 2 minibosses to 100 kills?", "the tray's question");
        await byClass(root, "tabbed-list__yes")[0].listeners.click({});
        await until(() => gga.Ninja[105].join() === "100,100,100", "every miniboss at Normal");
    } finally {
        setMinibosses([]);
    }
});

// Review of #565: the game keeps counting after the page read it, so a raise to the page can be a drop in the game.
test("Death Note: a skull below what the game has counted since the page read it asks first", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 90_000 }); // Normal
    const root = await openDeathNote();
    const row = await pressMob(root);
    setMobKills({ Lumi_Main: 400_000 });
    await pickSkull(row, "1"); // Copper, 100K
    await until(() => !isHidden(question(row)), "the question");
    assert.equal(liveKills(), 400_000, "nothing written yet");
    assert.equal(total(row), "400K", "the row shows what the game holds");
    await click(buttonIn(question(row), "Lower it"));
    await until(() => rowSaved(row), "the answer to save");
    assert.equal(liveKills(), 100_000);
});

test("Death Note: a miniboss's skull below what the game has counted since asks first", async () => {
    setMinibosses([90, 0]);
    try {
        const root = await openPage(DEATH_NOTE, bossesRead(2));
        const row = await pressTile(root, bossTiles(root)[0]);
        gga.Ninja[105][0] = 4_000;
        await pickSkull(row, "0"); // Normal, 100
        await until(() => !isHidden(question(row)), "the question");
        assert.equal(gga.Ninja[105][0], 4_000, "nothing written yet");
        await click(buttonIn(question(row), "Lower it"));
        await until(() => gga.Ninja[105][0] === 100, "the answer to save");
    } finally {
        setMinibosses([]);
    }
});

test("Death Note: All to asks about a mob the game has counted past the skull since the page read it", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 90_000 });
    setMinibosses([90, 0]);
    try {
        const root = await openDeathNote();
        openTab(root, "W1");
        setMobKills({ Lumi_Main: 400_000 });
        await click(allToOption(root, "1"));
        await until(() => trayLine(root) === "Lower 1 mob to 100K kills?", "the tray's question");
        assert.equal(liveKills(), 400_000);
        click(buttonIn(root, "Cancel"));

        openTab(root, "Minibosses");
        gga.Ninja[105][0] = 4_000;
        await click(allToOption(root, "0"));
        await until(() => trayLine(root) === "Lower 1 miniboss to 100 kills?", "the tray's question");
        assert.deepEqual([...gga.Ninja[105]], [4_000, 0], "nothing written yet");
        await byClass(root, "tabbed-list__yes")[0].listeners.click({});
        await until(() => gga.Ninja[105].join() === "100,100", "both at Normal");
    } finally {
        setMinibosses([]);
    }
});

test("Death Note: a character whose save has no such map counts 0 and doesn't block the others' skull", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 20_000, Lumi_Alt: 10_000 });
    const alt = gga.PlayerDATABASE.h.Lumi_Alt.h;
    const maps = alt.KillsLeft2Advance;
    alt.KillsLeft2Advance = [];
    try {
        const root = await openDeathNote();
        const row = await pressMob(root);
        await pickSkull(row, "1");
        await until(() => rowSaved(row), "the skull to save");
        assert.equal(liveKills(), 100_000);
        assert.equal(total(row), "100K");
        assert.deepEqual([...alt.KillsLeft2Advance], [], "nothing written where there's no map");
    } finally {
        alt.KillsLeft2Advance = maps;
    }
});

test("Death Note: All to is the opener's change, so Undo all is offered and its next pick takes its failure away", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 20_000 });
    const { lastBulkAction } = await importRepo("src/ui/services/changeLog.js");
    const root = await openDeathNote();
    openTab(root, "W1");
    const failure = () => byClass(root, "is-failure").length > 0;
    const pickAll = (id) => pressed(inPick(allToOption(root, id)));
    const restore = failWrites(/KillsLeft2Advance/);
    try {
        await quietly(() => pickAll("1"));
        await until(failure, "the failure on the tray");
    } finally {
        restore();
    }
    await pickAll("2");
    await until(() => liveKills() === 250_000, "Iron's kills");
    await until(() => !failure(), "the failure to go");
    const [opener] = byClass(root, "press-pick-opener");
    await until(() => lastBulkAction.val?.action.anchor === opener, "Undo all to be offered beside the opener");
    clicks.listeners.pointerdown({ target: clicks });
});

test("Death Note: an older pick's failure doesn't stay under a newer pick's ✓", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 1_000 });
    const root = await openDeathNote();
    const row = await pressMob(root);
    const realFetch = globalThis.fetch;
    let writes = 0;
    globalThis.fetch = async (url, options) =>
        String(url).includes("/write") && writes++ === 0
            ? new Response(JSON.stringify({ error: "the game refused" }), {
                  status: 500,
                  headers: { "content-type": "application/json" },
              })
            : realFetch(url, options);
    try {
        await quietly(() => Promise.all([pickSkull(row, "1"), pickSkull(row, "3")]));
    } finally {
        globalThis.fetch = realFetch;
    }
    await until(() => rowSaved(row), "Gold to save");
    assert.equal(liveKills(), 500_000);
    assert.ok(!text(byClass(row, "dn-failed")[0]), "no failure under the ✓");
});

test("Death Note: a character's kills typed while a skull saves land after it", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 20_000, Lumi_Alt: 10_000 });
    const root = await openDeathNote();
    const row = await pressMob(root);
    const altRow = playerRow(row, "Lumi_Alt");
    // Only the skull's write is held on its way to the game; the typed one would overtake it.
    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let writes = 0;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write") && ++writes === 1) await gate;
        return realFetch(url, options);
    };
    try {
        const skull = pickSkull(row, "1");
        await until(() => writes === 1, "the skull's kills to be on their way");
        const typed = typeAndEnter(altRow, 7);
        // Time for a typed save that doesn't wait its turn to land first.
        await new Promise((resolve) => setTimeout(resolve, 100));
        release();
        await Promise.all([skull, typed]);
        assert.equal(dbKills("Lumi_Alt"), 7);
        assert.equal(dbKills("Lumi_Main"), 66_667);
    } finally {
        release();
        globalThis.fetch = realFetch;
    }
});

test("Death Note: a pressed mob's characters keep their fields while a skull is picked, and are made again for others", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    setMobKills({ Lumi_Main: 20_000, Lumi_Alt: 10_000 });
    const root = await openDeathNote();
    const row = await pressMob(root);
    const altRow = playerRow(row, "Lumi_Alt");
    assert.equal(byClass(row, "dn-player-row").length, PLAYERS.length);
    await openSkullPick(row);
    assert.ok(isHidden(altRow.parentNode), "the skulls stand in their place");
    await click(skullOption(row, "1"));
    assert.ok(!isHidden(altRow.parentNode));
    assert.equal(playerRow(row, "Lumi_Alt"), altRow, "the same field, kept");
    assert.equal(elements(altRow).find((node) => node.nodeName === "input").value, "33.3K");

    // Another character in play makes them again: the pressed mob stays pressed.
    switchCharacter("Lumi_Alt");
    try {
        click(buttonIn(root, "Refresh"));
        const now = () => byClass(root, "dn-player-row").filter((one) => /Lumi_Alt.*In play/.test(text(one)));
        await until(() => now().length === 1, "the fields to be made again");
        assert.ok(!isHidden(now()[0].parentNode), "still pressed");
    } finally {
        switchCharacter("Lumi_Main");
    }
});

const DN_MOBS_W1 = () => gga.CustomLists.h.DeathNoteMobs[0].filter(Boolean).length;

// Each read waits for the game's next frame, so two reads that don't need each other go out together. Held: the first
// one's answer; the other is asked all the same.
for (const [page, held, meanwhile] of [
    ["world-3/death-note/death-note.js", /DeathNoteMobs/, /"gga\.KillsLeft2Advance"/],
    ["world-3/library/library.js", /TalentOrder/, /SkillLevelsMAX/],
    ["world-3/equinox/equinox.js", /DreamChallenge/, /"gga\.Dream"/],
    ["world-3/prayers/prayers.js", /PlayerDATABASE/, /MonsterDefinitionsGET/],
    ["world-3/hat-rack/hat-rack.js", /ItemDefinitionsGET/, /Spelunk\[46\]/],
    ["world-2/killroy/killroy.js", /DeathNoteMobs/, /KRbest/],
    ["world-1/pets/pets.js", /CompanionDB/, /petTokens/],
]) {
    test(`${page}: a read that doesn't need another one's answer doesn't wait for it`, async () => {
        gga.UserInfo[0] = "Lumi_Main";
        const realFetch = globalThis.fetch;
        let release;
        const gate = new Promise((resolve) => (release = resolve));
        let asked = false;
        globalThis.fetch = async (url, options) => {
            const body = String(options?.body ?? "");
            if (meanwhile.test(body)) asked = true;
            if (held.test(body)) await gate;
            return realFetch(url, options);
        };
        try {
            const root = (await importRepo(`src/ui/pages/${page}`)).default.component();
            await until(() => asked, "the other read to be asked");
            release();
            await until(() => pageRead(root), "the page to load");
        } finally {
            release();
            globalThis.fetch = realFetch;
        }
    });
}

// Review of #116: a Refresh that failed after reading the new character still took it as the one the rows show.
test("Library: after a Refresh that fails on the new character, the old rows still refuse to save", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    const { root, row } = await openLibrary();
    const [mainClass, mainBooks] = [gga.CharacterClass, structuredClone(gga.SkillLevelsMAX)];
    gga.UserInfo[0] = "Lumi_Alt";
    gga.CharacterClass = 0; // a character the page can't show
    try {
        await quietly(async () => {
            click(buttonIn(root, "Refresh"));
            await until(() => /No character in play\./.test(text(root)), "the Refresh to fail");
        });
        await typeAndEnter(row, 5);
        assert.match(text(byClass(row, "save-state__label")[0]), /^Character changed\. Refresh\.$/);
        assert.deepEqual(gga.SkillLevelsMAX, mainBooks, "the character in play keeps its books");
    } finally {
        [gga.UserInfo[0], gga.CharacterClass, gga.SkillLevelsMAX] = ["Lumi_Main", mainClass, mainBooks];
    }
});

// Review of #116: a Refresh that ended while the save checked who is in play made the check pass for the new one.
test("Library: a save whose check waits through a Refresh to another character refuses", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    const { root, row } = await openLibrary();
    const mainBooks = structuredClone(gga.SkillLevelsMAX);
    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let held = 0;
    globalThis.fetch = async (url, options) => {
        if (pathsRead(url, options?.body).length && ++held === 1) await gate;
        return realFetch(url, options);
    };
    try {
        const save = typeAndEnter(row, 5);
        await until(() => held === 1, "the save to check who is in play");
        // Another character of the same class: Refresh keeps the rows.
        gga.UserInfo[0] = "Lumi_Alt";
        gga.SkillLevelsMAX = mainBooks.map((level) => (level > 0 ? 1 : level));
        const altBooks = structuredClone(gga.SkillLevelsMAX);
        const refresh = buttonIn(root, "Refresh");
        click(refresh);
        await until(() => held > 1 && !isDisabled(refresh), "the Refresh to finish");
        release();
        await save;
        assert.match(text(byClass(row, "save-state__label")[0]), /^Character changed\. Refresh\.$/);
        assert.deepEqual(gga.SkillLevelsMAX, altBooks, "the character in play keeps its books");
    } finally {
        globalThis.fetch = realFetch;
        release();
        gga.UserInfo[0] = "Lumi_Main";
        gga.SkillLevelsMAX = mainBooks;
    }
});

// Review of #116, second round: a save queued behind another wrote to the character a Refresh switched to meanwhile.
test("Library: a save queued behind another keeps to the character it was entered for", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    const { root, row } = await openLibrary();
    const mainBooks = structuredClone(gga.SkillLevelsMAX);
    const hold = holdWrites();
    let altBooks;
    try {
        const [input] = elements(row).filter((node) => node.nodeName === "input");
        const enter = (value) => {
            input.value = String(value);
            input.listeners.input({ target: input });
            row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        };
        enter(4);
        await until(() => hold.held() === 1, "the first save to reach the game");
        enter(6);
        // In game, the player switches to another character of the same class, then presses Refresh.
        gga.UserInfo[0] = "Lumi_Alt";
        gga.SkillLevelsMAX = mainBooks.map((level) => (level > 0 ? 1 : level));
        altBooks = structuredClone(gga.SkillLevelsMAX);
        const refresh = buttonIn(root, "Refresh");
        click(refresh);
        await new Promise((resolve) => setTimeout(resolve, 200));
        await until(() => !isDisabled(refresh), "the Refresh to finish");
    } finally {
        await quietly(async () => {
            hold.release();
            await new Promise((resolve) => setTimeout(resolve, 300));
        });
    }
    assert.deepEqual(gga.SkillLevelsMAX, altBooks, "the character in play keeps its books");
    gga.UserInfo[0] = "Lumi_Main";
    gga.SkillLevelsMAX = mainBooks;
});

// Review of #116, third round: Max all checked the character, then wrote to whoever was in play when the game wrote.
test("Library: a switch while Max all writes leaves the new character's books alone", async () => {
    gga.UserInfo[0] = "Lumi_Main";
    const { root } = await openLibrary();
    const mainBooks = structuredClone(gga.SkillLevelsMAX);
    const hold = holdWrites();
    let altBooks;
    try {
        const maxBooks = buttonIn(root, "Max all");
        click(maxBooks);
        await until(() => hold.held() === 1, "Max all to reach the game");
        gga.UserInfo[0] = "Lumi_Alt";
        gga.SkillLevelsMAX = mainBooks.map((level) => (level > 0 ? 1 : level));
        altBooks = structuredClone(gga.SkillLevelsMAX);
        await quietly(async () => {
            hold.release();
            await until(() => settledButton(maxBooks), "Max all to finish");
        });
        assert.match(classes(maxBooks), /account-btn--error/);
        assert.deepEqual(gga.SkillLevelsMAX, altBooks, "the character in play keeps its books");
    } finally {
        hold.release();
        gga.UserInfo[0] = "Lumi_Main";
        gga.SkillLevelsMAX = mainBooks;
    }
});

test("Buildings: a level save the game doesn't take leaves the level and its pending copy as they were", async () => {
    gga.TowerInfo[0] = 3;
    gga.TowerInfo[27] = 3;
    const first = gga.CustomLists.h.TowerInfo[0][0].replace(/_/g, " ");
    const root = await openPage("src/ui/pages/world-3/construction/1-buildings.js", (r) => byClass(r, "press-tile")[0]);
    const row = await pressField(root, first);

    const restore = failWrites(/"gga\.TowerInfo\[27\]"/);
    try {
        await quietly(() => typeAndEnter(row, 10));
    } finally {
        restore();
    }
    assert.match(classes(byClass(row, "save-state")[0]), /save-state--error/);
    assert.deepEqual([gga.TowerInfo[0], gga.TowerInfo[27]], [3, 3], "neither copy changed");

    await typeAndEnter(row, 10);
    await until(() => classes(byClass(row, "save-state")[0]).includes("save-state--success"), "the retry to land");
    assert.deepEqual([gga.TowerInfo[0], gga.TowerInfo[27]], [10, 10]);
});

test("Buildings: after the game keeps the old pending copy, the same level saves again into both (#126)", async () => {
    gga.TowerInfo[0] = 3;
    gga.TowerInfo[27] = 3;
    const first = gga.CustomLists.h.TowerInfo[0][0].replace(/_/g, " ");
    const root = await openPage("src/ui/pages/world-3/construction/1-buildings.js", (r) => byClass(r, "press-tile")[0]);
    const row = await pressField(root, first);

    // The game takes the level and keeps its old pending copy, so the two copies are left apart.
    Object.defineProperty(gga.TowerInfo, 27, { get: () => 3, set() {}, configurable: true, enumerable: true });
    try {
        await quietly(() => typeAndEnter(row, 10));
    } finally {
        Object.defineProperty(gga.TowerInfo, 27, { value: 3, writable: true, configurable: true, enumerable: true });
    }
    assert.match(classes(byClass(row, "save-state")[0]), /save-state--error/);
    assert.deepEqual([gga.TowerInfo[0], gga.TowerInfo[27]], [10, 3], "the copies are apart");

    await typeAndEnter(row, 10);
    await until(() => classes(byClass(row, "save-state")[0]).includes("save-state--success"), "the retry to land");
    assert.deepEqual([gga.TowerInfo[0], gga.TowerInfo[27]], [10, 10], "the retry writes both");
});

const hasTiles = (root) => byClass(root, "press-tile").length > 0;
// #216: the penguins from a past limited gem shop sale have their row on Equinox.
test("Equinox: the Pingy penguins save the count the game reads", async (t) => {
    const before = gga.OptionsListAccount[320];
    t.after(() => (gga.OptionsListAccount[320] = before));
    gga.OptionsListAccount[320] = 2;
    const root = await openPage("src/ui/pages/world-3/equinox/equinox.js", hasTiles);
    const row = await pressField(root, "Pingy penguins", "Owned");
    const shown = elements(row).find((node) => node.nodeName === "input").value;
    assert.equal(String(typeof shown === "function" ? shown() : shown), "2");
    await typeAndEnter(row, 7);
    assert.match(classes(byClass(row, "save-state")[0]), /save-state--success/);
    assert.equal(gga.OptionsListAccount[320], 7);
});

test("Equinox: Undo of a completed cloud the save held nothing for leaves nothing there again", async (t) => {
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const before = gga.WeeklyBoss.h.d_0;
    t.after(() => (gga.WeeklyBoss.h.d_0 = before));
    delete gga.WeeklyBoss.h.d_0;
    const root = await openPage("src/ui/pages/world-3/equinox/equinox.js", hasTiles);
    const cloud = byClass(root, "press-tile").find((node) => text(node).startsWith("Greenstack 20"));
    click(cloud);
    await until(() => buttonIn(root, "Complete"), "the cloud on the right");
    click(buttonIn(root, "Complete"));
    await until(() => gga.WeeklyBoss.h.d_0 === 20, "the cloud completed");
    let done;
    await until(async () => (done = (await fetchChanges()).actions[0])?.entries[0].path.includes("d_0"), "the log");
    await undoAction(done.id);
    assert.equal("d_0" in gga.WeeklyBoss.h, false);
});

// CodeRabbit on #226: a count saved while the fill rate couldn't be read again said nothing, and the bar kept its old
// rate; an odd value in the slot showed as 0.
const EQUINOX = "src/ui/pages/world-3/equinox/equinox.js";
const penguinRow = (root) => pressField(root, "Pingy penguins", "Owned");
const rowWarning = (row) =>
    byClass(row.parentNode, "press-head__line")
        .map(text)
        .find((line) => /fill rate/.test(line)) ?? "";

test("Equinox: a penguin count saved while the fill rate can't be read says so on its row, until a read works", async (t) => {
    const before = gga.OptionsListAccount[320];
    t.after(() => (gga.OptionsListAccount[320] = before));
    gga.OptionsListAccount[320] = 0;
    const root = await openPage(EQUINOX, hasTiles);
    const row = await penguinRow(root);
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    globalThis.fetch = async (url, options) =>
        String(url).includes("/computed/read") && String(options?.body).includes("BarFillRate")
            ? new Response(JSON.stringify({ error: "the game refused" }), {
                  status: 500,
                  headers: { "content-type": "application/json" },
              })
            : realFetch(url, options);
    await quietly(() => typeAndEnter(row, 4));
    assert.match(classes(byClass(row, "save-state")[0]), /save-state--success/, "the count itself saved");
    assert.equal(gga.OptionsListAccount[320], 4);
    await until(() => rowWarning(row) !== "", "the row to say the rate wasn't read");
    globalThis.fetch = realFetch;
    const refresh = buttonIn(root, "Refresh");
    click(refresh);
    await until(() => !isDisabled(refresh) && rowWarning(row) === "", "a read that works to clear it");
});

// #228: a Refresh read the count and rate, then waited for the upgrades; a save that finished meanwhile lost its count
// and rate to that older read, until the load read again.
test("Equinox: a penguin count saved while a Refresh reads keeps its count and rate on screen", async (t) => {
    const before = gga.OptionsListAccount[320];
    t.after(() => (gga.OptionsListAccount[320] = before));
    gga.OptionsListAccount[320] = 2;
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    // The rate follows the count, as in the game; a load's upgrade reads wait for `gate` while it is set.
    let gate = null;
    let reached = 0;
    globalThis.fetch = async (url, options) => {
        const body = String(options?.body ?? "");
        if (String(url).includes("/computed/read-many") && body.includes("UpgMaxLV") && gate) {
            reached++;
            await gate;
        }
        if (String(url).endsWith("/computed/read") && body.includes("BarFillRate"))
            return new Response(JSON.stringify({ value: 35 + 10 * Number(gga.OptionsListAccount[320]) }), {
                headers: { "content-type": "application/json" },
            });
        return realFetch(url, options);
    };
    const root = await openPage(EQUINOX, hasTiles);
    const row = await penguinRow(root);
    const barSays = async () => text(await pressNamed(root, "Dream bar"));
    const shownCount = () => {
        // The fake DOM keeps the typed text on the property; what the page binds since is the attribute.
        const value = elements(row).find((node) => node.nodeName === "input").value;
        return String(typeof value === "function" ? value() : value);
    };
    let releaseFirst;
    let releaseSecond;
    t.after(() => {
        gate = null;
        releaseFirst();
        releaseSecond?.();
    });
    gate = new Promise((resolve) => (releaseFirst = resolve));
    const refresh = buttonIn(root, "Refresh");
    click(refresh);
    await until(() => reached === 1, "the Refresh to read the count and wait for the upgrades");
    gate = new Promise((resolve) => (releaseSecond = resolve));
    await typeAndEnter(row, 7);
    assert.match(classes(byClass(row, "save-state")[0]), /save-state--success/);
    assert.equal(shownCount(), "7");
    releaseFirst();
    // The load reads again, as a save landed while it ran; meanwhile the page shows what it put on screen.
    await until(() => reached === 2, "the load to read again");
    assert.equal(shownCount(), "7", "the saved count, not the one the Refresh read before the save");
    assert.match(await barSays(), /Fills 105 an hour/, "the rate read after the save");
    gate = null;
    releaseSecond();
    await until(() => !isDisabled(refresh), "the second read to finish");
    assert.equal(shownCount(), "7");
    assert.match(await barSays(), /Fills 105 an hour/);
});

for (const odd of ["broken", "", " ", true, false, -1, "-1", 1.5, "1.5"]) {
    test(`Equinox: a penguin count of ${JSON.stringify(odd)} is a read error, not 0`, async (t) => {
        const before = gga.OptionsListAccount[320];
        t.after(() => (gga.OptionsListAccount[320] = before));
        gga.OptionsListAccount[320] = odd;
        const root = (await importRepo(EQUINOX)).default.component();
        await quietly(() => until(() => text(root).includes("penguin count"), "the read to fail and say why"));
    });
}

for (const [stored, shows] of [
    [0, "0"],
    [null, "0"],
    [undefined, "0"],
    ["0", "0"],
    ["3", "3"],
]) {
    test(`Equinox: a penguin count of ${JSON.stringify(stored)} shows as ${shows}`, async (t) => {
        const before = gga.OptionsListAccount[320];
        t.after(() => (gga.OptionsListAccount[320] = before));
        gga.OptionsListAccount[320] = stored;
        const root = await openPage(EQUINOX, hasTiles);
        const shown = elements(await penguinRow(root)).find((node) => node.nodeName === "input").value;
        assert.equal(String(typeof shown === "function" ? shown() : shown), shows);
    });
}

const COGS = "src/ui/pages/world-3/construction/1-buildings.js";
globalThis.window = Object.assign(globalThis.window ?? {}, { innerWidth: 1280, innerHeight: 720 });
const attr = (node, name) => {
    const value = node?.attributes?.[name];
    return typeof value === "function" ? value() : value;
};
const openCogs = async () => {
    const root = await openPage(COGS, (r) => byClass(r, "cogs-slot").length > 0);
    // The pressed cog on the page's right side.
    const popup = byClass(root, "cogs-editor")[0];
    const slot = (index) => byClass(root, "cogs-slot").find((node) => attr(node, "data-spot") === index);
    // `detail` 0 is a press from the keyboard; a mouse press counts its clicks.
    const open = (index, detail = 1) => slot(index).listeners.click({ clientX: 10, clientY: 10, detail });
    return { root, popup, open, slot };
};
const editorShut = (editor) => Boolean(attr(editor, "hidden"));
const keepCog = (t) => {
    const before = { order: gga.CogOrder[1], stats: gga.CogMap[1].h };
    t.after(() => {
        gga.CogOrder[1] = before.order;
        gga.CogMap[1].h = before.stats;
    });
};
// An option of one of the editor's lists, which stands under its row.
const pickIn = (popup, list, label) =>
    byClass(popup, "pick-in-place__list")
        .filter((node) => attr(node, "aria-label") === list)
        .flatMap((node) => byClass(node, "pick-in-place__option"))
        .find((node) => text(node) === label);
const statRow = (popup, code) => byClass(popup, "account-row").find((row) => row.attributes["data-stat"] === code);
const enterStat = async (row, value) => {
    const input = elements(row).find((node) => node.nodeName === "input");
    input.listeners.focus?.({ target: input });
    input.value = value;
    input.listeners.input?.({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    await until(() => /save-state--(success|error)/.test(classes(byClass(row, "save-state")[0])), "the save to finish");
};

test("Cogs: a stat refuses text that isn't a number, and a number of 0 or less", async (t) => {
    keepCog(t);
    gga.CogOrder[1] = "Cog2B1";
    gga.CogMap[1].h = { a: 11, b: 1 };
    const { popup, open } = await openCogs();
    open(1);
    await until(() => statRow(popup, "a"), "the slot's stats to show");

    for (const [typed, why] of [
        ["12,345", "not a number"],
        ["abc", "not a number"],
        ["1e999", "not a number"],
        ["0", "above 0"],
        ["-5", "above 0"],
    ]) {
        const row = statRow(popup, "a");
        await enterStat(row, typed);
        assert.match(classes(byClass(row, "save-state")[0]), /save-state--error/, typed);
        assert.equal(text(byClass(row, "save-state__label")[0]), why, typed);
        assert.equal(gga.CogMap[1].h.a, 11, `${typed} isn't written`);
    }
    await enterStat(statRow(popup, "a"), "40");
    await until(() => gga.CogMap[1].h.a === 40, "a number above 0 to save");
    assert.deepEqual({ ...gga.CogMap[1].h }, { a: 40, b: 1 });
    assert.equal(gga.CogOrder[1], "Cog2B1", "a new value keeps the cog's name");
});

// Opening the reach's list and leaving it saves nothing, even after a Refresh read another reach (CodeRabbit on #254).
test("Cogs: opening and closing the reach's list after a Refresh writes nothing", async (t) => {
    keepCog(t);
    gga.CogOrder[1] = "Cog2le";
    gga.CogMap[1].h = { a: 11, h: "left", e: 10 };
    const { root, popup, open } = await openCogs();
    open(1);
    await until(() => statRow(popup, "reach"), "the reach's row");
    // The row is built again for the cog the Refresh finds: the opener is read from the page each time.
    const opener = () => byClass(statRow(popup, "reach"), "pick-in-place__opener")[0];
    const before = opener();
    click(before);
    gga.CogMap[1].h = { a: 11, h: "right", e: 10 }; // the game moves on
    gga.CogOrder[1] = "Cog2ri";
    click(buttonIn(root, "Refresh"));
    await until(() => opener() !== before && text(opener()) === "Rite", "the read to show the new reach");
    click(opener());
    await until(() => attr(opener(), "aria-expanded") === "true", "the new reach's list to open");
    click(opener());
    await until(() => attr(opener(), "aria-expanded") === "false", "the list to close");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual([gga.CogOrder[1], gga.CogMap[1].h.h], ["Cog2ri", "right"]);
});

// The board is the game's own, and its pressed cog stands on the right as on every press page (2026-12-26).
test("Cogs: a cog opens on the right side; the same cog again closes it", async () => {
    const { root, popup, open, slot } = await openCogs();
    const tab = byClass(root, "cogs-tab")[0];
    assert.equal(byClass(tab, "cogs-slot").length, 120, "12 by 8, and 12 tiny ones down each side");
    assert.deepEqual(
        byClass(tab, "cogs-side").map((side) => byClass(side, "cogs-slot").map((node) => attr(node, "data-spot"))),
        [96, 108].map((from) => Array.from({ length: 12 }, (_, i) => from + i))
    );
    assert.ok(editorShut(popup), "shut until a cog is pressed");

    open(1);
    await until(() => !editorShut(popup) && statRow(popup, "a"), "the editor to open");
    assert.equal(attr(slot(1), "aria-pressed"), "true");
    const side = byClass(root, "press-side").find((node) => attr(node, "aria-label") === "Cog");
    await until(() => elements(side).includes(popup), "it to stand on the right side");
    open(1);
    await until(() => editorShut(popup), "the same cog to close it");
    assert.equal(attr(slot(1), "aria-pressed"), "false");
});

test("Cogs: a slot's state is plain words, and only the change it can take shows", async (t) => {
    const flagged = gga.FlagsPlaced[0];
    const before = [gga.FlagUnlock[flagged], gga.CogOrder[flagged]];
    t.after(() => ([gga.FlagUnlock[flagged], gga.CogOrder[flagged]] = before));
    gga.FlagUnlock[flagged] = 2000;
    gga.CogOrder[flagged] = "Blank";
    const { popup, open } = await openCogs();
    const words = () => text(byClass(popup, "press-head__line")[0]);
    open(flagged);
    await until(() => words().includes("Unlocking"), "the slot's state");
    const where = `Row ${Math.floor(flagged / 12) + 1} · spot ${(flagged % 12) + 1}`;
    assert.match(words(), new RegExp(`^${where} · Unlocking 2K / \\S+ · Flag placed$`));
    assert.ok(attr(buttonIn(popup, "Lock"), "hidden") && !attr(buttonIn(popup, "Unlock"), "hidden"), "only Unlock");
    assert.equal(byClass(popup, "account-row").length, 0, "no stats on a slot that isn't unlocked");
    assert.equal(byClass(popup, "cogs-selection-state").length, 0, "no badge");
});

test("Cogs: a character's rates show as text, with no field, pick or Lock", async (t) => {
    keepCog(t);
    const unlock = gga.FlagUnlock[1];
    t.after(() => (gga.FlagUnlock[1] = unlock));
    gga.FlagUnlock[1] = -11;
    gga.CogOrder[1] = "Player_Lumi";
    gga.CogMap[1].h = { a: 11, b: 3, c: 2 };
    const { popup, open } = await openCogs();
    open(1);
    await until(() => statRow(popup, "a"), "the character's rates");
    assert.deepEqual(
        byClass(popup, "account-row").map((row) => row.attributes["data-stat"]),
        ["a", "b", "c"]
    );
    assert.equal(elements(popup).filter((node) => node.nodeName === "input").length, 0, "no field");
    assert.equal(byClass(popup, "step-picker").length + byClass(popup, "pick-in-place__opener").length, 0, "no pick");
    assert.equal(text(byClass(statRow(popup, "a"), "cogs-value")[0]), "11");
    assert.ok(attr(buttonIn(popup, "Lock"), "hidden"), "a spot with something in it has no Lock");
    assert.match(text(popup), /A character's rates come from the character/);
});

// The right side's own Escape (PressSide) then closes it: it leaves an Escape that only took back what was typed.
test("Cogs: Escape on a typed stat puts the game's value back", async (t) => {
    keepCog(t);
    gga.CogOrder[1] = "Cog2B1";
    gga.CogMap[1].h = { a: 11, b: 1 };
    const { popup, open } = await openCogs();
    open(1);
    await until(() => statRow(popup, "a"), "the cog's stats");
    const row = statRow(popup, "a");
    const field = elements(row).find((node) => node.nodeName === "input");
    field.listeners.focus?.({ target: field });
    field.value = "50";
    field.listeners.input?.({ target: field });
    row.listeners.keydown({ key: "Escape", target: field, preventDefault() {} });
    assert.equal(field.value, "11", "the draft goes");
    assert.ok(!editorShut(popup), "the editor stays");
    assert.equal(gga.CogMap[1].h.a, 11);
});

// Review of #207: one tab's failed read hid the whole Workbench, the other tab's rows with it.
for (const { failing, works, said } of [
    { failing: "CogOrder", works: "press-tile", said: "Couldn't read the cog board" },
    { failing: "TowerInfo", works: "cogs-slot", said: "Couldn't read the buildings" },
]) {
    test(`Workbench: when the ${failing} read fails, its tab says so and the other tab still shows`, async () => {
        const realFetch = globalThis.fetch;
        globalThis.fetch = async (url, options) =>
            String(url).includes("/read") && String(options?.body).includes(failing)
                ? new Response(JSON.stringify({ error: "the game refused" }), {
                      status: 500,
                      headers: { "content-type": "application/json" },
                  })
                : realFetch(url, options);
        try {
            const root = await quietly(() => openPage(COGS, (r) => byClass(r, works).length > 0));
            assert.ok(text(root).includes(said), "the failed tab says it failed");
        } finally {
            globalThis.fetch = realFetch;
        }
    });
}

// #217: a read of the board made the open cog's stats a new object, so the editor built its fields again and the one
// being typed in went away, with its draft.
test("Cogs: a Refresh while a stat is typed keeps the field and its draft; the other stats follow the game", async (t) => {
    const before = { order: gga.CogOrder[1], stats: gga.CogMap[1].h };
    t.after(() => {
        gga.CogOrder[1] = before.order;
        gga.CogMap[1].h = before.stats;
    });
    gga.CogOrder[1] = "Cog2B1";
    gga.CogMap[1].h = { a: 11, b: 1 };
    const { root, popup, open } = await openCogs();
    click(buttonIn(root, "Cogs"));
    open(1);
    await until(() => statRow(popup, "a") && statRow(popup, "b"), "the slot's stats to show");
    const field = (code) => elements(statRow(popup, code)).find((node) => node.nodeName === "input");
    const typed = field("a");
    typed.listeners.focus?.({ target: typed });
    typed.value = "50";
    typed.listeners.input?.({ target: typed });

    gga.CogMap[1].h = { a: 11, b: 2 }; // the game moves on
    click(buttonIn(root, "Refresh"));
    await until(() => field("b").value === "2", "the read to show the game's newer stat");
    assert.equal(field("a"), typed, "the field being typed in stays");
    assert.equal(typed.value, "50", "with its draft");
});

test("Workbench: leaving the Cogs tab closes the cog editor", async () => {
    const { root, popup, open } = await openCogs();
    const shut = () => editorShut(popup);
    click(buttonIn(root, "Cogs"));
    open(1);
    await until(() => !shut(), "the editor to open");
    click(buttonIn(root, "Buildings"));
    await until(shut, "the editor to close");
});

// CodeRabbit on #225: the stat field compared its draft with the value it last showed, not the one saved or read.
const openStat = async (stats) => {
    gga.CogOrder[1] = "Cog2B1";
    gga.CogMap[1].h = stats;
    const { root, popup, open } = await openCogs();
    click(buttonIn(root, "Cogs"));
    open(1);
    await until(() => statRow(popup, "a") && statRow(popup, "b"), "the slot's stats to show");
    const row = statRow(popup, "a");
    const field = elements(row).find((node) => node.nodeName === "input");
    const type = (value) => {
        field.listeners.focus?.({ target: field });
        field.value = value;
        field.listeners.input?.({ target: field });
    };
    const key = (name) => row.listeners.keydown({ key: name, target: field, preventDefault() {} });
    return { root, popup, row, field, type, key };
};

test("Cogs: the old stat typed back while a save runs is the next Enter's save", async (t) => {
    keepCog(t);
    const { row, type, key } = await openStat({ a: 11, b: 1 });
    const hold = holdWrites();
    type("50");
    key("Enter");
    await until(() => hold.held() === 1, "the save to reach the game");
    type("11");
    hold.release();
    await until(() => /save-state--success/.test(classes(byClass(row, "save-state")[0])), "the save's ✓");
    assert.equal(gga.CogMap[1].h.a, 50);
    key("Enter");
    await until(() => gga.CogMap[1].h.a === 11, "the typed-back 11 to be saved");
});

// CodeRabbit on #248 (#250): the typed-back 11 read as untouched (it is the text the field showed), so a Refresh took it.
test("Cogs: the old stat typed back while a save runs stays through a Refresh", async (t) => {
    keepCog(t);
    const { root, popup, field, type, key } = await openStat({ a: 11, b: 1 });
    const other = () => elements(statRow(popup, "b")).find((node) => node.nodeName === "input");
    const hold = holdWrites();
    try {
        type("50");
        key("Enter");
        await until(() => hold.held() === 1, "the save to reach the game");
        type("11");
        gga.CogMap[1].h = { a: 12, b: 2 }; // the game moves on
        click(buttonIn(root, "Refresh"));
        await until(() => other().value === "2", "the read to show the game's stats");
        assert.equal(field.value, "11", "the draft typed after the save started stays");
    } finally {
        hold.release();
    }
});

// CodeRabbit on #248: a second Raise while the first saved was read back to the first's value and never saved.
test("Cogs: Raise twice while the first save runs saves both steps", async (t) => {
    keepCog(t);
    const { row } = await openStat({ a: 11, b: 1 });
    const raise = byClass(row, "number-input-btn")[1];
    const hold = holdWrites();
    click(raise);
    await until(() => hold.held() === 1, "the first save to reach the game");
    click(raise);
    hold.release();
    await until(() => gga.CogMap[1].h.a === 13, "the second step to save");
});

test("Cogs: Escape after a Refresh puts back the game's newer stat", async (t) => {
    keepCog(t);
    const { root, popup, field, type, key } = await openStat({ a: 11, b: 1 });
    type("50");
    gga.CogMap[1].h = { a: 20, b: 2 }; // the game moves on
    click(buttonIn(root, "Refresh"));
    const other = elements(statRow(popup, "b")).find((node) => node.nodeName === "input");
    await until(() => other.value === "2", "the read to show the game's stats");
    assert.equal(field.value, "50", "the draft stays through the read");
    key("Escape");
    assert.equal(field.value, "20");
});

test("Cogs: a read back to the shown stat clears text the game caught up with and then left", async (t) => {
    keepCog(t);
    const { root, popup, field, type, key } = await openStat({ a: 11, b: 1 });
    const other = () => elements(statRow(popup, "b")).find((node) => node.nodeName === "input");
    type("50");
    gga.CogMap[1].h = { a: 50, b: 2 }; // the game reaches what was typed: no draft left
    click(buttonIn(root, "Refresh"));
    await until(() => other().value === "2", "the first read");
    await until(() => !attr(buttonIn(root, "Refresh"), "disabled"), "the first read to end"); // a press before does nothing
    gga.CogMap[1].h = { a: 11, b: 3 }; // and moves back to the value the field last showed
    click(buttonIn(root, "Refresh"));
    await until(() => other().value === "3", "the second read");
    assert.equal(field.value, "11", "the field shows what the game holds");
    key("Enter");
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(gga.CogMap[1].h.a, 11, "Enter has nothing to save");
});

// #217: the editor sat on the page's body, so opening another page from the menu left it over that page. It opens in
// the page now (#251), and leaving the page still closes it.
test("Workbench: opening another page from the menu closes the cog editor", async () => {
    const store = (await importRepo("src/ui/state/store.js")).default;
    const { menuTree } = await importRepo("src/ui/menu/pageRegistry.js");
    const { buildMenuTree } = await importRepo("src/ui/menu/menuModel.js");
    const pages = await Promise.all(
        [COGS, "src/ui/pages/world-3/atom-collider/atom-collider.js"].map(
            async (file) => (await importRepo(file)).default
        )
    );
    menuTree.val = buildMenuTree(pages);
    const { Pages } = await importRepo("src/ui/components/views/Pages.js");
    const view = Pages();
    store.openMenu({ world: 3, page: "w3.construction.buildings" });
    await until(() => byClass(view, "cogs-slot").length > 0, "the Workbench to show");
    const editor = byClass(view, "cogs-editor")[0];
    const shut = () => editorShut(editor);
    click(buttonIn(view, "Cogs"));
    byClass(view, "cogs-slot")[1].listeners.click({ clientX: 10, clientY: 10 });
    await until(() => !shut(), "the editor to open");
    store.openMenu({ world: 3, page: "w3.atomcollider" });
    await until(shut, "the editor to close");
});

// Hold the game's writes until released, to act while one runs; `fail` answers them with a failure.
const holdWrites = ({ fail = false } = {}) => {
    const realFetch = globalThis.fetch;
    let open;
    const gate = new Promise((resolve) => (open = resolve));
    let held = 0;
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("/write")) return realFetch(url, options);
        held++;
        await gate;
        if (!fail) return realFetch(url, options);
        return new Response(JSON.stringify({ error: "the game refused" }), {
            status: 500,
            headers: { "content-type": "application/json" },
        });
    };
    const hold = {
        held: () => held,
        release: () => {
            globalThis.fetch = realFetch;
            open();
        },
    };
    holding = hold;
    return hold;
};
// A test that fails while it holds writes still lets them go, so the next test doesn't hang on them.
let holding = null;
afterEach(() => {
    holding?.release();
    holding = null;
});
const isDisabled = (node) =>
    Boolean(typeof node.attributes.disabled === "function" ? node.attributes.disabled() : node.attributes.disabled);

test("Cogs: a Lock's result shows on the slot it was for, not on the slot opened while it ran", async () => {
    for (const index of [3, 8]) {
        gga.FlagUnlock[index] = -11;
        gga.CogOrder[index] = "Blank";
    }
    const { popup, open } = await openCogs();
    const lock = buttonIn(popup, "Lock");
    const unlock = buttonIn(popup, "Unlock");
    open(3);
    await until(() => !isDisabled(lock), "slot 3's Lock");

    const hold = holdWrites({ fail: true });
    click(lock);
    await until(() => hold.held() === 1, "the Lock to reach the game");
    open(8);
    await until(() => !/account-btn--loading/.test(classes(lock)), "slot 8 to show");
    assert.ok(isDisabled(lock) && isDisabled(unlock), "no second Lock or Unlock while one runs");
    open(3);
    await until(() => /account-btn--loading/.test(classes(lock)), "slot 3 to show its Lock still running");

    await quietly(async () => {
        hold.release();
        await until(() => settledButton(lock), "the Lock to finish");
    });
    assert.match(classes(lock), /account-btn--error/);
    assert.equal(gga.FlagUnlock[3], -11);
    open(8);
    await until(() => !/account-btn--error/.test(classes(lock)), "slot 8 to show nothing of slot 3's Lock");
    assert.ok(!isDisabled(lock), "slot 8 can be locked now");
});

// Review of #207: after a failed first read every slot read as locked with no flags, so Unlock on a slot with a flag
// left the flag behind.
test("Cogs: Lock and Unlock wait for a read of the board that works", async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) =>
        String(url).includes("/read") && String(options?.body).includes("CogOrder")
            ? new Response(JSON.stringify({ error: "the game refused" }), {
                  status: 500,
                  headers: { "content-type": "application/json" },
              })
            : realFetch(url, options);
    let root;
    try {
        root = await quietly(() => openPage(COGS, hasTiles));
    } finally {
        globalThis.fetch = realFetch;
    }
    const popup = byClass(root, "cogs-editor")[0];
    const lock = buttonIn(popup, "Lock");
    const unlock = buttonIn(popup, "Unlock");
    click(buttonIn(root, "Cogs"));
    const flagged = gga.FlagsPlaced[0];
    byClass(root, "cogs-slot")
        .find((node) => attr(node, "data-spot") === flagged)
        .listeners.click({ clientX: 10, clientY: 10 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(isDisabled(lock) && isDisabled(unlock), "no Lock or Unlock on a board that wasn't read");

    click(buttonIn(root, "Refresh"));
    await until(() => !isDisabled(unlock), "a read that works to free Unlock");
    assert.ok(!text(root).includes("Couldn't read the cog board"), "the board's failure clears");
});

// Review of #207: the status line was left out until the first Lock or Unlock, and then never came back.
test("Cogs: the editor's status line says the Lock is saved", async () => {
    const before = gga.FlagUnlock[5];
    gga.FlagUnlock[5] = -11;
    gga.CogOrder[5] = "Blank";
    try {
        const { popup, open } = await openCogs();
        const status = byClass(popup, "write-status")[0];
        assert.ok(status, "the status line is there before any Lock");
        assert.equal(status.attributes.role, "status");
        open(5);
        const lock = buttonIn(popup, "Lock");
        await until(() => !isDisabled(lock), "slot 5's Lock");
        click(lock);
        await until(() => text(status) === "Saved", "the status line to say Saved");
        assert.equal(gga.FlagUnlock[5], 0);
    } finally {
        gga.FlagUnlock[5] = before;
    }
});

// CodeRabbit on #254: a Lock or Unlock that works hides the pressed button, which took keyboard focus out of the editor.
test("Cogs: after Lock and Unlock, focus goes to the button shown now", async () => {
    const before = [gga.FlagUnlock[6], gga.CogOrder[6]];
    gga.FlagUnlock[6] = -11;
    gga.CogOrder[6] = "Blank";
    try {
        const { popup, open, slot } = await openCogs();
        open(6);
        const lock = buttonIn(popup, "Lock");
        const unlock = buttonIn(popup, "Unlock");
        await until(() => !isDisabled(lock), "slot 6's Lock");
        lock.focus();
        click(lock);
        await until(() => gga.FlagUnlock[6] === 0 && globalThis.document.activeElement === unlock, "focus on Unlock");
        click(unlock);
        await until(() => gga.FlagUnlock[6] === -11 && globalThis.document.activeElement === lock, "focus on Lock");
        // Focus the player moved while it saved stays there.
        const cog = slot(0);
        const hold = holdWrites();
        click(lock);
        await until(() => hold.held() === 1, "the Lock to reach the game");
        cog.focus();
        hold.release();
        await until(() => gga.FlagUnlock[6] === 0, "the Lock to save");
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.equal(globalThis.document.activeElement, cog);
    } finally {
        [gga.FlagUnlock[6], gga.CogOrder[6]] = before;
    }
});

// Review of #207: Unlock wrote the slot before its flag, so a flag the game didn't take stayed on an unlocked slot, and
// Unlock couldn't be pressed again.
test("Cogs: Unlock takes the flag off first, and either half failing leaves Unlock to try again", async () => {
    const flagged = gga.FlagsPlaced[0];
    const [flagsBefore, slotBefore, cogBefore] = [[...gga.FlagsPlaced], gga.FlagUnlock[flagged], gga.CogOrder[flagged]];
    gga.FlagUnlock[flagged] = 2000;
    gga.CogOrder[flagged] = "Blank";
    try {
        const { popup, open } = await openCogs();
        open(flagged);
        const unlock = buttonIn(popup, "Unlock");
        await until(() => !isDisabled(unlock), "the flagged slot's Unlock");
        const pressFailing = async (pattern) => {
            // A failure shows for a moment; the next press waits for it to clear, so its own result is the one seen.
            await until(() => !/account-btn--error/.test(classes(unlock)), "the last failure to clear");
            const restore = failWrites(pattern);
            try {
                await quietly(async () => {
                    click(unlock);
                    await until(() => settledButton(unlock), "the Unlock to finish");
                });
            } finally {
                restore();
            }
            assert.match(classes(unlock), /account-btn--error/);
        };

        await pressFailing(/FlagsPlaced/);
        assert.deepEqual([gga.FlagsPlaced[0], gga.FlagUnlock[flagged]], [flagged, 2000], "nothing changed");
        assert.ok(!isDisabled(unlock), "Unlock can be pressed again");

        await pressFailing(/FlagUnlock/);
        assert.deepEqual([gga.FlagsPlaced[0], gga.FlagUnlock[flagged]], [-1, 2000], "the flag is off, the slot not");
        await until(() => !isDisabled(unlock), "Unlock to be free again");

        click(unlock);
        await until(() => gga.FlagUnlock[flagged] === -11, "the retried Unlock");
        assert.equal(gga.FlagsPlaced[0], -1);
    } finally {
        gga.FlagsPlaced.splice(0, flagsBefore.length, ...flagsBefore);
        gga.FlagUnlock[flagged] = slotBefore;
        gga.CogOrder[flagged] = cogBefore;
    }
});

// Review of #782: Unlock took off the flag at the place the page had read, which another spot's flag may have by then.
test("Cogs: Unlock takes off this spot's own flag, wherever the game has it by now", async () => {
    const [flagged, other] = [gga.FlagsPlaced[0], 7];
    const before = [[...gga.FlagsPlaced], gga.FlagUnlock[flagged], gga.CogOrder[flagged]];
    gga.FlagUnlock[flagged] = 2000;
    gga.CogOrder[flagged] = "Blank";
    try {
        const { popup, open } = await openCogs();
        open(flagged);
        const unlock = buttonIn(popup, "Unlock");
        await until(() => !isDisabled(unlock), "the flagged slot's Unlock");
        [gga.FlagsPlaced[0], gga.FlagsPlaced[1]] = [other, flagged];
        click(unlock);
        await until(() => gga.FlagUnlock[flagged] === -11, "the Unlock");
        assert.deepEqual(gga.FlagsPlaced.slice(0, 2), [other, -1], "the other spot keeps its flag");
        // The press's Undo floats beside the button for a while: it hides over another spot (cogs.css).
        const acts = byClass(popup, "cogs-acts")[0];
        await until(() => !/is-another/.test(classes(acts)), "its own spot's Undo");
        open(other);
        await until(() => /is-another/.test(classes(acts)), "no Undo over another spot");
    } finally {
        gga.FlagsPlaced.splice(0, before[0].length, ...before[0]);
        [gga.FlagUnlock[flagged], gga.CogOrder[flagged]] = before.slice(1);
    }
});

// Live test of the new pages: the Undo stood cut off over the cog's name, and would have locked a spot with a cog in it.
test("Cogs: an Unlock's Undo goes once a cog is put on that spot", async () => {
    const before = [gga.FlagUnlock[96], gga.CogOrder[228]];
    [gga.FlagUnlock[96], gga.CogOrder[228]] = [0, "Blank"];
    try {
        const { popup, open } = await openCogs();
        open(96);
        const unlock = buttonIn(popup, "Unlock");
        await until(() => !isDisabled(unlock), "the tiny spot's Unlock");
        click(unlock);
        const acts = byClass(popup, "cogs-acts")[0];
        await until(() => gga.FlagUnlock[96] === -11 && !/is-another/.test(classes(acts)), "the Unlock and its Undo");
        const editor = () => byClass(popup, "cogs-tiny-editor")[0];
        await until(editor, "the tiny editor");
        click(byClass(editor(), "pick-in-place__option")[0]);
        await until(() => gga.CogOrder[228] !== "Blank", "the tiny cog");
        await until(() => /is-another/.test(classes(acts)), "no Undo over the cog");
    } finally {
        [gga.FlagUnlock[96], gga.CogOrder[228]] = before;
    }
});

// Review of #529 and #532: Automation > Construction > Cogs moves cogs while this page shows an older board, and a stat or
// a Lock went to whichever cog sat in the spot by then.
const slotsAside = (t, ...indexes) => {
    const before = indexes.map((i) => [i, gga.CogOrder[i], gga.CogMap[i].h, gga.FlagUnlock[i]]);
    t.after(() => {
        for (const [i, name, stats, lock] of before) {
            gga.CogOrder[i] = name;
            gga.CogMap[i].h = stats;
            gga.FlagUnlock[i] = lock;
        }
    });
};
const boardStatus = (popup) => text(byClass(popup, "write-status")[0]);

test("Cogs: shown again, the page reads the board the automation arranged meanwhile", async (t) => {
    slotsAside(t, 3);
    Object.assign(gga.FlagUnlock, { 3: -11 });
    gga.CogOrder[3] = "Blank";
    const { pageShown } = await importRepo("src/ui/menu/menuModel.js");
    const { popup, open } = await openCogs();
    const lock = buttonIn(popup, "Lock");
    open(3);
    await until(() => !isDisabled(lock), "the empty slot's Lock");
    gga.CogOrder[3] = "Cog2A1";
    pageShown("w3.construction.buildings");
    await until(() => isDisabled(lock), "the read to show the cog, which can't be locked under");
});

// The same name, so only the stats tell the cogs apart; in the last one, only the stat being changed does.
for (const [what, name, stats] of [
    ["another cog", "Cog2B3", { a: 70, b: 7 }],
    ["a cog of the same name", "Cog2B1", { a: 11, b: 7 }],
    ["a cog that differs only in this stat", "Cog2B1", { a: 70, b: 1 }],
])
    test(`Cogs: a stat typed for a cog that moved isn't written to ${what}, and the page shows that one`, async (t) => {
        slotsAside(t, 1);
        const { popup, row, field, type, key } = await openStat({ a: 11, b: 1 });
        gga.CogOrder[1] = name;
        gga.CogMap[1].h = { ...stats };
        type("500");
        key("Enter");
        await until(() => boardStatus(popup) === "Cogs moved. Not saved.", "the reason");
        const shown = (code) => elements(statRow(popup, code)).find((node) => node.nodeName === "input").value;
        await until(() => shown("a") === String(stats.a) && shown("b") === String(stats.b), "the cog there now");
        assert.deepEqual(gga.CogMap[1].h, stats, "nothing was written");
        // What was typed for the old cog goes with its row: leaving that field saves nothing.
        row.listeners.focusout({ target: field, currentTarget: row, relatedTarget: null });
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.deepEqual(gga.CogMap[1].h, stats);

        // The cog shown now can be changed, and the reason goes.
        await enterStat(statRow(popup, "a"), "80");
        assert.equal(gga.CogMap[1].h.a, 80);
        assert.equal(boardStatus(popup), "");
    });

test("Cogs: a reach or kind picked for a cog that moved isn't written to the one there now", async (t) => {
    slotsAside(t, 1);
    gga.CogOrder[1] = "Cog2B1";
    gga.CogMap[1].h = { a: 11, b: 1 };
    const { popup, open } = await openCogs();
    open(1);
    await until(() => statRow(popup, "reach"), "the reach's row");
    gga.CogMap[1].h = { a: 12, b: 1 }; // the same name, another cog
    click(byClass(statRow(popup, "reach"), "pick-in-place__opener")[0]);
    click(byClass(popup, "pick-in-place__option").find((option) => option.attributes["data-id"] === "row"));
    await until(() => boardStatus(popup) === "Cogs moved. Not saved.", "the reason");
    assert.deepEqual([gga.CogOrder[1], gga.CogMap[1].h], ["Cog2B1", { a: 12, b: 1 }], "nothing was written");

    await until(() => statRow(popup, "kind") && text(statRow(popup, "a")).length, "the cog there now");
    gga.CogOrder[1] = "Cog1A1"; // and moved again
    click(pickIn(popup, "Kind", "Ultimate"));
    await until(() => boardStatus(popup) === "Cogs moved. Not saved.", "the reason again");
    assert.deepEqual([gga.CogOrder[1], gga.CogMap[1].h], ["Cog1A1", { a: 12, b: 1 }], "nothing was written");
});

test("Cogs: a slot a cog moved to meanwhile isn't locked, and says why until another slot opens", async (t) => {
    slotsAside(t, 3);
    gga.FlagUnlock[3] = -11;
    gga.CogOrder[3] = "Blank";
    const { popup, open } = await openCogs();
    const lock = buttonIn(popup, "Lock");
    open(3);
    await until(() => !isDisabled(lock), "the empty slot's Lock");
    gga.CogOrder[3] = "Cog2A1";
    click(lock);
    await until(() => boardStatus(popup) === "Cogs moved. Not saved.", "the reason");
    assert.equal(gga.FlagUnlock[3], -11, "still unlocked");
    await until(() => isDisabled(lock), "the read to show the cog");
    open(1);
    await until(() => boardStatus(popup) === "", "the reason to stay with its slot");
});

test("Cogs: Undo of a stat leaves a cog that moved there since alone, even one with the same number", async (t) => {
    slotsAside(t, 1);
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const newest = async () => (await fetchChanges()).actions[0];
    const { popup } = await openStat({ a: 11, b: 1 });
    await enterStat(statRow(popup, "a"), "500");
    await until(async () => (await newest())?.entries[0].after === 500, "the save to be logged");
    const { id, entries } = await newest();
    assert.equal(entries.length, 1, "History lists the stat only");

    gga.CogOrder[1] = "Cog2B3";
    await assert.rejects(undoAction(id), /changed since/);
    assert.equal(gga.CogMap[1].h.a, 500);
    gga.CogOrder[1] = "Cog2B1"; // back in its spot, with another stat changed since
    gga.CogMap[1].h.b = 9;
    await undoAction(id);
    assert.deepEqual({ ...gga.CogMap[1].h }, { a: 11, b: 9 });
});

// Concept D: a cog's kind, reach and stats are its name and stats in the game.
const COG_PAGE = await importRepo(COGS);
const MATRICES = gga.CustomLists.h.CogMatrices;

test("Cogs: a cog's kind is the character after Cog in its name", () => {
    const { cogKind } = COG_PAGE;
    const kinds = ["Cog0A00", "Cog1A2", "Cog2B3", "Cog3cr", "Cog2ro", "CogCry5", "CogY"].map(cogKind);
    assert.deepEqual(kinds, ["0", "1", "2", "3", "2", "C", "Y"]);
    for (const other of ["Blank", "Player_Lumi", "CogZA01", "CogSma3", "CogCry6", "Cog4A0", "Cog2"])
        assert.equal(cogKind(other), null, other);
});

test("Cogs: a cog's name follows its kind, reach and stats as the game names them", () => {
    const { cogIdFor } = COG_PAGE;
    const cases = [
        // [kind, stats, old name, new name]
        ["1", { a: 5, h: "left", e: 8 }, "Cog1A2", "Cog1le"],
        ["3", { a: 5, h: "corners", e: 8 }, "Cog3up", "Cog3cr"],
        ["1", { a: 5 }, "Cog1B2", "Cog1A2"], // one stat: A, the same picture
        ["1", { a: 5, c: 3 }, "Cog1A2", "Cog1B2"], // more: B
        ["0", { a: 5, c: 3 }, "Cog3B4", "Cog0B1"], // a Nooby cog has pictures 0 and 1 only
        ["2", { a: 5, c: 3 }, "Cog0A00", "Cog2A00"], // the plain first cog stays
        ["2", { a: 5 }, "Cog2ro", "Cog2A0"],
        ["C", { a: 5 }, "Cog2B1", "CogCry0"],
        ["C", { a: 5 }, "CogCry4", "CogCry4"], // a jeweled cog keeps its gem
        ["Y", { a: 5, h: "around" }, "Cog2B1", "CogY"],
    ];
    for (const [kind, stats, old, name] of cases) assert.equal(cogIdFor(kind, stats, old), name, `${old} as ${kind}`);
});

test("Cogs: another kind drops the reach it can't have with its boosts, and a jeweled cog's other stats", () => {
    const { toKind } = COG_PAGE;
    assert.deepEqual(toKind({ a: 5, h: "left", e: 8, j: 2 }, "0"), {
        stats: { a: 5 },
        said: "Nooby cogs can't reach like Leff. Its boosts went with it.",
    });
    assert.deepEqual(toKind({ a: 5, h: "left", e: 8 }, "2"), { stats: { a: 5, h: "left", e: 8 }, said: "" });
    assert.deepEqual(toKind({ a: 5, c: 2, d: 3, k: 1, h: "row", g: 9 }, "C"), {
        stats: { a: 5, d: 3, h: "row" },
        said: "Jeweled cogs can't have Flaggy rate or Flaggy rate boost or Nothing, so they're gone.",
    });
    assert.deepEqual(toKind({ a: 5 }, "Y"), { stats: { a: 5, h: "around" }, said: "" });
    assert.equal(
        toKind({ a: 5, h: "around", e: 80, f: 90 }, "3").said,
        "Ultimate cogs can't reach like Yang. Its boosts went with it."
    );
});

test("Cogs: a first reach brings a boost, no reach takes the boosts, and only allowed stats can be added", () => {
    const { toReach, addableStats } = COG_PAGE;
    assert.deepEqual(toReach({ a: 5 }, "up"), { stats: { a: 5, e: 10, h: "up" }, said: "" });
    assert.deepEqual(toReach({ a: 5, h: "up", g: 4 }, "down"), { stats: { a: 5, h: "down", g: 4 }, said: "" });
    assert.deepEqual(toReach({ a: 5, h: "up", g: 4 }, "none"), {
        stats: { a: 5 },
        said: "No reach, so its boosts went too.",
    });
    assert.deepEqual(toReach({ a: 5 }, "none"), { stats: { a: 5 }, said: "" });
    assert.deepEqual(addableStats("2", { a: 5 }), ["c", "d"], "boosts need a reach");
    assert.deepEqual(addableStats("2", { a: 5, h: "row", e: 3 }), ["c", "d", "g", "f", "j"]);
    assert.deepEqual(addableStats("C", { a: 5, h: "row" }), ["d", "e", "f"], "a jeweled cog: a, d, e and f only");
    assert.deepEqual(addableStats("Y", { a: 5, h: "around", e: 80, f: 90 }), ["c", "d", "j"], "not what the game sets");
});

// CodeRabbit on #562: a save checks its change against the cog's kind when its turn comes, not when it was offered.
test("Cogs: a change the cog's kind can't take, or one that leaves no stat that counts, is refused", () => {
    const { refuseChange } = COG_PAGE;
    const cases = [
        // [stats, name, new stats, new name, reason]
        [{ a: 5 }, "Cog0A1", { a: 5, e: 10, h: "column" }, "Cog0co", "Nooby cogs can't reach like Collumm."],
        [{ a: 5 }, "CogCry0", { a: 5, c: 50 }, "CogCry0", "Jeweled cogs can't have Flaggy rate."],
        [{ a: 5, h: "around", e: 80 }, "CogY", { a: 5, h: "around", e: 81 }, "CogY", /game sets a Yang cog's Build/],
        [{ a: 5, h: "around" }, "CogY", { a: 5 }, "CogY", "Yang cogs always reach around them."],
        [{ a: 5, c: 4 }, "Cog1B1", {}, "Cog1A1", "A cog keeps at least one stat."],
        [{ h: "row", e: 10 }, "Cog2ro", {}, "Cog0A0", "A cog keeps at least one stat."],
        // Allowed: a new value, a kind with its own dropped stats, and what a cog the game made already has.
        [{ a: 5 }, "Cog0A1", { a: 6 }, "Cog0A1", null],
        [{ a: 5, c: 3 }, "Cog2B1", { a: 5, c: 3, h: "around" }, "CogY", null],
        [{ a: 5, c: 3 }, "CogCry0", { a: 6, c: 3 }, "CogCry0", null],
        [{ k: 1 }, "Cog1A1", { k: 2 }, "Cog1A1", null],
    ];
    for (const [stats, id, next, nextId, reason] of cases) {
        const said = refuseChange(stats, id, next, nextId);
        if (reason instanceof RegExp) assert.match(said, reason);
        else assert.equal(said, reason, `${id} to ${nextId}`);
    }
});

test("Cogs: a reach covers the spots the game's matrices say, cut at the board's edge", () => {
    const { reachOf } = COG_PAGE;
    const spot = 5 * 12 + 4; // row 6, spot 5
    assert.deepEqual(
        reachOf("adjacent", spot, MATRICES).sort((a, b) => a - b),
        [52, 63, 65, 76]
    );
    assert.equal(reachOf("up", spot, MATRICES).length, 6);
    assert.equal(reachOf("around", spot, MATRICES).length, 12);
    assert.deepEqual(
        reachOf("adjacent", 0, MATRICES).sort((a, b) => a - b),
        [1, 12],
        "the corner cuts two"
    );
    assert.equal(reachOf("row", spot, MATRICES).length, 11);
    assert.equal(reachOf("column", spot, MATRICES).length, 7);
    assert.equal(reachOf("everything", spot, MATRICES).length, 95);
    assert.deepEqual(reachOf(undefined, spot, MATRICES), []);
});

test("Cogs: Left and Right go to the spot beside, over the board's edges to its tiny sides", () => {
    const { spotBeside } = COG_PAGE;
    assert.deepEqual([spotBeside(14, 1), spotBeside(14, -1)], [15, 13]);
    // The left side beside the first and the last row, and back.
    assert.deepEqual([spotBeside(0, -1), spotBeside(84, -1)], [96, 107]);
    assert.deepEqual([spotBeside(96, 1), spotBeside(107, 1)], [0, 84]);
    assert.deepEqual([spotBeside(11, 1), spotBeside(95, 1)], [108, 119]);
    assert.deepEqual([spotBeside(108, -1), spotBeside(119, -1)], [11, 95]);
    assert.deepEqual([spotBeside(96, -1), spotBeside(119, 1)], [null, null]);
});

// The game's writes as the page sends them: one write-many each.
const recordWrites = () => {
    const realFetch = globalThis.fetch;
    const sent = [];
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write")) sent.push(JSON.parse(options.body).writes);
        return realFetch(url, options);
    };
    return { sent, stop: () => (globalThis.fetch = realFetch) };
};
const pickOption = (popup, id) =>
    click(byClass(popup, "pick-in-place__option").find((option) => option.attributes["data-id"] === id));
const openCog = async (t, name, stats, index = 1) => {
    slotsAside(t, index);
    gga.FlagUnlock[index] = -11;
    gga.CogOrder[index] = name;
    gga.CogMap[index].h = stats;
    const cogs = await openCogs();
    cogs.open(index);
    await until(() => statRow(cogs.popup, "kind") && statRow(cogs.popup, "a"), "the cog's rows");
    return cogs;
};
const stepPicked = (row) => text(byClass(row, "pick-in-place__opener")[0]);

test("Cogs: a kind picked renames the cog and drops a reach it can't have, in one write, and says so", async (t) => {
    const { popup } = await openCog(t, "Cog1le", { a: 20, h: "left", e: 12 });
    assert.equal(stepPicked(statRow(popup, "kind")), "Decent");
    const writes = recordWrites();
    t.after(writes.stop);
    click(pickIn(popup, "Kind", "Nooby"));
    await until(() => rowSaved(statRow(popup, "kind")), "the kind to save");
    assert.equal(gga.CogOrder[1], "Cog0A0");
    assert.deepEqual({ ...gga.CogMap[1].h }, { a: 20 });
    assert.equal(writes.sent.length, 1, "one write");
    assert.deepEqual(
        writes.sent[0].map(({ path, expect, together }) => [path, expect, together]),
        [
            ["gga.CogOrder[1]", "Cog1le", true],
            ["gga.CogMap[1].h", { a: 20, h: "left", e: 12 }, true],
        ],
        "the name and the stats, each only while the game still holds the cog shown"
    );
    assert.equal(
        text(byClass(statRow(popup, "kind"), "save-state__label")[0]),
        "Nooby cogs can't reach like Leff. Its boosts went with it."
    );
    await until(() => !statRow(popup, "e"), "the boost's row to go");
    assert.equal(text(byClass(statRow(popup, "reach"), "pick-in-place__opener")[0]), "Nothing");
    assert.deepEqual(
        byClass(popup, "pick-in-place__option")
            .filter((option) => option.attributes["data-id"] !== "a")
            .map((option) => option.attributes["data-id"])
            .filter((id) => ["none", ...Object.keys(REACH_IDS)].includes(id)),
        ["none", "adjacent", "diagonal"],
        "a Nooby cog's reaches"
    );
});
const REACH_IDS = { adjacent: 1, diagonal: 1, up: 1, down: 1, left: 1, right: 1, row: 1, column: 1, corners: 1 };

test("Cogs: a jeweled cog keeps only its stats, shows its gem, and a gem picked renames it alone", async (t) => {
    const { popup } = await openCog(t, "Cog2ro", { a: 20, c: 4, h: "row", g: 9, e: 6 });
    const gemRow = statRow(popup, "gem");
    assert.ok(attr(gemRow, "hidden"), "no gem for a Superb cog");
    click(pickIn(popup, "Kind", "Jeweled"));
    await until(() => rowSaved(statRow(popup, "kind")), "the kind to save");
    assert.equal(gga.CogOrder[1], "CogCry0");
    assert.deepEqual({ ...gga.CogMap[1].h }, { a: 20, h: "row", e: 6 });
    assert.match(
        text(byClass(statRow(popup, "kind"), "save-state__label")[0]),
        /^Jeweled cogs can't have Flaggy rate or Flaggy rate boost/
    );
    await until(() => !attr(gemRow, "hidden") && stepPicked(gemRow) === "Topaz", "the gem row");
    click(pickIn(popup, "Gem", "Garnet"));
    await until(() => rowSaved(gemRow), "the gem to save");
    assert.deepEqual([gga.CogOrder[1], { ...gga.CogMap[1].h }], ["CogCry3", { a: 20, h: "row", e: 6 }]);
    await until(() => text(popup).includes("Garnet Cog"), "the game's name for it");
});

test("Cogs: a Yang cog reaches around it, and the boosts the game sets are shown, not changed", async (t) => {
    const { root, popup } = await openCog(t, "Cog2B1", { a: 20, c: 4 });
    click(pickIn(popup, "Kind", "Yang"));
    await until(() => rowSaved(statRow(popup, "kind")), "the kind to save");
    assert.deepEqual([gga.CogOrder[1], { ...gga.CogMap[1].h }], ["CogY", { a: 20, c: 4, h: "around" }]);
    assert.equal(text(byClass(statRow(popup, "reach"), "cogs-value")[0]), "Around it");
    assert.match(text(popup), /The game sets a Yang cog's boosts each time the board opens/);
    gga.CogMap[1].h = { a: 20, c: 4, h: "around", e: 80, f: 95 }; // the board opened in the game
    click(buttonIn(root, "Refresh"));
    await until(() => statRow(popup, "e") && statRow(popup, "f"), "the game's boosts");
    for (const key of ["e", "f"]) {
        const row = statRow(popup, key);
        assert.equal(elements(row).filter((node) => node.nodeName === "input").length, 0, `${key} has no field`);
        assert.equal(text(byClass(row, "account-row__name")[0]), "Set by the game");
    }
    assert.equal(text(byClass(statRow(popup, "e"), "cogs-value")[0]), "80%");
    click(byClass(popup, "cogs-add__opener")[0]);
    assert.deepEqual(
        byClass(popup, "pick-in-place__option")
            .map((option) => option.attributes["data-id"])
            .filter((id) => /^[a-k]$/.test(id)),
        ["d", "j"]
    );
    // Made Superb, its reach pick comes back saying what it reaches now.
    click(byClass(popup, "cogs-add__opener")[0]);
    click(pickIn(popup, "Kind", "Superb"));
    await until(() => rowSaved(statRow(popup, "kind")) && String(gga.CogOrder[1]).startsWith("Cog2"), "Superb to save");
    const reachRow = statRow(popup, "reach");
    await until(() => attr(byClass(reachRow, "cogs-value")[0], "hidden"), "Around it to go");
    assert.doesNotMatch(attr(reachRow, "class"), /cogs-row--yang/);
    assert.equal(text(byClass(reachRow, "pick-in-place__opener")[0]), "Nothing");
});

test("Cogs: a reach picked renames the cog with it; a first one brings a boost", async (t) => {
    const { popup } = await openCog(t, "Cog2B1", { a: 20, c: 4 });
    click(byClass(statRow(popup, "reach"), "pick-in-place__opener")[0]);
    pickOption(popup, "column");
    await until(() => rowSaved(statRow(popup, "reach")), "the reach to save");
    assert.deepEqual([gga.CogOrder[1], { ...gga.CogMap[1].h }], ["Cog2co", { a: 20, c: 4, e: 10, h: "column" }]);
    await until(() => statRow(popup, "e"), "the boost's row");
    click(byClass(statRow(popup, "reach"), "pick-in-place__opener")[0]);
    pickOption(popup, "none");
    await until(() => !statRow(popup, "e"), "the boost to go");
    assert.deepEqual([gga.CogOrder[1], { ...gga.CogMap[1].h }], ["Cog2B0", { a: 20, c: 4 }]);
    assert.equal(text(byClass(statRow(popup, "reach"), "save-state__label")[0]), "No reach, so its boosts went too.");
});

test("Cogs: a stat added gets a field and focus; Remove takes one off, never the last that counts", async (t) => {
    const { popup } = await openCog(t, "Cog1A1", { a: 20 });
    const remove = () => buttonIn(statRow(popup, "a"), "Remove");
    assert.ok(isDisabled(remove()), "the only stat stays");
    const opener = byClass(popup, "cogs-add__opener")[0];
    click(opener);
    assert.deepEqual(
        byClass(popup, "pick-in-place__option")
            .map((option) => option.attributes["data-id"])
            .filter((id) => /^[a-k]$/.test(id)),
        ["c", "d"]
    );
    pickOption(popup, "c");
    await until(() => statRow(popup, "c"), "the new stat's row");
    assert.deepEqual([gga.CogOrder[1], { ...gga.CogMap[1].h }], ["Cog1B1", { a: 20, c: 50 }]);
    await until(() => !isDisabled(remove()), "two stats: either can go");
    click(remove());
    await until(() => !statRow(popup, "a"), "the stat to go");
    assert.deepEqual([gga.CogOrder[1], { ...gga.CogMap[1].h }], ["Cog1A1", { c: 50 }]);
    assert.ok(isDisabled(buttonIn(statRow(popup, "c"), "Remove")), "the last stat stays");
});

test("Cogs: kinds picked fast save in turn, the last one standing, with no moved cog", async (t) => {
    const { popup } = await openCog(t, "Cog1A1", { a: 20, c: 3 });
    const hold = holdWrites();
    const kind = () => statRow(popup, "kind");
    click(pickIn(popup, "Kind", "Nooby"));
    click(pickIn(popup, "Kind", "Superb"));
    click(pickIn(popup, "Kind", "Ultimate"));
    await until(() => stepPicked(kind()) === "Ultimate", "the last pick to show while the first saves");
    await until(() => hold.held() === 1, "the first save to reach the game");
    hold.release();
    await until(() => gga.CogOrder[1] === "Cog3B1" && rowSaved(kind()), "the last kind to save");
    assert.equal(boardStatus(popup), "");
    assert.deepEqual({ ...gga.CogMap[1].h }, { a: 20, c: 3 });
});

// CodeRabbit on #562: a pick waiting behind another save is checked against the cog that save left.
test("Cogs: a reach picked while the cog is made a kind that can't have it isn't written", async (t) => {
    const { popup } = await openCog(t, "Cog2B1", { a: 20, c: 4 });
    const hold = holdWrites();
    click(pickIn(popup, "Kind", "Nooby"));
    click(byClass(statRow(popup, "reach"), "pick-in-place__opener")[0]);
    pickOption(popup, "column");
    await until(() => hold.held() === 1, "the kind's save to reach the game");
    hold.release();
    const reason = () => text(byClass(statRow(popup, "reach"), "save-state__label")[0]);
    await until(() => reason() === "Nooby cogs can't reach like Collumm.", "the reach's reason");
    assert.deepEqual([gga.CogOrder[1], { ...gga.CogMap[1].h }], ["Cog0B1", { a: 20, c: 4 }]);
});

test("Cogs: two Removes pressed at once leave the last stat that counts", async (t) => {
    const { popup } = await openCog(t, "Cog1B1", { a: 20, c: 4 });
    const hold = holdWrites();
    click(buttonIn(statRow(popup, "a"), "Remove"));
    click(buttonIn(statRow(popup, "c"), "Remove"));
    await until(() => hold.held() === 1, "the first Remove to reach the game");
    hold.release();
    // The first Remove builds the rows again, so the second's reason goes with its row; the cog shows what it kept.
    await until(() => !statRow(popup, "a") && isDisabled(buttonIn(statRow(popup, "c"), "Remove")), "the stat to go");
    await new Promise((resolve) => setTimeout(resolve, 100)); // nothing more is written
    assert.deepEqual([gga.CogOrder[1], { ...gga.CogMap[1].h }], ["Cog1A1", { c: 4 }]);
});

test("Cogs: a pick waiting its turn isn't saved to a cog a Refresh found in its spot meanwhile", async (t) => {
    slotsAside(t, 2);
    gga.FlagUnlock[2] = -11;
    gga.CogOrder[2] = "Cog1A1";
    gga.CogMap[2].h = { a: 5 };
    const { root, popup, open } = await openCog(t, "Cog2B1", { a: 20, c: 4 });
    const hold = holdWrites();
    click(pickIn(popup, "Kind", "Nooby")); // spot 1's save holds the turn
    open(2);
    await until(() => statRow(popup, "reach") && text(statRow(popup, "a")).length, "spot 2's rows");
    click(byClass(statRow(popup, "reach"), "pick-in-place__opener")[0]);
    pickOption(popup, "up"); // waits behind spot 1's
    gga.CogOrder[2] = "Cog2A1"; // the automation puts another cog in spot 2
    gga.CogMap[2].h = { a: 9, d: 3 };
    click(buttonIn(root, "Refresh"));
    await until(() => statRow(popup, "d"), "the Refresh to show the cog there now");
    hold.release();
    await until(() => gga.CogOrder[1] === "Cog0B1", "spot 1's kind to save");
    await until(() => boardStatus(popup) === "Cogs moved. Not saved.", "the reason");
    assert.deepEqual([gga.CogOrder[2], { ...gga.CogMap[2].h }], ["Cog2A1", { a: 9, d: 3 }], "nothing was written");
});

test("Cogs: a stat saved checks every stat the cog has, not only those shown", async (t) => {
    const { popup } = await openCog(t, "Cog2B1", { a: 11, b: 1 });
    gga.CogMap[1].h = { a: 11, b: 1, c: 5 }; // the same name and values, and one more stat
    await enterStat(statRow(popup, "a"), "40");
    await until(() => boardStatus(popup) === "Cogs moved. Not saved.", "the reason");
    assert.deepEqual({ ...gga.CogMap[1].h }, { a: 11, b: 1, c: 5 });
});

test("Cogs: a kind saved with only its answer lost counts as saved, and the next pick starts from it", async (t) => {
    const { popup } = await openCog(t, "Cog2B1", { a: 20, c: 4 });
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    globalThis.fetch = async (url, options) => {
        const answer = await realFetch(url, options);
        if (!String(url).includes("/write")) return answer;
        globalThis.fetch = realFetch;
        throw new TypeError("connection lost");
    };
    const kind = () => statRow(popup, "kind");
    await quietly(async () => {
        click(pickIn(popup, "Kind", "Nooby"));
        await until(() => rowSaved(kind()) && stepPicked(kind()) === "Nooby", "the kind to be saved");
    });
    assert.equal(gga.CogOrder[1], "Cog0B1");
    click(pickIn(popup, "Kind", "Decent"));
    await until(() => gga.CogOrder[1] === "Cog1B1", "the next kind to save");
    assert.equal(boardStatus(popup), "");
});

test("Cogs: a kind saved with its answer and the read after it lost reads the board, so the next pick starts from it", async (t) => {
    const { popup } = await openCog(t, "Cog2B1", { a: 20, c: 4 });
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    // The write's answer is lost, and so is the read that looks whether it landed.
    let wrote = false;
    globalThis.fetch = async (url, options) => {
        const answer = await realFetch(url, options);
        if (!wrote && !String(url).includes("/write")) return answer;
        if (wrote) globalThis.fetch = realFetch;
        wrote = true;
        return new Response(JSON.stringify({ error: "no answer" }), {
            status: 500,
            headers: { "content-type": "application/json" },
        });
    };
    const kind = () => statRow(popup, "kind");
    const before = kind();
    await quietly(async () => {
        click(pickIn(popup, "Kind", "Nooby"));
        // The read finds the cog the write left, so the editor is built again for it.
        await until(() => kind() !== before && stepPicked(kind()) === "Nooby", "the read to show what the game holds");
    });
    assert.equal(gga.CogOrder[1], "Cog0B1", "the write landed");
    click(pickIn(popup, "Kind", "Decent"));
    await until(() => rowSaved(kind()), "the next kind to save");
    assert.equal(gga.CogOrder[1], "Cog1B1");
    assert.equal(boardStatus(popup), "");
});

test("Cogs: a Refresh that finds a Yin part where the open cog was shows it, with no errors", async (t) => {
    const { root, popup } = await openCog(t, "Cog2B1", { a: 20, c: 4 });
    const errors = [];
    const realError = console.error;
    console.error = (...args) => errors.push(args.join(" "));
    t.after(() => (console.error = realError));
    gga.CogOrder[1] = "CogZA01"; // the automation moves a Yin part there
    gga.CogMap[1].h = { a: 872, h: "everything" };
    click(buttonIn(root, "Refresh"));
    await until(() => !statRow(popup, "kind") && text(popup).includes("boosts the whole board"), "the Yin part");
    assert.deepEqual(errors, []);
});

test("Cogs: values the game sets follow each read", async (t) => {
    const { root, popup } = await openCog(t, "CogY", { a: 20, h: "around", e: 80 });
    const value = () => text(byClass(statRow(popup, "e"), "cogs-value")[0]);
    assert.equal(value(), "80%");
    gga.CogMap[1].h = { a: 20, h: "around", e: 95 }; // the board opened in the game
    click(buttonIn(root, "Refresh"));
    await until(() => value() === "95%", "the new boost");
});

test("Cogs: the open cog's reach is washed on the board, and a Yin part can't be changed", async (t) => {
    const { root, popup, open, slot } = await openCog(t, "Cog3up", { a: 20, h: "up", e: 10 }, 30);
    const washed = () =>
        byClass(root, "cogs-slot")
            .filter((node) => classes(node).includes("cogs-slot--reached"))
            .map((node) => attr(node, "data-spot"))
            .sort((a, b) => a - b);
    assert.deepEqual(washed(), [5, 6, 7, 17, 18, 19]);
    assert.match(classes(slot(30)), /cogs-slot--selected/);
    slotsAside(t, 31);
    gga.CogOrder[31] = "CogZA01";
    gga.CogMap[31].h = { a: 5 };
    click(buttonIn(root, "Refresh"));
    open(31);
    await until(() => text(popup).includes("Not in a whole 2×2 square"), "the Yin part's note");
    assert.equal(statRow(popup, "kind"), undefined, "no kind");
    assert.equal(elements(popup).filter((node) => node.nodeName === "input").length, 0, "no field");
    assert.deepEqual(washed(), [], "no reach");
});

test("Workbench: the Automation link opens the tab open here", async () => {
    const store = (await importRepo("src/ui/state/store.js")).default;
    const opened = [];
    const { openMenu } = store;
    globalThis.document.querySelector ??= () => null; // where the link's focus goes
    store.openMenu = (place) => opened.push(place);
    try {
        const { root } = await openCogs();
        const link = byClass(root, "automation-link")[0];
        for (const label of ["Cogs", "Buildings"]) {
            click(buttonIn(root, label));
            await link.listeners.click();
        }
        await new Promise((resolve) => setTimeout(resolve, 80)); // it moves focus a little later
    } finally {
        store.openMenu = openMenu;
    }
    assert.deepEqual(
        opened.map(({ page, tab }) => [page, tab]),
        [
            ["automation.construction", "cogs"],
            ["automation.construction", "buildings"],
        ]
    );
});

// Review of #207 and #217: Max all and a row's save wrote the level and its pending copy over each other, so the game
// could end with the row's level and Max all's pending copy. They now write in turn, and Max all plans from the game.
const openBuildings = async () => {
    const first = gga.CustomLists.h.TowerInfo[0][0].replace(/_/g, " ");
    const root = await openPage(COGS, hasTiles);
    click(buttonIn(root, "Buildings"));
    const row = await pressField(root, first);
    const field = elements(row).find((node) => node.nodeName === "input");
    const shown = () => {
        const value = field.attributes.value;
        return String(typeof value === "function" ? value() : value);
    };
    return { root, row, field, shown, maxAll: buttonIn(root, "Max all") };
};
// Type a level and press Enter, without waiting for the save.
const enterLevel = (row, field, value) => {
    field.value = String(value);
    field.listeners.input({ target: field });
    row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
};
const rowSettled = (row) => /save-state--(success|error)/.test(classes(byClass(row, "save-state")[0]));
// The first building's max: what Max all writes.
const firstMax = async () => {
    const { maxAll } = await openBuildings();
    click(maxAll);
    await until(() => settledButton(maxAll), "Max all");
    return gga.TowerInfo[0];
};

test("Buildings: a level saved while Max all writes saves after it, in the game and the field", async (t) => {
    const levels = gga.TowerInfo.slice(0, 54);
    t.after(() => gga.TowerInfo.splice(0, levels.length, ...levels));
    gga.TowerInfo[0] = gga.TowerInfo[27] = 3;
    const { row, field, shown, maxAll } = await openBuildings();
    const hold = holdWrites();
    click(maxAll);
    await until(() => hold.held() === 1, "Max all to reach the game");
    enterLevel(row, field, 5);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(hold.held(), 1, "the row's save waits for Max all");
    hold.release();
    await until(() => settledButton(maxAll) && rowSettled(row), "Max all and the row's save");
    assert.deepEqual([gga.TowerInfo[0], gga.TowerInfo[27]], [5, 5]);
    assert.equal(shown(), "5");
});

test("Buildings: Max all waits for a level save that started before it, and plans from the game", async (t) => {
    const levels = gga.TowerInfo.slice(0, 54);
    t.after(() => gga.TowerInfo.splice(0, levels.length, ...levels));
    const max = await firstMax(); // the building is at its max: Max all only checks its pending copy
    assert.notEqual(max, 5);
    const { row, field, shown, maxAll } = await openBuildings();
    const hold = holdWrites();
    enterLevel(row, field, 5);
    await until(() => hold.held() === 1, "the row's save to reach the game");
    click(maxAll);
    hold.release();
    await until(() => settledButton(maxAll) && rowSettled(row), "the row's save and Max all");
    assert.deepEqual([gga.TowerInfo[0], gga.TowerInfo[27]], [max, max], "Max all wrote both copies");
    assert.equal(shown(), String(max));
});

test("Buildings: after Max all's write is refused in part, the rows show what the game holds", async (t) => {
    const levels = gga.TowerInfo.slice(0, 54);
    t.after(() => gga.TowerInfo.splice(0, levels.length, ...levels));
    const max = await firstMax();
    gga.TowerInfo[0] = gga.TowerInfo[27] = 3;
    const { shown, maxAll } = await openBuildings();
    assert.equal(shown(), "3");
    // The game takes the level and refuses its pending copy.
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("/write-many")) return realFetch(url, options);
        const body = JSON.parse(options.body);
        const refused = body.writes.filter((entry) => entry.path === "gga.TowerInfo[27]");
        body.writes = body.writes.filter((entry) => !refused.includes(entry));
        body.change.entries = body.change.entries.filter((entry) => entry.path !== "TowerInfo[27]");
        const answer = await (await realFetch(url, { ...options, body: JSON.stringify(body) })).json();
        answer.results.push(...refused.map(({ path }) => ({ path, ok: false, error: "the game refused" })));
        return new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } });
    };
    await quietly(async () => {
        click(maxAll);
        await until(() => settledButton(maxAll), "Max all");
    });
    globalThis.fetch = realFetch;
    assert.match(classes(maxAll), /account-btn--error/);
    assert.deepEqual([gga.TowerInfo[0], gga.TowerInfo[27]], [max, 3]);
    await until(() => shown() === String(max), "the row to show the level the game took");
});

test("Cogs: a Lock that fails while another slot is open shows when its slot is opened again", async () => {
    for (const index of [4, 9]) {
        gga.FlagUnlock[index] = -11;
        gga.CogOrder[index] = "Blank";
    }
    const { popup, open } = await openCogs();
    const lock = buttonIn(popup, "Lock");
    open(4);
    await until(() => !isDisabled(lock), "slot 4's Lock");

    const hold = holdWrites({ fail: true });
    click(lock);
    await until(() => hold.held() === 1, "the Lock to reach the game");
    open(9);
    await quietly(async () => {
        hold.release();
        await until(() => !isDisabled(lock), "the Lock to finish");
    });
    // Longer than a result normally shows, so only a kept failure is still there.
    await new Promise((resolve) => setTimeout(resolve, 1300));
    assert.doesNotMatch(classes(lock), /account-btn--error/, "slot 9 shows nothing of it");
    open(4);
    await until(() => /account-btn--error/.test(classes(lock)), "slot 4 to show its failed Lock");
    assert.equal(gga.FlagUnlock[4], -11);
    await until(() => !/account-btn--error/.test(classes(lock)), "the red to clear once seen");
});

// Review of #116: the first failure's timer cleared the second one before its slot was opened.
test("Cogs: a shown Lock failure's timer doesn't clear another slot's later failure", async () => {
    for (const index of [5, 10, 11]) {
        gga.FlagUnlock[index] = -11;
        gga.CogOrder[index] = "Blank";
    }
    const { popup, open } = await openCogs();
    const lock = buttonIn(popup, "Lock");
    open(5);
    await until(() => !isDisabled(lock), "slot 5's Lock");
    await quietly(async () => {
        const first = holdWrites({ fail: true });
        click(lock);
        await until(() => first.held() === 1, "slot 5's Lock to reach the game");
        first.release();
        await until(() => /account-btn--error/.test(classes(lock)), "slot 5 to show its failed Lock");
    });

    open(10);
    await until(() => !isDisabled(lock), "slot 10's Lock");
    const second = holdWrites({ fail: true });
    click(lock);
    await until(() => second.held() === 1, "slot 10's Lock to reach the game");
    open(11);
    await quietly(async () => {
        second.release();
        await until(() => !isDisabled(lock), "slot 10's Lock to finish");
    });
    // Past the moment slot 5's failure clears.
    await new Promise((resolve) => setTimeout(resolve, 1300));
    open(10);
    await until(() => /account-btn--error/.test(classes(lock)), "slot 10 to show its failed Lock");
    assert.equal(gga.FlagUnlock[10], -11);
});

test("Cogs: a tiny cog save's saving and failure stay with the slot it was for", async () => {
    gga.FlagUnlock[96] = -11;
    gga.FlagUnlock[97] = -11;
    gga.CogOrder[228] = "CogSma0";
    gga.CogOrder[229] = "CogSmb1";
    const { popup, open } = await openCogs();
    const editor = () => byClass(popup, "cogs-tiny-editor")[0];
    const stateOf = (node) => classes(byClass(node, "save-state")[0]);
    open(96);
    await until(editor, "slot 96's tiny editor");
    const first = editor();
    // The type is a pick (Flaggy, Build, XP: the game's _, a and b); a pick saves at once.
    const hold = holdWrites({ fail: true });
    click(byClass(first, "pick-in-place__option")[2]);
    await until(() => hold.held() === 1, "the save to reach the game");
    open(97);
    await until(() => editor() && editor() !== first, "slot 97's tiny editor");
    assert.doesNotMatch(stateOf(editor()), /save-state--(loading|success|error)/, "slot 97 shows nothing of it");

    await quietly(async () => {
        hold.release();
        open(96);
        await until(() => /save-state--error/.test(stateOf(editor())), "slot 96 to show its failure");
    });
    assert.equal(gga.CogOrder[228], "CogSma0");
    const shown = editor();
    open(97);
    await until(() => editor() && editor() !== shown, "slot 97's tiny editor");
    assert.doesNotMatch(stateOf(editor()), /save-state--(loading|success|error)/, "slot 97 shows nothing of it");
});

// Review of #116: the tier committed while the type saved was read from the fields after slot 97 opened, so dropped.
test("Cogs: a tiny cog tier committed while its type saves still saves after another slot opens", async () => {
    gga.FlagUnlock[96] = -11;
    gga.FlagUnlock[97] = -11;
    gga.CogOrder[228] = "CogSma0";
    gga.CogOrder[229] = "CogSmb1";
    const { popup, open } = await openCogs();
    const editor = () => byClass(popup, "cogs-tiny-editor")[0];
    open(96);
    await until(editor, "slot 96's tiny editor");
    const first = editor();
    const [tierInput] = elements(first).filter((node) => node.nodeName === "input");
    const hold = holdWrites();
    click(byClass(first, "pick-in-place__option")[2]); // b
    await until(() => hold.held() === 1, "the type save to reach the game");
    tierInput.value = "3";
    tierInput.listeners.input({ target: tierInput });
    first.listeners.keydown({ key: "Enter", target: tierInput, preventDefault() {} });
    open(97);
    await until(() => editor() && editor() !== first, "slot 97's tiny editor");
    hold.release();
    await until(() => gga.CogOrder[228] === "CogSmb2", "the tier to save");
    assert.equal(gga.CogOrder[229], "CogSmb1", "slot 97 is left as it was");
});

// Review of #116, second round: reopening the slot while its tier saved showed the old tier, and leaving wrote it back.
test("Cogs: reopening a slot while its tiny cog saves shows the tier being saved, and leaving keeps it", async () => {
    gga.FlagUnlock[96] = -11;
    gga.FlagUnlock[97] = -11;
    gga.CogOrder[228] = "CogSma0";
    gga.CogOrder[229] = "CogSmb1";
    const { popup, open } = await openCogs();
    const editor = () => byClass(popup, "cogs-tiny-editor")[0];
    const fields = () => elements(editor()).filter((node) => node.nodeName === "input");
    open(96);
    await until(editor, "slot 96's tiny editor");
    const first = editor();
    const [tierInput] = fields();
    tierInput.value = "2";
    tierInput.listeners.input({ target: tierInput });
    const hold = holdWrites();
    try {
        first.listeners.keydown({ key: "Enter", target: tierInput, preventDefault() {} });
        await until(() => hold.held() === 1, "the tier save to reach the game");
        open(97);
        await until(() => editor() && editor() !== first, "slot 97's tiny editor");
        open(96);
        await until(() => editor() && fields()[0]?.attributes.value !== undefined, "slot 96's tiny editor again");
        const value = (node) => {
            const shown = node.attributes.value;
            return String(typeof shown === "function" ? shown() : (shown?.val ?? shown));
        };
        assert.equal(value(fields()[0]), "2", "the tier being saved shows");
    } finally {
        hold.release();
    }
    await until(() => gga.CogOrder[228] === "CogSma1", "tier 2 to save");
    const again = editor();
    const [tier] = fields();
    again.listeners.focusout?.({ target: tier, currentTarget: again, relatedTarget: null });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(gga.CogOrder[228], "CogSma1", "leaving the field keeps tier 2");
});

test("Atom Collider: Max all and Reset all wait while the levels are read again, and after that read fails", async () => {
    const root = await openPage("src/ui/pages/world-3/atom-collider/atom-collider.js", (r) =>
        Boolean(buttonIn(r, "Max all"))
    );
    const [maxAll, resetAll] = [buttonIn(root, "Max all"), buttonIn(root, "Reset all")];
    const enabled = (node) => node.attributes.disabled !== true && node.attributes.disabled !== "";
    assert.ok(enabled(maxAll) && enabled(resetAll), "both are usable once the levels are read");

    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("/gga/read") || !/"gga\.Atoms"/.test(options.body)) return realFetch(url, options);
        await gate;
        return new Response(JSON.stringify({ error: "the game is busy" }), {
            status: 500,
            headers: { "content-type": "application/json" },
        });
    };
    try {
        await quietly(async () => {
            click(buttonIn(root, "Refresh"));
            await until(() => !enabled(maxAll), "Max all to wait for the read");
            assert.ok(!enabled(resetAll), "Reset all waits too");
            release();
            await until(() => text(root).includes("the game is busy"), "the failed read to say why");
        });
        assert.ok(!enabled(maxAll) && !enabled(resetAll), "both wait for a read that works");
    } finally {
        globalThis.fetch = realFetch;
        release();
    }
    click(buttonIn(root, "Refresh"));
    await until(() => enabled(maxAll) && enabled(resetAll), "a read that works to free them");
});

test("Death Note: a skull whose picture came late shows once the page is read again, the others all along", async (t) => {
    const { art } = await importRepo("src/ui/services/gamePictures.js");
    const realCreate = globalThis.document.createElement;
    t.after(() => {
        globalThis.document.createElement = realCreate;
        for (let n = 0; n < 8; n++) art.delete(`skull:${n}`);
    });
    globalThis.document.createElement = (name) => {
        const node = realCreate(name);
        if (name !== "canvas") return node;
        const solid = (x, y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4).fill(255) });
        node.getContext = () =>
            new Proxy({}, { get: (_, key) => (key === "getImageData" ? solid : () => {}), set: () => true });
        node.toDataURL = () => "data:,skull";
        return node;
    };
    const come = (n) => art.set(`skull:${n}`, { image: {}, x: 0, width: 20, height: 20 });
    come(0);
    const root = await openDeathNote();
    await pressMob(root);
    const pictures = () => byClass(root, "dn-skull__art").length;
    const words = () => byClass(root, "dn-skull__word").map(text).filter(Boolean).length;
    const [picturesFirst, wordsFirst] = [pictures(), words()];
    assert.ok(picturesFirst + wordsFirst > 0);
    for (let n = 1; n < 8; n++) come(n);
    click(buttonIn(root, "Refresh"));
    await until(() => pictures() > picturesFirst, "the late skulls to show");
    assert.equal(words(), 0);
});
