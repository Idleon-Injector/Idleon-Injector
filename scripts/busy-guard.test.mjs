// #470: a page's reload (an Undo in History, a write that landed in part, a page shown again after a settings change)
// waits for the row edits the page has queued or running, so each edit lands and the reload reads after them. Each
// test: two edits, the second queued behind the first, then a reload asked for while the first still writes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const gga = game.gga;
const ola = gga.OptionsListAccount;
const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");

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
// A value shows in its field (VanJS writes a bound value to the attribute here).
const fieldValue = (row) => String(inputs(row)[0]?.attributes.value ?? "");
const rowName = (row) => text(byClass(row, "account-row__name")[0]);
const findRow = (root, label) => byClass(root, "account-row").find((row) => rowName(row) === label);
const saveState = (row) => classes(byClass(row, "save-state")[0] ?? { attributes: {} });
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );
const switchOf = (row) => elements(row).find((node) => node.attributes.role === "switch");
const wordsOf = (row) => text(byClass(row, "state-switch__words")[0]);
const switchRows = (root, words) => byClass(root, "account-row").filter((row) => switchOf(row) && wordsOf(row) === words);

async function openPage(file, ready) {
    const root = (await importRepo(file)).default.component();
    await until(() => ready(root) && pageRead(root), `${file} to load`);
    return root;
}

// The player types a value and presses Enter; resolves once the row says how its save went.
const commit = (row, value) => {
    const [input] = inputs(row);
    input.value = String(value);
    input.listeners.input({ target: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
    return until(() => /save-state--(success|error)/.test(saveState(row)), `${rowName(row)}'s save`);
};
// The player flips a switch: the browser has already moved the box, then reports the change.
const flip = (row, on) => switchOf(row).listeners.change({ target: { checked: on } });

// `first()` starts an edit; once its write waits on the game, `second()` starts another (it waits its turn behind the
// first) and a reload is asked for, as an Undo in History does. Writes then land. `afterWrites` runs once the second
// write landed: what it changes in the game shows only once the page reads after both edits. Returns the reads made
// while a write was still running, of the game paths `pageReads` names (the page's load reads them): a reload that
// waits makes none.
async function reloadDuringTwoEdits(t, { first, second, afterWrites, pageReads }) {
    const realFetch = globalThis.fetch;
    let open;
    const gate = new Promise((resolve) => (open = resolve));
    let writing = 0;
    let written = 0;
    const readsWhileWriting = [];
    globalThis.fetch = async (url, options) => {
        if (!/\/game\/gga\/(write|delete)/.test(String(url))) {
            // Only this page's reads: a page an earlier test opened also reads again at the reload.
            const body = String(options?.body ?? "");
            if (writing && pageReads.some((path) => body.includes(`"${path}"`))) readsWhileWriting.push(body);
            return realFetch(url, options);
        }
        writing++;
        try {
            await gate;
            return await realFetch(url, options);
        } finally {
            writing--;
            if (++written === 2) afterWrites();
        }
    };
    t.after(() => {
        globalThis.fetch = realFetch;
        open();
    });

    const one = first();
    await until(() => writing > 0, "the first edit's write to reach the game");
    const two = second();
    reloadPlace.val = { view: "", page: "" };
    await new Promise((resolve) => setTimeout(resolve, 20)); // VanJS runs the page's reload watch on a later turn
    open();
    await Promise.all([one, two]);
    return readsWhileWriting;
}

test("Player Levels: a reload asked for while two level edits save waits for both, then reads", async (t) => {
    const before = gga.Lv0.slice();
    t.after(() => gga.Lv0.splice(0, before.length, ...before));
    // A skill's level is Lv0[its place in SkillNames + 1].
    const skills = ["Mining", "Smithing", "Chopping"];
    const [a, b, c] = skills.map((skill) => gga.CustomLists.h.SkillNames.indexOf(skill) + 1);
    const root = await openPage("src/ui/pages/account/player/1-levels.js", (r) => findRow(r, "Chopping level"));
    const [first, second, third] = skills.map((skill) => findRow(root, `${skill} level`));
    const [one, two] = [before[a] + 3, before[b] + 4];

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => commit(first, one),
        second: () => commit(second, two),
        afterWrites: () => (gga.Lv0[c] = before[c] + 5), // the game moved on
        pageReads: ["gga.Lv0"],
    });
    await until(() => fieldValue(third) === String(before[c] + 5), "the reload to read after both edits");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.match(saveState(first), /save-state--success/);
    assert.match(saveState(second), /save-state--success/, "the queued edit isn't refused");
    assert.deepEqual([gga.Lv0[a], gga.Lv0[b]], [one, two], "both levels landed");
    assert.equal(fieldValue(first), String(one), "the reload shows what the edits saved");
    assert.equal(fieldValue(second), String(two));
});

test("Bribes: a reload asked for while two switches save waits for both, then reads", async (t) => {
    const bribes = gga.BribeStatus;
    const before = bribes.slice();
    t.after(() => bribes.splice(0, before.length, ...before));
    bribes.splice(0, 4, 1, 1, 0, 0);
    const root = await openPage("src/ui/pages/world-1/bribes/bribes.js", (r) => findRow(r, "Sleeping on the Job"));
    const [first, second] = ["Mandatory Fire Sale", "Sleeping on the Job"].map((name) => findRow(root, name));
    const owned = switchRows(root, "Owned")[0]; // bribe 0

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        afterWrites: () => (bribes[0] = 0),
        pageReads: ["gga.BribeStatus"],
    });
    await until(() => wordsOf(owned) === "", "the reload to read after both edits");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.deepEqual(bribes.slice(2, 4), [1, 1], "both flips landed");
    assert.equal(wordsOf(first), "Owned");
    assert.equal(wordsOf(second), "Owned");
});

test("Event Shop: a reload asked for while two switches save waits for both, then reads", async (t) => {
    const before = ola[311];
    t.after(() => (ola[311] = before));
    const root = await openPage(
        "src/ui/pages/account/event-shop/event-shop.js",
        (r) => byClass(r, "state-switch").length > 2
    );
    const [first, second, third] = switchRows(root, "");
    // The third item off, by its letter (the list is in the game's order).
    const letters = gga.Number2Letter;
    const thirdLetter = letters.filter((letter) => !String(before).includes(letter))[2];

    const readsWhileWriting = await reloadDuringTwoEdits(t, {
        first: () => flip(first, true),
        second: () => flip(second, true),
        afterWrites: () => (ola[311] += thirdLetter),
        pageReads: ["gga.OptionsListAccount[311]"],
    });
    await until(() => wordsOf(third) === "Owned", "the reload to read after both edits");

    assert.deepEqual(readsWhileWriting, [], "the reload waited for both edits");
    assert.equal(String(ola[311]).length, String(before).length + 3, "both flips landed");
    assert.equal(wordsOf(first), "Owned");
    assert.equal(wordsOf(second), "Owned");
});
