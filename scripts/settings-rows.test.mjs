// Settings is one page with the injector's own settings, by plain names; how strong a cheat is, is set at the cheat.
// "Restart to use this" stands only at a setting that isn't what the injector started with. Raw settings lists every
// setting as the file has it, but no map a page fills and no pins, and only takes code where code belongs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store } = await loadUi(router);
globalThis.requestAnimationFrame = () => {};
globalThis.document.fonts = { ready: Promise.resolve() };
const { fetchConfig, saveConfigPart } = await importRepo("src/ui/services/api.js");
const { VIEWS } = await importRepo("src/ui/state/constants.js");
const { Config } = await importRepo("src/ui/components/views/Config.js");
const { RawSettings } = await importRepo("src/ui/components/views/RawSettings.js");
const { INJECTOR_NAMES } = await importRepo("src/ui/menu/settingPlaces.js");

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const byClass = (node, name) => elements(node).find((n) => String(n.attributes.class).split(" ").includes(name));

await saveConfigPart(() => ({ cheatConfig: { wide: { wardrobe: { goldenfood: { Lumi_Main: 3 } } } } }));
store.app.activeTab = VIEWS.CONFIG.id;
const page = Config();
const row = (key) => elements(page).find((n) => n.attributes["data-config-key"] === key);
const settings = () =>
    elements(page)
        .map((n) => n.attributes["data-config-key"])
        .filter(Boolean);
await until(() => settings().length, "the settings");

test("Settings holds the injector's own settings, and none of the cheats'", () => {
    assert.deepEqual(
        settings().sort(),
        [
            "cheatConfig.barColor",
            "cheatConfig.barPins",
            "cheatConfig.barPlace",
            "cheatConfig.fpsLimit",
            "cheatConfig.ingameUI",
            "cheatConfig.steamachieve",
            "cheatConfig.unban",
            ...Object.keys(INJECTOR_NAMES).map((name) => `injectorConfig.${name}`),
        ].sort()
    );
    assert.match(text(page), /Where you play/);
    assert.match(text(page), /Ban protection/);
});

test("Restart to use this stands only at the setting that was changed, until it is put back", async () => {
    const said = (key) => text(byClass(row(key), "settings-row__restart"));
    const flip = async (checked) => {
        elements(row("injectorConfig.webUiOnNetwork"))
            .find((n) => n.nodeName === "input")
            .listeners.change({ target: { checked } });
        await until(async () => (await fetchConfig()).injectorConfig.webUiOnNetwork === checked, "the save");
    };
    await flip(true);
    await until(() => said("injectorConfig.webUiOnNetwork") === "Restart to use this", "the word to come up");
    assert.equal(said("injectorConfig.target"), "", "nothing at the others");
    assert.equal(
        byClass(row("cheatConfig.unban"), "settings-row__restart"),
        undefined,
        "a cheat's switch works at once"
    );
    await flip(false);
    await until(() => said("injectorConfig.webUiOnNetwork") === "", "the word to go");
});

test("Pins in the bar: any number, nothing for automatic, and words are refused", async () => {
    const field = elements(row("cheatConfig.barPins")).find((n) => n.nodeName === "input");
    assert.equal(field.attributes.placeholder ?? field.placeholder, "Automatic");
    const stored = async () => (await fetchConfig()).cheatConfig.barPins;
    const type = (value) => {
        field.value = value;
        field.listeners.input({ target: field });
        byClass(row("cheatConfig.barPins"), "account-row__controls").listeners.keydown({
            key: "Enter",
            target: field,
            preventDefault() {},
        });
    };
    type("12");
    await until(async () => (await stored()) === 12, "12 to save");
    type("a few");
    await until(() => /Needs a number up to 999/.test(text(row("cheatConfig.barPins"))), "the reason");
    assert.equal(await stored(), 12);
    type("0");
    await until(async () => (await stored()) === 0, "0 to save");
    type("");
    await until(async () => (await stored()) === null, "automatic to save");
});

test("Reset names its setting", () => {
    assert.equal(byClass(row("injectorConfig.webPort"), "settings-row__reset").attributes["aria-label"], "Reset Port");
});

test("the phone line gives an address to open, or says which one it takes", () => {
    const { address } = store.app;
    assert.equal(address, undefined, "kept on the page, not in the store");
    assert.match(
        text(row("injectorConfig.webUiOnNetwork")),
        /Open (\d+\.\d+\.\d+\.\d+:\d+ on the phone|your PC's address)/
    );
});

store.app.activeTab = VIEWS.RAW.id;
const raw = RawSettings();
const rawRow = (key) => elements(raw).find((n) => n.attributes["data-key"] === key);
await until(() => rawRow("cheatConfig.w4.fasteggs"), "the raw settings");

test("Raw settings has every setting, but no map a page fills and no pins", () => {
    const keys = elements(raw)
        .map((n) => n.attributes["data-key"])
        .filter(Boolean);
    assert.ok(keys.includes("startupCheats") && keys.includes("injectorConfig.webPort"));
    assert.ok(keys.includes("cheatConfig.wide.wardrobe.loadouts") && keys.includes("cheatConfig.automation.gaming"));
    assert.deepEqual(
        keys.filter((key) => /goldenfood|pinnedCheats/.test(key)),
        []
    );
    assert.equal(new Set(keys).size, keys.length, "each once");
});

test("Raw settings refuses what isn't code, saves code as typed, and Reset puts the default back", async () => {
    const key = "cheatConfig.w4.fasteggs";
    const stored = async () => (await fetchConfig()).cheatConfig.w4.fasteggs;
    const before = await stored();
    rawRow(key).listeners.click({});
    await until(() => byClass(raw, "raw-editor__code"), "the editor");
    const field = byClass(raw, "raw-editor__code");
    const said = () => text(byClass(raw, "raw-editor__said"));
    const press = (name) => byClass(raw, name).listeners.click({});
    const type = (value) => field.listeners.input({ target: { value } });

    type("nonsense");
    press("raw-editor__save");
    await until(() => said() === "Needs code like (t) => t", "it to say what is wrong");
    assert.equal(await stored(), before, "nothing is saved");

    type("(t) => Math.min(t, 7)");
    press("raw-editor__save");
    await until(() => said() === "Saved", "the save");
    assert.equal(await stored(), "(t) => Math.min(t, 7)");
    assert.match(text(rawRow(key)), /Math\.min\(t, 7\)/, "the list shows it");

    press("raw-editor__reset");
    await until(async () => (await stored()) === before, "Reset");
});

test("Raw settings says where code has a mistake, and refuses a number too big to keep", async () => {
    const pick = async (key) => {
        rawRow(key).listeners.click({});
        await until(() => text(byClass(raw, "raw-editor__key") ?? "") === key, "the editor");
    };
    const said = () => text(byClass(raw, "raw-editor__said"));
    const type = (value) => byClass(raw, "raw-editor__code").listeners.input({ target: { value } });
    const save = () => byClass(raw, "raw-editor__save").listeners.click({});
    const routes = router.routes.POST;
    const real = routes.get("/api/config/save");
    routes.set("/api/config/save", async (req, res) =>
        res.status(400).json({ error: "The code has a mistake: Unexpected token ';'" })
    );
    try {
        await pick("cheatConfig.w4.fasteggs");
        type("(t) => t * 2;");
        save();
        await until(() => /^The code has a mistake: /.test(said()), "the reason");
    } finally {
        routes.set("/api/config/save", real);
    }
    await pick("cheatConfig.automation.gamingLoopDelayMin");
    type("1e400");
    save();
    await until(() => said() === "Needs a number", "the refusal");
});

test("Raw settings keeps what was typed, but no edit that was taken back", async () => {
    const key = "cheatConfig.w4.fasteggs";
    const other = "cheatConfig.w4.petchance";
    const code = () => byClass(raw, "raw-editor__code");
    const value = () => code().value ?? code().attributes.value;
    const pick = async (name) => {
        rawRow(name).listeners.click({});
        await until(() => text(byClass(raw, "raw-editor__key") ?? "") === name, "the editor");
    };
    await pick(key);
    const before = (await fetchConfig()).cheatConfig.w4.fasteggs;
    code().listeners.input({ target: { value: "(t) => t * 8" } });
    await pick(other);
    await pick(key);
    assert.equal(value(), "(t) => t * 8", "typed, not saved yet");
    code().listeners.input({ target: { value: before } });
    await pick(other);
    store.app.activeTab = VIEWS.CONFIG.id;
    await saveConfigPart(() => ({ cheatConfig: { w4: { fasteggs: "(t) => t * 3" } } }));
    store.app.activeTab = VIEWS.RAW.id;
    await until(() => /t \* 3/.test(text(rawRow(key))), "the list to read it");
    await pick(key);
    assert.equal(value(), "(t) => t * 3", "what is saved now");
});

test("the Cheats button's place and pins are away while the menu in the game is off; the bar's colour stays", async () => {
    const away = (name) => Boolean(row(`cheatConfig.${name}`).hidden);
    const flip = async (checked) => {
        elements(row("cheatConfig.ingameUI"))
            .find((n) => n.nodeName === "input")
            .listeners.change({ target: { checked } });
        await until(async () => (await fetchConfig()).cheatConfig.ingameUI === checked, "the save");
        await until(() => away("barPlace") === !checked, "the rows to follow");
    };
    assert.equal(away("barPlace") || away("barPins"), false);
    await flip(false);
    assert.equal(away("barPins"), true);
    assert.equal(away("barColor"), false);
    await flip(true);
    assert.equal(away("barPins"), false);
});

test("Bar colour: six swatches in the bar's own colours, each with its name, the picked one named beside them", async () => {
    const steps = elements(row("cheatConfig.barColor")).filter((n) => n.attributes?.role === "radio");
    assert.deepEqual(
        steps.map((n) => n.attributes["aria-label"]),
        ["Black", "The game's own", "Lavender", "Red", "Brown", "Blue"]
    );
    const picked = () => text(byClass(row("cheatConfig.barColor"), "settings-row__picked"));
    assert.equal(picked(), "Black");
    steps[2].listeners.click({});
    await until(async () => (await fetchConfig()).cheatConfig.barColor === "lavender", "the save");
    assert.equal(picked(), "Lavender");

    // The game's side has the colours (it can't share them with the page): the swatches show the same ones.
    const { cheatConfig } = await importRepo("src/cheats/core/state.js");
    const { barColours } = await importRepo("src/cheats/ui/strip.js");
    const css = readFileSync(new URL("../src/ui/styles/config.css", import.meta.url), "utf8");
    for (const barColor of ["black", "lavender", "red", "brown", "blue"]) {
        cheatConfig.barColor = barColor;
        const swatch = css.match(new RegExp(`\\.bar-colour--${barColor} \\{([^}]+)\\}`))[1];
        for (const colour of barColours(null)) assert.ok(swatch.includes(colour), `${barColor}: ${colour}`);
    }
    cheatConfig.barColor = "game";
    const own = css.match(/\.bar-colour--game \{([^}]+)\}/)[1];
    for (const style of [0, 1, 2]) assert.ok(own.includes(barColours(style)[0]), `the game's own ${style}`);
});
