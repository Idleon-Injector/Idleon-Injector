// What a field shows after the game changed under it: a save that failed part way, or a reload while the field has
// focus. The real page modules on the fake game.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressedRow, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
const { requests } = await loadUi(router);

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
const findRow = (root, label) =>
    pressedRow(root, label) ??
    byClass(root, "account-row").find((node) => text(byClass(node, "account-row__name")[0]) === label);

async function openPage(file, label) {
    const root = (await importRepo(file)).default.component();
    await until(() => Boolean(findRow(root, label)), `${file} to load`);
    return root;
}

// The game keeps the old value whatever is written there.
const refuseWrites = (list, index) => {
    const kept = list[index];
    Object.defineProperty(list, index, { get: () => kept, set() {}, configurable: true });
    return () => Object.defineProperty(list, index, { value: kept, writable: true, configurable: true });
};

// Settles once the page has read the game again after a write (its own read, not the change log's), and drawn what
// it read.
const readAfterWrite = () => {
    const realFetch = globalThis.fetch;
    let wrote = false;
    let done = false;
    globalThis.fetch = async (url, options) => {
        const response = await realFetch(url, options);
        if (String(url).includes("/write")) wrote = true;
        else if (wrote && String(url).endsWith("/gga/read")) {
            globalThis.fetch = realFetch;
            setTimeout(() => (done = true), 0);
        }
        return response;
    };
    return {
        landed: () => until(() => done, "the page to read the game again"),
        stop: () => (globalThis.fetch = realFetch),
    };
};

// What the player does, as the browser reports it.
const focus = (input) => input.listeners.focus?.({ target: input });
const type = (input, value) => {
    input.value = String(value);
    input.listeners.input({ target: input });
};
const press = (row, input, key) => row.listeners.keydown({ key, target: input, preventDefault() {} });
const leave = (row, input, to = null) => {
    input.listeners.blur?.({ target: input, relatedTarget: to });
    row.listeners.focusout({ target: input, currentTarget: row, relatedTarget: to });
};
const stateOf = (row) => /save-state--(\w+)/.exec(classes(byClass(row, "save-state")[0]))?.[1] ?? null;
const settled = (row) => until(() => ["success", "error"].includes(stateOf(row)), "the save to finish");
// This field binds its text to the draft; the test DOM records that binding as the value attribute.
// A field that writes its number out (Orion) sets the value itself.
const shown = (input) => String(input.attributes.value ?? input.value);
// VanJS draws state changes on its next tick.
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const clickRefresh = (root) =>
    elements(root)
        .find((node) => node.nodeName === "button" && text(node).trim() === "Refresh")
        .listeners.click({ preventDefault() {} });

// Sweep shared-blocks-1: Escape put back the value from before the half-done save, and the next save wrote it.
test("after a save the game took only part of, Escape and the next save start from what the game holds", async () => {
    const kitchen = game.gga.Cooking[0];
    [kitchen[6], kitchen[7], kitchen[8]] = [80, 27, 53];
    const root = await openPage("src/ui/pages/world-4/cooking/1-tables.js", "Kitchen 1");
    const row = findRow(root, "Kitchen 1");
    const [speed, fire, luck] = inputs(row);
    const restore = refuseWrites(kitchen, 7);
    const reread = readAfterWrite();
    try {
        focus(speed);
        type(speed, 90);
        leave(row, speed, fire);
        focus(fire);
        type(fire, 40);
        press(row, fire, "Enter");
        await settled(row);
        assert.equal(stateOf(row), "error");
        assert.deepEqual([kitchen[6], kitchen[7]], [90, 27], "the game took Speed but kept Fire");
        await reread.landed();
        press(row, fire, "Escape");
        await tick();
        assert.equal(shown(speed), "90", "Escape shows the Speed the game now holds");
        assert.equal(shown(fire), "27");
    } finally {
        reread.stop();
        restore();
    }
    const start = requests.length;
    leave(row, fire, luck);
    focus(luck);
    type(luck, 60);
    press(row, luck, "Enter");
    await settled(row);
    assert.equal(stateOf(row), "success");
    assert.equal(requests.slice(start).filter((entry) => entry.includes("/write")).length, 1);
    assert.deepEqual([kitchen[6], kitchen[7], kitchen[8]], [90, 27, 60], "Speed isn't put back to 80");
});

// Review of #115: with History down, the half-done save wasn't counted, so the page kept the old Speed.
test("a save the game took part of reads the game again even when History can't log it", async () => {
    const kitchen = game.gga.Cooking[0];
    [kitchen[6], kitchen[7], kitchen[8]] = [10, 27, 53];
    const root = await openPage("src/ui/pages/world-4/cooking/1-tables.js", "Kitchen 1");
    await tick();
    const row = findRow(root, "Kitchen 1");
    const [speed, fire] = inputs(row);
    const restore = refuseWrites(kitchen, 7);
    const realFetch = globalThis.fetch;
    globalThis.fetch = (url, options) =>
        options?.method === "POST" && String(url).endsWith("/changes")
            ? Promise.reject(new TypeError("History is down"))
            : realFetch(url, options);
    const reread = readAfterWrite();
    try {
        focus(speed);
        type(speed, 90);
        leave(row, speed, fire);
        focus(fire);
        type(fire, 40);
        press(row, fire, "Enter");
        await settled(row);
        assert.equal(stateOf(row), "error");
        assert.equal(kitchen[6], 90, "the game took Speed");
        await reread.landed();
        press(row, fire, "Escape");
        await tick();
        assert.equal(shown(speed), "90", "Escape shows the Speed the game now holds");
    } finally {
        reread.stop();
        globalThis.fetch = realFetch;
        restore();
    }
});

// A reload rebuilds the rows on some pages (Upgrade Vault), which took the reason and the typed value away.
test("a save the game refused outright keeps its reason and the typed value, and reads nothing again", async () => {
    const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
    const root = (await importRepo("src/ui/pages/account/upgrade-vault/upgrade-vault.js")).default.component();
    const tile = () => byClass(root, "press-tile").find((node) => text(node).startsWith("Natural Talent"));
    await until(() => Boolean(tile()), "the vault to load");
    tile().listeners.click({});
    await until(() => Boolean(findRow(root, "Natural Talent")), "the right side");
    const row = findRow(root, "Natural Talent");
    const [input] = inputs(row);
    const restore = refuseWrites(game.gga.UpgVault, 1);
    const before = reloadPlace.rawVal;
    try {
        focus(input);
        type(input, 15);
        press(row, input, "Enter");
        await settled(row);
    } finally {
        restore();
    }
    assert.equal(stateOf(row), "error");
    assert.equal(reloadPlace.rawVal, before, "nothing was saved, so the page isn't read again");
    await tick();
    assert.equal(findRow(root, "Natural Talent"), row, "the row is still the one the player typed in");
    assert.equal(stateOf(row), "error");
    assert.equal(input.value, "15");
});

// The reload of a save that never reached the game failed too, and opened the page's READ FAILED panel.
test("a save that never reached the game doesn't read the page again", async () => {
    const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
    const root = await openPage("src/ui/pages/world-4/cooking/1-tables.js", "Kitchen 2");
    const row = findRow(root, "Kitchen 2");
    const [speed] = inputs(row);
    const before = reloadPlace.rawVal;
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => {
        throw new TypeError("Failed to fetch");
    };
    try {
        focus(speed);
        type(speed, 91);
        press(row, speed, "Enter");
        await settled(row);
    } finally {
        globalThis.fetch = realFetch;
    }
    assert.equal(stateOf(row), "error");
    assert.equal(reloadPlace.rawVal, before);
});

// Sweep shared-blocks-2: a field with focus kept its old value through a reload, and + stepped from it.
test("a reload shows the new value in a field that has focus but no edit, and + steps from it", async () => {
    const ola = game.gga.OptionsListAccount;
    ola[254] = 3;
    const root = await openPage("src/ui/pages/account/clickers/1-orion.js", "Feather Generation");
    const row = findRow(root, "Feather Generation");
    const [input] = inputs(row);
    focus(input);
    ola[254] = 60;
    clickRefresh(root);
    await until(() => shown(input) === "60", "the field to show the reloaded value");
    const plus = elements(row).find((node) => node.nodeName === "button" && node.attributes["aria-label"] === "Raise");
    plus.listeners.click({ target: plus, preventDefault() {} });
    press(row, input, "Enter");
    await settled(row);
    assert.equal(ola[254], 61, "+ stepped from the value the game holds, not the one from before the reload");
});

// A focused sigil choice kept its old tier through Set all, so the next arrow key saved a tier stepped from that.
test("a focused choice shows the tier Set all gave it", async () => {
    const tiers = game.gga.CauldronP2W[4];
    tiers[1] = 0;
    const root = (await importRepo("src/ui/pages/world-2/alchemy/4-sigils.js")).default.component();
    const attr = (node, name) =>
        typeof node.attributes[name] === "function" ? node.attributes[name]() : node.attributes[name];
    const row = () =>
        byClass(root, "account-row").find((node) => text(byClass(node, "account-row__index")[0]) === "#0");
    const chosen = () =>
        text(
            elements(row()).find((node) => node.attributes.role === "radio" && attr(node, "aria-checked") === "true") ??
                ""
        );
    await until(() => row() && chosen() === "Unlocked", "the sigils to load");
    focus(elements(row()).find((node) => node.attributes.role === "radio" && attr(node, "aria-checked") === "true"));
    const tray = byClass(root, "tabbed-list__tools")[0];
    const eclectic = elements(tray).find((node) => node.nodeName === "button" && text(node).trim() === "Eclectic");
    await eclectic.listeners.click({ target: eclectic, preventDefault() {} });
    await until(() => tiers[1] === 4, "the tier for all to save");
    await until(() => chosen() === "Eclectic", "the focused choice to show Eclectic");
});

// A field that shows a rounded value ("1.23M") keeps the exact value behind it when you leave it unedited, also when
// a reload changed that value while the field had focus.
test("leaving a rounded field the reload changed while it had focus saves nothing", async () => {
    const ola = game.gga.OptionsListAccount;
    ola[253] = 1234567e12;
    const root = await openPage("src/ui/pages/account/clickers/1-orion.js", "Feathers");
    const row = findRow(root, "Feathers");
    const [input] = inputs(row);
    await until(() => /^1\.23\D/.test(input.value), "the page to show the value");
    focus(input);
    ola[253] = 2345678e12;
    clickRefresh(root);
    await until(() => /^2\.35\D/.test(input.value), "the field to show the reloaded value");
    const start = requests.length;
    leave(row, input);
    await tick();
    assert.deepEqual(
        requests.slice(start).filter((entry) => entry.includes("/write")),
        [],
        "no rounded copy is written"
    );
    assert.equal(ola[253], 2345678e12);
});

// #117: save 2, queue 3, then type 2 without Enter: once 3 lands, the field keeps the 2 the player typed.
test("a value typed after a queued Enter stays in the field when the queued save lands, even the one saved before", async () => {
    const ola = game.gga.OptionsListAccount;
    const before = ola[188];
    ola[188] = 1;
    const root = await openPage("src/ui/pages/world-2/weekly-bosses/weekly-bosses.js", "Trophies");
    const row = findRow(root, "Trophies");
    const [input] = inputs(row);
    await until(() => shown(input) === "1", "the field to show 1");
    const realFetch = globalThis.fetch;
    const gates = [];
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("/write")) await new Promise((resolve) => gates.push(resolve));
        return realFetch(url, options);
    };
    try {
        focus(input);
        type(input, 2);
        press(row, input, "Enter");
        await until(() => gates.length === 1, "the save of 2 to reach the game");
        type(input, 3);
        press(row, input, "Enter");
        type(input, 2); // no Enter
        gates[0]();
        await until(() => gates.length === 2, "the save of 3 to reach the game");
        gates[1]();
        await until(() => ola[188] === 3 && stateOf(row) === "success", "3 to land");
        await tick();
        assert.equal(shown(input), "2", "the typed 2 stays");
    } finally {
        globalThis.fetch = realFetch;
        gates.forEach((open) => open());
        ola[188] = before;
    }
});

// #566: a whole-number box in a row of several showed a stored 198.82 as "198.82", though it never saves decimals.
test("a whole-number box in a table line shows a stored 198.82 as 199, saves nothing when left, and + saves 200", async () => {
    const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
    const { ValueTableRow } = await importRepo("src/ui/components/views/account/EditableFieldsRow.js");
    const ola = game.gga.OptionsListAccount;
    const before = [ola[500], ola[501]];
    [ola[500], ola[501]] = [198.82, 1.5];
    try {
        const row = ValueTableRow({
            name: "Thing",
            info: "Thing",
            fields: [
                { key: "level", label: "Level", valueState: van.state(ola[500]), paths: ["OptionsListAccount[500]"] },
                {
                    key: "rate",
                    label: "Rate",
                    float: true,
                    valueState: van.state(ola[501]),
                    paths: ["OptionsListAccount[501]"],
                },
            ],
            read: async () => ({ level: ola[500], rate: ola[501] }),
        });
        const [level, rate] = inputs(row);
        assert.equal(shown(level), "199");
        assert.equal(shown(rate), "1.5", "a float box keeps its decimals");
        const start = requests.length;
        focus(level);
        press(row, level, "Enter");
        leave(row, level);
        await tick();
        assert.deepEqual(
            requests.slice(start).filter((entry) => entry.includes("/write")),
            [],
            "left as shown, nothing saves"
        );
        assert.equal(ola[500], 198.82);
        elements(row)
            .find((node) => node.nodeName === "button" && node.attributes["aria-label"] === "Raise")
            .listeners.click({ preventDefault() {}, currentTarget: null });
        press(row, level, "Enter");
        await settled(row);
        assert.deepEqual([ola[500], ola[501]], [200, 1.5]);
        await tick();
        assert.equal(shown(level), "200");
    } finally {
        [ola[500], ola[501]] = before;
    }
});

// Review of #566: Max to a cap of 199 on a stored 198.82 showed 199 already, so the click saved nothing.
test("Max on a whole-number row holding 198.82 saves the cap of 199, though the field already shows 199", async () => {
    const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
    const { EditableNumberRow } = await importRepo("src/ui/components/views/account/EditableNumberRow.js");
    const valueState = van.state(198.82);
    const writes = [];
    const row = EditableNumberRow({
        valueState,
        cap: 199,
        normalize: (raw) => Number(raw),
        write: async (next) => {
            writes.push(next);
            return next;
        },
        renderInfo: () => "Prayer",
    });
    const [input] = inputs(row);
    assert.equal(shown(input), "199");
    elements(row)
        .find((node) => node.nodeName === "button" && text(node) === "Max")
        .listeners.click({ preventDefault() {}, currentTarget: null });
    await settled(row);
    assert.deepEqual(writes, [199]);
    assert.equal(valueState.val, 199);
});

// Review of #652: Done took the field and the "…" away, and the phone's highlight of an opened row stayed.
test("a row opened on a phone isn't marked open any more once Done took its field away", async () => {
    const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
    const { EditableNumberRow } = await importRepo("src/ui/components/views/account/EditableNumberRow.js");
    const COMPLETE = -1;
    const valueState = van.state(7);
    const row = EditableNumberRow({
        valueState,
        normalize: Number,
        write: async (next) => next,
        unset: COMPLETE,
        renderInfo: () => "Achievement",
    });
    byClass(row, "row-more")[0].listeners.click({ currentTarget: null, preventDefault() {}, stopPropagation() {} });
    await until(() => classes(row).includes("is-more"), "the row to open");
    valueState.val = COMPLETE;
    await until(() => byClass(row, "account-row__controls--locked").length > 0, "the field to go");
    assert.ok(!classes(row).includes("is-more"), classes(row));
});
