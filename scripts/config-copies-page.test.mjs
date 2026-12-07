// History › Config copies on the real page, routes and config module, in a temporary install. Done when the page
// says what will show up before any copy, a failed read says so, each copy says which settings changed since the
// one before (by the menu's names), saves in a burst stay one copy, a copy opens to one line per setting, Restore
// puts one back and Restore all all of them (each with a copy before and after), going back is restoring "Before
// restore", and a restore whose save fails says so and changes nothing.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { captureLogger, importRepo, loadCommonJs, loadUi, until } from "./known-bugs/index.mjs";

// The clock reads noon today (and runs on from there), so the copies made minutes ago are today's whenever the test
// runs: just after midnight they would be yesterday's, in a group that starts folded.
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
const TinyRouter = require("../src/modules/server/tinyRouter");
const { takeConfigCopy } = require("../src/modules/configCopies");

const install = mkdtempSync(join(tmpdir(), "config-copies-page-"));
copyFileSync(new URL("../config.js", import.meta.url), join(install, "config.js"));
writeFileSync(
    join(install, "config.custom.js"),
    `exports.startupCheats = ["b"];\nexports.cheatConfig = { automation: { fountainSaving: [50], shops: [{ id: "shop:1", on: true }, { id: "shop:2", on: true }], orion: [{ id: 1, on: true, stopAt: 5 }], vault: [], refinery: [{ id: 2 }, { id: 1 }] }, unlock: { islands: "now" } };`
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
const sent = [];
const bridge = {
    isAttached: async () => true,
    updateConfig: async (cheatConfig) => (sent.push(cheatConfig), { value: "ok" }),
};
const router = new TinyRouter();
const logger = captureLogger();
const routes = () =>
    loadCommonJs("src/modules/server/routes/configCopies.js", {
        "../../config/configManager": config,
        // A failure the route handled (the failed restore below) is said only when its test fails.
        "../../utils/logger": logger,
    }).setupConfigCopyRoutes(router, bridge, live, join(install, "config-copies"));
routes();
// The config routes too: the menu reads the config when it starts.
loadCommonJs("src/modules/server/routes/config.js", { "../../config/configManager": config }).setupConfigRoutes(
    router,
    bridge,
    live
);
const { store } = await loadUi(router);
const { ConfigCopies } = await importRepo("src/ui/components/views/ConfigCopies.js");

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

let root = null;
/** Open the tab (again): the page reads the list each time it opens. */
const openTab = async () => {
    root ??= ConfigCopies();
    store.app.activeTab = "save-copies-tab";
    await new Promise((resolve) => setTimeout(resolve, 0));
    store.app.activeTab = "config-copies-tab";
    return root;
};
const lines = () => byClass(root, "save-copy");
const what = (row) => text(byClass(row, "save-copy__what")[0]);
const when = (row) => text(byClass(row, "save-copy__when")[0]);
const settingLine = (name) =>
    byClass(root, "config-setting").find((row) => text(byClass(row, "save-key__name")[0]) === name);
const status = () => text(byClass(root, "save-copy__status")[0]);
async function openLine(index) {
    await byClass(lines()[index], "save-copy__head")[0].listeners.click({});
    await until(() => byClass(root, "config-setting").length > 0, "the compare to show");
}

test("before any copy: nothing while it reads, then what will show up here", async () => {
    // The list's read waits, so the page is caught mid-read.
    const real = router.routes.GET.get("/api/config-copies");
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    router.get("/api/config-copies", async (req, res) => {
        await gate;
        return real(req, res);
    });
    await openTab();
    await new Promise((resolve) => setImmediate(resolve));
    assert.doesNotMatch(text(root), /No copies yet/, "no empty state while it reads");
    release();
    await until(() => /No copies yet/.test(text(root)), "the empty state");
    assert.match(text(root), /Each change to your settings leaves one here\./);
    routes();
});

test("a list that can't be read says so, and the next read clears it", async () => {
    router.get("/api/config-copies", () => {
        throw new Error("disk gone");
    });
    await openTab();
    await until(() => /Couldn't read the copies/.test(text(root)), "the failure");
    assert.match(text(root), /Try again\./);
    routes();
    await openTab();
    await until(() => !/Couldn't read the copies/.test(text(root)), "the failure to clear");
});

test("each settings save leaves a copy, a burst stays one, and each says what changed", async () => {
    // A copy from an hour ago: other automation settings, startup cheats and the old file from before 3.0.
    await takeConfigCopy(
        join(install, "config-copies"),
        `exports.startupCheats = ["a"];
exports.cheatConfig = {
    automation: { fountainSaving: [10], shops: [{ id: "shop:1", on: true }, { id: "shop:2", on: false }], vault: [{ id: 2, on: true }], orion: [{ id: 1, on: true, stopAt: 5 }, { id: 2, on: true }], refinery: [{ id: 1 }, { id: 2 }] },
    unlock: { islands: "then" },
};`,
        Date.now() - 60 * 60e3
    );
    // The old file was kept when 3.0 first saved, two hours ago.
    writeFileSync("config.custom.backup.js", 'exports.cheatConfig = { unlock: { islands: "old" } };');
    utimesSync("config.custom.backup.js", new Date(Date.now() - 120 * 60e3), new Date(Date.now() - 120 * 60e3));
    // Two saves, as the Settings page and an automation page make them, a moment apart.
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "now" } } }, bridge);
    await config.saveConfiguration({ cheatConfig: { automation: { fountainSaving: [60] } } }, bridge);
    await openTab();
    await until(() => lines().length === 3, "the copies to list");
    assert.match(when(lines()[0]), /just now|min ago/);
    assert.equal(what(lines()[0]), "General › Unlocks, Automation › Refinery, 5 more", "the two saves are one copy");
    assert.equal(when(lines().at(-1)), "Before 3.0");
    const [day] = byClass(root, "save-copies__day");
    assert.equal(text(byClass(day, "save-copies__day-name")[0]), "Today");
    assert.equal(byClass(day, "save-copies__day-toggle")[0].attributes["aria-expanded"], "true");
});

test("a copy opens to one line per setting: its value then, and now", async () => {
    await openTab();
    await until(() => lines().length === 3, "the copies to list");
    await openLine(1);
    const islands = settingLine("String of IDs for islands to unlock");
    assert.ok(islands, byClass(root, "save-key__name").map(text).join(" | "));
    assert.match(text(islands), /General › Unlocks/);
    assert.match(text(islands), /"then"now "now"/);
    assert.ok(settingLine("a"), "a startup cheat is a line of its own");
    assert.match(text(settingLine("a")), /Startup cheatsOnnow Off/);
    // A list shows its item count; two lists of one length say what differs.
    const list = (place) => text(byClass(root, "config-setting").find((row) => place.test(text(row))));
    assert.match(list(/Automation › Clickers/), /2 itemsnow 1 item/);
    assert.match(list(/Automation › Upgrade Vault/), /1 itemnow none/);
    assert.match(list(/Automation › Shops/), /2 items · 1 changednow 2 items/);
    assert.match(list(/Automation › Refinery/), /2 items · new ordernow 2 items/);
});

test("Restore puts one setting back with a copy before and after; Restore all and going back", async () => {
    await openTab();
    await until(() => lines().length === 3, "the copies to list");
    await openLine(1);
    const [restore] = byClass(settingLine("String of IDs for islands to unlock"), "save-key__restore");
    // A quick second press while the first runs does nothing.
    await Promise.all([restore.listeners.click({}), restore.listeners.click({})]);
    await until(() => /Restored String of IDs/.test(status()), "the restore to finish");
    assert.match(status(), /“Before restore” on top undoes it\./);
    assert.equal(live.cheatConfig.unlock.islands, "then");
    assert.deepEqual(sent.at(-1), { unlock: { islands: "then" } }, "the game got it");
    assert.match(readFileSync("config.custom.js", "utf8"), /islands: "then"/);
    await until(() => lines().length === 5, "the copies before and after to list");
    assert.deepEqual(lines().slice(0, 2).map(when), [
        "Restored from " + text(byClass(lines()[3], "save-copy__time")[0]),
        "Before restore",
    ]);
    await until(() => !settingLine("String of IDs for islands to unlock"), "the compare to read the settings again");

    // Restore all, on the same copy (still open, now third from the top).
    const [all] = byClass(root, "save-copy__restore-all");
    await all.listeners.click({});
    await until(() => /Restored everything\./.test(status()), "Restore all to finish");
    assert.deepEqual([...live.startupCheats], ["a"]);
    assert.equal(live.cheatConfig.automation.fountainSaving[0], 10);
    await until(() => /Same as your settings now\./.test(text(root)), "nothing left to restore");

    // Going back: the newest Before restore, restored whole, gives the settings from before Restore all.
    await openTab();
    await until(() => lines().length === 7, "every copy to list");
    assert.equal(when(lines()[1]), "Before restore");
    await openLine(1);
    await byClass(root, "save-copy__restore-all")[0].listeners.click({});
    await until(() => /Restored everything\./.test(status()), "going back to finish");
    assert.deepEqual([...live.startupCheats], ["b"]);
    assert.equal(live.cheatConfig.automation.fountainSaving[0], 60);
    assert.equal(live.cheatConfig.unlock.islands, "then", "the single restore before it stays");
});

test("a restore whose save fails says so and changes nothing", async () => {
    await openTab();
    await until(() => lines().length === 9, "the copies to list");
    const file = readFileSync("config.custom.js", "utf8");
    await openLine(lines().length - 2);
    mkdirSync("config.custom.js.tmp");
    await byClass(root, "save-copy__restore-all")[0].listeners.click({});
    await until(() => status() === "Couldn't restore. Try again.", "the failure");
    assert.ok(classes(byClass(root, "save-copy__status")[0]).includes("is-refused"));
    assert.equal(readFileSync("config.custom.js", "utf8"), file);
    await openTab();
    await until(() => lines().length === 9, "the list, with no copy left from the failed restore");
    rmSync("config.custom.js.tmp", { recursive: true });
});

const api = await importRepo("src/ui/services/api.js");
/** Replace a route for one test; the returned function puts it back. */
const swapRoute = (method, path, wrap) => {
    const original = router.routes[method].get(path);
    router[method.toLowerCase()](path, wrap(original));
    return () => router[method.toLowerCase()](path, original);
};

test("a compare asked for while a settings save runs waits for it, and reads the saved settings", async () => {
    const { copies } = await api.fetchConfigCopies();
    let saving = false;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const order = [];
    const putSave = swapRoute("POST", "/api/config/save", (original) => async (req, res) => {
        order.push("save");
        await gate;
        return original(req, res);
    });
    const putCompare = swapRoute("POST", "/api/config-copies/compare", (original) => async (req, res) => {
        order.push(saving ? "compare during the save" : "compare after the save");
        return original(req, res);
    });
    try {
        saving = true;
        const saved = api.saveConfigPart(async () => ({ cheatConfig: { unlock: { islands: "saved" } } }));
        const compared = api.compareConfigCopy(copies[copies.length - 1].id);
        await until(() => order.includes("save"), "the save to reach the server");
        saving = false;
        release();
        const [, { changes }] = await Promise.all([saved, compared]);
        assert.deepEqual(order, ["save", "compare after the save"]);
        const islands = changes.find((change) => change.path.join(".") === "cheatConfig.unlock.islands");
        assert.equal(islands.now, '"saved"');
    } finally {
        putSave();
        putCompare();
    }
});

test("a config read that a restore answers during reads again, so the menu shows the restored settings", async () => {
    const { copies } = await api.fetchConfigCopies();
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let reads = 0;
    // The first read takes the settings before the restore, and answers only after it.
    const putRead = swapRoute("GET", "/api/config", (original) => async (req, res) => {
        if (++reads > 1) return original(req, res);
        let answer;
        const held = { status: () => held, json: (data) => (answer = data) };
        await original(req, held);
        await gate;
        return res.json(answer);
    });
    try {
        const read = api.fetchConfig();
        await until(() => reads === 1, "the read to start");
        const before = copies.find((copy) => copy.label?.kind === "before") ?? copies[copies.length - 1];
        await api.restoreConfigCopy(before.id, "all");
        release();
        const config = await read;
        assert.equal(config.cheatConfig.unlock.islands, live.cheatConfig.unlock.islands);
        assert.equal(reads, 2, "it read again");
    } finally {
        putRead();
    }
});

test("a restore whose compare then can't be read still says what it restored", async () => {
    await openTab();
    await until(() => lines().length > 3, "the copies to list");
    // Before 3.0, the oldest: its islands ("old") are no one's since.
    assert.equal(when(lines().at(-1)), "Before 3.0");
    await openLine(lines().length - 1);
    const putCompare = swapRoute(
        "POST",
        "/api/config-copies/compare",
        () => async (req, res) => res.status(500).json({ error: "boom" })
    );
    try {
        await byClass(root, "save-key__restore")[0].listeners.click({});
        await until(() => /Couldn't read this copy/.test(text(root)), "the read after the restore to fail");
        assert.match(status(), /^Restored .*“Before restore” on top undoes it\.$/);
        const [bar] = byClass(root, "save-copy__bar");
        assert.ok(!(bar.attributes.hidden || bar.hidden), "the restore's words show");
        assert.equal(byClass(root, "save-copy__restore-all").length, 0, "no Restore all without the settings read");
    } finally {
        putCompare();
    }
});
