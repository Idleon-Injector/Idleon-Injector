// The on/off switch (#26, PR #108 review): a flip is never lost, a refused save puts the switch back to what the game
// holds, a failed save says why once, on the switch, and a save that waits keeps the click that asked for it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pathsRead, pressDim, pressedRow, pressOne, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
// Asking in place (Click again) draws on the next frame; the test DOM has no frames.
globalThis.requestAnimationFrame ??= (callback) => setTimeout(callback, 0);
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

// The game keeps the old value whatever is written there; `restore()` lets writes land again.
const refuseWrites = (list, index) => {
    const kept = list[index];
    Object.defineProperty(list, index, { get: () => kept, set() {}, configurable: true });
    return () => Object.defineProperty(list, index, { value: kept, writable: true, configurable: true });
};
// Hold the game's writes until released, to act while a save runs. `held()` counts the writes waiting.
const holdWrites = () => {
    const realFetch = globalThis.fetch;
    let release;
    let held = 0;
    const gate = new Promise((resolve) => (release = resolve));
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write")) {
            held++;
            await gate;
        }
        return realFetch(url, options);
    };
    const done = () => {
        globalThis.fetch = realFetch;
        release();
    };
    done.held = () => held;
    return done;
};

const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) => classes(node).includes("is-hidden-until-ready"));
const openPage = async (file, ready) => {
    const root = (await importRepo(file)).default.component();
    await until(() => ready(root), `${file} to load`);
    return root;
};
// A row, or on a press page what its picture opens on the right (`opened` waits for it).
const rowNamed = (root, name) =>
    pressedRow(root, name) ??
    byClass(root, "account-row").find((row) => text(byClass(row, "account-row__name")[0]) === name);
const opened = async (root, name) => {
    await until(() => rowNamed(root, name), `${name} on the right`);
    return rowNamed(root, name);
};
const switchOf = (row) => elements(row).find((node) => node.attributes.role === "switch");
const wordsOf = (row) => text(byClass(row, "state-switch__words")[0]);
// Why a press page's switch wasn't saved stands over what it means.
const whyNot = (row) =>
    byClass(row, "press-switch__note")
        .filter((node) => classes(node).includes("is-failed"))
        .map(text)
        .join("");
// What a row tells screen readers about its save, besides its switch's own words.
const rowStatusOf = (row) =>
    byClass(row, "account-write-feedback")
        .filter((node) => !classes(node.parentNode).includes("state-switch"))
        .map(text)
        .join("");
// The player flips the switch: the browser has already moved the box, then reports the change.
const flip = (row, on) => switchOf(row).listeners.change({ target: { checked: on } });
const click = (button) => button.listeners.click({ currentTarget: button, target: button, preventDefault() {} });
const buttonNamed = (root, name) => elements(root).find((node) => node.nodeName === "button" && text(node) === name);

// Flip `first` on, and once its write is waiting on the game, flip `second` on; then let the game answer.
const flipBothWhileFirstSaves = async (first, second) => {
    const release = holdWrites();
    try {
        const saves = [flip(first, true)];
        await until(() => release.held() > 0, "the first save to reach the game");
        saves.push(flip(second, true));
        release();
        await Promise.all(saves);
    } finally {
        release();
    }
};

const BRIBES = "src/ui/pages/world-1/bribes/bribes.js";
const bribes = () => game.gga.BribeStatus;
const resetBribes = () => bribes().splice(0, 4, 1, 1, 0, 0);

test("bribes: a switch flipped while another row saves still saves", async () => {
    try {
        resetBribes();
        const root = await openPage(BRIBES, (root) => pageRead(root) && rowNamed(root, "Sleeping on the Job"));
        const first = await opened(root, "Mandatory Fire Sale");
        const second = await opened(root, "Sleeping on the Job");
        await flipBothWhileFirstSaves(first, second);
        assert.equal(bribes()[2], 1);
        assert.equal(bribes()[3], 1, "the second row's flip waited its turn instead of being dropped");
        assert.equal(shown(second), true);
    } finally {
        resetBribes();
    }
});

test("bribes: flipping one switch on and back off while it saves ends with the last flip saved", async () => {
    const release = holdWrites();
    try {
        resetBribes();
        const root = await openPage(BRIBES, (root) => pageRead(root) && rowNamed(root, "Mandatory Fire Sale"));
        const row = rowNamed(root, "Mandatory Fire Sale");
        const save = flip(row, true);
        await until(() => release.held() > 0, "the first save to reach the game");
        await flip(row, false); // lands while the first save runs, so it waits for it
        release();
        await save;
        assert.equal(bribes()[2], 0, "the newest flip (off) is what the game holds");
        assert.equal(shown(row), false);
    } finally {
        release();
        resetBribes();
    }
});

test("bribes: a refused save says why once, short, on the switch, and a later bulk save clears it", async () => {
    let restore = () => {};
    try {
        resetBribes();
        const root = await openPage(BRIBES, (root) => pageRead(root) && rowNamed(root, "Mandatory Fire Sale"));
        const row = rowNamed(root, "Mandatory Fire Sale");
        restore = refuseWrites(bribes(), 2);
        await flip(row, true);
        assert.equal(whyNot(row), "game kept old value", "the short reason, not the page's longer note");
        assert.equal(rowStatusOf(row), "", "the row doesn't also announce the failure");
        assert.equal(text(byClass(root, "write-status--error")[0]), "", "nor does the page");
        restore();
        restore = () => {};
        await click(buttonNamed(root, "Pay all for free"));
        await until(() => bribes()[2] === 1, "Pay all to land");
        await until(
            () => shown(row) === true && whyNot(row) === "",
            "the switch to show the game's state, not the old failure"
        );
    } finally {
        restore();
        resetBribes();
    }
});

const KILLROY = "src/ui/pages/world-2/killroy/killroy.js";
/** Killroy's shop pressed: the page, and the line of its airhorn switch. */
const openAirhorn = async () => {
    const root = await openPage(KILLROY, (root) => pageRead(root) && rowNamed(root, "Shop"));
    return { root, row: byClass(await opened(root, "Shop"), "press-switch")[0] };
};

test("killroy: a save the game doesn't keep says why on the switch, and the next flip clears it", async () => {
    let restore = () => {};
    try {
        ola[115] = 0;
        const { row } = await openAirhorn();
        restore = refuseWrites(ola, 115);
        await flip(row, true);
        restore();
        restore = () => {};
        assert.equal(ola[115], 0);
        assert.equal(whyNot(row), "game kept old value");
        assert.equal(switchOf(row).checked, false, "the switch shows what the game holds");
        await flip(row, true);
        assert.equal(ola[115], 1);
        assert.equal(whyNot(row), "", "a save that lands clears the reason");
    } finally {
        restore();
        ola[115] = 0;
    }
});

test("account options: a refused on/off save goes back, and says why once (in the row's save state)", async () => {
    const index = 690; // past the schema, so its row's editor follows the value: a switch
    let restore = () => {};
    try {
        ola[index] = true;
        const { AccountOptionsTab } = await importRepo("src/ui/components/views/account/AccountOptionsTab.js");
        const root = AccountOptionsTab();
        const optionRow = () => elements(root).find((node) => node.attributes["data-index"] === index);
        await until(() => optionRow() && switchOf(optionRow()), "Account Options to load");
        const row = optionRow();
        restore = refuseWrites(ola, index);
        await flip(row, false);
        assert.equal(ola[index], true);
        assert.equal(switchOf(row).checked, true, "the refused Off doesn't stay on screen");
        assert.equal(text(byClass(row, "save-state__label")[0]), "game kept old value");
        assert.equal(wordsOf(row), "On", "the switch doesn't say it a second time");
    } finally {
        restore();
        ola[index] = (index * 13) % 50;
    }
});

// The page's rows whose switch shows `off`. The Event Shop shows a pressed item's on the right: two are pressed.
const switchedOff = async (file, off) => {
    if (file.endsWith("event-shop.js")) return pressDim(await openPage(file, pageRead), 2);
    const root = await openPage(file, (root) => pageRead(root) && byClass(root, "state-switch").length > 1);
    return byClass(root, "account-row").filter((row) => switchOf(row) && wordsOf(row) === off);
};

// Two switches showing `off`, the second flipped on while the first one's save waits on the game: both land.
const twoFlipsLand = async (file, off, on, gameHoldsBoth) => {
    const rows = await switchedOff(file, off);
    assert.ok(rows.length >= 2, `two rows show ${off}`);
    const [first, second] = rows;
    await flipBothWhileFirstSaves(first, second);
    await until(() => wordsOf(first) === on && wordsOf(second) === on, "both rows to show their saves");
    assert.ok(gameHoldsBoth(), "the game holds both");
};

test("event shop: a switch flipped while another row saves still saves", async () => {
    const before = ola[311];
    try {
        await twoFlipsLand(
            "src/ui/pages/account/event-shop/event-shop.js",
            // An item that isn't owned says nothing; an owned one says Owned.
            "",
            "Owned",
            () => String(ola[311]).length === String(before).length + 2
        );
    } finally {
        ola[311] = before;
    }
});

/** Weekly Bosses with the right side of each skin in `keys` ("UI_c"). */
const openLockedSkins = async (keys) => {
    const tileNames = (root) => byClass(root, "press-tile__name").map(text);
    const root = await openPage(
        "src/ui/pages/world-2/weekly-bosses/weekly-bosses.js",
        (root) => pageRead(root) && tileNames(root).length > 4
    );
    // After the trophies and the game's own bar: the skins, in the order of their keys.
    const skins = Object.keys(game.gga.WeeklyBoss.h).filter((key) => key.startsWith("UI_"));
    const rows = [];
    for (const key of keys) rows.push(await opened(root, tileNames(root)[2 + skins.indexOf(key)]));
    return { root, rows };
};

test("weekly bosses: a skin switch flipped while another skin saves still saves", async () => {
    const weekly = game.gga.WeeklyBoss.h;
    const locked = Object.keys(weekly).filter((key) => key.startsWith("UI_") && Number(weekly[key]) === 0);
    try {
        const { rows } = await openLockedSkins(locked.slice(0, 2));
        await flipBothWhileFirstSaves(...rows);
        await until(() => rows.every(shown), "both skins to show their saves");
        assert.ok(
            locked.slice(0, 2).every((key) => Number(weekly[key]) === 1),
            "the game holds both"
        );
    } finally {
        for (const key of locked) weekly[key] = 0;
    }
});

test("slab: an item switch flipped while another item saves still saves", async () => {
    const before = [...game.gga.Cards[1]];
    try {
        await twoFlipsLand(
            "src/ui/pages/world-5/slab/slab.js",
            "",
            "Registered",
            () => game.gga.Cards[1].length === before.length + 2
        );
    } finally {
        game.gga.Cards[1] = before;
    }
});

test("menagerie: a switch flipped while another saves still saves", async () => {
    const menagerie = game.gga.Menagerie;
    const before = structuredClone(menagerie);
    try {
        menagerie[2].fill(0);
        const root = await openPage("src/ui/pages/world-7/menagerie/menagerie.js", pageRead);
        const tiles = byClass(root, "press-tile").filter((tile) => /Locked$/.test(text(tile)));
        const boxes = [];
        for (const tile of tiles.slice(0, 2))
            boxes.push((await pressOne(root, text(byClass(tile, "press-tile__name")[0]))).switches.Unlocked.box);
        const writes = holdEachWrite();
        try {
            const saves = boxes.map((box) => box.listeners.change({ target: { checked: true } }));
            await until(() => writes.held() === 1, "the first save to reach the game");
            writes.all();
            await Promise.all(saves);
        } finally {
            writes.all();
        }
        assert.deepEqual([...menagerie[2]].slice(0, 3), [1, 1, 0], "the game holds both");
        await until(() => boxes.every((box) => box.attributes.checked), "both switches to show it");
    } finally {
        menagerie.splice(0, menagerie.length, ...before);
    }
});

test("history: a save while two actions wait isn't named after the newest click", async () => {
    const changeLog = await importRepo("src/ui/services/changeLog.js");
    const store = (await importRepo("src/ui/state/store.js")).default;
    const root = globalThis.document.createElement("div");
    changeLog.startChangeLog(store.app, root);
    // The character pick field (the test DOM has no closest(), so the click's target answers it for the log).
    const pickRow = { getAttribute: (name) => (name === "data-change-label" ? "Character pick" : null) };
    const page = { closest: (selector) => (selector.includes("data-change-label") ? pickRow : null) };
    let finishA;
    let finishB;
    changeLog.withAction({}, () => new Promise((resolve) => (finishA = resolve)));
    root.listeners.pointerdown({ target: page }); // a click on another control while the first save waits
    changeLog.withAction({}, () => new Promise((resolve) => (finishB = resolve)));
    try {
        const { action } = await changeLog.startChange(["OptionsListAccount[1]"]);
        assert.equal(action.label, "", "not named after the pick");
    } finally {
        finishA();
        finishB();
    }
});

test("bribes: Pay all keeps its button's click even when another control is clicked while it reads", async () => {
    const changeLog = await importRepo("src/ui/services/changeLog.js");
    const store = (await importRepo("src/ui/state/store.js")).default;
    try {
        resetBribes();
        const page = await openPage(BRIBES, (root) => pageRead(root) && rowNamed(root, "Mandatory Fire Sale"));
        const root = globalThis.document.createElement("div");
        root.append(page);
        changeLog.startChangeLog(store.app, root);
        const other = switchOf(await opened(page, "Sleeping on the Job"));
        const payAll = buttonNamed(page, "Pay all for free");
        const before = changeLog.lastBulkAction.val;
        root.listeners.pointerdown({ target: payAll });
        const done = click(payAll);
        // While Pay all reads the game, the player clicks another row's switch (without flipping it yet).
        root.listeners.pointerdown({ target: other });
        await done;
        await until(() => changeLog.lastBulkAction.val !== before, "Pay all to log its action");
        const { action } = changeLog.lastBulkAction.val;
        // (The test DOM has no closest(), so the action's label can't be read here; its anchor shows whose click it kept.)
        assert.equal(action.anchor, payAll, "its Undo all sits beside the button");
    } finally {
        resetBribes();
    }
});

for (const [name, file, list, index, off] of [
    ["event shop", "src/ui/pages/account/event-shop/event-shop.js", () => ola, 311, ""],
    ["slab", "src/ui/pages/world-5/slab/slab.js", () => game.gga.Cards, 1, ""],
]) {
    test(`${name}: a refused row save is said once, on the switch`, async () => {
        let restore = () => {};
        try {
            const [row] = await switchedOff(file, off);
            restore = refuseWrites(list(), index);
            await flip(row, true);
            await until(() => wordsOf(row) !== off, "the switch to say why");
            assert.equal(wordsOf(row), "game kept old value", "one value: it landed or it didn't");
            assert.equal(rowStatusOf(row), "", "the row doesn't also announce the failure");
        } finally {
            restore();
        }
    });
}

// ---- Round 2 (PR #108 at b471846) ----

// Hold each write until let through one at a time with `next()`; `all()` lets the rest through.
const holdEachWrite = () => {
    const realFetch = globalThis.fetch;
    const waiting = [];
    let open = false;
    let held = 0;
    globalThis.fetch = async (url, options) => {
        if (!open && String(url).includes("/write")) {
            held++;
            await new Promise((resolve) => waiting.push(resolve));
        }
        return realFetch(url, options);
    };
    return {
        held: () => held,
        next: () => waiting.shift()?.(),
        all: () => {
            open = true;
            globalThis.fetch = realFetch;
            while (waiting.length) waiting.shift()();
        },
    };
};
const switchLabelOf = (row) => byClass(row, "state-switch")[0];
const switchStatusOf = (row) => text(byClass(switchLabelOf(row), "account-write-feedback")[0]);
const shown = (row) => switchOf(row).attributes.checked; // what the box shows (VanJS writes the binding here)
// Start the change log on `page`; `done()` puts the menu back where it was, so later tests don't start elsewhere.
const cleanups = [];
// Last registered, first undone: a refusal comes off before the value it guarded is put back.
const runCleanups = async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
};
const startLog = async (page) => {
    const changeLog = await importRepo("src/ui/services/changeLog.js");
    const store = (await importRepo("src/ui/state/store.js")).default;
    const root = globalThis.document.createElement("div");
    root.append(page);
    changeLog.startChangeLog(store.app, root);
    const { activeTab, menuWorld, menuPage } = store.app;
    const done = () => Object.assign(store.app, { activeTab, menuWorld, menuPage });
    return { changeLog, store, root, done };
};

test("killroy: while a later flip waits, the box shows that flip, not the state the first save left", async () => {
    const writes = holdEachWrite();
    try {
        ola[115] = 0;
        const { row } = await openAirhorn();
        const save = flip(row, true);
        await until(() => writes.held() === 1, "the On save to reach the game");
        void flip(row, false); // asked for while On saves
        writes.next(); // On lands
        await until(() => writes.held() === 2, "the Off save to reach the game");
        assert.equal(shown(row), false, "the box shows the Off still to come");
        writes.all();
        await save;
        assert.equal(ola[115], 0);
        assert.equal(switchOf(row).checked, false);
    } finally {
        writes.all();
        ola[115] = 0;
    }
});

test("killroy: an old failure goes once the game holds something else, and stays gone", async () => {
    let restore = () => {};
    try {
        ola[115] = 0;
        const { root, row } = await openAirhorn();
        restore = refuseWrites(ola, 115);
        await flip(row, true);
        restore();
        restore = () => {};
        assert.equal(whyNot(row), "game kept old value");
        const refresh = buttonNamed(root, "Refresh");
        ola[115] = 1; // changed elsewhere (in the game, or a bulk action)
        await click(refresh);
        await until(() => shown(row) === true, "the switch to show the new state");
        ola[115] = 0; // and back
        await click(refresh);
        await until(() => shown(row) === false, "the second refresh");
        assert.equal(whyNot(row), "", "the old failure stays gone");
    } finally {
        restore();
        ola[115] = 0;
    }
});

test("islands: the switch reads out saving and saved", async () => {
    const writes = holdEachWrite();
    const before = ola[169];
    try {
        const root = await openPage(
            "src/ui/pages/world-2/islands/islands.js",
            (root) => pageRead(root) && rowNamed(root, "Trash Island")
        );
        const row = await opened(root, "Trash Island");
        const save = flip(row, !shown(row));
        await until(() => writes.held() === 1, "the save to reach the game");
        await until(() => switchStatusOf(row) === "Saving…", "the switch to say it is saving");
        writes.all();
        await save;
        await until(() => switchStatusOf(row) === "Saved", "the switch to say it saved");
    } finally {
        writes.all();
        ola[169] = before;
    }
});

test("bribes: a row flip that Pay all already covered claims no save", async () => {
    const writes = holdEachWrite();
    try {
        resetBribes();
        const root = await openPage(BRIBES, (root) => pageRead(root) && rowNamed(root, "Mandatory Fire Sale"));
        const row = rowNamed(root, "Mandatory Fire Sale");
        const bulk = click(buttonNamed(root, "Pay all for free"));
        await until(() => writes.held() === 1, "Pay all to reach the game");
        const rowSave = flip(row, true); // waits behind Pay all, which turns it on
        writes.all();
        await Promise.all([bulk, rowSave]);
        assert.equal(bribes()[2], 1);
        assert.equal(rowStatusOf(row), "", "nothing to save, so no SAVED");
        assert.doesNotMatch(classes(row), /account-row--success/);
    } finally {
        writes.all();
        resetBribes();
    }
});

test("event shop: Own all keeps its button's action through the queue", async () => {
    const before = ola[311];
    try {
        const page = await openPage(
            "src/ui/pages/account/event-shop/event-shop.js",
            (root) => pageRead(root) && byClass(root, "press-tile").length > 1
        );
        const { changeLog, done } = await startLog(page);
        cleanups.push(done);
        const ownAll = buttonNamed(page, "Own all");
        const logged = changeLog.lastBulkAction.val;
        await click(ownAll); // only adds, so it runs on one press
        await until(() => changeLog.lastBulkAction.val !== logged, "Own all to log its action");
        assert.equal(changeLog.lastBulkAction.val.action.anchor, ownAll, "its Undo all sits beside the button");
    } finally {
        await runCleanups();
        ola[311] = before;
    }
});

test("bribes: a queued save is logged on the page it was asked for on, after the player moved on", async () => {
    const writes = holdEachWrite();
    try {
        resetBribes();
        const page = await openPage(BRIBES, (root) => pageRead(root) && rowNamed(root, "Sleeping on the Job"));
        const { changeLog, store, done } = await startLog(page);
        cleanups.push(done);
        store.openMenu({ view: "PAGES" });
        store.openMenu({ world: 1 });
        const askedOn = changeLog.currentPlace();
        const logged = changeLog.lastBulkAction.val;
        const [one, two] = [await opened(page, "Mandatory Fire Sale"), await opened(page, "Sleeping on the Job")];
        const first = flip(one, true);
        await until(() => writes.held() === 1, "the first save to reach the game");
        const second = flip(two, true); // waits its turn
        store.openMenu({ view: "HISTORY" }); // the player moves on before it runs
        assert.notEqual(changeLog.currentPlace().view, askedOn.view);
        writes.all();
        await Promise.all([first, second]);
        await until(() => changeLog.lastBulkAction.val !== logged, "the saves to be logged");
        assert.deepEqual(changeLog.lastBulkAction.val.action.place, askedOn, "logged where it was asked for");
    } finally {
        await runCleanups();
        writes.all();
        resetBribes();
    }
});

const saveWordsOf = (row) => text(byClass(row, "save-state__label")[0]);
const levelFieldOf = (row) => elements(row).find((node) => node.nodeName === "input" && node !== switchOf(row));
const typeLevel = (row, value) => {
    const field = levelFieldOf(row);
    field.value = String(value);
    field.listeners.input({ target: field });
    return field;
};
const exalted = () => game.gga.Compass[4].includes("_0");
// A level and a switch that share one row (renderExtraActions' `run`), as Bubbles' Prisma does: here over a stamp's level
// and its exalted code, both put back afterwards.
const openStampA1 = async () => {
    const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
    const { ClampedLevelRow } = await importRepo("src/ui/components/views/account/ClampedLevelRow.js");
    const { StateSwitch } = await importRepo("src/ui/components/views/account/components/StateSwitch.js");
    const { writeManyVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
    const { gga } = await importRepo("src/ui/services/api.js");
    const levels = game.gga.StampLevel[0];
    const before = { level: levels[0], exalted: [...game.gga.Compass[4]] };
    cleanups.push(() => {
        levels[0] = before.level;
        game.gga.Compass[4] = before.exalted;
    });
    assert.equal(exalted(), false, "Sword Stamp starts Not exalted");
    const level = van.state(before.level);
    const isExalted = van.state(false);
    const read = async () => {
        isExalted.val = (await gga("Compass[4]")).includes("_0");
    };
    const setExalted = async (on) => {
        try {
            const now = await gga("Compass[4]");
            const next = on ? [...now, "_0"] : now.filter((code) => code !== "_0");
            await writeManyVerified([{ path: "Compass[4]", value: next, expect: now }]);
        } finally {
            await read();
        }
    };
    const { button, div, span } = van.tags;
    const row = ClampedLevelRow({
        valueState: level,
        max: Infinity,
        write: async (next) => {
            await writeManyVerified([{ path: "StampLevel[0][0]", value: next }]);
            return next;
        },
        renderInfo: () => span({ class: "account-row__name" }, "Sword Stamp"),
        renderExtraActions: ({ run }) => [
            StateSwitch({
                checked: isExalted,
                words: ["Exalted", ""],
                name: "Sword Stamp exalted",
                ownStatus: true,
                onFlip: (on) => run(() => setExalted(on), "switch"),
            }),
        ],
    });
    return { root: div(button({ onclick: read }, "Refresh"), row), row, levels, before: before.level };
};
// Log the game requests in order ("switch read", "level write", …); the first that `holdIf` picks waits for
// `release()`, and "held answered" is logged once the game answers it. `levels` lists the stamp levels written.
// Its cleanup lets the held request go and waits for it, and for what `track()` was given, before the fixture is
// put back (cleanups registered before it run after it).
const watchRequests = (holdIf) => {
    const realFetch = globalThis.fetch;
    const log = [];
    const bodies = []; // each request as "url body", in the same order as `log`
    const levels = [];
    const started = [];
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let held = 0;
    globalThis.fetch = async (url, options) => {
        const body = String(options?.body ?? "");
        const name = body.includes("Compass[4]") ? "switch" : body.includes("StampLevel") ? "level" : "other";
        const isWrite = String(url).includes("/write");
        log.push(`${name} ${isWrite ? "write" : "read"}`);
        bodies.push(`${url} ${body}`);
        if (isWrite && name === "level")
            levels.push(JSON.parse(body).writes.find((write) => write.path.includes("StampLevel[")).value);
        if (!holdIf(String(url), body) || held++ > 0) return realFetch(url, options);
        const answered = gate.then(() => realFetch(url, options));
        started.push(answered);
        const response = await answered;
        log.push("held answered");
        bodies.push("held answered");
        return response;
    };
    cleanups.push(async () => {
        release();
        await Promise.allSettled(started);
        globalThis.fetch = realFetch;
    });
    const track = (operation) => (started.push(operation), operation);
    return { log, bodies, levels, held: () => held > 0, release, track };
};
const isLevelWrite = (url, body) => url.includes("/write") && body.includes("StampLevel");
// The switch asked the game something, and only once the held request was answered.
const switchStartedAfterHeld = (log) => {
    const answered = log.indexOf("held answered");
    const firstSwitch = log.findIndex((entry) => entry.startsWith("switch"));
    assert.ok(firstSwitch >= 0, "the switch saved");
    assert.ok(answered >= 0 && firstSwitch > answered, `the switch waited: ${log.join(", ")}`);
};

test("a level and a switch in one row: leaving a level field for the row's switch saves the level", async () => {
    try {
        const { row, levels, before } = await openStampA1();
        const field = typeLevel(row, before + 1);
        row.listeners.focusout({ currentTarget: row, target: field, relatedTarget: switchOf(row) });
        await until(() => levels[0] === before + 1, "the level to save");
    } finally {
        await runCleanups();
    }
});

test("a level and a switch in one row: a switch flipped while the level saves waits for it, and says its own failure", async () => {
    try {
        const { row, levels, before } = await openStampA1();
        cleanups.push(refuseWrites(game.gga.Compass, 4));
        const requests = watchRequests(isLevelWrite);
        const field = typeLevel(row, before + 1);
        row.listeners.focusout({ currentTarget: row, target: field, relatedTarget: switchOf(row) });
        await until(requests.held, "the level's write to reach the game");
        const flipped = requests.track(flip(row, true));
        requests.release();
        await flipped;
        await until(() => levels[0] === before + 1 && saveWordsOf(row) !== "saving…", "both saves to end");
        switchStartedAfterHeld(requests.log);
        assert.equal(wordsOf(row), "game kept old value", "the switch says why it wasn't saved");
        assert.equal(saveWordsOf(row), "saved", "once: the row keeps the level's ✓");
    } finally {
        await runCleanups();
    }
});

test("a level and a switch in one row: a refused level stays said when the switch flipped behind it saves; the switch says its ✓", async () => {
    try {
        const { row, levels, before } = await openStampA1();
        cleanups.push(refuseWrites(levels, 0));
        const field = typeLevel(row, before + 1);
        row.listeners.focusout({ currentTarget: row, target: field, relatedTarget: switchOf(row) });
        await flip(row, true); // waits for the level's save, then saves
        await until(() => exalted() && saveWordsOf(row) !== "saving…", "both saves to end");
        assert.equal(saveWordsOf(row), "game kept old value", "the switch's ✓ doesn't hide the unsaved level");
        assert.equal(field.value, String(before + 1), "the typed level is still there to fix");
        assert.equal(switchStatusOf(row), "Saved", "the switch reads out its own save");
    } finally {
        await runCleanups();
    }
});

// #111: the switch says its own save, so a level fixed while it saves keeps one steady reason until the level saves.
test("a level and a switch in one row: a level fixed while the switch saves shows its ✓ once it saves, not the old reason", async () => {
    try {
        const { row, levels, before } = await openStampA1();
        let field = typeLevel(row, -5);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        await until(() => saveWordsOf(row) === "min 0", "the level's reason");
        const requests = watchRequests((url, body) => url.includes("/write") && body.includes("Compass[4]"));
        const flipped = requests.track(flip(row, true));
        await until(requests.held, "the switch's write to reach the game");
        field = typeLevel(row, before + 1);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} }); // waits behind the switch
        const saved = requests.track(
            until(() => levels[0] === before + 1 && saveWordsOf(row) === "saved", "the fixed level to save")
        );
        assert.equal(saveWordsOf(row), "min 0", "the reason stays while the switch saves");
        requests.release();
        await Promise.all([flipped, saved]);
        assert.equal(wordsOf(row), "Exalted");
    } finally {
        await runCleanups();
    }
});

test("a level and a switch in one row: a switch's save is read out once, by the switch", async () => {
    try {
        const { row } = await openStampA1();
        const requests = watchRequests((url, body) => url.includes("/write") && body.includes("Compass[4]"));
        const flipped = requests.track(flip(row, true));
        await until(() => requests.held() && switchStatusOf(row) === "Saving…", "the switch to say it's saving");
        assert.equal(saveWordsOf(row), "", "the row doesn't say saving… too");
        requests.release();
        await flipped;
        await until(() => switchStatusOf(row) === "Saved", "the switch to say it saved");
        assert.equal(saveWordsOf(row), "", "the row doesn't say saved too");
    } finally {
        await runCleanups();
    }
});

test("a level and a switch in one row: the switch's Saved goes after as long as the row's ✓ stays", async () => {
    const { SUCCESS_MS } = await importRepo("src/ui/components/views/account/autoSave.js");
    try {
        const { row } = await openStampA1();
        await flip(row, true);
        await until(() => switchStatusOf(row) === "Saved", "the switch to say it saved");
        await until(() => switchStatusOf(row) === "", "Saved to go", SUCCESS_MS + 3000);
    } finally {
        await runCleanups();
    }
});

test("a level and a switch in one row: a level committed after a switch flip saves after the flip", async () => {
    try {
        const { row, levels, before } = await openStampA1();
        const requests = watchRequests(isLevelWrite);
        let field = typeLevel(row, before + 1);
        row.listeners.focusout({ currentTarget: row, target: field, relatedTarget: switchOf(row) });
        await until(requests.held, "the first level's write to reach the game");
        const flipped = requests.track(flip(row, true));
        field = typeLevel(row, before + 2);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        requests.release();
        await flipped;
        await until(() => levels[0] === before + 2, "the second level to save");
        const writes = requests.log.filter((entry) => entry.endsWith("write"));
        assert.deepEqual(writes, ["level write", "switch write", "level write"]);
    } finally {
        await runCleanups();
    }
});

test("a level and a switch in one row: a level committed after a flip doesn't save before it, even while an earlier save repeats", async () => {
    try {
        const { row, levels, before } = await openStampA1();
        const requests = watchRequests(isLevelWrite);
        const commit = (value) => {
            const field = typeLevel(row, value);
            row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        };
        commit(before + 1);
        await until(requests.held, "the first level's write to reach the game");
        commit(before + 2); // joins the running save
        const flipped = requests.track(flip(row, true));
        commit(before + 3); // after the flip: its own turn
        requests.release();
        await flipped;
        await until(() => levels[0] === before + 3, "the last level to save");
        assert.deepEqual(requests.levels, [before + 1, before + 2, before + 3]);
        const writes = requests.log.filter((entry) => entry.endsWith("write"));
        assert.deepEqual(writes, ["level write", "level write", "switch write", "level write"]);
    } finally {
        await runCleanups();
    }
});

test("a level and a switch in one row: a switch's failure is said on the switch, so the level saved after it shows its ✓", async () => {
    try {
        const { row, levels, before } = await openStampA1();
        const restore = refuseWrites(game.gga.Compass, 4);
        cleanups.push(restore);
        await flip(row, true);
        await until(() => wordsOf(row) === "game kept old value", "the switch's failure, on the switch");
        assert.equal(saveWordsOf(row), "", "said once");

        const field = typeLevel(row, before + 1);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        await until(() => saveWordsOf(row) === "saved", "the level's ✓");
        assert.equal(levels[0], before + 1);
        assert.equal(wordsOf(row), "game kept old value", "the switch still says its failure");
        assert.equal(byClass(row, "save-state__undo")[0].attributes.hidden, false, "Undo for the level");

        restore();
        await flip(row, true);
        await until(() => wordsOf(row) === "Exalted", "the switch's own ✓ to take its failure back");
    } finally {
        await runCleanups();
    }
});

test("a level and a switch in one row: a switch's old failure goes once a refresh shows the game holds something else", async () => {
    try {
        const { root, row } = await openStampA1();
        const restore = refuseWrites(game.gga.Compass, 4);
        cleanups.push(restore);
        await flip(row, true);
        await until(() => wordsOf(row) === "game kept old value", "the switch's failure");
        restore();
        game.gga.Compass[4] = [...game.gga.Compass[4], "_0"]; // exalted elsewhere (in the game, say)
        click(buttonNamed(root, "Refresh"));
        await until(() => wordsOf(row) === "Exalted", "the refresh to show the game's state");
        assert.equal(saveWordsOf(row), "");
    } finally {
        await runCleanups();
    }
});

test("a level and a switch in one row: a switch flip offers no Undo (#81); a refused Undo is said once, and the next save's ✓ follows it", async () => {
    try {
        const { row, levels, before } = await openStampA1();
        const undoButton = byClass(row, "save-state__undo")[0];
        // The flip's save is tagged as the switch's ("switch"), so it offers none: flipping again undoes it.
        await flip(row, true);
        await until(exalted, "the flip");
        await new Promise((resolve) => setTimeout(resolve, 30));
        assert.notEqual(undoButton.attributes.hidden, false, "no Undo after a switch");

        let field = typeLevel(row, before + 1);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        await until(() => levels[0] === before + 1 && undoButton.attributes.hidden === false, "the level's Undo");
        const allowWrites = refuseWrites(levels, 0);
        cleanups.push(allowWrites);
        await undoButton.listeners.click();
        await until(() => !["", "saving…", "saved"].includes(saveWordsOf(row)), "the refusal");
        allowWrites();

        field = typeLevel(row, before + 2);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        await until(() => levels[0] === before + 2, "the level to save");
        await until(() => saveWordsOf(row) === "saved", "the level's ✓");
    } finally {
        await runCleanups();
    }
});

test("a level and a switch in one row: a switch flipped while Undo runs waits for it", async () => {
    try {
        const { row, levels, before } = await openStampA1();
        const field = typeLevel(row, before + 1);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        const undoButton = byClass(row, "save-state__undo")[0];
        await until(() => levels[0] === before + 1 && undoButton.attributes.hidden === false, "the save's Undo");

        const requests = watchRequests(isLevelWrite); // the undo's write
        const undone = requests.track(undoButton.listeners.click());
        await until(requests.held, "the undo's write to reach the game");
        const flipped = requests.track(flip(row, true));
        requests.release();
        await Promise.all([undone, flipped]);
        switchStartedAfterHeld(requests.log);
        assert.equal(levels[0], before);
        assert.ok(exalted());
    } finally {
        await runCleanups();
    }
});

// ---- Emperor ----

const EMPEROR = "src/ui/pages/world-6/emperor/emperor.js";
// Emperor with some showdowns won, its progress and base rewards put back afterwards.
const openEmperor = async () => {
    const ola = game.gga.OptionsListAccount;
    const before = { progress: ola[369], cache: JSON.stringify(game.gga.DNSM.h.EmperorBon) };
    cleanups.push(() => {
        ola[369] = before.progress;
        game.gga.DNSM.h.EmperorBon = JSON.parse(before.cache);
    });
    if (!(Number(ola[369]) > 0)) ola[369] = 5;
    // The entries row says its tries a day once the game is read.
    const root = await openPage(EMPEROR, (root) => /\+\d+ a day/.test(text(root)));
    const row = byClass(root, "account-row").find((node) => text(node).includes("Showdowns won"));
    const button = (label) => elements(row).find((node) => node.nodeName === "button" && text(node).trim() === label);
    return {
        ola,
        progress: ola[369],
        row,
        field: elements(row).find((node) => node.nodeName === "input"),
        reset: button("Reset"),
        resetThem: button("Reset them"),
    };
};
const typeProgress = (row, field, value) => {
    field.value = String(value);
    field.listeners.input({ target: field });
    row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
};
const shows = (node) =>
    !(typeof node.attributes.hidden === "function" ? node.attributes.hidden() : node.attributes.hidden);

test("emperor: Reset asks in place first; a double-click only asks, and Reset them answers", async () => {
    try {
        const { ola, progress, row, reset, resetThem } = await openEmperor();
        await Promise.all([click(reset), click(reset)]);
        assert.equal(ola[369], progress, "nothing reset");
        assert.ok(text(row).includes(`Reset ${progress} showdowns won to 0?`), "the row asks");
        assert.ok(shows(resetThem), "the answer shows in the row");
        await click(resetThem);
        await until(() => ola[369] === 0, "the reset");
        assert.ok(shows(reset), "Reset is back");
    } finally {
        await runCleanups();
    }
});

test("emperor: Cancel drops Reset's question and saves nothing", async () => {
    try {
        const { ola, progress, row, reset } = await openEmperor();
        await click(reset);
        const cancel = elements(row).find((node) => node.nodeName === "button" && text(node).trim() === "Cancel");
        await click(cancel);
        assert.ok(shows(reset));
        assert.doesNotMatch(text(row), /Reset \d+ showdowns/);
        assert.equal(ola[369], progress);
    } finally {
        await runCleanups();
    }
});

test("emperor: Reset asking first leaves the field's failure; Reset them saving takes it back", async () => {
    try {
        const { ola, progress, row, field, reset, resetThem } = await openEmperor();
        const restore = refuseWrites(ola, 369);
        cleanups.push(restore);
        typeProgress(row, field, progress + 1);
        await until(() => saveWordsOf(row) === "game kept old value", "the field's failure");

        await click(reset); // only asks
        assert.equal(saveWordsOf(row), "game kept old value", "the typed value is still unsaved");

        restore();
        await click(resetThem); // answers
        await until(() => ola[369] === 0, "the reset");
        await until(() => saveWordsOf(row) === "saved", "Reset's ✓");
    } finally {
        await runCleanups();
    }
});

test("emperor: Reset them while the typed progress saves waits its turn and keeps that save's History action whole", async () => {
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    try {
        const { ola, progress, row, field, reset, resetThem } = await openEmperor();
        // Hold the progress save's first write, so Reset is answered while that save runs.
        const requests = watchRequests(
            (url, body) => url.includes("/write") && body.includes("OptionsListAccount[369]")
        );
        typeProgress(row, field, progress + 1);
        await until(requests.held, "the progress write to reach the game");
        await click(reset);
        const clicked = requests.track(click(resetThem)); // waits its turn
        requests.release();
        await clicked;
        await until(() => ola[369] === 0, "the reset after the typed save");
        const { actions } = await fetchChanges();
        const saved = actions.find((action) =>
            action.entries.some((entry) => entry.path === "OptionsListAccount[369]" && entry.after === progress + 1)
        );
        assert.deepEqual(
            saved.entries.map((entry) => entry.path).sort(),
            ["DNSM.h.EmperorBon", "OptionsListAccount[369]"],
            "progress and its base rewards are one action"
        );
    } finally {
        await runCleanups();
    }
});

test("emperor: a progress typed after Reset them is clicked saves after the reset", async () => {
    try {
        const { ola, progress, row, field, reset, resetThem } = await openEmperor();
        const requests = watchRequests(
            (url, body) => url.includes("/write") && body.includes("OptionsListAccount[369]")
        );
        typeProgress(row, field, progress + 1);
        await until(requests.held, "the first progress write to reach the game");
        await click(reset);
        const clicked = requests.track(click(resetThem)); // waits its turn
        typeProgress(row, field, progress + 3); // after Reset: its own turn
        requests.release();
        await clicked;
        await until(() => ola[369] === progress + 3, "the last typed value to save, after the reset");
    } finally {
        await runCleanups();
    }
});

// ---- Local review of 2ded019 ----

test("a level and a switch in one row: Escape drops a commit still waiting; the one already writing ends", async () => {
    try {
        const { row, levels, before } = await openStampA1();
        const requests = watchRequests(isLevelWrite);
        const commit = (value) => {
            const field = typeLevel(row, value);
            row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
            return field;
        };
        commit(before + 1);
        await until(requests.held, "the first level's write to reach the game");
        const field = commit(before + 2); // joins the running save
        row.listeners.keydown({ key: "Escape", target: field, preventDefault() {} });
        // The row's save is the operation: cleanup waits for it, so no level lands after the stamp is put back.
        const saved = requests.track(
            until(() => levels[0] === before + 1 && saveWordsOf(row) === "saved", "the first level's save to end")
        );
        requests.release();
        await saved;
        assert.deepEqual(requests.levels, [before + 1], "the commit Escape took back isn't saved");
        await until(() => field.attributes.value === String(before + 1), "the field to show what the game holds");
        row.listeners.focusout({ currentTarget: row, target: field, relatedTarget: null });
        await new Promise((resolve) => setTimeout(resolve, 100));
        assert.deepEqual(requests.levels, [before + 1], "leaving the field doesn't save the old level back");
    } finally {
        await runCleanups();
    }
});

test("a level and a switch in one row: a commit that joins a running save is logged on its own page after the player moved on", async () => {
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    try {
        const { root, row, levels, before } = await openStampA1();
        const { changeLog, store, done } = await startLog(root);
        cleanups.push(done);
        store.openMenu({ view: "PAGES" });
        store.openMenu({ world: 1 });
        const askedOn = changeLog.currentPlace();
        const requests = watchRequests(isLevelWrite);
        const commit = (value) => {
            const field = typeLevel(row, value);
            row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        };
        commit(before + 1);
        await until(requests.held, "the first level's write to reach the game");
        commit(before + 2); // joins the running save
        store.openMenu({ view: "HISTORY" }); // the player moves on before it runs
        const saved = requests.track(
            until(() => levels[0] === before + 2 && saveWordsOf(row) === "saved", "the second level to save")
        );
        requests.release();
        await saved;
        // The game holds the level before History logs it: wait for the commit's own entry.
        let second;
        for (let i = 0; i < 300 && !second; i++) {
            second = (await fetchChanges()).actions.find((action) =>
                action.entries.some((entry) => entry.path === "StampLevel[0][0]" && entry.after === before + 2)
            );
            if (!second) await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.ok(second, "the second level is in History");
        const { view, page } = second.place;
        assert.deepEqual({ view, page }, { view: askedOn.view, page: askedOn.page }, "logged where it was committed");
    } finally {
        await runCleanups();
    }
});

test("killroy: a failed flip the player already took back isn't said", async () => {
    const writes = holdEachWrite();
    let restore = () => {};
    try {
        ola[115] = 0;
        const { row } = await openAirhorn();
        restore = refuseWrites(ola, 115);
        const save = flip(row, true);
        await until(() => writes.held() === 1, "On to reach the game");
        void flip(row, false); // taken back while On saves; the game keeps Off
        writes.all();
        await save;
        await until(() => shown(row) === false, "the save to end");
        assert.equal(whyNot(row), "", "the game holds what was asked last");
    } finally {
        writes.all();
        restore();
        ola[115] = 0;
    }
});

// The game takes the write but its answer is lost on the way back, and with `forGood` it can't be asked for again
// either. `restore.lost()` counts the lost answers.
const loseAnswers = (path, { forGood = false } = {}) => {
    const realFetch = globalThis.fetch;
    let lost = 0;
    globalThis.fetch = async (url, options) => {
        const response = await realFetch(url, options);
        if (forGood && String(url).includes("/changes/answer")) throw new TypeError("connection lost");
        if (!String(url).includes("/write") || !String(options?.body).includes(path)) return response;
        lost++;
        throw new TypeError("connection lost");
    };
    return Object.assign(() => (globalThis.fetch = realFetch), { lost: () => lost });
};

test("slab: a registration whose answer was lost, but which the game kept, isn't said as failed", async () => {
    const before = [...game.gga.Cards[1]];
    let restore = () => {};
    try {
        const root = await openPage(
            "src/ui/pages/world-5/slab/slab.js",
            (root) => pageRead(root) && byClass(root, "state-switch").length > 1
        );
        const row = byClass(root, "account-row").find((row) => switchOf(row) && wordsOf(row) === "");
        restore = loseAnswers("Cards[1]");
        await flip(row, true);
        await until(() => wordsOf(row) !== "", "the save to end");
        assert.equal(restore.lost(), 1, "the write's answer was lost");
        assert.equal(game.gga.Cards[1].length, before.length + 1, "the game kept it");
        assert.equal(wordsOf(row), "Registered", "read back, not said as failed");
    } finally {
        restore();
        game.gga.Cards[1] = before;
    }
});

test("account options: an on/off save whose answer was lost shows what the game holds", async () => {
    const index = 690;
    let restore = () => {};
    try {
        ola[index] = true;
        const { AccountOptionsTab } = await importRepo("src/ui/components/views/account/AccountOptionsTab.js");
        const root = AccountOptionsTab();
        const optionRow = () => elements(root).find((node) => node.attributes["data-index"] === index);
        await until(() => optionRow() && switchOf(optionRow()), "Account Options to load");
        const row = optionRow();
        restore = loseAnswers(`OptionsListAccount[${index}]`);
        await flip(row, false);
        assert.equal(restore.lost(), 1, "the write's answer was lost");
        assert.equal(ola[index], false, "the game kept Off");
        await until(() => wordsOf(row) === "Off", "the switch to show Off, read back");
        assert.equal(saveWordsOf(row), "saved", "read back, not said as failed");
        // The save landed, so History has it once, with the value from before it.
        const { fetchChanges } = await importRepo("src/ui/services/api.js");
        const logged = (await fetchChanges()).actions
            .flatMap((action) => action.entries)
            .filter((entry) => entry.path === `OptionsListAccount[${index}]`);
        assert.deepEqual(
            logged.map(({ before, after }) => ({ before, after })),
            [{ before: true, after: false }],
            "one History entry"
        );
    } finally {
        restore();
        ola[index] = (index * 13) % 50;
    }
});

// #191: every page save reads the game again when its answer is lost. Forge Speed is a plain level row.
const FORGE = "src/ui/pages/world-1/forge/forge.js";
const openForgeSpeed = async () => {
    const levels = game.gga.FurnaceLevels;
    const before = levels[2];
    cleanups.push(() => (levels[2] = before));
    const root = await openPage(FORGE, (root) => pageRead(root) && rowNamed(root, "Forge Speed"));
    return { row: rowNamed(root, "Forge Speed"), levels, before };
};
// Forge Speed's History entries, newest first; `since` (an earlier call's list) leaves out the ones it had.
const forgeSpeedLogged = async (since = []) => {
    const { fetchChanges } = await importRepo("src/ui/services/api.js");
    const logged = (await fetchChanges()).actions
        .flatMap((action) => action.entries)
        .filter((entry) => entry.path === "FurnaceLevels[2]")
        .map(({ before, after }) => ({ before, after }));
    return logged.slice(0, logged.length - since.length);
};
const saveEnded = (row) => saveWordsOf(row) !== "saving…" && saveWordsOf(row) !== "";

test("forge: a level whose answer was lost, but which the game kept, says saved and is in History once", async () => {
    const restore = loseAnswers("FurnaceLevels[2]");
    try {
        const { row, levels, before } = await openForgeSpeed();
        const logged = await forgeSpeedLogged();
        const field = typeLevel(row, before + 1);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        await until(() => saveEnded(row), "the save to end");
        assert.equal(restore.lost(), 1, "the write's answer was lost");
        assert.equal(levels[2], before + 1, "the game kept it");
        assert.equal(saveWordsOf(row), "saved", "read back, not said as failed");
        assert.deepEqual(await forgeSpeedLogged(logged), [{ before, after: before + 1 }], "one History entry");
    } finally {
        restore();
        await runCleanups();
    }
});

test("forge: Escape during a save whose answer is lost shows the level the game kept", async () => {
    const restore = loseAnswers("FurnaceLevels[2]");
    const release = holdWrites(); // on top: the write waits, then its answer is lost
    try {
        const { row, levels, before } = await openForgeSpeed();
        const logged = await forgeSpeedLogged();
        const field = typeLevel(row, before + 1);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        await until(() => release.held() > 0, "the write to reach the game");
        row.listeners.keydown({ key: "Escape", target: field, preventDefault() {} });
        await until(() => field.attributes.value === String(before), "Escape to put the old level back");
        release();
        await until(() => saveEnded(row), "the save to end");
        assert.equal(restore.lost(), 1, "the write's answer was lost");
        assert.equal(levels[2], before + 1, "the game kept it");
        assert.equal(saveWordsOf(row), "saved", "read back, not said as failed");
        await until(() => field.attributes.value === String(before + 1), "the field to show what the game holds");
        assert.deepEqual(await forgeSpeedLogged(logged), [{ before, after: before + 1 }], "one History entry");
    } finally {
        release();
        restore();
        await runCleanups();
    }
});

test("forge: a level whose answer was lost and which the game didn't keep says so", async () => {
    const restore = loseAnswers("FurnaceLevels[2]");
    try {
        const { row, levels, before } = await openForgeSpeed();
        cleanups.push(refuseWrites(levels, 2));
        const logged = await forgeSpeedLogged();
        const field = typeLevel(row, before + 1);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        await until(() => saveEnded(row), "the save to end");
        assert.equal(restore.lost(), 1, "the write's answer was lost");
        assert.equal(levels[2], before, "the game kept the old level");
        assert.equal(saveWordsOf(row), "game kept old value", "said as failed, as if the answer had come");
        assert.deepEqual(await forgeSpeedLogged(logged), [], "nothing in History");
    } finally {
        restore();
        await runCleanups();
    }
});

// #112: with no read either, the row says failed and keeps the old level; it shows no unknown value.
test("forge: an answer lost for good, whose read-back fails too, says so and keeps the old level", async () => {
    const restore = loseAnswers("FurnaceLevels[2]", { forGood: true });
    const lostFetch = globalThis.fetch;
    // The read after the write fails too (the old values, read before it, still come).
    globalThis.fetch = async (url, options) =>
        restore.lost() && pathsRead(url, options?.body).some((path) => path.includes("FurnaceLevels[2]"))
            ? new Response(JSON.stringify({ error: "connection lost" }), {
                  status: 500,
                  headers: { "content-type": "application/json" },
              })
            : lostFetch(url, options);
    try {
        const { row, levels, before } = await openForgeSpeed();
        const logged = await forgeSpeedLogged();
        const field = typeLevel(row, before + 1);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        await until(() => saveEnded(row), "the save to end");
        assert.equal(levels[2], before + 1, "the game kept it, unseen");
        assert.equal(saveWordsOf(row), "No answer from the game. It may have saved.");
        assert.deepEqual(await forgeSpeedLogged(logged), [{ before, after: before + 1 }], "in History, for its Undo");
        row.listeners.keydown({ key: "Escape", target: field, preventDefault() {} });
        await until(
            () => field.attributes.value === String(before),
            "Escape to show the old level, not an unknown one"
        );
    } finally {
        globalThis.fetch = lostFetch;
        restore();
        await runCleanups();
    }
});

test("weekly bosses: a skin flipped while trophies save waits and saves", async () => {
    const weekly = game.gga.WeeklyBoss.h;
    const locked = Object.keys(weekly).filter((key) => key.startsWith("UI_") && Number(weekly[key]) === 0);
    const trophies = ola[188];
    try {
        const {
            root,
            rows: [skin],
        } = await openLockedSkins(locked.slice(0, 1));
        const trophyRow = byClass(await opened(root, "Trophies"), "press-field")[0];
        const field = elements(trophyRow).find((node) => node.nodeName === "input");
        const requests = watchRequests(
            (url, body) => url.includes("/write") && body.includes("OptionsListAccount[188]")
        );
        field.value = String(Number(trophies) + 1);
        field.listeners.input({ target: field });
        trophyRow.listeners.keydown({ key: "Enter", target: field, preventDefault() {} });
        await until(requests.held, "the trophy write to reach the game");
        const flipped = requests.track(flip(skin, true));
        requests.release();
        await flipped;
        assert.equal(locked.filter((key) => Number(weekly[key]) === 1).length, 1, "the skin saved");
        const answered = requests.bodies.findIndex((entry) => entry === "held answered");
        const skinWrite = requests.bodies.findIndex(
            (entry) => entry.includes("/write") && entry.includes("WeeklyBoss.h.UI_")
        );
        assert.ok(answered >= 0 && skinWrite > answered, "the skin's write waited for the trophies' answer");
    } finally {
        await runCleanups();
        for (const key of locked) weekly[key] = 0;
        ola[188] = trophies;
    }
});

test("a level row with no cap (max null or empty) shows no cap", async () => {
    const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
    const { ClampedLevelRow } = await importRepo("src/ui/components/views/account/ClampedLevelRow.js");
    for (const max of [null, ""]) {
        const row = ClampedLevelRow({ valueState: van.state(3), max, write: async (value) => value, name: "Test" });
        const cap = byClass(row, "number-input__cap")[0];
        assert.ok(!cap || cap.attributes.hidden, `max ${JSON.stringify(max)}`);
    }
});

test("a level and a switch in one row: a queued commit that changes nothing leaves a newer typed level in the field", async () => {
    try {
        const { row, levels, before } = await openStampA1();
        const requests = watchRequests((url, body) => url.includes("/write") && body.includes("Compass[4]"));
        const flipped = requests.track(flip(row, true));
        await until(requests.held, "the switch's write to reach the game");
        const field = levelFieldOf(row);
        row.listeners.keydown({ key: "Enter", target: field, preventDefault() {} }); // the level as stored: waits
        typeLevel(row, before + 2); // typed while that commit waits, not committed
        requests.release();
        await flipped;
        await until(() => switchStatusOf(row) === "Saved", "the switch's save to end");
        await until(() => saveWordsOf(row) !== "saving…", "the queued commit to run");
        assert.equal(String(field.attributes.value), String(before + 2), "the newer draft is still there");
        assert.equal(levels[0], before, "and not saved early");
    } finally {
        await runCleanups();
    }
});

test("a save that failed part-way says some changes may have applied, not that the game kept the old value", async () => {
    const { saveFailureReason } = await importRepo("src/ui/components/views/account/autoSave.js");
    assert.equal(
        saveFailureReason(new Error("Some changes may have applied. Write mismatch at BribeStatus[5]")),
        "some changes may have applied"
    );
    assert.equal(saveFailureReason(new Error("Write mismatch at BribeStatus[2]")), "game kept old value");
});

// ---- Round 3 (second read of 0a4de92) ----

test("bribes: a switch's queued second flip is logged on its page after the player moved on", async () => {
    const writes = holdEachWrite();
    try {
        resetBribes();
        const page = await openPage(BRIBES, (root) => pageRead(root) && rowNamed(root, "Mandatory Fire Sale"));
        const { changeLog, store, done } = await startLog(page);
        cleanups.push(done);
        store.openMenu({ view: "PAGES" });
        store.openMenu({ world: 1 });
        const askedOn = changeLog.currentPlace();
        const row = rowNamed(page, "Mandatory Fire Sale");
        const first = flip(row, true);
        await until(() => writes.held() === 1, "On to reach the game");
        void flip(row, false); // waits in the switch, then queues again on the page
        store.openMenu({ view: "HISTORY" });
        writes.next();
        await until(() => writes.held() === 2, "Off to reach the game");
        const logged = changeLog.lastBulkAction.val;
        writes.all();
        await first;
        await until(() => changeLog.lastBulkAction.val !== logged, "Off to be logged");
        assert.equal(bribes()[2], 0);
        assert.deepEqual(changeLog.lastBulkAction.val.action.place, askedOn, "logged on Bribes, not History");
    } finally {
        await runCleanups();
        writes.all();
        resetBribes();
    }
});

test("bribes: a row flip that Unpay all already covered claims no save", async () => {
    const writes = holdEachWrite();
    try {
        resetBribes(); // the first two are paid
        const root = await openPage(BRIBES, (root) => pageRead(root) && rowNamed(root, "Insider Trading"));
        const row = rowNamed(root, "Insider Trading");
        const unpayAll = buttonNamed(root, "Unpay all");
        await click(unpayAll); // asks first
        const bulk = click(byClass(root, "tabbed-list__yes")[0]); // confirmed
        await until(() => writes.held() === 1, "Unpay all to reach the game");
        const rowSave = flip(row, false); // waits behind Unpay all, which turns it off
        writes.all();
        await Promise.all([bulk, rowSave]);
        assert.equal(bribes()[0], 0);
        assert.equal(rowStatusOf(row), "", "nothing to save, so no SAVED");
        assert.doesNotMatch(classes(row), /account-row--success/);
    } finally {
        writes.all();
        resetBribes();
    }
});

test("weekly bosses: a skin switch reads out saving and saved", async () => {
    const writes = holdEachWrite();
    const weekly = game.gga.WeeklyBoss.h;
    const locked = Object.keys(weekly).filter((key) => key.startsWith("UI_") && Number(weekly[key]) === 0);
    try {
        const {
            rows: [row],
        } = await openLockedSkins(locked.slice(0, 1));
        const save = flip(row, true);
        await until(() => writes.held() === 1, "the save to reach the game");
        await until(() => switchStatusOf(row) === "Saving…", "the switch to say it is saving");
        writes.all();
        await save;
        await until(() => switchStatusOf(row) === "Saved", "the switch to say it saved");
    } finally {
        writes.all();
        for (const key of locked) weekly[key] = 0;
    }
});

// Research › Observations: the Unlocked switch is a setting on its line, saved on flip; the fields save on their own.
const OBSERVATIONS = "src/ui/pages/world-7/research/observations.js";
const research = () => game.gga.Research;
const openTile = async () => {
    const root = await openPage(OBSERVATIONS, (root) => pageRead(root) && byClass(root, "press-tile").length > 1);
    const name = text(byClass(byClass(root, "press-tile")[0], "press-tile__name")[0]);
    const { rows, switches } = await pressOne(root, name);
    const [insightLevel] = elements(rows[0]).filter((node) => node.nodeName === "input");
    return { row: rows[0], unlock: switches.Unlocked.box, insightLevel };
};

test("observations: flipping Unlocked saves it at once, and only it", async () => {
    const writes = holdEachWrite();
    const before = structuredClone(research());
    try {
        const { unlock } = await openTile();
        const was = Number(research()[2][0]) === 1;
        const save = unlock.listeners.change({ target: { checked: !was } });
        await until(() => writes.held() === 1, "the switch's save to reach the game");
        writes.all();
        await save;
        await until(() => (Number(research()[2][0]) === 1) !== was, "the game to hold the flip");
        assert.deepEqual([research()[3][0], research()[4][0]], [before[3][0], before[4][0]], "the fields stay");
    } finally {
        writes.all();
        Object.assign(research(), before);
    }
});

test("observations: Escape in a field puts it back, and leaving it then saves nothing", async () => {
    const writes = holdEachWrite();
    const before = structuredClone(research());
    try {
        const { row, unlock, insightLevel } = await openTile();
        const stored = String(insightLevel.value);
        insightLevel.value = String(Number(stored) + 1);
        insightLevel.listeners.input({ target: insightLevel });
        row.listeners.keydown({ key: "Escape", target: insightLevel, preventDefault() {}, stopPropagation() {} });
        await until(() => String(insightLevel.value) === stored, "Escape to put the field back");
        row.listeners.focusout({ currentTarget: row, target: insightLevel, relatedTarget: unlock });
        // A save started by leaving the field would read the game, then write: let a few game round trips pass.
        const { gga } = await importRepo("src/ui/services/api.js");
        for (let i = 0; i < 3; i++) await gga("Research");
        assert.equal(writes.held(), 0, "leaving the put-back field saved nothing");
    } finally {
        writes.all();
        Object.assign(research(), before);
    }
});
