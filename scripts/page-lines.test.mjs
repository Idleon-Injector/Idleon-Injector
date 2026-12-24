// The lines inside the pages that only the game names (definePage's `lines`), for the menu's search: each line a page
// gives stands on that page, a page with a list gives its lines, and the search with all of them still finds what
// players look for.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { finds, nameOf, placeOf, wholeMenu } from "./menu-search-finds.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";
import { byClass, elements, loadPage, pageFiles, renderPage, text, useMockClock } from "./page-standards/checks.mjs";

useMockClock();
// A page that follows the game on an interval may not keep the run open.
const everyInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => everyInterval(...args).unref();

const { router } = await createFakeApi(fakeGameData());
await loadUi(router);
const { buildMenuTree, searchMenu } = await importRepo("src/ui/menu/menuModel.js");
const { linesToEntries, placeEntries, readLines } = await importRepo("src/ui/menu/pageLines.js");
const { menuTree, tabRequest } = await importRepo("src/ui/menu/pageRegistry.js");
const pages = await Promise.all(pageFiles().map(loadPage));

/** Pages without `lines`, and why. */
const NO_LINES = {
    "automation pages switch what other pages list": /^automation\./,
    "the player's own things": /^account\.(player|attire-rack|wardrobe|storage-tabs)$/,
    "single numbers and settings, named in the code": /^account\.(orion|poppy)$/,
    "rows named by their place (a kitchen, a printer, a yard slot)":
        /^(w1\.(anvil|forge)|w3\.(printer|traps|worship)|w4\.(cooking\.tables|breeding\.(eggs|fenceyard|territory)))$/,
    "the same four cauldrons, or mobs Death Note has": /^w2\.(cauldrons|killroy)$/,
    "items, found by what drops them": /^w5\.slab$/,
};

const words = (value) =>
    value
        .toLowerCase()
        .replace(/\u00ad/g, "")
        .replace(/[_\s]+/g, " ")
        .trim();
const isLeaf = (el) => !el.childNodes.some((child) => child.nodeType === 1);

test("a page that lists what the game names gives its lines to the search", () => {
    const without = pages.filter((page) => !page.lines).map(({ id }) => id);
    const reasons = Object.values(NO_LINES);
    assert.deepEqual(
        without.filter((id) => !reasons.some((reason) => reason.test(id))),
        []
    );
    for (const { id } of pages.filter((page) => page.lines))
        assert.ok(!reasons.some((reason) => reason.test(id)), `${id} has lines now, so take it off NO_LINES`);
});

// Their closed tabs' rows come after the open tab's (rowSlices.js): a hit that doesn't name its tab could find a weaker
// match on the open one first.
test("the Classes pages say which tab each line stands on", async () => {
    for (const page of pages.filter(({ id }) => id.startsWith("classes."))) {
        const ids = page.tabs?.map(({ id }) => id) ?? [undefined]; // the Grimoire is one page
        const without = (await page.lines()).filter(([, , tab]) => !ids.includes(tab));
        assert.deepEqual(without, [], page.id);
    }
});

test("the Classes pages' collected amounts are found by their whole names", async () => {
    for (const [id, name] of [
        ["classes.compass", "Dust collected"],
        ["classes.grimoire", "Bones collected"],
        ["classes.tesseract", "Tachyons collected"],
    ]) {
        const page = pages.find((each) => each.id === id);
        assert.ok(
            (await page.lines()).some(([line]) => line === name),
            name
        );
    }
});

// The Map's places stand on it once a hit opens their card: map-page.test.mjs, which has the game's maps.
for (const page of pages.filter(({ id, lines }) => lines && id !== "account.map"))
    test(`${page.id}: every line it gives stands on it`, async () => {
        const lines = (await page.lines()).filter((line) => line?.[0]);
        assert.ok(lines.length, "no lines");
        const node = await renderPage(page);
        for (const pick of new Set(lines.map((line) => line[3]))) {
            if (pick) {
                tabRequest.val = { page: page.id, tab: page.tabs[0].id, pick };
                await new Promise(setImmediate);
            }
            const rows = ["account-row", "item-slot", "press-tile"]
                .flatMap((name) => byClass(node, name))
                // `data-search` finds a row by words it doesn't show, as the page's own search does.
                .map((row) => words(`${text(row)} ${row.attributes?.["data-search"] ?? ""}`));
            const leaves = new Set(
                elements(node)
                    .filter(isLeaf)
                    .map((el) => words(text(el)))
            );
            const missing = lines
                .filter((line) => line[3] === pick)
                .filter(([name]) => !leaves.has(words(name)) && !rows.some((row) => row.includes(words(name))));
            assert.deepEqual(missing, []);
            // The search looks for a line that names its tab in that tab only (findPart).
            const astray = lines.filter(([name, , tab, at]) => {
                const pane =
                    tab &&
                    at === pick &&
                    byClass(node, "account-page-pane").find((el) => el.getAttribute("data-tab") === tab);
                if (!pane) return false;
                const rows = ["account-row", "item-slot", "game-tile", "press-tile"].flatMap((row) =>
                    byClass(pane, row)
                );
                const says = (el) => words(`${el.getAttribute("data-search") ?? ""} ${text(el)}`);
                return (
                    !rows.some((row) => says(row).includes(words(name))) &&
                    !elements(pane).some((el) => isLeaf(el) && words(text(el)) === words(name))
                );
            });
            assert.deepEqual(astray, [], "lines that stand on another tab than they say");
        }
    });

test("a page that makes its closed tabs' rows late says which tab each of its lines stands on", async () => {
    for (const id of ["w5.hole.caverns", "w5.hole.villagers", "w6.farming"]) {
        const { lines, tabs } = pages.find((page) => page.id === id);
        const ids = new Set(tabs.map((tab) => tab.id));
        assert.deepEqual(
            (await lines()).filter((line) => !ids.has(line[2])),
            [],
            id
        );
    }
});

test("the lines are read once, a page the game couldn't answer again, and stand in for the parts of the same name", async () => {
    let asked = 0;
    let broken = true;
    const page = (id, system, lines) => ({ id, world: 1, system, description: "x", keywords: [], lines });
    const stamps = page("w1.stamps", "Stamps", () => {
        asked++;
        return [["Sword Stamp", "Base Damage"], ["Sword Stamp", "Base Damage"], [""], null];
    });
    const statues = page("w1.statues", "Statues", async () => {
        if (broken) throw new Error("No game");
        return [["Power Statue"]];
    });
    const warn = console.warn;
    console.warn = () => {};
    menuTree.val = buildMenuTree([stamps, statues]);
    globalThis.window ??= {};
    globalThis.window.requestIdleCallback = (fn) => setImmediate(fn);
    const lines = () => placeEntries.val.filter(({ target }) => target.bonus !== undefined);
    await readLines();
    assert.deepEqual(
        lines().map(({ label, where, target }) => [label, where, target.part, target.bonus]),
        [["Sword Stamp", "World 1 › Stamps", "Sword Stamp", "Base Damage"]]
    );
    broken = false;
    await Promise.all([readLines(), readLines()]);
    await readLines();
    assert.equal(asked, 1);
    assert.equal(lines().length, 2);
    console.warn = warn;
});

test("lines that change are read again each time, in place of the ones before", async () => {
    let talents = ["Fist of Rage"];
    const page = {
        id: "w3.library",
        world: 3,
        system: "Library",
        description: "x",
        lines: () => talents.map((name) => [name]),
        linesChange: true,
    };
    menuTree.val = buildMenuTree([page]);
    const found = () =>
        placeEntries.val.filter(({ target }) => target.page === "w3.library" && target.part).map(({ label }) => label);
    await readLines();
    assert.deepEqual(found(), ["Fist of Rage"]);
    const before = placeEntries.val;
    await readLines();
    assert.equal(placeEntries.val, before, "the same lines leave the list as it is");
    talents = ["Mana Overdrive", "Power Overwhelming"];
    await readLines();
    assert.deepEqual(found(), talents);
});

test("a few pages are read together, so their reads share a request; the rest wait, and the menu's order stays", async () => {
    const asked = [];
    const answers = [];
    const page = (n) => ({
        id: `w4.group${n}`,
        world: 4,
        system: "Cooking",
        tab: `Tab ${n}`,
        description: "x",
        keywords: [],
        lines: () => {
            asked.push(n);
            return new Promise((resolve, reject) => answers.push({ resolve, reject }));
        },
    });
    menuTree.val = buildMenuTree(Array.from({ length: 10 }, (_, n) => page(n)));
    // The timers are the test's own (useMockClock), so only turns of the event loop pass.
    const turns = async () => {
        for (let i = 0; i < 20; i++) await new Promise(setImmediate);
    };
    const warned = [];
    const warn = console.warn;
    console.warn = (line) => warned.push(line);
    const done = readLines();
    await turns();
    assert.deepEqual(asked, [0, 1, 2, 3, 4, 5, 6, 7], "the rest wait until these are in");
    // The last page answers first, and one can't be read.
    for (const n of [7, 6, 5, 4, 2, 1, 0]) answers[n].resolve([[`Line ${n}`]]);
    answers[3].reject(new Error("No game"));
    await turns();
    assert.deepEqual(asked.slice(8), [8, 9]);
    for (const n of [9, 8]) answers[n].resolve([[`Line ${n}`]]);
    await done;
    console.warn = warn;
    const found = placeEntries.val.filter(({ target }) => /^w4\.group/.test(target.page) && target.part);
    assert.deepEqual(
        found.map(({ label }) => label),
        [0, 1, 2, 4, 5, 6, 7, 8, 9].map((n) => `Line ${n}`)
    );
    assert.deepEqual(warned, ["The search can't find the lines of w4.group3 yet: No game"]);
});

test("with every line in it, the search still finds what players look for", async () => {
    const tree = buildMenuTree(pages);
    const menu = await wholeMenu();
    const lines = [];
    for (const world of tree)
        for (const system of world.systems)
            for (const page of system.pages)
                // The whole menu has the Map's already.
                if (page.lines && page.id !== "account.map")
                    lines.push(...linesToEntries(await page.lines(), { world, system, page }));
    assert.ok(lines.length > 4000, `${lines.length} lines`);
    const all = [...menu, ...lines];
    const listed = (query) => searchMenu(all, query).map(nameOf);
    for (const part of ["asked", "typed", "fresh"]) {
        const missed = finds[part].filter((ask) => {
            const at = placeOf(searchMenu, all, ask);
            return at < 0 || at > 4;
        });
        const list = missed.map(({ type, want }) => `"${type}" -> ${want[0]}, got ${listed(type).join("; ")}`);
        assert.ok(missed.length <= finds[part].length * 0.05, `missed:\n${list.join("\n")}`);
    }
    for (const ask of finds.easy)
        assert.equal(placeOf(searchMenu, all, ask), 0, `"${ask.type}" got ${listed(ask.type).join("; ")}`);
    // A line by its whole name comes first.
    for (const page of ["w1.stamps", "w2.vials", "w4.cooking.meals", "account.upgradevault"]) {
        const { label } = lines.find(({ target }) => target.page === page);
        assert.equal(searchMenu(all, label)[0].label, label);
    }
    // A place the Tesseract lists too is the Map's first.
    assert.equal(
        searchMenu(
            [
                ...all,
                {
                    label: "Jungle Perimeter",
                    where: "Classes › Tesseract",
                    target: { page: "classes.tesseract", part: "Jungle Perimeter", bonus: "" },
                },
            ],
            "jungle perimeter"
        )[0].target.page,
        "account.map"
    );
    // One page's lines fill the list only when asked for more.
    const stamps = (most) => searchMenu(all, "stamp", null, most).filter(({ target }) => target.page === "w1.stamps");
    assert.ok(stamps(8).length <= 4);
    assert.ok(stamps(200).length > 20);
});
