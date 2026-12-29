// World 5 pages on the fake game, driven the way the player drives them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressField, pressNamed, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";
import { COSMO_UPGRADES, FOUNTAIN_UPGRADES, HOLES_BUILDINGS, RANDO_LISTO_2 } from "./page-shots/data/world-5-game.mjs";

const VILLAGERS = "src/ui/pages/world-5/hole/1-villagers.js";
const CAVERNS = "src/ui/pages/world-5/hole/2-caverns.js";
const SAILING = "src/ui/pages/world-5/sailing/sailing.js";
const GAMING = "src/ui/pages/world-5/gaming/gaming.js";
const DIVINITY = "src/ui/pages/world-5/divinity/god.js";

const { router, game } = await createFakeApi(fakeGameData());
await loadUi(router, { pagesEnd: true });
const gga = game.gga;
const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
const { loadParts } = await importRepo("src/ui/components/views/account/tabShared.js");

// Hold the game's writes until released, to act while a save runs. `most` is the most writes running at once.
const holdWrites = () => {
    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let running = 0;
    const held = () => {
        globalThis.fetch = realFetch;
        release();
    };
    held.most = 0;
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("/write")) return realFetch(url, options);
        held.most = Math.max(held.most, ++running);
        try {
            await gate;
            return await realFetch(url, options);
        } finally {
            running--;
        }
    };
    return held;
};
// The game's writes fail until the returned function is called.
const failWrites = () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write")) throw new Error("Connection lost");
        return realFetch(url, options);
    };
    return () => (globalThis.fetch = realFetch);
};

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const classes = (node) => String(typeof node.attributes.class === "function" ? "" : node.attributes.class);
const byClass = (root, name) => elements(root).filter((node) => classes(node).split(" ").includes(name));
const byTag = (root, tag) => elements(root).filter((node) => node.nodeName === tag);
// An attribute as the page shows it now (VanJS binds a function for one that changes).
const attr = (node, name) =>
    typeof node.attributes[name] === "function" ? node.attributes[name]() : node.attributes[name];

const pageRead = (root) =>
    rowsIn(root) &&
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );
async function openPage(file) {
    const root = (await importRepo(file)).default.component();
    await until(() => pageRead(root), `${file} to load`);
    return root;
}
const click = (node) =>
    (node.listeners.click ?? node.onclick)({ preventDefault() {}, currentTarget: node, target: node, detail: 1 });
const buttonNamed = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const switchOf = (row) => elements(row).find((node) => node.nodeName === "input" && node.attributes.role === "switch");
const flip = (row, on) => switchOf(row).listeners.change({ target: { checked: on } });
const yes = (root) => click(byClass(root, "tabbed-list__yes")[0]);
const radio = (root, label) => elements(root).find((node) => node.attributes.role === "radio" && text(node) === label);
// A tab, or a part in a page's pick (Caverns): both open by a click.
const partNamed = (root, label) =>
    elements(root).find(
        (node) =>
            (node.attributes.role === "tab" || classes(node).includes("picture-row__item")) &&
            text(node).trim().startsWith(label)
    );
const openTab = (root, label) => {
    const part = partNamed(root, label);
    (part.listeners.click ?? part.onclick)({});
};

// A page of pictures: what is changed at once stands on the right with nothing pressed.
const restOf = (root) => byClass(root, "press-values--all")[0];
const restLine = (root) => text(byClass(restOf(root), "tabbed-list__tools-label")[0]);
const tileNamed = (root, name) =>
    byClass(root, "press-tile").find((tile) => text(byClass(tile, "press-tile__name")[0]) === name);
const noteOf = (root, name) => text(byClass(tileNamed(root, name), "press-tile__note")[0]);
/** Types one of a thing's numbers on the right (`word` for one of several) and presses Enter. */
const typeOf = async (root, name, word, value) => {
    const row = await pressField(root, name, word);
    typeAndEnter(row, byTag(row, "input")[0], value);
    return row;
};
/** The same for a thing of the tab `pane`, where another tab has one of its name; its first number. */
const oneIn = async (root, pane, name) => {
    click(tileNamed(pane, name));
    // On the right one that shares its name has its number too: "Bell Ring/hr (Method 3)".
    const own = () =>
        byClass(root, "press-side__one").find((one) =>
            [name, `${name} (`].includes(
                text(byClass(one, "press-head__name")[0])
                    .trim()
                    .slice(0, name.length + 2)
            )
        );
    await until(own, name);
    return own();
};
const typeIn = async (root, pane, name, value) => {
    const one = await oneIn(root, pane, name);
    const row = byClass(one, "press-field")[0] ?? byClass(one, "press-values")[0];
    typeAndEnter(row, byTag(row, "input")[0], value);
    return row;
};
const stateOf = (row) => /save-state--(\w+)/.exec(classes(byClass(row, "save-state")[0]))?.[1] ?? null;
const settled = (row) => until(() => ["success", "error"].includes(stateOf(row)), "the save to finish");
const typeAndEnter = (row, input, value) => {
    input.listeners.focus?.({ target: input });
    input.value = String(value);
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
};

test("Boats: saving a boat's Loot Value keeps a Speed level bought in game since the page read it", async () => {
    const { root } = await openPane(SAILING, "Boats");
    gga.Boats[0][5] += 4;
    const speed = gga.Boats[0][5];
    const row = await typeOf(root, "Boat 1", "Loot Value", 77);
    await settled(row);
    assert.equal(stateOf(row), "success");
    assert.equal(gga.Boats[0][3], 77);
    assert.equal(gga.Boats[0][5], speed);
    assert.match(noteOf(root, "Boat 1"), /^Loot 77Speed \d+$/);
});

test("Boats: Set all is for the picked number, Loot Value or Speed", async (t) => {
    const before = gga.Boats.map((boat) => [...boat]);
    t.after(() => (gga.Boats = before.map((boat) => [...boat])));
    const { root } = await openPane(SAILING, "Boats");
    const rest = restOf(root);
    assert.equal(restLine(root), `All ${before.length} boats`);
    click(byClass(rest, "press-choice").find((node) => text(node).trim() === "Speed"));
    const field = byTag(rest, "input")[0];
    field.value = "900";
    field.listeners.input({ target: field });
    click(buttonNamed(rest, "Set all"));
    await until(() => gga.Boats.every((boat) => Number(boat[5]) === 900), "every boat's Speed");
    assert.deepEqual(
        gga.Boats.map((boat) => boat[3]),
        before.map((boat) => boat[3])
    );
});

test("Boats: Davey Jones Training saves its buys and refuses more than the shop's 8", async () => {
    const { root } = await openPane(SAILING, "Boats");
    const right = await pressNamed(root, "Davey Jones Training");
    assert.match(text(right), /1\.50x Boat Speed, Loot Value, Artifact Find and Captain EXP each/);
    const row = await typeOf(root, "Davey Jones Training", "", 8);
    await settled(row);
    assert.equal(gga.GemItemsPurchased[8], 8);
    typeAndEnter(row, byTag(row, "input")[0], 9);
    await until(() => stateOf(row) === "error", "the refusal");
    assert.equal(gga.GemItemsPurchased[8], 8);
});

test("Captains: a pick saves that bonus kind, and its amount's max follows", async () => {
    const { root } = await openPane(SAILING, "Captains");
    const right = await pressNamed(root, "Captain 2");
    click(radio(right, "Rare Chest"));
    await until(() => gga.Captains[1][1] === 4, "the first bonus kind to save");
    await until(() => /Rare Chest/.test(noteOf(root, "Captain 2")), "the tile to follow");
    // Rarity 1 rolls at most 7% Rare Chest.
    const row = await typeOf(root, "Captain 2", "First amount", 8);
    await until(() => stateOf(row) === "error", "the refusal");
});

// Review of #123: a captain's save handed back the EXP read before it, so the row showed old EXP over a newer read.
test("Captains: saving a captain's level keeps the EXP a voyage gave since the page read it", async () => {
    const { root } = await openPane(SAILING, "Captains");
    const bonus = gga.Captains[1][5];
    gga.Captains[1][4] = 9999;
    await typeOf(root, "Captain 2", "Level", 77);
    await until(() => gga.Captains[1][3] === 77, "the level to save");
    assert.equal(gga.Captains[1][4], 9999, "the EXP the game holds stays");
    assert.equal(gga.Captains[1][5], bonus, "an untouched bonus amount stays");
});

test("Islands: a switch unlocks one island; Lock all asks first and leaves a cloud's progress", async (t) => {
    const before = [...gga.Sailing[0]];
    t.after(() => (gga.Sailing[0] = before));
    const { root } = await openPane(SAILING, "Islands");
    flip(await pressNamed(root, "Cloudy Quay"), true);
    await until(() => gga.Sailing[0][9] === -1, "Cloudy Quay to unlock");
    gga.Sailing[0][10] = 640;
    click(buttonNamed(restOf(root), "Lock all"));
    await until(() => /^Lock \d+ islands\?$/.test(restLine(root)), "the question");
    assert.equal(gga.Sailing[0][9], -1, "nothing locked yet");
    yes(restOf(root));
    await until(() => gga.Sailing[0].every((island) => island !== -1), "every island locked");
    assert.equal(gga.Sailing[0][10], 640);
});

test("Artifacts: Max all brings every tier to Verisimilitude, one above it too; Reset all asks first", async (t) => {
    const before = [...gga.Sailing[3]];
    t.after(() => (gga.Sailing[3] = before));
    gga.Sailing[3][0] = 9;
    const { root } = await openPane(SAILING, "Artifacts");
    assert.equal(restLine(root), `All ${before.length} artifacts`);
    click(buttonNamed(restOf(root), "Max all"));
    await until(() => gga.Sailing[3].every((tier) => tier === 7), "every artifact at 7");
    const n = before.length;
    await until(() => noteOf(root, "Moai Head") === "Verisimilitude", "the tier's name");
    click(buttonNamed(restOf(root), "Reset all"));
    await until(() => restLine(root) === `Reset ${n} artifacts to not found?`, "the question");
    assert.equal(gga.Sailing[3][1], 7, "nothing written yet");
    yes(restOf(root));
    await until(() => gga.Sailing[3].every((tier) => tier === 0), "every artifact at 0");
});

test("Artifacts: one says what its tier makes of it, in the game's words", async (t) => {
    const before = [...gga.Sailing[3]];
    t.after(() => (gga.Sailing[3] = before));
    gga.Sailing[3][0] = 2;
    const { root } = await openPane(SAILING, "Artifacts");
    const right = await pressNamed(root, "Moai Head");
    await until(() => /Ancient: All shrines level up \+100% faster!/.test(text(right)), "the tier's own line");
});

test("Garden: a plant's Log Book count saves its letter and keeps a plant found in game since", async () => {
    const { root } = await openPane(GAMING, "Garden");
    assert.ok(tileNamed(root, "Plant 1"), "the plant the wiki names none of keeps its number");
    const right = await pressNamed(root, "Evergreen");
    assert.match(text(right), /Plant 8/, "the wiki's name, the Log Book's number under it");
    gga.Gaming[11] = "ajjhhe";
    const row = await typeOf(root, "Evergreen", "", 4);
    await settled(row);
    assert.equal(stateOf(row), "success");
    assert.equal(gga.Gaming[11], "ajjhhe_d");
    assert.equal(noteOf(root, "Evergreen"), "4 / 10");
});

/** A crown's tile (plant 6's base form: 5, 0): each plant has the same ten, under its own name. */
const crownTile = (pane, plant, form) => byClass(pane, "press-tile").slice(-100)[10 * plant + form];

test("Rat King: a crown's switch keeps a crown reclaimed in game since; Clear all asks first", async (t) => {
    const before = [...gga.Research[11]];
    t.after(() => (gga.Research[11] = before));
    const { root, pane } = await openPane(GAMING, "Rat King");
    gga.Research[11] = [...gga.Research[11], "9i"];
    click(crownTile(pane, 5, 0));
    await until(() => /Voraci Base form/.test(text(byClass(root, "press-side")[0])), "the crown on the right");
    flip(byClass(root, "press-switch")[0], true);
    await until(() => gga.Research[11].includes("5_"), "plant 6's base crown");
    assert.ok(gga.Research[11].includes("9i"), "the crown reclaimed in game stays");
    assert.ok(gga.Research[11].indexOf("5_") < gga.Research[11].indexOf("9i"), "kept in the game's order");
    // Pressed again it closes, and what is changed at once stands there.
    click(crownTile(pane, 5, 0));
    const crownsPick = () => byClass(root, "press-choice").find((node) => text(node).trim() === "Crowns");
    await until(crownsPick, "the picks");
    click(crownsPick());
    await until(() => buttonNamed(restOf(root), "Clear all"), "Clear all");
    click(buttonNamed(restOf(root), "Clear all"));
    await until(() => /^Clear \d+ crowns\?$/.test(restLine(root)), "the question");
    yes(restOf(root));
    // The one reclaimed in game since isn't one the question counted.
    await until(() => String(gga.Research[11]) === "9i", "the counted crowns to clear");
});

// CodeRabbit on #227: the Rat King's all-buttons and their counts follow the page search.
test("Rat King: Reclaim all reclaims only the plants the search shows", async (t) => {
    const before = [...gga.Research[11]];
    t.after(() => {
        searchHits.val = null;
        gga.Research[11] = before;
    });
    gga.Research[11] = [];
    const { root, pane } = await openPane(GAMING, "Rat King");
    searchHits.val = new Set(Array.from({ length: 10 }, (_, form) => crownTile(pane, 2, form)));
    await until(() => restLine(root) === "10 matching crowns", "the count of the shown plant");
    click(buttonNamed(restOf(root), "Reclaim all"));
    await until(() => gga.Research[11].length > 0, "the crowns to save");
    assert.deepEqual([...gga.Research[11]], ["2_", "2a", "2b", "2c", "2d", "2e", "2f", "2g", "2h", "2i"]);
});

test("Rat King: a plant's own switch reclaims its ten crowns, and says so on every one of them", async (t) => {
    const before = [...gga.Research[11]];
    t.after(() => (gga.Research[11] = before));
    gga.Research[11] = ["0_"];
    const { root, pane } = await openPane(GAMING, "Rat King");
    click(crownTile(pane, 3, 2));
    await until(() => /All of Cactus/.test(text(byClass(root, "press-side")[0])), "the crown on the right");
    const all = byClass(root, "press-switch").find((row) => /All of Cactus/.test(text(row)));
    const said = () => text(byClass(byClass(all, "state-switch")[0], "account-write-feedback")[0]);
    flip(all, true);
    await until(() => said() === "Saved", "Saved");
    assert.equal(gga.Research[11].length, 11, "the other plant's crown stays");
    assert.match(text(all), /10 of 10 reclaimed/);
    assert.match(text(crownTile(pane, 3, 9)), /Reclaimed/);
});

test("Garden: two plants' Log Book counts saved together both land (one string)", async (t) => {
    const before = gga.Gaming[11];
    t.after(() => (gga.Gaming[11] = before));
    gga.Gaming[11] = "ajjhhe";
    const { root } = await openPane(GAMING, "Garden");
    const release = holdWrites();
    try {
        await typeOf(root, "Evergreen", "", 4);
        await typeOf(root, "Chemical", "", 3);
        await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
        release();
    }
    await until(() => gga.Gaming[11] === "ajjhhe_dc", "both counts");
});

test("Superbits: a flip keeps a superbit unlocked in game since; Lock all asks, then locks every board", async (t) => {
    const before = gga.Gaming[12];
    t.after(() => (gga.Gaming[12] = before));
    const { root, pane } = await openPane(GAMING, "Superbits");
    assert.deepEqual(byClass(pane, "account-section__title").map(text), ["Superbits", "Duperbits", "Zuperbits"]);
    gga.Gaming[12] += "Z";
    // Superbit 4, the game's "d": locked on the fake game.
    click(byClass(pane, "press-tile")[4]);
    await until(() => byClass(root, "press-switch").length === 1, "its switch");
    flip(byClass(root, "press-switch")[0], true);
    await until(() => gga.Gaming[12].includes("d"), "the superbit to unlock");
    assert.ok(gga.Gaming[12].includes("Z"), "the one unlocked in game stays");
    click(byClass(pane, "press-tile")[4]);
    await until(() => attr(buttonNamed(restOf(root), "Lock all"), "aria-disabled") === "false", "Lock all");
    click(buttonNamed(restOf(root), "Lock all"));
    await until(() => /^Lock \d+ superbits\?$/.test(restLine(root)), "the question");
    yes(restOf(root));
    await until(() => gga.Gaming[12].replace("Z", "") === "", "every superbit locked");
});

test("Palette: a stars pick saves at once and keeps a level bought in game since", async () => {
    const { root } = await openPane(GAMING, "Palette");
    gga.Spelunk[49][0] = 0;
    gga.Spelunk[9][0] += 3;
    const level = gga.Spelunk[9][0];
    gga.DNSM.h.PaletteBonz = [1, 2, 3];
    click(radio(await pressNamed(root, "Olive Green"), "★★"));
    await until(() => gga.Spelunk[49][0] === 2, "two Black Stars");
    assert.equal(gga.Spelunk[9][0], level, "the level the game holds stays");
    await until(() => !("PaletteBonz" in gga.DNSM.h), "the bonuses to be cleared");
    await until(() => / ★★$/.test(noteOf(root, "Olive Green")), "the stars on its tile");
});

// CodeRabbit on #248 (#250): once every colour had the stars, All to was off, and the failed clean-up had no retry.
test("Palette: after the clean-up of the game's bonuses fails, All to's step stays to clear them again", async () => {
    const stars = [...gga.Spelunk[49]];
    gga.Spelunk[49][0] = 0; // a colour All to ★★ raises
    const { root } = await openPane(GAMING, "Palette");
    click(byClass(restOf(root), "press-choice").find((node) => text(node).trim() === "Black Stars"));
    const toTwo = () => buttonNamed(byClass(restOf(root), "press-steps-all")[0], "★★");
    const realFetch = globalThis.fetch;
    let refused = 0;
    globalThis.fetch = async (url, options) =>
        String(url).endsWith("/game/gga/delete")
            ? (refused++, new Response(JSON.stringify({ error: "the game refused" }), { status: 500 }))
            : realFetch(url, options);
    try {
        gga.DNSM.h.PaletteBonz = [1, 2, 3];
        click(toTwo());
        await until(() => gga.Spelunk[49][0] === 2, "every colour to get two Black Stars");
        // The press has ended (its clean-up refused), not just started: a press while it runs does nothing.
        await until(() => refused === 1 && attr(toTwo(), "aria-busy") === "false", "All to to end");
    } finally {
        globalThis.fetch = realFetch;
    }
    await until(() => attr(toTwo(), "aria-disabled") === "false", "All to ★★ to stay pressable for the clean-up");
    click(toTwo());
    await until(() => !("PaletteBonz" in gga.DNSM.h), "the bonuses to be cleared");
    await until(() => attr(toTwo(), "aria-disabled") === "true", "nothing left to do");
    gga.Spelunk[49] = stars;
});

test("Palette: a colour's level saves on Enter", async () => {
    const { root } = await openPane(GAMING, "Palette");
    await settled(await typeOf(root, "Mossy Green", "Level", 30));
    assert.equal(gga.Spelunk[9][1], 30);
});

// A tab's pane: the rows of one cavern or villager screen (two tabs can hold a row of the same name).
const paneOf = (root, label) => {
    const tab = partNamed(root, label);
    if (tab.attributes.role !== "tab") return elements(root).find((node) => node.attributes["aria-label"] === label);
    return elements(root).find((node) => node.attributes.id === tab.attributes["aria-controls"]);
};
const openPane = async (file, label) => {
    const root = await openPage(file);
    openTab(root, label);
    await until(() => rowsIn(paneOf(root, label)), `the ${label} tab`);
    return { root, pane: paneOf(root, label) };
};
const rowsIn = (pane) => byClass(pane, "account-row").length + byClass(pane, "press-tile").length > 0;

test("Villagers: saving a villager's level keeps the EXP it earned in game since", async () => {
    const { root } = await openPane(VILLAGERS, "Villagers");
    gga.Holes[2][0] += 500;
    const exp = gga.Holes[2][0];
    const row = await typeOf(root, "Explorer", "Level", 15);
    await settled(row);
    assert.equal(gga.Holes[1][0], 15);
    assert.equal(gga.Holes[2][0], exp);
});

test("Villagers › Engineer: a switch unlocks one schematic; Lock all asks first, on the Engineer's tab only", async (t) => {
    const before = [...gga.Holes[13]];
    t.after(() => (gga.Holes[13] = before));
    const { root, pane } = await openPane(VILLAGERS, "Engineer");
    flip(await oneIn(root, pane, "Better Buckets"), true);
    await until(() => gga.Holes[13][1] === 1, "Better Buckets to unlock");
    click(tileNamed(pane, "Better Buckets")); // pressed again it goes, and what changes all stands there
    click(buttonNamed(restOf(root), "Lock all"));
    await until(() => /^Lock \d+ schematics\?$/.test(restLine(root)), "the question");
    yes(root);
    await until(() => gga.Holes[13].every((built) => built === 0), "every schematic locked");
});

test("Villagers › Engineer: Unlock all waits for a switch's save, never writing beside it", async (t) => {
    const before = [...gga.Holes[13]];
    t.after(() => (gga.Holes[13] = before));
    gga.Holes[13] = before.map(() => 0);
    const { root, pane } = await openPane(VILLAGERS, "Engineer");
    const held = holdWrites();
    try {
        flip(await oneIn(root, pane, "Better Buckets"), true);
        click(tileNamed(pane, "Better Buckets"));
        click(buttonNamed(restOf(root), "Unlock all"));
        await new Promise((resolve) => setTimeout(resolve, 80));
        assert.equal(held.most, 1, "one write at a time");
    } finally {
        held();
    }
    // The game's list ends on a row it hasn't written yet: the page has no such schematic and leaves its place alone.
    const filler = HOLES_BUILDINGS.findIndex((row) => /^(Name)+$/.test(String(row[0]).replace(/_/g, "")));
    await until(() => gga.Holes[13].every((built, i) => built === (i === filler ? 0 : 1)), "every schematic unlocked");
    assert.ok(filler > 0);
});

test("Caverns: one Cavern pick in the game's order, and Fountain's parts are groups in its list, not tabs", async () => {
    const root = await openPage(CAVERNS);
    assert.equal(elements(root).filter((node) => node.attributes.role === "tab").length, 0, "no tabs");
    const caverns = elements(root)
        .filter((node) => classes(node).includes("picture-row__item"))
        .map((node) => text(node).trim());
    assert.deepEqual(caverns, [
        "The Well",
        "Motherlode",
        "The Den",
        "Bravery",
        "The Bell",
        "The Harp",
        "The Lamp",
        "The Hive",
        "Grotto",
        "Justice",
        "The Jars",
        "Evertree",
        "Wisdom",
        "Gambit",
        "Temple",
        "Fountain",
        "Trench",
        "The Cove",
    ]);
    openTab(root, "Fountain");
    await until(
        () => byClass(root, "is-picked").some((node) => text(node).includes("Fountain")),
        "the pick on Fountain"
    );
    const pane = paneOf(root, "Fountain");
    assert.deepEqual(byClass(pane, "account-section__title").map(text), [
        "Coins",
        "Water",
        "The Fountain",
        "Blue Water upgrades",
        "Yellow Water upgrades",
        "Green Water upgrades",
    ]);
});

test("Caverns › Fountain: a water upgrade's level saves and keeps the marbles put in it in game since", async () => {
    const { root } = await openPane(CAVERNS, "Fountain");
    gga.Holes[32][0][1] = 7;
    const row = await typeOf(root, FOUNTAIN_UPGRADES[0][1][0].replace(/_/g, " "), "Level", 30);
    await settled(row);
    assert.equal(gga.Holes[31][0][1], 30);
    assert.equal(gga.Holes[32][0][1], 7);
});

const SLAB = "src/ui/pages/world-5/slab/slab.js";
const shownTiles = (pane) => byClass(pane, "press-tile").filter((tile) => !attr(tile, "hidden"));

test("Slab: an item whose update isn't out is left away, unless a list has it already", async (t) => {
    const { CustomLists, Cards, GreenStacks } = gga;
    const lists = CustomLists.h;
    const before = [lists.ItemToCraftNAME, lists.ItemToCraftEXP, [...Cards[1]], [...GreenStacks]];
    t.after(() => {
        [lists.ItemToCraftNAME, lists.ItemToCraftEXP] = before;
        [gga.Cards[1], gga.GreenStacks] = before.slice(2);
    });
    const itemId = lists.SlabItemSort[0];
    [lists.ItemToCraftNAME, lists.ItemToCraftEXP] = [[[itemId]], [[0]]];
    const without = (list) => list.filter((id) => id !== itemId);
    [gga.Cards[1], gga.GreenStacks] = [without(Cards[1]), [...without(GreenStacks), itemId]];
    const tilesIn = (root, tab) => byClass(paneOf(root, tab), "press-tile").length;
    const root = await openPage(SLAB);
    openTab(root, "Greenstacks");
    await until(() => tilesIn(root, "Greenstacks") === lists.SlabItemSort.length, "every item, it has this one");
    openTab(root, "Slab");
    await until(() => tilesIn(root, "Slab") === lists.SlabItemSort.length - 1, "all but the one that isn't out");
    click(buttonNamed(restOf(root), "Register all"));
    await until(() => gga.Cards[1].length >= lists.SlabItemSort.length - 1, "every item registered");
    assert.ok(!gga.Cards[1].includes(itemId));
});

test("Slab: Missing only shows what isn't in, Register all adds just those; Unregister all asks first", async (t) => {
    const before = gga.Cards[1];
    t.after(() => (gga.Cards[1] = before));
    const { root, pane } = await openPane(SLAB, "Slab");
    const all = shownTiles(pane).length;
    const missing = shownTiles(pane).filter((tile) => classes(tile).includes("is-bare")).length;
    assert.ok(missing > 0 && missing < all);
    const missingOnly = byTag(pane, "input").find((node) => node.attributes.type === "checkbox");
    missingOnly.listeners.change({ target: { checked: true } });
    await until(() => shownTiles(pane).length === missing, "only the missing ones");
    assert.equal(restLine(root), `All ${missing} item${missing === 1 ? "" : "s"}`);
    // The count under it stays the Slab's own.
    assert.match(text(restOf(root)), new RegExp(`${all - missing} registered`));
    // One switched on keeps its place, closed again too, until the page is read or changed for all.
    const name = text(byClass(shownTiles(pane)[0], "press-tile__name")[0]);
    flip(await oneIn(root, pane, name), true);
    await until(() => gga.Cards[1].length === before.length + 1, "it to register");
    assert.equal(shownTiles(pane).length, missing, "nothing moves under the pressed one");
    click(tileNamed(pane, name));
    assert.equal(shownTiles(pane).length, missing, "nor once it is closed");
    click(buttonNamed(restOf(root), "Register all"));
    await until(() => shownTiles(pane).length === 0, "every item registered");
    assert.equal(gga.Cards[1].length, before.length + missing);
    await until(() => /Nothing missing/.test(text(pane)), "the page to say so");
    missingOnly.listeners.change({ target: { checked: false } });
    click(buttonNamed(restOf(root), "Unregister all"));
    await until(() => /^Unregister \d+ items\?$/.test(restLine(root)), "the question");
    yes(root);
    await until(() => (gga.Cards[1] ?? []).length === 0, "the Slab empty");
});

test("Slab: Register all keeps what the game registered since the page read it", async (t) => {
    const before = gga.Cards[1];
    t.after(() => (gga.Cards[1] = before));
    const { root } = await openPane(SLAB, "Slab");
    gga.Cards[1] = [...before, "NewLoot"];
    click(buttonNamed(restOf(root), "Register all"));
    await until(() => gga.Cards[1].length > before.length + 1, "the rest to register");
    assert.ok(gga.Cards[1].includes("NewLoot"));
    assert.equal(new Set(gga.Cards[1]).size, gga.Cards[1].length, "none twice");
});

// Pressed in the grid, typed on the right.
for (const [file, tab, name, read, value] of [
    [SAILING, "Loot Pile", "Gold Bars", () => gga.Sailing[1][0], 60000],
    [DIVINITY, null, "Arctis", () => gga.Divinity[29], 44],
    [DIVINITY, null, "Gods unlocked", () => gga.Divinity[25], 10],
    [GAMING, "Garden", "Bits", () => gga.Gaming[0], 123456],
    [GAMING, "Imports", "Little Sprinkler", () => gga.GamingSprout[25][0], 12],
    [GAMING, "Imports", "Acorns", () => gga.Gaming[9], 4000],
    [GAMING, "Rat King", "King Tokens", () => gga.Gaming[14], 9000],
]) {
    test(`${name} saves on Enter`, async () => {
        const root = tab ? (await openPane(file, tab)).root : await openPage(file);
        const row = await typeOf(root, name, "", value);
        await settled(row);
        assert.equal(stateOf(row), "success");
        assert.equal(read(), value);
    });
}

for (const [file, tab, name, read, value] of [
    [VILLAGERS, "Opals", "The Well", () => gga.Holes[7][0], 11],
    [VILLAGERS, "Conjuror", COSMO_UPGRADES[0][0][2].replace(/_/g, " "), () => gga.Holes[4][0], 3],
    [VILLAGERS, "Measurer", "Villager EXP Gain", () => gga.Holes[22][0], 9],
    [VILLAGERS, "Librarian", "The Well", () => gga.Holes[26][0], 4],
    [CAVERNS, "The Well", "Gravel", () => gga.Holes[9][0], 5000],
    [CAVERNS, "Motherlode", "Layers completed", () => gga.Holes[11][1], 41],
    [CAVERNS, "The Den", "Highscore", () => gga.Holes[11][8], 321],
    [CAVERNS, "Bravery", "AFK hours", () => gga.Holes[14][0], 200],
    [CAVERNS, "The Bell", "Bell Clean/hr", () => gga.Holes[16][1], 31],
    [CAVERNS, "The Harp", "Crotchet Note", () => gga.Holes[9][10], 900],
    [CAVERNS, "The Harp", "C string", () => gga.Holes[19][0], 44],
    [CAVERNS, "The Lamp", "Bonuses unlocked", () => gga.Holes[11][24], 11],
    [CAVERNS, "The Hive", "Harvests completed", () => gga.Holes[11][3], 12],
    [CAVERNS, "Grotto", "Colonies cleared", () => gga.Holes[11][26], 8],
    [CAVERNS, "Justice", "AFK hours", () => gga.Holes[14][2], 70],
    [CAVERNS, "The Jars", "Rupie Slugs", () => gga.OptionsListAccount[355], 4],
    [CAVERNS, "Evertree", "Trunks whittled", () => gga.Holes[11][5], 9],
    [CAVERNS, "Wisdom", "Jar Rupie Value", () => gga.Holes[15][21], 6],
    [CAVERNS, "Gambit", "King's Gambit", () => gga.Holes[11][65], 140],
    [CAVERNS, "Temple", "Torches", () => gga.Holes[11][56], 99],
    [CAVERNS, "Fountain", "Rubber duckies", () => gga.OptionsListAccount[601], 21],
    [CAVERNS, "Trench", "Layers completed", () => gga.Holes[11][7], 13],
    [CAVERNS, "The Cove", RANDO_LISTO_2[11][0].replace(/_/g, " "), () => gga.OptionsListAccount[630], 6],
]) {
    test(`Hole › ${tab}: ${name} saves on Enter`, async () => {
        const { root, pane } = await openPane(file, tab);
        const row = await typeIn(root, pane, name, value);
        await settled(row);
        assert.equal(stateOf(row), "success");
        assert.equal(read(), value);
    });
}

test("Caverns: each cavern has its own opals, the same number as under Villagers, and layers leave them alone", async (t) => {
    const before = gga.Holes.map((part) => (Array.isArray(part) ? [...part] : part));
    t.after(() => before.forEach((part, i) => (gga.Holes[i] = part)));
    const root = await openPage(CAVERNS);
    const caverns = byClass(root, "picture-row__item").map((node) => text(node).trim());
    assert.equal(caverns.length, 18);
    for (const [c, cavern] of caverns.entries()) {
        const others = gga.Holes[7].filter((_, i) => i !== c);
        const { root: own, pane } = await openPane(CAVERNS, cavern);
        await settled(await typeIn(own, pane, "Opals", 20 + c));
        assert.equal(gga.Holes[7][c], 20 + c, cavern);
        assert.deepEqual(
            gga.Holes[7].filter((_, i) => i !== c),
            others,
            `${cavern} leaves the others alone`
        );
    }
    const { root: own, pane } = await openPane(CAVERNS, "Motherlode");
    await settled(await typeIn(own, pane, "Layers completed", 77));
    assert.equal(gga.Holes[7][1], 21);
});

test("Caverns › The Lamp refuses more bonuses than the game's 11", async () => {
    const { root } = await openPane(CAVERNS, "The Lamp");
    const before = gga.Holes[11][24];
    const row = await typeOf(root, "Bonuses unlocked", "", 12);
    await settled(row);
    assert.equal(stateOf(row), "error");
    assert.equal(gga.Holes[11][24], before);
});

test("Divinity: gods unlocked stop at 1000, where the class EXP they multiply is still a number", async (t) => {
    const before = gga.Divinity[25];
    t.after(() => (gga.Divinity[25] = before));
    const root = await openPage(DIVINITY);
    const over = await typeIn(root, root, "Gods unlocked", 1001);
    await settled(over);
    assert.equal(text(byClass(over, "save-state__label")[0]), "max 1000");
    assert.equal(gga.Divinity[25], before, "nothing written");
    await typeIn(root, root, "Gods unlocked", 1000);
    await until(() => gga.Divinity[25] === 1000, "the limit itself to save");
});

test("Caverns: one thing alone has no change-all; two that share a picture show it once", async () => {
    const root = await openPage(CAVERNS);
    openTab(root, "The Den");
    await until(() => attr(restOf(root), "hidden"), "nothing to change at once in the Den");
    openTab(root, "Motherlode");
    await until(() => !attr(restOf(root), "hidden"), "both of Motherlode's numbers");
    assert.equal(restLine(root), "All 2 numbers");
    const stack = byTag(byClass(restOf(root), "press-stack")[0], "img").filter((node) => !attr(node, "hidden"));
    assert.equal(stack.length, 1);
});

test("Caverns › Fountain: Set all is for the picked number, of all three waters' upgrades", async (t) => {
    const before = [31, 32].map((group) => gga.Holes[group].map((row) => [...row]));
    t.after(() => [31, 32].forEach((group, i) => (gga.Holes[group] = before[i])));
    const { root } = await openPane(CAVERNS, "Fountain");
    click(byClass(restOf(root), "press-choice").find((node) => text(node).trim() === "Marbles"));
    await until(() => restLine(root) === `All ${FOUNTAIN_UPGRADES.flat().length} upgrades`, "every water's upgrades");
    const [field] = byTag(restOf(root), "input");
    field.value = "9";
    field.listeners.input({ target: field });
    click(buttonNamed(restOf(root), "Set all"));
    await until(() => gga.Holes[32].flat().every((marbles) => marbles === 9), "every marble");
    assert.deepEqual(gga.Holes[31], before[0], "the levels stay");
});

test("Caverns › Fountain: Set all on lucky coins leaves the locked ones locked", async (t) => {
    const before = [...gga.Holes[30]];
    t.after(() => (gga.Holes[30] = before));
    gga.Holes[30].splice(0, 9, 0, 2, 4, 6, 8, -1, -1, -1, -1);
    const { root } = await openPane(CAVERNS, "Fountain");
    click(byClass(restOf(root), "press-choice").find((node) => text(node).trim() === "Lucky coins"));
    await until(() => restLine(root) === "All 5 coins", "only the ones that are open");
    const [field] = byTag(restOf(root), "input");
    field.value = "9";
    field.listeners.input({ target: field });
    click(buttonNamed(restOf(root), "Set all"));
    await until(() => gga.Holes[30][4] === 9, "the open ones");
    assert.deepEqual(gga.Holes[30].slice(0, 9), [9, 9, 9, 9, 9, -1, -1, -1, -1]);
});

test("Caverns › The Cove: the shape in focus is picked by its name, None too", async () => {
    const { root, pane } = await openPane(CAVERNS, "The Cove");
    const one = await oneIn(root, pane, "Blue in focus");
    click(radio(one, "Gooey Hexagon"));
    await until(() => gga.OptionsListAccount[666] === 4, "Gooey Hexagon in focus");
    await until(() => noteOf(pane, "Blue in focus") === "Gooey Hexagon", "its tile to say so");
    click(radio(one, "None"));
    await until(() => gga.OptionsListAccount[666] === 0, "none in focus");
});

test("Caverns › The Jars: a collectible's bonus counts the legend talent that raises them all", async (t) => {
    const before = [gga.Holes[24][0], gga.Spelunk[18][29]];
    t.after(() => ([gga.Holes[24][0], gga.Spelunk[18][29]] = before));
    gga.Holes[24][0] = 10;
    gga.Spelunk[18][29] = 0;
    const plain = await openPane(CAVERNS, "The Jars");
    assert.match(text(await oneIn(plain.root, plain.pane, "Abnormal Rupie")), /\+200% more/);
    gga.Spelunk[18][29] = 2;
    const raised = await openPane(CAVERNS, "The Jars");
    // 2 levels of the talent's 20% each.
    assert.match(text(await oneIn(raised.root, raised.pane, "Abnormal Rupie")), /\+280% more/);
});

test("Caverns: hours, a run's clock and the Fountain's own numbers have no change-all", async () => {
    const root = await openPage(CAVERNS);
    openTab(root, "Bravery");
    await until(() => restLine(root) === "All 10 bonuses", "only the monument's bonuses to change at once");
    openTab(root, "Fountain");
    const choices = () => byClass(restOf(root), "press-choice").map((node) => text(node).trim());
    await until(() => choices().includes("Lucky coins"), "the Fountain's");
    assert.ok(choices().includes("Water"), "the fill bars");
    assert.ok(!choices().includes("The Fountain"));
});

test("Caverns: − and + move a number of billions by a step one can see", async (t) => {
    const before = gga.Holes[11][0];
    t.after(() => (gga.Holes[11][0] = before));
    gga.Holes[11][0] = 1.234e12;
    const { root, pane } = await openPane(CAVERNS, "Motherlode");
    const one = await oneIn(root, pane, "Ore mined this layer");
    click(byClass(one, "number-input-btn").at(-1));
    const row = byClass(one, "press-values")[0];
    row.listeners.keydown({ key: "Enter", target: byTag(row, "input")[0], preventDefault() {} });
    await until(() => gga.Holes[11][0] !== 1.234e12, "the step");
    assert.ok(gga.Holes[11][0] >= 1.235e12, `${gga.Holes[11][0]}`);
});

test("Hole: what stands under another name is found by its own words, on its tab; no two share a full name", async () => {
    for (const [file, wanted] of [
        [
            CAVERNS,
            [
                ["Bronze coins", "Lucky coin", "fountain"],
                ["Blue Water", "Fill bar", "fountain"],
                ["Blue in focus", "Shape in focus", "cove"],
            ],
        ],
        [VILLAGERS, []],
    ]) {
        const lines = await (await importRepo(file)).default.lines();
        for (const line of wanted)
            assert.ok(
                lines.some((has) => line.every((part, n) => has[n] === part)),
                line.join()
            );
    }
    const { root, pane } = await openPane(CAVERNS, "The Bell");
    const methods = byClass(pane, "press-tile").filter((tile) => /Bell Ring\/hr/.test(text(tile)));
    assert.ok(methods.length > 1);
    click(methods[1]);
    await until(
        () =>
            byTag(root, "input").some((input) => /^Bell Ring\/hr \(Method \d\)/.test(attr(input, "aria-label") ?? "")),
        "its number"
    );
});

test("Rupie Slugs say what they do, and search finds them by the gem shop's words", async () => {
    const { default: caverns } = await importRepo(CAVERNS);
    const { root, pane } = await openPane(CAVERNS, "The Jars");
    assert.match(text(await oneIn(root, pane, "Rupie Slugs")), /1\.5x Jar Rupie value each/);
    for (const word of ["Rupie Slugs", "Limited", "Gem shop", "Fomo"]) assert.ok(caverns.keywords.includes(word));
    const { default: sailing } = await importRepo(SAILING);
    const boats = sailing.tabs.find((tab) => tab.id === "boats");
    for (const word of ["Davey Jones Training", "Limited", "Gem shop", "Fomo"])
        assert.ok(boats.keywords.includes(word));
});

test("search finds Sailing's and Gaming's tabs by name and old words, and a hit opens the page on that tab", async () => {
    const { buildMenuTree, searchEntries, searchMenu } = await importRepo("src/ui/menu/menuModel.js");
    const pages = await Promise.all([SAILING, GAMING, CAVERNS].map(async (file) => (await importRepo(file)).default));
    const entries = searchEntries(buildMenuTree(pages));
    for (const [query, label, page, tab] of [
        ["boats", "Boats", "w5.sailing", "boats"],
        ["davey jones", "Boats", "w5.sailing", "boats"],
        ["loot pile", "Loot Pile", "w5.sailing", "lootpile"],
        ["rat king", "Rat King", "w5.gaming", "ratking"],
        ["duperbits", "Superbits", "w5.gaming", "superbits"],
        ["the jars", "The Jars", "w5.hole.caverns", "jars"],
        ["captain level", "Captains", "w5.sailing", "captains"],
    ]) {
        const hit = searchMenu(entries, query)[0];
        assert.equal(hit.label, label, `"${query}" finds ${label}`);
        assert.deepEqual(hit.target, { world: 5, page, tab }, `"${query}" opens ${label}`);
    }
    const { default: store } = await importRepo("src/ui/state/store.js");
    const { root } = await openPane(SAILING, "Boats");
    const selected = () =>
        text(elements(root).find((node) => node.attributes.role === "tab" && attr(node, "aria-selected") === "true"));
    store.openMenu({ world: 5, page: "w5.sailing", tab: "captains" });
    await until(() => selected().trim() === "Captains", "the Captains tab to open");
    // A sidebar click leaves the open tab where the player put it.
    store.openMenu({ world: 5, page: "w5.sailing" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(selected().trim(), "Captains");
});

// The game's own discard (its sailing screen): rarity -1, level 1, EXP 0 on that slot only; never a captain on a boat.
const removePart = (right) => byClass(right, "press-remove")[0];
const removeLine = (right) => text(byClass(removePart(right), "tabbed-list__tools-label")[0]);
const askRemove = async (root, name) => {
    const right = await pressNamed(root, name);
    click(buttonNamed(removePart(right), "Remove captain"));
    await until(() => removeLine(right) === `Remove ${name}?`, "the question");
    return right;
};

test("Captains: Remove asks in place, then empties only that slot the way the game does", async (t) => {
    const before = gga.Captains.map((captain) => [...captain]);
    t.after(() => (gga.Captains = before.map((captain) => [...captain])));
    const { root } = await openPane(SAILING, "Captains");
    // Captain 8 sails no boat on the fake game (boats take captains 1 to 6).
    const right = await askRemove(root, "Captain 8");
    assert.deepEqual(gga.Captains[7], before[7], "nothing written yet");
    yes(removePart(right));
    await until(() => gga.Captains[7][0] === -1, "the slot to empty");
    assert.deepEqual(gga.Captains[7], [-1, before[7][1], before[7][2], 1, 0, before[7][5], before[7][6]]);
    gga.Captains.forEach((captain, slot) => slot !== 7 && assert.deepEqual(captain, before[slot], `slot ${slot} kept`));
    await until(() => !tileNamed(root, "Captain 8"), "the captain to go once the page reads the game again");
    // A pool offer is the shop's, not yours to remove.
    assert.equal(removePart(await pressNamed(root, "Captain 31")), undefined);
});

test("Captains: Remove won't take a captain on a boat, and says why", async () => {
    const before = [...gga.Captains[0]];
    const { root } = await openPane(SAILING, "Captains");
    const right = await askRemove(root, "Captain 1");
    yes(removePart(right));
    await until(() => removeLine(right) === "It's on a boat. Take it off first.", "the reason");
    assert.deepEqual(gga.Captains[0], before, "nothing written");
});

test("Captains: two quick Removes of your last two captains keep one", async (t) => {
    const before = gga.Captains.map((captain) => [...captain]);
    t.after(() => (gga.Captains = before.map((captain) => [...captain])));
    // Only Captains 8 and 9 hired; neither sails a boat.
    gga.Captains = before.map((captain, slot) =>
        slot < 30 && slot !== 7 && slot !== 8 ? [-1, ...captain.slice(1)] : [...captain]
    );
    const { root } = await openPane(SAILING, "Captains");
    await until(() => tileNamed(root, "Captain 8") && !tileNamed(root, "Captain 1"), "the two captains");
    const held = holdWrites();
    try {
        yes(removePart(await askRemove(root, "Captain 8")));
        yes(removePart(await askRemove(root, "Captain 9")));
        await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
        held();
    }
    await until(() => !tileNamed(root, "Captain 8"), "the first to go");
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(gga.Captains[7][0], -1);
    assert.equal(gga.Captains[8][0], before[8][0], "the last captain stays");
    await until(() => /Can't remove your last captain\./.test(text(root)), "it to say why");
});

test("Captains: a Remove that fails says why, and the page reads the game again", async (t) => {
    const before = gga.Captains.map((captain) => [...captain]);
    t.after(() => (gga.Captains = before.map((captain) => [...captain])));
    const { root } = await openPane(SAILING, "Captains");
    const right = await askRemove(root, "Captain 8");
    const restore = failWrites();
    // The game moved on while the page showed it: a voyage levelled Captain 8.
    gga.Captains[7][3] = Number(before[7][3]) + 5;
    try {
        yes(removePart(right));
        await until(() => /Connection lost/.test(removeLine(right)), "the reason");
    } finally {
        restore();
    }
    assert.equal(gga.Captains[7][0], before[7][0], "the captain stays");
    await until(
        () => noteOf(root, "Captain 8").includes(`Lv ${before[7][3] + 5}`),
        "the page to show the game's level"
    );
});

test("Slab › Greenstacks: its own list, filter and tools; Clear all asks first", async (t) => {
    const before = [...gga.GreenStacks];
    t.after(() => (gga.GreenStacks = before));
    const { root, pane } = await openPane(SLAB, "Greenstacks");
    const all = byClass(pane, "press-tile").length;
    await until(() => restLine(root) === `All ${all} items`, "the Greenstacks' own tools");
    click(buttonNamed(restOf(root), "Greenstack all"));
    await until(() => gga.GreenStacks.length === all, "every item greenstacked");
    click(buttonNamed(restOf(root), "Clear all"));
    await until(() => /^Clear \d+ items\?$/.test(restLine(root)), "the question");
    yes(root);
    await until(() => gga.GreenStacks.length === 0, "no greenstacks left");
});

test("search finds the Greenstacks on the Slab page", async () => {
    const { buildMenuTree, searchEntries, searchMenu } = await importRepo("src/ui/menu/menuModel.js");
    const slab = (await importRepo(SLAB)).default;
    for (const query of ["greenstack", "greenstacks"]) {
        const hit = searchMenu(searchEntries(buildMenuTree([slab])), query)[0];
        assert.equal(hit.label, "Greenstacks");
        assert.deepEqual(hit.target, { world: 5, page: "w5.slab", tab: "greenstacks" });
    }
});

// In game (SchiKrom, 2026-11-23): a rarity-0 captain's second bonus is -1, and the page called it Boat Speed.
test("Captains: a captain with one bonus shows only that one, and its second pick says None", async () => {
    const { root } = await openPane(SAILING, "Captains");
    assert.equal(gga.Captains[0][2], -1);
    assert.match(noteOf(root, "Captain 1"), /^Lv \d+Boat Speed\s*$/);
    const picked = elements(await pressNamed(root, "Captain 1"))
        .filter((node) => node.attributes.role === "radio" && attr(node, "aria-checked") === "true")
        .map(text);
    assert.deepEqual(picked, ["Boat Speed", "None"]);
});

// CodeRabbit on #227: a tabbed page's load waits for every tab's read, so a slow one can't land after the next load.
test("Gaming, Sailing, Slab: a load that fails waits for every tab's read, then says the first failure", async () => {
    let slowDone = false;
    const parts = new Map([
        ["fails", { load: () => Promise.reject(new Error("Garden read failed")) }],
        ["slow", { load: () => new Promise((resolve) => setTimeout(() => resolve((slowDone = true)), 30)) }],
        ["later", { load: () => Promise.reject(new Error("second failure")) }],
    ]);
    await assert.rejects(loadParts(parts), { message: "Garden read failed" });
    assert.ok(slowDone, "the slow read had settled");
});
