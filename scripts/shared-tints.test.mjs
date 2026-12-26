// Monsters of one colour share a recoloured frame: the same pixels as the game works out, worked out once.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo, loadGame } from "./known-bugs/index.mjs";

const { context, state } = await loadGame({ setupDone: false });
const { cheatConfig } = state;

const did = { recoloured: 0, readBack: 0 };
let updated = false; // a game update that recolours on top of what the picture held

// The game's pictures: pixels live on a canvas, and working on them reads them back once.
class BitmapData {
    constructor(width, height, _transparent = true, color = 0xffffffff) {
        Object.assign(this, { width, height });
        const canvas = new Uint8Array(width * height * 4).fill(color & 255);
        const createImageData = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
        this.image = { dirty: true, buffer: { width, height, data: null, canvas, __srcContext: { createImageData } } };
    }
}
const pixels = ({ image }) => {
    const { buffer } = image;
    if (!buffer.data || image.dirty) {
        did.readBack++;
        buffer.data = Uint8Array.from(buffer.canvas);
        image.dirty = false;
    }
    return buffer.data;
};
class ColorMatrixFilter {
    constructor(matrix) {
        this.__matrix = matrix;
    }
    __applyFilter(target, source) {
        did.recoloured++;
        const [from, to] = [pixels(source), pixels(target)];
        for (let i = 0; i < from.length; i++) {
            const value = from[i] * this.__matrix[i % 4] + this.__matrix[4];
            to[i] = Math.max(0, Math.min(255, value)) + (updated ? to[i] : 0);
        }
        return target;
    }
}
class Blur extends ColorMatrixFilter {}
class BitmapAnimation {
    applyFilters(target, source, filters) {
        target ??= new BitmapData(source.width, source.height);
        for (const filter of filters) source = filter.__applyFilter(target, source);
        return source;
    }
}
context["openfl.display.BitmapData"] = BitmapData;
context["openfl.filters.ColorMatrixFilter"] = ColorMatrixFilter;
context["com.stencyl.graphics.BitmapAnimation"] = BitmapAnimation;
context["lime._internal.graphics.ImageCanvasUtil"] = { convertToCanvas() {} };
const { setup } = await importRepo("src/cheats/core/setup.js");
const { hookFailures } = await setup.call(context);

const errors = [];
console.error = (...args) => errors.push(args.join(" "));

let seed = 3;
const random = (below) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % below;
function frame(width = 4 + random(9), height = 4 + random(9)) {
    const picture = new BitmapData(width, height, true, 0);
    picture.image.buffer.canvas.forEach((_, i, all) => (all[i] = random(256)));
    return picture;
}
const tint = (n) => new ColorMatrixFilter([(n % 7) / 5, (n % 5) / 3, (n % 3) / 2, 1, n % 40]);
const show = (source, filters) => new BitmapAnimation().applyFilters(null, source, filters);
const asTheGame = (work) => {
    cheatConfig.sharedTints = false;
    const result = work();
    cheatConfig.sharedTints = true;
    return result;
};

beforeEach(() => {
    cheatConfig.sharedTints = true;
    errors.length = 0;
    Object.assign(did, { recoloured: 0, readBack: 0 });
});

test("its hook installs", () => {
    assert.deepEqual(
        hookFailures.filter((failure) => failure.startsWith("sharedTints")),
        []
    );
});

test("674 frames with one tint or two: every pixel as the game makes it", () => {
    for (let n = 0; n < 674; n++) {
        const source = frame();
        const filters = n % 3 ? [tint(n)] : [tint(n), tint(n + 11)];
        const own = asTheGame(() => show(source, filters));
        assert.deepEqual(pixels(show(source, filters)), pixels(own), `frame ${n}`);
    }
    assert.deepEqual(errors, []);
});

test("ten monsters of one colour: worked out once, the empty picture never read back", () => {
    const source = frame();
    const shown = Array.from({ length: 10 }, () => show(source, [tint(4)]));
    assert.equal(new Set(shown).size, 1);
    assert.deepEqual(did, { recoloured: 1, readBack: 1 });
    assert.notEqual(show(source, [tint(5)]), shown[0], "another colour is another picture");
    assert.notEqual(show(frame(), [tint(4)]), shown[0], "another frame too");
});

test("a colour that changes all the time keeps only the last eight", () => {
    const source = frame();
    const often = show(source, [tint(1)]);
    for (let n = 2; n < 30; n++) {
        show(source, [tint(n)]);
        assert.equal(show(source, [tint(1)]), often, "one in use stays");
    }
    did.recoloured = 0;
    show(source, [tint(29)]);
    assert.equal(did.recoloured, 0);
    show(source, [tint(2)]);
    assert.equal(did.recoloured, 1);
});

test("other effects, and pictures the game already has, go through the game alone", () => {
    const source = frame();
    assert.notEqual(show(source, [new Blur([1, 1, 1, 1, 0])]), show(source, [new Blur([1, 1, 1, 1, 0])]));
    const own = new BitmapData(source.width, source.height);
    assert.equal(new BitmapAnimation().applyFilters(own, source, [tint(3)]), own);
});

test("when a game update recolours in another way, each monster gets its own again, told once", async (t) => {
    updated = true;
    t.after(() => (updated = false));
    // A fresh copy of the hook, as after a restart: the check is made on the first tint.
    const { listHooks } = await importRepo("src/cheats/core/hooks.js");
    const before = listHooks().length;
    await import(new URL("../src/cheats/core/sharedTints.js?fresh", import.meta.url));
    const { handler } = listHooks()[before];
    const game = BitmapAnimation.prototype.applyFilters;
    const source = frame();
    const alone = (args) => asTheGame(() => game.apply(new BitmapAnimation(), args));
    const ask = (filters) => {
        const args = [null, source, filters];
        return handler((replaced = args) => alone(replaced), ...args);
    };
    const [first, second] = [ask([tint(6)]), ask([tint(6)])];
    assert.notEqual(first, second);
    assert.deepEqual(pixels(first), pixels(alone([null, source, [tint(6)]])));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /^Shared tints:/);
});
