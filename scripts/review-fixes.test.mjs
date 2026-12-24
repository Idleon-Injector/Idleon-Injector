// CodeRabbit's review of the merged 3.0 work (#317, #319): a question answered after the player picked another
// character or world asks again, a value saved shows after a world switch, a verified write shows even when the read
// after it fails, a locked sushi stays locked, a Reset counts every unit it takes away, and a held Enter can't arm and
// run a dangerous button. On the fake game, through the listeners a player triggers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pathsRead, pressedRow, pressOne, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
globalThis.document.body = globalThis.document.createElement("body");
globalThis.document.body.appendChild = (child) => globalThis.document.body.append(child);
const gga = game.gga;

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
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const click = (node) => node.listeners.click({ preventDefault() {}, currentTarget: node });
const attrOf = (node, name) =>
    typeof node.attributes[name] === "function" ? node.attributes[name]() : node.attributes[name];
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );
const saveState = (row) => classes(byClass(row, "save-state")[0] ?? { attributes: {} });
const settled = (row) => /save-state--(success|error)/.test(saveState(row));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openPage(file, ready) {
    const root = (await importRepo(file)).default.component();
    await until(() => ready(root) && pageRead(root), `${file} to load`);
    return root;
}
const type = (input, value) => {
    input.value = String(value);
    input.listeners.input({ target: input });
};
const enter = (row, input) => row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
const pickOption = (root, label) =>
    click(
        [...byClass(root, "picture-row__item"), ...byClass(root, "pick-in-place__option")].find((node) =>
            text(node).includes(label)
        )
    );
// The tray's Set all: its number, then its button; and the tray's line (what it acts on, or its question).
const setAll = (root, value) => {
    type(inputs(byClass(root, "account-setall-row")[0])[0], value);
    click(button(byClass(root, "account-setall-row")[0], "Set all"));
};
const trayLine = (root) => text(byClass(root, "tabbed-list__tools-label")[0]);

test("levels: a Set all question goes once another character is picked, and changes neither", async (t) => {
    const db = gga.PlayerDATABASE.h;
    const [first, other] = gga.GetPlayersUsernames;
    const before = { live: [...gga.Lv0], other: [...db[other].h.Lv0] };
    t.after(() => {
        gga.Lv0 = before.live;
        db[other].h.Lv0 = before.other;
    });
    // Every skill above 10 on both, so the same lines would go down on either.
    gga.Lv0 = gga.Lv0.map((level, i) => (i ? 50 : level));
    db[other].h.Lv0 = db[other].h.Lv0.map((level, i) => (i ? 60 : level));
    const root = await openPage("src/ui/pages/account/player/1-levels.js", (r) => byClass(r, "press-tile").length > 3);
    const last = () => text(byClass(byClass(root, "press-tile").at(-1), "press-tile__note")[0]);
    setAll(root, 10);
    await until(() => /^Lower/.test(trayLine(root)), "Set all to ask about lowering");

    const yes = byClass(root, "tabbed-list__yes")[0];
    pickOption(root, other);
    await until(() => last() === "60", `${other}'s levels to show`);
    assert.match(trayLine(root), /^All/, "the question goes with its character");
    assert.equal(attrOf(inputs(byClass(root, "account-setall-row")[0])[0], "value"), "", "and so does its number");
    click(yes);
    await wait(300);
    assert.deepEqual(
        [...db[other].h.Lv0],
        db[other].h.Lv0.map((level, i) => (i ? 60 : level)),
        `${other} untouched`
    );
    assert.ok(
        gga.Lv0.slice(1).every((level) => level === 50),
        `${first} untouched`
    );
});

test("levels: Set all keeps a skill level at 1 or more", async (t) => {
    const before = [...gga.Lv0];
    t.after(() => (gga.Lv0 = before));
    gga.Lv0 = gga.Lv0.map((level, i) => (i ? 0 : level));
    const root = await openPage("src/ui/pages/account/player/1-levels.js", (r) => byClass(r, "press-tile").length > 3);
    // Every skill at 0: a Set all of 0 raises them to 1, the lowest a skill level goes.
    setAll(root, 0);
    await until(() => gga.Lv0.slice(2, 8).every((level) => level === 1), "the skill levels to go to 1");
});

test("task board: a task saved, then another world and back, shows what was saved", async (t) => {
    const before = [...gga.Tasks[1][0]];
    t.after(() => (gga.Tasks[1][0] = before));
    gga.Tasks[1][0][0] = 0;
    const root = await openPage("src/ui/pages/account/task-board/tasks.js", (r) => byClass(r, "press-tile").length > 3);
    const tile = () => byClass(root, "press-tile")[0];
    const shown = () => text(byClass(tile(), "press-tile__note")[0]);
    await until(() => shown() === "0 / 10", "the task to show 0");
    click(tile());
    await until(() => byClass(root, "is-task").length, "the task on the right");
    const row = byClass(root, "is-task")[0];
    type(inputs(row)[0], 2);
    enter(row, inputs(row)[0]);
    await until(() => settled(row), "the save to end");
    assert.equal(gga.Tasks[1][0][0], 2);

    pickOption(root, "World 2");
    await until(() => pageRead(root) && /World 2/.test(text(byClass(root, "is-picked")[0])), "World 2 to show");
    pickOption(root, "World 1");
    await until(() => /World 1/.test(text(byClass(root, "is-picked")[0])), "World 1 to show");
    await until(() => shown() === "2 / 10", "the saved 2 to show");
});

const CAVES = "src/ui/pages/world-7/spelunking/1-caves.js";
const isOn = (box) => Boolean(attrOf(box, "checked") ?? box.checked);
/** An object's Discovered switch, its picture pressed. */
const objectSwitch = async (root, id) => (await pressOne(root, id.replace(/_/g, " "))).switches.Discovered.box;
/** Changes the objects at once instead of the caves. */
const pickObjects = (root) => click(byClass(root, "press-choice").find((node) => text(node) === "Objects"));
const cavesShow = (r) => byClass(r, "press-tile").length > 20;
/** A cave's Biggest haul, its picture pressed. */
const haulRow = async (root) => {
    const name = String(gga.CustomLists.h.Spelunky[6][1]).replace(/_/g, " ");
    return (await pressOne(root, name)).rows["Biggest haul"];
};

test("caves: an object switched on shows discovered when the read after its save fails", async (t) => {
    const realFetch = globalThis.fetch;
    t.after(() => (globalThis.fetch = realFetch));
    const root = await openPage(CAVES, (r) => byClass(r, "press-tile").length > 20);
    const off = byClass(root, "press-tile").find((tile) => /Not Discovered$/.test(text(tile)));
    const box = await objectSwitch(root, text(byClass(off, "press-tile__name")[0]));
    let wrote = false;
    globalThis.fetch = async (url, options) => {
        const path = options?.body ? JSON.parse(options.body).path : null;
        if (String(url).endsWith("/gga/write") && path === "gga.Spelunk[6]") wrote = true;
        else if (wrote && pathsRead(url, options?.body).includes("gga.Spelunk[6]"))
            return new Response(JSON.stringify({ error: "The game didn't answer" }), { status: 500 });
        return realFetch(url, options);
    };
    const before = gga.Spelunk[6].length;
    box.listeners.change({ target: { checked: true } });
    await until(() => gga.Spelunk[6].length === before + 1, "the discovery to save");
    await wait(100);
    assert.ok(isOn(box), "the switch shows what the write read back");
});

test("royal guard: a Reset counts the units of each kind it takes away, not the shorter list", async () => {
    const { vanillaUnitsRemoved } = await importRepo("src/ui/components/views/account/royalGuardDomain.js");
    // World 1's militia upgrade (60) at 2: a reset puts back two militia (type 4).
    const royalG = [];
    royalG[2] = Object.assign(Array(70).fill(0), { 60: 2 });
    royalG[6] = [5, 5];
    assert.equal(vanillaUnitsRemoved(royalG, []), 2, "two knights reset to two militia are two removed");
    royalG[6] = [4, 4];
    assert.equal(vanillaUnitsRemoved(royalG, []), 0, "an army like the game's loses nothing");
    royalG[6] = [4, 5, 5];
    assert.equal(vanillaUnitsRemoved(royalG, []), 2);
});

test("a held Enter on a button that asks Click again can't arm it and run it", async () => {
    const { clickAgain } = await importRepo("src/ui/components/inPlace.js");
    const node = globalThis.document.createElement("button");
    let runs = 0;
    node.addEventListener("click", () => {
        if (clickAgain(node, "wipe everything.")) runs++;
    });
    // The browser: an Enter keydown clicks the button unless a listener cancels it.
    const keydown = (repeat) => {
        let cancelled = false;
        node.listeners.keydown?.({ key: "Enter", repeat, preventDefault: () => (cancelled = true) });
        if (!cancelled) node.listeners.click({});
    };
    keydown(false);
    for (let i = 0; i < 20; i++) keydown(true);
    assert.equal(runs, 0, "the repeats neither confirm nor arm it again");
    keydown(false);
    assert.equal(runs, 1, "a second press of its own runs it");
});

test("levels: a level typed that the game already moved to shows, instead of the old read", async (t) => {
    const before = [...gga.Lv0];
    t.after(() => (gga.Lv0 = before));
    gga.Lv0[2] = 10;
    const root = await openPage("src/ui/pages/account/player/1-levels.js", (r) => byClass(r, "press-tile").length > 3);
    await until(() => pressedRow(root, "Mining level"), "the skill on the right");
    const row = pressedRow(root, "Mining level");
    const field = () => inputs(row)[0];
    await until(() => String(attrOf(field(), "value")) === "10", "the level to show 10");
    gga.Lv0[2] = 12; // the game moved on
    type(field(), 12);
    enter(row, field());
    await wait(200);
    assert.equal(String(attrOf(field(), "value")), "12");
});

test("task board: a Refresh that reads new stage targets shows them on the task it keeps", async (t) => {
    const descriptions = gga.CustomLists.h.TaskDescriptions[0][0];
    const kept = [...descriptions];
    t.after(() => descriptions.splice(0, descriptions.length, ...kept));
    gga.Tasks[1][0][0] = 0;
    const root = await openPage("src/ui/pages/account/task-board/tasks.js", (r) => byClass(r, "press-tile").length > 3);
    click(byClass(root, "press-tile")[0]);
    await until(() => byClass(root, "is-task").length, "the task on the right");
    const row = byClass(root, "is-task")[0];
    const asks = () => text(byClass(row, "press-head__line")[0]);
    await until(() => / 10 /.test(asks()), "the first target");
    descriptions[5] = "20";
    click(button(root, "Refresh"));
    await until(() => / 20 /.test(asks()), "the new target after Refresh");
    assert.equal(byClass(root, "is-task")[0], row, "the right side kept its node");
});

test("caves: a biggest haul typed with decimals saves them", async (t) => {
    const kept = gga.Spelunk[2][1];
    t.after(() => (gga.Spelunk[2][1] = kept));
    const row = await haulRow(await openPage(CAVES, cavesShow));
    const [haul] = inputs(row);
    type(haul, "12.5");
    enter(row, haul);
    await until(() => settled(row), "the save to end");
    assert.equal(gga.Spelunk[2][1], 12.5);
});

test("caves: Add all pressed while a switch-off still saves discovers that object too", async (t) => {
    const kept = [...gga.Spelunk[6]];
    const realFetch = globalThis.fetch;
    t.after(() => {
        globalThis.fetch = realFetch;
        gga.Spelunk[6] = kept;
    });
    const root = await openPage(CAVES, cavesShow);
    const id = kept[0];
    const box = await objectSwitch(root, id);
    pickObjects(root);
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let held = false;
    let writes = 0;
    globalThis.fetch = async (url, options) => {
        if (String(url).endsWith("/gga/write")) {
            writes++;
            if (!held) {
                held = true;
                await gate;
            }
        }
        return realFetch(url, options);
    };
    box.listeners.change({ target: { checked: false } });
    await until(() => held, "the switch-off's write to start");
    click(button(root, "Add all"));
    release();
    await until(() => writes === 2, "the switch-off, then Add all, to write");
    await wait(100);
    assert.ok(gga.Spelunk[6].includes(id), "Add all discovered it again");
});

test("caves: an unknown object that leaves the list and comes back gets a working switch", async (t) => {
    const kept = [...gga.Spelunk[6]];
    t.after(() => (gga.Spelunk[6] = kept));
    const unknown = "Mystery_Rock";
    gga.Spelunk[6] = [...kept, unknown];
    const root = await openPage(CAVES, cavesShow);
    const shows = () => byClass(root, "press-tile").some((tile) => text(tile).includes("Mystery Rock"));
    (await objectSwitch(root, unknown)).listeners.change({ target: { checked: false } });
    await until(() => !gga.Spelunk[6].includes(unknown), "the unknown object to go");
    click(button(root, "Refresh"));
    await until(() => !shows(), "its picture to leave the page");
    const other = kept[1];
    (await objectSwitch(root, other)).listeners.change({ target: { checked: false } });
    await until(() => !gga.Spelunk[6].includes(other), "another change");
    // An undo in History puts it back; Refresh reads it.
    gga.Spelunk[6] = [...gga.Spelunk[6], unknown];
    click(button(root, "Refresh"));
    await until(shows, "the unknown object to show again");
    const again = await objectSwitch(root, unknown);
    assert.ok(isOn(again), "its switch shows it discovered");
    again.listeners.change({ target: { checked: false } });
    await until(() => !gga.Spelunk[6].includes(unknown), "it to work again");
});

// CodeRabbit on #322: − and + on a decimal field keep its decimals.
test("caves: + and − on a biggest haul with decimals keep them", async (t) => {
    const kept = gga.Spelunk[2][1];
    t.after(() => (gga.Spelunk[2][1] = kept));
    gga.Spelunk[2][1] = 12.5;
    const row = await haulRow(await openPage(CAVES, cavesShow));
    const [haul] = inputs(row);
    await until(() => Number(haul.value) === 12.5, "the haul to show 12.5");
    click(elements(row).find((node) => node.attributes["aria-label"] === "Raise"));
    await until(() => Number(haul.value) === 13.5, "+ to give 13.5");
});

test("caves: with every object discovered Add all has nothing to do, and it is there again once one is off", async (t) => {
    const kept = [...gga.Spelunk[6]];
    t.after(() => (gga.Spelunk[6] = kept));
    gga.Spelunk[6] = gga.CustomLists.h.SpelunkRocks.flatMap((cave) => cave.slice(0, -1).map((object) => object[0]));
    const root = await openPage(CAVES, cavesShow);
    pickObjects(root);
    await until(() => button(root, "Add all") && attrOf(button(root, "Add all"), "disabled"), "nothing to add");
    const id = gga.Spelunk[6][0];
    (await objectSwitch(root, id)).listeners.change({ target: { checked: false } });
    await until(() => !attrOf(button(root, "Add all"), "disabled"), "Add all once one is off");
    click(button(root, "Add all"));
    await until(() => gga.Spelunk[6].includes(id), "Add all to discover it again");
});
