// What a page does each time it is shown again (whenShown): its first showing is its mount, which reads for itself.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { holdsControls, importRepo, loadUi, turns } from "./known-bugs/index.mjs";

const TinyRouter = createRequire(import.meta.url)("../src/modules/server/tinyRouter");
const { store } = await loadUi(new TinyRouter());
holdsControls();
const { default: van } = await importRepo("src/ui/vendor/van-1.6.0.js");
const { menuTree } = await importRepo("src/ui/menu/pageRegistry.js");
const { buildMenuTree, whenLeft, whenShown } = await importRepo("src/ui/menu/menuModel.js");
const { Pages } = await importRepo("src/ui/components/views/Pages.js");
const { VIEWS } = await importRepo("src/ui/state/constants.js");

const told = [];
const note = van.state(0);
// Its cheats panel sets this on it.
const pane = () => Object.assign(van.tags.div(), { toggleAttribute: () => {} });
const page = (id, system) => ({
    id,
    world: 7,
    system,
    description: "x",
    keywords: [],
    component: () => {
        told.push(`${id} built`);
        // Reads something that changes later, as a page's load may.
        whenShown(id, () => told.push(`${id} shown again ${note.val}`));
        whenLeft(id, () => told.push(`${id} left`));
        return pane();
    },
});
const toldAfter = async (change) => {
    told.length = 0;
    change();
    await turns();
    return [...told];
};
const pick = (id) => () => (store.app.menuPage = id);

test("a page is told it is shown again only when it is: never as it opens first, nor while it stays", async () => {
    store.app.menuWorld = 7;
    store.app.menuPage = "w7.glimbo";
    store.app.activeTab = VIEWS.PAGES.id;
    menuTree.val = buildMenuTree([
        page("w7.glimbo", "Glimbo"),
        page("w7.gallery", "Gallery"),
        page("w7.menagerie", "Menagerie"),
    ]);
    await turns();
    assert.deepEqual(await toldAfter(() => Pages()), ["w7.glimbo built"]);
    assert.deepEqual(await toldAfter(pick("w7.gallery")), ["w7.glimbo left", "w7.gallery built"]);
    assert.deepEqual(await toldAfter(pick("w7.glimbo")), ["w7.gallery left", "w7.glimbo shown again 0"]);
    assert.deepEqual(await toldAfter(() => note.val++), [], "what a page read as it was told doesn't tell it again");
    assert.deepEqual(await toldAfter(() => (store.app.activeTab = VIEWS.HOME.id)), ["w7.glimbo left"]);
    // Another page, picked from outside the Pages view.
    assert.deepEqual(
        await toldAfter(() => {
            store.app.activeTab = VIEWS.PAGES.id;
            store.app.menuPage = "w7.menagerie";
        }),
        ["w7.menagerie built"],
        "the page open before isn't told"
    );
    await toldAfter(() => (store.app.activeTab = VIEWS.HOME.id));
    assert.deepEqual(await toldAfter(() => (store.app.activeTab = VIEWS.PAGES.id)), ["w7.menagerie shown again 1"]);
});

test("a page that mounted while another view was open is told once it shows, since its read is from before", async () => {
    store.app.activeTab = VIEWS.HOME.id;
    store.app.menuPage = "w7.glimbo";
    await turns();
    assert.deepEqual(await toldAfter(() => Pages()), ["w7.glimbo built"]);
    const shown = await toldAfter(() => (store.app.activeTab = VIEWS.PAGES.id));
    assert.ok(shown.includes("w7.glimbo shown again 1"), shown.join());
});
