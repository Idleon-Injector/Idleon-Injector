// Support (#411) on the fake game: the real page and server. Done when Copy report builds a fresh report and puts it on
// the clipboard (problems first, no names), the button greys while it builds and reads Copied after, a refused copy
// says "Couldn't copy. Try again." beside it, presses while it builds don't start a second report, and "See what's in
// it" opens the exact text, closed by default.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";
import { fakeGameData } from "./page-shots/fake-game-data.mjs";

const fixture = fakeGameData();
Object.assign(fixture.gga, {
    UserInfo: ["Bobby"],
    GetPlayersUsernames: ["Bobby", "Al_ice"],
    FarmPlot: Array.from({ length: 37 }, () => [0, 0, 0, 0, 0, 0, 0]),
    ItemQuantity: [1, 2.5, 3],
});
fixture.gga.OptionsListAccount[37] = "Cozy Club";
fixture.gga.OptionsListAccount[241] = 144;
fixture.gga.OptionsListAccount[199] = Infinity;
const { router } = await createFakeApi(fixture);
await loadUi(router);
const { Support } = await importRepo("src/ui/components/views/Support.js");
const store = (await importRepo("src/ui/state/store.js")).default;
const { VIEWS } = await importRepo("src/ui/state/constants.js");

const clipboard = { text: null, refuse: false };
Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
        userAgent: "test",
        clipboard: {
            writeText: async (text) => {
                if (clipboard.refuse) throw new Error("denied");
                clipboard.text = text;
            },
        },
    },
});

const find = (node, test) => (test(node) ? [node] : (node.childNodes ?? []).flatMap((child) => find(child, test)));
const classOf = (node) => String(node.attributes?.class ?? node.className ?? "");
const byClass = (root, name) => find(root, (node) => classOf(node).split(/\s+/).includes(name))[0];
const text = (node) =>
    typeof node === "string" ? node : node.nodeType === 3 ? node.data : (node.childNodes ?? []).map(text).join("");
const has = (node, name) => new RegExp(`\\b${name}\\b`).test(classOf(node));

test("empty values in one outpost read as parts of it, not as many outposts", async () => {
    const saved = fixture.gga.RoyalMaps[1];
    const tab = store.app.activeTab;
    store.app.activeTab = VIEWS.SUPPORT.id; // the check is read while the page is open
    const line = async (row) => {
        fixture.gga.RoyalMaps[1] = row;
        const page = Support();
        const problem = () => find(page, (node) => /^RoyalMaps\[1\]/.test(node.attributes?.["data-path"]))[0];
        await until(problem, "the outpost's line");
        return text(byClass(problem(), "account-row__bonus"));
    };
    try {
        assert.match(
            await line([0, null, null, 0, 0, 0, 0, 0, -1, -1, 0, 211111111, 0]),
            /^The outpost on .+: 2 parts are empty$/
        );
        assert.match(
            await line([0, 0, 0, null, 0, 0, 0, 0, -1, -1, 0, 211111111, 0]),
            /^The outpost on .+: a part is empty$/
        );
    } finally {
        fixture.gga.RoyalMaps[1] = saved;
        store.app.activeTab = tab;
    }
});

test("what makes the game's windows disappear reads in plain words, and Fix says how they come back", async () => {
    const { gga } = fixture;
    const globals = await importRepo("src/cheats/core/globals.js");
    const files = globals.gameContext["lime.utils.Assets"];
    const names = ["ChestOrder", "ChestQuantity", "ChestMap", "OptionsList", "PlayerDATABASE", "GetPlayersUsernames"];
    const saved = Object.fromEntries(names.map((name) => [name, gga[name]]));
    const [{ exists }, tab, monsters] = [files, store.app.activeTab, { ...globals.monsterDefs }];
    const line = (page, path) => {
        const [row] = find(page, (node) => String(node.attributes?.["data-path"]).startsWith(path));
        return row && ["account-row__bonus", "account-row__name"].map((name) => text(byClass(row, name)));
    };
    const fix = (page, path) =>
        byClass(find(page, (node) => String(node.attributes?.["data-path"]).startsWith(path))[0], "support-fix");
    const said = (page) => text(byClass(page, "support-check__said"));
    const hides = "Makes the game's windows disappear";
    store.app.activeTab = VIEWS.SUPPORT.id;
    files.exists = (path) => !/\/(Nope|Stardust|ClassIcons99)\.png$/.test(path);
    globals.itemDefs.Stardust = { h: { displayName: "Star_Dust" } };
    globals.monsterDefs.mushG = { h: { AFKtype: "FIGHTING", MonsterFace: 2 } };
    try {
        gga.CustomMaps.h.AFKicons = { h: { FIGHTING: "AFKfight" } };
        gga.ChestOrder = Array(72).fill("Copper");
        gga.ChestQuantity = Array(72).fill(5);
        gga.ChestMap = [];
        gga.ChestOrder[52] = "Nope";
        gga.ChestOrder[24] = "Stardust";
        gga.ChestOrder.fill("Nope", 4, 7);
        gga.ChestQuantity.fill(1.5, 70, 72);
        gga.ChestQuantity.fill(1.5, 47, 49);
        gga.OptionsList = Array(20).fill(0);
        gga.OptionsList[3] = 40;
        gga.GetPlayersUsernames = ["Bobby", "Al_ice", "Gone"];
        gga.PlayerDATABASE = { h: { Al_ice: { h: { AFKtarget: "", CharacterClass: 99 } } } };
        const page = Support();
        await until(() => line(page, "ChestOrder[52]"), "the check");
        assert.deepEqual(
            [
                "ChestOrder[52]",
                "ChestOrder[24]",
                "ChestOrder[4…6]",
                "OptionsList[3]",
                "PlayerDATABASE.h.Al_ice.h.AFKtarget",
                "PlayerDATABASE.h.Al_ice.h.CharacterClass",
                "GetPlayersUsernames[2]",
            ].map((path) => line(page, path)),
            [
                ["Storage tab 3, slot 5: an item that doesn't exist", `${hides}. Fix empties the slot`],
                ["Storage tab 2, slot 1 (Star Dust): an item without a picture", `${hides}. Fix empties the slot`],
                ["Storage tab 1, slots 5 to 7: items that don't exist", `${hides}. Fix empties the slot`],
                ["The open storage tab doesn't exist", hides],
                ["Al_ice's AFK target is broken", `${hides}. Fix sets it to Green Mushrooms`],
                ["Al_ice's class is broken", hides],
                ["Gone has nothing saved", hides],
            ]
        );
        // The same places when it's their amounts.
        assert.equal(
            line(page, "ChestQuantity[70…71]")[0],
            "Storage tab 3, slots 23 to 24: the amounts have fractions"
        );
        assert.equal(
            line(page, "ChestQuantity[47…48]")[0],
            "Storage tab 2, slot 24 to tab 3, slot 1: the amounts have fractions"
        );
        assert.equal(fix(page, "PlayerDATABASE.h.Al_ice.h.CharacterClass"), undefined);
        // While something else still hides them, only that it's fixed.
        await fix(page, "ChestOrder[52]").listeners.click({});
        await until(() => said(page), "the fix");
        assert.equal(said(page), "Fixed. Undo it in History › Backups.");
        assert.deepEqual([gga.ChestOrder[52], gga.ChestQuantity[52]], ["Blank", 0]);
        gga.PlayerDATABASE.h.Al_ice.h.CharacterClass = 0;
        gga.GetPlayersUsernames.pop();
        for (const path of ["ChestOrder[24]", "ChestOrder[4…6]", "OptionsList[3]"]) {
            await fix(page, path).listeners.click({});
            await until(() => !line(page, path), path);
        }
        // The last one, with the server's news of the check having the page read again while it reads after the fix.
        const read = router.routes.GET.get("/api/account-check");
        let news = true;
        router.get("/api/account-check", async (req, res) => {
            if (news) store.app.saveBroken = !store.app.saveBroken;
            news = false;
            await new Promise((resolve) => setTimeout(resolve, 20));
            return read(req, res);
        });
        const last = "PlayerDATABASE.h.Al_ice.h.AFK";
        await fix(page, last).listeners.click({});
        await until(() => !line(page, last), last);
        router.get("/api/account-check", read);
        assert.equal(said(page), "Fixed. Change maps to get the windows back. Undo it in History › Backups.");
    } finally {
        Object.assign(gga, saved);
        files.exists = exists;
        store.app.activeTab = tab;
        delete globals.itemDefs.Stardust;
        delete gga.CustomMaps.h.AFKicons;
        if (!monsters.mushG) delete globals.monsterDefs.mushG;
    }
});

test("Copy report copies a fresh report, problems first and nothing private, and reads Copied in place", async () => {
    const page = Support();
    const copy = byClass(page, "support-copy");
    // The server waits until the test has seen the button grey.
    const real = router.routes.GET.get("/api/support-report");
    let open;
    const gate = new Promise((resolve) => (open = resolve));
    router.get("/api/support-report", async (req, res) => {
        await gate;
        return real(req, res);
    });
    const pressed = copy.listeners.click({ preventDefault() {} });
    await until(() => copy.attributes.disabled === true, "the button to grey");
    assert.equal(copy.attributes["aria-busy"], "true");
    open();
    await pressed;
    router.get("/api/support-report", real);
    await until(() => clipboard.text);
    const lines = clipboard.text.split("\n");
    assert.equal(lines[0], "lumbot help report v1");
    assert.equal(lines[1], "Injector " + lines[1].split(" ")[1] + " · Web · Game version 144 · Character 1 of 2");
    assert.ok(clipboard.text.indexOf("## Problems in the save") < clipboard.text.indexOf("## Red errors"));
    assert.match(clipboard.text, /! FarmPlot has 37 rows \(At most 36\)/);
    assert.match(clipboard.text, /! OptionsListAccount\[199\] is Infinity/);
    assert.match(clipboard.text, /! ItemQuantity\[1\] has a fraction/);
    for (const secret of ["Bobby", "Al_ice", "Cozy Club"]) assert.ok(!clipboard.text.includes(secret), secret);
    assert.ok(clipboard.text.length <= 1900);
    await until(() => has(copy, "is-copied"), "Copied");
    assert.equal(copy.attributes.disabled, false);
});

test("a refused copy says so beside the button, and the next good one clears it", async () => {
    const page = Support();
    const copy = byClass(page, "support-copy");
    clipboard.refuse = true;
    await copy.listeners.click({});
    await until(() => /Couldn't copy\. Try again\./.test(text(byClass(page, "support-said"))), "the failure");
    assert.ok(!has(copy, "is-copied"));
    clipboard.refuse = false;
    await copy.listeners.click({});
    await until(() => has(copy, "is-copied"), "Copied");
    assert.doesNotMatch(text(byClass(page, "support-said")), /Couldn't copy/);
});

test("presses while the report builds don't start another", async () => {
    const asked = [];
    const real = router.routes.GET.get("/api/support-report");
    router.get("/api/support-report", async (req, res) => {
        asked.push(1);
        return real(req, res);
    });
    const page = Support();
    const copy = byClass(page, "support-copy");
    const first = copy.listeners.click({});
    copy.listeners.click({});
    copy.listeners.click({});
    await first;
    assert.equal(asked.length, 1);
    router.get("/api/support-report", real);
});

test("See what's in it is closed by default and opens the exact text", async () => {
    const page = Support();
    const peek = byClass(page, "support-peek");
    const fold = byClass(page, "support-report");
    assert.equal(peek.attributes["aria-expanded"], "false");
    assert.equal(fold.attributes.hidden, true);
    const shown = () => {
        const report = byClass(page, "support-report__text");
        return report ? text(report) : "";
    };
    await peek.listeners.click({});
    await until(() => fold.attributes.hidden === false && peek.attributes["aria-expanded"] === "true", "the fold");
    await until(() => /^lumbot help report v1\n/.test(shown()), "the report");
    clipboard.text = null;
    await byClass(page, "support-copy").listeners.click({});
    await until(() => clipboard.text && shown() === clipboard.text, "it shows what was copied");
    await peek.listeners.click({});
    await until(() => fold.attributes.hidden === true, "the fold to close");
});

test("a report the server can't make says so at the button", async () => {
    const real = router.routes.GET.get("/api/support-report");
    router.get("/api/support-report", (req, res) => res.status(500).json({ error: "boom" }));
    const page = Support();
    await byClass(page, "support-copy").listeners.click({});
    await until(
        () => /Couldn't make the report\. Try again\./.test(text(byClass(page, "support-said"))),
        "the failure"
    );
    router.get("/api/support-report", real);
});

test("opening the fold again when the report fails says so, not the old report", async () => {
    const real = router.routes.GET.get("/api/support-report");
    const page = Support();
    const peek = byClass(page, "support-peek");
    await peek.listeners.click({});
    await until(() => byClass(page, "support-report__text"), "the report");
    await peek.listeners.click({});
    router.get("/api/support-report", (req, res) => res.status(500).json({ error: "boom" }));
    await peek.listeners.click({});
    await until(() => /Couldn't make the report/.test(text(byClass(page, "support-report"))), "the failure");
    assert.equal(byClass(page, "support-report__text"), undefined);
    router.get("/api/support-report", real);
});
