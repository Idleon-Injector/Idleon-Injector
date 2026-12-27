// History › Settings on the real page, routes and config module, in a temporary install. Done when the page shows
// nothing while it reads and then what will show up, a failed read says so, each change reads in the menu's words
// ("Pets: Pets+ on for 10 pets", "Autostart: Pets+ turned on"), Undo all puts the Pets page's change back end to end
// (companions, the startup cheat and the running cheat), an undo is a line of its own that undoes too, one setting
// undoes from the opened line, a setting changed since is named with its value now, a failed undo says so, and "Your
// settings before 3.0" is put back whole.
import assert from "node:assert/strict";
import {
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { captureLogger, importRepo, loadCommonJs, loadUi, until } from "./known-bugs/index.mjs";

// Noon today, so what a test did a minute ago is never yesterday (as in save-copies-page.test.mjs).
const RealDate = Date;
const offset = new RealDate().setHours(12, 0, 0, 0) - RealDate.now();
globalThis.Date = class extends RealDate {
    constructor(...args) {
        super(...(args.length ? args : [RealDate.now() + offset]));
    }
    static now() {
        return RealDate.now() + offset;
    }
};

const require = createRequire(import.meta.url);

// The list goes by days, and the tests move copies back by an hour or more: in a time zone where it is noon now, all of
// them are today's, whatever the hour.
const toNoon = 12 - new Date().getUTCHours();
process.env.TZ = `Etc/GMT${toNoon > 0 ? "-" : "+"}${Math.abs(toNoon)}`;
const TinyRouter = require("../src/modules/server/tinyRouter");

const install = mkdtempSync(join(tmpdir(), "config-history-page-"));
copyFileSync(new URL("../config.js", import.meta.url), join(install, "config.js"));
writeFileSync(
    join(install, "config.custom.js"),
    `/*\n * Written by Idleon Injector 3.\n */\nexports.startupCheats = ["b"];\nexports.cheatConfig = { automation: { fountain: [{ id: 1, on: false }, { id: 2, on: false }, { id: 3, on: true }] }, unlock: { islands: "now" } };`
);
const previous = process.cwd();
process.chdir(install);
after(() => {
    process.chdir(previous);
    rmSync(install, { recursive: true, force: true });
});

const config = loadCommonJs("src/modules/config/configManager.js", { "../utils/logger": captureLogger() });
config.loadConfiguration();
const live = {
    cheatConfig: config.getCheatConfig(),
    startupCheats: config.getStartupCheats(),
    injectorConfig: config.getInjectorConfig(),
    defaultConfig: config.getDefaultConfig(),
};
// The game: its cheats on or off, each run setting one as /api/toggle's `on` does.
const states = { w1: { companion: false } };
const bridge = {
    isAttached: async () => true,
    updateConfig: async () => ({ value: "ok" }),
    callHelper: async (name) => (name === "cheatStateList" ? { value: states } : { error: { text: "no" } }),
    executeCheat: async (action, on) => {
        const [world, name] = action.split(" ");
        states[world][name] = on;
        return { value: { ok: true, message: "" } };
    },
};
const router = new TinyRouter();
const routes = () =>
    loadCommonJs("src/modules/server/routes/configHistory.js", {
        "../../config/configManager": config,
        // A failure the route handled (the failed undo below) is said only when its test fails.
        "../../utils/logger": captureLogger(),
        "../wsServer": { broadcastCheatStates: async () => {} },
    }).setupConfigHistoryRoutes(router, bridge, live, join(install, "config-copies"));
routes();
// The config routes too: the menu reads the config when it starts, and the Pets page saves through them.
loadCommonJs("src/modules/server/routes/config.js", { "../../config/configManager": config }).setupConfigRoutes(
    router,
    bridge,
    live
);
const { store, requests } = await loadUi(router);
const api = await importRepo("src/ui/services/api.js");
const { ConfigHistory } = await importRepo("src/ui/components/views/ConfigHistory.js");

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
const isHidden = (node) => Boolean(node.hidden ?? node.attributes.hidden);

let root = null;
/** Open the tab (again): the page reads the list each time it opens. */
const historyReads = () => requests.filter((request) => request.endsWith("/api/config-history")).length;
const openTab = async () => {
    root ??= ConfigHistory();
    const reads = historyReads();
    // Away and back until the page asks for the list: a switch and its way back in one turn are no switch (VanJS).
    await until(() => {
        if (historyReads() > reads) return true;
        store.app.activeTab = store.app.activeTab === "config-history-tab" ? "changes-tab" : "config-history-tab";
        return false;
    }, "the tab to read the list");
    store.app.activeTab = "config-history-tab";
    return root;
};
const lines = () => byClass(root, "config-change");
const title = (line) => text(byClass(line, "change-group__label")[0]);
const under = (line) => text(byClass(line, "change-group__where")[0]);
const time = (line) => text(byClass(line, "change-group__time")[0]);
const reason = (line) => text(byClass(line, "change-group__reason")[0]);
const undoButton = (line) => byClass(line, "change-group__button")[0];
const entries = (line) => byClass(line, "change-entry");
const PETS = "0:1,1:1,2:1,3:1,4:1,5:1,6:1,7:1,8:1,9:1";
/** Every copy kept so far moves 10 minutes back, so the next save is a change of its own. */
const age = () => {
    const dir = join(install, "config-copies");
    for (const name of readdirSync(dir)) {
        const [, stamp, rest] = name.match(/^(.{24})(.*)$/);
        const at = Date.parse(stamp.replace(/^(.{13})-(..)-(..)-(...Z)$/, "$1:$2:$3.$4")) - 10 * 60e3;
        renameSync(join(dir, name), join(dir, new Date(at).toISOString().replace(/[:.]/g, "-") + rest));
    }
};

test("before any change: nothing while it reads, then what will show up here", async () => {
    // The list's read waits, so the page is caught mid-read.
    const real = router.routes.GET.get("/api/config-history");
    let release;
    let arrived = false;
    const gate = new Promise((resolve) => (release = resolve));
    router.get("/api/config-history", async (req, res) => {
        arrived = true;
        await gate;
        return real(req, res);
    });
    await openTab();
    await until(() => arrived, "the read to reach the server");
    assert.doesNotMatch(text(root), /No changes yet/, "no empty state while it reads");
    assert.equal(lines().length, 0);
    release();
    await until(() => /No changes yet/.test(text(root)), "the empty state");
    assert.match(text(root), /Each change to your settings shows here, ready to undo\./);
    assert.ok(isHidden(byClass(root, "history-panel")[0]), "no empty list under it");
    routes();
});

test("a list that can't be read says so, and the next read clears it", async () => {
    router.get("/api/config-history", () => {
        throw new Error("disk gone");
    });
    await openTab();
    await until(() => /Couldn't read the history/.test(text(root)), "the failure");
    assert.match(text(root), /Try again\./);
    routes();
    await openTab();
    await until(() => !/Couldn't read the history/.test(text(root)), "the failure to clear");
});

test("the Pets page turning every pet to Pets+ reads in words; Undo all puts it all back, in the game too", async () => {
    // As the Pets page saves it, then runs the cheat.
    await api.saveConfigPart(async (now) => ({
        cheatConfig: { w1: { companion: { companions: PETS } } },
        startupCheats: api.startupWith(now.startupCheats, "w1 companion", true),
    }));
    await bridge.executeCheat("w1 companion", true);
    await openTab();
    await until(() => lines().length === 1, "the change to list");
    const [line] = lines();
    assert.equal(title(line), "Pets: Pets+ on for 10 pets");
    assert.equal(under(line), "Autostart: Pets+ turned on");
    assert.match(time(line), /^\d\d:\d\d$/);
    assert.equal(text(undoButton(line)), "Undo all");

    // It opens to each setting, old → new, in plain values.
    await byClass(line, "change-group__head")[0].listeners.click({});
    assert.equal(String(byClass(line, "change-group__head")[0].attributes["aria-expanded"]), "true");
    assert.deepEqual(entries(line).map(text), [
        "Pets: Pets+ on for 10 petsall Pets+→10 Pets+Undo",
        "Autostart: Pets+ turned onOff→OnUndo",
    ]);

    await undoButton(line).listeners.click({});
    await until(() => lines().length === 2, "the undo's own line");
    assert.equal(live.cheatConfig.w1.companion.companions, "");
    assert.ok(!live.startupCheats.includes("w1 companion"), "the startup cheat off");
    assert.equal(states.w1.companion, false, "the running cheat off");
    assert.equal(title(lines()[0]), `Undo of ${time(line)}`);
    assert.equal(under(lines()[0]), "Pets: pet list back to its default · 1 more");
    assert.match(reason(line), /^Undone \d\d:\d\d$/);
    assert.ok(isHidden(undoButton(line)), "no Undo left on it");
    assert.ok(classes(line).includes("is-all-undone"));

    // The undo undoes too: Pets+ is back, and the line it undid can be undone again.
    await undoButton(lines()[0]).listeners.click({});
    await until(() => lines().length === 3, "the undo of the undo");
    assert.equal(live.cheatConfig.w1.companion.companions, PETS);
    assert.equal(states.w1.companion, true);
    await until(() => reason(lines()[2]) === "", "the first change no longer undone");
    await undoButton(lines()[2]).listeners.click({});
    await until(() => lines().length === 4, "undone again");
    assert.equal(states.w1.companion, false);
});

test("one setting undoes from the opened line; a setting changed since is named with its value now", async () => {
    age();
    await api.saveConfigPart(async (now) => ({
        cheatConfig: {
            unlock: { islands: "then" },
            automation: {
                fountain: [
                    { id: 1, on: true },
                    { id: 2, on: true },
                    { id: 3, on: true },
                ],
            },
        },
        startupCheats: now.startupCheats,
    }));
    age();
    await api.saveConfigPart(async () => ({ cheatConfig: { unlock: { islands: "later" } } }));
    await openTab();
    await until(() => lines().length === 6, "both changes to list");
    const [later, line] = lines();
    assert.equal(title(later), "Unlocks: String of IDs for islands to unlock");
    assert.equal(text(byClass(later, "change-group__change")[0]), "then→later", "one plain value shows on its line");
    assert.match(title(line) + under(line), /Fountain: 2 upgrades switched on/);

    // Undo all refuses whole: the islands changed since.
    await undoButton(line).listeners.click({});
    await until(() => reason(line) === "1 of 2 changed since", "the refusal");
    assert.equal(live.cheatConfig.unlock.islands, "later");

    // The fountain alone undoes from the opened line, and its line says so.
    await byClass(line, "change-group__head")[0].listeners.click({});
    const fountain = entries(line).find((entry) => /Fountain/.test(text(entry)));
    await byClass(fountain, "config-entry__undo")[0].listeners.click({});
    await until(
        () => /Undone \d\d:\d\d/.test(text(entries(line).find((entry) => /Fountain/.test(text(entry))))),
        "it to be undone"
    );
    assert.deepEqual(
        live.cheatConfig.automation.fountain.map((item) => item.on),
        [false, false, true]
    );
    // The islands alone: changed since, with its value now.
    const islands = entries(line).find((entry) => /Unlocks/.test(text(entry)));
    await byClass(islands, "config-entry__undo")[0].listeners.click({});
    await until(() => reason(line) === "Changed since: now later", "the refusal with the value now");
});

test("an undo whose save fails says so and changes nothing", async () => {
    await openTab();
    await until(() => lines().length === 7, "the list");
    const line = lines().find((entry) => /Unlocks/.test(title(entry)));
    const file = readFileSync("config.custom.js", "utf8");
    mkdirSync("config.custom.js.tmp");
    try {
        await undoButton(line).listeners.click({});
        await until(() => reason(line) === "Couldn't undo. Try again.", "the failure");
        assert.equal(readFileSync("config.custom.js", "utf8"), file);
        assert.equal(live.cheatConfig.unlock.islands, "later");
    } finally {
        rmSync("config.custom.js.tmp", { recursive: true });
    }
    await undoButton(line).listeners.click({});
    await until(() => live.cheatConfig.unlock.islands === "then", "trying again works");
    await until(() => /^Undone \d\d:\d\d$/.test(reason(line)), "the failure to clear");
});

test("Your settings before 3.0 is the last line, and Put back makes the settings its own", async () => {
    writeFileSync(
        "config.custom.backup.js",
        'exports.startupCheats = ["a"];\nexports.cheatConfig = { unlock: { islands: "old" } };'
    );
    await openTab();
    await until(() => title(lines().at(-1)) === "Your settings before 3.0", "the old file's line");
    const before3 = lines().at(-1);
    assert.match(under(before3), /^\d+ settings differ from now$/);
    // Its settings say what they are beside the list too; a plain change's one setting is the head over it.
    const openPart = (line) => classes(byClass(line, "change-group__open")[0]);
    assert.doesNotMatch(openPart(before3), /is-named/);
    assert.match(openPart(lines().find((line) => /: /.test(title(line)))), /is-named/);
    assert.equal(text(undoButton(before3)), "Put back");

    // It asks first, in the button's place; Cancel changes nothing, and two presses on the answer put it back once.
    const question = () => text(byClass(before3, "tabbed-list__tools-label")[0]);
    const undos = () => requests.filter((request) => request.endsWith("/api/config-history/undo")).length;
    const start = undos();
    const asks = async () => {
        undoButton(before3).listeners.click({});
        await until(() => question() === "Put back your settings from before 3.0?", "the question");
        assert.ok(isHidden(undoButton(before3)));
    };
    await asks();
    const cancel = elements(before3).find((node) => node.listeners?.click && text(node) === "Cancel");
    cancel.listeners.click({});
    await until(() => question() === "" && !isHidden(undoButton(before3)), "the question gone");
    assert.equal(undos(), start);
    assert.equal(live.cheatConfig.unlock.islands, "then");
    await asks();
    const yes = byClass(before3, "tabbed-list__yes")[0];
    yes.listeners.click({});
    yes.listeners.click({});
    await until(() => title(lines()[0]) === "Put back your settings before 3.0", "the put back's own line");
    assert.equal(live.cheatConfig.unlock.islands, "old");
    assert.deepEqual([...live.startupCheats], ["a"]);
    await until(() => under(lines().at(-1)) === "Same as your settings now", "nothing left to put back");
    assert.ok(isHidden(undoButton(lines().at(-1))));
    assert.equal(undos(), start + 1);
});

test("a setting's own Undo keeps focus: on its button when refused, on the line once undone", async () => {
    age();
    await api.saveConfigPart(async () => ({ cheatConfig: { unlock: { islands: "focus" } } }));
    age();
    await api.saveConfigPart(async () => ({ cheatConfig: { unlock: { islands: "focus2" } } }));
    await openTab();
    await until(() => title(lines()[1]) === "Unlocks: String of IDs for islands to unlock", "the two changes");
    const [later, line] = lines();
    await byClass(line, "change-group__head")[0].listeners.click({});
    const entryButton = (row) => byClass(row, "config-entry__undo")[0];

    // Changed since: the settings are drawn again, and focus is on the same setting's Undo.
    entryButton(line).focus();
    await entryButton(line).listeners.click({});
    await until(() => reason(line) === "Changed since: now focus2", "the refusal");
    await until(() => globalThis.document.activeElement === entryButton(line), "focus on the new Undo");

    // Undone: its Undo is gone, so focus goes to the line.
    await byClass(later, "change-group__head")[0].listeners.click({});
    entryButton(later).focus();
    await entryButton(later).listeners.click({});
    await until(() => live.cheatConfig.unlock.islands === "focus", "the undo");
    await until(
        () => globalThis.document.activeElement === byClass(later, "change-group__head")[0],
        "focus on the line's opener"
    );
});

test("what the Wardrobe writes down by itself isn't shown, and Undo all beside it leaves it alone", async () => {
    await openTab();
    const before = lines().length;
    const golden = (n) => ({ wide: { wardrobe: { goldenfood: { "1_Fiona": n } } } });
    age();
    await api.saveConfigPart(async () => ({ cheatConfig: golden(5) }));
    age();
    await api.saveConfigPart(async () => ({ cheatConfig: { ...golden(9), unlock: { islands: "again" } } }));
    await openTab();
    await until(() => lines().length === before + 1, "only the change somebody made to list");
    const [line] = lines();
    assert.match(title(line), /^Unlocks: /);
    assert.equal(under(line), "", "the golden food isn't mentioned");
    await undoButton(line).listeners.click({});
    await until(() => live.cheatConfig.unlock.islands !== "again", "the islands to go back");
    assert.equal(live.cheatConfig.wide.wardrobe.goldenfood["1_Fiona"], 9, "undone only what the line showed");
    assert.match(text(byClass(root, "save-copies__day-name")[0]), /^(Today|Yesterday)$/, "under its day");
});

test("a list of switches says entries added or taken away while off, not an order change", async () => {
    const { whatChanged } = await importRepo("src/ui/components/views/ConfigHistory.js");
    const fountain = ["cheatConfig", "automation", "fountain"];
    assert.equal(whatChanged({ path: fountain, before: [], after: [{ id: 1, on: false }] }), "1 upgrade added");
    assert.equal(
        whatChanged({
            path: fountain,
            before: [
                { id: 1, on: false },
                { id: 2, on: false },
            ],
            after: [],
        }),
        "2 upgrades removed"
    );
    assert.equal(
        whatChanged({
            path: fountain,
            before: [{ id: 1, on: true }],
            after: [
                { id: 1, on: true },
                { id: 2, on: false },
            ],
        }),
        "1 upgrade added"
    );
    const order = [
        { id: 1, on: false },
        { id: 2, on: true },
    ];
    assert.match(whatChanged({ path: fountain, before: order, after: [...order].reverse() }), /order changed/);
});

test("what the Wardrobe, the Attire Rack and the automations keep reads in words, not the file's keys", async () => {
    const { whatChanged, valueText } = await importRepo("src/ui/components/views/ConfigHistory.js");
    const wide = (...keys) => ["cheatConfig", "wide", ...keys];
    assert.equal(whatChanged({ path: wide("wardrobe", "goldenfood", "1_Fiona"), after: 5 }), "Fiona's golden food");
    assert.equal(whatChanged({ path: wide("wardrobe", "parts", "gear"), after: true }), "gear with Equip");
    const outfits = wide("attire", "outfits");
    assert.equal(whatChanged({ path: outfits, before: "all", after: "" }), "outfit bonuses");
    assert.equal(valueText("", outfits), "none");
    assert.equal(valueText("EquipmentGown1,EquipmentGown3", outfits), "2 outfits");
    const daily = { path: ["startupCheats", "automation dailygifts"], before: false, after: true };
    assert.equal(whatChanged(daily), "Daily Gifts automation turned on");
});
