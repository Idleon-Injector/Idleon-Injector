import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const report = require("../src/modules/supportReport");

const base = (over = {}) => ({
    time: Date.UTC(2026, 11, 11, 14, 32),
    version: "3.0.5",
    target: "steam",
    user: "Lumi",
    game: {
        gameVersion: 144,
        character: "Bobby",
        players: ["Bobby", "Al_ice"],
        guild: "Cozy Club",
        problems: [],
        total: 0,
    },
    errors: [],
    cheatsOn: [],
    cheatsOff: [],
    startup: [],
    settings: [],
    changes: [],
    commands: [],
    saveKeys: { keys: [] },
    ...over,
});

test("an empty report names itself, its facts, and says each part is empty", () => {
    const text = report.buildReport(base());
    const lines = text.split("\n");
    assert.equal(lines[0], "lumbot help report v1");
    assert.equal(lines[1], "Injector 3.0.5 · Steam · Game version 144 · Character 1 of 2");
    assert.match(text, /## Problems in the save \(0\)\nNone found\./);
    assert.match(text, /## Red errors from the game \(0\)\nNone since start\./);
    assert.match(text, /## Recent menu changes \(0\)\nNone this session\./);
    assert.match(text, /## Changed since the last cloud save \(0\)\nNothing\./);
});

test("problems come first, and names, the guild, the user and user folders never show", () => {
    const text = report.buildReport(
        base({
            game: {
                ...base().game,
                problems: [
                    { path: "PlayerDATABASE.h.Al_ice.h.ItemQuantity[3]", what: "has a fraction", limit: "" },
                    { path: "FarmPlot", what: "has 37 rows", limit: "At most 36" },
                ],
                total: 2,
            },
            errors: [
                {
                    time: 0,
                    text: "TypeError: x of Bobby at C:\\Users\\Lumi\\AppData\\N.js",
                    frame: "f (N.js:1:2)",
                    count: 3,
                },
            ],
            commands: [{ time: 0, action: "chng Cozy Club /home/lumi/x bobby" }],
            changes: [
                {
                    time: 0,
                    label: "Farming plots",
                    page: "Account",
                    entries: [{ path: "FarmPlot", before: 36, hasBefore: true, after: 37, character: "Al_ice" }],
                },
            ],
        })
    );
    assert.ok(text.indexOf("## Problems") < text.indexOf("## Red errors"));
    assert.match(text, /! PlayerDATABASE\.h\.Character 2\.h\.ItemQuantity\[3\] has a fraction/);
    assert.match(text, /! FarmPlot has 37 rows \(At most 36\)/);
    assert.match(text, /\(3 times\)\n {4}at f \(N\.js:1:2\)/);
    assert.match(text, /Farming plots, Account: 36 → 37 \(Character 2\)/);
    for (const secret of ["Bobby", "bobby", "Al_ice", "Cozy Club", "Lumi", "lumi"])
        assert.ok(!text.includes(secret), secret);
    assert.match(text, /C:\\Users\\<user>\\AppData/);
    assert.match(text, /\/home\/<user>\/x/);
});

test("user folders with spaces, short user names and failure texts are scrubbed too", () => {
    const text = report.buildReport(
        base({
            user: "Li",
            errors: [
                { time: 0, text: "Error at C:\\Users\\John Smith\\AppData\\N.js", frame: "", count: 1 },
                { time: 0, text: "Error at /Users/John Smith/Library/N.js, user Li", frame: "", count: 1 },
            ],
            saveKeys: { none: "Couldn't compare: EACCES 'C:\\Users\\John Smith\\save-copies'" },
        })
    );
    for (const secret of ["John", "Smith", " Li"]) assert.ok(!text.includes(secret), secret);
    assert.match(text, /C:\\Users\\<user>\\AppData/);
    assert.match(text, /\/Users\/<user>\/Library/);
    assert.match(text, /Couldn't compare: EACCES 'C:\\Users\\<user>\\save-copies'/);
});

test("a report with every list full fits one Discord message and keeps its problems and error frames", () => {
    const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
    const text = report.buildReport(
        base({
            game: {
                ...base().game,
                problems: many(3, (i) => ({ path: `OptionsListAccount[${i}]`, what: "is NaN", limit: "" })),
                total: 3,
            },
            errors: many(20, (i) => ({
                time: 0,
                text: `TypeError: Cannot read properties of undefined (reading 'h') ${i}`,
                frame: `_customBlock_Thing${i} (N.js:1:${i})`,
                count: 1,
            })),
            cheatsOn: many(30, (i) => `w${i % 7} cheat${i}`),
            startup: ["w1"],
            settings: many(20, (i) => `w1.setting.name${i}`),
            changes: many(20, (i) => ({
                time: 0,
                label: `Label ${i}`,
                page: "Page",
                entries: [{ path: "X", before: 1, hasBefore: true, after: 2 }],
            })),
            commands: many(20, (i) => ({ time: 0, action: `w1 command ${i} (on)` })),
            saveKeys: { keys: many(20, (i) => ({ key: `Key${i}`, n: 2 })) },
        })
    );
    assert.ok(text.length <= 1900, `${text.length}`);
    assert.equal(report.LIMIT, 1900);
    assert.match(text, /^lumbot help report v1\nInjector 3\.0\.5/);
    assert.match(
        text,
        /## Problems in the save \(3\)\n! OptionsListAccount\[0\] is NaN\n! OptionsListAccount\[1\] is NaN\n! OptionsListAccount\[2\] is NaN/
    );
    assert.match(text, /\n {4}at _customBlock_Thing19 \(N\.js:1:19\)/);
    // Each kept error keeps its frame.
    assert.equal((text.match(/TypeError/g) ?? []).length, (text.match(/\n {4}at /g) ?? []).length);
});

test("menu changes and commands show the last 5", () => {
    const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
    const text = report.buildReport(
        base({
            changes: many(8, (i) => ({ time: 0, label: `Label ${i}`, page: "Page", entries: [] })),
            commands: many(5, (i) => ({ time: 0, action: `command ${i}` })),
        })
    );
    assert.match(text, /## Recent menu changes \(8\)\n\d\d:\d\d Label 7, Page: 0 values\n(?:.*\n){4}… 3 more/);
    assert.ok(!text.includes("Label 2,"));
    for (let i = 0; i < 7; i++) report.noteCommand(`cmd ${i}`);
    assert.deepEqual(
        report.commandsRun().map((c) => c.action),
        ["cmd 2", "cmd 3", "cmd 4", "cmd 5", "cmd 6"]
    );
});

test("noise stays out: failed cheat commands, the game's SNAP line, setup settings", () => {
    const before = report.gameErrors().length;
    report.noteCommand("w1 nope");
    report.noteGameError("Cheat 'w1 nope' failed: Error: no such thing\n    at x", "runCheat (cheats.js:1:1)");
    report.noteGameError("SNAP: Object", "f (N.js:1:1)");
    assert.equal(report.gameErrors().length, before);
    report.noteGameError("SNAP: object", "");
    assert.equal(report.gameErrors().length, before);
    report.noteGameError("SNAPEGRASS broke", "f (N.js:1:1)");
    assert.equal(report.gameErrors().at(-1).text, "SNAPEGRASS broke");

    const text = report.buildReport(
        base({
            settings: [
                "injector.webPort",
                "injector.browserPath",
                "injector.browserUserDataDir",
                "injector.cdpPort",
                "w1.companion.companions",
            ],
        })
    );
    assert.match(text, /## Changed settings \(names only\) \(1\)\nw1\.companion\.companions/);
});

test("a failed startup command keeps its red error, since Commands run doesn't list it", () => {
    // setup.js runs startup commands straight through runCheat, never through noteCommand.
    report.noteGameError("Cheat 'nomore [' failed: SyntaxError: bad regex", "runCheat (cheats.js:1:1)");
    assert.equal(report.gameErrors().at(-1).text, "Cheat 'nomore [' failed: SyntaxError: bad regex");
    assert.equal(report.gameErrors().at(-1).frame, "runCheat (cheats.js:1:1)");
});

test("startup cheats fold into Cheats on, marked, and ones turned off since show too", () => {
    const text = report.buildReport(
        base({
            cheatsOn: ["godlike reach", "w1 food", "w1 stamp", "w2 alchemy", "wide gembuylimit"],
            cheatsOff: ["w3 flag", "godlike crit"],
            startup: ["godlike reach", "w1", "w3 flag", "wide gembuylimit 100", "nomore Copper"],
        })
    );
    assert.ok(!text.includes("## Startup cheats"));
    // A value after the command still matches it; a nomore rule has no switch, so it isn't called off.
    assert.match(
        text,
        /## Cheats on \(7\)\ngodlike reach \(startup\), w1 food \(startup\), w1 stamp \(startup\), w2 alchemy, wide gembuylimit \(startup\), w3 flag \(startup, off\), nomore Copper \(startup\)\n/
    );
    const unread = report.buildReport(base({ cheatsOnError: "Couldn't read: closed", startup: ["w1"] }));
    assert.match(unread, /## Cheats on\nCouldn't read: closed, w1 \(startup\)/);
});

test("a huge report stays under the limit and keeps its problems first", () => {
    const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
    const text = report.buildReport(
        base({
            game: {
                ...base().game,
                problems: many(60, (i) => ({ path: `OptionsListAccount[${i}]`, what: "is NaN", limit: "" })),
                total: 900,
            },
            errors: many(20, (i) => ({
                time: 0,
                text: `Error ${i} ${"x".repeat(250)}`,
                frame: "f (N.js:1:2)",
                count: 1,
            })),
            cheatsOn: many(200, (i) => `cheat number ${i}`),
            startup: many(200, (i) => `startup ${i}`),
            settings: many(300, (i) => `some.long.setting.name.${i}`),
            changes: many(300, (i) => ({ time: 0, label: `Label ${i}`, page: "Page", entries: [] })),
            commands: many(20, (i) => ({ time: 0, action: `command ${i}` })),
            saveKeys: { keys: many(100, (i) => ({ key: `Key${i}`, n: 2 })) },
        })
    );
    assert.ok(text.length <= report.LIMIT, `${text.length}`);
    assert.match(text, /## Problems in the save \(900\)\n! OptionsListAccount\[0\] is NaN/);
    assert.match(text, /## Changed since the last cloud save \(100\)/);
    assert.match(text, /… \d+ more/);
});

test("the game's errors keep the last 20 since start, one line per distinct error", () => {
    for (let i = 0; i < 25; i++) report.noteGameError(`Error ${i}\n    at stack`, "f (N.js:1:1)");
    report.noteGameError("Error 24", "f (N.js:1:1)");
    const kept = report.gameErrors();
    assert.equal(kept.length, 20);
    assert.equal(kept.at(-1).text, "Error 24");
    assert.equal(kept.at(-1).count, 2);
});

test("setting names list the changed paths, and cheats on read like the menu's", () => {
    assert.deepEqual(report.settingNames({ w1: { companion: { companions: "0,1" } }, list: [1, 2] }), [
        "w1.companion.companions",
        "list",
    ]);
    assert.deepEqual(report.settingNames(undefined, "injector"), []);
    assert.deepEqual(
        report.cheatsOn({ godlike: { reach: true, crit: false }, w1: { companion: { x: 1 }, companions: true } }),
        ["godlike reach", "w1 companion"]
    );
    assert.deepEqual(
        report.cheatsOn(
            { godlike: { reach: true, crit: false }, w1: { companion: { x: 1 }, companions: false } },
            "",
            false
        ),
        ["godlike crit", "w1 companion"]
    );
});

test("a game that can't be read says so where the problems go", () => {
    const text = report.buildReport(
        base({
            game: { error: "The game closed. Restart the injector." },
            saveKeys: { none: "Couldn't read the save." },
        })
    );
    assert.equal(text.split("\n")[1], "Injector 3.0.5 · Steam");
    assert.match(text, /## Problems in the save\nCouldn't check the save: The game closed/);
});

test("a save key the last copy doesn't hold isn't listed as changed", async (t) => {
    const fs = require("node:fs");
    const os = require("node:os");
    const path = require("node:path");
    const { writeCopy } = require("../src/modules/saveCopies");
    const { setupSupportRoutes } = require("../src/modules/server/routes/support");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "support-report-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const players = ["Bobby"];
    // A copy made before v145 added DailyGifts to the copies.
    await writeCopy(dir, Date.now() - 60000, JSON.stringify({ character: "Bobby", players, save: { Tasks: [1] } }));
    const now = { character: "Bobby", players, save: { Tasks: [2], DailyGifts: [[0, 0]] } };
    const helpers = {
        checkSave: { gameVersion: 145, character: "Bobby", players, guild: null, problems: [], total: 0 },
        cheatStateList: {},
        readSave: JSON.stringify(now),
    };
    let handler;
    const app = { get: (route, fn) => route === "/api/support-report" && (handler = fn), post: () => {} };
    const gameBridge = { callHelper: async (name) => ({ value: helpers[name] }) };
    const config = { saveCopiesDir: dir, injectorConfig: {}, startupCheats: [], cheatConfig: {}, defaultConfig: {} };
    t.after(setupSupportRoutes(app, gameBridge, config, []).stop);
    let body;
    await handler({}, { json: (value) => (body = value), status: () => ({ json: (value) => (body = value) }) });
    assert.match(body.text, /## Changed since the last cloud save \(1, saved [^)]+\)\nTasks \(1 value\)$/);
});

test("the save check names a run of the same problem once, and the character in play's copy not at all", async () => {
    const { createFakeApi } = await import("./page-shots/fake-api.mjs");
    const { fakeGameData } = await import("./page-shots/fake-game-data.mjs");
    const { importRepo } = await import("./known-bugs/index.mjs");
    const fixture = fakeGameData();
    const vials = [6, ...Array(86).fill(20), 3];
    Object.assign(fixture.gga, {
        UserInfo: ["Bobby"],
        GetPlayersUsernames: ["Bobby", "Al_ice"],
        CauldronInfo: [
            [],
            [],
            [],
            [],
            vials,
            [],
            [],
            [],
            [
                null,
                [
                    [21, 170],
                    [9, 170],
                ],
            ],
        ],
        EquipmentQuantity: [[], [], [1, 15016.8]],
        PlayerDATABASE: {
            h: {
                Bobby: { h: { EquipmentQuantity: [[], [], [1, 15016.8]] } },
                Al_ice: { h: { ItemQuantity: [1, NaN] } },
            },
        },
    });
    await createFakeApi(fixture);
    const { checkSave } = await importRepo("src/cheats/core/saveCopy.js");
    const game = checkSave();
    const lines = game.problems.map((p) => `${p.path} ${p.what} ${p.count}`);
    assert.ok(lines.includes("CauldronInfo[4][1…86] is 20 86"), lines.join("\n"));
    assert.ok(lines.includes("EquipmentQuantity[2][1] has a fraction 1"), lines.join("\n"));
    assert.ok(lines.includes("PlayerDATABASE.h.Al_ice.h.ItemQuantity[1] is NaN 1"), lines.join("\n"));
    assert.ok(!lines.some((line) => line.includes("Bobby")), lines.join("\n"));
    const empty = game.problems.find((p) => p.path === "CauldronInfo[8][0]");
    assert.deepEqual(
        [empty.what, empty.limit],
        ["is empty", "A filled one: [[0,0],[0,0]]"],
        "the shape, never the values"
    );
    const text = report.buildReport(base({ game: { ...game, problems: game.problems } }));
    assert.match(text, /! CauldronInfo\[4\]\[1…86\] \(86 values\) is 20 \(Vials go up to 13\)/);
    assert.doesNotMatch(text, /… \d+ more/, "a run's values aren't counted as more");
});

test("a name at the end of a long error or command is taken out whole, not cut first", () => {
    // A long user folder shrinks to <user>, which pulls a cut name into the part the report shows.
    report.noteGameError(`C:\\Users\\${"u".repeat(20)}\\${"x".repeat(265)} Bobby did it`);
    report.noteCommand(`/home/${"u".repeat(20)}/${"y".repeat(268)} Bobby`);
    const text = report.buildReport(base({ errors: report.gameErrors(), commands: report.commandsRun() }));
    assert.ok(!/bobb/i.test(text));
});

test("a removed problem line counts all the values it stood for", () => {
    const problems = Array.from({ length: 60 }, (_, i) => ({
        path: `OptionsListAccount[${i}] ${"z".repeat(200)}`,
        what: "is NaN",
        limit: "",
        count: 10,
    }));
    const text = report.buildReport(base({ game: { ...base().game, problems, total: 600 } }));
    const listed = text.match(/^! /gm).length;
    assert.ok(listed < 60);
    assert.match(text, new RegExp(`… ${600 - listed * 10} more`));
});

test("after the game closes, names from the last readable report are still taken out, or the free text stays out", async (t) => {
    const { setupSupportRoutes } = require("../src/modules/server/routes/support");
    report.noteCommand("chng PlayerDATABASE.h.Bobby");
    report.noteGameError("TypeError at Bobby");
    let check = {
        value: { gameVersion: 145, character: "Bobby", players: ["Bobby"], guild: null, problems: [], total: 0 },
    };
    const gameBridge = {
        callHelper: async (name) => (name === "checkSave" ? check : { error: { text: "The game closed." } }),
    };
    const config = { injectorConfig: {}, startupCheats: [], cheatConfig: {}, defaultConfig: {} };
    const handlers = [];
    for (let i = 0; i < 2; i++) {
        const app = { get: (route, fn) => route === "/api/support-report" && handlers.push(fn), post: () => {} };
        t.after(setupSupportRoutes(app, gameBridge, config, []).stop);
    }
    const ask = async (handler) => {
        let body;
        await handler({}, { json: (value) => (body = value), status: () => ({ json: (value) => (body = value) }) });
        return body.text;
    };
    await ask(handlers[0]);
    check = { error: { text: "The game closed." } };
    const remembered = await ask(handlers[0]);
    assert.ok(!remembered.includes("Bobby"));
    assert.match(remembered, /chng PlayerDATABASE\.h\.Character 1/);
    const never = await ask(handlers[1]);
    assert.ok(!never.includes("Bobby"));
    assert.match(never, /## Red errors from the game\nHidden while the game can't be read\./);
    assert.match(never, /## Commands run this session\nHidden while the game can't be read\./);
});
