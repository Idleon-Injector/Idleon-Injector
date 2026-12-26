// Printer saves on the fake game, driven through the listeners a player triggers: a value typed or a press made
// while another slot saves isn't lost, and every slot keeps its Undo.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const gga = game.gga;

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
const click = (node) => node.listeners.click({ preventDefault() {}, currentTarget: node, target: node });
const button = (root, label) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === label);
const saveState = (row) => classes(byClass(row, "save-state")[0] ?? { attributes: {} });
const pageRead = (root) =>
    !byClass(root, "account-page-shell__body").some((node) =>
        String(node.attributes.class).includes("is-hidden-until-ready")
    );

async function openPage(file, ready) {
    const root = (await importRepo(file)).default.component();
    await until(() => ready(root) && pageRead(root), `${file} to load`);
    return root;
}

const type = (input, value) => {
    input.value = String(value);
    input.listeners.input({ target: input });
};
const enter = (row, input) => row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
const saved = (row) => /save-state--(success|error)/.test(saveState(row));

const undoOffered = (row) => byClass(row, "save-state__undo")[0]?.attributes.hidden === false;

// Hold every write-many (every request with `reads`) until release(): a save the game hasn't answered yet.
function holdWrites({ reads = false } = {}) {
    const realFetch = globalThis.fetch;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let held = 0;
    globalThis.fetch = async (url, options) => {
        if (reads || String(url).includes("write-many")) {
            held++;
            await gate;
        }
        return realFetch(url, options);
    };
    return {
        held: () => held,
        release: () => {
            globalThis.fetch = realFetch;
            release();
        },
    };
}

const openPrinter = () =>
    openPage("src/ui/pages/world-3/3d-printer/printer.js", (r) => byClass(r, "item-slot").length > 0);
/** A character's slot (the first one's, "Sample 1"), pressed so its row is open; the row. */
const slotNode = (root, label, character = 0) => {
    const [kind, number] = label.split(" ");
    const [part, at] = kind === "Print" ? [1, number - 1] : number > 5 ? [2, number - 6] : [0, number - 1];
    const person = byClass(root, "printer-person")[character];
    return byClass(byClass(person, "printer-slots")[part], "item-slot")[at];
};
/** Presses a slot and hands back its right side; it stays there while another slot is pressed. */
const openSlot = async (root, label, character = 0) => {
    const node = slotNode(root, label, character);
    if (node.attributes["aria-pressed"] !== "true") node.listeners.click({ currentTarget: node, detail: 1 });
    const own = `${byClass(root, "printer-person__name")[character].attributes.title} ${label}`;
    let side;
    await until(
        () => (side = byClass(root, "printer-slot").find((one) => one.attributes["data-change-label"] === own)),
        `${own} on the right`
    );
    return side;
};
const itemOf = (side) => text(byClass(side, "press-head__name")[0]).trim();
const printerSlot = (sample) => 5 + 2 * (sample - 1); // the selected character's sample, as Printer[item, qty]

test("Printer keeps a quantity typed while that slot saves, and the next Enter saves it", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const root = await openPrinter();
    const row = await openSlot(root, "Sample 1");
    const input = inputs(row)[0];
    const hold = holdWrites();
    t.after(hold.release);

    input.listeners.focus?.({ target: input });
    type(input, 5000);
    enter(row, input);
    await until(() => hold.held() === 1, "the first save to reach the game");
    type(input, 7000);
    enter(row, input);
    hold.release();
    await until(() => gga.Printer[printerSlot(1) + 1] === 7000, "the second quantity to be saved");
    await until(() => /save-state--success/.test(saveState(row)), "the ✓");
    assert.equal(input.value, "7K", "the field shows the quantity saved last");
});

// Review of #131: the save's end put the saved quantity back over one typed while it waited, so Enter saved nothing.
test("Printer keeps a quantity typed while that slot saves, until its own Enter", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const root = await openPrinter();
    const row = await openSlot(root, "Sample 1");
    const input = inputs(row)[0];
    const hold = holdWrites();
    t.after(hold.release);

    type(input, 5000);
    enter(row, input);
    await until(() => hold.held() === 1, "the first save to reach the game");
    type(input, 7000);
    hold.release();
    await until(() => /save-state--success/.test(saveState(row)), "the first save's ✓");
    assert.equal(gga.Printer[printerSlot(1) + 1], 5000);
    assert.equal(input.value, "7000", "the quantity typed while the save waited stays");
    enter(row, input);
    await until(() => gga.Printer[printerSlot(1) + 1] === 7000, "the typed quantity to be saved");
});

test("Printer saves a slot's Enter pressed while another slot saves", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const root = await openPrinter();
    const [first, second] = [await openSlot(root, "Sample 3"), await openSlot(root, "Sample 4")];
    const hold = holdWrites();
    t.after(hold.release);

    type(inputs(first)[0], 3333);
    enter(first, inputs(first)[0]);
    await until(() => hold.held() === 1, "Sample 3's save to reach the game");
    type(inputs(second)[0], 4444);
    enter(second, inputs(second)[0]);
    hold.release();
    await until(() => gga.Printer[printerSlot(4) + 1] === 4444, "Sample 4's save");
    assert.equal(gga.Printer[printerSlot(3) + 1], 3333);
    await until(() => /save-state--success/.test(saveState(second)), "Sample 4's ✓");
});

// The first save hasn't claimed its History action yet while it reads the game; the second waits its whole turn.
test("Printer keeps each slot's Undo when a second slot's Enter lands while the first still reads", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const root = await openPrinter();
    const [first, second] = [await openSlot(root, "Sample 3"), await openSlot(root, "Sample 4")];
    const hold = holdWrites({ reads: true });
    t.after(hold.release);

    type(inputs(first)[0], 3333);
    enter(first, inputs(first)[0]);
    await until(() => hold.held() > 0, "Sample 3's save to read the game");
    type(inputs(second)[0], 4444);
    enter(second, inputs(second)[0]);
    hold.release();
    await until(() => saved(first) && saved(second), "both saves to end");
    assert.deepEqual([gga.Printer[printerSlot(3) + 1], gga.Printer[printerSlot(4) + 1]], [3333, 4444]);
    assert.ok(undoOffered(first), "Sample 3 offers Undo");
    assert.ok(undoOffered(second), "Sample 4 offers Undo");
});

test("Printer keeps each slot's Undo when Clear is pressed while another slot's save reads", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const root = await openPrinter();
    const [draftRow, clearRow] = [await openSlot(root, "Sample 3"), await openSlot(root, "Sample 4")];
    const clear = button(clearRow, "Clear");
    const hold = holdWrites({ reads: true });
    t.after(hold.release);

    type(inputs(draftRow)[0], 3030);
    draftRow.listeners.focusout({ target: inputs(draftRow)[0], relatedTarget: clear, currentTarget: draftRow });
    await until(() => hold.held() > 0, "Sample 3's save to read the game");
    clear.listeners.click({ currentTarget: clear, preventDefault() {} });
    hold.release();
    await until(() => saved(draftRow) && saved(clearRow), "both saves to end");
    assert.deepEqual([gga.Printer[printerSlot(3) + 1], gga.Printer[printerSlot(4)]], [3030, "Blank"]);
    assert.ok(undoOffered(draftRow), "Sample 3 offers Undo");
    assert.ok(undoOffered(clearRow), "Sample 4 offers Undo");
});

// Clear takes one thing out of a slot, so it saves at once with Undo in its row, like a × on a star sign's player.
test("Printer's Clear saves at once, and the press also saves another slot's draft", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const root = await openPrinter();
    const [draftRow, clearRow] = [await openSlot(root, "Sample 3"), await openSlot(root, "Sample 4")];
    const clear = button(clearRow, "Clear");
    assert.ok(clear, "Sample 4 holds something to clear");

    type(inputs(draftRow)[0], 3030);
    // The mousedown on Clear moves focus out of Sample 3's row (its save starts), then the click lands.
    draftRow.listeners.focusout({ target: inputs(draftRow)[0], relatedTarget: clear, currentTarget: draftRow });
    clear.listeners.click({ currentTarget: clear, preventDefault() {} });
    assert.equal(clear.attributes["data-again"], undefined, "it doesn't ask");

    await until(() => saved(draftRow) && saved(clearRow), "both saves to end");
    assert.deepEqual([gga.Printer[printerSlot(3) + 1], gga.Printer[printerSlot(4)]], [3030, "Blank"]);
    await until(() => undoOffered(clearRow), "Sample 4 to offer Undo");
});

// Review of #207: Clear's end emptied the row's draft, so an item picked while Clear read the game was saved but the
// row went on showing Empty.
test("Printer keeps an item picked while Clear runs, and shows it once saved", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const root = await openPrinter();
    const row = await openSlot(root, "Sample 4");
    const quantity = gga.Printer[printerSlot(4) + 1];
    const opener = byClass(row, "pick-in-place__opener")[0];
    const nameOf = (id) => String(gga.ItemDefinitionsGET.h[id]?.h?.displayName ?? "").replace(/_/g, " ");
    click(opener);
    const option = byClass(row, "pick-in-place__option").find(
        (node) => text(node).trim() !== nameOf(gga.Printer[printerSlot(4)])
    );
    const picked = Object.keys(gga.ItemDefinitionsGET.h).find((id) => nameOf(id) === text(option).trim());
    click(opener);
    const hold = holdWrites({ reads: true });
    t.after(hold.release);

    click(button(row, "Clear"));
    await until(() => hold.held() > 0, "Clear to read the game");
    click(opener);
    click(option);
    hold.release();
    await until(() => gga.Printer[printerSlot(4)] === picked && saved(row), "the picked item to be saved");
    assert.equal(gga.Printer[printerSlot(4) + 1], quantity);
    await until(() => itemOf(row) === text(option).trim(), "the row to show the picked item");
    assert.notEqual(inputs(row)[0].value, "0", "with the quantity saved with it");
});

// Review of #207: Clear's own read moved the clean row to the game's newer quantity, which then counted as an edit
// typed while Clear ran: the row went on showing it beside the cleared slot, and leaving the row saved it back.
test("Printer's Clear leaves the row cleared when the game's quantity changed before it", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const root = await openPrinter();
    const row = await openSlot(root, "Sample 4");
    assert.notEqual(gga.Printer[printerSlot(4)], "Blank");
    gga.Printer[printerSlot(4) + 1] += 10; // the game's newer quantity; the row still shows the old one

    click(button(row, "Clear"));
    await until(() => saved(row), "Clear to end");
    assert.deepEqual(gga.Printer.slice(printerSlot(4), printerSlot(4) + 2), ["Blank", 0]);
    assert.ok(itemOf(row) === "Empty", "the row shows the slot empty");
    assert.equal(inputs(row)[0].value, "0");
    row.listeners.focusout({ target: inputs(row)[0], relatedTarget: null, currentTarget: row });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(gga.Printer.slice(printerSlot(4), printerSlot(4) + 2), ["Blank", 0], "leaving saves nothing");
});

// Review of #207: a quantity typed while Clear wrote, then taken back with Escape, still counted as a newer draft, so
// the row went on showing the item and quantity Clear had just taken out.
test("Printer's Clear shows the slot empty when an edit made while it wrote was taken back with Escape", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const root = await openPrinter();
    const row = await openSlot(root, "Sample 4");
    const input = inputs(row)[0];
    assert.notEqual(gga.Printer[printerSlot(4)], "Blank");
    const hold = holdWrites();
    t.after(hold.release);

    click(button(row, "Clear"));
    await until(() => hold.held() === 1, "Clear's write to reach the game");
    type(input, 77);
    row.listeners.keydown({ key: "Escape", target: input, preventDefault() {} });
    hold.release();
    await until(() => saved(row), "Clear to end");
    assert.deepEqual(gga.Printer.slice(printerSlot(4), printerSlot(4) + 2), ["Blank", 0]);
    assert.ok(itemOf(row) === "Empty", "the row shows the slot empty");
    assert.equal(inputs(row)[0].value, "0");
});

// Review of #131: while an Undo's reload waited for another slot's write, an item picked on the undone row saved with
// the quantity the row still showed, over the one the Undo put back.
test("Printer saves nothing while an Undo's reload waits, then keeps the picked item with the game's quantity", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
    const root = await openPrinter();
    const [undone, other] = [await openSlot(root, "Sample 1"), await openSlot(root, "Sample 3")];
    // The slot's title opens its items in place; an item there is picked by its name.
    const opener = byClass(undone, "pick-in-place__opener")[0];
    const nameOf = (id) => String(gga.ItemDefinitionsGET.h[id]?.h?.displayName ?? "").replace(/_/g, " ");
    click(opener);
    const option = byClass(undone, "pick-in-place__option").find(
        (node) => text(node).trim() !== nameOf(gga.Printer[printerSlot(1)])
    );
    const picked = Object.keys(gga.ItemDefinitionsGET.h).find((id) => nameOf(id) === text(option).trim());
    const hold = holdWrites();
    t.after(hold.release);

    type(inputs(other)[0], 3333);
    enter(other, inputs(other)[0]);
    await until(() => hold.held() === 1, "Sample 3's save to reach the game");
    gga.Printer[printerSlot(1) + 1] = 123; // an Undo put Sample 1's old quantity back
    reloadPlace.val = { view: "", page: "" };
    await new Promise((resolve) => setTimeout(resolve)); // VanJS runs the page's reload watch on the next turn
    click(option);
    enter(undone, inputs(undone)[0]);
    hold.release();
    // A save let through would run before the reload, which would then show its quantity instead.
    await until(() => inputs(undone)[0].value === "123", "the reload to show the quantity the Undo put back");
    assert.equal(gga.Printer[printerSlot(1) + 1], 123, "nothing saved over the Undo");
    assert.equal(itemOf(undone), text(option).trim(), "the picked item stays a draft");
    enter(undone, inputs(undone)[0]);
    await until(() => gga.Printer[printerSlot(1)] === picked, "the picked item to be saved");
    assert.equal(gga.Printer[printerSlot(1) + 1], 123, "with the quantity the game holds");
});

// Review of #131: an Undo's reload read the game while a slot write was still running, and its older answer put the
// old quantity back on that row; the reload now waits for the slot writes.
test("Printer's reload after an Undo waits for a slot write still running", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const { reloadPlace } = await importRepo("src/ui/services/changeLog.js");
    const root = await openPrinter();
    const row = await openSlot(root, "Sample 2");
    const realFetch = globalThis.fetch;
    const gates = [0, 1].map(() => {
        let open;
        const promise = new Promise((resolve) => (open = resolve));
        return { promise, open };
    });
    let writing = false;
    let readsAnswered = 0; // reads of the game answered so far
    globalThis.fetch = async (url, options) => {
        if (String(url).includes("write-many")) {
            writing = true;
            await gates[0].promise;
            writing = false;
            return realFetch(url, options);
        }
        if (!writing) return realFetch(url, options).finally(() => readsAnswered++);
        // A read made while the slot write runs: the game answers now, the answer arrives after the write.
        const answer = await realFetch(url, options);
        await gates[1].promise;
        readsAnswered++;
        return answer;
    };
    t.after(() => {
        globalThis.fetch = realFetch;
        gates.forEach((gate) => gate.open());
    });

    const input = inputs(row)[0];
    type(input, 2222);
    enter(row, input);
    await until(() => writing, "Sample 2's save to reach the game");
    const answered = readsAnswered;
    reloadPlace.val = { view: "", page: "" }; // an Undo elsewhere changed what this page shows
    await new Promise((resolve) => setTimeout(resolve)); // VanJS runs the page's reload watch on the next turn
    gates[0].open();
    await until(() => saved(row), "Sample 2's save");
    gates[1].open();
    // The reload has read the game and ended: Refresh is usable again only once no load runs.
    const refresh = button(root, "Refresh");
    await until(() => readsAnswered > answered && !refresh.attributes.disabled, "the reload to finish");
    assert.equal(gga.Printer[printerSlot(2) + 1], 2222);
    assert.equal(input.value, "2.22K", "the row shows the quantity saved, not the reload's older answer");
});

// #217: a quantity typed back to the old one while the save ran (10, save 20, type 10, no Escape) was taken for an
// Escape and replaced by the saved one.
test("Printer keeps the old quantity typed back while the slot saves, until its own Enter", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const root = await openPrinter();
    const row = await openSlot(root, "Sample 1");
    const input = inputs(row)[0];
    const old = gga.Printer[printerSlot(1) + 1];
    const hold = holdWrites();
    t.after(hold.release);

    type(input, 5000);
    enter(row, input);
    await until(() => hold.held() === 1, "the save to reach the game");
    type(input, old);
    hold.release();
    await until(() => /save-state--success/.test(saveState(row)), "the save's ✓");
    assert.equal(gga.Printer[printerSlot(1) + 1], 5000);
    assert.equal(input.value, String(old), "the quantity typed back stays");
    enter(row, input);
    await until(() => gga.Printer[printerSlot(1) + 1] === old, "the typed quantity to be saved");
});

// CodeRabbit on #225: the save's own read of the game, before it writes, replaced the old quantity typed back while it
// waited with the game's newer one. A row nobody typed in still takes that read.
test("Printer keeps the old quantity typed back while the save reads the game, and an untouched row takes the read", async (t) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const root = await openPrinter();
    const [row, other] = [await openSlot(root, "Sample 1"), await openSlot(root, "Sample 2")];
    const input = inputs(row)[0];
    const old = gga.Printer[printerSlot(1) + 1];
    const hold = holdWrites({ reads: true });
    t.after(hold.release);

    type(input, 5000);
    enter(row, input);
    await until(() => hold.held() > 0, "the save to read the game");
    type(input, old);
    gga.Printer[printerSlot(1) + 1] = old + 20; // the game moves on before the save reads it
    gga.Printer[printerSlot(2) + 1] += 30;
    hold.release();
    await until(() => /save-state--success/.test(saveState(row)), "the save's ✓");
    assert.equal(gga.Printer[printerSlot(1) + 1], 5000);
    assert.equal(input.value, String(old), "the quantity typed back stays");
    assert.equal(
        Number(inputs(other)[0].value.replace(/K$/, "e3")),
        gga.Printer[printerSlot(2) + 1],
        "the untouched row shows the read"
    );
    enter(row, input);
    await until(() => gga.Printer[printerSlot(1) + 1] === old, "the typed quantity to be saved");
});

// Each test's own prints and samples: the first character's two prints and five samples, then the second's.
const setPrinter = (t, character, { prints, samples }) => {
    const before = gga.Printer.slice();
    t.after(() => gga.Printer.splice(0, before.length, ...before));
    const at = 5 + 14 * character;
    gga.Printer.splice(at, 14, ...[...samples, ...prints].flat());
    return { samples: at, prints: at + 10 };
};
const EMPTY = ["Blank", 0];
const items = () => {
    const ids = Object.keys(gga.ItemDefinitionsGET.h);
    return ["OakTree", "Copper", "Fish1"]
        .filter((id) => ids.includes(id))
        .concat(ids)
        .slice(0, 3);
};
const reasonOf = (row) => text(byClass(row, "save-state__label")[0]);

test("The printer shows every character at once, each with ten samples and two prints", async () => {
    const root = await openPrinter();
    const people = byClass(root, "printer-person");
    assert.deepEqual(
        people.map((person) => person.attributes["data-printer-character"]),
        gga.GetPlayersUsernames
    );
    for (const person of people)
        assert.deepEqual(
            byClass(person, "printer-slots").map((part) => byClass(part, "item-slot").length),
            [5, 2, 5]
        );
});

test("Print puts another character's sample into the first empty print, once per press", async (t) => {
    const [first, second] = items();
    const { prints } = setPrinter(t, 1, {
        prints: [EMPTY, EMPTY],
        samples: [[first, 700], [second, 900], EMPTY, EMPTY, EMPTY],
    });
    const mine = gga.Printer.slice(5, 19);
    const root = await openPrinter();
    const row = await openSlot(root, "Sample 2", 1);
    const hold = holdWrites();
    t.after(hold.release);
    const print = button(row, "Print");
    click(print);
    click(print); // still running: the same press
    await until(() => hold.held() === 1, "the print to reach the game");
    hold.release();
    await until(() => saved(row), "the print to end");
    assert.deepEqual(gga.Printer.slice(prints, prints + 4), [second, 900, ...EMPTY]);
    assert.deepEqual(gga.Printer.slice(5, 19), mine, "the first character's printer is untouched");
    assert.ok(undoOffered(row), "with Undo");

    click(print);
    await until(() => gga.Printer[prints + 2] === second, "a second press to fill the other print");
});

test("Print says so when no print is free, and changes nothing", async (t) => {
    const [first, second] = items();
    const { prints } = setPrinter(t, 0, {
        prints: [
            [first, 1],
            [first, 1],
        ],
        samples: [[second, 900], EMPTY, EMPTY, EMPTY, EMPTY],
    });
    const root = await openPrinter();
    const row = await openSlot(root, "Sample 1");
    click(button(row, "Print"));
    await until(() => /save-state--error/.test(saveState(row)), "the refusal");
    assert.equal(reasonOf(row), "stop a print first");
    assert.deepEqual(gga.Printer.slice(prints, prints + 4), [first, 1, first, 1]);

    // Safe to try again: a print stopped meanwhile in the game makes room.
    gga.Printer.splice(prints + 2, 2, ...EMPTY);
    click(button(row, "Print"));
    await until(() => gga.Printer[prints + 2] === second, "the print");
    await until(() => /save-state--success/.test(saveState(row)), "the ✓ in place of the refusal");
});

test("Print takes the amount typed just before it, and never the old one while the typed one can't be saved", async (t) => {
    const [first] = items();
    const { samples, prints } = setPrinter(t, 0, {
        prints: [EMPTY, EMPTY],
        samples: [[first, 900], EMPTY, EMPTY, EMPTY, EMPTY],
    });
    const root = await openPrinter();
    const row = await openSlot(root, "Sample 1");
    const [input] = inputs(row);
    const print = button(row, "Print");
    const leaveFor = () => row.listeners.focusout({ target: input, relatedTarget: print, currentTarget: row });
    type(input, "abc");
    leaveFor();
    click(print);
    await until(() => /amount first/.test(reasonOf(row)), "the refusal");
    assert.deepEqual(gga.Printer.slice(prints, prints + 2), EMPTY);
    type(input, 4000);
    leaveFor();
    click(print);
    await until(() => gga.Printer[prints] === first, "the print");
    assert.deepEqual([gga.Printer[samples + 1], gga.Printer[prints + 1]], [4000, 4000]);
});

test("A print that starts takes the place of what was started there and not saved, with its failure", async (t) => {
    const [first] = items();
    const { prints } = setPrinter(t, 0, {
        prints: [EMPTY, EMPTY],
        samples: [[first, 900], EMPTY, EMPTY, EMPTY, EMPTY],
    });
    const root = await openPrinter();
    const empty = await openSlot(root, "Print 1");
    const [amount] = inputs(empty);
    type(amount, 5);
    enter(empty, amount);
    await until(() => slotNode(root, "Print 1").attributes["data-failed"] === "true", "the failure (no item)");
    click(button(await openSlot(root, "Sample 1"), "Print"));
    await until(() => gga.Printer[prints] === first, "the print");
    await until(() => slotNode(root, "Print 1").attributes["data-failed"] === "false", "its failure to go");
    assert.match(slotNode(root, "Print 1").attributes["aria-label"], /900\/hr$/);
});

test("Stop empties a print and leaves its sample, and the slot shows what the game holds", async (t) => {
    const [first] = items();
    const { samples, prints } = setPrinter(t, 0, {
        prints: [[first, 900], EMPTY],
        samples: [[first, 900], EMPTY, EMPTY, EMPTY, EMPTY],
    });
    const root = await openPrinter();
    const row = await openSlot(root, "Print 1");
    assert.match(slotNode(root, "Print 1").attributes["aria-label"], /Print 1, .*900\/hr/);
    click(button(row, "Stop"));
    await until(() => saved(row), "Stop to end");
    assert.deepEqual(gga.Printer.slice(prints, prints + 2), EMPTY);
    assert.deepEqual(gga.Printer.slice(samples, samples + 2), [first, 900]);
    await until(() => /Print 1, Empty/.test(slotNode(root, "Print 1").attributes["aria-label"]), "the slot to empty");
});

test("A character without a printer says so instead of twelve locks", async (t) => {
    const tower = gga.TowerInfo[0];
    t.after(() => (gga.TowerInfo[0] = tower));
    setPrinter(t, 1, { prints: [EMPTY, EMPTY], samples: Array(5).fill(EMPTY) });
    const extra = gga.PrinterXtra.slice();
    t.after(() => gga.PrinterXtra.splice(0, extra.length, ...extra));
    gga.PrinterXtra.splice(10, 10, ...Array(5).fill(EMPTY).flat());
    gga.TowerInfo[0] = 1;
    const root = await openPrinter();
    const [first, second] = byClass(root, "printer-person");
    assert.ok(!classes(first).includes("is-without"));
    assert.ok(classes(second).includes("is-without"));
    assert.equal(byClass(second, "printer-person__none")[0].attributes.hidden, false);
});

test("the scrollbar a layout needs doesn't change the layout", async (t) => {
    const Real = globalThis.ResizeObserver;
    let resized;
    globalThis.ResizeObserver = class {
        constructor(changed) {
            this.changed = changed;
        }
        observe(node) {
            if (node.attributes.class === "printer-people") resized = this.changed;
        }
        disconnect() {}
    };
    globalThis.getComputedStyle = () => ({ overflowY: "auto" });
    t.after(() => {
        globalThis.ResizeObserver = Real;
        delete globalThis.getComputedStyle;
    });
    const root = await openPrinter();
    const [people] = byClass(root, "printer-people");
    people.parentNode.style.setProperty = () => {};
    const fits = async (inner, outer) => {
        Object.assign(people, { clientWidth: inner, offsetWidth: outer });
        resized([{ contentRect: { width: inner } }]);
        await new Promise((resolve) => setTimeout(resolve, 5));
        return byClass(root, "account-list--tabbed")[0].attributes["data-fit"];
    };
    assert.equal(await fits(899, 899), "line");
    assert.equal(await fits(904, 904), "wide");
    assert.equal(await fits(896, 904), "wide", "the wide rows brought a scrollbar");
});

/** The tools that change everything at once (nothing pressed). */
const restOf = (root) => byClass(root, "press-values--all")[0];
const asks = (rest) => text(byClass(rest, "tabbed-list__tools-label")[0]);
const words = (rest) => byClass(rest, "press-choice").map((node) => text(node).trim());

test("An empty slot opens the items at once, and picking one goes to its amount", async (t) => {
    const { samples } = setPrinter(t, 0, { prints: [EMPTY, EMPTY], samples: Array(5).fill(EMPTY) });
    const root = await openPrinter();
    const side = await openSlot(root, "Sample 1");
    assert.equal(itemOf(side), "Empty");
    await until(() => byClass(side, "pick-in-place__option").length > 1, "the items");
    click(byClass(side, "pick-in-place__option")[0]);
    assert.deepEqual(gga.Printer.slice(samples, samples + 2), EMPTY, "nothing is saved without an amount");
    type(inputs(side)[0], "1.2M");
    enter(side, inputs(side)[0]);
    await until(() => Number(gga.Printer[samples + 1]) === 1.2e6, "both to be saved");
    assert.notEqual(gga.Printer[samples], "Blank");
});

test("Set all gives every filled print of a kind one amount and leaves the empty ones and the samples", async (t) => {
    const [first, second] = items();
    const { samples, prints } = setPrinter(t, 0, {
        prints: [[first, 900], EMPTY],
        samples: [[first, 900], [second, 50], EMPTY, EMPTY, EMPTY],
    });
    const root = await openPrinter();
    const rest = restOf(root);
    assert.deepEqual(words(rest), ["Samples", "Printing"]);
    click(byClass(rest, "press-choice")[1]);
    await until(() => /prints/.test(asks(rest)), "the prints to be picked");
    const amount = inputs(rest)[0];
    // Key by key, as a player types: the point stays.
    amount.value = "";
    for (const key of "1.2M") {
        amount.value += key;
        amount.listeners.input({ target: amount });
    }
    click(button(rest, "Set all"));
    await until(() => Number(gga.Printer[prints + 1]) !== 900, "the amount");
    assert.deepEqual(gga.Printer.slice(prints, prints + 4), [first, 1.2e6, ...EMPTY]);
    assert.deepEqual(gga.Printer.slice(samples, samples + 4), [first, 900, second, 50]);
});

test("Clear all asks first, then empties the samples and leaves what prints", async (t) => {
    const [first] = items();
    const { samples, prints } = setPrinter(t, 0, {
        prints: [[first, 900], EMPTY],
        samples: [[first, 900], [first, 70], EMPTY, EMPTY, EMPTY],
    });
    const root = await openPrinter();
    const rest = restOf(root);
    const before = gga.Printer.slice(samples, samples + 4);
    globalThis.requestAnimationFrame = (then) => setTimeout(then);
    t.after(() => (globalThis.requestAnimationFrame = () => {}));
    click(button(rest, "Clear all"));
    await until(() => /^Clear \d+ samples\?$/.test(asks(rest)), "the question");
    assert.deepEqual(gga.Printer.slice(samples, samples + 4), before, "nothing before the answer");
    // An answer needs a press of its own, well after the question came up.
    button(rest, "Clear them").listeners.click({ preventDefault() {}, timeStamp: performance.now() + 1000 });
    await until(() => gga.Printer[samples] === "Blank" && gga.Printer[samples + 2] === "Blank", "the samples to go");
    assert.deepEqual(gga.Printer.slice(prints, prints + 2), [first, 900]);
});

test("A tool for all leaves a slot that holds another item by then", async (t) => {
    const [first, second] = items();
    const { samples } = setPrinter(t, 0, {
        prints: [EMPTY, EMPTY],
        samples: [[first, 900], [first, 70], EMPTY, EMPTY, EMPTY],
    });
    const root = await openPrinter();
    const rest = restOf(root);
    gga.Printer[samples] = second; // the game's own sampling put another one in
    const amount = inputs(rest)[0];
    amount.value = "9T";
    amount.listeners.input({ target: amount });
    click(button(rest, "Set all"));
    await until(() => Number(gga.Printer[samples + 3]) === 9e12, "the other one");
    assert.deepEqual(gga.Printer.slice(samples, samples + 2), [second, 900]);
});
