/**
 * History › Settings, the server: each save of config.custom.js leaves a copy (one per burst of saves), kept like
 * save copies, with config.custom.backup.js as "Before 3.0". A change is what differs between a copy and the copy
 * before it; Undo puts the values from before it back through the settings save, and a startup cheat it turns back is
 * turned on or off in the running game too.
 */
import assert from "node:assert/strict";
import {
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    renameSync,
    rmSync,
    utimesSync,
    writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { captureLogger, loadCommonJs, request, until } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);
const TinyRouter = require("../src/modules/server/tinyRouter");
const { BURST_MS, listConfigCopies, takeConfigCopy, diffSettings, undoSave } = require("../src/modules/configCopies");
const { toggleState } = loadCommonJs("src/modules/server/routes/configHistory.js", {
    "../wsServer": { broadcastCheatStates: async () => {} },
});

const MINUTE = 60e3;
const tempDir = (t) => {
    const dir = mkdtempSync(join(tmpdir(), "config-history-"));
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

test("the same text adds nothing; an undo's copy is never merged into, nor merged", async (t) => {
    const dir = tempDir(t);
    const t0 = Date.now() - 60 * MINUTE;
    await takeConfigCopy(dir, "a", t0);
    await takeConfigCopy(dir, "a", t0 + 10 * MINUTE);
    assert.equal((await listConfigCopies(dir))[0].time, t0, "a save that changed nothing leaves the copy as it was");

    await takeConfigCopy(dir, "b", t0 + 10 * MINUTE, { kind: "undo", of: "x" });
    await takeConfigCopy(dir, "c", t0 + 11 * MINUTE);
    await takeConfigCopy(dir, "d", t0 + 12 * MINUTE);
    const copies = await listConfigCopies(dir);
    assert.deepEqual(
        copies.map((copy) => copy.label?.kind ?? null),
        [null, "undo", null],
        "the save after an undo is its own copy, and the burst after it merges into that"
    );
    assert.deepEqual(copies[1].label, { kind: "undo", of: "x" });
    assert.deepEqual(texts(dir).sort(), ["a", "b", "d"]);
});

test("the file before a save that no copy has is kept first, so the first change has a before", async (t) => {
    const dir = tempDir(t);
    const t0 = Date.now() - 60 * MINUTE;
    await takeConfigCopy(dir, "first", t0, null, "by hand");
    let copies = await listConfigCopies(dir);
    assert.deepEqual(
        copies.map((copy) => copy.label?.kind ?? null),
        [null, "start"]
    );
    assert.equal(copies[1].time, t0 - 1);
    // The file is the newest copy's: nothing more is kept.
    await takeConfigCopy(dir, "second", t0 + 10 * MINUTE, null, "first");
    copies = await listConfigCopies(dir);
    assert.equal(copies.length, 3);
    // Edited by hand since: kept before the save, which a burst never merges into.
    await takeConfigCopy(dir, "third", t0 + 11 * MINUTE, null, "edited");
    assert.deepEqual(texts(dir).sort(), ["by hand", "edited", "first", "second", "third"]);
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
    await take("3 days, undo", at(3, 9), { kind: "undo", of: "x" });
    await take("3 days", at(3, 18));
    await take("2 days, early", at(2, 9));
    await take("2 days, late", at(2, 18));
    await take("2 hours", now - 120 * MINUTE);
    await take("1 hour", now - 60 * MINUTE);
    const kept = (await listConfigCopies(dir)).map((copy) => copy.id);
    assert.deepEqual(
        kept,
        ["1 hour", "2 hours", "2 days, late", "3 days", "3 days, undo", "10 days"].map((name) => made[name])
    );

    // The file an older injector wrote, from long before: the last line, even when it holds the settings now.
    writeFileSync(join(root, "config.custom.backup.js"), "exports.startupCheats = [];");
    utimesSync(join(root, "config.custom.backup.js"), new Date(at(60, 12)), new Date(at(60, 12)));
    rmSync(dir, { recursive: true });
    const { router } = start();
    const { lines } = (await request(router, "GET", "/api/config-history")).body;
    assert.deepEqual(
        lines.map((line) => [line.id, line.entries.length]),
        [["before-3.0", 0]]
    );
    assert.ok(readFileSync(join(root, "config.custom.backup.js"), "utf8"));
});

test("a first start's own file, kept by mistake up to 3.0.7, isn't listed as the settings from before 3.0", async (t) => {
    useInstall(t, NOW);
    const file = "config.custom.backup.js";
    const setup = "/**\n * Custom Configuration Overrides\n * Generated by Setup Wizard on Wed Dec 16 2026\n */\n";
    const ids = async () => (await history(start().router)).map((line) => line.id);
    writeFileSync(
        file,
        `${setup}// Written like the WebUI writes it (a comma after every line), so a line added at the end doesn't break the file.\nexports.injectorConfig = {\n    target: "steam",\n};\n`
    );
    assert.deepEqual(await ids(), []);
    // 2.x's first start had the same heading without that line.
    writeFileSync(file, `${setup}exports.injectorConfig = {\n    "target": "steam"\n};\n`);
    assert.deepEqual(await ids(), ["before-3.0"]);
    // An older file with that line somewhere else, copied by hand.
    writeFileSync(
        file,
        "exports.startupCheats = [];\n// Written like the WebUI writes it (a comma after every line)\n"
    );
    assert.deepEqual(await ids(), ["before-3.0"]);
});

/** An install folder with the real config.js (and `custom` as config.custom.js), as the working directory. */
function useInstall(t, custom) {
    const dir = mkdtempSync(join(tmpdir(), "config-history-"));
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
 * Start the injector's config (as a restart would) and the Config history routes over its live settings, with a game
 * whose cheats are `states` (each run sets one, as /api/toggle's `on` does); `game` adds to the game bridge.
 */
function start(game = {}, states = { w1: { companion: false } }) {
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
    const ran = [];
    const broadcasts = [];
    const bridge = {
        isAttached: async () => true,
        updateConfig: async (cheatConfig) => (sent.push(cheatConfig), { value: "ok" }),
        callHelper: async (name) => (name === "cheatStateList" ? { value: states } : { error: { text: "no" } }),
        executeCheat: async (action, on) => {
            ran.push([action, on]);
            const [world, name] = action.split(" ");
            if (states[world]) states[world][name] = on; // a drop rule ("nomore Copper") has no state
            return { value: { ok: true, message: `${action} ${on ? "on" : "off"}` } };
        },
        ...game,
    };
    const router = new TinyRouter();
    loadCommonJs("src/modules/server/routes/configHistory.js", {
        "../../config/configManager": config,
        "../../utils/logger": logger,
        "../wsServer": { broadcastCheatStates: async () => broadcasts.push(Date.now()) },
    }).setupConfigHistoryRoutes(router, bridge, live, join(process.cwd(), "config-copies"));
    return { config, router, live, sent, ran, states, broadcasts, bridge, lines: logger.lines };
}

// A file 3.0 wrote (its header line): startup cheats, a text setting and the Pets page's companions at their default.
const NOW = `/*
 * Written by Idleon Injector 3.
 */
exports.startupCheats = ["b"];
exports.cheatConfig = { unlock: { islands: "y" } };`;

/** Every copy kept so far moves `minutes` back, so the next save is a change of its own. */
const age = (minutes = 10) => {
    for (const name of readdirSync("config-copies")) {
        const [, stamp, rest] = name.match(/^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)(.*)$/);
        const time = Date.parse(stamp.replace(/^(.{13})-(..)-(..)-(...Z)$/, "$1:$2:$3.$4")) - minutes * MINUTE;
        renameSync(
            join("config-copies", name),
            join("config-copies", new Date(time).toISOString().replace(/[:.]/g, "-") + rest)
        );
    }
};
const history = async (router) => (await request(router, "GET", "/api/config-history")).body.lines;
const undo = (router, id, paths) => request(router, "POST", "/api/config-history/undo", { id, paths });
const byPath = (entries) => Object.fromEntries(entries.map((entry) => [entry.path.join(" › "), entry]));
const PETS = "cheatConfig › w1 › companion › companions";
const PETS_CHEAT = "startupCheats › w1 companion";
const ALL_PETS_PLUS = "0:1,1:1,2:1,3:1,4:1,5:1,6:1,7:1,8:1,9:1";

/** The Pets page turning every pet to Pets+: its companions and its startup cheat saved, then the cheat run. */
async function petsPlusOn({ config, live, bridge }) {
    await config.saveConfiguration(
        {
            cheatConfig: { w1: { companion: { companions: ALL_PETS_PLUS } } },
            startupCheats: [...live.startupCheats, "w1 companion"],
        },
        bridge
    );
    await bridge.executeCheat("w1 companion", true);
}

test("Pets+ on, then Undo: the companions are back to none listed, the startup cheat and the running cheat off", async (t) => {
    useInstall(t, NOW);
    const game = start();
    const { router, live, states, ran, broadcasts } = game;
    await petsPlusOn(game);
    assert.equal(states.w1.companion, true);

    const [line] = await history(router);
    const entries = byPath(line.entries);
    assert.deepEqual(Object.keys(entries).sort(), [PETS, PETS_CHEAT]);
    assert.deepEqual([entries[PETS].before, entries[PETS].after], ["", ALL_PETS_PLUS]);
    assert.deepEqual([entries[PETS_CHEAT].before, entries[PETS_CHEAT].after], [false, true]);

    const answer = (await undo(router, line.id)).body;
    assert.deepEqual(answer, { ok: true, undone: 2, gameKeptOld: false, cheatsKept: [] });
    assert.equal(live.cheatConfig.w1.companion.companions, "", "the companions as they were");
    assert.ok(!live.startupCheats.includes("w1 companion"), "the startup cheat off");
    assert.equal(states.w1.companion, false, "the running cheat off");
    assert.deepEqual(ran.at(-1), ["w1 companion", false]);
    assert.equal(broadcasts.length, 1, "the menu's switches hear of it");
    assert.doesNotMatch(readFileSync("config.custom.js", "utf8"), /w1 companion|0:1/);

    // The undo is a change of its own, and the line it undid says when.
    const [undoLine, undone] = await history(router);
    assert.deepEqual(undoLine.label, { kind: "undo", of: line.id });
    assert.equal(undone.id, line.id);
    assert.ok(undone.entries.every((entry) => entry.undoneAt === undoLine.time));
    assert.deepEqual((await undo(router, line.id)).body, { ok: false, error: "Nothing left to undo" });
});

test("an automation turned on with all its things is one line, and one Undo turns all of it off again", async (t) => {
    useInstall(t, NOW);
    const game = start({}, { automation: { vault: false } });
    const { config, router, live, states, bridge } = game;
    // As automation.js saves them: the start and the switch, then its things.
    await bridge.executeCheat("automation vault", true);
    await config.saveConfiguration({ startupCheats: [...live.startupCheats, "automation vault"] }, bridge);
    const vault = ["0", "1", "2"].map((id) => ({ id, on: true }));
    await config.saveConfiguration({ cheatConfig: { automation: { vault } } }, bridge);

    const [line] = await history(router);
    assert.deepEqual(Object.keys(byPath(line.entries)).sort(), [
        "cheatConfig › automation › vault",
        "startupCheats › automation vault",
    ]);
    assert.equal((await undo(router, line.id)).body.ok, true);
    assert.deepEqual(live.startupCheats, ["b"]);
    assert.deepEqual(live.cheatConfig.automation.vault, []);
    assert.equal(states.automation.vault, false);
});

test("undo of an undo puts the change back, and the change can be undone again", async (t) => {
    useInstall(t, NOW);
    const game = start();
    const { router, live, states } = game;
    await petsPlusOn(game);
    const [line] = await history(router);
    await undo(router, line.id);
    const [undoLine] = await history(router);

    assert.equal((await undo(router, undoLine.id)).body.ok, true);
    assert.equal(live.cheatConfig.w1.companion.companions, ALL_PETS_PLUS);
    assert.ok(live.startupCheats.includes("w1 companion"));
    assert.equal(states.w1.companion, true, "the running cheat on again");

    const lines = await history(router);
    assert.deepEqual(
        lines.map((entry) => entry.label?.of ?? entry.id),
        [undoLine.id, line.id, line.id]
    );
    assert.ok(
        lines[1].entries.every((entry) => entry.undoneAt),
        "the first undo is undone"
    );
    assert.ok(
        lines[2].entries.every((entry) => entry.undoneAt === null),
        "so the change is no longer undone"
    );
    assert.equal((await undo(router, line.id)).body.ok, true);
    assert.equal(states.w1.companion, false);
});

test("Undo of one setting, then Undo all for the rest; two presses at once undo once", async (t) => {
    useInstall(t, NOW);
    const { router, config, live } = start();
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "z" }, w1: { stampcost: (n) => n / 8 } } });
    const [line] = await history(router);
    assert.equal(line.entries.length, 2);
    assert.deepEqual(byPath(line.entries)["cheatConfig › w1 › stampcost"].after, { code: "(n) => n / 8" });

    assert.equal((await undo(router, line.id, [["cheatConfig", "unlock", "islands"]])).body.ok, true);
    assert.equal(live.cheatConfig.unlock.islands, "y");
    assert.equal(String(live.cheatConfig.w1.stampcost), "(n) => n / 8", "the other setting stays");
    assert.deepEqual((await undo(router, line.id, [["cheatConfig", "unlock", "islands"]])).body, {
        ok: false,
        error: "Already undone",
    });

    const [first, second] = await Promise.all([undo(router, line.id), undo(router, line.id)]);
    assert.deepEqual([first.body.ok, first.body.undone], [true, 1], "Undo all: only what's left");
    assert.deepEqual(second.body, { ok: false, error: "Nothing left to undo" });
    assert.equal(String(live.cheatConfig.w1.stampcost), "(t) => t / 4");
});

test("a setting changed again later isn't undone: nothing saves, and the answer says its value now", async (t) => {
    useInstall(t, NOW);
    const { router, config, live } = start();
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "a" } }, startupCheats: ["b", "c"] });
    age();
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "b" } } });
    const [later, line] = await history(router);
    assert.equal(later.entries.length, 1);
    const copies = readdirSync("config-copies");

    const answer = (await undo(router, line.id)).body;
    assert.deepEqual(answer, {
        ok: false,
        error: "Changed since",
        of: 2,
        changed: [{ path: ["cheatConfig", "unlock", "islands"], now: "b" }],
    });
    assert.equal(live.cheatConfig.unlock.islands, "b");
    assert.deepEqual([...live.startupCheats], ["b", "c"], "Undo all refuses whole, like History › Game");
    assert.deepEqual(readdirSync("config-copies"), copies);
    // The one that didn't change since still undoes on its own.
    assert.equal((await undo(router, line.id, [["startupCheats", "c"]])).body.ok, true);
    assert.deepEqual([...live.startupCheats], ["b"]);
});

test("a setting the game changed itself counts as now: its undo says changed since", async (t) => {
    useInstall(t, NOW);
    let game = {};
    const started = start({ callHelper: (...args) => game.callHelper(...args) });
    game = { callHelper: async () => ({ error: { text: "no" } }) };
    await started.config.saveConfiguration({ cheatConfig: { unlock: { islands: "a" } } });
    const [line] = await history(started.router);
    // In the game's console the player set the islands again.
    game = {
        callHelper: async (name) =>
            name === "readCheatConfig" ? { value: JSON.stringify({ unlock: { islands: "q" } }) } : { error: "no" },
    };
    const answer = (await undo(started.router, line.id)).body;
    assert.equal(answer.error, "Changed since");
    assert.equal(answer.changed[0].now, "q");
});

test("an undo whose save fails changes nothing: the file, the settings, the running cheat and the copies", async (t) => {
    useInstall(t, NOW);
    const game = start();
    await petsPlusOn(game);
    const [line] = await history(game.router);
    const before = readFileSync("config.custom.js", "utf8");
    const copies = readdirSync("config-copies");
    const runs = game.ran.length;
    mkdirSync("config.custom.js.tmp"); // the save's temporary file can't be written
    assert.equal((await undo(game.router, line.id)).statusCode, 500);
    assert.equal(readFileSync("config.custom.js", "utf8"), before);
    assert.equal(game.live.cheatConfig.w1.companion.companions, ALL_PETS_PLUS);
    assert.equal(game.states.w1.companion, true);
    assert.equal(game.ran.length, runs);
    assert.deepEqual(readdirSync("config-copies"), copies);
    rmSync("config.custom.js.tmp", { recursive: true });
    assert.equal((await undo(game.router, line.id)).body.ok, true, "and trying again works");
});

test("a running cheat the game won't turn back is named; no game running is no cheat to follow", async (t) => {
    useInstall(t, NOW);
    const game = start();
    await petsPlusOn(game);
    const [line] = await history(game.router);
    game.bridge.executeCheat = async () => ({ value: { ok: false, message: "no" } });
    const answer = (await undo(game.router, line.id)).body;
    assert.deepEqual([answer.ok, answer.cheatsKept], [true, ["w1 companion"]]);

    const [undoLine] = await history(game.router);
    game.bridge.isAttached = async () => false;
    assert.deepEqual((await undo(game.router, undoLine.id)).body.cheatsKept, []);
});

test("Before 3.0 puts back the old file's settings, read as a start reads it, and the line stays", async (t) => {
    useInstall(t, NOW);
    // An old file: a family switch in its startup list, which a start reads as its cheats.
    writeFileSync(
        "config.custom.backup.js",
        'exports.startupCheats = ["godlike"];\nexports.cheatConfig = { unlock: { islands: "old" } };'
    );
    const { router, live } = start();
    let [before3] = await history(router);
    assert.equal(before3.id, "before-3.0");
    const entries = byPath(before3.entries);
    assert.deepEqual(
        [entries["cheatConfig › unlock › islands"].before, entries["cheatConfig › unlock › islands"].after],
        ["old", "y"]
    );
    assert.equal(entries["startupCheats › godlike reach"].before, true);
    assert.ok(!entries["startupCheats › godlike"], "the family switch itself is gone");

    assert.equal((await undo(router, "before-3.0")).body.ok, true);
    assert.equal(live.cheatConfig.unlock.islands, "old");
    assert.ok(live.startupCheats.includes("godlike reach"));
    assert.ok(!live.startupCheats.includes("b"));
    const lines = await history(router);
    assert.deepEqual(lines[0].label, { kind: "undo", of: "before-3.0" });
    [before3] = lines.slice(-1);
    assert.deepEqual([before3.id, before3.entries], ["before-3.0", []], "now the same as the file: still listed");
    assert.ok(readFileSync("config.custom.backup.js", "utf8"), "the file is kept");
});

test("a save whose copy can't be kept still saves, and the list says why", async (t) => {
    useInstall(t, NOW);
    const { config, router } = start();
    writeFileSync("config-copies", "a file where the folder goes");
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "z" } } });
    assert.match(readFileSync("config.custom.js", "utf8"), /islands: "z"/);
    assert.equal((await request(router, "GET", "/api/config-history")).statusCode, 500, "the folder can't be read");

    rmSync("config-copies");
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "w" } } });
    const after = (await request(router, "GET", "/api/config-history")).body;
    assert.equal(after.warning, null, "the next copy kept clears it");
    assert.deepEqual(
        after.lines.map((line) => byPath(line.entries)["cheatConfig › unlock › islands"].after),
        ["w"],
        "the file before it is kept first: the change has its before"
    );
});

test("bad input is refused; a change no longer kept says so", async (t) => {
    useInstall(t, NOW);
    const { router } = start();
    assert.equal((await request(router, "POST", "/api/config-history/undo", { id: 3 })).statusCode, 400);
    assert.equal((await undo(router, "x", "all")).statusCode, 400);
    assert.deepEqual((await undo(router, "2020-01-01T00-00-00-000Z")).body, {
        ok: false,
        error: "No longer in History",
    });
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

test("a character named constructor a copy lacks has no before, so it can't be undone; one it has undoes", async (t) => {
    useInstall(t, NOW);
    const at = (goldenfood) => ({ wide: { wardrobe: { goldenfood } } });
    const defaults = { cheatConfig: at({}), injectorConfig: {} };
    const was = { cheatConfig: at({ Lumi: 3 }), injectorConfig: {}, startupCheats: [] };
    const now = { cheatConfig: at({ constructor: 7, Lumi: 3 }), injectorConfig: {}, startupCheats: [] };
    const [added] = diffSettings(was, now, defaults);
    assert.deepEqual(added, {
        path: ["cheatConfig", "wide", "wardrobe", "goldenfood", "constructor"],
        before: undefined,
        after: 7,
    });
    const back = { cheatConfig: at({ constructor: 5 }), injectorConfig: {}, startupCheats: [] };
    const save = undoSave(diffSettings(back, now, defaults), []);
    assert.deepEqual(save.cheatConfig.wide.wardrobe.goldenfood, { constructor: 5, Lumi: undefined });

    // Through the route: a page-added entry stays ("Kept"), Undo all skips it.
    const { router, config } = start();
    await config.saveConfiguration({ cheatConfig: { wide: { wardrobe: { goldenfood: { Lumi: 4 } } } } });
    const [line] = await history(router);
    assert.equal(line.entries[0].before, undefined);
    assert.deepEqual((await undo(router, line.id)).body, { ok: false, error: "Nothing left to undo" });
    assert.deepEqual((await undo(router, line.id, [line.entries[0].path])).body, {
        ok: false,
        error: "Added by a page, so it can't be taken away",
    });
});

test("a toggle cheat's running state: one word is its family's switch, two words its own", () => {
    const states = { godlikes: true, w1: { companion: false, list: "x" }, unlock: { islands: true } };
    assert.equal(toggleState(states, "godlike"), true);
    assert.equal(toggleState(states, "w1 companion"), false);
    assert.equal(toggleState(states, "w1 list"), undefined, "not a switch");
    assert.equal(toggleState(states, "w9 nothing"), undefined);
    assert.equal(toggleState(states, "a b c"), undefined);
});

test("the copy an undo followed is kept while the undo is, so the undo names only what it put back", async (t) => {
    const dir = tempDir(t);
    const now = Date.now();
    const daysAgo = (days, hour) => {
        const day = new Date(now);
        day.setDate(day.getDate() - days);
        day.setHours(hour, 0, 0, 0);
        return day.getTime();
    };
    await takeConfigCopy(dir, "A0 B0", daysAgo(3, 10));
    const change = await takeConfigCopy(dir, "A1 B1", daysAgo(3, 11));
    const later = await takeConfigCopy(dir, "A1 B2", daysAgo(2, 9)); // the undo's own before
    const undone = await takeConfigCopy(dir, "A0 B2", daysAgo(2, 10), { kind: "undo", of: change });
    await takeConfigCopy(dir, "A0 B3", now);
    const kept = (await listConfigCopies(dir)).map((copy) => copy.id);
    assert.ok(kept.includes(undone));
    assert.ok(kept.includes(later), "the copy before the undo stays, though not its day's newest");
});

test("an undo of a startup drop rule turns the rule off in the game, and the file doesn't keep it", async (t) => {
    useInstall(t, NOW);
    const game = start();
    const { router, config, live, ran } = game;
    await config.saveConfiguration({ startupCheats: ["b", "nomore Copper"] });
    // The game ran it at start: a read of the game's settings brings its rule into the live ones.
    live.cheatConfig.nomore = { items: [/^Copper$/, /Iron/] };
    const [line] = await history(router);
    assert.deepEqual(
        line.entries.map((entry) => entry.path),
        [["startupCheats", "nomore Copper"]]
    );

    const answer = (await undo(router, line.id)).body;
    assert.deepEqual([answer.ok, answer.cheatsKept], [true, []]);
    assert.deepEqual(ran.at(-1), ["nomore Copper", false], "the running rule set off");
    assert.deepEqual(live.cheatConfig.nomore.items.map(String), ["/Iron/"]);
    assert.doesNotMatch(readFileSync("config.custom.js", "utf8"), /Copper/);
});

test("History read before a prune: an undo of a line whose older copy changed since is refused", async (t) => {
    useInstall(t, NOW);
    const { router, config, live } = start();
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "a" } } });
    const [line] = await history(router);
    assert.equal(typeof line.from, "string");
    const copies = readdirSync("config-copies");
    const refused = (
        await request(router, "POST", "/api/config-history/undo", { id: line.id, from: "2020-01-01T00-00-00-000Z" })
    ).body;
    assert.deepEqual(refused, { ok: false, error: "History changed. Open it again." });
    assert.equal(live.cheatConfig.unlock.islands, "a");
    assert.deepEqual(readdirSync("config-copies"), copies, "nothing saved");
    const answer = (await request(router, "POST", "/api/config-history/undo", { id: line.id, from: line.from })).body;
    assert.equal(answer.ok, true);
    assert.equal(live.cheatConfig.unlock.islands, "y");
});

test("a save that lands while an undo waits for the game is checked in the undo's own turn: changed since", async (t) => {
    useInstall(t, NOW);
    let release;
    let reading = false;
    const gate = new Promise((resolve) => (release = resolve));
    const { router, config, live } = start({
        // The undo's read of the game's settings waits, as a busy game's does.
        callHelper: async (name) => {
            if (name !== "readCheatConfig") return { error: { text: "no" } };
            reading = true;
            await gate;
            return { error: { text: "no" } };
        },
    });
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "a" } } });
    reading = false;
    age();
    const [line] = await history(router);
    const undoing = undo(router, line.id);
    await until(() => reading, "the undo to read the game");
    // Another page's save, after the undo's read and before its write.
    const saving = config.saveConfiguration({ cheatConfig: { unlock: { islands: "b" } } });
    release();
    const [answer] = await Promise.all([undoing, saving]);
    assert.equal(answer.body.error, "Changed since");
    assert.equal(live.cheatConfig.unlock.islands, "b", "the later save stays");
});

test("an undo request whose body never comes doesn't hold up the undos after it", { timeout: 10000 }, async (t) => {
    useInstall(t, NOW);
    const { router, config, live } = start();
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "a" } } });
    const [line] = await history(router);
    // Its page closed while it waited: the body never arrives.
    const gone = { json: () => new Promise(() => {}) };
    void router.routes.POST.get("/api/config-history/undo")(gone, { json() {}, status: () => ({ json() {} }) });
    const answer = await undo(router, line.id);
    assert.equal(answer.body.ok, true);
    assert.equal(live.cheatConfig.unlock.islands, "y");
});
