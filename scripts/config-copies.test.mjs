/**
 * History › Config copies, the server: each save of config.custom.js leaves a copy (one per burst of saves), kept like
 * save copies, with config.custom.backup.js as "Before 3.0"; a copy compares with the settings now by their written
 * text, and a restore is a fork (a copy before, then the copy's settings saved like the Settings page saves them).
 */
import assert from "node:assert/strict";
import {
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    utimesSync,
    writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { captureLogger, loadCommonJs, request } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);
const TinyRouter = require("../src/modules/server/tinyRouter");
const { BURST_MS, listConfigCopies, takeConfigCopy } = require("../src/modules/configCopies");

const MINUTE = 60e3;
const tempDir = (t) => {
    const dir = mkdtempSync(join(tmpdir(), "config-copies-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
};
const texts = (dir) => readdirSync(dir).map((name) => readFileSync(join(dir, name), "utf8"));

test("a save less than 5 minutes after the newest copy updates it; at 5 minutes it adds one", async (t) => {
    const dir = tempDir(t);
    const t0 = Date.now() - 60 * MINUTE;
    await takeConfigCopy(dir, "a", t0);
    await takeConfigCopy(dir, "b", t0 + BURST_MS - 1);
    let copies = await listConfigCopies(dir);
    assert.equal(copies.length, 1, "one copy per burst");
    assert.equal(copies[0].time, t0 + BURST_MS - 1, "the copy moves to the newest save");
    assert.deepEqual(texts(dir), ["b"]);

    await takeConfigCopy(dir, "c", t0 + 2 * BURST_MS - 1);
    copies = await listConfigCopies(dir);
    assert.equal(copies.length, 2, "5 minutes after the newest copy is a new copy");
    assert.deepEqual(texts(dir).sort(), ["b", "c"]);
    assert.ok(!readdirSync(dir).some((name) => name.endsWith(".tmp")));
});

test("the same text adds nothing; a restore's copies are never merged into, nor merged", async (t) => {
    const dir = tempDir(t);
    const t0 = Date.now() - 60 * MINUTE;
    await takeConfigCopy(dir, "a", t0);
    await takeConfigCopy(dir, "a", t0 + 10 * MINUTE);
    assert.equal((await listConfigCopies(dir))[0].time, t0, "a save that changed nothing leaves the copy as it was");

    await takeConfigCopy(dir, "a", t0 + 10 * MINUTE, { kind: "before" });
    await takeConfigCopy(dir, "b", t0 + 11 * MINUTE);
    await takeConfigCopy(dir, "c", t0 + 12 * MINUTE);
    const copies = await listConfigCopies(dir);
    assert.deepEqual(
        copies.map((copy) => copy.label?.kind ?? null),
        [null, "before", null],
        "the save after a restore's copy is its own copy, and the burst after it merges into that"
    );
    assert.deepEqual(texts(dir).sort(), ["a", "a", "c"]);
});

test("copies are kept for 24 hours, then the newest of each day for 30 days; Before 3.0 always", async (t) => {
    const root = useInstall(t);
    const dir = join(root, "config-copies");
    const now = Date.now();
    const at = (daysAgo, hour) => {
        const day = new Date(now);
        day.setDate(day.getDate() - daysAgo);
        day.setHours(hour, 0, 0, 0);
        return day.getTime();
    };
    const made = {};
    const take = async (name, time, label) => (made[name] = await takeConfigCopy(dir, name, time, label));
    await take("40 days", at(40, 12));
    await take("10 days", at(10, 12));
    await take("3 days, restore", at(3, 9), { kind: "before" });
    await take("3 days", at(3, 18));
    await take("2 days, early", at(2, 9));
    await take("2 days, late", at(2, 18));
    await take("2 hours", now - 120 * MINUTE);
    await take("1 hour", now - 60 * MINUTE);
    const kept = (await listConfigCopies(dir)).map((copy) => copy.id);
    assert.deepEqual(
        kept,
        ["1 hour", "2 hours", "2 days, late", "3 days", "3 days, restore", "10 days"].map((name) => made[name])
    );

    // The file an older injector wrote, from long before: listed as Before 3.0, by its time, and never pruned.
    writeFileSync(join(root, "config.custom.backup.js"), "exports.startupCheats = [];");
    utimesSync(join(root, "config.custom.backup.js"), new Date(at(60, 12)), new Date(at(60, 12)));
    await takeConfigCopy(dir, "now", now);
    const { router } = start();
    const { copies } = (await request(router, "GET", "/api/config-copies")).body;
    assert.equal(copies.at(-1).id, "before-3.0");
    assert.deepEqual(copies.at(-1).label, { kind: "before-3.0" });
    assert.ok(readFileSync(join(root, "config.custom.backup.js"), "utf8"));
});

/** An install folder with the real config.js (and `custom` as config.custom.js), as the working directory. */
function useInstall(t, custom) {
    const dir = mkdtempSync(join(tmpdir(), "config-copies-"));
    copyFileSync(new URL("../config.js", import.meta.url), join(dir, "config.js"));
    if (custom !== undefined) writeFileSync(join(dir, "config.custom.js"), custom);
    const previous = process.cwd();
    process.chdir(dir);
    t.after(() => {
        process.chdir(previous);
        rmSync(dir, { recursive: true, force: true });
    });
    return dir;
}

/**
 * Start the injector's config (as a restart would) and the Config copies routes over its live settings; `game` adds to
 * the game bridge (its settings, read by callHelper).
 */
function start(game = {}) {
    const logger = captureLogger();
    const config = loadCommonJs("src/modules/config/configManager.js", { "../utils/logger": logger });
    // require caches files by name; a restart is a new process.
    for (const key of Object.keys(require.cache)) if (/config(.custom)?.js$/.test(key)) delete require.cache[key];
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
        ...game,
    };
    const router = new TinyRouter();
    loadCommonJs("src/modules/server/routes/configCopies.js", {
        "../../config/configManager": config,
        "../../utils/logger": logger,
    }).setupConfigCopyRoutes(router, bridge, live, join(process.cwd(), "config-copies"));
    return { config, router, live, sent, lines: logger.lines };
}

// The copy: a formula, nomore patterns, a text setting and startup cheats unlike the settings now.
const COPY = `exports.startupCheats = ["a", "b"];
exports.cheatConfig = {
    w1: { stampcost: (t) => t / 8 },
    nomore: { items: [/Copper/, /Iron/i] },
    unlock: { islands: "x" },
};`;
// A file 3.0 wrote (its header line), so a save keeps no "Before 3.0" of it.
const NOW = `/*
 * Written by Idleon Injector 3.
 */
exports.startupCheats = ["b", "c"];
exports.cheatConfig = { nomore: { items: [/Copper/] }, unlock: { islands: "y" } };`;

/** An install with NOW as config.custom.js and COPY as a copy from 10 minutes ago; returns the copy's id. */
async function withCopy(t, game) {
    const dir = useInstall(t, NOW);
    const id = await takeConfigCopy(join(dir, "config-copies"), COPY, Date.now() - 10 * MINUTE);
    return { dir, id, ...start(game) };
}
const byPath = (changes) => Object.fromEntries(changes.map((change) => [change.path.join(" › "), change]));

test("a copy compares with the settings now by their written text: formulas, patterns, startup cheats", async (t) => {
    const { id, router } = await withCopy(t);
    const { changes } = (await request(router, "POST", "/api/config-copies/compare", { id })).body;
    const changed = byPath(changes);
    assert.deepEqual(Object.keys(changed).sort(), [
        "cheatConfig › nomore › items",
        "cheatConfig › unlock › islands",
        "cheatConfig › w1 › stampcost",
        "startupCheats › a",
        "startupCheats › c",
    ]);
    assert.equal(changed["cheatConfig › w1 › stampcost"].copy, "(t) => t / 8");
    assert.equal(changed["cheatConfig › w1 › stampcost"].now, "(t) => t / 4");
    assert.equal(changed["cheatConfig › nomore › items"].copy, "[/Copper/, /Iron/i]");
    assert.equal(changed["cheatConfig › nomore › items"].now, "[/Copper/]");
    assert.deepEqual([changed["startupCheats › a"].copy, changed["startupCheats › a"].now], ["On", "Off"]);
    assert.deepEqual([changed["startupCheats › c"].copy, changed["startupCheats › c"].now], ["Off", "On"]);
    assert.ok(changes.every((change) => change.restorable));

    // The same settings, written again, are no difference; nor is a bad id a crash.
    const same = await takeConfigCopy(join(process.cwd(), "config-copies"), NOW, Date.now());
    assert.deepEqual((await request(router, "POST", "/api/config-copies/compare", { id: same })).body.changes, []);
    assert.equal((await request(router, "POST", "/api/config-copies/compare", { id: "../config" })).statusCode, 400);
    assert.equal((await request(router, "POST", "/api/config-copies/compare", { id: "before-3.0" })).statusCode, 404);
});

const restore = (router, id, select) => request(router, "POST", "/api/config-copies/restore", { id, select });
const labels = async () =>
    (await listConfigCopies(join(process.cwd(), "config-copies"))).map((c) => c.label?.kind ?? null);

test("Restore puts one setting back through the save, with a copy before and after", async (t) => {
    const { id, router, live, sent } = await withCopy(t);
    const copyTime = (await listConfigCopies(join(process.cwd(), "config-copies")))[0].time;
    // A quick second press while the first runs: one restore, the second finds nothing left to do.
    const [first, second] = await Promise.all([
        restore(router, id, [["cheatConfig", "unlock", "islands"]]),
        restore(router, id, [["cheatConfig", "unlock", "islands"]]),
    ]);
    assert.deepEqual(first.body.results, [{ path: ["cheatConfig", "unlock", "islands"], ok: true }]);
    assert.equal(second.body.before, null, "the second press had nothing left to restore");
    assert.equal(live.cheatConfig.unlock.islands, "x", "the live settings have it");
    assert.deepEqual(sent.at(-1), { unlock: { islands: "x" } }, "the running game got it");
    assert.match(readFileSync("config.custom.js", "utf8"), /islands: "x"/, "config.custom.js has it");
    assert.equal(live.cheatConfig.w1.stampcost.toString(), "(t) => t / 4", "only that setting");
    assert.deepEqual(await labels(), ["restored", "before", null]);
    const [restored] = await listConfigCopies(join(process.cwd(), "config-copies"));
    assert.deepEqual(restored.label, { kind: "restored", from: copyTime });

    // One startup cheat: on as in the copy, and the others as they are.
    await restore(router, id, [["startupCheats", "a"]]);
    assert.deepEqual([...live.startupCheats].sort(), ["a", "b", "c"]);
});

test("Restore all makes the settings the copy's; restoring Before restore goes back", async (t) => {
    const { id, router, live } = await withCopy(t);
    const answer = (await restore(router, id, "all")).body;
    assert.equal(answer.ok, true);
    assert.equal(answer.results.length, 5);
    assert.equal(live.cheatConfig.w1.stampcost.toString(), "(t) => t / 8");
    assert.deepEqual(live.cheatConfig.nomore.items.map(String), ["/Copper/", "/Iron/i"]);
    assert.ok(live.cheatConfig.nomore.items.every((item) => item instanceof RegExp));
    assert.deepEqual([...live.startupCheats], ["a", "b"]);
    assert.deepEqual((await request(router, "POST", "/api/config-copies/compare", { id })).body.changes, []);
    // After a restart the file gives the same.
    const again = start();
    assert.equal(again.live.cheatConfig.w1.stampcost.toString(), "(t) => t / 8");
    assert.deepEqual([...again.live.startupCheats], ["a", "b"]);

    // Going back: Before restore, restored like any copy.
    const back = (await restore(again.router, answer.before, "all")).body;
    assert.equal(back.ok, true);
    assert.equal(again.live.cheatConfig.unlock.islands, "y");
    assert.equal(again.live.cheatConfig.w1.stampcost.toString(), "(t) => t / 4");
    assert.deepEqual(again.live.cheatConfig.nomore.items.map(String), ["/Copper/"]);
    assert.deepEqual([...again.live.startupCheats], ["b", "c"]);
});

test("a restore whose save fails changes nothing and leaves no copy", async (t) => {
    const { id, router, live } = await withCopy(t);
    const before = readFileSync("config.custom.js", "utf8");
    const copies = readdirSync("config-copies");
    // The save's temporary file can't be written.
    mkdirSync("config.custom.js.tmp");
    const answer = await restore(router, id, "all");
    assert.equal(answer.statusCode, 500);
    assert.equal(readFileSync("config.custom.js", "utf8"), before);
    assert.equal(live.cheatConfig.unlock.islands, "y");
    assert.deepEqual([...live.startupCheats], ["b", "c"]);
    assert.deepEqual(readdirSync("config-copies"), copies, "its copy before is gone again");
    rmSync("config.custom.js.tmp", { recursive: true });
    assert.equal((await restore(router, id, "all")).body.ok, true, "and trying again works");
});

test("a save whose copy can't be kept still saves, and the list says why", async (t) => {
    useInstall(t, NOW);
    const { config, router } = start();
    writeFileSync("config-copies", "a file where the folder goes");
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "z" } } });
    assert.match(readFileSync("config.custom.js", "utf8"), /islands: "z"/);
    const list = (await request(router, "GET", "/api/config-copies")).body;
    assert.deepEqual(list.copies, []);
    assert.match(list.warning, /couldn't be kept/);

    rmSync("config-copies");
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "w" } } });
    const after = (await request(router, "GET", "/api/config-copies")).body;
    assert.equal(after.warning, null, "the next copy kept clears it");
    assert.equal(after.copies.length, 1);
    assert.deepEqual(after.copies[0].since, { paths: [], first: true });
});

test("each copy says which settings changed since the copy before it", async (t) => {
    const { router, config } = await withCopy(t);
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "q" } } });
    const { copies } = (await request(router, "GET", "/api/config-copies")).body;
    assert.equal(copies.length, 2);
    assert.deepEqual(copies[0].since.paths.map((keys) => keys.join(" › ")).sort(), [
        "cheatConfig › nomore › items",
        "cheatConfig › unlock › islands",
        "cheatConfig › w1 › stampcost",
        "startupCheats › a",
        "startupCheats › c",
    ]);
    assert.equal(copies[1].since.first, true);
});

test("Before 3.0 compares and restores like any copy, read as a start reads an old file", async (t) => {
    useInstall(t, NOW);
    // An old file: a family switch in its startup list, which a start reads as its cheats.
    writeFileSync(
        "config.custom.backup.js",
        'exports.startupCheats = ["godlike"];\nexports.cheatConfig = { unlock: { islands: "old" } };'
    );
    const { router, live } = start();
    const { changes } = (await request(router, "POST", "/api/config-copies/compare", { id: "before-3.0" })).body;
    assert.deepEqual(byPath(changes)["cheatConfig › unlock › islands"].copy, '"old"');
    assert.equal(byPath(changes)["startupCheats › godlike reach"].copy, "On");
    assert.ok(!byPath(changes)["startupCheats › godlike"], "the family switch itself is gone");
    const answer = (await restore(router, "before-3.0", [["cheatConfig", "unlock", "islands"]])).body;
    assert.equal(answer.ok, true);
    assert.equal(live.cheatConfig.unlock.islands, "old");
    const [restored] = await listConfigCopies(join(process.cwd(), "config-copies"));
    assert.deepEqual(restored.label, { kind: "restored", from: "before-3.0" });
});

test("a setting the game changed itself counts as now, for the compare and Restore all", async (t) => {
    // In the game's console the player set the islands to the copy's: nothing is left to restore there.
    const game = {
        callHelper: async (name) =>
            name === "readCheatConfig" ? { value: JSON.stringify({ unlock: { islands: "x" } }) } : { error: "no" },
    };
    const { id, router } = await withCopy(t, game);
    const { changes } = (await request(router, "POST", "/api/config-copies/compare", { id })).body;
    assert.equal(byPath(changes)["cheatConfig › unlock › islands"], undefined);
    const all = (await restore(router, id, "all")).body;
    assert.ok(all.ok);
    assert.equal(
        all.results.some((entry) => entry.path.join(" › ") === "cheatConfig › unlock › islands"),
        false
    );
});

test("a copy a save removes while the folder is listed is left out, not an error", async (t) => {
    const dir = tempDir(t);
    const id = await takeConfigCopy(dir, "exports.cheatConfig = {};", Date.now());
    const realFs = require("fs/promises");
    const gone = "2026-01-01T00-00-00-000Z.js"; // listed by the folder read, removed before its stat
    const { listConfigCopies: list } = loadCommonJs("src/modules/configCopies.js", {
        "fs/promises": { ...realFs, readdir: async (folder) => [...(await realFs.readdir(folder)), gone] },
    });
    assert.deepEqual(
        (await list(dir)).map((copy) => copy.id),
        [id]
    );
});

test("a character named constructor that a copy lacks isn't a setting it has", () => {
    const { diffSettings, restoreSave } = require("../src/modules/configCopies");
    const at = (goldenfood) => ({ wide: { wardrobe: { goldenfood } } });
    const defaults = { cheatConfig: at({}), injectorConfig: {} };
    const copy = { cheatConfig: at({ Lumi: 3 }), injectorConfig: {}, startupCheats: [] };
    const now = { cheatConfig: at({ constructor: 7 }), injectorConfig: {}, startupCheats: [] };
    const changed = byPath(diffSettings(copy, now, defaults));
    const constructor = changed["cheatConfig › wide › wardrobe › goldenfood › constructor"];
    assert.deepEqual([constructor.copy, constructor.restorable], [undefined, false]);
    // The copy's own constructor entry still restores, as its number.
    const back = { cheatConfig: at({ constructor: 5 }), injectorConfig: {}, startupCheats: [] };
    const chosen = diffSettings(back, now, defaults);
    assert.deepEqual(restoreSave(chosen, "all", back, now).cheatConfig.wide.wardrobe.goldenfood, { constructor: 5 });
});
