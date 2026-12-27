// The parts every page of pictures uses (PressPage.js): what is pressed shows on the right, and the keys move between them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importRepo, loadUi, until } from "./known-bugs/index.mjs";
import { createFakeApi } from "./page-shots/fake-api.mjs";

const { router } = await createFakeApi();
await loadUi(router);
const van = (await importRepo("src/ui/vendor/van-1.6.0.js")).default;
const { moveByKeys, pictureIn, PressSide, PressSwitch, stepFor, usePress } = await importRepo(
    "src/ui/components/views/account/components/PressPage.js"
);
const { art } = await importRepo("src/ui/services/gamePictures.js");
const { useAutomationPress } = await importRepo("src/ui/components/views/account/automationPress.js");

const NOTE = "Keeps going while you play another character, and after the game was closed";
const text = (node) =>
    typeof node === "string" ? node : node?.nodeType === 3 ? node.data : (node?.childNodes ?? []).map(text).join("");
const elements = (node) => (node?.nodeType === 1 ? [node, ...node.childNodes.flatMap(elements)] : []);
const byClass = (root, name) =>
    elements(root).filter((node) => String(node.attributes.class).split(" ").includes(name));
/** A switch the game refuses. */
const refused = (thing) =>
    PressSwitch({
        label: "On",
        thing,
        note: () => NOTE,
        checked: () => false,
        onFlip: async () => ({ ok: false, error: new Error("game kept old value") }),
    });
const flip = async (row) => {
    const box = elements(row).find((node) => node.attributes?.role === "switch");
    box.checked = true;
    await box.listeners.change({ target: box });
};
const noteOf = (row) => byClass(row, "press-switch__note")[0];

test("a flip that failed still says why after many others were pressed", async () => {
    const press = usePress();
    const made = {};
    const side = PressSide({
        press,
        list: van.tags.div(),
        name: "Thing",
        rest: van.tags.div(),
        detail: (id) => (made[id] = refused(id)),
    });
    const shown = () => byClass(side, "press-side__one").find((node) => !node.attributes.hidden);
    const open = async (id) => {
        press.open.val = id;
        await until(() => shown()?.childNodes.includes(made[id]), `${id} on the right`);
    };
    await open("first");
    const first = made.first;
    await flip(first);
    await until(() => text(noteOf(first)) === "game kept old value", "the reason");
    for (let i = 0; i < 15; i++) await open(`thing ${i}`);
    press.open.val = "first";
    await until(() => shown().childNodes.includes(first), "the same one again, not one made anew");
    assert.equal(text(noteOf(first)), "game kept old value");
});

test("why a flip failed stands over the line it takes the place of, which keeps its room", async () => {
    const row = refused("Mining");
    assert.deepEqual([text(noteOf(row)), noteOf(row).attributes["data-note"]], [NOTE, ""]);
    await flip(row);
    await until(() => text(noteOf(row)) === "game kept old value", "the reason");
    assert.equal(noteOf(row).attributes["data-note"], NOTE, "drawn unseen under it (press-page.css)");
});

test("the keys come to the switch before the button at its line's end", () => {
    const action = van.tags.button({ type: "button" }, "Turn on");
    const row = PressSwitch({ label: "On", thing: "Mining", action, checked: () => false, onFlip: () => {} });
    const controls = elements(row).filter((node) => ["input", "button"].includes(node.nodeName.toLowerCase()));
    assert.deepEqual(
        controls.map((node) => node.attributes.role ?? text(node)),
        ["switch", "Turn on"]
    );
});

test("the arrow keys pass over what can't be pressed now", () => {
    let on = null;
    const items = ["one", "two", "three"].map((id) => ({
        id,
        disabled: id === "two",
        getClientRects: () => [{}],
        focus: () => (on = id),
    }));
    const press = (key, target) => moveByKeys({ key, target, preventDefault() {} }, items);
    press("ArrowRight", items[0]);
    assert.equal(on, "three");
    press("ArrowLeft", items[2]);
    assert.equal(on, "one");
    press("End", items[0]);
    assert.equal(on, "three");
});

test("the arrow keys go by the page, also after one part of it was made again", () => {
    const press = usePress();
    const list = van.tags.div();
    const side = PressSide({ press, list, name: "Thing", rest: van.tags.div(), detail: () => van.tags.div() });
    let on = null;
    const tile = (id) => {
        const node = van.tags.button({ class: "press-tile", type: "button" }, id);
        node.closest = () => node;
        node.getClientRects = () => [{}];
        node.focus = () => (on = id);
        press.tiles.set(id, { node });
        return node;
    };
    const partB = van.tags.div(tile("b/1"));
    list.append(van.tags.div(tile("a/1"), tile("a/2")), partB);
    side.forget(["a/1", "a/2"]);
    list.replaceChildren(van.tags.div(tile("a/1"), tile("a/2")), partB);
    const from = (id, key) => {
        list.listeners.keydown({ key, target: press.tiles.get(id).node, preventDefault() {} });
        return on;
    };
    assert.equal(from("a/2", "ArrowRight"), "b/1");
    assert.equal(from("b/1", "ArrowLeft"), "a/2");
    assert.equal(from("b/1", "Home"), "a/1");
    assert.equal(from("a/1", "End"), "b/1");
});

/**
 * Canvases that say what is drawn on them. `add(name, frame, edges)` is one of the game's pictures: every pixel from the
 * left to the right one of `edges` is drawn on, the rest of its frame is empty. `drawn`: the last drawing, by name.
 */
const watchDrawing = (t) => {
    const edges = {};
    const drawn = {};
    const canvases = Object.getPrototypeOf(globalThis.document.createElement("canvas"));
    const { getContext, toDataURL } = canvases;
    const sides = Object.fromEntries(
        ["width", "height"].map((side) => [
            side,
            {
                configurable: true,
                get() {
                    return Number(this.attributes[side]);
                },
                set(px) {
                    this.attributes[side] = px;
                },
            },
        ])
    );
    Object.defineProperties(canvases, sides);
    t.after(() => {
        Object.assign(canvases, { getContext, toDataURL });
        for (const side in sides) delete canvases[side];
    });
    canvases.toDataURL = () => "data:image/png;base64,";
    canvases.getContext = () => {
        let last = "";
        return {
            clearRect() {},
            drawImage: (image, ...at) => image.name && at.length === 8 && (drawn[(last = image.name)] = at),
            getImageData: (x, y, width, height) => ({
                data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => {
                    const across = Math.floor(i / 4) % width;
                    return last && across >= edges[last][0] && across <= edges[last][1] ? 255 : 0;
                }),
            }),
        };
    };
    const add = (name, frame, own = [0, frame[0] - 1]) => {
        edges[name] = own;
        art.set(name, { image: { name }, x: 0, width: frame[0], height: frame[1] });
        t.after(() => art.delete(name));
    };
    return { add, drawn };
};

test("a picture bigger than its box is drawn smaller, never cut", (t) => {
    assert.equal(stepFor([20, 20], 72, 104), 3);
    assert.equal(stepFor([72, 104], 72, 104), 1);
    assert.equal(stepFor([80, 60], 72, 104), 0.9);

    const { add, drawn } = watchDrawing(t);
    // The whole width, in a source as much wider than the box as the picture is.
    add("test:wide", [80, 60]);
    pictureIn("test:wide", [72, 104]);
    assert.deepEqual(drawn["test:wide"], [0, 0, 80, 60, 0, 28, 80, 60]);
    // Only its empty edge is too wide: the drawing keeps the game's size.
    add("test:edge", [80, 60], [20, 59]);
    pictureIn("test:edge", [72, 104]);
    assert.deepEqual(drawn["test:edge"], [20, 0, 40, 60, 16, 22, 40, 60]);
});

test("on an automation page one too big for its tile makes no other smaller, nor itself for its empty edge", async (t) => {
    const { add, drawn } = watchDrawing(t);
    add("test:small", [36, 36]);
    add("test:big", [90, 60]);
    add("test:framed", [90, 60], [25, 64]);
    const page = useAutomationPress({ box: [72, 72] });
    page.side = { forget() {} }; // no right side here
    const group = page.group("all", {});
    group.show(["small", "big", "framed"].map((id) => ({ id, name: id, picture: `test:${id}` })));
    for (const tile of page.press.tiles.values()) tile.near.val = true;
    await until(() => Object.keys(drawn).length === 3, "all three drawn");
    // In a source as big as the tile: at the game's size.
    assert.deepEqual(drawn["test:small"], [0, 0, 36, 36, 18, 18, 36, 36]);
    assert.deepEqual(drawn["test:framed"], [25, 0, 40, 60, 16, 6, 40, 60]);
    assert.deepEqual(drawn["test:big"], [0, 0, 90, 60, 0, 15, 90, 60]);
});
