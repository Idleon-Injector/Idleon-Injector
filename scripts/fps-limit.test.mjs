// The 60 fps limit against a copy of the game's loop: only the drawing gets fewer, everything else runs as without it.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo, loadGame } from "./known-bugs/index.mjs";

const { context, state } = await loadGame({ setupDone: false });
const { cheatConfig } = state;
const window = (globalThis.window ??= {});
const styles = []; // what the page's head holds
const page = (globalThis.document ??= {});
page.createElement = () => {
    const style = { textContent: "", remove: () => styles.splice(styles.indexOf(style), 1) };
    return style;
};
page.head = { append: (style) => styles.push(style) };

// The game's round, as in its own code: steps and overlays, then the stage places its pictures and draws them.
const seen = { rounds: 0, steps: 0, overlays: 0, placed: 0, drawn: 0, lost: 0 };
let fail = null;
let clock = 0;
let stepped = 0;
class Stage {
    constructor() {
        this.__renderer = { __render: () => seen.drawn++ };
        this.dirty = false;
    }
    __onLimeRender() {
        for (; stepped + 10 <= clock; stepped += 10) seen.steps++; // 100 a second, by the clock
        seen.overlays++;
        if (fail === "steps") throw new Error("a timer failed");
        this.dirty = true;
        const draw = this.__renderer !== null && this.dirty;
        this.__update(false, true);
        if (this.__renderer !== null && draw) this.__renderer.__render(this);
    }
    __update(transformOnly) {
        if (transformOnly) return "place of one picture";
        seen.placed++;
        this.dirty = false;
        if (fail === "placing") throw new Error("a picture failed");
    }
}
class App {
    handleApplicationEvent() {
        seen.rounds++;
        stage.__onLimeRender();
        return "next asked for";
    }
}
const stage = new Stage();
const { __renderer: renderer } = stage;
const app = new App();
context["openfl.display.Stage"] = Stage;
context["lime._internal.backend.html5.HTML5Application"] = App;
const { setup } = await importRepo("src/cheats/core/setup.js");
const { hookFailures } = await setup.call(context);

/** Run the game for `seconds` on a screen of `hz`; what it did. */
function run(hz, seconds = 10) {
    for (const key of Object.keys(seen)) seen[key] = 0;
    clock += 5000;
    stepped = clock;
    const start = clock;
    for (let refresh = 1; refresh <= hz * seconds; refresh++) {
        clock = start + (refresh * 1000) / hz;
        app.handleApplicationEvent(clock);
        assert.equal(stage.__renderer, renderer, "the renderer is back after each round");
    }
    return { ...seen };
}

beforeEach(() => {
    fail = null;
    cheatConfig.fpsLimit = true;
    cheatConfig.restMinimized = true;
    Object.assign(window, { outerHeight: 720, innerHeight: 572 });
});

test("its hooks install", () => {
    assert.deepEqual(
        hookFailures.filter((failure) => String(failure).includes("fpsLimit")),
        []
    );
});

for (const hz of [120, 144, 165, 240, 360]) {
    test(`${hz} Hz: about 60 drawn a second, with every step, overlay and round as without the limit`, () => {
        const limited = run(hz);
        cheatConfig.fpsLimit = false;
        const free = run(hz);
        assert.equal(free.drawn, hz * 10);
        for (const key of ["rounds", "steps", "overlays"]) assert.equal(limited[key], free[key], key);
        assert.ok(limited.steps >= 999 && limited.steps <= 1000);
        assert.ok(limited.drawn >= 550 && limited.drawn <= 601, `${limited.drawn} drawn`);
        assert.equal(limited.placed, limited.drawn);
    });
}

for (const hz of [30, 50, 59.94, 60, 61]) {
    test(`${hz} Hz: a screen at or below 60 loses no picture`, () => {
        const { rounds, drawn } = run(hz);
        assert.equal(drawn, rounds);
    });
}

test("off: every refresh draws, and switching works from one refresh to the next", () => {
    cheatConfig.fpsLimit = false;
    assert.equal(run(240, 1).drawn, 240);
    cheatConfig.fpsLimit = true;
    assert.ok(run(240, 1).drawn <= 61);
    cheatConfig.fpsLimit = false;
    assert.equal(run(240, 1).drawn, 240);
});

test("the title bar's endless fade is paused while the limit is on, and goes on when it's off", () => {
    run(165, 1);
    assert.equal(styles.length, 1, "one style, however many refreshes");
    assert.match(styles[0].textContent, /^\.menuTopper { animation-play-state: paused/);
    cheatConfig.fpsLimit = false;
    run(165, 1);
    assert.equal(styles.length, 0);
    run(165, 1);
    assert.equal(styles.length, 0);
    cheatConfig.fpsLimit = true;
    run(165, 1);
    assert.equal(styles.length, 1);
});

test("what changed in a skipped round is drawn by the next one that draws", () => {
    run(60, 1);
    clock += 1;
    app.handleApplicationEvent(clock);
    assert.ok(stage.dirty, "a skipped round leaves its changes marked");
    clock += 17;
    app.handleApplicationEvent(clock);
    assert.ok(!stage.dirty);
});

test("the place of a single picture is still worked out in a skipped round", () => {
    run(60, 1);
    let place;
    const { __onLimeRender } = Stage.prototype;
    Stage.prototype.__onLimeRender = function () {
        place = this.__update(true);
        return __onLimeRender.call(this);
    };
    clock += 1;
    app.handleApplicationEvent(clock);
    Stage.prototype.__onLimeRender = __onLimeRender;
    assert.equal(place, "place of one picture");
});

test("an error in a round goes on to the game, and the renderer is put back", () => {
    for (const where of ["steps", "placing"]) {
        fail = where;
        clock += 100;
        assert.throws(() => app.handleApplicationEvent(clock), /failed/);
        assert.equal(stage.__renderer, renderer);
        fail = null;
        clock += 100;
        const before = seen.drawn;
        assert.equal(app.handleApplicationEvent(clock), "next asked for");
        assert.equal(seen.drawn, before + 1);
    }
});

test("a pause, as with a hidden window, is followed by a picture at once", () => {
    run(144, 1);
    clock += 60000;
    const before = seen.drawn;
    app.handleApplicationEvent(clock);
    assert.equal(seen.drawn, before + 1);
});

for (const fpsLimit of [true, false]) {
    test(`minimized, limit ${fpsLimit ? "on" : "off"}: one picture a second, everything else as always`, () => {
        cheatConfig.fpsLimit = fpsLimit;
        for (const hz of [60, 144]) {
            const shown = run(hz);
            window.outerHeight = 36;
            const resting = run(hz);
            window.outerHeight = 720;
            for (const key of ["rounds", "steps", "overlays"]) assert.equal(resting[key], shown[key], key);
            assert.equal(resting.drawn, 10);
            assert.equal(resting.placed, 10);
        }
    });

    test(`back from minimized, limit ${fpsLimit ? "on" : "off"}: the first round draws, then as before`, () => {
        cheatConfig.fpsLimit = fpsLimit;
        window.outerHeight = 36;
        run(60, 1.5);
        window.outerHeight = 720;
        const before = seen.drawn;
        clock += 1000 / 60;
        app.handleApplicationEvent(clock);
        assert.equal(seen.drawn, before + 1);
        assert.ok(!stage.dirty);
        assert.equal(run(60, 1).drawn, 60);
    });
}

test("minimized with resting off in config, and a page that doesn't know its window: drawn as always", () => {
    window.outerHeight = 36;
    cheatConfig.restMinimized = false;
    assert.equal(run(60, 1).drawn, 60);
    cheatConfig.restMinimized = true;
    for (const height of [0, undefined, 60, 300]) {
        window.outerHeight = height;
        assert.equal(run(60, 1).drawn, 60, `height ${height}`);
    }
});

test("a visible window dragged to a thin strip is drawn as always", () => {
    for (const [outerHeight, innerHeight] of [
        [59, 59], // the Steam window has no title bar
        [59, 28],
    ]) {
        Object.assign(window, { outerHeight, innerHeight });
        assert.equal(run(60, 1).drawn, 60, `${outerHeight} outside, ${innerHeight} inside`);
    }
});
