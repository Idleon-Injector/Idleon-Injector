// A small window, such as the Steam game's first one (960 px): the sidebar folds by itself and remembers its button apart
// from a big window's, the title's arrow opens the world's list, and a page of one thing stands open from the start.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, until } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

globalThis.requestAnimationFrame = (run) => setTimeout(run);
const kit = await automationTabKit();
const { byClass, text } = kit;

const { isSmall } = await importRepo("src/ui/components/windowSize.js");
const { isFolded, toggleSidebar, placeKey, SystemBar } = await importRepo("src/ui/components/MenuLevels.js");
const { default: store } = await importRepo("src/ui/state/store.js");
const { menuTree } = await importRepo("src/ui/menu/pageRegistry.js");
const { buildMenuTree, definePage } = await importRepo("src/ui/menu/menuModel.js");

test("a small window folds the sidebar by itself, and each size keeps what its button was pressed to", async () => {
    assert.equal(isFolded(), false, "a big window has it open");
    isSmall.val = true;
    assert.equal(isFolded(), true, "folded by itself");
    toggleSidebar();
    assert.equal(isFolded(), false);
    assert.equal(localStorage.getItem("sidebarOpenSmall"), "true", "kept for the next start");
    isSmall.val = false;
    assert.equal(isFolded(), false, "still open in a big one");
    toggleSidebar();
    assert.equal(isFolded(), true);
    isSmall.val = true;
    assert.equal(isFolded(), false, "the big one's fold is its own");
    toggleSidebar();
    assert.equal(localStorage.getItem("sidebarOpenSmall"), "false");
    isSmall.val = false;
    toggleSidebar();
    assert.equal(isFolded(), false);
});

test("the list behind the title's arrow: the keyboard opens it on the open page, moves in it and closes it", async () => {
    const page = (id, system) => definePage({ id, world: 2, system, description: "x", component: () => null });
    menuTree.val = buildMenuTree([
        page("w2.bubbles", "Alchemy"),
        page("w2.vials", "Alchemy"),
        page("w2.arcade", "Arcade Shop"),
    ]);
    isSmall.val = true;
    store.openMenu({ world: 2, page: "w2.vials" });
    await until(() => placeKey.val === 2, "World 2 to be open");
    const bar = SystemBar();
    const [toggle] = byClass(bar, "syslist-toggle");
    const key = (target, name) => bar.listeners.keydown({ key: name, target, preventDefault() {} });
    const isOpen = () => toggle.attributes["aria-expanded"] === "true";
    const at = () => text(globalThis.document.activeElement);

    key(toggle, "ArrowDown");
    await until(isOpen, "it to open");
    await until(() => at() === "Alchemy", "the keys to stand on the open page's system");
    assert.equal(byClass(bar, "drill-item").filter((node) => node.attributes["aria-current"] !== "false").length, 2);
    assert.equal(byClass(bar, "syslist-group").length, 2, "a system and its pages stay together");
    key(globalThis.document.activeElement, "End");
    assert.equal(at(), "Arcade Shop");
    key(globalThis.document.activeElement, "ArrowDown");
    assert.equal(at(), "Arcade Shop", "the last one is the end");
    key(globalThis.document.activeElement, "Escape");
    await until(() => !isOpen(), "Escape to close it");
    assert.equal(globalThis.document.activeElement, toggle, "focus back on the arrow");

    key(toggle, "ArrowDown");
    await until(() => at() === "Alchemy", "it to open again");
    bar.listeners.focusout({ currentTarget: bar, relatedTarget: globalThis.document.body });
    await until(() => !isOpen(), "it to close once the keys left it");
    isSmall.val = false;
});

test("Pets has one thing: it is open from the start, the automation's switch over its settings", async () => {
    const pets = [{ id: "daily", on: true }];
    await fetch("/api/config/update", {
        method: "POST",
        body: JSON.stringify({ cheatConfig: { automation: { pets } } }),
    });
    const tab = (await importRepo("src/ui/pages/automation/pets/pets.js")).default.component();
    await until(() => kit.row(tab, "Pets"), "the page to load");
    const [tile] = byClass(tab, "press-tile");
    await until(() => tile.attributes["aria-pressed"] === "true", "the free pet to open by itself");
    const [main, ...more] = byClass(tab, "auto-main");
    assert.equal(more.length, 0, "one switch for the automation");
    assert.ok(byClass(tab, "press-lines").some((lines) => lines.contains(main)));
    const own = byClass(tab, "press-switch").find((node) => /Pull it/.test(text(node)));
    assert.equal(own.hidden, true, "on, its own switch says the same");
    await kit.flip(own, false);
    await until(() => !own.hidden, "off, its own switch is the way back");
    await kit.flip(own, true);
    assert.equal(own.hidden, false, "it stays, so nothing moves under the pointer");
});

test("while the sidebar still folds in a window made small, the settings stay beside the tiles", async (t) => {
    const { PressSide, usePress } = await importRepo("src/ui/components/views/account/components/PressPage.js");
    const { div } = (await importRepo("src/ui/vendor/van-1.6.0.js")).default.tags;
    const { document } = globalThis;
    const real = [
        globalThis.window.matchMedia,
        globalThis.getComputedStyle,
        globalThis.requestAnimationFrame,
        document.querySelector,
    ];
    t.after(() => {
        [
            globalThis.window.matchMedia,
            globalThis.getComputedStyle,
            globalThis.requestAnimationFrame,
            document.querySelector,
        ] = real;
        isSmall.val = false;
    });
    globalThis.window.matchMedia = () => ({ matches: true }); // 900 px and up
    globalThis.requestAnimationFrame = (run) => setTimeout(run);
    globalThis.getComputedStyle = () => ({ overflowY: "auto" });
    let folded = true;
    document.querySelector = (selector) => (selector === ".sidebar-collapsed" && folded ? div() : null);
    isSmall.val = true;
    /** Whether the right side is a sheet on a page `width` px wide. */
    const isSheet = async (width) => {
        const press = usePress();
        const list = div(div({ class: "tabbed-list__body" }));
        const side = PressSide({ press, list, name: "Thing", rest: div(), detail: () => div() });
        const box = div({ class: "tab-container" }, list, side);
        box.clientWidth = width;
        side.closest = () => box;
        box.dataset ??= {};
        await until(() => press.scroller, "it to be measured");
        return press.sheet.val;
    };
    assert.equal(await isSheet(704), false, "the sidebar is on its way");
    folded = false;
    assert.equal(await isSheet(704), true, "with the sidebar open there is no room");
});
