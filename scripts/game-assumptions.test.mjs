import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ASSUMPTIONS, PINS_PATH, checkAssumptions, indexedRows, rowPin } from "./game-assumptions.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// A tiny game: two cList lists, the cloud save and two gem packs (free slots, items, and a starter pack's cape), as the minified code has them.
const GAME = [
    'a.CardStuff=function(){return[[["Copper","A0"]],[["Iron","X0"]]]};',
    'a.Research=function(){return[["r0"],["r1","x","y"],["r2"]]};',
    'k._customBlock_CloudSAVE=function(){var b=a.engine.getGameAttribute("Cards");b=a.engine.getGameAttribute("DummyList");',
    'b=a.engine.getGameAttribute("ResFund")};',
    'c="ban_p"==b[2]?1!=a.engine.getGameAttribute("BundlesReceived").h.ban_p&&2<=\nq._customBlock_OpenInvSpace()&&',
    '(v._customBlock_GiveItem("CardPack1", 4,new l),v._customBlock_GiveItem("CardPack1",2,new l),a.engine.getGameAttribute("BundlesReceived").h.ban_p=1):',
    '"bon_w"==b[2]?1!=a.engine.getGameAttribute("BundlesReceived").h.bon_w&&(a.engine.getGameAttribute("EquipmentOrder")[0][12]="EquipmentCape10",a.engine.getGameAttribute("BundlesReceived").h.bon_w= 1):',
    '"bun_a"==b[2]?1!=a.engine.getGameAttribute("BundlesReceived").h.bun_a&&0;',
].join("\n");
const none = { pins: {}, rows: new Map() };

test("assumptions: a changed count, a shorter list and an unreadable list are each named with their place", () => {
    const readGone = () => {
        throw new Error("cList.Gone isn't in the game's code as a list");
    };
    const assumptions = [
        { where: "a.js", what: "regions", actual: () => 2, expected: 2 },
        { where: "b.js", what: "regions again", actual: () => 3, expected: 2 },
        { where: "c.js", what: "missions", actual: () => 33, expected: 34, atLeast: true },
        { where: "d.js", what: "more missions", actual: () => 35, expected: 34, atLeast: true },
        { where: "e.js", what: "gone", actual: () => readGone(), expected: 1 },
    ];
    assert.deepEqual(checkAssumptions(GAME, { assumptions, ...none }), [
        "- b.js: regions again: the injector expects 2, the game has 3",
        "- c.js: missions: the injector expects at least 34, the game has 33",
        "- e.js: gone: couldn't read it (cList.Gone isn't in the game's code as a list)",
    ]);
});

test("assumptions: a long list and a map name only what changed", () => {
    const keys = Array.from({ length: 20 }, (_, i) => `K${i}`);
    const assumptions = [
        { where: "s.js", what: "keys", actual: () => [...keys, "New"], expected: keys.slice(1) },
        { where: "m.js", what: "slots", actual: () => ({ a: 1, b: 2 }), expected: { a: 1, c: 1 } },
        { where: "o.js", what: "same slots, other order", actual: () => ({ b: 2, a: 1 }), expected: { a: 1, b: 2 } },
    ];
    assert.deepEqual(checkAssumptions(GAME, { assumptions, ...none }), [
        "- s.js: keys: the game has [K0, New] that the injector doesn't",
        "- m.js: slots: b: the injector has none, the game 2; c: the injector has 1, the game none",
    ]);
});

test("assumptions: save keys and gem pack slots are read from the game's code and the injector's files", () => {
    const files = {
        "src/cheats/core/saveCopy.js": 'const SAVE_KEYS = [\n    "Cards", "Money",\n];',
        "src/cheats/helpers/bundles.js":
            "export const bundleSlots = {\n    ban_p: 1,\n    bon_w: 1,\n};\nconst bundleItems = {\n    ban_p: { CardPack1: 4 },\n    bon_w: { EquipmentCape10: 1 },\n};",
    };
    const assumptions = ASSUMPTIONS.filter((a) => /SAVE_KEYS|bundles\.js/.test(a.where));
    assert.deepEqual(checkAssumptions(GAME, { assumptions, ...none, src: (file) => files[file] }), [
        "- src/cheats/core/saveCopy.js (SAVE_KEYS): save keys a save copy keeps: the injector expects [Cards, Money], the game has [Cards, ResFund]",
        "- src/cheats/helpers/bundles.js (bundleSlots): free inventory slots each gem pack needs: ban_p: the injector has 1, the game 2",
        "- src/cheats/helpers/bundles.js (bundleItems): items each gem pack gives: ban_p: the injector has 4 CardPack1, the game 6 CardPack1",
    ]);
});

test("assumptions: Research still checks the magnifier row length when the game wraps after the comparison", () => {
    const assumptions = ASSUMPTIONS.filter((a) => a.where.includes("MAX_MAGNIFIERS"));
    const game =
        'if("MagnifiersOwned"==a)return Math.min(80,b);while(320>\nc.engine.getGameAttribute("Research")[5].length){}';
    const check = (text) => checkAssumptions(text, { assumptions, ...none });
    assert.deepEqual(check(game), []);
    assert.deepEqual(check(game.replace("\n", "")), []);
    assert.match(check(game.replace("320>", "324>"))[0], /the game has \[80, 324\]/);
});

test("assumptions: Sneaking checks the inventory range, level roll, gem collection and Double Gemstones", () => {
    const assumptions = ASSUMPTIONS.filter((a) => a.where.includes("hooks/sneaking.js"));
    assert.equal(assumptions.length, 1);
    const game = [
        'm._customBlock_Ninja=function(d){if("InvSpace"==d)return 39;',
        'if("GenerateItem"==d){if("Blank"==a.getGameAttribute("Ninja")[60+i][0]){',
        "x=c.randomFloat();r.h.NjaDN2=x;lv=Math.pow(c.asNumber(r.h.NjaDN2),2)*max;",
        "trash=c.asNumber(r.h.NjaDN2)<.8;}}};",
        'a.getGameAttribute("OptionsListAccount")[Math.round(233+\nparse(id,"NjGem",""))]+=1+m._customBlock_Ninja("NLbonuses",22,0)/100;',
    ].join("");
    const check = (text) => checkAssumptions(text, { assumptions, ...none });
    assert.deepEqual(check(game), []);
    for (const token of ["39", "60", "NjaDN2", "233", "22"]) {
        assert.equal(check(game.replace(token, "999")).length, 1, token);
    }
    assert.equal(check(game.replace("lv=", "early=r.h.NjaDN2;lv=")).length, 1);
    assert.equal(check(game.replace("trash=c.asNumber(r.h.NjaDN2)", "trash=other")).length, 1);
});

test("assumptions: the bags the game gives are read from Steam's code and the web game's, which quotes them", () => {
    const files = {
        "src/cheats/helpers/storageSlots.js": "const SHARED_BAGS = [20, 112];\nconst MERIT_BAGS = { 0: 1, 7: 5 };",
    };
    const assumptions = ASSUMPTIONS.filter((a) => /storageSlots/.test(a.where));
    const steam =
        'c.getGameAttribute("InvBagsUsed").h[20]=4;c.getGameAttribute("InvBagsUsed").h[112]=8;d[e].h.InvBagsUsed.h[0]=1;d[e].h.InvBagsUsed.h[7]=2;';
    assert.equal(assumptions.length, 2);
    for (const game of [steam, steam.replace(/\.h\[(\d+)\]/g, '.h["$1"]')])
        assert.deepEqual(checkAssumptions(game, { assumptions, ...none, src: (file) => files[file] }), []);
});

test("assumptions: a page's picture whose file or town name the game renamed is named", () => {
    const pictures = ASSUMPTIONS.filter((a) => /PAGE_FILES|TOWN\b/.test(a.where));
    assert.equal(pictures.length, 2);
    const src = () =>
        'const PAGE_FILES = ("Pigbank " + "DG_Gift0").split(" ");\nconst BACKGROUNDS = ["6bg"];\nconst TOWN = {\n A: "Doggy Weekly1",\n B: "bs",\n};';
    const files = "y5:assets%2Fdata%2FPigbank.pngR1y6:assets%2Fdata%\n2FDG_Gift0.pngR1y3:assets%2Fdata%2F6bg.png";
    const code = 'if("Doggy"==a)b="Weekly"+c;d("bs")';
    const check = (game) => checkAssumptions(game, { assumptions: pictures, pins: {}, rows: new Map(), src });
    assert.deepEqual(check(files + code), []);
    const renamed = check((files + code).replace("6bg", "66bg").replace('"bs"', '"bsNew"'));
    assert.equal(renamed.length, 2);
    assert.match(renamed[0], /the game has \[Pigbank, DG_Gift0\]/);
    assert.match(renamed[1], /the game has \[Doggy, Weekly1\]/);
});

test("assumptions: a list row read by place is flagged when a row put in before it moves it", () => {
    const pin = '["r1","x","y"]';
    assert.equal(rowPin(GAME, "Research[1]"), pin);
    const rows = new Map([["Research[1]", new Set(["src/ui/pages/x.js"])]]);
    const moved = GAME.replace('[["r0"],', '[["r0"],["inserted"],');
    const grown = GAME.replace('["r1","x","y"]', '["r1","x","y","z"]');
    assert.deepEqual(checkAssumptions(GAME, { assumptions: [], pins: { "Research[1]": pin }, rows }), []);
    assert.deepEqual(checkAssumptions(grown, { assumptions: [], pins: { "Research[1]": pin }, rows }), []);
    assert.deepEqual(checkAssumptions(moved, { assumptions: [], pins: { "Research[1]": pin }, rows }), [
        '- src/ui/pages/x.js: cList.Research[1] started with ["r1","x","y"], now ["inserted"]: a row put in or taken out before it moves it',
    ]);
});

test("assumptions: every expectation read from the injector's files still reads (no game needed)", () => {
    for (const a of ASSUMPTIONS) {
        if (typeof a.expected === "function")
            assert.doesNotThrow(() => a.expected((file) => fs.readFileSync(path.join(ROOT, file), "utf8")), a.where);
    }
});

test("assumptions: the Rift task list stays visible to the pin scanner", () => {
    assert.ok(indexedRows().get("RiftStuff[4]")?.has("src/cheats/hooks/gameAttributes.js"));
});

test("assumptions: Sneaking reads a wrapped slot formula and a symbol level cap with or without an integer cast", () => {
    const symbols = ASSUMPTIONS.find((a) => a.where.includes("SYMBOL_MOST"));
    for (const cast of ["", "|0"]) {
        const game =
            'if("ItemIDtoSymbolLVID"==d)return 60>\nb?b:0;list[f("ItemIDtoSymbolLVID",this._DN2,0)' +
            cast +
            "]=Math.min(8,level+1)";
        const [, cap, , slot] = symbols.actual(game);
        assert.equal(cap, "8");
        assert.equal(slot, "60>slot?slot:0");
    }
});

test("assumptions: every list row the code reads by place is pinned", () => {
    const pinned = JSON.parse(fs.readFileSync(PINS_PATH, "utf8")).rows;
    const unpinned = [...indexedRows().keys()].filter((row) => !(row in pinned));
    assert.deepEqual(unpinned, [], "run: node scripts/game-assumptions.mjs pin [N.js]");
});

test("assumptions: the command exits 1 with a readable list when something no longer holds", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "game-assumptions-"));
    const file = path.join(dir, "N.js");
    fs.writeFileSync(file, GAME);
    try {
        execFileSync(process.execPath, [path.join(ROOT, "scripts", "game-assumptions.mjs"), file], {
            encoding: "utf8",
            stdio: "pipe",
        });
        assert.fail("exited 0");
    } catch (err) {
        assert.equal(err.status, 1);
        assert.match(
            err.stderr,
            /game assumptions don't hold for N\.js:\n- src\/cheats\/core\/saveCopy\.js \(SAVE_KEYS\)/
        );
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
