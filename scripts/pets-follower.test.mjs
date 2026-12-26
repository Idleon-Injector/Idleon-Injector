// Pets: the Follower line. With the W1 companion cheat on any pet can follow, kept in the config and never sent to the
// game's server; with it off the pick is one of the pets the game owns, and the game asks its server, whose answer the
// page reads back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressedRow, request, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
const { router, game } = await createFakeApi(fixture);
const { requests } = await loadUi(router);
globalThis.requestAnimationFrame = () => {};
// The page reads the server's answer back every 250 ms and once more after 3 s (pets.js): here five times as fast.
const { setTimeout: realTimeout } = globalThis;
globalThis.setTimeout = (run, ms, ...args) => realTimeout(run, ms === 250 || ms === 3000 ? ms / 5 : ms, ...args);
const { requestLimit } = await importRepo("src/ui/services/api.js");
const firebase = game.firebase;
const serverFollower = firebase.setCompanionFollower;

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));
const one = (root, name) => byClass(root, name)[0];

const isHidden = (node) => Boolean(node.hidden ?? node.attributes.hidden);
const isOff = (node) => Boolean(node.disabled ?? node.attributes.disabled);
const followerName = (root) => text(one(root, "follower-picker__name"));
const info = (root) => text(one(root, "character-picker__info"));
const saveState = (root) => text(one(one(root, "follower-picker"), "save-state"));
const options = (root) => byClass(one(root, "follower-picker"), "pick-in-place__option");
const optionNames = (root) => options(root).map((node) => text(one(node, "pick-in-place__option-label")));
// Of a few pets, the ones that say "Follows you" once pressed.
const tagged = async (root) => {
    const says = [];
    for (const name of ["Glunko Supreme", "Frog", "Bloque", "Sheepie"]) {
        await until(() => pressedRow(root, name), `${name} on the right`);
        const lines = byClass(pressedRow(root, name), "press-head__line");
        if (lines.some((line) => !isHidden(line) && text(line).includes("Follows you"))) says.push(name);
    }
    return says;
};
// A pick resolves once its save ended (saved, failed or cancelled).
const pick = (root, name) =>
    options(root)
        .find((node) => text(node).startsWith(name))
        .listeners.click({});

// The next call of a route waits until the test lets it go.
const hold = (method, path) => {
    const routes = router.routes[method];
    const handler = routes.get(path);
    const held = { called: false };
    const gate = new Promise((resolve) => (held.release = resolve));
    routes.set(path, async (req, res) => {
        routes.set(path, handler);
        held.called = true;
        await gate;
        return handler(req, res);
    });
    return held;
};
// Every config save first runs `before`, then saves; `answer` (when given) replaces the save's answer. Returns the undo.
const onSave = (before, answer = null) => {
    const routes = router.routes.POST;
    const save = routes.get("/api/config/save");
    routes.set("/api/config/save", async (req, res) => {
        before();
        if (!answer) return save(req, res);
        await save(req, { status: () => ({ json() {} }), json() {} });
        return res.json({ message: answer });
    });
    return () => routes.set("/api/config/save", save);
};

// The server holds `current` for a game that refused it: its config reads say so (heldForGame) until the returned undo.
// The fake's save never reaches a refusing game, so the test puts the hold where the real server's save would.
const holdFollower = (current) => {
    const routes = router.routes.GET;
    const read = routes.get("/api/config");
    routes.set("/api/config", (req, res) =>
        read(
            req,
            Object.create(res, {
                json: { value: (body) => res.json({ ...body, heldForGame: { w1: { companion: { current } } } }) },
            })
        )
    );
    return () => routes.set("/api/config", read);
};
// The next `count` config reads fail, as a server that stopped answering would.
const failReads = (count) => {
    const routes = router.routes.GET;
    const read = routes.get("/api/config");
    routes.set("/api/config", (req, res) =>
        count-- > 0 ? res.status(500).json({ error: "Internal server error" }) : read(req, res)
    );
    return () => routes.set("/api/config", read);
};

let root;
const openPage = async (cheatOn, follower = "4,0,0,0,1", current = "11") => {
    fixture.cheatStates.w1.companion = cheatOn;
    fixture.follower = follower;
    firebase.setCompanionFollower = serverFollower;
    await fetch("/api/config/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cheatConfig: { w1: { companion: { current } } } }),
    });
    root = (await importRepo("src/ui/pages/world-1/pets/pets.js")).default.component();
    await until(() => followerName(root) && byClass(root, "press-tile").length, "the pets page");
};
const sent = () => {
    const calls = [];
    const original = firebase.setCompanionFollower;
    firebase.setCompanionFollower = (place) => {
        calls.push(place);
        return original(place);
    };
    return calls;
};
const configCurrent = async () => (await (await fetch("/api/config")).json()).cheatConfig.w1.companion.current;

test("cheat on: any pet can be picked; the pick is saved in the config and the game's follower stays", async () => {
    await openPage(true);
    assert.equal(followerName(root), "Glunko Supreme");
    assert.equal(info(root), "Any pet while the companion cheat is on.");
    assert.ok(optionNames(root).length > 50);
    assert.deepEqual(await tagged(root), ["Glunko Supreme"]);
    const calls = sent();
    await pick(root, "Frog");
    assert.equal(saveState(root), "saved");
    assert.equal(followerName(root), "Frog");
    assert.deepEqual(await tagged(root), ["Frog"]);
    assert.equal(await configCurrent(), "10");
    assert.ok(requests.includes("POST /api/config/save"));
    assert.deepEqual(calls, []);
    assert.equal(fixture.follower, "4,0,0,0,1");
});

test("cheat off: only owned pets; the game's server sets the follower and the page reads it back", async () => {
    await openPage(false);
    assert.equal(followerName(root), "Sheepie");
    assert.equal(info(root), "One of your pets. Saved in your game.");
    assert.deepEqual(optionNames(root), ["King Doot", "Rift Slug", "Sheepie", "Bloque"]);
    const calls = sent();
    const picked = pick(root, "Bloque");
    await until(() => saveState(root) === "saving…", "saving…");
    await picked;
    assert.equal(saveState(root), "saved");
    assert.deepEqual(calls, [3]);
    assert.equal(fixture.follower, "9,0,0,0,0");
    assert.equal(followerName(root), "Bloque");
    assert.deepEqual(await tagged(root), ["Bloque"]);
});

test("picking the pet that already follows asks nothing", async () => {
    await openPage(false);
    const calls = sent();
    await pick(root, "Sheepie");
    assert.deepEqual(calls, []);
    assert.equal(saveState(root), "");
    assert.equal(followerName(root), "Sheepie");
});

test("a server failure is said on the line, trying again is safe, and the next success clears it", async () => {
    await openPage(false);
    firebase.setCompanionFollower = () => {
        throw new Error("fps failed");
    };
    await pick(root, "Rift Slug");
    assert.equal(saveState(root), "Couldn't save. Try again.");
    assert.equal(followerName(root), "Sheepie");
    assert.equal(fixture.follower, "4,0,0,0,1");
    // Again, still failing: the same words, nothing changed.
    await pick(root, "Rift Slug");
    assert.equal(saveState(root), "Couldn't save. Try again.");
    firebase.setCompanionFollower = serverFollower;
    await pick(root, "Rift Slug");
    assert.equal(saveState(root), "saved");
    assert.equal(followerName(root), "Rift Slug");
});

test("a server that answers after the page stopped waiting: the line says so, then shows what the game took", async () => {
    await openPage(false);
    // The answer comes only once the page's wait (about 6 s) ran out.
    let asked = null;
    firebase.setCompanionFollower = (place) => (asked = place);
    await pick(root, "King Doot");
    assert.equal(saveState(root), "The game didn't take it. Try again.");
    assert.equal(followerName(root), "Sheepie");
    fixture.follower = fixture.companions[asked];
    await until(() => followerName(root) === "King Doot", "the line to show the late answer", 15000);
    assert.equal(saveState(root), "");
});

test("a newer pick wins: the older one's late answer and its read are dropped", async () => {
    await openPage(false);
    // The first pick's answer never comes; the second's comes at once.
    let calls = 0;
    firebase.setCompanionFollower = (place) => (++calls === 1 ? undefined : serverFollower(place));
    const first = pick(root, "King Doot");
    await until(() => calls === 1, "the first pick's ask");
    await pick(root, "Bloque");
    assert.equal(saveState(root), "saved");
    assert.equal(followerName(root), "Bloque");
    // The older pick stops reading without a failure.
    await first;
    assert.equal(saveState(root), "saved");
    assert.equal(followerName(root), "Bloque");
});

test("a newer pick wins on the page, but an older ask the game answers later is what the line ends up showing", async () => {
    await openPage(false);
    // The first pick's answer comes only after the second pick was shown as saved.
    let calls = 0;
    let firstAsk = null;
    firebase.setCompanionFollower = (place) => (++calls === 1 ? (firstAsk = place) : serverFollower(place));
    const first = pick(root, "King Doot");
    await until(() => calls === 1, "the first pick's ask");
    await pick(root, "Bloque");
    assert.equal(followerName(root), "Bloque");
    await first;
    fixture.follower = fixture.companions[firstAsk];
    await until(() => followerName(root) === "King Doot", "the line to show what the game ended up with");
});

test("cheat on: a pick back to the follower while an earlier pick still saves is kept", async () => {
    await openPage(true);
    assert.equal(followerName(root), "Glunko Supreme");
    const save = hold("POST", "/api/config/save");
    const first = pick(root, "Frog");
    await until(() => save.called, "the first pick's save");
    // The second pick's read of the game's follower answers only after the first save ended.
    const read = hold("POST", "/api/game/computed/read");
    const second = pick(root, "Glunko Supreme");
    save.release();
    await first;
    await until(() => read.called, "the second pick's read of the game");
    read.release();
    await second;
    assert.equal(await configCurrent(), "11");
    assert.equal(followerName(root), "Glunko Supreme");
    assert.equal(saveState(root), "saved");
});

test("cheat on: an older pick's config read that answers last doesn't put it back on the line", async (t) => {
    await openPage(true);
    // The second pick waits until the page gives up on the first one's read.
    const { timeoutMs } = requestLimit;
    requestLimit.timeoutMs = 1500;
    t.after(() => (requestLimit.timeoutMs = timeoutMs));
    let saves = 0;
    let states = null;
    const stop = onSave(() => {
        // Right after the first pick's save, its read of the cheat's state waits.
        if (++saves === 1) states = hold("GET", "/api/cheat-states");
    });
    try {
        const first = pick(root, "Frog");
        await until(() => states?.called, "the first pick's read after its save");
        await pick(root, "Bloque");
        assert.equal(followerName(root), "Bloque");
        states.release();
        await first;
        assert.equal(followerName(root), "Bloque");
        assert.equal(await configCurrent(), "9");
        assert.equal(saveState(root), "saved");
    } finally {
        stop();
    }
});

test("the cheat changed since the list was shown: the pick goes nowhere and the line reads again", async () => {
    // Shown with the cheat on (a pick stays in the injector); off by the pick: an owned pet isn't sent to the game.
    await openPage(true);
    fixture.cheatStates.w1.companion = false;
    await pick(root, "Bloque");
    assert.equal(saveState(root), "The companion cheat changed. Try again.");
    assert.equal(info(root), "One of your pets. Saved in your game.");
    assert.equal(followerName(root), "Sheepie");
    assert.equal(fixture.follower, "4,0,0,0,1");
    // Shown with it off (a pick goes to the game); on by the pick: nothing is saved as the cheat's pick.
    await openPage(false);
    fixture.cheatStates.w1.companion = true;
    await pick(root, "King Doot");
    assert.equal(saveState(root), "The companion cheat changed. Try again.");
    assert.equal(info(root), "Any pet while the companion cheat is on.");
    assert.equal(await configCurrent(), "11");
    assert.equal(followerName(root), "Glunko Supreme");
});

test("the cheat turned on while the game was asked: the pick isn't said to be saved", async () => {
    await openPage(false);
    const cheat = game.page.cheat;
    game.page.cheat = (action, on) => {
        if (action.startsWith("w1 follower")) fixture.cheatStates.w1.companion = true;
        return cheat(action, on);
    };
    try {
        await pick(root, "Bloque");
        assert.equal(saveState(root), "The companion cheat changed. Try again.");
        assert.equal(info(root), "Any pet while the companion cheat is on.");
    } finally {
        game.page.cheat = cheat;
    }
});

test("the cheat turned off while the pick was saved: the pick isn't said to be saved", async () => {
    await openPage(true);
    const stop = onSave(() => (fixture.cheatStates.w1.companion = false));
    try {
        await pick(root, "Frog");
        assert.equal(saveState(root), "The companion cheat changed. Try again.");
        assert.equal(info(root), "One of your pets. Saved in your game.");
        assert.equal(followerName(root), "Sheepie");
    } finally {
        stop();
    }
});

test("cheat on: a pick the game didn't take says why, and the line shows what the config holds", async () => {
    await openPage(true);
    const busy = "Configuration saved to config.custom.js. The running game kept its old settings (The game is busy)";
    const stop = onSave(() => {}, busy);
    try {
        await pick(root, "Frog");
        assert.equal(saveState(root), busy);
        assert.equal(await configCurrent(), "10");
        await until(() => followerName(root) === "Frog", "the line to show what was saved");
    } finally {
        stop();
    }
});

// CodeRabbit on #389: the saved config isn't proof the game took it, so picking the refused pet again saves again.
test("cheat on: a pick the game didn't take can be tried again", async () => {
    await openPage(true);
    const busy = "Configuration saved to config.custom.js. The running game kept its old settings (The game is busy)";
    let unhold = () => {};
    const stopBusy = onSave(() => (unhold = holdFollower("10")), busy);
    try {
        await pick(root, "Frog");
        assert.equal(saveState(root), busy);
    } finally {
        stopBusy();
    }
    let saves = 0;
    // A save the game takes ends the hold.
    const stop = onSave(() => (saves++, unhold()));
    try {
        await pick(root, "Frog");
        assert.equal(saves, 1);
        assert.equal(saveState(root), "saved");
        assert.equal(followerName(root), "Frog");
        // Taken now: picking it again asks nothing.
        await pick(root, "Frog");
        assert.equal(saves, 1);
    } finally {
        stop();
        unhold();
    }
});

// #408: the page knew of the refusal only from the save's own answer. Its read after the save failed, so it never
// learned the game kept its old follower, and picking the held pet again did nothing.
test("cheat on: a refused pick whose read after the save failed can still be tried again", async () => {
    await openPage(true);
    const busy = "Configuration saved to config.custom.js. The running game kept its old settings (The game is busy)";
    let unhold = () => {};
    let unfail = () => {};
    // The save is refused and held; the read right after it fails.
    const stopBusy = onSave(() => {
        unhold = holdFollower("10");
        unfail = failReads(1);
    }, busy);
    try {
        await pick(root, "Frog");
        assert.notEqual(saveState(root), "saved");
    } finally {
        stopBusy();
        unfail();
    }
    let saves = 0;
    const stop = onSave(() => (saves++, unhold()));
    try {
        await pick(root, "Frog");
        assert.equal(saves, 1, "the held pick saves again");
        assert.equal(saveState(root), "saved");
        assert.equal(followerName(root), "Frog");
    } finally {
        stop();
        unhold();
    }
});

// #408: a page opened after the refusal had nothing in its memory, so the held pick read as the game's.
test("cheat on: a newly opened page can try a pick the game refused before it opened", async () => {
    const unhold = holdFollower("10");
    await openPage(true, undefined, "10");
    let saves = 0;
    const stop = onSave(() => (saves++, unhold()));
    try {
        assert.equal(followerName(root), "Frog", "the line shows the saved pick");
        await pick(root, "Frog");
        assert.equal(saves, 1, "picking it again saves again");
        assert.equal(saveState(root), "saved");
        await pick(root, "Frog");
        assert.equal(saves, 1, "taken now: nothing more to save");
    } finally {
        stop();
        unhold();
    }
});

// CodeRabbit on #389: a pick waiting its turn kept its change-log action open, so a write the earlier pick made after
// its awaits was logged apart from it, and that pick's Undo all missed it.
test("a pick waiting its turn leaves the earlier pick's writes in one action", async () => {
    const { lastBulkAction } = await importRepo("src/ui/services/changeLog.js");
    const { writeVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
    const ola = game.gga.OptionsListAccount;
    const old = ola[253];
    await openPage(true);
    try {
        const save = hold("POST", "/api/config/save");
        const first = pick(root, "Frog");
        await until(() => save.called, "the first pick's save");
        const second = pick(root, "Bloque");
        // Made while no action's code runs, as the first pick's own writes after its awaits are.
        const offered = lastBulkAction.val;
        await writeVerified("OptionsListAccount[253]", old + 1);
        assert.equal(lastBulkAction.val, offered, "not an action of its own");
        save.release();
        await first;
        assert.equal(lastBulkAction.val?.action.entries, 1, "the first pick's Undo all has it");
        await second;
        assert.equal(followerName(root), "Bloque");
    } finally {
        ola[253] = old;
    }
});

// CodeRabbit on #389 (round 2): a read of the follower that answered after a newer read put back the older pet.
test("an older read of the follower that answers last doesn't put back the pet it saw", async () => {
    await openPage(false);
    const routes = router.routes.POST;
    const path = "/api/game/computed/read";
    const handler = routes.get(path);
    // The failed pick's read afterwards (its second follower read) answers what the game held then, but only once let go.
    const late = { called: false };
    const gate = new Promise((resolve) => (late.release = resolve));
    let reads = 0;
    routes.set(path, async (req, res) => {
        if ((await req.json()).name !== "follower" || ++reads !== 2) return handler(req, res);
        routes.set(path, handler);
        const answer = await request(router, "POST", path, await req.json());
        late.called = true;
        await gate;
        res.status(answer.statusCode).json(answer.body);
        late.answered = true;
    });
    firebase.setCompanionFollower = () => {
        throw new Error("fps failed");
    };
    try {
        await pick(root, "Rift Slug");
        await until(() => late.called, "the failed pick's read of the follower");
        // The game changed since; a newer read (Refresh) shows it.
        fixture.follower = "9,0,0,0,0";
        const refresh = elements(root).find((node) => /^button$/i.test(node.nodeName) && text(node) === "Refresh");
        refresh.listeners.click({});
        await until(() => followerName(root) === "Bloque", "the newer read");
        late.release();
        await until(() => late.answered, "the older read's answer");
        // The page takes the answer in the promise jobs that follow it.
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(followerName(root), "Bloque");
    } finally {
        routes.set(path, handler);
        late.release();
    }
});

test("no owned pet: the line says so and can't be opened; one owned pet is the only choice", async () => {
    const owned = fixture.companions;
    try {
        fixture.companions = [];
        await openPage(false, null);
        assert.equal(followerName(root), "None");
        assert.equal(info(root), "You don't own a pet yet.");
        assert.ok(one(root, "follower-picker").childNodes.length);
        assert.equal(isOff(one(root, "character-picker__opener")), true);
        fixture.companions = ["1,0,0,0,0"];
        await openPage(false, "1,0,0,0,0");
        assert.deepEqual(optionNames(root), ["Rift Slug"]);
        assert.equal(isOff(one(root, "character-picker__opener")), false);
    } finally {
        fixture.companions = owned;
    }
});

test("keyboard: Enter in the search picks the first pet that matches", async () => {
    await openPage(false);
    const field = one(one(root, "follower-picker"), "pick-in-place__search");
    field.value = "blo";
    field.listeners.input({ target: field });
    const enter = { key: "Enter", preventDefault() {}, stopPropagation() {} };
    await field.listeners.keydown({ ...enter, repeat: true });
    assert.notEqual(followerName(root), "Bloque", "Enter still held from opening the list picks nothing");
    await field.listeners.keydown(enter);
    assert.equal(saveState(root), "saved");
    assert.equal(followerName(root), "Bloque");
});

test("cheat on with no pick of the injector's: the line shows the game's own follower", async () => {
    await openPage(true, "4,0,0,0,1", "");
    assert.equal(followerName(root), "Sheepie");
    assert.deepEqual(await tagged(root), ["Sheepie"]);
    await pick(root, "Frog");
    assert.equal(saveState(root), "saved");
    assert.equal(followerName(root), "Frog");
    assert.equal(await configCurrent(), "10");
});

test("the page says pets from here don't show in the game", async () => {
    await openPage(true);
    assert.ok(text(root).includes("Pets from here give their bonuses without showing in the game."));
});

test("Show in the pet menus saves its setting, says what it costs, and goes back when it couldn't save", async () => {
    const row = () =>
        byClass(root, "press-switch").find((node) => text(one(node, "press-switch__word")) === "Show in the pet menus");
    const box = () => elements(row()).find((node) => node.nodeName === "input");
    const note = () => text(one(row(), "press-switch__note"));
    const stored = async () => (await request(router, "GET", "/api/config")).body.cheatConfig.w1.companion.showInGame;
    const flip = async (checked) => {
        await box().listeners.change({ target: { checked } });
        return Boolean(box().attributes.checked);
    };
    await openPage(true);
    assert.equal(note(), "The game's menus show your own pets only.");
    assert.equal(await flip(true), true);
    assert.equal(await stored(), true);
    await until(() => note() === "No free pet pulls while it's on.", "what it costs");
    const routes = router.routes.POST;
    const save = routes.get("/api/config/save");
    routes.set("/api/config/save", async (req, res) => res.status(500).json({ error: "the disk is full" }));
    try {
        assert.equal(await flip(false), true, "still on");
        await until(() => /Couldn't save\. Try again\./.test(text(root)), "the reason");
    } finally {
        routes.set("/api/config/save", save);
    }
    // The running game refused it, but the file has it: the switch says so.
    const busy = "Configuration saved to config.custom.js. The running game kept its old settings (The game is busy)";
    const stop = onSave(() => {}, busy);
    try {
        assert.equal(await flip(false), false, "off, as saved");
        await until(() => /Saved\. The game kept the old one\./.test(text(root)), "the reason");
    } finally {
        stop();
    }
    assert.equal(await flip(true), true);
    assert.equal(await flip(false), false);
    assert.equal(await stored(), false);
    await until(() => /show your own pets only/.test(note()) && !/Couldn't save/.test(text(root)), "all calm again");
});
