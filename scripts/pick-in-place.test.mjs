// A pick out of a list that opens in place (PickInPlace.js): its keys, its cross, and a press that comes twice.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = (run) => setTimeout(run);
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { PickInPlace } = await importRepo("src/ui/components/views/account/components/PickInPlace.js");

const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const value = (attr) => (typeof attr === "function" ? attr() : attr) ?? "";
const byClass = (root, name) =>
    elements(root).filter((node) => String(value(node.attributes.class)).split(" ").includes(name));

const GENES = [
    { id: "a", label: "Breeder", note: "More eggs", group: "In the Fenceyard" },
    { id: "b", label: "Shiny", note: "More colours", group: "In the Fenceyard" },
    { id: "c", label: "Fighter", note: "Twice the power", group: "In combat" },
];
const make = (more = {}) => {
    const picks = [];
    const pick = PickInPlace({
        name: "Gene",
        opener: "Breeder",
        options: () => GENES,
        onPick: (id) => picks.push(id),
        panelClass: "press-items",
        search: true,
        ...more,
    });
    van.add(globalThis.document.body, pick.opener, pick.panel);
    pick.panel.closest = () => null; // it stands in no page's right side here
    let now = 1000;
    const press = (node, { after = 1000, detail = 1 } = {}) =>
        node.listeners.click({ detail, isTrusted: true, timeStamp: (now += after) });
    const key = (node, name, more = {}) =>
        node.listeners.keydown({ key: name, preventDefault() {}, stopPropagation() {}, ...more });
    return {
        ...pick,
        picks,
        press,
        key,
        field: byClass(pick.panel, "pick-in-place__search")[0],
        cross: byClass(pick.panel, "pick-in-place__close")[0],
        rows: () => byClass(pick.panel, "pick-in-place__option"),
        type: (words) => byClass(pick.panel, "pick-in-place__search")[0].listeners.input({ target: { value: words } }),
    };
};

test("each group's heading stands once, over its own options", async () => {
    const pick = make();
    await until(() => pick.rows().length === 3, "the options");
    assert.deepEqual(byClass(pick.panel, "pick-in-place__group").map(text), ["In the Fenceyard", "In combat"]);
});

test("Enter in the search picks the first match, and nothing before a word is typed or while the key is held", async () => {
    const pick = make();
    pick.press(pick.opener);
    pick.key(pick.field, "Enter");
    pick.type("fight");
    await until(() => pick.rows().length === 1, "the match");
    pick.key(pick.field, "Enter", { repeat: true });
    assert.deepEqual(pick.picks, []);
    assert.equal(pick.isOpen(), true);
    pick.key(pick.field, "Enter");
    assert.deepEqual(pick.picks, ["c"]);
    assert.equal(pick.isOpen(), false);
});

test("the second press of a double press neither closes the list nor picks from it", async () => {
    const pick = make();
    pick.press(pick.opener);
    pick.press(pick.opener, { after: 80, detail: 2 });
    assert.equal(pick.isOpen(), true);
    pick.press(pick.rows()[0], { after: 80, detail: 2 });
    pick.press(pick.cross, { after: 40, detail: 3 });
    assert.deepEqual([pick.picks, pick.isOpen()], [[], true]);
    pick.press(pick.rows()[1]);
    assert.deepEqual([pick.picks, pick.isOpen()], [["b"], false]);
});

test("the cross and Escape close the list, and the opener has the focus again", async () => {
    const pick = make();
    for (const leave of [() => pick.press(pick.cross), () => pick.key(pick.panel, "Escape")]) {
        pick.press(pick.opener);
        assert.equal(pick.isOpen(), true);
        leave();
        assert.equal(pick.isOpen(), false);
        assert.equal(globalThis.document.activeElement, pick.opener);
    }
    assert.deepEqual(pick.picks, []);
});

test("where the list is all there is, its cross does what the page says instead", async () => {
    let left = 0;
    const pick = make({ startOpen: true, onLeave: () => left++ });
    pick.press(pick.cross);
    pick.key(pick.panel, "Escape");
    assert.deepEqual([left, pick.isOpen()], [2, true]);
});

test("without options it says why, and with a word that fits none that nothing matches", async () => {
    const pick = make({ options: () => [], none: () => "Reading the items" });
    const says = () => text(byClass(pick.panel, "pick-in-place__none")[0]);
    assert.equal(says(), "Reading the items");
    pick.type("zz");
    await until(() => says() === "Nothing matches.", "the words for no match");
});
