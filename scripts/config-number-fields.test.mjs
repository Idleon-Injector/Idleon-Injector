// Settings number fields save on their own, on Enter: only a number is saved (an emptied cap field once saved "", which
// the game reads as a cap of 0), it is refused in place, Escape puts the cap back, and caps shown as 1e+21 take
// E-notation and the k/m/b/t shorthand.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
const { store } = await loadUi(router);
globalThis.requestAnimationFrame = () => {};

const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const classOf = (node) => String(node.attributes.class ?? "");

async function until(check, what) {
    for (let i = 0; i < 500; i++) {
        if (check()) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`timed out waiting for ${what}`);
}

const saved = [];
const realSave = router.routes.POST.get("/api/config/save");
router.routes.POST.set("/api/config/save", async (req, res) => {
    const body = await req.json();
    saved.push(body);
    return realSave({ json: async () => body }, res);
});

const { VIEWS } = await importRepo("src/ui/state/constants.js");
const { Config } = await importRepo("src/ui/components/views/Config.js");
store.app.activeTab = VIEWS.CONFIG.id;
const page = Config();
const row = (key) => elements(page).find((n) => n.attributes?.["data-config-key"] === `cheatConfig.maxval.${key}`);
const field = (key) => elements(row(key)).find((n) => n.nodeName === "input");
const controls = (key) => elements(row(key)).find((n) => classOf(n).includes("account-row__controls"));
const state = (key) => classOf(elements(row(key)).find((n) => classOf(n).startsWith("save-state")));
await until(() => field("creditcap") && field("bones"), "the settings to load");

// What the field shows: VanJS binds a plain field's value as an attribute on the fake DOM.
const shown = (input) => input.value ?? input.attributes.value;
const type = (key, value) => {
    const input = field(key);
    input.value = value;
    input.listeners.input({ target: input });
    // From here the field shows what its value binding sets.
    delete input.value;
};
const press = (key, name) => controls(key).listeners.keydown({ key: name, target: field(key), preventDefault() {} });
const enter = async (key) => {
    press(key, "Enter");
    await until(() => /save-state--(success|error)/.test(state(key)), `${key} to save or refuse`);
};

test("an emptied or half-typed cap is refused in place, nothing is saved, and Escape puts it back", async () => {
    const before = shown(field("creditcap"));
    // 1e400 and Infinity parse to Infinity, which the save would send as null: a cap of 0 again.
    for (const typed of ["", "-", "abc", "1e400", "Infinity"]) {
        const count = saved.length;
        type("creditcap", typed);
        await enter("creditcap");
        assert.match(state("creditcap"), /save-state--error/, `"${typed}" is refused`);
        assert.equal(saved.length, count, `"${typed}" is never saved`);
        press("creditcap", "Escape");
        await until(() => shown(field("creditcap")) === before, `"${typed}" to be put back`);
    }
});

test("a cap saves on Enter by itself, to the file and the game, and shows as it reads back", async () => {
    type("bones", "2e21");
    await enter("bones");
    assert.deepEqual(saved.at(-1), { cheatConfig: { maxval: { bones: 2e21 } } }, "only this setting is sent");
    await until(() => shown(field("bones")) === "2e+21", "the cap as it reads back");
    type("bones", "5b");
    await until(() => shown(field("bones")) === "5000000000", "the k/m/b/t shorthand to expand");
    const count = saved.length;
    press("bones", "Enter");
    await until(() => saved.length > count, "the second save");
    assert.equal(saved.at(-1).cheatConfig.maxval.bones, 5e9);
});
