// World 2 pages (sweep 2026-11-20, on the shared panels 2026-11-22): a Set all that lowers asks in the tray and an
// empty one writes nothing; values that share one string save one at a time; a save made while another runs keeps its
// value, on screen and in the game.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressedRow, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

// The tooltip that says "Click again to …" places itself on the next frame.
globalThis.requestAnimationFrame = () => {};
const { router, game } = await createFakeApi();
const { requests } = await loadUi(router);
// A question or refusal is read out from a live region on the page.
globalThis.document.body = globalThis.document.createElement("body");
globalThis.document.body.appendChild = (child) => globalThis.document.body.append(child);

const ola = game.gga.OptionsListAccount;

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
const inputs = (root) => elements(root).filter((node) => node.nodeName === "input");
const buttonNamed = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const writes = () => requests.filter((entry) => /write/.test(entry)).length;
// The tray's question and its answer: a tool that takes away asks there, and its change runs on the answer.
const trayLabel = (root) => text(byClass(root, "tabbed-list__tools-label")[0]);
const asks = (root) => /^(Lower|Lock|Reset|Unprisma) /.test(trayLabel(root));
const yes = (root) => click(byClass(root, "tabbed-list__yes")[0]);
// An attribute as the page shows it now (VanJS binds a function for one that changes).
const attr = (node, name) =>
    typeof node.attributes[name] === "function" ? node.attributes[name]() : node.attributes[name];
const openTab = (root, label) =>
    elements(root)
        .find((node) => node.attributes.role === "tab" && text(node).trim().startsWith(label))
        .listeners.click({});

const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) => classes(node).includes("is-hidden-until-ready"));
// Every page the tests opened. They share one place, so a save that fails makes each of them read the game again.
const openings = [];
const openPage = async (file, ready) => {
    const root = (await importRepo(file)).default.component();
    await until(() => pageRead(root) && ready(root), `${file} to load`);
    openings.push(root);
    return root;
};
// The right side once a picture is pressed (waited for), and one of its fields or switches by its word.
const pressed = async (root, name) => {
    await until(() => pressedRow(root, name), `${name} pressed`);
    return pressedRow(root, name);
};
const wordOf = (row) => text(byClass(row, "press-field__word")[0] ?? byClass(row, "press-switch__word")[0]).trim();
const fieldOf = (line, label) => byClass(line, "account-row").find((row) => wordOf(row) === label);
const switchIn = (line, label = "Unlocked") =>
    inputs(fieldOf(line, label)).find((node) => node.attributes.role === "switch");
const tileOf = (root, name) =>
    byClass(root, "press-tile").find(
        (tile) => text(byClass(tile, "press-tile__name")[0]).replace(/\s/g, " ").trim() === name
    );
const noteOf = (root, name) => text(byClass(tileOf(root, name), "press-tile__note")[0]).trim();
const stateOf = (row) => /save-state--(\w+)/.exec(classes(byClass(row, "save-state")[0] ?? { attributes: {} }))?.[1];
const shown = (input) => String(input.attributes.value ?? input.value).replaceAll(",", "");
// The cap the field shows, as the eye reads it ("/ 4"); "" when the field has none.
const capOf = (row) => {
    const cap = byClass(row, "number-input__cap")[0];
    return cap && !cap.attributes.hidden ? text(cap.childNodes[0]) : "";
};

const click = (button) => button.listeners.click({ preventDefault() {}, currentTarget: button, target: button });
const typeInto = (input, value) => {
    input.value = String(value);
    input.listeners.input({ target: input });
};
// Type a value into a row's field and press Enter.
const enter = (row, value) => {
    const [input] = inputs(row);
    input.listeners.focus?.({ target: input });
    typeInto(input, value);
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    return input;
};
const leave = (row, input) => {
    input.listeners.blur?.({ target: input, relatedTarget: null });
    row.listeners.focusout({ target: input, currentTarget: row, relatedTarget: null });
};
// The player flips a switch: the browser has already moved the box, then reports the change.
const flip = (box, on) => box.listeners.change({ target: { checked: on } });

// Hold the game's writes (whose URL has `match`) until released, to act while a save runs.
const holdWrites = (match = "/write") => {
    const realFetch = globalThis.fetch;
    let release;
    let held = 0;
    const gate = new Promise((resolve) => (release = resolve));
    globalThis.fetch = async (url, options) => {
        if (String(url).includes(match)) {
            held++;
            await gate;
        }
        return realFetch(url, options);
    };
    return {
        held: () => held,
        release: () => {
            globalThis.fetch = realFetch;
            release();
        },
    };
};

// A Set all field and the button beside it.
const setAllOf = (root) => {
    const row = byClass(root, "account-setall-row")[0];
    const button = buttonNamed(row, "Set all");
    row.querySelector = () => button; // the fake DOM has no selectors; the page asks for its button
    return {
        field: byClass(row, "number-input-wrapper")[0],
        input: inputs(row)[0],
        button,
    };
};
const notBusy = (button) => !button.attributes.disabled;

const SIGILS_PAGE = "src/ui/pages/world-2/alchemy/4-sigils.js";
const tierButtons = (from) => byClass(from, "press-choice");
const tierNamed = (from, label) =>
    tierButtons(from).find((node) => text(byClass(node, "press-choice__name")[0]).trim() === label);

test("sigils: a tier for all asks before it lowers any sigil, and raising runs on one press", async () => {
    const tiers = game.gga.CauldronP2W[4];
    for (let i = 0; i < 24; i++) tiers[2 * i + 1] = 3;
    const root = await openPage(SIGILS_PAGE, (root) => byClass(root, "press-tile").length === 24);
    const all = (tier) => Array.from({ length: 24 }, (_, i) => tiers[2 * i + 1]).every((value) => value === tier);
    const tray = byClass(root, "press-values--all")[0];

    const before = writes();
    await click(buttonNamed(tray, "Locked"));
    assert.equal(trayLabel(root), "Lock 24 sigils?", "locking asks");
    assert.equal(writes(), before, "nothing was written");
    assert.ok(all(3));
    await yes(root);
    await until(() => all(-1) && notBusy(buttonNamed(tray, "Unlocked")), "the answer to lock them");

    await click(buttonNamed(tray, "Eclectic"));
    assert.ok(!asks(root), "raising didn't ask");
    await until(() => all(4), "the raise to land");
});

// Weekly Bosses: a skin pressed, and the face of the first character on its right side.
const WEEKLY = "src/ui/pages/world-2/weekly-bosses/weekly-bosses.js";
const openWeekly = () => openPage(WEEKLY, (root) => byClass(root, "press-tile").length > 4);
const skinNames = (root) =>
    byClass(root, "press-tile")
        .map((tile) => text(byClass(tile, "press-tile__name")[0]).trim())
        .filter((name) => !["Trophies", "Default"].includes(name));
const faceOn = async (root, skin) => {
    const line = await pressed(root, skin);
    return byClass(line, "press-choice").find((node) => String(node.attributes["data-id"]) === "1");
};
/** Every skin unlocked and the first character's worn skin 2, put back after `act(root, weekly, names)`. */
const withSkins = async (act) => {
    const weekly = game.gga.WeeklyBoss.h;
    const before = { ...weekly };
    const trophies = ola[188];
    const keys = Object.keys(weekly).filter((name) => name.startsWith("UI_"));
    keys.forEach((key) => (weekly[key] = 1));
    weekly.set0 = 2;
    const realFetch = globalThis.fetch;
    try {
        const root = await openWeekly();
        await act({ root, weekly, names: skinNames(root), keys });
    } finally {
        globalThis.fetch = realFetch;
        Object.assign(weekly, before);
        ola[188] = trophies;
    }
};

test("weekly bosses: a skin put on while the last one saves is the one saved, and a second press takes it off", () =>
    withSkins(async ({ root, weekly, names }) => {
        const [first, , third] = names;
        const hold = holdWrites();
        try {
            click(await faceOn(root, first));
            await until(() => hold.held() > 0, "the first skin's save to reach the game");
            click(await faceOn(root, third));
        } finally {
            hold.release();
        }
        await until(() => Number(weekly.set0) === 3, "the newer skin to save");
        const face = await faceOn(root, third);
        await until(() => attr(face, "aria-pressed") === "true", "the face to light up");
        assert.equal(noteOf(root, third), "1 wears it");
        click(face);
        await until(() => Number(weekly.set0) === 0, "the game's own bar back");
        await until(() => attr(face, "aria-pressed") === "false", "the face to go out");
    }));

test("weekly bosses: taking a skin off leaves the one the game put on meanwhile", () =>
    withSkins(async ({ root, weekly, names }) => {
        const face = await faceOn(root, names[1]);
        assert.equal(attr(face, "aria-pressed"), "true", "it wears the second skin");
        weekly.set0 = 3;
        const before = writes();
        click(face);
        await until(() => attr(face, "aria-pressed") === "false", "the page to show what the game holds");
        assert.equal(weekly.set0, 3);
        assert.equal(writes(), before, "nothing was written");
    }));

test("weekly bosses: a skin waiting its turn survives a reload after an undo elsewhere", () =>
    withSkins(async ({ root, weekly, names }) => {
        const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
        const hold = holdWrites();
        try {
            enter(fieldOf(await pressed(root, "Trophies"), "Amount"), Number(ola[188]) + 5);
            await until(() => hold.held() > 0, "the trophies save to reach the game");
            click(await faceOn(root, names[0]));
            reloadPlace.val = { view: "", page: "" }; // an Undo elsewhere changed what this page shows
            await new Promise((resolve) => setTimeout(resolve, 50));
        } finally {
            hold.release();
        }
        await until(() => Number(weekly.set0) === 1, "the waiting skin to save");
    }));

test("weekly bosses: a face follows the game when it changed the skin as it saved", () =>
    withSkins(async ({ root, weekly, names }) => {
        const realFetch = globalThis.fetch;
        let wrote = false;
        globalThis.fetch = async (url, options) => {
            const response = await realFetch(url, options);
            if (String(url).includes("/write") && !wrote) {
                wrote = true;
                weekly.set0 = 2; // the game put the old skin back right after the save landed
            }
            return response;
        };
        const face = await faceOn(root, names[0]);
        click(face);
        await until(() => wrote, "the skin to save");
        await until(() => noteOf(root, names[1]) === "1 wears it", "the skin the game holds");
        assert.equal(attr(face, "aria-pressed"), "false");
    }));

test("weekly bosses: a locked skin can't be put on, also when the game locked it since", () =>
    withSkins(async ({ root, weekly, names, keys }) => {
        const face = await faceOn(root, names[0]);
        weekly[keys[0]] = 0;
        click(face);
        await until(() => attr(face, "disabled") === true, "the face to be off");
        assert.equal(weekly.set0, 2);
        assert.ok(text(await pressed(root, names[0])).includes("Unlock it first."), "it says why");
    }));

test("weekly bosses: a skin unlocked while the trophies save is kept", () =>
    withSkins(async ({ root, weekly, names, keys }) => {
        weekly[keys[0]] = 0;
        const trophies = Number(ola[188]);
        await click(buttonNamed(root, "Refresh"));
        const box = switchIn(await pressed(root, names[0]));
        await until(
            () => !box.attributes.checked && notBusy(buttonNamed(root, "Refresh")),
            "the switch to show locked"
        );
        const hold = holdWrites();
        enter(fieldOf(await pressed(root, "Trophies"), "Amount"), trophies + 50);
        await until(() => hold.held() > 0, "the trophies save to reach the game");
        const flipped = flip(box, true);
        hold.release();
        await flipped;
        assert.equal(Number(weekly[keys[0]]), 1, "the flip was saved");
        assert.equal(Number(ola[188]), trophies + 50, "the trophies were saved too");
    }));

test("weekly bosses: Lock all asks in the tray, and locks only on the answer", () =>
    withSkins(async ({ root, weekly, keys }) => {
        const lockAll = buttonNamed(root, "Lock all");
        await until(() => notBusy(lockAll), "Lock all to be ready");
        const before = writes();
        click(lockAll);
        await until(() => asks(root), "the question");
        assert.equal(trayLabel(root), `Lock ${keys.length} skins?`);
        assert.equal(writes(), before, "nothing was written");
        await yes(root);
        await until(() => keys.every((key) => Number(weekly[key]) === 0), "the answer to lock them");
    }));

const ISLANDS_PAGE = "src/ui/pages/world-2/islands/islands.js";
const openIslands = () => openPage(ISLANDS_PAGE, (root) => tileOf(root, "AFK hours"));

test("islands: two islands unlocked close together both stay unlocked (they share one string)", async () => {
    ola[169] = "";
    const root = await openIslands();
    const [trash, rando] = [
        switchIn(await pressed(root, "Trash Island")),
        switchIn(await pressed(root, "Rando Island")),
    ];
    const hold = holdWrites();
    const saves = [flip(trash, true)];
    await until(() => hold.held() > 0, "the first save to reach the game");
    saves.push(flip(rando, true));
    hold.release();
    await Promise.all(saves);
    assert.equal(ola[169], "a_", "the game holds both");
    await until(() => !noteOf(root, "Trash Island") && !noteOf(root, "Rando Island"), "both to show unlocked");
    assert.equal(noteOf(root, "Shimmer Island"), "Locked");
    ola[169] = "";
});

test("islands: a pressed number has one field, saved to its own place, and an island not unlocked dims its numbers", async () => {
    ola[169] = "a";
    const was = ola[161];
    const root = await openIslands();
    const row = fieldOf(await pressed(root, "Garbage"), "Amount");
    assert.equal(byClass(root, "press-field").length, 1);
    enter(row, 4321);
    await until(() => stateOf(row) === "success", "the save");
    assert.equal(ola[161], 4321);
    assert.equal(noteOf(root, "Garbage"), "4,321");
    assert.ok(attr(tileOf(root, "Garbage"), "class").includes("is-bare"), "Trash Island is locked");
    assert.ok(!attr(tileOf(root, "Loot %"), "class").includes("is-bare"), "Rando Island isn't");
    ola[161] = was;
    ola[169] = "";
});

test("islands: Set all asks before it lowers an upgrade, and an empty field writes nothing", async () => {
    const upgrades = [163, 164, 166, 167, 174, 175, 176, 177, 178, 179, 180];
    const saved = upgrades.map((index) => ola[index]);
    upgrades.forEach((index) => (ola[index] = 500));
    try {
        const root = await openIslands();
        const { input, field, button } = setAllOf(root);
        await until(() => notBusy(button), "Set all to be ready");
        const before = writes();
        typeInto(input, "");
        await click(button);
        assert.equal(writes(), before, "an empty field wrote nothing");
        assert.notEqual(field.attributes["data-refused"], undefined, "the field says it needs a number");

        typeInto(input, "200");
        await click(button);
        assert.equal(trayLabel(root), "Lower 11 upgrades to level 200?", "lowering asks");
        assert.equal(writes(), before);
        await yes(root);
        await until(() => upgrades.every((index) => ola[index] === 200), "the answer to lower them");
    } finally {
        upgrades.forEach((index, i) => (ola[index] = saved[i]));
    }
});

const BUBBLES = "src/ui/pages/world-2/alchemy/1-bubbles.js";
const openBubbles = () => openPage(BUBBLES, (root) => byClass(root, "press-tile").length > 4);
// The open cauldron's pictures, by the name under each.
const orangeNames = (root) => {
    const pane = elements(root).find((node) => node.attributes["data-tab"] === "orange");
    return byClass(pane, "press-tile").map((tile) => text(byClass(tile, "press-tile__name")[0]).trim());
};

test("bubbles: two Prisma switches flipped close together both stay Prisma (they share one string)", async () => {
    ola[384] = "0";
    const root = await openBubbles();
    const [first, second] = orangeNames(root);
    const boxes = [switchIn(await pressed(root, first), "Prisma"), switchIn(await pressed(root, second), "Prisma")];
    const hold = holdWrites();
    const saves = [flip(boxes[0], true)];
    await until(() => hold.held() > 0, "the first save to reach the game");
    saves.push(flip(boxes[1], true));
    hold.release();
    await Promise.all(saves);
    assert.equal(String(ola[384]).split(",").filter(Boolean).length, 2, `the game holds both: ${ola[384]}`);
    ola[384] = "0";
});

test("bubbles: Set all with an empty field writes nothing, lowering asks first, raising runs on one press", async () => {
    const levels = game.gga.CauldronInfo[0];
    for (let i = 0; i < levels.length; i++) levels[i] = 120;
    const root = await openBubbles();
    await click(buttonNamed(root, "Refresh"));
    openTab(root, "Orange");
    const shownRows = () => orangeNames(root).length;
    const all = (level) => levels.slice(0, shownRows()).every((value) => value === level);
    const { input, field, button } = setAllOf(root);
    await until(() => noteOf(root, orangeNames(root)[0]) === "120", "the levels to show");

    const before = writes();
    typeInto(input, "");
    await click(button);
    assert.equal(writes(), before, "an empty field wrote nothing");
    assert.ok(all(120));
    assert.notEqual(field.attributes["data-refused"], undefined, "the field says it needs a number");

    typeInto(input, "5");
    await click(button);
    assert.equal(trayLabel(root), `Lower ${shownRows()} orange bubbles to level 5?`, "lowering asks");
    assert.equal(writes(), before);
    await yes(root);
    await until(() => all(5) && notBusy(button), "the answer to lower them");

    typeInto(input, "50");
    await click(button);
    assert.ok(!asks(root), "raising didn't ask");
    await until(() => all(50), "the raise to land");
});

test("bubbles: a bubble saved while its cauldron's Set all runs keeps the level it saved", async () => {
    const levels = game.gga.CauldronInfo[0];
    for (let i = 0; i < levels.length; i++) levels[i] = 10;
    levels[0] = 50000; // already at the Set all level, so Set all leaves it out
    const root = await openBubbles();
    await click(buttonNamed(root, "Refresh"));
    openTab(root, "Orange");
    const [first, other] = orangeNames(root);
    await until(() => noteOf(root, other) === "10", "the levels to show");
    const row = fieldOf(await pressed(root, first), "Level");
    const { input: setAllInput, button } = setAllOf(root);
    typeInto(setAllInput, "50000");

    const hold = holdWrites("/write-many");
    const setAll = click(button);
    await until(() => hold.held() > 0, "Set all to reach the game");
    const input = enter(row, 7);
    await until(() => stateOf(row) === "success", "the row's save");
    leave(row, input);
    hold.release();
    await setAll;
    await until(() => noteOf(root, other) === "50,000", "Set all's levels to show");
    assert.equal(levels[0], 7);
    assert.equal(shown(input), "7", "the row shows what the game holds");
});

test("bubbles: Prisma all runs on one press, and Unprisma all asks in the tray", async () => {
    ola[384] = "0";
    const root = await openBubbles();
    await click(buttonNamed(root, "Refresh"));
    openTab(root, "Orange");
    await until(() => notBusy(buttonNamed(root, "Prisma all")), "Prisma all to be ready");
    const codes = () =>
        String(ola[384])
            .split(",")
            .filter((code) => code.startsWith("_"));
    await click(buttonNamed(root, "Prisma all"));
    await until(() => codes().length > 4, "the open cauldron's bubbles to be prisma");
    assert.ok(!String(ola[384]).includes("a"), "only the open cauldron's");
    const prisma = codes().length;

    const before = writes();
    await click(buttonNamed(root, "Unprisma all"));
    assert.equal(trayLabel(root), `Unprisma ${prisma} orange bubbles?`);
    assert.equal(writes(), before, "nothing was written");
    await yes(root);
    await until(() => codes().length === 0, "the answer to take them out");
    ola[384] = "0";
});

const openVials = () =>
    openPage("src/ui/pages/world-2/alchemy/3-vials.js", (root) => byClass(root, "press-tile").length > 4);
const vialNames = (root) =>
    byClass(root, "press-tile").map((tile) => text(byClass(tile, "press-tile__name")[0]).trim());

test("vials: Set all with an empty field writes nothing, lowering asks first, raising runs on one press", async () => {
    const levels = game.gga.CauldronInfo[4];
    for (let i = 0; i < levels.length; i++) levels[i] = 13;
    const root = await openVials();
    const shownRows = vialNames(root).length;
    const all = (level) => levels.slice(0, shownRows).every((value) => value === level);
    const { input, field, button } = setAllOf(root);

    const before = writes();
    typeInto(input, "");
    await click(button);
    assert.equal(writes(), before, "an empty field wrote nothing");
    assert.notEqual(field.attributes["data-refused"], undefined, "the field says it needs a number");

    typeInto(input, "5");
    await click(button);
    assert.equal(trayLabel(root), `Lower ${shownRows} vials to level 5?`, "lowering asks");
    assert.equal(writes(), before);
    await yes(root);
    await until(() => all(5) && notBusy(button), "the answer to lower them");

    typeInto(input, "13");
    await click(button);
    assert.ok(!asks(root), "raising didn't ask");
    await until(() => all(13), "the raise to land");
});

test("vials: Set all over 13 stops at 13; no way past it, where the game has no bottle to draw", async () => {
    const levels = game.gga.CauldronInfo[4];
    const root = await openVials();
    const shownRows = vialNames(root).length;
    for (let i = 0; i < shownRows; i++) levels[i] = 5;
    await click(buttonNamed(root, "Refresh"));
    const { input, button } = setAllOf(root);
    await until(() => notBusy(button), "Set all to be ready");
    typeInto(input, "100");
    await click(button);
    assert.match(trayLabel(root), /have a max under 100\./);
    assert.ok(!buttonNamed(root, "Go past"), "Go past isn't offered");
    await click(buttonNamed(root, "Stop at max"));
    await until(() => levels.slice(0, shownRows).every((level) => level === 13), "the vials to stop at 13");
});

test("vials: a vial saved while Set all runs keeps the level it saved (Set all left it out)", async () => {
    const levels = game.gga.CauldronInfo[4];
    for (let i = 0; i < levels.length; i++) levels[i] = 2;
    levels[0] = 13;
    const root = await openVials();
    const [first, other] = vialNames(root);
    const row = await pressed(root, first);
    const { input: setAllInput, button } = setAllOf(root);
    typeInto(setAllInput, "13");

    const hold = holdWrites("/write-many");
    let setAll;
    let input;
    try {
        setAll = click(button);
        await until(() => hold.held() > 0, "Set all to reach the game");
        input = enter(row, 4);
        await until(() => stateOf(row) === "success", "the row's save");
        leave(row, input);
    } finally {
        hold.release();
    }
    await setAll;
    await until(() => noteOf(root, other).startsWith("13"), "Set all's levels to show");
    assert.equal(levels[0], 4);
    assert.equal(shown(input), "4", "the row shows what the game holds");
});

const openCauldrons = () =>
    openPage("src/ui/pages/world-2/alchemy/2-cauldrons.js", (root) => tileOf(root, "Water Droplets"));

test("pay 2 win: a draconic count past 4 is refused, and a count past 4 in the game shows as it is", async () => {
    ola[123] = 2;
    const root = await openCauldrons();
    const row = fieldOf(await pressed(root, "Draconic cauldrons"), "Cauldrons");
    const input = enter(row, 9);
    await until(() => stateOf(row) === "error", "the save to be refused");
    assert.equal(ola[123], 2, "nothing was written");
    assert.ok(text(row).includes("max 4"), "the row says why");

    leave(row, input);
    ola[123] = 9;
    await click(buttonNamed(root, "Refresh"));
    await until(() => shown(input) === "9" && capOf(row) === "/ 4", "the row to show what the game holds");
    ola[123] = 2;
});

test("pay 2 win: Raise on a count past 4 leaves it, and Lower takes one off and saves it", async () => {
    ola[123] = 9;
    const root = await openCauldrons();
    const row = fieldOf(await pressed(root, "Draconic cauldrons"), "Cauldrons");
    const [input] = inputs(row);
    const stepper = (label) =>
        elements(row).find((node) => node.nodeName === "button" && node.attributes["aria-label"] === label);
    const before = writes();
    input.listeners.focus?.({ target: input });
    // Raise then Lower: 9 stays 9, then steps to 8 (a Raise that pulled it to 4 would show 3).
    click(stepper("Raise"));
    click(stepper("Lower"));
    await until(() => shown(input) !== "9", "the field to show the steps");
    assert.equal(shown(input), "8", "Raise didn't pull the count down to 4");
    leave(row, input);
    await until(() => stateOf(row) === "success", "the stepped-down count to save");
    assert.equal(ola[123], 8, "Lower saved one less, still above the max");
    assert.ok(writes() > before);
    ola[123] = 2;
});

const openPostOffice = () =>
    openPage("src/ui/pages/world-2/post-office/post-office.js", (root) => tileOf(root, "Civil War Memory Box"));

test("post office: the points left follow a box or bonus boxes save as soon as it's saved", async () => {
    const root = await openPostOffice();
    const pointsLeft = () =>
        Number(
            text(byClass(root, "amount-left__value")[0])
                .replace("−", "-")
                .replace(/[^0-9-]/g, "")
        );
    await until(() => Number.isFinite(pointsLeft()) && pointsLeft() !== 0, "the points left to show");
    const left = pointsLeft();
    const box = await pressed(root, "Civil War Memory Box");
    const boxValue = Number(game.gga.PostOfficeInfo[3][0][0]);
    enter(box, boxValue - 3);
    await until(() => stateOf(box) === "success", "the box save");
    await until(() => pointsLeft() === left + 3, "points left to rise by 3");

    const bonusBoxes = fieldOf(await pressed(root, "Points earned"), "Bonus boxes");
    enter(bonusBoxes, Number(ola[131] ?? 0) + 100);
    await until(() => stateOf(bonusBoxes) === "success", "the bonus boxes save");
    await until(() => pointsLeft() === left + 103, "points left to rise by 100");
});

test("post office: Max all runs on one press, and Reset all asks in the tray", async () => {
    const boxes = game.gga.PostOfficeInfo[3];
    const saved = boxes.map((box) => box[0]);
    boxes.forEach((box) => (box[0] = 1));
    try {
        const root = await openPostOffice();
        await click(buttonNamed(root, "Refresh"));
        await until(() => notBusy(buttonNamed(root, "Max all")), "Max all to be ready");
        const before = writes();
        await click(buttonNamed(root, "Reset all"));
        assert.equal(trayLabel(root), `Reset ${boxes.length} boxes to 0?`);
        assert.equal(writes(), before, "nothing was written");
        await yes(root);
        await until(() => boxes.every((box) => box[0] === 0), "the answer to reset them");

        await click(buttonNamed(root, "Max all"));
        assert.ok(!asks(root), "raising didn't ask");
        await until(() => boxes.every((box) => box[0] > 0), "every box to be maxed");
    } finally {
        boxes.forEach((box, i) => (box[0] = saved[i]));
    }
});

/** Another character's boxes, as the game keeps them. */
const boxesOf = (name) => game.gga.PlayerDATABASE.h[name].h.PostOfficeInfo;
const pickCharacter = (root, name) =>
    click(
        elements(byClass(root, "picture-row")[0]).find(
            (node) => node.nodeName === "button" && text(node).includes(name)
        )
    );

test("post office: Set all after the game switched character goes to the one the page shows (#241)", async () => {
    const boxes = game.gga.PostOfficeInfo[3];
    const saved = boxes.map((box) => box[0]);
    const { PLAYERS } = await import("./page-shots/data/shared.mjs");
    const playing = game.gga.UserInfo[0];
    boxes.forEach((box) => (box[0] = 1));
    try {
        const root = await openPostOffice();
        await click(buttonNamed(root, "Refresh"));
        const { input, button } = setAllOf(root);
        await until(() => notBusy(button), "Set all to be ready");
        // The player switches character in the game: the live boxes are that one's now.
        game.gga.UserInfo[0] = PLAYERS[1];
        typeInto(input, 77);
        await click(button);
        await until(() => boxesOf(playing).every((box) => box[0] === 77), "the shown character's boxes");
        assert.ok(
            boxes.every((box) => box[0] === 1),
            "none of the one in play"
        );
    } finally {
        game.gga.UserInfo[0] = playing;
        boxes.forEach((box, i) => (box[0] = saved[i]));
    }
});

test("post office: a character picked in the row shows and saves their own boxes", async () => {
    const { PLAYERS } = await import("./page-shots/data/shared.mjs");
    const live = game.gga.PostOfficeInfo[3];
    const before = live.map((box) => box[0]);
    boxesOf(PLAYERS[1])[0][0] = 33;
    const root = await openPostOffice();
    await pickCharacter(root, PLAYERS[1]);
    await until(() => noteOf(root, "Civil War Memory Box").startsWith("33 "), "the other character's boxes");
    assert.ok(text(root).includes("Not in play."), "it says they are not in play");
    const row = await pressed(root, "Civil War Memory Box");
    enter(row, 44);
    await until(() => stateOf(row) === "success", "the save");
    assert.equal(boxesOf(PLAYERS[1])[0][0], 44);
    assert.deepEqual(
        live.map((box) => box[0]),
        before,
        "the one in play keeps theirs"
    );
});

test("killroy: with nothing pressed the title follows the group picked", async () => {
    const root = await openPage("src/ui/pages/world-2/killroy/killroy.js", (root) => tileOf(root, "Records"));
    assert.match(trayLabel(root), /monsters/);
    for (const [group, title] of [
        ["skull-shop", "All 7 Skull Shop items"],
        ["records", "All 3 records"],
    ]) {
        const choice = byClass(root, "press-choice").find((node) => attr(node, "data-id") === group);
        await choice.listeners.click({ currentTarget: choice });
        await until(() => trayLabel(root) === title, title);
    }
});

test("weekly bosses: who wears a skin the page doesn't know is said on Default", async () => {
    const weekly = game.gga.WeeklyBoss.h;
    const worn = weekly.set0;
    weekly.set0 = 99;
    try {
        const root = await openPage("src/ui/pages/world-2/weekly-bosses/weekly-bosses.js", (root) =>
            tileOf(root, "Default")
        );
        assert.match(noteOf(root, "Default"), /1 wears an unknown skin/);
        const { PLAYERS } = await import("./page-shots/data/shared.mjs");
        assert.ok(text(await pressed(root, "Default")).includes(`Unknown skin: ${PLAYERS[0]}`));
    } finally {
        weekly.set0 = worn;
    }
});

test("liquid: a connection lost while CAP UPGRADE saves writes neither of its two copies", async () => {
    const info = game.gga.CauldronInfo;
    const root = await openCauldrons();
    const row = fieldOf(await pressed(root, "Water Droplets"), "Cap upgrade");
    const cap = info[8][4][2][1];
    const copy = ola[371];
    const realFetch = globalThis.fetch;
    // The request that carries the second copy never arrives.
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write") && String(options?.body).includes("OptionsListAccount[371]"))
            throw new TypeError("Failed to fetch");
        return realFetch(url, options);
    };
    try {
        const input = inputs(row)[0];
        input.listeners.focus?.({ target: input });
        typeInto(input, cap + 5);
        row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        await until(() => stateOf(row) === "error", "the save to fail");
    } finally {
        globalThis.fetch = realFetch;
    }
    assert.equal(info[8][4][2][1], cap, "the first copy wasn't written alone");
    assert.equal(ola[371], copy);
});

// CodeRabbit on #196, round 1.
test("vials and sigils: a bonus shows the sentence that holds its number, not the joke before it", async () => {
    const { bonusText } = await importRepo("src/ui/components/views/account/accountShared.js");
    const { VIALS, SIGILS } = await import("./page-shots/data/world-2-game.mjs");
    const description = (rows, name, at) => rows.find((row) => row[0] === name)[at];
    assert.match(bonusText(description(VIALS, "FLY_IN_MY_DRINK", 9)), /base Accuracy$/);
    assert.match(bonusText(description(SIGILS, "METAL_EXTERIOR", 6)), /Class EXP$/);
    assert.equal(bonusText("+{%_Mining_EXP_gain._A_joke."), "Mining EXP gain %", "a first-sentence bonus stays");
});

test("liquid: a save the game read back stays saved when the read after it fails", async () => {
    const info = game.gga.CauldronInfo;
    const amount = Number(info[6][0]);
    const root = await openCauldrons();
    const row = fieldOf(await pressed(root, "Water Droplets"), "Amount");
    const realFetch = globalThis.fetch;
    let written = false;
    globalThis.fetch = async (url, options) => {
        if (written && String(url).includes("/read") && String(options?.body).includes("CauldronInfo"))
            throw new TypeError("Failed to fetch");
        const response = await realFetch(url, options);
        if (String(url).includes("/write")) written = true;
        return response;
    };
    try {
        const input = enter(row, amount + 11);
        await until(() => stateOf(row) === "success" || stateOf(row) === "error", "the save to end");
        assert.equal(stateOf(row), "success", "the save isn't shown as failed");
        assert.equal(Number(info[6][0]), amount + 11);
        assert.equal(shown(input), String(amount + 11));
    } finally {
        globalThis.fetch = realFetch;
        info[6][0] = amount;
    }
});

const openSigil = async () => {
    const { SIGILS } = await import("./page-shots/data/world-2-game.mjs");
    const root = await openPage(SIGILS_PAGE, (root) => byClass(root, "press-tile").length === 24);
    const [name] = byClass(root, "press-tile").map((tile) => text(byClass(tile, "press-tile__name")[0]).trim());
    assert.ok(SIGILS.length, "the fake game's sigils");
    const line = await pressed(root, name);
    return { line, isPicked: (tier) => attr(tierNamed(line, tier), "aria-pressed") === "true" };
};

test("sigils: a tier picked while the last pick saves is the one saved", async () => {
    const tiers = game.gga.CauldronP2W[4];
    tiers[1] = 3;
    const { line, isPicked } = await openSigil();
    const hold = holdWrites();
    try {
        click(tierNamed(line, "Boosted"));
        await until(() => hold.held() > 0, "the first pick's save to reach the game");
        click(tierNamed(line, "Ionized"));
    } finally {
        // A wait that timed out still lets the writes go, so later tests' writes aren't held.
        hold.release();
    }
    await until(() => tiers[1] === 2 && isPicked("Ionized"), "the newer pick to save");
    tiers[1] = 3;
});

test("sigils: after a failed save the picker shows the game's tier, and the same pick can be tried again", async () => {
    const tiers = game.gga.CauldronP2W[4];
    tiers[1] = 3;
    const { line, isPicked } = await openSigil();
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write") && String(options?.body).includes("CauldronP2W[4][1]"))
            throw new TypeError("Failed to fetch");
        return realFetch(url, options);
    };
    const said = () => text(byClass(line, "press-pick__said")[0]);
    try {
        click(tierNamed(line, "Boosted"));
        await until(said, "the save to fail");
    } finally {
        globalThis.fetch = realFetch;
    }
    assert.equal(tiers[1], 3);
    assert.ok(isPicked("Ethereal"), "the picker shows the game's tier");
    click(tierNamed(line, "Boosted"));
    await until(() => tiers[1] === 1 && isPicked("Boosted") && !said(), "the retry to save");
    tiers[1] = 3;
});

test("arcade: a level saved while All to asks changes what gets lowered, so it asks again", async () => {
    const levels = game.gga.ArcadeUpg;
    const saved = [...levels];
    levels.forEach((_, i) => (levels[i] = 50));
    levels[0] = 101;
    levels[1] = 80;
    try {
        const root = await openPage(
            "src/ui/pages/world-2/arcade-shop/arcade-shop.js",
            (root) => byClass(root, "press-tile").length > 8
        );
        const names = byClass(root, "press-tile").map((tile) => text(byClass(tile, "press-tile__name")[0]).trim());
        await click(buttonNamed(root, "All to 100"));
        assert.equal(trayLabel(root), "Lower 1 upgrade to level 100?");
        // The five balls stand before the upgrades. Pressing one takes the question back: it is asked again.
        const row = await pressed(root, names[5 + 1]);
        enter(row, 102);
        await until(() => stateOf(row) === "success", "the row's save");
        const before = writes();
        assert.ok(!asks(root), "the question went");
        await click(buttonNamed(root, "All to 100"));
        assert.equal(trayLabel(root), "Lower 2 upgrades to level 100?", "it asks again");
        assert.equal(writes(), before, "nothing was written");
        assert.equal(levels[1], 102);
        await yes(root);
        await until(() => levels[0] === 100 && levels[1] === 100, "the answer to lower both");
    } finally {
        saved.forEach((value, i) => (levels[i] = value));
    }
});

test("post office: Reset all asked about one character resets nothing once another is picked", async () => {
    const boxes = game.gga.PostOfficeInfo[3];
    const saved = boxes.map((box) => box[0]);
    const { PLAYERS } = await import("./page-shots/data/shared.mjs");
    boxes.forEach((box) => (box[0] = 1));
    try {
        const root = await openPostOffice();
        await click(buttonNamed(root, "Refresh"));
        await until(() => notBusy(buttonNamed(root, "Reset all")), "Reset all to be ready");
        await click(buttonNamed(root, "Reset all"));
        assert.ok(asks(root));
        await pickCharacter(root, PLAYERS[1]);
        await until(() => text(root).includes("Not in play."), "the other character's read");
        assert.ok(!asks(root), "the question went with the character it was about");
        assert.ok(boxes.every((box) => box[0] === 1));
    } finally {
        boxes.forEach((box, i) => (box[0] = saved[i]));
    }
});

// #204: follow-ups from #196's review.
test("post office: another character can't be picked while Max all saves", async () => {
    const boxes = game.gga.PostOfficeInfo[3];
    const saved = boxes.map((box) => box[0]);
    const { PLAYERS } = await import("./page-shots/data/shared.mjs");
    boxes.forEach((box) => (box[0] = 1));
    boxesOf(PLAYERS[1])[0][0] = 2;
    const hold = holdWrites("/write-many");
    try {
        const root = await openPostOffice();
        await click(buttonNamed(root, "Refresh"));
        const maxAll = buttonNamed(root, "Max all");
        await until(() => notBusy(maxAll), "Max all to be ready");
        click(maxAll);
        await until(() => hold.held() > 0, "Max all to reach the game");
        pickCharacter(root, PLAYERS[1]);
        hold.release();
        await until(() => boxes.every((box) => box[0] > 1), "Max all to land");
        assert.equal(boxesOf(PLAYERS[1])[0][0], 2, "the other character's boxes stay");
        await until(() => notBusy(maxAll), "Max all to end");
    } finally {
        hold.release();
        boxes.forEach((box, i) => (box[0] = saved[i]));
    }
});

test("liquid: after the game refuses one copy of CAP UPGRADE, the same value can be saved again into both", async () => {
    const info = game.gga.CauldronInfo;
    const cap = Number(info[8][4][2][1]);
    const copy = Number(ola[371]);
    info[8][4][2][1] = copy;
    const root = await openCauldrons();
    const row = fieldOf(await pressed(root, "Water Droplets"), "Cap upgrade");
    const input = inputs(row)[0];
    const save = (value) => {
        input.listeners.focus?.({ target: input });
        typeInto(input, value);
        row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    };
    // The game keeps its own value in the second copy: the first one takes the save, the second refuses it.
    Object.defineProperty(ola, 371, { configurable: true, enumerable: true, get: () => copy, set: () => {} });
    try {
        save(copy + 5);
        await until(() => stateOf(row) === "error", "the save to fail");
        assert.equal(Number(info[8][4][2][1]), copy + 5, "the first copy took it");
    } finally {
        Object.defineProperty(ola, 371, { configurable: true, enumerable: true, writable: true, value: copy });
    }
    // A Refresh shows the copy the save didn't change, so the same value can be typed again.
    const refresh = buttonNamed(root, "Refresh");
    await click(refresh);
    await until(() => notBusy(refresh), "the read");
    assert.equal(shown(input), String(copy));
    save(copy + 5);
    await until(() => stateOf(row) === "success", "the second save");
    assert.equal(Number(ola[371]), copy + 5, "the second copy has it now");
    assert.equal(Number(info[8][4][2][1]), copy + 5);
    info[8][4][2][1] = cap;
    ola[371] = copy;
});

// CodeRabbit on #212: a page opened again after the split read the first copy and couldn't save the same value.
test("liquid: a page opened again after one copy of CAP UPGRADE was refused still saves the value into both", async () => {
    const info = game.gga.CauldronInfo;
    const cap = Number(info[8][4][2][1]);
    const copy = Number(ola[371]);
    info[8][4][2][1] = copy;
    const open = async () => {
        const root = await openCauldrons();
        const row = fieldOf(await pressed(root, "Water Droplets"), "Cap upgrade");
        const input = inputs(row)[0];
        const save = (value) => {
            input.listeners.focus?.({ target: input });
            typeInto(input, value);
            row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        };
        return { row, input, save };
    };
    try {
        const first = await open();
        Object.defineProperty(ola, 371, { configurable: true, enumerable: true, get: () => copy, set: () => {} });
        try {
            first.save(copy + 5);
            await until(() => stateOf(first.row) === "error", "the save to fail");
        } finally {
            Object.defineProperty(ola, 371, { configurable: true, enumerable: true, writable: true, value: copy });
        }
        const again = await open();
        await until(() => shown(again.input) === String(copy), "the copy the save didn't change");
        again.save(copy + 5);
        await until(() => stateOf(again.row) === "success", "the save on the page opened again");
        assert.equal(Number(ola[371]), copy + 5, "the second copy has it now");
        assert.equal(Number(info[8][4][2][1]), copy + 5);
    } finally {
        info[8][4][2][1] = cap;
        ola[371] = copy;
    }
});

// CodeRabbit on #212: the liquid values are shared by every opening, so an older opening's load that ends last showed
// what the game held before.
test("liquid: a load from an earlier opening that ends after a newer one doesn't put old values back", async () => {
    const info = game.gga.CauldronInfo;
    const amount = Number(info[6][0]);
    const realFetch = globalThis.fetch;
    let release = () => {};
    try {
        const first = await openCauldrons();
        // The first opening's Refresh reads the game, and its answer comes back last.
        const gate = new Promise((resolve) => (release = resolve));
        let held = false;
        globalThis.fetch = async (url, options) => {
            const response = await realFetch(url, options);
            if (!held && String(options?.body).includes('"gga.CauldronInfo"')) {
                held = true;
                await gate;
            }
            return response;
        };
        const refresh = buttonNamed(first, "Refresh");
        click(refresh);
        await until(() => held, "the first opening's read");
        globalThis.fetch = realFetch;
        info[6][0] = amount + 7; // the game moves on
        const second = await openCauldrons();
        const input = inputs(fieldOf(await pressed(second, "Water Droplets"), "Amount"))[0];
        await until(() => shown(input) === String(amount + 7), "the newer opening's read");
        release();
        await until(() => notBusy(refresh), "the first opening's read to end");
        assert.equal(shown(input), String(amount + 7), "the newer read stays");
    } finally {
        release();
        globalThis.fetch = realFetch;
        info[6][0] = amount;
    }
});

// #215: a save that lands while an older opening reads the liquids makes that read run again. The retry kept a new
// load number, so when it failed it threw away the newer opening's read and the page showed old values.
test("liquid: an older opening's read tried again after a save doesn't hide a newer opening's read", async () => {
    const info = game.gga.CauldronInfo;
    const amount = Number(info[6][0]);
    const realFetch = globalThis.fetch;
    const gates = [];
    // "hold": each liquid read waits after the game answered; "fail": liquid reads fail.
    let mode = "pass";
    const liquidRead = (options) => String(options?.body).includes('"gga.CauldronInfo"');
    globalThis.fetch = async (url, options) => {
        if (mode === "fail" && liquidRead(options)) throw new TypeError("Failed to fetch");
        const response = await realFetch(url, options);
        if (mode === "hold" && liquidRead(options)) await new Promise((resolve) => gates.push(resolve));
        return response;
    };
    try {
        const first = await openCauldrons();
        await until(
            () => openings.every((page) => notBusy(buttonNamed(page, "Refresh"))),
            "the pages opened before to end their reads"
        );
        mode = "hold";
        click(buttonNamed(first, "Refresh"));
        await until(() => gates.length === 1, "the first opening's read");
        mode = "pass";
        const second = await openCauldrons();
        const row = fieldOf(await pressed(second, "Water Droplets"), "Amount");
        const input = enter(row, amount + 8);
        await until(() => stateOf(row) === "success", "the save");
        leave(row, input);
        info[6][0] = amount + 9; // the game moves on
        mode = "hold";
        click(buttonNamed(second, "Refresh"));
        await until(() => gates.length === 2, "the newer opening's read");
        // The first opening's read ends after the save, so it reads again, and that read fails.
        mode = "fail";
        gates[0]();
        await until(() => notBusy(buttonNamed(first, "Refresh")), "the first opening's read to end");
        mode = "pass";
        gates[1]();
        await until(() => notBusy(buttonNamed(second, "Refresh")), "the newer opening's read to end");
        assert.equal(shown(input), String(amount + 9), "the newer read shows");
    } finally {
        gates.forEach((release) => release());
        globalThis.fetch = realFetch;
        info[6][0] = amount;
    }
});
