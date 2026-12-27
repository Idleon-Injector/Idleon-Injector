// Turning an automation on with nothing in it on yet switches all its things on too, in one save; with one on it leaves
// them alone, and Gem shop, Outposts and Pets always (automationThings.js says why). Every page is rendered on the fake
// game: each tile with a switch must be on after its automation's own switch, so a page that gets a new list can't be
// forgotten. Then the tiles' own switches: quick clicks are all saved, in the order they were made.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { automationTabKit } from "./automation-tab-kit.mjs";

const kit = await automationTabKit();
const { byClass, text, until, updates, saves, fake } = kit;
const { updateSessionConfig } = await importRepo("src/ui/services/api.js");
const { cheatConfig } = await importRepo("src/cheats/core/state.js");
const ui = await importRepo("src/ui/components/views/account/automation.js");

const held = (key) => structuredClone(cheatConfig.automation[key]);
const isOn = (key) => held(key).filter(({ on }) => on).length;
const set = (automation) => updateSessionConfig({ cheatConfig: { automation } });
const ENTRY = { vault: "upgrade-vault", dailygifts: "daily-gifts", advicefish: "advice-fish" };
const open = async (page) => (await importRepo(`src/ui/pages/automation/${page}/${page}.js`)).default.component();
const pageOf = (name) => open(ENTRY[name] ?? name);
const isBare = (tile) => String(tile.attributes.class).split(" ").includes("is-bare");
const tilesOf = (page) => byClass(page, "press-cell").map((cell) => byClass(cell, "press-tile")[0]);
const nameOf = (tile) => text(byClass(tile, "press-tile__name")[0]);
const tileSwitch = (page, name) =>
    byClass(page, "press-cell").find((cell) => nameOf(byClass(cell, "press-tile")[0]) === name);
const flipTile = (page, name, checked) =>
    void kit.checkbox(tileSwitch(page, name)).listeners.change({ target: { checked } });
const flipMain = (page, name, checked) => kit.flip(kit.row(page, name), checked);

// Every page whose things go on with it: [page, its automations' names, their lists].
const PAGES = [
    ["vault", ["Upgrade Vault"], ["vault"]],
    ["refinery", ["Refinery"], ["refinery"]],
    ["construction", ["Construction"], ["construction"]],
    ["alchemy", ["Bubbles"], ["bubbles"]],
    ["cooking", ["Cooking"], ["kitchens", "meals"]],
    ["gaming", ["Gaming"], ["gaming"]],
    ["fountain", ["Fountain"], ["fountain"]],
    ["sneaking", ["Sneaking"], ["sneaking"]],
    ["summoning", ["Summoning"], ["summoning"]],
    ["advicefish", ["Advice Fish"], ["advicefish"]],
    ["clickers", ["Orion", "Poppy", "Bubba"], ["orion", "poppy", "poppyTarpit", "bubba"]],
    [
        "masterclasses",
        ["Grimoire", "Compass", "Tesseract", "Royal Armory"],
        ["grimoire", "compass", "tesseract", "armory", "statues"],
    ],
    ["shops", ["Shops"], ["shops"]],
    ["dailygifts", ["Daily Gifts"], ["dailygifts"]],
];
// Other automations with a tile of their own on a page: turned on by themselves.
const OWN = ["Gaming Loop", "Autoplay"];

for (const [name, automations, lists] of PAGES)
    test(`${name}: turned on with nothing on, every tile of the page is on`, async () => {
        await set(Object.fromEntries(lists.map((key) => [key, []])));
        const page = await pageOf(name);
        await until(() => tilesOf(page).length, "its tiles");
        for (const automation of automations) await until(() => kit.row(page, automation), `${automation}'s switch`);
        await kit.idle();
        const tiles = () => tilesOf(page).filter((tile) => !OWN.includes(nameOf(tile)));
        assert.ok(tiles().every(isBare), "nothing is on yet");
        for (const automation of automations) {
            const [sent, written] = [updates.length, saves.length];
            await flipMain(page, automation, true);
            await kit.idle();
            assert.equal(updates.length - sent, 1, `${automation}: one save to the game, also for two lists`);
            assert.equal(saves.length - written, 2, "its start, then its things");
            assert.match(kit.status(page, automation), /^On, with all \d+ switched on/);
        }
        await until(
            () => !tiles().some(isBare),
            () => `every tile on, not off: ${tiles().filter(isBare).map(nameOf).join(", ")}`
        );
        assert.equal(
            lists.reduce((n, key) => n + isOn(key), 0),
            tiles().length,
            "and nothing the page doesn't show"
        );
    });

const vault = await pageOf("vault");
await until(() => kit.row(vault, "Upgrade Vault") && kit.tile(vault, "Natural Talent"), "the vault");
const refresh = async (page) => {
    await kit.button(page, "Refresh").listeners.click({ preventDefault() {} });
    await kit.idle();
};
const vaultStartsWith = async (list) => {
    await ui.switchAutomation("automation vault", false);
    await set({ vault: list });
    await refresh(vault);
};

test("with one thing on, turning it on switches nothing else on; off and on again neither", async () => {
    await vaultStartsWith([{ id: "1", on: true, stopAt: 18 }]);
    for (const on of [true, false, true]) await flipMain(vault, "Upgrade Vault", on);
    assert.deepEqual(held("vault"), [{ id: "1", on: true, stopAt: 18 }]);
    assert.doesNotMatch(kit.status(vault, "Upgrade Vault"), /with all/);
});

test("a stop-at kept on a thing that is off stays when all go on, as with Enable all", async () => {
    await vaultStartsWith([{ id: "1", on: false, stopAt: 18 }]);
    await flipMain(vault, "Upgrade Vault", true);
    assert.deepEqual(held("vault")[0], { id: "1", on: true, stopAt: 18 });
    const all = structuredClone(held("vault"));
    await vaultStartsWith([{ id: "1", on: false, stopAt: 18 }]);
    await kit.button(vault, "Enable all").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.deepEqual(held("vault"), all, "the same list, in the same order");
});

test("its line says all are on only while they are", async () => {
    await vaultStartsWith([]);
    await flipMain(vault, "Upgrade Vault", true);
    await until(() => /^On, with all \d+ switched on/.test(kit.status(vault, "Upgrade Vault")), "its line");
    flipTile(vault, "Natural Talent", false);
    await kit.idle();
    await kit.idle();
    assert.doesNotMatch(kit.status(vault, "Upgrade Vault"), /with all/);
});

test("one thing switched on turns the automation on, and nothing else with it", async () => {
    await vaultStartsWith([]);
    flipTile(vault, "Natural Talent", true);
    await kit.idle();
    assert.equal(kit.running("automation vault"), true);
    assert.deepEqual(held("vault"), [{ id: "1", on: true }]);
    assert.match(kit.status(vault, "Upgrade Vault"), /^On, since an upgrade was switched on/);
});

test("a tile switched off right after the automation went on wins, though its save was queued before the page read", async () => {
    await vaultStartsWith([]);
    void kit.checkbox(kit.row(vault, "Upgrade Vault")).listeners.change({ target: { checked: true } });
    // Asked for while the automation's own step still runs: the page doesn't know yet that everything goes on.
    void ui.inTurn(() => {});
    const picked = until(() => isOn("vault"), "everything on").then(() => flipTile(vault, "Natural Talent", false));
    await picked;
    await kit.idle();
    assert.equal(held("vault").find(({ id }) => id === "1")?.on ?? false, false);
    assert.equal(
        isOn("vault"),
        tilesOf(vault).length - 1,
        "the others stay on: its save didn't send the list from before"
    );
});

test("a game that refuses the things says so at the switch: the automation is on, and nothing in it", async () => {
    await vaultStartsWith([]);
    fake.refuseNextUpdates = 1;
    await flipMain(vault, "Upgrade Vault", true);
    await until(() => /nothing in it is/.test(text(kit.row(vault, "Upgrade Vault"))), "the reason at its switch");
    assert.match(text(kit.row(vault, "Upgrade Vault")), /It's on, but nothing in it is: the game is busy/);
    assert.equal(kit.running("automation vault"), true);
    assert.equal(isOn("vault"), 0);
    assert.ok(tilesOf(vault).every(isBare));
    // It goes with the first thing switched on by hand; off and on again tries the rest again.
    flipTile(vault, "Natural Talent", true);
    await kit.idle();
    assert.doesNotMatch(text(kit.row(vault, "Upgrade Vault")), /nothing in it is/);
    flipTile(vault, "Natural Talent", false);
    await kit.idle();
    await flipMain(vault, "Upgrade Vault", false);
    await flipMain(vault, "Upgrade Vault", true);
    assert.equal(isOn("vault"), tilesOf(vault).length);
});

test("while the things can't be read (no character in play) it says so, and saves nothing", async () => {
    await vaultStartsWith([]);
    const route = kit.router?.routes.POST.get("/api/game/computed/read");
    assert.ok(route, "the kit's router");
    kit.router.routes.POST.set("/api/game/computed/read", async (req, res) =>
        (await req.json()).name === "vault" ? res.status(500).json({ error: "no character in play" }) : route(req, res)
    );
    try {
        const sent = updates.length;
        await flipMain(vault, "Upgrade Vault", true);
        await until(() => /no character in play/.test(text(kit.row(vault, "Upgrade Vault"))), "the reason");
        assert.equal(updates.length, sent);
        assert.equal(kit.running("automation vault"), true);
    } finally {
        kit.router.routes.POST.set("/api/game/computed/read", route);
    }
});

test("Gem shop, Outposts and Pets: turned on, nothing in them goes on", async () => {
    await set({ gemshop: [], outposts: [], pets: [] });
    for (const [name, label] of [
        ["gem-shop", "Gem shop"],
        ["outposts", "Outposts"],
        ["pets", "Pets"],
    ]) {
        const page = await open(name);
        await until(() => kit.row(page, label) && tilesOf(page).length, `${label}'s page`);
        const sent = updates.length;
        await flipMain(page, label, true);
        await kit.idle();
        assert.equal(updates.length, sent, `${label}: nothing saved`);
        assert.ok(tilesOf(page).every(isBare), label);
        await flipMain(page, label, false);
    }
});

test("Farming: only with every plot left out does turning it on take them all back in", async () => {
    const page = await open("farming");
    await until(() => byClass(page, "press-tile").length && kit.row(page, "Farming"), "the farm");
    const plots = byClass(page, "press-tile").length;
    await set({ farmingSkipPlots: [2, 3] });
    await flipMain(page, "Farming", true);
    assert.deepEqual(held("farmingSkipPlots"), [2, 3], "plots left out stay out");
    await flipMain(page, "Farming", false);
    await set({ farmingSkipPlots: Array.from({ length: plots }, (_, i) => i + 1) });
    await flipMain(page, "Farming", true);
    assert.deepEqual(held("farmingSkipPlots"), []);
});

test("ten tiles switched one after another while an earlier save still runs are all saved, in that order", async () => {
    await vaultStartsWith([]);
    let release;
    fake.holdUpdates = new Promise((resolve) => (release = resolve));
    const names = tilesOf(vault).slice(0, 11).map(nameOf);
    const sent = updates.length;
    const [first, ...rest] = names;
    flipTile(vault, first, true);
    await until(() => updates.length > sent, "the first save to be held");
    for (const name of rest) flipTile(vault, name, true);
    await kit.settle(0);
    for (const name of names) assert.ok(!isBare(kit.tile(vault, name)), `${name} shows on at once`);
    fake.holdUpdates = null;
    release();
    await until(() => updates.length === sent + 11, "a save for each");
    await kit.idle();
    const counts = updates.slice(sent).map(({ cheatConfig: { automation } }) => automation.vault.length);
    assert.deepEqual(counts, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], "each carries the ones before it");
    assert.equal(isOn("vault"), 11);
    assert.deepEqual(kit.fileSent("vault"), held("vault"));
});

test("a tile pressed twice ends as it was pressed last; a refused one goes back, says so, and the others stay", async () => {
    await vaultStartsWith([]);
    flipTile(vault, "Natural Talent", true);
    flipTile(vault, "Natural Talent", false);
    await kit.idle();
    await kit.idle();
    assert.equal(isOn("vault"), 0);
    flipTile(vault, "Natural Talent", true);
    await kit.idle();
    fake.refuseNextUpdates = 1;
    flipTile(vault, "Monster Tax", true);
    flipTile(vault, "Bullseye", true);
    await until(() => kit.note(vault, "Monster Tax") === "Not saved", "the refused tile to say so");
    await kit.idle();
    assert.ok(isBare(kit.tile(vault, "Monster Tax")));
    assert.ok(!isBare(kit.tile(vault, "Bullseye")));
    flipTile(vault, "Monster Tax", true);
    await kit.idle();
    assert.notEqual(kit.note(vault, "Monster Tax"), "Not saved");
    assert.equal(isOn("vault"), 3);
});

test("a tile's switch opens nothing, has the thing's name, and says when its automation is off", async () => {
    await vaultStartsWith([{ id: "1", on: true }]);
    const box = kit.checkbox(tileSwitch(vault, "Natural Talent"));
    const label = () => {
        const name = box.attributes["aria-label"];
        return typeof name === "function" ? name() : name;
    };
    await until(() => label() === "Natural Talent: Buy it, Upgrade Vault is off", label);
    assert.equal(byClass(tileSwitch(vault, "Natural Talent"), "is-idle").length, 1);
    assert.match(text(byClass(vault, "auto-rest__title")[0]), /1 on, automation off/);
    flipTile(vault, "Bigger Damage", true);
    await kit.idle();
    assert.equal(label(), "Natural Talent: Buy it", "a thing switched on turns it on");
    assert.equal(byClass(vault, "press-tile").filter((tile) => /is-open/.test(tile.attributes.class)).length, 0);
});
