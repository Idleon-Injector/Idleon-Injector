import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
    collectNames,
    compare,
    findWebGameUrl,
    fingerprint,
    functionSource,
    inGame,
    namesInSource,
    unknownNames,
    watch,
    watchIssue,
} from "./game-names.mjs";

test("names: every kind of reference is collected", () => {
    const names = namesInSource(`
        const c = events(189);
        c._customBlock_AnvilProduceStats = () => {};
        behavior.runLater(1, f);
        firebase.playButton();
        const a = cList.SlabItemSort, b = readCList("CompanionDB");
        gga.Holes[15][0] = 1; gga("Cards[1]"); writeVerified(\`RoyalMaps[\${i}][11]\`, 0); readGgaEntries("Lv0");
        const row = { writePath: \`UpgVault[\${i}]\`, levelsPath: "Atoms", definitionsPath: "UpgradeVault" };
        const EQUIPPED_MAIN_PATH = "EquipmentOrder[0]";
    `);
    assert.deepEqual([...names].sort(), [
        "behavior:runLater",
        "class:scripts.ActorEvents_189",
        "clist:CompanionDB",
        "clist:SlabItemSort",
        "clist:UpgradeVault",
        "firebase:playButton",
        "gga:Atoms",
        "gga:Cards",
        "gga:EquipmentOrder",
        "gga:Holes",
        "gga:Lv0",
        "gga:RoyalMaps",
        "gga:UpgVault",
        "method:_customBlock_AnvilProduceStats",
    ]);
});

test("names: a defineHook declaration names the game method, property or early class it hooks", () => {
    const names = namesInSource(`
        defineHook({ id: "core.reapply", target: () => firebase, method: "playButton" }, (base) => base);
        defineHook({ id: "wide.gems", target: () => gga, property: "GemsOwned" }, { set: (value) => value });
        defineHook({ id: "minigame", target: () => events(229).prototype, method: "init" }, (base) => base);
        defineHook({ id: "storage", early: "scripts.ActorEvents_203", method, around: true }, (call) => call());
    `);
    assert.deepEqual([...names].sort(), [
        "class:scripts.ActorEvents_203",
        "class:scripts.ActorEvents_229",
        "firebase:playButton",
        "gga:GemsOwned",
    ]);
});

// The re-pin for game version 145 dropped names the code only passes on through lists (#495, #497).
test("names: a list under a // game names: comment counts, each string's leading name", () => {
    const names = namesInSource(`
        const lists = await Promise.all(
            // game names: clist
            ["HolesInfo[20]", 'HolesBuildings', \`Cosmo[\${g}]\`].map((path) => readCList(path))
        );
        // game names: gga
        // prettier-ignore
        const KEYS = [
            "StarSignsUnlocked", "Tess's",
        ];
        /* game names: gga
        const OLD = ["Gone"]; */
    `);
    assert.deepEqual([...names].sort(), [
        "clist:Cosmo",
        "clist:HolesBuildings",
        "clist:HolesInfo",
        "gga:StarSignsUnlocked",
        "gga:Tess",
    ]);
    const bad = /needs a list of strings right below it/;
    const fails = (text, why) => assert.throws(() => namesInSource(text), bad, why);
    assert.throws(() => namesInSource('// game names: clist\nconst x = [list, "A"];', "a.js"), /^Error: a\.js: /);
    fails('// game names: clist\nconst x = [list, "A"];', "not only strings");
    fails('// game names: cList\nconst x = ["A"];', "an unknown kind");
    fails('// game names: method\nconst x = ["scripts.ActorEvents_340._event_1sec"];', "a kind with dotted names");
    fails('// Game names: clist\nconst x = ["A"];', "a misspelled marker");
    fails('// game names: gga\nconst x = keys();\nconst labels = ["Save"];', "a list further down");
    const start = Date.now();
    fails(`// game names: gga\nconst x = [${'"A"  '.repeat(30)}, y];`, "strings with no commas");
    assert.ok(Date.now() - start < 1000, "a broken list fails fast");
});

test("names: event methods are collected, and a hooked one is named with its class", () => {
    const names = namesInSource(`
        menu._customEvent_PostOfficeIMG(); shout("_customEvent_RG_Stuff");
        defineHook({ id: "a", target: () => events(498).prototype, method: "_customEvent_DungeonStuffsZ" }, f);
        defineHook({ id: "b", early: "scripts.ActorEvents_340", method: "_event_1sec" }, f);
        for (const method of ["init", "_event_STORAGECHEST"]) {
            // Around: a comment between the loop and the hook.
            defineHook({ id: "c", early: "scripts.ActorEvents_116", method, around: true }, f);
        }
        for (const method of ["_event_Updating"]) {
            defineHook({ id: "d", target: () => events(91).prototype, method }, f);
        }
    `);
    for (const n of [
        "method:_customEvent_PostOfficeIMG",
        "method:_customEvent_RG_Stuff",
        "method:scripts.ActorEvents_498._customEvent_DungeonStuffsZ",
        "method:scripts.ActorEvents_340._event_1sec",
        "method:scripts.ActorEvents_116._event_STORAGECHEST",
        "method:scripts.ActorEvents_91._event_Updating",
    ]) {
        assert.ok(names.has(n), n);
    }
});

test("names: a hooked method is named with its class whatever order the hook's keys are in", () => {
    const names = namesInSource(`
        defineHook({ id: "a", method: "_event_3", early: "scripts.ActorEvents_312" }, f);
        defineHook({ method: "_customEvent_X", id: "b", target: () => events(498).prototype }, f);
    `);
    assert.ok(names.has("method:scripts.ActorEvents_312._event_3"));
    assert.ok(names.has("method:scripts.ActorEvents_498._customEvent_X"));
});

test("names: a bare method name a hook also names with its class becomes the class's name", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "game-names-"));
    try {
        fs.mkdirSync(path.join(dir, "src/cheats"), { recursive: true });
        fs.mkdirSync(path.join(dir, "src/ui"));
        fs.writeFileSync(path.join(dir, "src/cheats/helper.js"), "menu._customEvent_anotherThing();");
        fs.writeFileSync(
            path.join(dir, "src/cheats/hook.js"),
            'defineHook({ id: "x", target: () => events(481).prototype, method: "_customEvent_anotherThing" }, f);'
        );
        const names = collectNames(dir);
        assert.equal(names.has("method:_customEvent_anotherThing"), false);
        assert.deepEqual([...names.get("method:scripts.ActorEvents_481._customEvent_anotherThing")].sort(), [
            "src/cheats/helper.js",
            "src/cheats/hook.js",
        ]);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("names: comments, imports, class names and the injector's own names don't count", () => {
    const names = namesInSource(`
        import { thing } from "./gga.js";
        /** Reads gga.Atoms[b] */
        // re-called from firebase.js
        const url = "https://example.com//gga.Fake";
        behavior = context["com.stencyl.behavior.Script"];
        if (gga.Holes[11]._isPatched) {}
        const config = { path: "cheatConfig" };
        const p = \`gga.\${path}\`;
    `);
    assert.deepEqual([...names], ["gga:Holes"]);
});

const GAME = [
    'A["scripts.ActorEvents_579"]=m;',
    'm._customBlock_Gallery=\nfunction(d,b){if("GalleryBonusSystemON"==d)return b.h.Cards;return "}"}',
    "c.runLater=function(e,t){return e+t};",
    'q.h.OptionsListAccount=[];var z="SlabItemSort";',
    "u.messageQueue=[];u.CAP=32;",
].join("");

test("game lookup: each kind, including a line break between = and function", () => {
    for (const n of [
        "class:scripts.ActorEvents_579",
        "method:_customBlock_Gallery",
        "behavior:runLater",
        "gga:OptionsListAccount",
        "clist:SlabItemSort",
        "firebase:messageQueue",
    ]) {
        assert.ok(inGame(GAME, n), n);
    }
    assert.equal(inGame(GAME, "method:_customBlock_Missing"), false);
    assert.equal(inGame(GAME, "class:scripts.ActorEvents_1"), false);
    assert.equal(inGame(GAME, "firebase:CAP"), false, "a number it keeps isn't a list");
});

test("fingerprint: the whole function, braces inside strings skipped", () => {
    assert.equal(
        functionSource(GAME, "_customBlock_Gallery"),
        '{if("GalleryBonusSystemON"==d)return b.h.Cards;return "}"}'
    );
    assert.equal(fingerprint(GAME, "_customBlock_Missing"), null);
});

test("fingerprint: ignores the minifier renaming, sees real changes", () => {
    const before = fingerprint(GAME, "_customBlock_Gallery");
    const renamed = GAME.replace(
        'function(d,b){if("GalleryBonusSystemON"==d)return b.h',
        'function(Na,e){if("GalleryBonusSystemON"==Na)return e.h'
    );
    assert.equal(fingerprint(renamed, "_customBlock_Gallery"), before);
    assert.notEqual(
        fingerprint(GAME.replace("GalleryBonusSystemON", "GalleryBonusSystemOFF"), "_customBlock_Gallery"),
        before
    );
    assert.notEqual(fingerprint(GAME.replace("b.h.Cards", "b.h.Cards2"), "_customBlock_Gallery"), before);
});

// Game version 145: 8 of the 35 functions the watch flagged had only moved line breaks (#491).
test("fingerprint: a line break the minifier moved isn't a change", () => {
    const before = fingerprint(GAME, "_customBlock_Gallery");
    const moved = (from, to) => fingerprint(GAME.replace(from, to), "_customBlock_Gallery");
    assert.equal(moved("==d)return b.h", "==d)\nreturn b.h"), before, "between a bracket and a word");
    assert.equal(moved("return b.h", "return\nb.h"), before, "between two words, where it stands for a space");
    assert.equal(moved("Cards;return", "Cards;\r\n  return"), before, "with the whitespace around it");
    assert.notEqual(moved("return b.h", "returnb.h"), before, "a space that goes away is still a change");
    const plus = (code) => fingerprint(GAME.replace("return b.h.Cards", code), "_customBlock_Gallery");
    assert.equal(plus("return d+\n+b"), plus("return d+ +b"), "between + and +, where it stands for a space");
    assert.notEqual(plus("return d+ +b"), plus("return d++b"));
});

// Two classes that both define _event_3 in their prototype, the way the game's code does.
const EVENTS = [
    'A["scripts.ActorEvents_232"]=ga;ga.__name__="scripts.ActorEvents_232";ga.prototype=E(oa.prototype,{',
    '_event_3:function(){return this._GenINFO[1]},_customEvent_PostOfficeIMG:function(d){return d+"}"}});',
    'A["scripts.ActorEvents_312"]=ka;ka.__name__="scripts.ActorEvents_312";ka.prototype=E(oa.prototype,{',
    "_DummyText:null,Shop_event_9:function(){return 0},_event_3:\nfunction(d,b){return this._GenINFO[2]}});",
].join("");

test("game lookup: event methods, a class's own one found in that class", () => {
    assert.ok(inGame(EVENTS, "method:_customEvent_PostOfficeIMG"));
    assert.ok(inGame(EVENTS, "method:scripts.ActorEvents_312._event_3"));
    assert.equal(inGame(EVENTS, "method:scripts.ActorEvents_312._customEvent_PostOfficeIMG"), false);
    assert.equal(inGame(EVENTS, "method:scripts.ActorEvents_1._event_3"), false);
    assert.equal(inGame(EVENTS, "method:_event_9"), false, "a longer name ending in it isn't it");
    assert.equal(
        inGame(`${EVENTS}x={_customBlock_Gone:function(){}};`, "method:_customBlock_Gone"),
        false,
        "a static block is only k._customBlock_X=function"
    );
    assert.equal(functionSource(EVENTS, "_customEvent_PostOfficeIMG"), '{return d+"}"}');
    assert.equal(functionSource(EVENTS, "scripts.ActorEvents_312._event_3"), "{return this._GenINFO[2]}");
});

test("fingerprint: a class's event method changes only with that class's code", () => {
    const before = fingerprint(EVENTS, "scripts.ActorEvents_312._event_3");
    assert.equal(fingerprint(EVENTS.replace("_GenINFO[1]", "_GenINFO[7]"), "scripts.ActorEvents_312._event_3"), before);
    assert.notEqual(
        fingerprint(EVENTS.replace("_GenINFO[2]", "_GenINFO[7]"), "scripts.ActorEvents_312._event_3"),
        before
    );
});

test("check: a name that isn't in the pinned list is reported", () => {
    const names = new Map([
        ["gga:Holes", new Set(["a.js"])],
        ["gga:NewThing", new Set(["b.js"])],
    ]);
    assert.deepEqual(unknownNames(names, { names: { gga: ["Holes"] } }), ["gga:NewThing"]);
    assert.deepEqual(unknownNames(new Map([["gga:Holes", new Set()]]), { names: { gga: ["Holes"] } }), []);
});

test("watch: finds the game's code through the site's Play link", async () => {
    const pages = {
        "https://www.legendsofidleon.com/":
            '<link href="/app-1.js"><script src="/component---src-pages-index-js-2.js">',
        "https://www.legendsofidleon.com/app-1.js": "no links here",
        "https://www.legendsofidleon.com/component---src-pages-index-js-2.js":
            'createElement("a",{className:"SubtleLink PlayButton",href:"/ytGl5oc/"},"Play for Free")',
    };
    assert.equal(await findWebGameUrl(async (url) => pages[url]), "https://www.legendsofidleon.com/ytGl5oc/N.js");
    pages["https://www.legendsofidleon.com/component---src-pages-index-js-2.js"] = "redesigned";
    await assert.rejects(
        findWebGameUrl(async (url) => pages[url]),
        /No Play link found/
    );
});

const PINNED = {
    fingerprints: { _customBlock_Gallery: fingerprint(GAME, "_customBlock_Gallery"), runLater: null },
};
const NAMES = new Map([
    ["method:_customBlock_Gallery", new Set(["src/cheats/hooks/events579.js"])],
    ["gga:OptionsListAccount", new Set(["src/ui/a.js"])],
]);

test("watch: a version that matches opens nothing", () => {
    const off = compare(NAMES, PINNED, GAME);
    assert.deepEqual(off, { missing: [], changed: [] });
    assert.equal(watchIssue(off, { sha256: "a".repeat(64) }, NAMES), null);
});

test("watch: missing names and changed functions are listed with their files", () => {
    const game = GAME.replace("q.h.OptionsListAccount", "q.h.OptionsListAccount2").replace("b.h.Cards", "b.h.Cards2");
    const off = compare(NAMES, PINNED, game);
    assert.deepEqual(off, { missing: ["gga:OptionsListAccount"], changed: ["_customBlock_Gallery"] });
    const issue = watchIssue(off, { sha256: "0123456789abcdef", lastModified: "Sun, 01 Nov 2026 23:16:58 GMT" }, NAMES);
    assert.equal(issue.title, "Game update 2026-11-01 (0123456789ab): 1 missing game name, 1 changed game function");
    assert.deepEqual(issue.labels, ["known-problem"], "lumbot tells players about known-problem issues");
    assert.match(issue.body, /- `gga:OptionsListAccount` in src\/ui\/a\.js/);
    assert.match(issue.body, /- `_customBlock_Gallery`/);
});

test("watch: one issue per game version, never a duplicate", async () => {
    const titles = [];
    const github = {
        issueTitles: () => titles,
        openIssue: ({ title }) => (titles.push(title), `#${titles.length}`),
    };
    const broken = GAME.replace("q.h.OptionsListAccount", "q.h.Renamed");
    const load = async () => ({ text: broken, meta: { sha256: "feedfacecafe0000" } });
    const logs = [];
    const run = () => watch({ names: NAMES, pinned: PINNED, source: "x", load, github, log: (m) => logs.push(m) });
    await run();
    await run();
    assert.equal(titles.length, 1);
    assert.deepEqual(logs, ["Opened #1", "Already reported: feedfacecafe"]);
});

test("watch: a game file that can't be loaded fails the run", async () => {
    const load = async () => {
        throw new Error("https://www.legendsofidleon.com/ytGl5oc/N.js: HTTP 404");
    };
    await assert.rejects(watch({ names: NAMES, pinned: PINNED, source: "x", load, github: {} }), /HTTP 404/);
});
