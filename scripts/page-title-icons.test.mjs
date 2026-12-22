// Without a game, a page's title shows its system's drawing, the one beside its entry in the sidebar, whatever the page
// is called (with a game both show the system's picture, PagePicture.js):
// Breeding's Mobs shows Breeding's, not World 1 Pets', and Alchemy's Bubbles shows Alchemy's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";
import { byClass, loadPage, pageFiles } from "./page-standards/checks.mjs";

// An automation page follows the game on an interval for the whole session; here that may not keep the run open.
const everyInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => everyInterval(...args).unref();

const { router } = await createFakeApi(fakeGameData());
await loadUi(router);
const { Icons } = await importRepo("src/ui/assets/icons.js");

// A drawing as its shapes, so two drawings compare by what they draw.
const shapes = (node) =>
    JSON.stringify(
        (node?.childNodes ?? []).filter((el) => el.nodeType === 1).map((el) => [el.nodeName, el.attributes])
    );

// The drawing stands in the picture's box.
const drawn = (header) => byClass(header, "page-picture")[0]?.childNodes[0] ?? null;

test("every page's title shows its system's drawing, or the plain one when the system has none", async () => {
    const wrong = [];
    let checked = 0;
    for (const file of pageFiles()) {
        const page = await loadPage(file);
        const header = byClass(page.component(), "account-tab-header")[0];
        if (!header) continue;
        const shown = drawn(header);
        const drawing = Icons.System({ name: page.system });
        if (drawing) checked++;
        if (shapes(shown) !== shapes(drawing ?? Icons.Waypoint()))
            wrong.push(`${page.id}: not ${page.system}'s drawing`);
    }
    assert.deepEqual(wrong, []);
    assert.ok(checked > 60, `only ${checked} titles with a drawing were checked`);
});

test("Stamps & Bribes has the stamp and Resource Fund the pig, as pictures and as drawings", async () => {
    const { hasPicture, lightOf } = await importRepo("src/ui/services/pagePictures.js");
    const drawing = (name) => shapes(Icons.System({ name }));
    assert.ok(hasPicture("Resource Fund"), "not only a light");
    assert.equal(lightOf("Stamps & Bribes"), lightOf("Stamps"));
    assert.notEqual(lightOf("Resource Fund"), lightOf("Stamps"));
    assert.equal(drawing("Stamps & Bribes"), drawing("Stamps"));
    assert.notEqual(drawing("Resource Fund"), drawing("Stamps"));
});

test("a view outside the menu's pages (History, Save copies) shows its title alone", async () => {
    const { AccountTabHeader } = await importRepo("src/ui/components/views/account/components/AccountTabHeader.js");
    const header = AccountTabHeader({ title: "Save copies" });
    assert.equal(byClass(header, "account-tab-header__icon").length, 0);
});
