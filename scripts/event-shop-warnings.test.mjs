// Account › Event Shop: items whose real buy also gives something once (the game's buy code: 50 the Cardifiers,
// 63 the Menagerie Shell, 71 the Omega Balls from game v146) warn while they're off that owning them here gives nothing; owned, the warning goes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);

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
const isHidden = (node) =>
    typeof node.attributes.hidden === "function" ? node.attributes.hidden() : node.attributes.hidden;

// 73 items as in game v146, the game's lines for the three with a warning.
const items = Array.from({ length: 73 }, (_, index) => [`Item_${index}_@_Does_thing_${index}`, "10"]);
items[50] = ["6_Star_Cardifiers_@_Gives_you_EIGHT_usable_6star_cardifiers!", "200"];
items[63] = ["Menagerie_Shell_@_Instantly_get_+5_Shells_for_the_Luminous_Menagerie", "250"];
items[71] = ["Omega_Balls_@_Instantly_get_+10_Omega_Balls_for_the_Arcade", "200"];
game.gga.CustomLists.h.NinjaInfo[39] = items.flat();
const letters = Array.from({ length: 80 }, (_, index) => String.fromCharCode(0x100 + index));
game.gga.Number2Letter = letters;
game.gga.OptionsListAccount[311] = "";

test("the Cardifiers, Menagerie Shell and Omega Balls warn while off, no other item does, and owning one takes its warning away", async () => {
    const root = (await importRepo("src/ui/pages/account/event-shop/event-shop.js")).default.component();
    const rowOf = (name) =>
        byClass(root, "account-row").find((row) => text(byClass(row, "account-row__name")[0]).startsWith(name));
    await until(() => rowOf("Omega Balls"), "the items to load");
    const warningOf = (name) => {
        const warning = byClass(rowOf(name), "account-row__warning")[0];
        return warning && !isHidden(warning) ? text(warning) : null;
    };
    assert.equal(warningOf("Omega Balls"), "Owned here, it gives no Omega Balls.");
    assert.equal(warningOf("6 Star Cardifiers"), "Owned here, it gives no cardifiers.");
    assert.equal(warningOf("Menagerie Shell"), "Owned here, it gives no Shells.");
    assert.equal(warningOf("Item 5"), null);

    // Owned with its switch: the save lands and the warning goes.
    const omega = elements(rowOf("Omega Balls")).find((node) => node.attributes.role === "switch");
    omega.listeners.change({ target: { checked: true } });
    await until(() => warningOf("Omega Balls") === null, "the owned item's warning to go");
    assert.equal(String(game.gga.OptionsListAccount[311]), letters[71], "the game holds it owned");
    assert.equal(warningOf("6 Star Cardifiers"), "Owned here, it gives no cardifiers.");
});
