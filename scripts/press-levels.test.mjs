// A press page of things that each have one level (PressLevels.js): its columns, one part at a time, what Max all acts on
// and is planned from, and a pressed thing's own button.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router, game } = await createFakeApi();
await loadUi(router);
globalThis.requestAnimationFrame = () => {};
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { PressRun, roomOf, usePressLevels } = await importRepo(
    "src/ui/components/views/account/components/PressLevels.js"
);
const { art, artReady } = await importRepo("src/ui/services/gamePictures.js");
const { tabRequest } = await importRepo("src/ui/menu/pageRegistry.js");
const { gga } = await importRepo("src/ui/services/api.js");

const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node) => (node?.nodeType === 1 ? [node, ...node.childNodes.flatMap(elements)] : []);
const button = (root, name) => elements(root).find((node) => node.nodeName === "button" && text(node).trim() === name);
const click = (node) =>
    node.listeners.click({ preventDefault() {}, stopPropagation() {}, currentTarget: node, detail: 1 });
const soon = () => new Promise((resolve) => setTimeout(resolve, 5));

const word = (n) => (n === 1 ? "salt" : "salts");
const salt = (index, level, more = {}) => ({ index, name: `Salt ${index}`, picture: "", level, max: 10, ...more });
const levelsOf = (opts) =>
    usePressLevels({
        one: "Salt",
        word,
        path: ({ index }) => `SaltLick[${index}]`,
        fresh: () => gga("SaltLick"),
        across: [5, 3],
        state: { loading: van.state(false), error: van.state(null) },
        reload: async () => {},
        ...opts,
    });

test("the tiles take as many columns as their place has room for, two on the smallest phone", () => {
    const at = (width, from) => roomOf({ room: { val: { width } } }, [7, 5, 3], from).cols;
    assert.deepEqual([at(1000), at(700), at(560), at(330), at(280)], [7, 5, 5, 3, 2]);
    assert.equal(at(800, 118), 5, "longer words need more room");
    assert.equal(at(0), 7, "before it is measured");
});

test("Max all is planned from the game: it leaves what is at its max there, and a hidden one alone", async () => {
    const was = [...game.gga.SaltLick];
    try {
        const levels = levelsOf({ hidden: ({ index }) => index === 2 });
        await levels.show([{ things: [salt(0, 1), salt(1, 1), salt(2, 1)] }]);
        // The game moved on since the page read it.
        [game.gga.SaltLick[0], game.gga.SaltLick[1], game.gga.SaltLick[2]] = [10, 4, 4];
        click(button(levels.side, "Max all"));
        await until(() => levels.levels(1).val === 10, "Max all");
        assert.deepEqual(game.gga.SaltLick.slice(0, 3).map(Number), [10, 10, 4]);
        assert.deepEqual(
            [0, 1, 2].map((i) => levels.levels(i).val),
            [10, 10, 1]
        );
    } finally {
        game.gga.SaltLick.splice(0, was.length, ...was);
    }
});

test("one part at a time: another one closes what was pressed and ends its question, and the search opens a part", async () => {
    const picked = van.state("a");
    const levels = levelsOf({ part: { page: "w3.saltlick", picked } });
    await levels.show([
        { id: "a", title: "A", things: [salt("a:0", 3), salt("a:1", 3)] },
        { id: "b", title: "B", things: [salt("b:0", 3)] },
        { id: "c", title: "C", things: [], empty: "Nothing placed." },
    ]);
    const shown = () => levels.shown().map(({ index }) => index);
    assert.deepEqual(shown(), ["a:0", "a:1"]);
    click(button(levels.side, "Reset all"));
    await until(() => text(levels.side).includes("Reset 2 salts to 0?"), "the question");
    picked.val = "b";
    await until(() => !text(levels.side).includes("Reset 2 salts"), "the question to go");
    assert.deepEqual(shown(), ["b:0"]);

    levels.press.open.val = "b:0";
    picked.val = "c";
    await until(() => levels.press.open.val === null, "the pressed one to close");
    assert.deepEqual(shown(), []);
    assert.match(text(levels.list), /Nothing placed\./);

    tabRequest.val = { page: "w3.saltlick", tab: "a" };
    await until(() => picked.val === "a", "the asked part to open");
    // The player goes on to another one: a read that changes the things doesn't ask again.
    picked.val = "b";
    await soon();
    await levels.show([
        { id: "a", title: "A", things: [salt("a:0", 3, { max: 20 })] },
        { id: "b", title: "B", things: [salt("b:0", 3)] },
    ]);
    await soon();
    assert.equal(picked.val, "b");
    tabRequest.val = null;
});

test("a part and a pressed thing keep no room for a picture until it is there, also after a save", async () => {
    const levels = levelsOf();
    const things = () => [salt(0, 1, { picture: "atom:98" }), salt(1, 1)];
    await levels.show([{ things: things() }]);
    const boxOf = (root) =>
        elements(root).filter((node) => /(^| )no-pictures( |$)/.test(node.getAttribute?.("class") ?? "")).length;
    assert.equal(boxOf(levels.list), 1);
    levels.press.open.val = "1";
    await soon();
    assert.equal(boxOf(levels.side), 1);
    levels.levels(1).val = 7;
    await soon();
    assert.equal(boxOf(levels.side), 1, "still none after its level changed");

    art.set("atom:98", { url: "data:,", width: 10, height: 10 });
    artReady.val++;
    try {
        await levels.show([{ things: things() }]);
        await until(() => boxOf(levels.list) === 0, "the room for the picture");
    } finally {
        art.delete("atom:98");
    }
});

test("tiles made again leave nothing of the old ones following the page", async () => {
    const levels = levelsOf();
    const following = async (times) => {
        for (let i = 0; i < times; i++) await levels.show([{ things: [salt(0, 1, { name: `Salt ${times}-${i}` })] }]);
        // What VanJS keeps for good follows no node.
        return levels.press.room._listeners.filter(({ _dom }) => _dom && !_dom.nodeType).length;
    };
    const once = await following(1);
    assert.equal(await following(8), once);
});

test("a failure stays with its own thing while another part shows", async () => {
    const picked = van.state("a");
    const levels = levelsOf({ part: { page: "w3.saltlick", picked } });
    await levels.show([
        { id: "a", title: "A", things: [salt("a:0", 3)] },
        { id: "b", title: "B", things: [salt("b:0", 3)] },
    ]);
    levels.failures.of("a:0").val = "game kept old value";
    picked.val = "b";
    await soon();
    assert.deepEqual([levels.failures.on("a:0"), levels.failures.on("b:0")], ["Not saved", ""]);
});

test("a pressed thing's button says why it failed in its line's place, until it works", async () => {
    const failure = van.state("");
    let fail = true;
    const row = PressRun({
        thing: "Trap",
        label: "Progress",
        note: () => "58%",
        button: "Finish",
        failure,
        run: async () => {
            if (fail) throw new Error("The game kept the old value");
        },
    });
    const said = () => text(elements(row).find((node) => node.attributes.role === "status"));
    assert.equal(said(), "58%");
    click(button(row, "Finish"));
    await until(() => failure.val, "the failure");
    await soon();
    assert.equal(said(), failure.val);
    fail = false;
    click(elements(row).find((node) => node.nodeName === "button"));
    await until(() => !failure.val, "the next one to work");
    await soon();
    assert.equal(said(), "58%");
});
