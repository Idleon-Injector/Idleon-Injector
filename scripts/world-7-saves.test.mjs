// World 7 page saves on the fake game: a save writes only what the player changed and keeps what the game did
// since the page read; a read that crosses a save doesn't bring back the old value; a failed save shows what
// the game holds.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressOne, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
const { requests } = await loadUi(router);
// The caves page keeps its scroll place on the next frame.
globalThis.requestAnimationFrame = () => {};
// Sushi Tools polls the game's status while it is open; that timer may not keep the test alive.
const setIntervalReal = globalThis.setInterval;
globalThis.setInterval = (...args) => setIntervalReal(...args).unref();
const { Research, Spelunk, Menagerie } = game.gga;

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
const inputs = (row) => elements(row).filter((node) => node.nodeName === "input");
const tilesOf = (root) => byClass(root, "press-tile");
const nameOfTile = (tile) => text(byClass(tile, "press-tile__name")[0]);
const isBare = (tile) => classes(tile).includes("is-bare");
const buttonNamed = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const writesSince = (start) => requests.slice(start).filter((entry) => entry.includes("/write"));

async function openPage(file, ready) {
    const root = (await importRepo(file)).default.component();
    await until(() => ready(root), `${file} to load`);
    return root;
}

// What the player does, as the browser reports it: blur on the field, then focusout bubbling to the row.
const fire = (node, kind, event) =>
    (node.handlers[kind] ?? []).filter((handler) => typeof handler === "function").forEach((handler) => handler(event));
const focus = (input) => fire(input, "focus", { target: input });
const type = (input, value) => {
    input.value = String(value);
    input.listeners.input({ target: input });
};
const press = (row, input, key) => row.listeners.keydown({ key, target: input, preventDefault() {} });
const leave = (row, input, to = null) => {
    fire(input, "blur", { target: input, relatedTarget: to });
    fire(row, "focusout", { target: input, currentTarget: row, relatedTarget: to });
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const stateOf = (row) => /save-state--(\w+)/.exec(classes(byClass(row, "save-state")[0] ?? { attributes: {} }))?.[1];
const settled = (row) => until(() => ["success", "error"].includes(stateOf(row)), "the save to finish");
// Hold requests whose URL has `part` until released.
const hold = (part) => {
    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    globalThis.fetch = async (url, options) => {
        if (String(url).includes(part)) await gate;
        return realFetch(url, options);
    };
    return () => {
        globalThis.fetch = realFetch;
        release();
    };
};
const OBSERVATIONS = "src/ui/pages/world-7/research/observations.js";
const openObservation = async (i) => {
    const root = await openPage(OBSERVATIONS, (node) => tilesOf(node).length > 3);
    return pressOne(root, nameOfTile(tilesOf(root)[i]));
};

test("Observations: leaving Insight Lv or Insight EXP saves what was typed", async () => {
    const { rows } = await openObservation(1);
    const [level, exp] = rows.map((row) => inputs(row)[0]);
    focus(level);
    type(level, 42);
    leave(rows[0], level);
    await settled(rows[0]);
    assert.equal(Research[4][1], 42);

    focus(exp);
    type(exp, 777);
    leave(rows[1], exp, level);
    focus(level);
    leave(rows[0], level);
    await until(() => Research[3][1] === 777, "the EXP to save");
    assert.equal(exp.value, "777");
});

test("Observations: saving Insight Lv keeps the Insight EXP the game gained since the page read", async () => {
    const {
        rows: [row],
    } = await openObservation(2);
    const [level] = inputs(row);
    Research[3][2] = 99999;
    const start = requests.length;
    focus(level);
    type(level, 3);
    press(row, level, "Enter");
    await settled(row);
    assert.equal(stateOf(row), "success");
    assert.equal(Research[4][2], 3);
    assert.equal(Research[3][2], 99999, "the EXP the game gained stays");
    assert.equal(writesSince(start).length, 1, "only Insight Lv is written");
});

test("Research Grid: Refresh while a level saves keeps the typed level, and leaving again writes nothing", async () => {
    const root = await openPage("src/ui/pages/world-7/research/grid.js", (node) => tilesOf(node).length > 3);
    const name = nameOfTile(tilesOf(root)[3]);
    const {
        rows: [row],
    } = await pressOne(root, name);
    const index = game.gga.CustomLists.h.ResGridSquares.findIndex(
        (square) => String(square[0]).replace(/_/g, " ") === name
    );
    const max = Number(game.gga.CustomLists.h.ResGridSquares[index][1]);
    const next = Research[0][index] === max ? 0 : max;
    const [field] = inputs(row);

    focus(field);
    type(field, next);
    const release = hold("/write");
    leave(row, field);
    // Refresh reads the game while the save's write waits.
    await buttonNamed(root, "Refresh").listeners.click({ preventDefault() {} });
    release();
    await settled(row);
    assert.equal(Research[0][index], next);
    assert.equal(field.attributes.value, String(next), "the field keeps the saved level");

    const start = requests.length;
    focus(field);
    leave(row, field);
    await tick();
    assert.deepEqual(writesSince(start), [], "leaving the untouched field writes nothing");
    assert.equal(Research[0][index], next);
});

test("Sushi Tools: Refresh during a settings save keeps the typed setting, and the next save doesn't undo it", async () => {
    const status = { enabled: false, maxPurchaseTier: 70, maxTier: 70, working: [], reserved: [], message: "Idle" };
    router.post("/api/toggle", async (req, res) => res.json({ ok: true, message: JSON.stringify(status) }));
    const root = (await importRepo("src/ui/pages/automation/sushi-station/sushi-station.js")).default.component();
    root.offsetParent = null; // off screen: no status polling
    const field = (title) => elements(root).find((node) => node.attributes["aria-label"] === title);
    const buys = () =>
        byClass(root, "press-tile").find((node) => text(byClass(node, "press-tile__name")[0]) === "Buys");
    await until(buys, "the page to load");
    buys().listeners.click({ detail: 1 });
    await until(() => field("Purchase tier")?.attributes.disabled === false, "the settings to load");
    const tier = field("Purchase tier");
    let section = tier;
    while (!section.listeners.focusout) section = section.parentNode;
    const { fetchConfig } = await importRepo("src/ui/services/api.js");
    const savedTier = async () => (await fetchConfig()).cheatConfig.w7.sushitools.tier;
    const next = (await savedTier()) === 3 ? 4 : 3;

    const start = requests.length;
    type(tier, next);
    const picture = new RegExp(`game/pictures\\?kind=sushi&names=${next - 1}\\b`);
    await until(() => requests.slice(start).some((entry) => picture.test(entry)), "its tile to ask for the new sushi");
    const release = hold("/config/save");
    leave(section, tier);
    await tick(); // the click is an event of its own
    await buttonNamed(root, "Refresh").listeners.click({ preventDefault() {} });
    release();
    // Each setting says its own save on its row.
    const saidOn = (input) => {
        let row = input;
        while (!byClass(row, "save-state__label").length) row = row.parentNode;
        return text(byClass(row, "save-state__label")[0]);
    };
    await until(() => saidOn(tier) === "saved", "the settings to save");
    assert.equal(await savedTier(), next);
    assert.equal(tier.attributes.value, String(next), "the field keeps the saved setting");

    const chain = field("Auto Play: Extended East Wind chain");
    const flipOf = (box) => text(byClass(box.parentNode, "account-write-feedback")[0]);
    const releaseToggle = hold("/config/save");
    chain.listeners.change({ target: { checked: !chain.attributes.checked } });
    await until(() => /Saving/.test(flipOf(chain)), "the toggle to save");
    releaseToggle();
    await until(() => /Saved/.test(flipOf(chain)), "the toggle save to finish");
    assert.equal(await savedTier(), next, "the toggle's save keeps the tier");
});

const MENAGERIE = "src/ui/pages/world-7/menagerie/menagerie.js";
const menagerieRead = (node) => tilesOf(node).length > 60;
const openTab = (page, label) =>
    elements(page)
        .find((node) => node.attributes.role === "tab" && text(node) === label)
        .listeners.click();

test("Menagerie: fields stay usable while a save runs, a second Enter saves too, and each offers its Undo", async () => {
    const root = await openPage(MENAGERIE, menagerieRead);
    const {
        rows: [rank],
    } = await pressOne(root, "Shell Rank");
    const [rankField] = inputs(rank);
    const {
        rows: [exp],
    } = await pressOne(root, "Unspent Shell EXP");
    const [expField] = inputs(exp);
    focus(rankField);
    type(rankField, 77);
    const release = hold("/write");
    press(rank, rankField, "Enter");
    await tick();
    assert.ok(!rankField.attributes.disabled, "the field the player saved stays usable");
    assert.ok(!expField.attributes.disabled, "the other fields stay usable");
    focus(expField);
    type(expField, 1234);
    press(exp, expField, "Enter");
    release();
    await settled(rank);
    await settled(exp);
    assert.equal(stateOf(rank), "success");
    assert.equal(stateOf(exp), "success");
    assert.equal(Menagerie[0][2], 77);
    assert.equal(Menagerie[0][1], 1234);
    const undoShown = (row) => byClass(row, "save-state__undo")[0]?.attributes.hidden === false;
    await until(() => undoShown(rank) && undoShown(exp), "an Undo beside each");
});

const openUnlocks = async () => {
    const root = await openPage(MENAGERIE, menagerieRead);
    openTab(root, "Unlocks");
    const first = nameOfTile(tilesOf(byClass(root, "press-grid").find((grid) => tilesOf(grid).length === 25))[0]);
    const { tile, switches } = await pressOne(root, first);
    return { root, tile, box: switches.Unlocked.box };
};

test("Menagerie: an unlock switched off while Unlock all saves ends off, and the count says so", async () => {
    for (let i = 0; i < 25; i++) Menagerie[2][i] = i === 0 ? 1 : 0;
    const { root, box, tile } = await openUnlocks();
    const release = hold("/write");
    try {
        buttonNamed(root, "Unlock all").listeners.click({ preventDefault() {} });
        await tick();
        box.listeners.change({ target: { checked: false } });
    } finally {
        release();
    }
    await until(() => Menagerie[2].filter((held) => held === 1).length === 24, "both to land");
    await until(() => isBare(tile), "its picture to show it off");
    assert.equal(Menagerie[2][0], 0);
    assert.match(text(byClass(root, "press-side__one")[0]), /24 unlocked/);
});

test("Menagerie: Undo all after Unlock all shows every unlock as the game holds it again", async () => {
    for (let i = 0; i < 25; i++) Menagerie[2][i] = 0;
    const { root, tile } = await openUnlocks();
    const { lastBulkAction } = await importRepo("src/ui/services/changeLog.js");
    const { undoAction } = await importRepo("src/ui/components/views/account/undo.js");
    lastBulkAction.val = null;
    buttonNamed(root, "Unlock all").listeners.click({ preventDefault() {} });
    await until(() => !isBare(tile) && lastBulkAction.val, "Unlock all to save");
    assert.ok(Menagerie[2].every((held) => held === 1));
    await undoAction(lastBulkAction.val.action.id);
    await until(() => isBare(tile), "the page to read the undo");
    assert.equal(Menagerie[2][3], 0);
});

// The game's mission list (cList, not the save): v145 has 34, and the next update may add more.
const missionList = game.gga.CustomLists.h.Research[52];
const missionTiles = (root) =>
    tilesOf(root).filter((tile) => /^Done /.test(text(byClass(tile, "press-tile__note")[0])));

test("Menagerie: all 34 missions show, and the 34th saves to its own slot", async () => {
    assert.equal(missionList.length, 34);
    const root = await openPage(MENAGERIE, menagerieRead);
    openTab(root, "Missions");
    const tiles = missionTiles(root);
    assert.equal(tiles.length, 34);
    const {
        one,
        rows: [last],
    } = await pressOne(root, nameOfTile(tiles[33]));
    await until(() => /Claim 340 Celestial Skulls from the Rift/.test(text(one)), "the mission with its goal");
    assert.match(text(one), /Now at 99/);
    const [field] = inputs(last);
    focus(field);
    type(field, 7);
    press(last, field, "Enter");
    await settled(last);
    assert.equal(stateOf(last), "success");
    assert.equal(Menagerie[1][33], 7);
});

test("Menagerie: a mission the game adds later shows without a page change", async () => {
    const root = await openPage(MENAGERIE, menagerieRead);
    openTab(root, "Missions");
    missionList.push("Find_{_new_things");
    try {
        await buttonNamed(root, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => missionTiles(root).length === 35, "the 35th mission to show");
        const { one } = await pressOne(root, nameOfTile(missionTiles(root)[34]));
        await until(() => /Find 350 new things/.test(text(one)), "its own words");
    } finally {
        missionList.pop();
    }
});

test("Menagerie: a save without a slot for every mission refuses to load, so no row writes elsewhere", async () => {
    const root = await openPage(MENAGERIE, menagerieRead);
    const slots = Menagerie[1].splice(30);
    try {
        await buttonNamed(root, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => /isn't what the injector knows/.test(text(root)), "the page to refuse");
    } finally {
        Menagerie[1].push(...slots);
    }
});

test("Menagerie: a save without a slot for every unlock refuses to load too", async () => {
    const root = await openPage(MENAGERIE, menagerieRead);
    const slots = Menagerie[2].splice(20);
    try {
        await buttonNamed(root, "Refresh").listeners.click({ preventDefault() {} });
        await until(() => /isn't what the injector knows/.test(text(root)), "the page to refuse");
    } finally {
        Menagerie[2].push(...slots);
    }
});

test("Menagerie: an unlock list the game moved or emptied refuses to load, not an empty tab", async () => {
    const lists = game.gga.CustomLists.h.Research;
    const unlockList = lists[56];
    lists[56] = [];
    try {
        const root = await openPage(MENAGERIE, (node) => /isn't what the injector knows/.test(text(node)));
        assert.match(text(root), /isn't what the injector knows/);
    } finally {
        lists[56] = unlockList;
    }
});

// Caves: every object is a picture, clear once discovered, with its switch on the right. A flip is a click: the change
// log hears it first.
const CAVES = "src/ui/pages/world-7/spelunking/1-caves.js";
const { startChangeLog } = await importRepo("src/ui/services/changeLog.js");
const { default: appStore } = await importRepo("src/ui/state/store.js");
const clicks = globalThis.document.createElement("div");
startChangeLog(appStore.app, clicks);
const cavesRead = (node) => tilesOf(node).length > 20;
const objectTiles = (root) =>
    tilesOf(root).filter((tile) => /^(Not found|Discovered)$/.test(text(byClass(tile, "press-tile__note")[0])));
const flip = ({ box }, on) => {
    clicks.listeners.pointerdown({ target: box });
    return box.listeners.change({ target: { checked: on } });
};
const objectOf = async (root, id) => (await pressOne(root, id.replace(/_/g, " "))).switches.Discovered;

test("Spelunking Caves: switching an object off takes it off the game's list at once", async () => {
    const root = await openPage(CAVES, cavesRead);
    const read = [...Spelunk[6]];
    await flip(await objectOf(root, read[0]), false);
    await until(() => Spelunk[6].length === read.length - 1, "the object to come off");
    assert.equal(Spelunk[6].includes(read[0]), false);
    assert.deepEqual([...Spelunk[6]], read.slice(1), "the others stay");
    Spelunk[6] = read;
});

test("Spelunking Caves: discovering and taking off keep objects the game destroyed since the page read", async () => {
    const root = await openPage(CAVES, cavesRead);
    const read = [...Spelunk[6]];
    const off = await objectOf(root, nameOfTile(objectTiles(root).find(isBare)));
    Spelunk[6].push("Rock_5_1");
    await flip(off, true);
    await until(() => Spelunk[6].length === read.length + 2, "the object to be added");
    assert.ok(Spelunk[6].includes("Rock_5_1"), "the switch keeps the game's new object");

    Spelunk[6].push("Rock_6_2");
    const first = Spelunk[6][0];
    await flip(await objectOf(root, first), false);
    await until(() => !Spelunk[6].includes(first), "the first object to come off");
    assert.ok(Spelunk[6].includes("Rock_6_2"), "taking one off keeps the game's new object");
    Spelunk[6] = read;
});

test("Spelunking Caves: a refused switch goes back and says why", async () => {
    const root = await openPage(CAVES, cavesRead);
    const before = [...Spelunk[6]];
    const object = await objectOf(root, before[0]);
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        if (!String(url).includes("/write")) return realFetch(url, options);
        Spelunk[6].push("Rock_7_3"); // the game destroyed another object meanwhile
        return new Response(JSON.stringify({ error: "the game refused" }), {
            status: 500,
            headers: { "content-type": "application/json" },
        });
    };
    const realError = console.error;
    console.error = () => {};
    try {
        await flip(object, false);
        await until(() => /./.test(object.note()), "the refusal to show");
    } finally {
        globalThis.fetch = realFetch;
        console.error = realError;
    }
    assert.ok(object.box.attributes.checked, "it shows as the game has it");
    assert.ok(Spelunk[6].includes(before[0]), "the object is still on the game's list");
    Spelunk[6] = before;
});

test("Spelunking Caves: a switch the game no longer needs writes nothing", async () => {
    const root = await openPage(CAVES, cavesRead);
    const before = [...Spelunk[6]];
    const start = requests.length;
    const on = await objectOf(root, before[0]);
    Spelunk[6] = before.slice(1); // the game no longer lists it
    await flip(on, false);
    const id = nameOfTile(objectTiles(root).filter(isBare).at(-1)).replace(/ /g, "_");
    const off = await objectOf(root, id);
    Spelunk[6] = [...Spelunk[6], id]; // the game destroyed it meanwhile
    await flip(off, true);
    assert.deepEqual(writesSince(start), [], "nothing was written");
    Spelunk[6] = before;
});

test("Spelunking Caves: Add all discovers every object left in one write, and keeps the game's", async () => {
    const root = await openPage(CAVES, cavesRead);
    const before = [...Spelunk[6]];
    const start = requests.length;
    const objects = byClass(root, "press-choice").find((node) => text(node) === "Objects");
    objects.listeners.click({ preventDefault() {}, currentTarget: objects });
    await tick();
    await buttonNamed(root, "Add all").listeners.click({ preventDefault() {} });
    await until(
        () => objectTiles(root).length > 3 && !objectTiles(root).some(isBare),
        "every object to show discovered"
    );
    assert.deepEqual([...Spelunk[6]].slice(0, before.length), before, "the game's own stay first");
    assert.equal(writesSince(start).length, 1, "one write");
    Spelunk[6] = before;
});
