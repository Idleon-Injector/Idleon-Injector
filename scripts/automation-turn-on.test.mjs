// Turning an automation on with nothing in it on yet switches all its things on too, in one save; with one on it leaves
// them alone, and Gem shop, Outposts and Pets always (automationThings.js says why). Every page is rendered on the fake
// game: each tile that can be chosen must be on after its automation's own switch, so a page that gets a new list can't be
// forgotten. Then "Choose", which makes the tiles switches: quick clicks are all saved, in the order they were made.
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
// Talents has a list per character: its page shows the one in play.
const isOn = (key) =>
    key === "talents"
        ? (held(key).find(({ id }) => id === kit.gga.UserInfo[0])?.talents.length ?? 0)
        : held(key).filter(({ on }) => on).length;
const set = (automation) => updateSessionConfig({ cheatConfig: { automation } });
const ENTRY = { vault: "upgrade-vault", dailygifts: "daily-gifts", advicefish: "advice-fish", jelly: "jelly-operator" };
const open = async (page) => (await importRepo(`src/ui/pages/automation/${page}/${page}.js`)).default.component();
const pageOf = (name) => open(ENTRY[name] ?? name);
const isBare = (tile) => String(tile.attributes.class).split(" ").includes("is-bare");
const tilesOf = (page) => byClass(page, "press-tile").filter((tile) => byClass(tile, "press-tile__tick").length);
/** What a page's automations can buy or do: Daily Gifts' two have no circle, and nothing else stands there. */
const thingsOf = (page, name) => (name === "dailygifts" ? byClass(page, "press-tile") : tilesOf(page));
const nameOf = (tile) => text(byClass(tile, "press-tile__name")[0]);
const isChoosing = (page) => byClass(page, "tabbed-list")[0].attributes["data-choosing"] !== undefined;
const choose = (page) => kit.button(page, "Choose").listeners.click({ preventDefault() {} });
const pressTile = (page, name) => kit.tile(page, name).listeners.click({ detail: 1 });
/** Presses a thing's tile while choosing: it must end as `on`. */
const flipTile = (page, name, on) => {
    if (!isChoosing(page)) choose(page);
    assert.equal(isBare(kit.tile(page, name)), on, `${name} is ${on ? "off" : "on"} before the press`);
    pressTile(page, name);
};
const flipMain = (page, name, checked) => kit.flip(kit.row(page, name), checked);

// Every page whose things go on with it: [page, its automations' names, their lists].
const PAGES = [
    ["vault", ["Upgrade Vault"], ["vault"]],
    ["refinery", ["Refinery"], ["refinery"]],
    ["jelly", ["Jelly Operator"], ["jelly"]],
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
    ["talents", ["Talents"], ["talents"]],
    ["dailygifts", ["Daily Gifts"], ["dailygifts"]],
];
// Other automations with a tile of their own on a page: turned on by themselves.
const OWN = ["Gaming Loop", "Autoplay"];

for (const [name, automations, lists] of PAGES)
    test(`${name}: turned on with nothing on, every tile of the page is on`, async () => {
        await set(Object.fromEntries(lists.map((key) => [key, []])));
        const page = await pageOf(name);
        await until(() => thingsOf(page, name).length, "its tiles");
        for (const automation of automations) await until(() => kit.row(page, automation), `${automation}'s switch`);
        await kit.idle();
        const tiles = () => thingsOf(page, name).filter((tile) => !OWN.includes(nameOf(tile)));
        assert.ok(tiles().every(isBare), "nothing is on yet");
        for (const automation of automations) {
            const [sent, written] = [updates.length, saves.length];
            await flipMain(page, automation, true);
            await kit.idle();
            assert.equal(updates.length - sent, 1, `${automation}: one save to the game, also for two lists`);
            assert.equal(saves.length - written, 2, "its start, then its things");
            assert.match(kit.status(page, automation), /^On, with all [\d,]+ switched on/);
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

// Pages without Enable all, whose things only the player picks.
const SPENDS = [
    ["gem-shop", ["Gem shop"], ["gemshop"]],
    ["outposts", ["Outposts"], ["outposts"]],
    ["pets", ["Pets"], ["pets"]],
];
const TWO_LISTS = { Poppy: ["poppy", "poppyTarpit"], "Royal Armory": ["armory", "statues"] };
const click = { preventDefault() {} };
/** Every way to pick on a page's part, each to be made on its first thing while the automation is off: [what, how]. */
const waysOf = (page, pane, i) => {
    const tile = byClass(pane, "press-tile").find(
        (one) => !OWN.includes(nameOf(one)) && (byClass(one, "press-tile__tick").length || !tilesOf(pane).length)
    );
    const name = nameOf(tile);
    const box = async () => {
        const side = await kit.thing(page, name, pane);
        const lines = byClass(side, "press-switch").filter((line) => !byClass(line, "automation-row__status").length);
        return kit.checkbox(lines[0]);
    };
    const own = (on) => async () => (await box()).listeners.change({ target: { checked: on } });
    const typed = async (value) => {
        const side = await kit.thing(page, name, pane);
        if (byClass(side, "press-field").length) await kit.type(side, value);
    };
    const circle = () => tile.listeners.click({ detail: 1, target: { closest: () => ({}) } });
    const chosen = async () => {
        choose(page);
        tile.listeners.click({ detail: 1 });
        await kit.idle();
        byClass(page, "auto-done")[0].listeners.click(click);
    };
    const all = byClass(page, "tabbed-list__tool-group")
        .flatMap((group) => byClass(group, "account-btn"))
        .filter((node) => text(node) === "Enable all")[i];
    return [
        ["its own switch", own(true)],
        ["a stop-at", () => typed("90")],
        ["no stop-at", () => typed("")],
        ...(byClass(tile, "press-tile__tick").length
            ? [
                  ["the circle, off", circle],
                  ["the circle, on", circle],
                  ["Choose, off", chosen],
                  ["Choose, on", chosen],
              ]
            : []),
        ...(all ? [["Enable all", () => all.listeners.click(click)]] : []),
    ];
};

// Lumi, 2026-12-27: items clicked on to try them had Shops buying. No way of picking starts an automation or puts it in the
// startup cheats; its own line says why nothing happens, and its own switch then runs what was picked.
for (const [name, automations, lists] of [...PAGES, ...SPENDS])
    test(`${name}: nothing that picks starts it, its line says so, and its switch runs the picks`, async () => {
        for (const label of automations)
            await ui.switchAutomation(kit.getAutomations().find((one) => one.label === label).cheat, false);
        await set(Object.fromEntries(lists.map((key) => [key, []])));
        const page = await open(ENTRY[name] ?? name);
        for (const label of automations) await until(() => kit.row(page, label), `${label}'s switch`);
        await kit.idle();
        for (const [i, label] of automations.entries()) {
            const pane = automations.length > 1 ? byClass(page, "account-page-pane")[i] : page;
            if (automations.length > 1) {
                byClass(page, "tabbed-list__tab")[i].listeners.click(click);
                await kit.idle();
            }
            const { cheat } = kit.getAutomations().find((one) => one.label === label);
            const own = automations.length > 1 ? (TWO_LISTS[label] ?? [cheat.slice("automation ".length)]) : lists;
            const line = () => kit.status(page, label);
            assert.equal(line(), "Off", `${label} with nothing picked`);
            const [ran, atStart] = [kit.commands.length, [...fake.startup]];
            for (const [way, pick] of waysOf(page, pane, i)) {
                await pick();
                await kit.idle();
                await kit.idle();
                assert.deepEqual(
                    [kit.running(cheat), kit.commands.length - ran, fake.startup],
                    [false, 0, atStart],
                    way
                );
                const n = own.reduce((sum, key) => sum + isOn(key), 0);
                assert.equal(line(), n ? `Off. ${n} picked, turn it on to start.` : "Off", `${label}: ${way}`);
            }
            const picked = Object.fromEntries(lists.map((key) => [key, held(key)]));
            await flipMain(page, label, true);
            assert.deepEqual([kit.running(cheat), fake.startup.includes(cheat)], [true, true], `${label}'s own switch`);
            assert.doesNotMatch(line(), /^Off|picked|with all/);
            assert.deepEqual(Object.fromEntries(lists.map((key) => [key, held(key)])), picked, "only the picks run");
            await flipMain(page, label, false);
        }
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
    await until(() => /^On, with all [\d,]+ switched on/.test(kit.status(vault, "Upgrade Vault")), "its line");
    flipTile(vault, "Natural Talent", false);
    await kit.idle();
    await kit.idle();
    assert.doesNotMatch(kit.status(vault, "Upgrade Vault"), /with all/);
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

test("the game's answer lost: what it holds is read back, so all shows on and a tile pressed next keeps the others", async () => {
    await vaultStartsWith([]);
    fake.dropNextUpdate = true;
    await flipMain(vault, "Upgrade Vault", true);
    assert.match(kit.status(vault, "Upgrade Vault"), /^On, with all [\d,]+ switched on/);
    assert.doesNotMatch(text(kit.row(vault, "Upgrade Vault")), /nothing in it is/);
    flipTile(vault, "Natural Talent", false);
    await kit.idle();
    assert.equal(isOn("vault"), tilesOf(vault).length - 1);
    assert.deepEqual(kit.fileSent("vault"), held("vault"), "the file has them too");
});

test("the answer lost and the game not read back: it says so, and a tile pressed next sends no list from before", async () => {
    await vaultStartsWith([]);
    const { cheat } = kit.getAutomations().find(({ label }) => label === "Upgrade Vault");
    const picks = ui.createAutomationPicks("vault");
    picks.sync([]);
    fake.dropNextUpdate = true;
    let release;
    fake.holdUpdates = new Promise((resolve) => (release = resolve));
    const sent = updates.length;
    const turned = ui.switchAutomation(cheat, true);
    turned.catch(() => {});
    await until(() => updates.length > sent, "the save that gets no answer");
    fake.holdUpdates = null;
    fake.serverCopyOnly = true;
    release();
    try {
        await assert.rejects(turned, /What is on in it isn't known/);
        await assert.rejects(picks.set("1", { on: false }), /not read from the game yet/);
    } finally {
        fake.serverCopyOnly = false;
    }
    assert.equal(isOn("vault"), tilesOf(vault).length, "all stay on");
    await refresh(vault);
});

test("the Overview takes back 'with all' and 'nothing in it is' once another page switched its things", async () => {
    await vaultStartsWith([]);
    const overview = await open("overview");
    await until(() => kit.row(overview, "Upgrade Vault"), "the Overview");
    await kit.idle();
    const line = () => text(kit.row(overview, "Upgrade Vault"));
    await flipMain(overview, "Upgrade Vault", true);
    assert.match(line(), /with all \d+ switched on/);
    await refresh(overview);
    assert.match(line(), /with all \d+ switched on/, "still so after a read");
    await refresh(vault);
    flipTile(vault, "Natural Talent", false);
    await kit.idle();
    await refresh(overview);
    assert.doesNotMatch(line(), /with all/);

    await vaultStartsWith([]);
    await refresh(overview);
    fake.refuseNextUpdates = 1;
    await flipMain(overview, "Upgrade Vault", true);
    await until(() => /nothing in it is/.test(line()), "the reason");
    await refresh(overview);
    assert.match(line(), /nothing in it is/, "still so after a read");
    flipTile(vault, "Natural Talent", true);
    await kit.idle();
    await refresh(overview);
    assert.doesNotMatch(line(), /nothing in it is/);
});

test("Gem shop, Outposts and Pets: turned on, nothing in them goes on", async () => {
    await set({ gemshop: [], outposts: [], pets: [] });
    for (const [name, label] of [
        ["gem-shop", "Gem shop"],
        ["outposts", "Outposts"],
        ["pets", "Pets"],
    ]) {
        const page = await open(name);
        const tiles = () => byClass(page, "press-tile");
        await until(() => kit.row(page, label) && tiles().length, `${label}'s page`);
        const sent = updates.length;
        await flipMain(page, label, true);
        await kit.idle();
        assert.equal(updates.length, sent, `${label}: nothing saved`);
        assert.ok(tiles().every(isBare), label);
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
    pressTile(vault, "Natural Talent");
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

test("a tile pressed after Enable all goes off, though its own press before that still waits to be saved", async () => {
    await vaultStartsWith([]);
    let release;
    fake.holdUpdates = new Promise((resolve) => (release = resolve));
    flipTile(vault, "Natural Talent", true);
    pressTile(vault, "Natural Talent");
    void kit.button(vault, "Enable all").listeners.click({ preventDefault() {} });
    await kit.settle(0);
    flipTile(vault, "Natural Talent", false);
    await kit.settle(0);
    assert.ok(isBare(kit.tile(vault, "Natural Talent")), "off at once");
    fake.holdUpdates = null;
    release();
    await kit.idle();
    await kit.idle();
    assert.equal(held("vault").find(({ id }) => id === "1")?.on ?? false, false);
    assert.equal(isOn("vault"), tilesOf(vault).length - 1);
});

test("an automation's own tile shows its press at once too, while an earlier save still runs", async () => {
    const page = await pageOf("gaming");
    await until(() => kit.tile(page, "Gaming Loop") && kit.button(page, "Choose"), "the Gaming page");
    assert.equal(kit.running("automation gamingloop"), false);
    let release;
    void ui.inTurn(() => new Promise((resolve) => (release = resolve)));
    flipTile(page, "Gaming Loop", true);
    await kit.settle(0);
    assert.ok(!isBare(kit.tile(page, "Gaming Loop")), "on at once");
    pressTile(page, "Gaming Loop");
    await kit.settle(0);
    assert.ok(isBare(kit.tile(page, "Gaming Loop")), "and off again");
    pressTile(page, "Gaming Loop");
    release();
    await kit.idle();
    await kit.idle();
    assert.equal(kit.running("automation gamingloop"), true);
    assert.ok(!isBare(kit.tile(page, "Gaming Loop")));
    // Only its start at launch isn't saved: it does run.
    flipTile(page, "Gaming Loop", false);
    await kit.idle();
    fake.failSave = true;
    flipTile(page, "Gaming Loop", true);
    await until(
        () => kit.note(page, "Gaming Loop") === "Not saved",
        () => `what failed, not ${kit.note(page, "Gaming Loop")}`
    );
    fake.failSave = false;
    assert.equal(kit.running("automation gamingloop"), true);
    flipTile(page, "Gaming Loop", false);
    await kit.idle();
});

test("while choosing a tile says on or off, opens nothing, and what was open is let go; Done gives the tiles back", async () => {
    await vaultStartsWith([{ id: "1", on: true }]);
    if (isChoosing(vault)) kit.button(vault, "Done").listeners.click({ preventDefault() {} });
    const tile = kit.tile(vault, "Natural Talent");
    const opened = () => byClass(vault, "press-tile").filter((node) => /is-open/.test(node.attributes.class)).length;
    pressTile(vault, "Natural Talent");
    await kit.settle(0);
    assert.equal(opened(), 1);
    choose(vault);
    await kit.settle(0);
    assert.equal(opened(), 0);
    assert.equal(tile.attributes["aria-pressed"], "true", "on");
    pressTile(vault, "Natural Talent");
    await kit.idle();
    assert.equal(tile.attributes["aria-pressed"], "false", "off");
    assert.equal(opened(), 0);
    assert.equal(isOn("vault"), 0);
    kit.button(vault, "Done").listeners.click({ preventDefault() {} });
    await kit.settle(0);
    assert.equal(isChoosing(vault), false);
    pressTile(vault, "Natural Talent");
    await kit.settle(0);
    assert.equal(opened(), 1);
    assert.equal(isOn("vault"), 0, "a press opens it again and switches nothing");
    pressTile(vault, "Natural Talent");
});

test("every page with Enable all has Choose beside it, but for the Overview, whose rows have their switch", async () => {
    for (const name of [...PAGES.map(([page]) => page), "farming", "overview", "gem-shop", "outposts", "pets"]) {
        const page = await pageOf(name);
        await until(() => byClass(page, "press-tile").length || name === "overview", `${name}'s tiles`);
        const labels = byClass(page, "tabbed-list__tool-group").map((group) =>
            byClass(group, "account-btn").map((node) => text(node))
        );
        const words = name === "talents" ? ["Tick all", "Tick none"] : ["Enable all", "Disable all"];
        const both = labels.filter(([first]) => first === words[0]);
        if (["dailygifts", "gem-shop", "outposts", "pets"].includes(name)) assert.equal(both.length, 0, name);
        else assert.ok(both.length, name);
        for (const line of both) assert.deepEqual(line, [...words, ...(name === "overview" ? [] : ["Choose"])], name);
    }
});

test("choosing goes on from tab to tab, and what pays for the things only stands there", async () => {
    const page = await pageOf("masterclasses");
    await until(() => tilesOf(page).length && kit.button(page, "Choose"), "the Masterclasses");
    choose(page);
    byClass(page, "tabbed-list__tab")[1].listeners.click({});
    await kit.idle();
    assert.equal(isChoosing(page), true);
    const pays = byClass(page, "press-tile").find((tile) => !byClass(tile, "press-tile__tick").length);
    assert.equal(pays.attributes["aria-disabled"], "true");
    pays.listeners.click({ detail: 1 });
    await kit.settle(0);
    assert.equal(byClass(page, "press-tile").filter((tile) => /is-open/.test(tile.attributes.class)).length, 0);
});

test("Construction: choosing ends on Cogs, which has nothing to choose and no Done", async () => {
    const page = await pageOf("construction");
    await until(() => tilesOf(page).length && kit.button(page, "Choose"), "the buildings");
    choose(page);
    await kit.settle(0);
    assert.equal(isChoosing(page), true);
    byClass(page, "tabbed-list__tab")[1].listeners.click({});
    await kit.idle();
    assert.equal(isChoosing(page), false);
});

test("Royal Armory: its parchments are counted beside the title when choosing began on another tab", async () => {
    await set({ armory: [], statues: [{ id: "0", on: true }] });
    const page = await pageOf("masterclasses"); // on the tab opened last, not the Armory yet
    await until(() => tilesOf(page).length && kit.button(page, "Choose"), "the Masterclasses");
    const says = () => text(byClass(page, "automation-stats")[0]);
    assert.doesNotMatch(says(), /parchments/);
    choose(page);
    byClass(page, "tabbed-list__tab")[3].listeners.click({});
    await kit.idle();
    assert.match(says(), /parchments/);
});

test("Royal Armory: the resources over the upgrades stay as they are while choosing", async () => {
    await set({ armory: [], statues: [] });
    const page = await pageOf("masterclasses");
    await until(() => tilesOf(page).length, "the Masterclasses");
    byClass(page, "tabbed-list__tab")[3].listeners.click({});
    await kit.idle();
    const pane = byClass(page, "account-page-pane")[3];
    const resources = () => byClass(byClass(pane, "auto-small")[0], "press-tile").length;
    assert.equal(resources(), 0);
    choose(page);
    pressTile(pane, nameOf(tilesOf(pane).at(-1)));
    await kit.idle();
    await kit.idle();
    assert.equal(isOn("armory") + isOn("statues"), 1);
    assert.equal(resources(), 0, "nothing comes over the tiles meanwhile");
    kit.button(page, "Done").listeners.click({ preventDefault() {} });
    await kit.idle();
    assert.equal(resources(), isOn("armory"));
});

test("where the right side is a sheet, Done from the keyboard gives the keys to the button that opens it", async () => {
    const page = await pageOf("vault");
    await until(() => tilesOf(page).length && kit.button(page, "Choose"), "the vault");
    const done = byClass(page, "auto-done")[0];
    const opener = byClass(page, "press-all")[0];
    const doc = globalThis.document;
    const [closest, matches, focus, was] = [done.closest, done.matches, opener.focus, doc.activeElement];
    let focused = 0;
    opener.focus = () => focused++;
    done.matches = () => false;
    try {
        for (const [keyboard, times] of [
            [false, 0],
            [true, 1],
        ]) {
            if (!isChoosing(page)) choose(page);
            await kit.settle(0);
            doc.activeElement = done;
            done.closest = (what) => (what === "[data-keyboard]" && keyboard ? page : null);
            done.listeners.click({});
            await kit.settle(0);
            assert.equal(isChoosing(page), false);
            assert.equal(focused, times, keyboard ? "after Tab" : "after a press no ring is made");
        }
    } finally {
        Object.assign(done, { closest, matches });
        Object.assign(opener, { focus });
        doc.activeElement = was;
    }
});
