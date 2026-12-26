// Page saves go through writeVerified: a save lands in the fake game and shows success,
// and a save the game doesn't keep shows as failed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, pressedRow, pressField, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
const { requests } = await loadUi(router);
const { getGameContext } = await importRepo("src/cheats/core/globals.js");
const ola = game.gga.OptionsListAccount;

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

// The game keeps the old value whatever is written there.
const refuseWrites = (list, index) => {
    const kept = list[index];
    Object.defineProperty(list, index, { get: () => kept, set() {}, configurable: true });
    return () => Object.defineProperty(list, index, { value: kept, writable: true, configurable: true });
};

async function openPage(file, ready) {
    const root = (await importRepo(file)).default.component();
    await until(() => ready(root), `${file} to load`);
    return root;
}

const findRow = (root, label) =>
    pressedRow(root, label) ??
    byClass(root, "account-row").find((node) => text(byClass(node, "account-row__name")[0]) === label);
// The badge shows a dash until the page has read the value.
// The page shows its rows once it has read the game; until then its body is hidden.
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );
const rowLoaded = (root, label) => Boolean(findRow(root, label)) && pageRead(root);

async function setRow(root, label, value) {
    const row = findRow(root, label);
    const [input] = elements(row).filter((node) => node.nodeName === "input");
    input.value = String(value);
    input.listeners.input({ target: input });
    // Enter saves.
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    const state = () => String(byClass(row, "save-state")[0].attributes.class);
    await until(() => /save-state--(success|error)/.test(state()), `${label} to finish saving`);
    return state().includes("save-state--success") ? "success" : "error";
}

const ROW_PAGES = [
    { file: "src/ui/pages/account/clickers/1-orion.js", label: "Feather Generation", index: 254 },
    { file: "src/ui/pages/account/clickers/2-poppy.js", label: "Fisheroo Reset", index: 274 },
    { file: "src/ui/pages/world-7/clam-work/clam-work.js", label: "Clam Comrades", index: 456 },
];

for (const { file, label, index } of ROW_PAGES) {
    const page = file.split("/").at(-1);
    const loaded = (root) => rowLoaded(root, label);

    test(`${page}: a save lands at OptionsListAccount[${index}] and shows success`, async () => {
        const root = await openPage(file, loaded);
        const writes = requests.length;
        assert.equal(await setRow(root, label, 42), "success");
        assert.equal(ola[index], 42);
        assert.deepEqual(
            requests.slice(writes).filter((entry) => entry.includes("write")),
            ["POST /api/game/gga/write"]
        );
    });

    test(`${page}: a save the game doesn't keep shows as failed`, async () => {
        const root = await openPage(file, loaded);
        const restore = refuseWrites(ola, index);
        try {
            assert.equal(await setRow(root, label, 7), "error");
            assert.notEqual(ola[index], 7);
        } finally {
            restore();
        }
    });
}

// The game raises the value on every tick (issue #78), and ticks only between game calls: its code is
// single-threaded, so nothing runs inside one call.
const tickBetweenCalls = (list, index, step) => {
    const evaluate = game.runtime.evaluate;
    game.runtime.evaluate = async (options) => {
        const result = await evaluate(options);
        list[index] += step;
        return result;
    };
    return () => (game.runtime.evaluate = evaluate);
};

test("1-orion.js: a save of a value the game keeps raising shows success", async () => {
    const root = await openPage("src/ui/pages/account/clickers/1-orion.js", (r) => rowLoaded(r, "Feathers This Run"));
    const stop = tickBetweenCalls(ola, 263, 1e7);
    try {
        assert.equal(await setRow(root, "Feathers This Run", 1.69e12), "success");
        assert.ok(ola[263] >= 1.69e12, "the save landed and the game kept counting from it");
    } finally {
        stop();
    }
});

test("1-orion.js: a value the game keeps raising still shows failed when the game refuses the write", async () => {
    const root = await openPage("src/ui/pages/account/clickers/1-orion.js", (r) => rowLoaded(r, "Feathers This Run"));
    ola[263] = 5;
    const restore = refuseWrites(ola, 263);
    try {
        assert.equal(await setRow(root, "Feathers This Run", 1.69e12), "error");
        assert.equal(ola[263], 5);
    } finally {
        restore();
    }
});

// OptionsListAccount[263] is the feathers made this run: a whole number that gets huge, not a 0 to 1 bar.
test("1-orion.js: Raise on a huge feathers-made count steps it by what shows and saves a whole number", async () => {
    ola[263] = 1.69e12;
    const label = "Feathers This Run";
    const root = await openPage("src/ui/pages/account/clickers/1-orion.js", (r) => rowLoaded(r, label));
    const row = findRow(root, label);
    const [input] = elements(row).filter((node) => node.nodeName === "input");
    const raise = elements(row).find((node) => node.nodeName === "button" && node.attributes["aria-label"] === "Raise");
    input.listeners.focus({ target: input });
    raise.listeners.click({ preventDefault() {}, currentTarget: raise, target: raise });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    const state = () => String(byClass(row, "save-state")[0].attributes.class);
    await until(() => /save-state--(success|error)/.test(state()), "the raised count to save");
    assert.ok(state().includes("save-state--success"));
    assert.equal(ola[263], 1.7e12, "one step at the shown precision (1.69T to 1.70T)");
});

// OptionsListAccount[100] is the spice claims used today; the daily reset takes 25 off for each Trasher pet.
test("territory: the spice claims field shows and saves a count below 0, and has no cap of 100", async () => {
    ola[100] = -50;
    const root = (await importRepo("src/ui/pages/world-4/breeding/5-territory.js")).default.component();
    const row = await pressField(root, "Spice claims today");
    const [input] = elements(row).filter((node) => node.nodeName === "input");
    const save = async (value) => {
        input.listeners.focus?.({ target: input });
        input.value = String(value);
        input.listeners.input({ target: input });
        row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
        await until(() => ola[100] === value, `${value} to save`);
    };
    assert.equal(String(input.value ?? input.attributes.value), "None", "below 0 none is used");
    await save(-75);
    await save(150);
    ola[100] = 0;
});

test("territory: a spice claims value that isn't a number is refused, not shown as 0", async () => {
    ola[100] = "invalid";
    try {
        const root = await openPage("src/ui/pages/world-4/breeding/5-territory.js", (r) =>
            text(r).includes("Couldn't read the spice claims")
        );
        assert.ok(text(root).includes("Couldn't read the spice claims"));
    } finally {
        ola[100] = 0;
    }
});

// Pets: the token list in OptionsListAccount[606] and the missing token sources.
const petName = (id) =>
    game.gga.MonsterDefinitionsGET.h[game.gga.CustomLists.h.CompanionDB[id][0]].h.Name.replaceAll("_", " ");
const petRow = (root, id) => pressedRow(root, petName(id));
const petsLoaded = (root) => Boolean(petRow(root, 2));
// A pressed pet's token is the switch on the right; why it failed stands under its word.
const clickToken = (root, id) => {
    const box = elements(petRow(root, id)).find((node) => node.attributes.role === "switch");
    return box.listeners.change({ target: { checked: !box.attributes.checked } });
};
const tokenFailed = (root, id) =>
    byClass(petRow(root, id), "press-switch__note")
        .filter((node) => String(node.attributes.class).includes("is-failed"))
        .map(text)
        .join("");
// Why granting tokens failed: with nothing pressed, over its button.
const grantFailed = (root) =>
    byClass(root, "press-pick__said")
        .map(text)
        .find((said) => /grant/.test(said)) ?? "";

test("pets.js: the Other tab is there only while a pet is in it, for the arrow keys too", async () => {
    const root = await openPage("src/ui/pages/world-1/pets/pets.js", petsLoaded);
    const tabs = elements(root).filter((node) => node.attributes.role === "tab");
    const isHidden = (node) => Boolean(node.hidden ?? node.attributes.hidden);
    const other = tabs.find((tab) => text(tab) === "Other");
    assert.ok(other && isHidden(other), "none in it but pets the game doesn't have");
    let at = null;
    tabs.forEach((tab) => (tab.focus = () => (at = tab)));
    tabs[0].parentNode.listeners.keydown({ key: "End", preventDefault() {} });
    assert.notEqual(at, other);
    const all = byClass(root, "press-switch").find((row) => /Show unavailable/.test(text(row)));
    const box = elements(all).find((node) => node.attributes.role === "switch");
    box.listeners.change({ target: { checked: true } });
    await until(() => !isHidden(other), "the tab with its pets");
});

test("pets.js: removing a pet token saves the list without it", async () => {
    ola[606] = "2,5";
    const root = await openPage("src/ui/pages/world-1/pets/pets.js", petsLoaded);
    const since = requests.length;
    await clickToken(root, 2);
    await until(() => ola[606] === "5" && requests.slice(since).includes("POST /api/config/save"), "the token save");
    assert.equal(tokenFailed(root, 2), "");
});

test("pets.js: a token list the game doesn't keep shows the save failed", async () => {
    ola[606] = "2,5";
    const root = await openPage("src/ui/pages/world-1/pets/pets.js", petsLoaded);
    const restore = refuseWrites(ola, 606);
    try {
        const saves = requests.filter((entry) => entry === "POST /api/config/save").length;
        await clickToken(root, 2);
        await until(() => tokenFailed(root, 2), "the reason");
        assert.equal(tokenFailed(root, 2), "Could not save pet token picks");
        assert.equal(ola[606], "2,5");
        // The pet tiers aren't applied after a failed token save.
        assert.equal(requests.filter((entry) => entry === "POST /api/config/save").length, saves);
    } finally {
        restore();
    }
});

// Two token sources the account lacks, as the game's Stuff2 code lists them.
const grantFixture = () => {
    ola[605] = 0;
    ola[615] = 0;
    const stuff2 = (name) => (name === "PetBonusTokensOwned" ? Number(ola[605] >= 1) + Number(ola[615] >= 1) : 0);
    stuff2.toString = () =>
        'function(t){return"PetBonusTokensOwned"==t?n.asNumber(a("OptionsListAccount")[605])+n.asNumber(a("OptionsListAccount")[615]):"Other"==t?0:0}';
    getGameContext()["scripts.ActorEvents_579"] = { _customBlock_Stuff2: stuff2 };
};
const grantButton = (root) =>
    elements(root).find((node) => node.nodeName === "button" && text(node) === "Grant missing tokens");

test("pets.js: granting the missing tokens writes every source in one batch", async () => {
    grantFixture();
    const root = await openPage("src/ui/pages/world-1/pets/pets.js", petsLoaded);
    assert.equal(grantButton(root).parentNode.attributes.hidden, false);
    const writes = requests.length;
    const outcome = await grantButton(root).listeners.click({ preventDefault() {} });
    assert.equal(outcome.ok, true);
    assert.equal(ola[605], 1);
    assert.equal(ola[615], 1);
    assert.deepEqual(
        requests.slice(writes).filter((entry) => entry.includes("write")),
        ["POST /api/game/gga/write-many"]
    );
    assert.equal(grantFailed(root), "");
});

test("pets.js: a batch save of a value the game keeps raising shows success", async () => {
    grantFixture();
    const root = await openPage("src/ui/pages/world-1/pets/pets.js", petsLoaded);
    const stop = tickBetweenCalls(ola, 615, 1);
    try {
        const outcome = await grantButton(root).listeners.click({ preventDefault() {} });
        assert.equal(outcome.ok, true);
        assert.equal(grantFailed(root), "");
    } finally {
        stop();
    }
});

test("pets.js: a grant the game doesn't keep shows as failed", async () => {
    grantFixture();
    const root = await openPage("src/ui/pages/world-1/pets/pets.js", petsLoaded);
    const restore = refuseWrites(ola, 615);
    try {
        const outcome = await grantButton(root).listeners.click({ preventDefault() {} });
        assert.equal(outcome.ok, false);
        await until(() => grantFailed(root), "the reason");
        assert.equal(grantFailed(root), "Could not grant the missing pet tokens");
        assert.equal(ola[615], 0);
    } finally {
        restore();
    }
});

// Fields stay enabled while a save runs, so focus stays where the player put it (and Enter again can answer
// the question a lock asks in the field).
test("prayers.js: the level field stays enabled while its save runs", async (t) => {
    const root = await openPage(
        "src/ui/pages/world-3/prayers/prayers.js",
        (root) => byClass(root, "press-tile").length > 0 && pageRead(root)
    );
    const row = await pressField(root, "Big Brain Time", "Level");
    const [input] = elements(row).filter((node) => node.nodeName === "input");
    const disabledDuringSave = [];
    const fetch = globalThis.fetch;
    t.mock.method(globalThis, "fetch", async (...args) => {
        const response = await fetch(...args);
        disabledDuringSave.push(Boolean(input.attributes.disabled));
        return response;
    });
    input.value = "3";
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    const state = () => String(byClass(row, "save-state")[0].attributes.class);
    await until(() => /save-state--(success|error)/.test(state()), "the level to finish saving");
    assert.match(state(), /save-state--success/);
    assert.ok(disabledDuringSave.length > 0);
    assert.deepEqual([...new Set(disabledDuringSave)], [false], "the field was never disabled");
});

// A page save for one character (writeManyVerified's `character`): the game checks who is in play in the same call
// as the writes, so a player who switched characters meanwhile gets nothing written on the new one.
const { writeManyVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
const { fetchChanges } = await importRepo("src/ui/services/api.js");
const OLA = 254;
async function playing(name, run) {
    Object.assign(game.gga, { UserInfo: [name], GetPlayersUsernames: ["Lumi_Main", "Lumi_Alt"] });
    try {
        return await run();
    } finally {
        delete game.gga.UserInfo;
        delete game.gga.GetPlayersUsernames;
    }
}
const logged = async () => (await fetchChanges()).actions.length;

test("a save for the character in play lands and goes in the change log", () =>
    playing("Lumi_Main", async () => {
        const actions = await logged();
        await writeManyVerified([{ path: `OptionsListAccount[${OLA}]`, value: 61 }], { character: "Lumi_Main" });
        assert.equal(ola[OLA], 61);
        assert.equal(await logged(), actions + 1);
    }));

test("a save for another character than the one in play writes nothing and says the character changed", () =>
    playing("Lumi_Alt", async () => {
        const before = ola[OLA];
        const actions = await logged();
        await assert.rejects(
            writeManyVerified([{ path: `OptionsListAccount[${OLA}]`, value: 62 }], { character: "Lumi_Main" }),
            { message: "Character changed. Refresh." }
        );
        assert.equal(ola[OLA], before);
        assert.equal(await logged(), actions, "nothing logged");
    }));

test("a switch after the change log read the old values, before the game writes, writes nothing", () =>
    playing("Lumi_Main", async () => {
        const before = ola[OLA];
        const evaluate = game.runtime.evaluate;
        // The player switches just as the write reaches the game: after the save planned and read the old values.
        game.runtime.evaluate = (options) => {
            if (options.expression.startsWith("writeGamePaths(")) game.gga.UserInfo[0] = "Lumi_Alt";
            return evaluate(options);
        };
        try {
            await assert.rejects(
                writeManyVerified([{ path: `OptionsListAccount[${OLA}]`, value: 63 }], { character: "Lumi_Main" }),
                /Character changed\. Refresh\./
            );
        } finally {
            game.runtime.evaluate = evaluate;
        }
        assert.equal(ola[OLA], before);
    }));

test("a save that names no character lands whoever is in play, and the request names none", (t) =>
    playing("Lumi_Alt", async () => {
        const bodies = [];
        const fetch = globalThis.fetch;
        t.mock.method(globalThis, "fetch", (url, options) => {
            if (String(url).endsWith("/write-many")) bodies.push(JSON.parse(options.body));
            return fetch(url, options);
        });
        await writeManyVerified([{ path: `OptionsListAccount[${OLA}]`, value: 64 }]);
        assert.equal(ola[OLA], 64);
        assert.deepEqual(
            bodies.map(({ writes, character }) => ({ writes, character })),
            [{ writes: [{ path: `gga.OptionsListAccount[${OLA}]`, value: 64 }], character: undefined }]
        );
    }));

// A write that never reached the game says why, not that the game kept its old value.
const rowReason = (root, label) => text(byClass(findRow(root, label), "save-state")[0]);

test("owl.js: a save the game can't be reached for says why", async () => {
    const root = await openPage("src/ui/pages/account/clickers/1-orion.js", (r) => rowLoaded(r, "Feather Generation"));
    const evaluate = game.runtime.evaluate;
    // What chrome-remote-interface answers while the game page reloads.
    game.runtime.evaluate = async () => {
        throw new Error("Cannot find context with specified id");
    };
    try {
        assert.equal(await setRow(root, "Feather Generation", 9), "error");
    } finally {
        game.runtime.evaluate = evaluate;
    }
    assert.match(rowReason(root, "Feather Generation"), /Cannot find context with specified id/);
    assert.doesNotMatch(rowReason(root, "Feather Generation"), /game kept old value/);
});

test("a write to a slot that doesn't exist says so, alone or in a batch", async () => {
    const { writeVerified, writeManyVerified } = await importRepo("src/ui/components/views/account/accountShared.js");
    const { saveFailureReason } = await importRepo("src/ui/components/views/account/autoSave.js");
    const single = await writeVerified("NoSuchKey[3]", 5).catch((error) => error);
    assert.match(saveFailureReason(single), /Cannot resolve path segment: NoSuchKey/);
    const batch = await writeManyVerified([
        { path: "OptionsListAccount[254]", value: 3 },
        { path: "NoSuchKey[3][1]", value: 5 },
    ]).catch((error) => error);
    assert.match(saveFailureReason(batch), /Cannot resolve path segment: NoSuchKey/);
    assert.deepEqual(
        batch.results.map((entry) => entry.ok),
        [true, false],
        "the batch's results stay on the error"
    );
});
