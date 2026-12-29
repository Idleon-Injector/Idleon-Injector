// How strong a cheat is, set at the cheat (components/Strength.js): plain words that save the same values as ever to the
// config file and the running game, Reset and Free, a switch for a value that is code, and a refused save said at its
// row and safe to try again. On a system's page it takes the list's place, from the arrow on the cheat's name.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store } = await loadUi(router);
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
globalThis.requestAnimationFrame = () => {};
globalThis.CSS ??= { escape: (s) => s };
const { fetchConfig, saveConfigPart } = await importRepo("src/ui/services/api.js");
const { Strength } = await importRepo("src/ui/components/Strength.js");
const { VIEWS } = await importRepo("src/ui/state/constants.js");
const { SystemCheats } = await importRepo("src/ui/components/SystemCheats.js");

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const nest = (key, value) => ({ cheatConfig: key.split(".").reduceRight((inner, part) => ({ [part]: inner }), value) });
const classes = (node) => String(node.attributes.class ?? "").split(" ");
const byClass = (node, name) => elements(node).find((n) => classes(n).includes(name));

const KEY = "w5.gaming.GamingExpPCT";
// What each save sent, and what the server does with the next one.
const saved = [];
let next = null;
const realSave = router.routes.POST.get("/api/config/save");
router.routes.POST.set("/api/config/save", async (req, res) => {
    const body = await req.json();
    saved.push(body);
    const answer = next;
    next = null;
    if (answer === "fails") return res.status(500).json({ error: "the disk is full" });
    if (answer === "game refuses") {
        await realSave({ json: async () => body }, { json() {} });
        return res.json({ message: "Configuration saved. The running game kept its old settings (busy)" });
    }
    return realSave({ json: async () => body }, res);
});

const config = van.state(await fetchConfig());
const strengthOf = (command) => {
    const node = Strength({ command, config });
    const row = (key) => elements(node).find((n) => n.attributes["data-setting"] === `cheatConfig.${key}`);
    return { node, row, field: (key) => elements(row(key)).find((n) => n.nodeName === "input") };
};
const shown = (input) => input.value ?? input.attributes.value;
const stored = async (key) => key.split(".").reduce((node, part) => node[part], (await fetchConfig()).cheatConfig);
const press = (node) => node.listeners.click({ target: node, currentTarget: node, preventDefault() {} });
const type = async (part, key, value, state) => {
    const input = part.field(key);
    input.value = value;
    input.listeners.input({ target: input });
    delete input.value;
    elements(part.row(key))
        .find((n) => n.listeners.keydown)
        .listeners.keydown({
            key: "Enter",
            target: input,
            preventDefault() {},
        });
    await until(() => classes(byClass(part.row(key), "save-state")).includes(`save-state--${state}`), state);
};

test("a typed value saves the number the file always held, and the row reads it in words", async () => {
    const part = strengthOf("w5 gaming");
    const key = KEY;
    const before = await stored(key);
    await type(part, key, "7", "success");
    assert.deepEqual(saved.at(-1), nest(KEY, "(t) => t * 7"), "only this setting is sent");
    assert.equal(await stored(key), "(t) => t * 7");
    await until(() => /^7×/.test(shown(part.field(key))), "the words");
    assert.ok(classes(part.row(key)).includes("is-changed"));

    const reset = byClass(part.row(key), "strength__reset");
    assert.equal(reset.attributes.tabindex, "0");
    press(reset);
    await until(async () => (await stored(key)) === before, "the default");
    await until(() => !classes(part.row(key)).includes("is-changed"), "the row to calm down");
    assert.equal(reset.attributes.tabindex, "-1", "nothing left to reset");
    assert.equal(reset.attributes["aria-hidden"], "true");
});

test("what is no value is refused at its row, and nothing is saved", async () => {
    const part = strengthOf("w5 gaming");
    for (const typed of ["", "abc", "-3", "0"]) {
        const count = saved.length;
        await type(part, KEY, typed, "error");
        assert.equal(saved.length, count, `"${typed}"`);
    }
});

test("a save that fails is said at its row, keeps the old value, and can be tried again", async () => {
    const part = strengthOf("w5 gaming");
    const key = KEY;
    const before = await stored(key);
    next = "fails";
    await type(part, key, "9", "error");
    assert.ok(classes(part.row(key)).includes("is-save-failed"));
    assert.equal(await stored(key), before);
    await type(part, key, "9", "success");
    assert.equal(await stored(key), "(t) => t * 9");
    next = "game refuses";
    await type(part, key, "4", "error");
    assert.match(text(part.row(key)), /The game kept the old one/, "the file has it, the running game doesn't");
    await type(part, key, "1.5", "success");
    assert.equal(await stored(key), before);
});

test("Free sets a price to nothing", async () => {
    const part = strengthOf("w5 gaming");
    const key = "w5.gaming.FertilizerUpgCosts";
    await type(part, key, "4× cheaper", "success");
    assert.equal(await stored(key), "(t) => t / 4");
    press(byClass(part.row(key), "strength__free"));
    await until(() => shown(part.field(key)) === "Free", "the word");
    await until(async () => /=> 0$/.test(await stored(key)), "the save");
    assert.ok(!classes(part.row(key)).includes("can-free"), "it is free already");
});

test("at least: a number in a field, not code; Normal gives the game's own and Reset the injector's", async () => {
    const part = strengthOf("w4 mainframe");
    const key = "w4.mainframe.0";
    const code = await stored(key);
    const says = () => shown(part.field(key));
    assert.equal(says(), "At least 200%");
    assert.equal(byClass(part.row(key), "strength__word"), undefined, "no way into the code");
    await type(part, key, "350", "success");
    await until(() => says() === "At least 350%", "the words");
    assert.equal(await stored(key), "(t) => Math.max(t, 350)");
    press(byClass(part.row(key), "strength__free"));
    await until(async () => (await stored(key)) === "(t) => t", "the game's own");
    await until(() => says() === "Normal", "the word");
    press(byClass(part.row(key), "strength__reset"));
    await until(async () => (await stored(key)) === code, "the injector's own");
    await until(() => says() === "At least 200%", "the words");
});

test("a value that is code: Boosted, off is the game's own, on is the same code again, and Custom once it was written", async () => {
    const part = strengthOf("w5 gaming");
    const key = "w5.gaming.SproutCapacity";
    const code = await stored(key);
    const word = () => text(byClass(part.row(key), "strength__word"));
    const flip = (checked) =>
        elements(part.row(key))
            .find((n) => n.nodeName === "input")
            .listeners.change({ target: { checked } });
    assert.equal(word(), "Boosted");
    assert.doesNotMatch(text(part.node), /=>/, "the code itself is only in Raw settings");
    await flip(false);
    await until(() => word() === "Normal", "the word");
    assert.equal(await stored(key), "(t) => t");
    await flip(true);
    await until(() => word() === "Boosted", "the word");
    assert.equal(await stored(key), code);
    const { config: read } = await saveConfigPart(() => nest(key, "(t) => Math.min(t, 7)"));
    config.val = read;
    await until(() => word() === "Custom", "the word");
    await flip(false);
    await until(() => word() === "Normal", "the word");
    await flip(true);
    await until(() => word() === "Custom", "her own code again, not the injector's");
    assert.equal(await stored(key), "(t) => Math.min(t, 7)");
    press(byClass(part.row(key), "strength__word"));
    assert.equal(store.app.activeTab, VIEWS.RAW.id, "it opens its code");
    config.val = (await saveConfigPart(() => nest(key, code))).config;
});

test("a switch whose value somebody wrote is on and says Custom, and comes back as it was", async () => {
    const key = "w5.gaming.NewMutantChanceDEC";
    const code = await stored(key);
    const put = async (value) => (config.val = (await saveConfigPart(() => nest(key, value))).config);
    const part = strengthOf("w5 gaming");
    const input = elements(part.row(key)).find((n) => n.nodeName === "input");
    const word = byClass(part.row(key), "strength__word");
    const hidden = () => word.hidden ?? word.attributes.hidden;
    assert.equal(hidden(), true, "on or off says it all");
    await put("t => 1");
    await until(() => hidden() === true && input.checked !== false, "the same value written another way is on");
    await put("(t) => 3");
    await until(() => hidden() === false && text(word) === "Custom", "the word");
    await input.listeners.change({ target: { checked: false } });
    assert.equal(await stored(key), "(t) => t");
    await input.listeners.change({ target: { checked: true } });
    assert.equal(await stored(key), "(t) => 3");
    await put(code);
});

test("a switch that couldn't save goes back, and says so", async () => {
    const part = strengthOf("w5 gaming");
    const key = "w5.gaming.NewMutantChanceDEC";
    const before = await stored(key);
    const input = elements(part.row(key)).find((n) => n.nodeName === "input");
    next = "fails";
    await input.listeners.change({ target: { checked: false } });
    assert.equal(input.checked, true);
    assert.equal(await stored(key), before);
    await until(() => byClass(part.row(key), "is-failed"), "the reason");
});

test("on a system's page the arrow opens it in the list's place, with the cheat's switch, and Back returns", async () => {
    await store.loadCheats();
    store.app.activeTab = VIEWS.PAGES.id;
    const panel = SystemCheats({ world: 5, system: "Gaming", id: "gaming" }, globalThis.document.createElement("div"));
    const opener = () =>
        elements(panel).find((n) => n.attributes["data-cheat"] === "w5 gaming" && byClass(n, "row-opener"));
    await until(opener, "the row with its arrow");
    const pane = byClass(panel, "strength-pane");
    const hidden = () => pane.hidden ?? pane.attributes.hidden;
    assert.equal(hidden(), true);
    press(byClass(opener(), "row-opener"));
    await until(() => byClass(pane, "strength__row"), "the values");
    assert.equal(hidden(), false);
    assert.equal(text(byClass(pane, "strength-pane__back")), "Gaming boosts");
    assert.ok(byClass(byClass(pane, "strength-pane__head"), "state-switch"));
    press(byClass(pane, "strength-pane__back"));
    await until(() => hidden() === true, "the list again");
});

test("where it stands in the page's place, a search of the page shows the page again", async (t) => {
    const { searchHits } = await importRepo("src/ui/menu/pageSearch.js");
    const page = { world: 5, system: "Gaming", id: "gaming-folded" };
    const before = store.app.menuPage;
    t.after(() => {
        store.app.menuPage = before;
        searchHits.val = null;
    });
    store.app.menuPage = ""; // a world's first page, opened from the rail
    const panel = SystemCheats(page, globalThis.document.createElement("div"));
    const row = () =>
        elements(panel).find((n) => n.attributes["data-cheat"] === "w5 gaming" && byClass(n, "row-opener"));
    await until(row, "the row with its arrow");
    press(byClass(row(), "row-opener"));
    await until(() => classes(panel).includes("is-deep"), "the values");
    searchHits.val = new Set();
    await until(() => !classes(panel).includes("is-deep"), "the page");
});
