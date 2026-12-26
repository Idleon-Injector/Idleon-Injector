// Refresh reads after the saves running on its page, so it never puts the value from before one back on the page. The
// shown value is sampled the whole time, on three pages that share the code (changeLog.js, RefreshButton). A save never
// waits for a read: it goes out at once.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { holdsControls, importRepo, loadUi, pressField, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
holdsControls(); // the numbers look for the list they stand in
globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);
// A page of pictures looks which of its tiles shows, a frame later.
Object.getPrototypeOf(globalThis.document.createElement("div")).getClientRects ??= () => [];
const { turnLimit } = await importRepo("src/ui/services/changeLog.js");
const { gga } = game;

const elements = (node, out = []) => {
    if (node?.nodeType !== 1) return out;
    out.push(node);
    for (const child of node.childNodes) elements(child, out);
    return out;
};
const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const attrOf = (node, name) => {
    const value = node.attributes[name];
    return typeof value === "function" ? value() : value;
};
const byClass = (root, name) =>
    elements(root).filter((node) =>
        String(attrOf(node, "class") ?? "")
            .split(" ")
            .includes(name)
    );
const refreshOf = (root) =>
    elements(root).find((node) => node.nodeName === "button" && text(node).trim() === "Refresh");
const event = (target) => ({ preventDefault() {}, stopPropagation() {}, currentTarget: target, target, detail: 1 });
const press = (node) => node.listeners.click(event(node));
const stateOf = (row) => String(attrOf(byClass(row, "save-state")[0], "class"));
const saved = (row) => until(() => stateOf(row).includes("--success"), "the save");
const enter = (row, value) => {
    const input = elements(row).find((node) => node.nodeName === "input");
    input.value = String(value);
    input.listeners.input({ target: input, currentTarget: input });
    row.listeners.keydown({ key: "Enter", target: input, preventDefault() {} });
};

const real = { fetch: globalThis.fetch, waitMs: turnLimit.waitMs };
afterEach(() => {
    globalThis.fetch = real.fetch;
    turnLimit.waitMs = real.waitMs;
});
const isWrite = (url) => url.includes("/write");
/** Holds back the requests `which` picks: before the game gets them, or (`answered`) the answer it gave. */
const hold = (which, { answered = false } = {}) => {
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const held = { count: 0, on: true, release };
    globalThis.fetch = async (url, options) => {
        const asked = decodeURIComponent(String(url)) + (options?.body ?? "");
        if (!held.on || !which(asked)) return real.fetch(url, options);
        const answer = answered ? await real.fetch(url, options) : null;
        held.count++;
        await gate;
        return answer ?? real.fetch(url, options);
    };
    return held;
};

/** Each page: its row to save, the value it shows, and the game's value the row holds. */
const PAGES = [
    {
        name: "Sushi Station",
        file: "world-7/sushi-station/sushi.js",
        path: "Sushi[0]",
        open: async (root) => {
            const slot = () => byClass(byClass(root, "sushi-board")[0] ?? root, "item-slot")[0];
            await until(() => /tier \d+$/.test(slot() ? attrOf(slot(), "aria-label") : ""), "the slots");
            press(slot());
            const card = () =>
                byClass(root, "press-side__one").find((n) => !attrOf(n, "hidden") && byClass(n, "press-head").length);
            await until(card, "the card");
            return {
                row: byClass(card(), "account-row")[0],
                shown: () => attrOf(slot(), "aria-label").match(/tier (\d+)$/)?.[1],
            };
        },
        values: [21, 9],
        inGame: () => gga.Sushi[0][0] + 1,
    },
    {
        name: "Salt Lick",
        file: "world-3/salt-lick/salt-lick.js",
        path: "SaltLick",
        open: async (root) => {
            const row = await pressField(root, "Printer Samples");
            const input = elements(row).find((node) => node.nodeName === "input");
            return { row, shown: () => String(attrOf(input, "value") ?? input.value) };
        },
        values: [3, 2],
        inGame: () => Number(gga.SaltLick[0]),
    },
    {
        name: "Breeding Upgrades",
        file: "world-4/breeding/2-upgrades.js",
        path: "Breeding[",
        open: async (root) => {
            const row = await pressField(root, "Dead cells");
            const input = elements(row).find((node) => node.nodeName === "input");
            return { row, shown: () => String(attrOf(input, "value") ?? input.value) };
        },
        values: [7, 4],
        inGame: () => Number(gga.Breeding[3][8]),
    },
];
const openRow = async (root) => {
    const row = () => byClass(root, "account-row").find((n) => elements(n).some((el) => el.nodeName === "input"));
    await until(row, "the rows");
    const input = elements(row()).find((node) => node.nodeName === "input");
    return { row: row(), shown: () => String(attrOf(input, "value") ?? input.value) };
};
const open = async ({ file, open: find = openRow }) => {
    const root = (await importRepo(`src/ui/pages/${file}`)).default.component();
    const ready = () =>
        byClass(root, "account-page-shell__body").every(
            (n) => !String(attrOf(n, "class")).includes("is-hidden-until-ready")
        ) && !attrOf(refreshOf(root), "disabled");
    await until(ready, "the page to load");
    return { root, ...(await find(root)) };
};

/** Every value shown from now on, each change once. */
const watch = (shown) => {
    const seen = [shown()];
    let on = true;
    const look = () => {
        if (shown() !== seen.at(-1)) seen.push(shown());
        if (on) setImmediate(look);
    };
    look();
    return { seen, stop: () => (on = false) };
};
const quiet = async (root) => {
    // Long enough for the second read the old order needed (it took 50 to 150 ms).
    const end = performance.now() + 5000;
    for (let calm = 0; calm < 20 && performance.now() < end; calm++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (attrOf(refreshOf(root), "disabled")) calm = 0;
    }
};

for (const page of PAGES) {
    const [first, second] = page.values;

    test(`${page.name}: Refresh pressed while a save runs reads after it`, async () => {
        const { root, row, shown } = await open(page);
        const wait = hold(isWrite);
        const looks = watch(shown);
        enter(row, first);
        await until(() => wait.count > 0, "the save to reach the game");
        press(refreshOf(root));
        await new Promise((resolve) => setTimeout(resolve, 20));
        const working = attrOf(refreshOf(root), "disabled");
        wait.on = false;
        wait.release();
        await saved(row);
        await quiet(root);
        looks.stop();
        assert.equal(page.inGame(), first);
        const from = looks.seen.indexOf(String(first));
        assert.deepEqual(looks.seen.slice(from), [String(first)], `shown: ${looks.seen}`);
        assert.equal(working, true, "Refresh says it works while it waits");
    });

    test(`${page.name}: a save made while Refresh reads goes out at once, and the page ends on it`, async () => {
        const { root, row, shown } = await open(page);
        const read = hold((asked) => asked.includes(page.path) && !isWrite(asked), { answered: true });
        press(refreshOf(root));
        await until(() => read.count > 0, "the read's answer");
        read.on = false; // the save's own reads are answered
        enter(row, second);
        await until(() => page.inGame() === second, "the save to land while the read still runs");
        read.release();
        await saved(row);
        await quiet(root);
        assert.equal(page.inGame(), second);
        assert.equal(shown(), String(second));
    });
}

const reads = (asked) => asked.includes("Sushi[0]") && !isWrite(asked);
/** Counts the reads of the slots, and fails them or the writes as asked. */
const count = (fail = () => false) => {
    const seen = { reads: 0 };
    const answer = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
        const asked = decodeURIComponent(String(url)) + (options?.body ?? "");
        if (reads(asked)) seen.reads++;
        if (fail(asked)) throw new Error("no answer");
        return answer(url, options);
    };
    return seen;
};
const working = (root) => attrOf(refreshOf(root), "disabled") === true;

test("Refresh starts at once when nothing saves, and pressed again it reads once", async () => {
    const { root } = await open(PAGES[0]);
    const wait = hold(() => true);
    press(refreshOf(root));
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(wait.count > 0, "asked in the same turn");
    await until(() => working(root), "Refresh to say it works");
    const seen = count();
    press(refreshOf(root));
    press(refreshOf(root));
    wait.on = false;
    wait.release();
    await quiet(root);
    assert.equal(seen.reads, 1);
    press(refreshOf(root));
    await quiet(root);
    assert.equal(seen.reads, 2, "a later press reads again");
});

test("pressed twice while a save runs, Refresh reads once, after it", async () => {
    const { root, row } = await open(PAGES[0]);
    const wait = hold(isWrite);
    enter(row, 12);
    await until(() => wait.count > 0, "the save to reach the game");
    const seen = count();
    press(refreshOf(root));
    press(refreshOf(root));
    await until(() => working(root), "Refresh to say it works");
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(seen.reads, 0, "it waits");
    wait.on = false;
    wait.release();
    await saved(row);
    const after = seen.reads; // the save read its own value back
    await quiet(root);
    assert.ok(seen.reads - after <= 1, `${seen.reads - after} rounds`);
});

test("a save that fails lets Refresh go on, and one that hangs only holds it for a while", async () => {
    const { root, row } = await open(PAGES[0]);
    const was = PAGES[0].inGame();
    const wait = hold(isWrite);
    enter(row, 14);
    await until(() => wait.count > 0, "the save to reach the game");
    count(isWrite);
    press(refreshOf(root));
    wait.release();
    await until(() => stateOf(row).includes("--error") || stateOf(row).includes("--success"), "the save to end");
    await until(() => !working(root), "Refresh to end");
    globalThis.fetch = real.fetch;

    turnLimit.waitMs = 80;
    const hung = hold(isWrite);
    enter(row, was + 3);
    await until(() => hung.count > 0, "the save to reach the game");
    const seen = count();
    press(refreshOf(root));
    await until(() => seen.reads > 0, "Refresh to read all the same", 2000);
    await until(() => !working(root), "Refresh to end");
    hung.release();
});
