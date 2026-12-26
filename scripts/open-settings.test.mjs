// A cheat's settings at its row: Escape waits for a save that still runs in them, and what the search leads to opens
// whatever the settings left behind say.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";

await loadUi();
const heard = {};
globalThis.document.addEventListener = (type, run) => (heard[type] = run);
globalThis.requestAnimationFrame = () => {};
const { useOpenSettings } = await importRepo("src/ui/components/openSettings.js");

// The settings of the row: a save running in them, or one that failed.
let saving = false;
let failed = false;
const settings = {
    querySelector: (of) => ((of.includes("loading") ? saving : failed) ? {} : null),
    contains: () => false,
};
const row = { querySelector: (of) => (of === ".row-detail" ? settings : { focus() {} }), contains: () => false };
const open = useOpenSettings((id) => (id ? row : null));
const press = (key) => open.onkeydown({ key, preventDefault() {}, stopPropagation() {} });
const wait = () => new Promise((resolve) => setTimeout(resolve, 80));

test("Escape closes at once, and after a save that runs only when it worked", async () => {
    open.open("a");
    press("Escape");
    assert.equal(open.val, null, "nothing runs: closed at once");

    open.open("a");
    saving = true;
    press("Escape");
    await wait();
    assert.equal(open.val, "a", "open while the save runs");
    saving = false;
    failed = true;
    await wait();
    assert.equal(open.val, "a", "still open, saying why it failed");
    press("Escape");
    assert.equal(open.val, null, "the next Escape closes them");

    failed = false;
    open.open("a");
    saving = true;
    press("Escape");
    saving = false;
    await until(() => open.val === null, "the settings to close once saved");
});

test("what the menu's search leads to opens over a refused value", async () => {
    open.open("a");
    failed = true;
    heard.focusin({ target: {}, relatedTarget: null }); // Ctrl K
    press("k");
    heard.focusin({ target: {}, relatedTarget: null });
    open.open("b");
    assert.equal(open.val, "b");
    await wait();
    assert.equal(open.val, "b", "an older close changes nothing");
    failed = false;
});
