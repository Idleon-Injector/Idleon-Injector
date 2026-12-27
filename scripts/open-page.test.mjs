// Pages opened before stay in the document, hidden. Opening or using a page must not read them: the menu got slower with
// every page the player had opened (0.02 s of work for a small page in a fresh menu, 0.6 s after a hundred others).
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const { router } = await createFakeApi(fakeGameData());
const { store } = await loadUi(router);
globalThis.window.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", overflowY: "visible" });
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { div, main } = van.tags;
const proto = Object.getPrototypeOf(globalThis.document.createElement("i"));
// What the frame and the lists ask of an element that the fake one lacks.
proto.getClientRects = () => [1];
proto.toggleAttribute = () => {};
const makeElement = globalThis.document.createElement;
globalThis.document.createElement = (...args) => {
    const node = makeElement(...args);
    node.style.removeProperty ??= () => {};
    return node;
};
proto.closest = function (selector) {
    for (let at = this; at?.nodeType === 1; at = at.parentNode)
        if (at.classList.contains(selector.replace(".", ""))) return at;
    return null;
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const texts = (node) => (typeof node === "string" ? node : (node.data ?? (node.childNodes ?? []).map(texts).join("")));

/** A page left behind: what is in it can't be looked at. */
const leftBehind = (id) => {
    const pane = div({ class: "world-sub-pane", "data-page": id });
    for (const inside of ["children", "childNodes", "querySelector", "querySelectorAll"])
        Object.defineProperty(pane, inside, {
            get() {
                throw new Error(`${id} was read, a page that isn't open`);
            },
        });
    return pane;
};
/** The menu as the app builds it: its views, and the Pages view's panes. */
const menuWith = (...panes) => {
    const tabContent = div(
        div({ id: "home-tab", class: "tab-pane" }),
        div({ id: "pages-tab", class: "tab-pane active" }, div({ class: "world-sub-content" }, ...panes))
    );
    const content = tabContent.childNodes[1].childNodes[0];
    for (const view of tabContent.childNodes) view.id = view.getAttribute("id");
    globalThis.document.querySelector = (selector) =>
        ({ "#tab-content": tabContent, "#pages-tab .world-sub-content": content })[selector] ?? null;
    return tabContent;
};

test("the open page is found, framed and searched without a look at the pages left behind", async () => {
    const { openPagePane, openView, paneOf } = await importRepo("src/ui/menu/openPage.js");
    const { createPageSearch } = await importRepo("src/ui/menu/pageSearch.js");
    const { PageBar, frameSoon } = await importRepo("src/ui/components/PageFrame.js");
    const open = div(
        { class: "world-sub-pane active", "data-page": "w1.open" },
        div({ class: "tab-container" }, div({ class: "account-row" }, "Row"))
    );
    const menu = menuWith(leftBehind("w1.before"), open, leftBehind("w1.after"));
    assert.equal(openView(), menu.childNodes[1]);
    assert.equal(openPagePane(), open);
    assert.equal(paneOf("w1.open"), open);
    assert.equal(paneOf("w1.nowhere"), null);

    const search = createPageSearch();
    search.follow("w1.open");
    assert.ok(search.hasRows.val, "the open page's rows are found");
    search.follow("");

    const frames = [];
    globalThis.requestAnimationFrame = (run) => frames.push(run);
    let framed = 0;
    open.querySelectorAll = (selector) => (framed++, proto.querySelectorAll.call(open, selector));
    const viewport = main({ class: "viewport" }, PageBar({ bar: div(), panel: div() }, null, div()));
    Object.defineProperty(viewport, "classList", {
        value: { toggle() {}, contains: (name) => name === "viewport" },
    });
    frameSoon();
    for (const run of frames) run();
    assert.ok(framed > 0, "the open page is framed");
});

test("Set all counts its lines again when the player is back on the page, not while another page opens", async () => {
    const { pageOnScreen } = await importRepo("src/ui/menu/openPage.js");
    const { ListPanel } = await importRepo("src/ui/components/views/account/tabShared.js");
    const { registerSetAllLine } = await importRepo("src/ui/components/views/account/EditableNumberRow.js");
    const line = (value = 1) => {
        const row = div({ class: "account-row" });
        const valueState = van.state(value);
        registerSetAllLine(row, {
            row,
            valueState,
            unset: -1,
            cap: () => null,
            min: () => 0,
            path: () => null,
            disabled: () => false,
        });
        return { row, valueState };
    };
    const talents = [line(), line(), line(-1)];
    const rows = div(...talents.map(({ row }) => row));
    const list = ListPanel({ body: rows, setAll: { word: () => "talents" } });
    div({ class: "world-sub-pane", "data-page": "w1.first" }, list);
    const label = () => texts(list.querySelectorAll(".tabbed-list__tools-label")[0]);
    pageOnScreen.val = "w1.first";
    await tick();
    assert.equal(label(), "All 2 talents");

    let counted = 0;
    const inside = rows.childNodes;
    Object.defineProperty(rows, "childNodes", { configurable: true, get: () => (counted++, inside) });
    talents[2].valueState.val = 5;
    await tick();
    assert.equal(label(), "All 3 talents", "a talent learned on the open page counts");
    const onPage = counted;
    assert.ok(onPage > 0);

    pageOnScreen.val = "w1.second";
    await tick();
    counted = 0;
    line();
    await tick();
    talents[1].valueState.val = -1;
    talents[0].valueState.val = -1;
    await tick();
    assert.equal(counted, 0, "a page left behind is left alone");

    pageOnScreen.val = "w1.first";
    await tick();
    assert.equal(label(), "All 1 talents", "what changed meanwhile is right once the page is back");
});

test("rows a page draws in a binding stay as they are when another page opens", async () => {
    const { startChangeLog, currentPlace } = await importRepo("src/ui/services/changeLog.js");
    const { SimpleNumberRow } = await importRepo("src/ui/components/views/account/SimpleNumberRow.js");
    startChangeLog(store.app, { addEventListener() {} });
    store.openMenu({ world: "w1", page: "w1.first" });
    let drawn = 0;
    let followed = 0;
    div(() => {
        drawn++;
        return div(SimpleNumberRow({ entry: { name: "Page 1", path: "Spelunk[8][0]" }, valueState: van.state(3) }));
    });
    van.derive(() => (followed++, currentPlace()));
    store.openMenu({ world: "w2", page: "w2.second" });
    await tick();
    assert.equal(drawn, 1, "the row, with what was typed in it, is the same one");
    assert.ok(followed > 1, "what asks where the player is still follows the menu");
});

test("a row's … opens it and closes the one opened before, and no other row is drawn again", async () => {
    const { RowMore } = await importRepo("src/ui/components/views/account/components/AccountRow.js");
    const drawn = [0, 0, 0];
    const rows = [0, 1, 2].map((i) => {
        const more = RowMore({}, `Row ${i}`);
        div({ class: () => (drawn[i]++, more.open() ? "is-more" : "") });
        return more;
    });
    const press = async (i) => {
        rows[i].button.listeners.click();
        await tick();
        return rows.map((row) => row.open());
    };
    assert.deepEqual(await press(0), [true, false, false]);
    assert.deepEqual(await press(1), [false, true, false]);
    assert.deepEqual(await press(1), [false, false, false]);
    assert.deepEqual(await press(1), [false, true, false]);
    assert.equal(drawn[2], 1);
});
