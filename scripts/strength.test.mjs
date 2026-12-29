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
const { STRENGTH_WORDS } = await importRepo("src/ui/config/strengthWords.js");
const { configDescriptions } = await importRepo("src/ui/config/configDescriptions.js");
const { lastBulkAction } = await importRepo("src/ui/services/changeLog.js");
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
const typed = (input) => input.value ?? input.attributes.value;
/** All its box says: the fixed unit around the input's own text. */
const shown = (input) => {
    const [before, , after] = input.parentNode.parentNode.childNodes;
    return `${text(before)}${typed(input)}${text(after)}`;
};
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
    assert.equal(says(), "200%", "the line over the list says it is a floor");
    assert.equal(byClass(part.row(key), "strength__word"), undefined, "no way into the code");
    await type(part, key, "350", "success");
    await until(() => says() === "350%", "the words");
    assert.equal(await stored(key), "(t) => Math.max(t, 350)");
    press(byClass(part.row(key), "strength__free"));
    await until(async () => (await stored(key)) === "(t) => t", "the game's own");
    await until(() => says() === "Normal", "the word");
    press(byClass(part.row(key), "strength__reset"));
    await until(async () => (await stored(key)) === code, "the injector's own");
    await until(() => says() === "200%", "the words");
    const other = strengthOf("w6 windwalker");
    assert.equal(
        shown(other.field("w6.windwalker.TempestWepDropChance")),
        "At least 10%",
        "few floors here: each says so"
    );
});

test("a value that is code: on, off is the game's own, on is the same code again, and Custom once it was written", async () => {
    const part = strengthOf("w5 gaming");
    const key = "w5.gaming.SproutCapacity";
    const code = await stored(key);
    const word = () => text(byClass(part.row(key), "strength__word"));
    const flip = (checked) =>
        elements(part.row(key))
            .find((n) => n.nodeName === "input")
            .listeners.change({ target: { checked } });
    const isOn = () => elements(part.row(key)).find((n) => n.nodeName === "input").checked !== false;
    assert.equal(word(), "Normal");
    const mark = byClass(part.row(key), "strength__word");
    assert.equal(mark.hidden ?? mark.attributes.hidden, true, "its switch says it");
    assert.ok(isOn());
    assert.doesNotMatch(text(part.node), /=>/, "the code itself is only in Raw settings");
    await flip(false);
    assert.equal(await stored(key), "(t) => t");
    await flip(true);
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

const button = (part, label) => elements(part.node).find((n) => n.nodeName === "button" && text(n) === label);
const isNow = (node) => classes(node).includes("is-now");
const put = async (key, value) => (config.val = (await saveConfigPart(() => nest(key, value))).config);
const all = async (command) =>
    Object.fromEntries(
        await Promise.all(
            STRENGTH_WORDS[command].flatMap(([, rows]) =>
                rows.map(async ([key]) => [key, await stored(key.replace("cheatConfig.", ""))])
            )
        )
    );

test("a long list is calm: what a value does stands before the game's name, and a short one stays as it was", () => {
    const part = strengthOf("w4 mainframe");
    assert.ok(classes(part.node).includes("strength--calm"));
    assert.match(text(part.node), /^Boost allAll normalIf your own value is higher, it stays\.Fighting/);
    const row = part.row("w4.mainframe.0");
    assert.equal(text(byClass(row, "account-row__titles")), "More damageAnimal Farm");
    assert.equal(part.field("w4.mainframe.0").attributes["aria-label"], "More damage, Animal Farm");
    assert.equal(shown(part.field("w4.mainframe.11")), "1.2×");
    const holes = strengthOf("w5 holes");
    assert.ok(button(holes, "Boost all"));
    assert.doesNotMatch(text(holes.node), /it stays/, "its values multiply the player's own");
    const short = strengthOf("w2 roo");
    assert.ok(!classes(short.node).includes("strength--calm"));
    assert.equal(button(short, "Boost all"), undefined);
});

test("All normal and Boost all: one save each, a player's own values come back, and Undo puts back what was", async () => {
    const own = "w4.mainframe.0";
    const factory = await all("w4 mainframe");
    await put(own, "(t) => Math.max(t, 900)");
    const before = await all("w4 mainframe");
    const part = strengthOf("w4 mainframe");
    const [boost, normal] = [button(part, "Boost all"), button(part, "All normal")];
    assert.ok(isNow(boost) && !isNow(normal));

    const count = saved.length;
    press(normal);
    await until(() => isNow(normal) && !isNow(boost), "all normal");
    assert.equal(saved.length, count + 1, "one save");
    assert.deepEqual(
        new Set(Object.values(await all("w4 mainframe"))),
        new Set(["(t) => t"]),
        "numbers, switches and code"
    );
    await until(() => lastBulkAction.val?.action.anchor === normal, "the Undo");
    await lastBulkAction.val.action.undo();
    assert.deepEqual(await all("w4 mainframe"), before);

    press(normal);
    await until(() => isNow(normal), "all normal");
    press(boost);
    await until(() => isNow(boost), "all boosted");
    assert.deepEqual(await all("w4 mainframe"), before, "her 900%, the injector's for the rest");

    // One value on, one normal: only the normal one is boosted.
    await put("w4.mainframe.1", "(t) => t");
    await until(() => !isNow(boost), "one to boost");
    press(boost);
    await until(() => isNow(boost), "all boosted");
    assert.deepEqual(await all("w4 mainframe"), before);
    await put(own, factory[`cheatConfig.${own}`]);
});

test("Boost all leaves alone what the injector leaves alone; where that is every value, each gets 2×", async () => {
    const part = strengthOf("w5 sailing");
    const before = await all("w5 sailing");
    press(button(part, "All normal"));
    await until(() => isNow(button(part, "All normal")), "all normal");
    press(button(part, "Boost all"));
    await until(() => isNow(button(part, "Boost all")), "all boosted");
    assert.deepEqual(await all("w5 sailing"), before);
    assert.equal(await stored("w5.sailing.MaxChests"), "(t) => t", "too many can break cloud saves");

    const meals = strengthOf("w4 meals");
    assert.ok(isNow(button(meals, "All normal")) && !isNow(button(meals, "Boost all")));
    press(button(meals, "Boost all"));
    await until(() => isNow(button(meals, "Boost all")), "all boosted");
    assert.deepEqual(new Set(Object.values(await all("w4 meals"))), new Set(["(t) => t * 2"]));
    press(button(meals, "All normal"));
    await until(() => isNow(button(meals, "All normal")), "all normal");
});

test("Boost all that couldn't save says so beside it, changes nothing, and works when pressed again", async () => {
    const part = strengthOf("w6 ninja");
    const before = await all("w6 ninja");
    const normal = button(part, "All normal");
    next = "fails";
    press(normal);
    await until(() => /Couldn't save\. Try again\./.test(text(byClass(part.node, "strength__alls"))), "the reason");
    assert.deepEqual(await all("w6 ninja"), before);
    press(normal);
    await until(() => isNow(normal), "all normal");
    assert.doesNotMatch(text(byClass(part.node, "strength__alls")), /Couldn't/);
    await until(() => lastBulkAction.val?.action.anchor === normal, "the Undo");
    // Changed somewhere else since: Undo would write over it.
    await put("w6.ninja.Stealth", "(t) => t * 7");
    await assert.rejects(lastBulkAction.val.action.undo(), /changed since/);
    assert.equal(await stored("w6.ninja.Stealth"), "(t) => t * 7");
    await put("w6.ninja.Stealth", "(t) => t");
    await lastBulkAction.val.action.undo();
    assert.deepEqual(await all("w6 ninja"), before);
});

test("a value nobody gave words still shows, last and under no heading", (t) => {
    const key = "cheatConfig.w6.ninja.NewThing";
    configDescriptions[key] = "Ninja: Chance of a new thing. (lower is better)";
    config.val = structuredClone(config.val);
    config.val.cheatConfig.w6.ninja.NewThing = config.val.defaultConfig.cheatConfig.w6.ninja.NewThing = "(t) => t / 2";
    t.after(() => delete configDescriptions[key]);
    const part = strengthOf("w6 ninja");
    const last = elements(part.node)
        .filter((n) => classes(n).includes("strength__group"))
        .at(-1);
    assert.equal(byClass(last, "strength__title"), undefined);
    assert.equal(text(byClass(last, "account-row__name")), "Chance of a new thing");
    assert.equal(shown(part.field("w6.ninja.NewThing")), "2× lower");
});

test("the unit is no part of the text: the field holds the number, and a press on the unit selects it", async () => {
    const part = strengthOf("w6 farming");
    const key = "w6.farming.GrowthReq";
    const input = part.field(key);
    let selected = 0;
    input.focus = () => input.listeners.focus({ target: input });
    input.select = () => selected++;
    assert.equal(typed(input), "5");
    assert.equal(shown(input), "5× faster");
    const units = input.attributes["aria-describedby"].split(" ");
    const box = byClass(part.row(key), "number-input-wrapper");
    assert.deepEqual(
        units.map((id) => text(elements(box).find((n) => n.attributes.id === id))),
        ["", "× faster"],
        "a screen reader hears it with the number"
    );
    const unit = byClass(box, "number-input__unit");
    unit.closest = () => null;
    let kept = false;
    box.listeners.mousedown({ button: 0, target: unit, preventDefault: () => (kept = true) });
    assert.ok(kept && selected > 0, "the cursor is in the number, all of it selected");

    // Typed with a unit, the fixed one steps aside until it is saved.
    input.value = "8x faster";
    input.listeners.input({ target: input });
    await until(() => shown(input) === "8x faster", "one unit");
    input.listeners.blur({ target: input });
    await until(() => shown(input) === "8× faster", "the number and its unit");
    assert.equal(typed(input), "8");
});

test("at rest the game's own is a word, and while its field is open the number behind it", async () => {
    const part = strengthOf("w4 meals");
    const input = part.field("w4.meals.Mcook");
    assert.equal(shown(input), "Normal");
    input.listeners.focus({ target: input });
    await until(() => shown(input) === "1×", "the number");
    input.listeners.blur({ target: input });
    await until(() => shown(input) === "Normal", "the word");
    const price = strengthOf("w5 gaming").field("w5.gaming.BoxCost");
    assert.equal(shown(price), "Free");
    price.listeners.focus({ target: price });
    await until(() => shown(price) === "0× cheaper", "the number");
    price.listeners.blur({ target: price });
    await until(() => shown(price) === "Free", "the word");
});

test("a setting the injector has no default for starts from the game's own: Boost all leaves it, and says it saved", async () => {
    // config.js only shows SF_costo in a comment; this player put it in config.custom.js.
    const key = "w6.royal.SF_costo";
    await put(key, "(t) => t");
    await put("w6.royal.RatDMG", "(t) => t");
    const part = strengthOf("w6 royal");
    const boost = button(part, "Boost all");
    assert.equal(shown(part.field(key)), "Normal");
    press(boost);
    await until(() => isNow(boost), "all boosted");
    await until(() => lastBulkAction.val?.action.anchor === boost, "the Undo");
    assert.doesNotMatch(text(byClass(part.node, "strength__alls")), /Couldn't/);
    assert.equal(await stored("w6.royal.RatDMG"), "(t) => t * 2");
    assert.equal(await stored(key), "(t) => t");

    await type(part, key, "4", "success");
    assert.equal(await stored(key), "(t) => t / 4", "its field sets it");
    press(button(part, "All normal"));
    await until(async () => (await stored(key)) === "(t) => t", "all normal");
    press(boost);
    await until(async () => (await stored(key)) === "(t) => t / 4", "her own value again");
});
