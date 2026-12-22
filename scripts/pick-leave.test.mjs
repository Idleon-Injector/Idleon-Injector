// A row whose value is a pick out of a list saves only the pick: opening the list and leaving it saves nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const { router, game } = await createFakeApi(fakeGameData());
await loadUi(router);
const { gga } = game;

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const byClass = (root, name) =>
    elements(root).filter((node) =>
        String(typeof node.attributes.class === "function" ? "" : node.attributes.class)
            .split(" ")
            .includes(name)
    );
// An event as the browser sends it: to the node, then to everything around it.
const fire = (node, type, more = {}) => {
    for (let at = node; at; at = at.parentNode)
        at.listeners?.[type]?.({ target: node, currentTarget: at, preventDefault() {}, stopPropagation() {}, ...more });
};
const stateOf = (row) => /save-state--(\w+)/.exec(byClass(row, "save-state")[0].attributes.class)?.[1] ?? null;
const openPick = (row) => {
    const opener = byClass(row, "row-opener")[0];
    opener.listeners.click({ preventDefault() {}, currentTarget: opener, target: opener, detail: 1 });
    return opener;
};
const choose = (row, label) => {
    const option = byClass(row, "pick-in-place__option").find((node) => text(node).startsWith(label));
    option.listeners.click({ preventDefault() {}, currentTarget: option, target: option, detail: 1 });
};
// Everything a save starts has had time to run (the fake game answers at once).
const quiet = () => new Promise((resolve) => setTimeout(resolve, 60));

const PAGES = [
    {
        what: "a Bubba gift slot",
        file: "src/ui/pages/account/clickers/3-bubba.js",
        rows: "account-row",
        slot: "Gift slot 1",
        list: () => gga.Bubba[0],
        at: 2,
        held: [2, 3],
        none: { label: "None", value: 0 },
    },
    {
        what: "a Bubba attribute",
        file: "src/ui/pages/account/clickers/3-bubba.js",
        rows: "account-row",
        slot: "Selected attribute",
        list: () => gga.Bubba[0],
        at: 6,
        held: [2, 3],
        none: { label: "None", value: 0 },
    },
    {
        what: "a lab chip slot",
        file: "src/ui/pages/world-4/laboratory/chips.js",
        rows: "chip-slot-row",
        slot: "Slot 3",
        list: () => gga.Lab[1],
        at: 2,
        held: [3, 5],
        none: { label: "Empty", value: -1 },
    },
];

for (const { what, file, rows, slot, list, at, held, none } of PAGES) {
    const [had, moved] = held;
    const openRow = async (t) => {
        const before = list()[at];
        t.after(() => (list()[at] = before));
        list()[at] = had;
        const root = (await importRepo(file)).default.component();
        const find = () => byClass(root, rows).find((node) => text(byClass(node, "row-opener")[0]).includes(slot));
        await until(() => find() && !text(byClass(find(), "row-opener")[0]).startsWith(none.label), `${what} to load`);
        const writes = [];
        const realFetch = globalThis.fetch;
        t.after(() => (globalThis.fetch = realFetch));
        globalThis.fetch = (url, options) => {
            if (String(url).includes("/write")) writes.push(String(options?.body));
            return realFetch(url, options);
        };
        return { row: find(), writes };
    };

    test(`${what} opened and left without a pick writes nothing, whatever the game holds by then`, async (t) => {
        const { row, writes } = await openRow(t);
        const opener = openPick(row);
        // Into the list, a key in it, and out of the row.
        fire(opener, "focusout", { relatedTarget: byClass(row, "pick-in-place__option")[0] });
        const search = elements(row).find((node) => node.nodeName === "input");
        if (search) fire(search, "keydown", { key: "Escape" });
        fire(opener, "focusout", { relatedTarget: null });
        await quiet();
        assert.equal(list()[at], had);
        list()[at] = moved;
        fire(opener, "focusout", { relatedTarget: null });
        await quiet();
        assert.equal(list()[at], moved, "the game's newer value stays");
        assert.deepEqual(writes, []);
    });

    test(`${what} saves a pick once, and leaving after it doesn't save it again`, async (t) => {
        const { row, writes } = await openRow(t);
        const opener = openPick(row);
        const label = text(byClass(row, "pick-in-place__option").at(-1));
        choose(row, label);
        await until(() => stateOf(row) === "success", "the pick to save");
        const saved = list()[at];
        assert.notEqual(saved, had);
        assert.equal(writes.length, 1);
        list()[at] = moved;
        fire(opener, "focusout", { relatedTarget: null });
        await quiet();
        assert.equal(writes.length, 1);
        assert.equal(list()[at], moved, "the game's newer value stays");
    });

    test(`${what} still saves ${none.label} when that is the pick`, async (t) => {
        const { row, writes } = await openRow(t);
        openPick(row);
        choose(row, none.label);
        await until(() => stateOf(row) === "success", "the pick to save");
        assert.equal(list()[at], none.value);
        assert.equal(writes.length, 1);
    });
}
