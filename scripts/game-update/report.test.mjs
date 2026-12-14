import assert from "node:assert/strict";
import test from "node:test";
import { pickKept } from "./kept-code.mjs";
import { injectorFacts, report, shiftOf } from "./report.mjs";

// Two tiny builds with the kinds of change v144 -> v145 had: a save key, save list rows, an Account Options index, a
// gem pack, a list row inserted in the middle, a longer list, a changed hooked function, a new list and function.
const OLD = [
    'else if(144>=c.asNumber(a.engine.getGameAttribute("OptionsListAccount")[241]))f();',
    'w.addSaveEntry("Cards");',
    'x=a.engine.getGameAttribute("Research")[7];',
    'y=a.engine.getGameAttribute("OptionsListAccount")[334]>b.length;',
    '"ban_o"==b[2]?1!=a.engine.getGameAttribute("BundlesReceived").h.ban_o&&2<=m._customBlock_OpenInvSpace()&&g():0;',
    'k.CardSets=function(){return[["A",1],["B",2],["C",3],["_",0]]};',
    'k.Research=function(){return[["m1","m2"]]};',
    'm._customBlock_Gallery=function(d,b){if("Cards"==d)return b+1;return 0};',
].join("\n");
const NEW = [
    'else if(145>=c.asNumber(a.engine.getGameAttribute("OptionsListAccount")[241]))f();',
    'w.addSaveEntry("Cards");w.addSaveEntry("ResFund");',
    'x=a.engine.getGameAttribute("Research")[7];x=a.engine.getGameAttribute("Research")[19];',
    'y=a.engine.getGameAttribute("OptionsListAccount")[334]>b.RANDOlist[104].length;',
    'z=a.engine.getGameAttribute("OptionsListAccount")[670];',
    '"ban_o"==b[2]?1!=a.engine.getGameAttribute("BundlesReceived").h.ban_o&&2<=m._customBlock_OpenInvSpace()&&g():',
    '"ban_p"==b[2]?1!=a.engine.getGameAttribute("BundlesReceived").h.ban_p&&2<=m._customBlock_OpenInvSpace()&&g():0;',
    'k.CardSets=function(){return[["A",1],["N",9],["B",2],["C",3]]};',
    'k.Research=function(){return[["m1","m2","m3"]]};',
    'k.OreMunch=function(){return[["Sparkie",100]]};',
    'm._customBlock_Gallery=function(d,b){if("Cards"==d)return b+2;return 0};',
    "m._customBlock_OreMunch=function(d){return d};",
].join("\n");
const FACTS = {
    pinned: { names: { clist: ["CardSets", "Research"] }, fingerprints: { _customBlock_Gallery: "0" } },
    bundleSlots: new Map([["ban_o", 2]]),
    packNames: new Set(["ban_o"]),
    schema: { 334: { name: "Grimoire - knockout! stacks" } },
};

test("report: the summary names each kind of change", () => {
    const { summary, files } = report(OLD, NEW, FACTS);
    assert.match(summary, /^# Game update report: v144 -> v145/);
    assert.match(summary, /- New save keys: ResFund\n/);
    assert.match(summary, /reads for the first time: Research\[19\]\n/);
    assert.match(summary, /- New Account Options indexes: 670 \(not in the schema\)\n/);
    assert.match(summary, /- Account Options read in new places \(check the schema text\): 334\n/);
    assert.match(files["options.md"], /### 334: "Grimoire - knockout! stacks"/);
    assert.match(
        summary,
        /- Gem packs: 1 -> 2\. ban_p is new \(2 slots\); ban_p: the injector's bundleSlots says 0, the game 2/
    );
    assert.match(summary, /ban_p has no name in constants\.js/);
    assert.match(summary, /- New lists: OreMunch\n/);
    assert.match(
        summary,
        /CardSets \(injector\): 1 row inserted at CardSets\[1\], the rows after it moved \(4 -> 4 rows\)/
    );
    assert.match(summary, /Research \(injector\): Research\[0\] 2 -> 3 rows/);
    assert.match(summary, /- Hooked functions changed \(1 of 1\): _customBlock_Gallery\n/);
    assert.match(summary, /- New _customBlock_ functions: _customBlock_OreMunch\n/);
    assert.match(files["funcs/_customBlock_Gallery.diff"], /^-.*1;$/m);
    assert.match(files["funcs/_customBlock_Gallery.diff"], /^\+.*2;$/m);
    assert.equal(summary, files["summary.md"]);
});

test("report: the same build twice has nothing to report", () => {
    const { summary } = report(OLD, OLD, FACTS);
    assert.match(summary, /- New save keys: \(none\)\n/);
    assert.match(summary, /- Changed lists \(0\):\n/);
    assert.match(summary, /- Gem packs: 1 -> 1\. No changes\./);
    assert.match(summary, /- Hooked functions changed \(0 of 1\): \(none\)/);
});

test("report: a pack whose count the injector raises on purpose isn't flagged until the game changes it", () => {
    const facts = { ...FACTS, bundleSlots: new Map([["ban_o", 3]]) };
    assert.match(report(OLD, OLD, facts).summary, /Gem packs: 1 -> 1\. No changes\./);
    const fewer = NEW.replace("h.ban_o&&2<=", "h.ban_o&&1<=");
    assert.match(
        report(OLD, fewer, facts).summary,
        /ban_o needs 1 slot, was 2; ban_o: the injector's bundleSlots says 3/
    );
});

test("report: reads the injector's facts from the repo", () => {
    const facts = injectorFacts();
    assert.equal(facts.bundleSlots.get("ban_p"), 2);
    assert.ok(facts.packNames.has("bun_a"));
    assert.ok(facts.pinned.game.version >= 145);
    assert.ok(facts.schema["241"]);
});

test("shift: rows put in or taken out in the middle, with or without a placeholder at the end", () => {
    assert.deepEqual(shiftOf([1, 2, 3], [1, 9, 2, 3]), { at: 1, k: 1 });
    assert.deepEqual(shiftOf([1, 9, 2, 3], [1, 2, 3]), { at: 1, k: -1 });
    // CardSets in v145: the length stays, the placeholder at the end is used up.
    assert.deepEqual(shiftOf([1, 2, 3, "_"], [1, 9, 2, 3]), { at: 1, k: 1 });
    assert.deepEqual(shiftOf([1, 2, 3], [1, 7, 8, 2, 3]), { at: 1, k: 2 });
    assert.deepEqual(shiftOf([1, 2], [1, 2, 3]), null, "added at the end: nothing moved");
    assert.equal(shiftOf([1, 2, 3], [1, 5, 3]), null, "a changed value isn't a shift");
});

test("kept code: keeps a code once, and the code before it is the newest other kept one", () => {
    const a = (name, created_at, more = {}) => ({
        name,
        created_at,
        expired: false,
        run: 1,
        branch: "master",
        ownRepo: true,
        ...more,
    });
    const artifacts = [
        a("game-code-v144-aaaaaaaaaaaa", "2026-12-01T00:00:00Z"),
        a("pr-summary", "2026-12-14T00:00:00Z"),
        a("game-code-v145-bbbbbbbbbbbb", "2026-12-13T21:20:00Z"),
        a("game-code-v143-cccccccccccc", "2026-12-10T00:00:00Z", { expired: true }),
    ];
    assert.deepEqual(pickKept(artifacts, "game-code-v146-dddddddddddd", "master"), {
        keep: true,
        previous: artifacts[2],
    });
    assert.deepEqual(pickKept(artifacts, "game-code-v145-bbbbbbbbbbbb", "master"), {
        keep: false,
        previous: artifacts[0],
    });
    // An expired copy is gone: keep the code again.
    assert.equal(pickKept(artifacts, "game-code-v143-cccccccccccc", "master").keep, true);
    assert.deepEqual(pickKept([], "game-code-v145-bbbbbbbbbbbb", "master"), { keep: true, previous: null });
});

test("kept code: copies from another branch or a fork's pull request don't count", () => {
    const a = (name, created_at, more) => ({
        name,
        created_at,
        expired: false,
        run: 1,
        branch: "master",
        ownRepo: true,
        ...more,
    });
    const real = a("game-code-v145-bbbbbbbbbbbb", "2026-12-13T00:00:00Z", {});
    const artifacts = [
        real,
        a("game-code-v999-ffffffffffff", "2026-12-14T00:00:00Z", { ownRepo: false }),
        a("game-code-v998-eeeeeeeeeeee", "2026-12-14T01:00:00Z", { branch: "ci/try" }),
    ];
    assert.deepEqual(pickKept(artifacts, "game-code-v146-dddddddddddd", "master"), { keep: true, previous: real });
    assert.equal(pickKept(artifacts, "game-code-v999-ffffffffffff", "master").keep, true);
});

test("shift: one equal row after a change isn't enough to call it a shift", () => {
    assert.equal(shiftOf([1, 2, "X"], [1, "X", "Y"]), null);
});

test("report: an odd monster definition is kept as text instead of stopping the report", () => {
    const monster = (v) => `d.addNewMonster("Frog",{Name:"Frog",Damages:${v}});`;
    const { files } = report(`${OLD}\n${monster("1")}`, `${NEW}\n${monster("q.foo")}`, FACTS);
    assert.match(
        files["monsters.md"],
        /\*\*Frog\*\* \(Frog\): Damages: 1 -> \(none\); unreadable: \(none\) -> \{Name:"Frog",Damages:q\.foo\}/
    );
});

test("report: a line break between + and + isn't a change; a hooked second definition counts as hooked", () => {
    assert.match(
        report(OLD, OLD.replace("return b+1", "return b+ +1"), FACTS).summary,
        /Hooked functions changed \(1 of 1\)/
    );
    assert.match(
        report(OLD.replace("return b+1", "return b+ +1"), OLD.replace("return b+1", "return b+\n+1"), FACTS).summary,
        /Hooked functions changed \(0 of 1\)/
    );
    const old = `${OLD}\nm._customBlock_Gallery=function(d){return d};`;
    const second = report(old, old.replace("return d}", "return d+1}"), FACTS);
    assert.match(second.summary, /Hooked functions changed \(1 of 1\): _customBlock_Gallery#2/);
    assert.ok(second.files["funcs/_customBlock_Gallery_2.diff"]);
});
