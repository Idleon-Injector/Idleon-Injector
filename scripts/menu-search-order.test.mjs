// The order of the search's answers, the one way each of them reads, and the typos it forgives.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo } from "./known-bugs/index.mjs";
import { nameOf, wholeMenu } from "./menu-search-finds.mjs";

const { searchMenu } = await importRepo("src/ui/menu/menuModel.js");
const { linesToEntries } = await importRepo("src/ui/menu/pageLines.js");
const menu = await wholeMenu();
const search = (query, entries = menu, most = 60) => searchMenu(entries, query, null, most);
const read = ({ name, where }) => `${name} / ${where}`;

const place = (label, where = "World 1", words = [], target = {}) => ({
    label,
    where,
    words,
    target: { world: 1, page: label.toLowerCase(), ...target },
});
const world = { id: 7, label: "World 7" };
const pageOf = (system, tab) => ({ id: `w7.${tab ?? system}`.toLowerCase(), system, tab });
const linesOf = (lines, page, pages = [page]) =>
    linesToEntries(lines, { world, system: { name: page.system, pages }, page });

test("the order is how it was found: its name, the start of it, a word of it, other words, then descriptions", () => {
    const entries = [
        { ...place("Described"), description: "More glow for everyone" },
        place("Other", "World 1", ["Glowworm"]),
        place("Afterglow"),
        place("Lamp glow"),
        place("Glow stick"),
        place("Glow"),
        place("After"),
    ];
    assert.deepEqual(
        search("glow", entries).map(({ name }) => name),
        ["Glow", "Glow stick", "Lamp glow", "Afterglow", "Other", "Described"]
    );
    assert.deepEqual(
        search("glow", entries).map(({ mentions }) => mentions),
        [false, false, false, false, false, true]
    );
    assert.deepEqual(
        search("arrange", [place("Arrange"), place("Range")]).map(({ name }) => name),
        ["Arrange"]
    );
    assert.ok(
        !search("range", [place("Arrange"), place("Range")]).some(({ name }) => name === "Arrange"),
        "letters in the middle of another word are no name"
    );
});

test("with enough real hits what only mentions the words is left out", () => {
    const named = Array.from({ length: 7 }, (_, i) => place(`Glow ${i}`));
    const entries = [...named, { ...place("Described"), description: "More glow" }];
    assert.equal(search("glow", entries).length, 7);
    assert.equal(search("glow", entries.slice(1)).length, 7, "one less, and it has room");
});

test("another full name for a thing counts like the start of its name, one that many share doesn't", () => {
    const shared = ["Stamps", "Forge", "Pets"].map((label) => place(label, "World 1", ["Shop"]));
    const entries = [...shared, place("Orion", "Account", ["Owl"]), place("Night owl"), place("Shop floor")];
    assert.deepEqual(
        search("owl", entries).map(({ name }) => name),
        ["Orion", "Night owl"]
    );
    assert.equal(search("shop", entries)[0].name, "Shop floor");
});

test("a page isn't listed for its other words when what stands on it is, and comes first by its own name", () => {
    const part = {
        ...place("Lumi balance", "World 7 › Menagerie"),
        target: { world: 7, page: "m", part: "Lumi balance" },
    };
    const entries = [place("Menagerie", "World 7", ["Lumi balance", "Luminous"]), part];
    assert.deepEqual(
        search("lumi", entries).map(({ name }) => name),
        ["Lumi balance"]
    );
    assert.equal(search("menagerie", entries)[0].name, "Menagerie");
    assert.deepEqual(
        search("lumi", entries.slice(0, 1)).map(({ name }) => name),
        ["Menagerie"],
        "alone it is the way there"
    );
});

test("a line goes by its name, or by what it gives when that is what was typed", () => {
    const kid = pageOf("Coral Reef", "Coral Kid");
    const lines = [
        ...linesOf(
            [
                ["Lumi Gain", "Boosts your Lumi hourly gain over at the Luminous Menagerie by a massive"],
                ["Golden Sixes", "Drop Rate %"],
            ],
            kid,
            [kid, pageOf("Coral Reef", "Reef")]
        ),
        ...linesOf([["Timmy", "LV"]], pageOf("Gaming")),
    ];
    assert.deepEqual(search("lumi", lines).map(read), ["Lumi Gain / World 7 › Coral Reef › Coral Kid"]);
    assert.deepEqual(search("golden", lines).map(read), ["Golden Sixes / World 7 › Coral Reef › Coral Kid"]);
    assert.deepEqual(search("drop rate", lines).map(read), [
        "Drop Rate % / World 7 › Coral Reef › Coral Kid › Golden Sixes",
    ]);
    assert.deepEqual(search("timmy", lines).map(read), ["Timmy / World 7 › Gaming"]);
});

test("lines with one name don't fill the list: the third comes after the other names", () => {
    const vials = linesOf(
        [["A", "Drop Rate"], ["B", "Drop Rate"], ["C", "Drop Rate"], ["Drop Rate Party"]],
        pageOf("Vials")
    );
    assert.deepEqual(
        search("drop rate", vials).map(({ name, where }) => `${name} ${where.split(" › ")[2] ?? ""}`.trim()),
        ["Drop Rate A", "Drop Rate B", "Drop Rate Party", "Drop Rate C"]
    );
});

test("every answer reads the same: a name, and under it only where it is", () => {
    const TOP = /^(Account|World [1-7]|Classes|Automation|Cheats|Settings|Advanced|History)( › [^›]+)*$/;
    for (const entry of menu) {
        const name = entry.name ?? entry.label;
        const own = entry.command || entry.target.setting || name;
        assert.ok(name.trim(), own);
        // The sidebar's own lines ("World 1", "Support") are in the menu itself.
        assert.ok(entry.where === "" || TOP.test(entry.where), `${own}: ${entry.where}`);
        assert.ok(!/ · |matches|On this page/.test(entry.where), `${own}: ${entry.where}`);
    }
    for (const query of ["lumi", "copper", "damage", "unlock", "max", "stamps", "talent points", "drop"])
        for (const hit of search(query)) {
            assert.ok(hit.name, query);
            assert.ok(hit.where === "" || TOP.test(hit.where), `${query}: ${read(hit)}`);
        }
});

test("no two answers read the same", () => {
    const seen = new Map();
    for (const entry of menu) {
        const line = read({ name: entry.name ?? entry.label, where: entry.where });
        const own = entry.command || entry.target.setting || JSON.stringify(entry.target);
        // The game has several maps, cards and unnamed slots of one name.
        if (entry.target.bonus !== undefined || (entry.target.fill && !/^(bags|chests) /.test(own))) continue;
        assert.ok(!seen.has(line), `${line}: ${own} and ${seen.get(line)}`);
        seen.set(line, own);
    }
});

test("everything is found by its own name, a page and its tabs among the first", () => {
    const named = new Map();
    for (const entry of menu) {
        if (entry.target.fill || entry.kind === "Option") continue;
        for (const name of new Set([entry.name ?? entry.label, entry.command].filter(Boolean)))
            named.set(name, [...(named.get(name) ?? []), entry]);
    }
    const own = ({ command, target }) => command || JSON.stringify(target);
    const lost = [];
    for (const [name, entries] of named) {
        const found = search(name).map(own);
        for (const entry of entries) {
            const at = found.indexOf(own(entry));
            if (at < 0 || (at > 6 && !entry.kind && !entry.target.part)) lost.push(`${name}: ${own(entry)} at ${at}`);
        }
    }
    assert.deepEqual(lost, []);
});

test("lines of one name on two tabs say which, and a name of one letter and a number is found", () => {
    const tabs = [
        { id: "well", label: "The Well" },
        { id: "den", label: "The Den" },
    ];
    const page = { ...pageOf("Coral Reef"), tabs };
    const lines = linesOf([["Fill Rate", "", "well"], ["Fill Rate", "", "den"], ["A-1", "", "den"], ["B-1"]], page);
    assert.deepEqual(search("fill rate", lines).map(read), [
        "Fill Rate / World 7 › Coral Reef › The Well",
        "Fill Rate / World 7 › Coral Reef › The Den",
    ]);
    assert.deepEqual(search("a-1", lines).map(read), ["A-1 / World 7 › Coral Reef"]);
});

test("a mistyped word finds what the right one finds", () => {
    for (const [typed, right] of [
        ["menagerine", "menagerie"],
        ["stmaps", "stamps"],
        ["tsamps", "stamps"],
        ["enagerie", "menagerie"],
        ["alchamy", "alchemy"],
        ["constuction", "construction"],
        ["spelunkng", "spelunking"],
    ])
        assert.deepEqual(search(typed).map(read).slice(0, 5), search(right).map(read).slice(0, 5), typed);
    assert.equal(nameOf(search("cape vein")[0]), "World 4 › Cape Vine", "two right words nothing has together");
});

test("a typo never stands above a real hit", () => {
    const entries = [place("Copper"), place("Cooper's hat"), place("Hat of cooper"), place("Copper pot")];
    assert.deepEqual(
        search("cooper", entries).map(({ name }) => name),
        ["Cooper's hat", "Hat of cooper"],
        "a word of the menu is no typo"
    );
    const items = [{ ...place("Rare cooperr"), kind: "Option", text: "", command: "" }, ...entries.slice(0, 1)];
    assert.deepEqual(
        search("cooperr", items).map(({ name }) => name),
        ["Rare cooperr", "Copper"].slice(0, search("cooperr", items).length)
    );
});

test("half words, any order, plurals, missing spaces and hyphens find the same", () => {
    const first = (query) => nameOf(search(query)[0]);
    for (const [query, want] of [
        ["menag", "World 7 › Menagerie"],
        ["office post", "World 2 › Post Office"],
        ["postoffice", "World 2 › Post Office"],
        ["death-note", "World 3 › Death Note"],
        ["deathnote", "World 3 › Death Note"],
        ["stamp", "World 1 › Stamps"],
        ["lab chips", "World 4 › Laboratory › Chips"],
        ["laboratory chips", "World 4 › Laboratory › Chips"],
        ["breeding eggs", "World 4 › Breeding › Eggs"],
    ])
        assert.ok(search(query).slice(0, 3).map(nameOf).includes(want), `${query}: ${first(query)}`);
    assert.equal(first("dropcopper"), first("drop copper"));
});
