/**
 * The config writer (issue #20): config.custom.js written from the WebUI loads back as saved, on top of
 * the generated config.js, and the file is never lost or left half-written.
 */
import assert from "node:assert/strict";
import {
    existsSync,
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import vm from "node:vm";
import { captureLogger, loadCommonJs, request } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);
const TinyRouter = require("../src/modules/server/tinyRouter");
const { objToString } = require("../src/modules/utils/helpers");

/** A temporary install folder with the real generated config.js, as the working directory. */
function useInstall(t, custom) {
    const dir = mkdtempSync(join(tmpdir(), "config-writer-"));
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

/** Start the injector's config, as a restart would: a fresh module that reads the files again. */
function start() {
    const logger = captureLogger();
    const config = loadCommonJs("src/modules/config/configManager.js", { "../utils/logger": logger });
    // require caches files by name; a restart is a new process.
    for (const key of Object.keys(require.cache)) if (/config(\.custom)?\.js$/.test(key)) delete require.cache[key];
    config.loadConfiguration();
    return { config, lines: logger.lines };
}

test("the writer writes every kind of value as JavaScript that reads back the same", () => {
    const value = {
        text: 'say "hi" \\ C:\\Games\n',
        empty: "",
        none: null,
        big: 1e21,
        inf: Infinity,
        list: [1, "a", null, { deep: true }],
        patterns: [/Copper/, /a\/b/gi],
        nested: { inner: { "with space": 1, 2: "two" } },
        emptyObject: {},
        emptyList: [],
    };
    const read = vm.runInNewContext(`(${objToString(value)})`);
    assert.deepEqual(JSON.parse(JSON.stringify(read)), JSON.parse(JSON.stringify(value)));
    assert.equal(read.inf, Infinity);
    assert.deepEqual(Array.from(read.patterns, String), ["/Copper/", "/a\\/b/gi"]);
    assert.equal(objToString({ fn: (t) => t * 2 }).includes("fn: (t) => t * 2,"), true);
});

test("a WebUI save loads back after a restart, on top of the generated config.js", async (t) => {
    const dir = useInstall(t);
    const { config } = start();
    const router = new TinyRouter();
    // The route, using this run's config module.
    loadCommonJs("src/modules/server/routes/config.js", { "../../config/configManager": config }).setupConfigRoutes(
        router,
        // A game where `nomore Copper` ran: its patterns come back when the WebUI reads the config.
        {
            callHelper: async () => ({ value: JSON.stringify({ nomore: { items: ["/Copper/"] } }) }),
            isAttached: async () => true,
            updateConfig: async () => ({ value: "Config updated in game." }),
        },
        {
            cheatConfig: config.getCheatConfig(),
            defaultConfig: config.getDefaultConfig(),
            startupCheats: config.getStartupCheats(),
            injectorConfig: config.getInjectorConfig(),
        }
    );
    // As the WebUI does: read the config, change some settings, post it all back.
    const { body } = await request(router, "GET", "/api/config");
    assert.deepEqual(body.cheatConfig.nomore, { items: ["/Copper/"] });
    body.cheatConfig.godlike.respawn = "(t) => 2";
    body.cheatConfig.w1.companion.companions = 'a "b" \\c';
    body.cheatConfig.nomore.items.push("/Iron.*/i"); // typed into the Config view's list
    body.injectorConfig.browserPath = "C:\\Program Files\\Chrome\\chrome.exe";
    delete body.defaultConfig;
    const saved = await request(router, "POST", "/api/config/save", body);
    assert.equal(saved.statusCode, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.message, "Configuration successfully saved to config.custom.js");
    const firstFile = readFileSync(join(dir, "config.custom.js"), "utf8");

    const restarted = start().config;
    const cheatConfig = restarted.getCheatConfig();
    assert.equal(cheatConfig.godlike.respawn(5), 2);
    assert.equal(cheatConfig.w1.companion.companions, 'a "b" \\c');
    assert.deepEqual(cheatConfig.nomore.items.map(String), ["/Copper/", "/Iron.*/i"]);
    assert.equal(restarted.getInjectorConfig().browserPath, "C:\\Program Files\\Chrome\\chrome.exe");
    // Settings left alone still come from config.js.
    assert.equal(cheatConfig.unlock.islands, "abcde_");
    assert.equal(typeof cheatConfig.w1.anvil.productionspeed, "function");
    assert.equal(restarted.getInjectorConfig().injreg, "\\w+\\.ApplicationMain\\s*?=");

    // Saving again changes nothing: no setting gains or loses a backslash on each save.
    await restarted.saveConfiguration({});
    assert.equal(readFileSync(join(dir, "config.custom.js"), "utf8"), firstFile);
    assert.deepEqual(
        readdirSync(dir).sort(),
        ["config-copies", "config.custom.js", "config.js"],
        "no temporary file is left (the folder keeps the config copies)"
    );
});

// A page saves only its part, to the file first: a key the injector hasn't seen yet in a map the page fills (a
// setting whose default is {}) is kept; a key no setting has is still left out.
test("a part save keeps a new key of a map a page fills, and still drops settings the injector doesn't have", async (t) => {
    useInstall(t);
    const { config } = start();
    await config.saveConfiguration({
        // A key every object inherits (constructor) is kept too.
        cheatConfig: { wide: { wardrobe: { goldenfood: { New_Char: 5, constructor: 7 } } }, nosuch: { setting: 1 } },
    });
    const cheatConfig = start().config.getCheatConfig();
    assert.deepEqual({ ...cheatConfig.wide.wardrobe.goldenfood }, { New_Char: 5, constructor: 7 });
    assert.equal(cheatConfig.nosuch, undefined);
});

test("a broken config.custom.js is named in the log and kept when the WebUI saves", async (t) => {
    const broken = "exports.cheatConfig = {\n    godlike: { respawn: (t) => 0,, },\n};\n";
    const dir = useInstall(t, broken);
    const { config, lines } = start();
    assert.deepEqual(
        lines.filter((line) => line.startsWith("error")),
        [
            `error: ${join(process.cwd(), "config.custom.js")} has an error on line 2: Unexpected token ','. Your settings in it are not ` +
                "loaded, so the injector is using the default settings. Fix the file and restart the injector. If you " +
                "save settings in the WebUI first, your file is kept as config.custom.broken-<date and time>.js and a " +
                "new config.custom.js is started.",
        ]
    );

    const { brokenFileKeptAs } = await config.saveConfiguration({ cheatConfig: { unlock: { islands: "a" } } });
    assert.match(brokenFileKeptAs, /^config\.custom\.broken-[\dT-]+Z\.js$/);
    assert.equal(readFileSync(join(dir, brokenFileKeptAs), "utf8"), broken);
    assert.equal(start().config.getCheatConfig().unlock.islands, "a", "the new file loads");

    // The new file is good, so the next save just writes it.
    assert.equal((await config.saveConfiguration({})).brokenFileKeptAs, undefined);
    assert.equal(readdirSync(dir).filter((file) => file.includes("broken")).length, 1);
});

test("the first save keeps the file from before as config.custom.backup.js, and later saves leave that copy", async (t) => {
    const before = 'exports.startupCheats = ["godlike"];\nexports.cheatConfig = { unlock: { islands: "x" } };\n';
    const dir = useInstall(t, before);
    const { config } = start();
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "y" } } });
    assert.equal(readFileSync(join(dir, "config.custom.backup.js"), "utf8"), before);
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "z" } } });
    assert.equal(readFileSync(join(dir, "config.custom.backup.js"), "utf8"), before, "only the first save copies");
    assert.equal(start().config.getCheatConfig().unlock.islands, "z");
    // A later start, with a copy there, keeps that copy.
    await start().config.saveConfiguration({ cheatConfig: { unlock: { islands: "w" } } });
    assert.equal(readFileSync(join(dir, "config.custom.backup.js"), "utf8"), before);
});

test("a new folder's own first config isn't kept as one from before 3.0", async (t) => {
    const dir = useInstall(t);
    const answer = (value) =>
        class {
            run = async () => value;
        };
    await loadCommonJs("src/modules/config/setupWizard.js", {
        enquirer: { Select: answer("steam"), Toggle: answer(true), Confirm: answer(true) },
        "../utils/logger": captureLogger(),
    }).runSetupWizard(join(dir, "config.custom.js"));
    const { config } = start();
    assert.equal(config.getInjectorConfig().target, "steam", "the first start's answer");
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "y" } } });
    assert.deepEqual(readdirSync(dir).sort(), ["config-copies", "config.custom.js", "config.js"]);
});

test("a copy another injector in this folder kept first isn't replaced", async (t) => {
    const before = 'exports.cheatConfig = { unlock: { islands: "x" } };';
    const dir = useInstall(t, before);
    const { config } = start();
    writeFileSync(join(dir, "config.custom.backup.js"), "the other injector's copy");
    await config.saveConfiguration({ cheatConfig: { unlock: { islands: "y" } } });
    assert.equal(readFileSync(join(dir, "config.custom.backup.js"), "utf8"), "the other injector's copy");
    assert.equal(start().config.getCheatConfig().unlock.islands, "y", "the save still went through");
});

test("a config.custom.js that can't be read starts on the defaults, as a broken one does", (t) => {
    const dir = useInstall(t);
    mkdirSync(join(dir, "config.custom.js")); // there, but not a file that reads
    const { config, lines } = start();
    assert.equal(config.getCheatConfig().unlock.islands, "abcde_");
    assert.match(
        lines.find((line) => line.startsWith("error")),
        /^error: .*config\.custom\.js has an error/
    );
});

test("a save that can't be written leaves the old file and the loaded settings as they were", async (t) => {
    const custom = 'exports.cheatConfig = { unlock: { islands: "x" } };';
    const dir = useInstall(t, custom);
    const { config } = start();
    mkdirSync(join(dir, "config.custom.js.tmp")); // the temporary file can't be created
    await assert.rejects(config.saveConfiguration({ cheatConfig: { unlock: { islands: "y" } } }));
    assert.equal(readFileSync(join(dir, "config.custom.js"), "utf8"), custom);
    assert.equal(config.getCheatConfig().unlock.islands, "x");
});

test("a missing config.custom.js is reported as missing, and reading a closed game changes nothing", async (t) => {
    useInstall(t);
    const { config, lines } = start();
    assert.ok(lines.includes(`info: No ${join(process.cwd(), "config.custom.js")} found - using defaults`));
    const before = JSON.stringify(config.getCheatConfig());
    await config.pullGameConfig(
        {
            callHelper: async () => {
                throw new Error("Game closed");
            },
        },
        config.getCheatConfig()
    );
    await config.pullGameConfig(
        { callHelper: async () => ({ error: { text: "not defined" } }) },
        config.getCheatConfig()
    );
    assert.equal(JSON.stringify(config.getCheatConfig()), before);
});

test("a save that leaves out the startup cheats keeps them, loaded and in the file", async (t) => {
    useInstall(t, 'exports.startupCheats = ["godlike reach", "automation shops"];');
    const { config } = start();
    const startup = ["godlike reach", "automation shops"];
    assert.deepEqual(config.getStartupCheats(), startup);
    // As an automation tab does: it saves only its picks.
    await config.saveConfiguration({ cheatConfig: {} });
    assert.deepEqual(config.getStartupCheats(), startup, "the loaded list keeps them");
    await config.saveConfiguration({ cheatConfig: {} });
    assert.deepEqual(start().config.getStartupCheats(), startup, "and so does the file after a second save");
});

test("two saves at once write the file one after the other, so it still loads", async (t) => {
    useInstall(t);
    // Every file step the saves take, in the order they take them.
    const steps = [];
    const realFs = require("fs");
    const logged =
        (name) =>
        async (path, ...rest) => {
            steps.push(`${name} ${basename(path)}`);
            return realFs.promises[name](path, ...rest);
        };
    const fs = {
        ...realFs,
        promises: { ...realFs.promises, writeFile: logged("writeFile"), rename: logged("rename") },
    };
    const config = loadCommonJs("src/modules/config/configManager.js", { "../utils/logger": captureLogger(), fs });
    for (const key of Object.keys(require.cache)) if (/config(\.custom)?\.js$/.test(key)) delete require.cache[key];
    config.loadConfiguration();

    // Sushi Tools: a field's blur and the "Show in-game buttons" switch each save the whole config.
    await Promise.all([
        config.saveConfiguration({ cheatConfig: { unlock: { islands: "a" } } }),
        config.saveConfiguration({ cheatConfig: { unlock: { islands: "abc" } } }),
    ]);
    const tmp = "writeFile config.custom.js.tmp";
    const rename = "rename config.custom.js.tmp";
    assert.deepEqual(
        steps,
        [tmp, rename, tmp, rename],
        "a save starts its temporary file after the last one is in place"
    );
    assert.equal(start().config.getCheatConfig().unlock.islands, "abc", "the file loads with the later save");
});

test("code that doesn't parse is refused with the reason, and nothing is written", async (t) => {
    const dir = useInstall(t);
    const { config } = start();
    const router = new TinyRouter();
    loadCommonJs("src/modules/server/routes/config.js", { "../../config/configManager": config }).setupConfigRoutes(
        router,
        { isAttached: async () => false },
        { cheatConfig: config.getCheatConfig(), startupCheats: config.getStartupCheats() }
    );
    const path = join(dir, "config.custom.js");
    const file = () => (existsSync(path) ? readFileSync(path, "utf8") : "");
    const before = file();
    const save = (fasteggs) => request(router, "POST", "/api/config/save", { cheatConfig: { w4: { fasteggs } } });
    const refused = await save("(t) => t * 2;");
    assert.equal(refused.statusCode, 400);
    assert.match(refused.body.error, /^The code has a mistake: /);
    assert.equal(file(), before);
    assert.equal((await save("(t) => t * 2")).statusCode, 200);
    assert.match(file(), /fasteggs: \(t\) => t \* 2/);
});

test("pinned cheats go to the running game with the save, for the strip in its bar", async (t) => {
    useInstall(t);
    const { config } = start();
    const router = new TinyRouter();
    const sent = [];
    const game = {
        callHelper: async (name, args) => (sent.push([name, args]), { value: "{}" }),
        isAttached: async () => true,
        updateConfig: async () => ({}),
    };
    loadCommonJs("src/modules/server/routes/config.js", { "../../config/configManager": config }).setupConfigRoutes(
        router,
        game,
        { cheatConfig: config.getCheatConfig(), startupCheats: config.getStartupCheats() }
    );
    const save = (injectorConfig) => request(router, "POST", "/api/config/save", { injectorConfig });
    assert.equal((await save({ pinnedCheats: ["godlike hp", "drop"] })).statusCode, 200);
    assert.deepEqual(sent, [["setPinnedCheats", [["godlike hp", "drop"]]]]);
    // A save of something else sends no pins, and a game that is gone doesn't fail the save.
    await save({ logLevel: "info" });
    assert.equal(sent.length, 1);
    game.callHelper = async () => {
        throw new Error("WebSocket is not open: readyState 3 (CLOSED)");
    };
    assert.equal((await save({ pinnedCheats: [] })).statusCode, 200);
});

test("a save the running game refuses is still written, and says the game kept its old settings", async (t) => {
    const dir = useInstall(t);
    const { config } = start();
    const router = new TinyRouter();
    const game = {
        callHelper: async () => ({ value: "{}" }),
        isAttached: async () => true,
        updateConfig: async () => ({ error: { text: "cheatConfig is not defined" } }),
    };
    loadCommonJs("src/modules/server/routes/config.js", { "../../config/configManager": config }).setupConfigRoutes(
        router,
        game,
        { cheatConfig: config.getCheatConfig(), startupCheats: config.getStartupCheats() }
    );
    const save = (islands) => request(router, "POST", "/api/config/save", { cheatConfig: { unlock: { islands } } });
    const saved = await save("a");
    assert.equal(saved.statusCode, 200);
    assert.equal(
        saved.body.message,
        "Configuration saved to config.custom.js. The running game kept its old settings " +
            "(Failed to apply in game: cheatConfig is not defined)"
    );
    assert.match(readFileSync(join(dir, "config.custom.js"), "utf8"), /islands: "a"/);

    // A game that isn't there gets the saved settings when it's injected, so that save is a plain success:
    // closed, closed with its socket gone (the injector UI kept open after the game), or mid-reload.
    const plain = "Configuration successfully saved to config.custom.js";
    game.isAttached = async () => false;
    assert.equal((await save("b")).body.message, plain);
    game.isAttached = async () => {
        throw new Error("WebSocket is not open: readyState 3 (CLOSED)");
    };
    assert.equal((await save("c")).body.message, plain);
    game.isAttached = async () => true;
    game.updateConfig = async () => {
        throw new Error("Cannot find context with specified id");
    };
    assert.equal((await save("d")).body.message, plain);
    assert.match(readFileSync(join(dir, "config.custom.js"), "utf8"), /islands: "d"/);
});

test("a read after a save the running game refused shows what the file holds, until the game holds it", async (t) => {
    const dir = useInstall(t);
    const { config } = start();
    const router = new TinyRouter();
    let held = { w1: { companion: { current: "11" } }, unlock: { islands: "x" } };
    const game = {
        callHelper: async () => ({ value: JSON.stringify(held) }),
        isAttached: async () => true,
        updateConfig: async () => ({ value: "Error: The game is busy" }),
    };
    loadCommonJs("src/modules/server/routes/config.js", { "../../config/configManager": config }).setupConfigRoutes(
        router,
        game,
        { cheatConfig: config.getCheatConfig(), startupCheats: config.getStartupCheats() }
    );
    const save = (cheatConfig) => request(router, "POST", "/api/config/save", { cheatConfig });
    const read = async () => (await request(router, "GET", "/api/config")).body.cheatConfig;

    assert.match((await save({ w1: { companion: { current: "10" } } })).body.message, /kept its old settings/);
    assert.match(readFileSync(join(dir, "config.custom.js"), "utf8"), /current: "10"/);
    // The game still holds 11; the read shows the 10 the file holds, and the game's other settings as before.
    held.unlock.islands = "y";
    assert.equal((await read()).w1.companion.current, "10");
    assert.equal((await read()).unlock.islands, "y");
    // A save the game takes ends it for what it sent; the refused follower still reads as saved.
    game.updateConfig = async () => ({ value: "ok" });
    await save({ unlock: { islands: "z" } });
    held.unlock.islands = "z";
    assert.equal((await read()).w1.companion.current, "10");
    // Once the game holds the saved value (it was injected again), its own later changes come through again.
    held = { w1: { companion: { current: "10" } }, unlock: { islands: "z" } };
    await read();
    held.w1.companion.current = "12";
    assert.equal((await read()).w1.companion.current, "12");
});

/** A game that refuses saves, whose config reads as `held` (changed in place by the test), behind the config routes. */
function refusingGame(t, held) {
    useInstall(t);
    const { config } = start();
    const router = new TinyRouter();
    const game = {
        callHelper: async () => ({ value: JSON.stringify(held) }),
        isAttached: async () => true,
        updateConfig: async () => ({ value: "Error: The game is busy" }),
    };
    loadCommonJs("src/modules/server/routes/config.js", { "../../config/configManager": config }).setupConfigRoutes(
        router,
        game,
        { cheatConfig: config.getCheatConfig(), startupCheats: config.getStartupCheats() }
    );
    return {
        game,
        save: (cheatConfig) => request(router, "POST", "/api/config/save", { cheatConfig }),
        update: (cheatConfig) => request(router, "POST", "/api/config/update", { cheatConfig }),
        read: async () => (await request(router, "GET", "/api/config")).body.cheatConfig,
        held: async () => (await request(router, "GET", "/api/config")).body.heldForGame,
    };
}

// #408: the Pets page kept the refused follower in its own memory, so a page opened later, or one whose read after the
// save failed, took the held pick as the game's and a second pick of it did nothing. The read now says what is held.
test("the config read says which saved settings the injector holds for a game that refused them", async (t) => {
    const gameSays = { w1: { companion: { current: "11" } }, unlock: { islands: "x" } };
    const { game, save, held } = refusingGame(t, gameSays);
    assert.deepEqual(await held(), {}, "nothing held before a refusal");

    await save({ w1: { companion: { current: "10" } } });
    assert.deepEqual(await held(), { w1: { companion: { current: "10" } } }, "a fresh read says the refused pick");
    // Still said while the game can't be read: it still runs its old follower.
    const answer = game.callHelper;
    game.callHelper = async () => ({ error: { text: "context lost" } });
    assert.deepEqual(await held(), { w1: { companion: { current: "10" } } });
    game.callHelper = answer;

    // Picking it again: a save the game takes ends the hold.
    game.updateConfig = async () => ({ value: "ok" });
    await save({ w1: { companion: { current: "10" } } });
    gameSays.w1.companion.current = "10";
    assert.deepEqual(await held(), {});

    // Refused again, then the game holds it itself (injected again): no longer held.
    game.updateConfig = async () => ({ value: "Error: The game is busy" });
    await save({ w1: { companion: { current: "12" } } });
    assert.deepEqual(await held(), { w1: { companion: { current: "12" } } });
    gameSays.w1.companion.current = "12";
    assert.deepEqual(await held(), {});
});

test("a held pattern is said in the read as text, like the rest of the config", async (t) => {
    const { save, read, held } = refusingGame(t, { nomore: { items: ["/bar/"] } });
    await read(); // the injector has nomore once a read takes it from the game
    await save({ nomore: { items: ["/foo/"] } });
    assert.deepEqual((await held()).nomore.items, ["/foo/"]);
});

// CodeRabbit on #389: a refused value stayed held after a later save of another value that the game took.
test("a save the game takes ends the hold on what it sent, whatever the refused value was", async (t) => {
    const held = { w1: { companion: { current: "11" } } };
    const { game, save, read } = refusingGame(t, held);
    assert.match((await save({ w1: { companion: { current: "10" } } })).body.message, /kept its old settings/);
    game.updateConfig = async () => ({ value: "ok" });
    await save({ w1: { companion: { current: "12" } } });
    held.w1.companion.current = "12";
    assert.equal((await read()).w1.companion.current, "12");
});

// CodeRabbit on #389 (round 2): a newer value saved while the game was away, or sent to the session, kept the old hold.
test("a later save while the game is away, or a session update, ends the hold on what it sent", async (t) => {
    const held = { w1: { companion: { current: "11" } } };
    const { game, save, update, read } = refusingGame(t, held);
    await save({ w1: { companion: { current: "10" } } });
    game.isAttached = async () => false;
    await save({ w1: { companion: { current: "12" } } });
    game.isAttached = async () => true;
    held.w1.companion.current = "12";
    assert.equal((await read()).w1.companion.current, "12");

    await save({ w1: { companion: { current: "10" } } });
    game.updateConfig = async () => ({ value: "ok" });
    await update({ w1: { companion: { current: "13" } } });
    held.w1.companion.current = "13";
    assert.equal((await read()).w1.companion.current, "13");
});

// CodeRabbit on #389 (round 2): a function setting has no JSON text, so comparing it threw and the hold was skipped.
test("a refused save with a function setting still holds its other values", async (t) => {
    const { save, read } = refusingGame(t, { w1: { companion: { current: "11" } } });
    await save({ godlike: { respawn: "(t) => 2" }, w1: { companion: { current: "10" } } });
    assert.equal((await read()).w1.companion.current, "10");
});

// CodeRabbit on #389: JSON makes every RegExp {}, so a refused pattern read as one the game already held.
test("a refused pattern stays held while the game holds a different one", async (t) => {
    const held = { nomore: { items: ["/bar/"] } };
    const { save, read } = refusingGame(t, held);
    await read();
    assert.match((await save({ nomore: { items: ["/foo/"] } })).body.message, /kept its old settings/);
    assert.deepEqual((await read()).nomore.items, ["/foo/"]);
    // Once the game holds the same pattern, its own later changes come through again.
    held.nomore.items = ["/foo/"];
    await read();
    held.nomore.items = ["/baz/"];
    assert.deepEqual((await read()).nomore.items, ["/baz/"]);
});

// #408: the automation pages take a read of the game as the game's list. A refused list read back as saved let Shops
// show items on that the running game had off, and send them again with the next edit.
test("a refused automation list reads as the game's, while a refused cheat setting stays held", async (t) => {
    const held = { w1: { companion: { current: "11" } }, automation: { shops: [{ id: "1:Copper", on: false }] } };
    const { save, read } = refusingGame(t, held);
    const sent = { w1: { companion: { current: "10" } }, automation: { shops: [{ id: "1:Copper", on: true }] } };
    assert.match((await save(sent)).body.message, /kept its old settings/);
    const config = await read();
    assert.deepEqual(config.automation.shops, [{ id: "1:Copper", on: false }], "what the game runs");
    assert.equal(config.w1.companion.current, "10", "the follower the file holds, as before");
});

// #457: Ballot & Meritocracy sends a pick to the game first, then to the file, whose save sends it to the game again.
// A game that refused that second send left the list held, so a read put it over the game's list.
test("a Ballot pick the game took, then refused when the file save sent it again, isn't held", async (t) => {
    const gameSays = { wide: { votebonus: [{ id: "all", on: true }] }, w1: { companion: { current: "11" } } };
    const { game, save, update, read, held } = refusingGame(t, gameSays);
    const refuse = game.updateConfig;
    game.updateConfig = async (sent) => {
        gameSays.wide.votebonus = sent.wide.votebonus;
        return { value: "Config updated in game." };
    };
    await update({ wide: { votebonus: [{ id: "ballot4", on: true }] } });
    game.updateConfig = refuse;
    assert.match((await save({ wide: { votebonus: [{ id: "ballot4", on: true }] } })).body.message, /kept its old/);
    // The game can't be read for a moment: the injector's copy is all there is, but nothing is held for the game.
    const answer = game.callHelper;
    game.callHelper = async () => ({ error: { text: "context lost" } });
    assert.deepEqual(await held(), {}, "a pick the game took first is the game's");
    game.callHelper = answer;
    // The game changed it itself since (its console): a read shows the game's list, not the pick sent before.
    gameSays.wide.votebonus = [{ id: "ballot2", on: true }];
    assert.deepEqual((await read()).wide.votebonus, [{ id: "ballot2", on: true }]);
});

// The pages that send to the game first are the automation lists' (automation.*) and those a page puts elsewhere with
// createAutomationPicks' `path`. A new one needs leaving out of the hold in saveConfiguration, beside wide.votebonus.
test("no list a page sends to the game first is held after a refusal", async (t) => {
    const pages = new URL("../src/ui/pages/", import.meta.url);
    const paths = [["automation", "shops"]];
    for (const file of readdirSync(pages, { recursive: true }).filter((name) => name.endsWith(".js"))) {
        const code = readFileSync(new URL(file.replaceAll("\\", "/"), pages), "utf8");
        if (!code.includes("createAutomationPicks(")) continue;
        for (const [, group, key] of code.matchAll(/path: \["(\w+)", "(\w+)"\]/g)) paths.push([group, key]);
    }
    assert.ok(
        paths.some(([group, key]) => group === "wide" && key === "votebonus"),
        "Ballot's list is found"
    );
    const { save, held } = refusingGame(t, {});
    for (const [group, key] of paths) {
        assert.match((await save({ [group]: { [key]: [{ id: "x", on: true }] } })).body.message, /kept its old/);
        assert.deepEqual(await held(), {}, `${group}.${key} isn't held`);
    }
});

// Review of #127: a config read during a save's game update merged the game's old value over the one just saved,
// and the next partial save wrote that old value to the file.
test("a config read while a save updates the game keeps the saved value, in the injector and the file", async (t) => {
    const dir = useInstall(t);
    const { config } = start();
    let gameIslands = "x";
    let release;
    const held = new Promise((resolve) => (release = resolve));
    let updating;
    const updateStarted = new Promise((resolve) => (updating = resolve));
    const game = {
        callHelper: async () => ({ value: JSON.stringify({ unlock: { islands: gameIslands } }) }),
        isAttached: async () => true,
        updateConfig: async (cheatConfig) => {
            updating();
            await held;
            gameIslands = cheatConfig.unlock.islands;
            return { value: "ok" };
        },
    };
    const save = config.saveConfiguration({ cheatConfig: { unlock: { islands: "a" } } }, game);
    await updateStarted;
    const read = config.pullGameConfig(game, config.getCheatConfig());
    release();
    await Promise.all([save, read]);
    assert.equal(config.getCheatConfig().unlock.islands, "a", "the injector keeps the saved value");
    // A save that leaves the setting out, as an automation tab's does.
    await config.saveConfiguration({ cheatConfig: {} });
    assert.match(readFileSync(join(dir, "config.custom.js"), "utf8"), /islands: "a"/);
});

// #407: a follower pick in the game's pet menu empties the injector's pick in the game.
test("a follower picked in the game reaches the file when a config read takes it", async (t) => {
    const file = 'exports.cheatConfig = { w1: { companion: { current: "4" } } };';
    const dir = useInstall(t, file);
    const { config } = start();
    let follower = "4";
    const game = { callHelper: async () => ({ value: JSON.stringify({ w1: { companion: { current: follower } } }) }) };
    await config.pullGameConfig(game, config.getCheatConfig());
    assert.equal(
        readFileSync(join(dir, "config.custom.js"), "utf8"),
        file,
        "a read that changes nothing writes nothing"
    );
    follower = "";
    await config.pullGameConfig(game, config.getCheatConfig());
    assert.equal(start().config.getCheatConfig().w1.companion.current, "", "a restart keeps the game's pick");
});

test("a follower pick whose file write failed is written by the next config read", async (t) => {
    const dir = useInstall(t, 'exports.cheatConfig = { w1: { companion: { current: "4" } } };');
    const { config, lines } = start();
    const game = { callHelper: async () => ({ value: JSON.stringify({ w1: { companion: { current: "" } } }) }) };
    mkdirSync(join(dir, "config.custom.js.tmp")); // the write's temporary file can't be made
    await config.pullGameConfig(game, config.getCheatConfig());
    assert.ok(
        lines.some((line) => /Couldn't save the follower/.test(line)),
        "the failure is logged"
    );
    rmSync(join(dir, "config.custom.js.tmp"), { recursive: true });
    await config.pullGameConfig(game, config.getCheatConfig()); // the same pick: unchanged in memory
    assert.equal(start().config.getCheatConfig().w1.companion.current, "", "a restart keeps the game's pick");
});

test("the game closing waits for a follower pick's file write", async (t) => {
    useInstall(t, 'exports.cheatConfig = { w1: { companion: { current: "4" } } };');
    const tracked = [];
    const config = loadCommonJs("src/modules/config/configManager.js", {
        "../utils/logger": captureLogger(),
        "../shutdown": { track: (promise) => (tracked.push(promise), promise) },
    });
    config.loadConfiguration();
    const game = { callHelper: async () => ({ value: JSON.stringify({ w1: { companion: { current: "" } } }) }) };
    await config.pullGameConfig(game, config.getCheatConfig());
    assert.equal(tracked.length, 1, "shutdown.js waits for it");
});

test("a save that works after a failed follower write leaves the next config read without a write", async (t) => {
    const dir = useInstall(t, 'exports.cheatConfig = { w1: { companion: { current: "4" } } };');
    const { config } = start();
    const game = { callHelper: async () => ({ value: JSON.stringify({ w1: { companion: { current: "" } } }) }) };
    mkdirSync(join(dir, "config.custom.js.tmp"));
    await config.pullGameConfig(game, config.getCheatConfig());
    rmSync(join(dir, "config.custom.js.tmp"), { recursive: true });
    await config.saveConfiguration({}); // writes the live pick too
    const saved = readFileSync(join(dir, "config.custom.js"), "utf8");
    writeFileSync(join(dir, "config.custom.js"), `${saved}\n// untouched`);
    await config.pullGameConfig(game, config.getCheatConfig());
    assert.match(readFileSync(join(dir, "config.custom.js"), "utf8"), /\/\/ untouched$/, "no second write");
});

// #112: the same for Apply's session update (/api/config/update), which writes no file.
test("a config read while a session update reaches the game keeps the applied value", async (t) => {
    useInstall(t);
    const { config } = start();
    let gameIslands = "x";
    let release;
    const held = new Promise((resolve) => (release = resolve));
    let updating;
    const updateStarted = new Promise((resolve) => (updating = resolve));
    const game = {
        callHelper: async () => ({ value: JSON.stringify({ unlock: { islands: gameIslands } }) }),
        isAttached: async () => true,
        updateConfig: async (cheatConfig) => {
            updating();
            await held;
            gameIslands = cheatConfig.unlock.islands;
            return { value: "ok" };
        },
    };
    const live = {
        cheatConfig: config.getCheatConfig(),
        startupCheats: config.getStartupCheats(),
        injectorConfig: config.getInjectorConfig(),
    };
    const update = config.updateSessionConfiguration({ cheatConfig: { unlock: { islands: "a" } } }, live, game);
    await updateStarted;
    const read = config.pullGameConfig(game, config.getCheatConfig());
    await new Promise((resolve) => setImmediate(resolve)); // a read not held behind the update merges now
    assert.equal(config.getCheatConfig().unlock.islands, "a", "while the game takes it, the injector keeps it");
    release();
    await Promise.all([update, read]);
    assert.equal(config.getCheatConfig().unlock.islands, "a", "the injector keeps the applied value");
});

test("startup nomore rules stay out of saved settings without changing active or separate filters", async (t) => {
    const dir = useInstall(
        t,
        `
exports.startupCheats = ["nomore ^Copper$", "nomore ^Bad[$"];
exports.cheatConfig = { nomore: { items: [/^Copper$/, /^Iron$/i, /^CopperOre$/] } };
`
    );
    const { config } = start();
    assert.deepEqual(
        config.getCheatConfig().nomore.items.map(String),
        ["/^Iron$/i", "/^CopperOre$/"],
        "old saved startup duplicates are removed before startup commands run"
    );

    const active = ["/^Copper$/", "/^Iron$/i", "/^CopperOre$/"];
    let applied;
    const bridge = {
        callHelper: async () => ({ value: JSON.stringify({ nomore: { items: active } }) }),
        isAttached: async () => true,
        updateConfig: async (value) => {
            applied = value.nomore.items.map(String);
            return { value: "Config updated in game." };
        },
    };
    await config.pullGameConfig(bridge, config.getCheatConfig());
    await config.saveConfiguration({ cheatConfig: { nomore: { items: active } } }, bridge);
    assert.deepEqual(applied, active, "saving does not disable the running game's startup filters");
    assert.deepEqual(config.getCheatConfig().nomore.items.map(String), active);

    let restarted = start().config;
    assert.deepEqual(restarted.getCheatConfig().nomore.items.map(String), ["/^Iron$/i", "/^CopperOre$/"]);
    // Removing a startup command leaves its still-active rule as an ordinary saved filter.
    await config.saveConfiguration({ startupCheats: [] });
    restarted = start().config;
    assert.deepEqual(restarted.getCheatConfig().nomore.items.map(String), active);
    assert.deepEqual(restarted.getStartupCheats(), []);

    await config.saveConfiguration({
        startupCheats: ["nomore ^Copper$", "nomore ^Iron$"],
        cheatConfig: { nomore: { items: ["/^Copper$/", "/^Iron$/"] } },
    });
    const written = readFileSync(join(dir, "config.custom.js"), "utf8");
    assert.equal(written.includes("nomore:"), false, "startup-only rules leave no duplicate settings block");
    assert.equal(config.getCheatConfig().nomore.items.length, 2, "disk pruning does not change the session");
});

test("saving settings does not create a nomore block for startup-only filters", async (t) => {
    const dir = useInstall(t, 'exports.startupCheats = ["nomore ^Copper$"];');
    const { config } = start();
    const bridge = {
        callHelper: async () => ({ value: JSON.stringify({ nomore: { items: ["/^Copper$/"] } }) }),
    };
    for (let save = 0; save < 2; save++) {
        await config.pullGameConfig(bridge, config.getCheatConfig());
        await config.saveConfiguration({});
        const written = readFileSync(join(dir, "config.custom.js"), "utf8");
        assert.equal(written.includes("nomore:"), false);
        assert.ok(written.includes('"nomore ^Copper$"'));
        assert.deepEqual(config.getCheatConfig().nomore.items.map(String), ["/^Copper$/"]);
    }
});

test("a saved exact rule is kept beside a startup nomore with the item's code", async (t) => {
    // Startup replay turns nomore rules on, never off (core/setup.js), so the saved copy can't cancel it.
    useInstall(
        t,
        'exports.startupCheats = ["nomore Copper"];\nexports.cheatConfig = { nomore: { items: [/^Copper$/] } };'
    );
    const { config } = start();
    assert.deepEqual(config.getCheatConfig().nomore.items.map(String), ["/^Copper$/"]);
    const bridge = {
        callHelper: async () => ({ value: JSON.stringify({ nomore: { items: ["/^Copper$/"] } }) }),
    };
    await config.pullGameConfig(bridge, config.getCheatConfig());
    await config.saveConfiguration({});
    assert.deepEqual(start().config.getCheatConfig().nomore.items.map(String), ["/^Copper$/"]);
});

test("a startup nomore pattern doesn't claim a separate anchored rule it never makes", async (t) => {
    useInstall(
        t,
        `
exports.startupCheats = ["nomore Copper.*"];
exports.cheatConfig = { nomore: { items: [/^Copper.*$/] } };
`
    );
    const { config } = start();
    assert.deepEqual(config.getCheatConfig().nomore.items.map(String), ["/^Copper.*$/"]);
    const bridge = {
        callHelper: async () => ({ value: JSON.stringify({ nomore: { items: ["/Copper.*/", "/^Copper.*$/"] } }) }),
    };
    await config.pullGameConfig(bridge, config.getCheatConfig());
    await config.saveConfiguration({});
    assert.deepEqual(start().config.getCheatConfig().nomore.items.map(String), ["/^Copper.*$/"]);
});

test("a path with single backslashes is named with its fix, and the log says which file was read", (t) => {
    const dir = useInstall(
        t,
        'exports.injectorConfig = {\n    browserPath: "D:\\idle\\ungoogledchromium64\\chrome.exe",\n};\n'
    );
    const { lines } = start();
    assert.match(
        lines.find((line) => line.startsWith("error")),
        /config\.custom\.js has an error on line 2: Invalid Unicode escape sequence\. Write paths with \/ instead of \\/
    );
    writeFileSync(
        join(dir, "config.custom.js"),
        'exports.injectorConfig = {\n    browserPath: "D:/idle/chrome.exe",\n};\n'
    );
    const fixed = start();
    assert.ok(fixed.lines.includes(`info: Settings from ${join(process.cwd(), "config.custom.js")}`));
    assert.equal(fixed.config.getInjectorConfig().browserPath, "D:/idle/chrome.exe");
});

test("a broken config.js names its full path and says to put the download's back", (t) => {
    const dir = useInstall(t);
    writeFileSync(join(dir, "config.js"), 'exports.injectorConfig = {\n    browserPath: "C:\\Users\\x",\n};\n');
    assert.throws(
        () => start(),
        (error) =>
            error.message.includes(
                `${join(process.cwd(), "config.js")} has an error on line 2: Invalid hexadecimal escape sequence. Write paths with / instead of \\`
            ) && error.message.includes("Put back config.js from the download")
    );
});

test("the number of pins in the game's bar is still there after a restart", async (t) => {
    useInstall(t);
    assert.equal(start().config.getCheatConfig().barPins, null, "automatic by default");
    for (const barPins of [5, 0, 999, null]) {
        const { config } = start();
        await config.saveConfiguration({ cheatConfig: { ...config.getCheatConfig(), barPins } });
        const again = start();
        assert.equal(again.config.getCheatConfig().barPins, barPins);
        assert.ok(!again.lines.some((line) => /barPins/.test(line)), "nothing about it in the log");
    }
});
