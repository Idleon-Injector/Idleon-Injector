// The console window's status board (src/modules/cli/board.js): the cheat prompt under it survives a printed line
// and a smaller window, and a cheat that failed stays in the log at every log level without showing twice.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCommonJs } from "./known-bugs/index.mjs";

/** Set `obj[key]` for this test only. */
function patch(t, obj, key, value) {
    const before = Object.getOwnPropertyDescriptor(obj, key);
    Object.defineProperty(obj, key, { value, configurable: true, writable: true });
    t.after(() => (before ? Object.defineProperty(obj, key, before) : delete obj[key]));
}

/** A console window of `columns` x `rows` (a TTY unless `tty` is false); returns what the board writes to it. */
function fakeConsole(t, { tty = true, columns = 80, rows = 24, env = {} } = {}) {
    const out = [];
    const { stdout, stdin } = process;
    patch(t, stdout, "isTTY", tty);
    patch(t, stdin, "isTTY", tty);
    patch(t, stdout, "columns", columns);
    patch(t, stdout, "rows", rows);
    patch(t, stdout, "write", (text) => out.push(String(text)));
    patch(t, stdout, "on", () => stdout);
    for (const key of ["setRawMode", "on", "off", "resume", "pause"]) patch(t, stdin, key, () => stdin);
    patch(t, process, "on", () => process); // no exit or SIGINT handlers left behind
    for (const key of ["TERM", "NO_COLOR"]) {
        const before = process.env[key];
        t.after(() => (before === undefined ? delete process.env[key] : (process.env[key] = before)));
        if (key in env) process.env[key] = env[key];
        else delete process.env[key];
    }
    return out;
}

/** An Enquirer prompt as print() sees it: clearing and drawing are logged in `out`. */
const promptIn = (out) => ({
    state: { size: 2 },
    clear: (lines) => out.push(`clear ${lines}`),
    render: () => out.push("render"),
});

test("a warning in plain mode in a real console keeps the cheat prompt below it (NO_COLOR)", (t) => {
    const out = fakeConsole(t, { env: { NO_COLOR: "1" } });
    const board = loadCommonJs("src/modules/cli/board.js");
    board.start();
    board.setPrompt(promptIn(out));
    board.print("warning");
    assert.deepEqual(out, ["clear 2", "warning\n", "render"]);
});

test("redirected output gets the line alone, no prompt redraw", (t) => {
    const out = fakeConsole(t, { tty: false });
    const board = loadCommonJs("src/modules/cli/board.js");
    board.start();
    board.setPrompt(promptIn(out));
    board.print("warning");
    assert.deepEqual(out, ["warning\n"]);
});

test("a smaller window keeps the picked cheat in view, so Enter runs what the player sees", (t) => {
    fakeConsole(t, { columns: 80, rows: 24 }); // folded block: room for 6 choices, not 15
    const board = loadCommonJs("src/modules/cli/board.js");
    board.start();
    board.ready();
    // As Enquirer's autocomplete has them (enquirer/lib/types/array.js): Enter runs `focused`.
    const prompt = {
        state: { size: 0, cursor: 1 },
        input: "c",
        options: { limit: 15 },
        choices: Array.from({ length: 15 }, (_, i) => ({ value: `c${i}`, displayMessage: "" })),
        index: 14,
        get limit() {
            return this.options.limit;
        },
        get visible() {
            return this.choices.slice(0, this.limit);
        },
        get focused() {
            return this.choices[this.index];
        },
        clear() {},
        write() {},
    };
    board.stylePrompt(prompt);
    prompt.render();
    assert.equal(prompt.limit, 6);
    assert.equal(prompt.focused.value, "c14", "the same cheat stays picked");
    assert.ok(prompt.visible.includes(prompt.focused), "and it is on the screen");
});

/** Escape codes readable for a regex (ESLint refuses control characters in one). */
const esc = (text) => text.replaceAll("\x1b", "ESC");

/** The cheat line with `input` typed and the cursor at `cursor`, as stylePrompt draws it; returns what it writes. */
function drawCheatLine(board, input, cursor) {
    const lines = [];
    const prompt = { state: { size: 0, cursor }, input, options: {}, choices: [], index: 0, limit: 1, visible: [] };
    Object.assign(prompt, { clear() {}, write: (text) => lines.push(text) });
    board.stylePrompt(prompt);
    prompt.render();
    return lines[0];
}

test("a command longer than the window stays on one row, with the cursor where the typing is", (t) => {
    const out = fakeConsole(t, { columns: 80 });
    const board = loadCommonJs("src/modules/cli/board.js");
    board.start();
    board.ready();
    const input = `drop ${"x".repeat(84)}!`; // 90 characters
    const row = (text) =>
        esc(text)
            .split("\n")[0]
            .replace(/ESC\[[\d;]*m/g, "");
    const column = () => Number(esc(out.at(-1)).match(/ESC\[(\d+)G$/)[1]);

    const atEnd = row(drawCheatLine(board, input, 90));
    assert.ok(atEnd.length < 80 && atEnd.endsWith("x!"), "the end shows, on one row");
    assert.equal(column(), atEnd.length + 1, "the cursor is right after it");

    const atStart = row(drawCheatLine(board, input, 0));
    assert.ok(atStart.length < 80 && atStart.startsWith("   › drop x"), "Home shows the start");
    assert.equal(column(), 6);
});

test("a window with no room for the block still gets a valid scroll region: all of it", (t) => {
    const out = fakeConsole(t, { columns: 80, rows: 2 });
    const board = loadCommonJs("src/modules/cli/board.js");
    board.start();
    assert.match(esc(out.join("")), /ESC\[1;2r/);
});

test("a window shorter than the block cuts the block, so the cheat line keeps rows of its own", (t) => {
    const out = fakeConsole(t, { columns: 80, rows: 12 });
    const board = loadCommonJs("src/modules/cli/board.js");
    board.start();
    const all = () => esc(out.join(""));
    const [, top, bottom] = all()
        .match(/ESC\[(\d+);(\d+)r/)
        .map(Number);
    assert.equal(bottom, 12);
    assert.ok(bottom - top + 1 >= 5, "room under the block");
    const drawnRows = [...all().matchAll(/ESC\[(\d+);1H/g)].map((m) => Number(m[1]));
    assert.ok(
        drawnRows.every((row) => row <= top),
        "nothing of the block is drawn below it"
    );

    // The stop screen's own lines come first there too: what happened, what to do, the keys and the log file.
    out.length = 0;
    void board.stop({ word: "Stopped", head: "Head", hint: "Hint", error: "Error", logFile: "logs/x.log" });
    const region = all()
        .match(/ESC\[(\d+);(\d+)r/)
        .map(Number);
    const pinnedTop = Math.min(...[...all().matchAll(/ESC\[(\d+);1HESC\[2K/g)].map((m) => Number(m[1])));
    assert.ok(region[1] + 5 <= pinnedTop, "its four lines end above the log file's");
});

test("a failed cheat's reply stays in the log at the warn level and isn't shown twice", () => {
    const written = [];
    const shown = [];
    const { createLogger } = loadCommonJs("src/modules/utils/logger.js", {
        fs: { existsSync: () => true, appendFileSync: (file, text) => written.push(text) },
        "./runtimePaths": { getRuntimePath: (name) => name },
        "../cli/board": { on: () => true, log: (level, message) => shown.push(message), setPrompt() {} },
        "../config/configManager": { getInjectorConfig: () => ({ logLevel: "warn" }) },
    });
    const log = createLogger("CLI");
    log.file("error", "heal: Couldn't heal");
    log.file("info", "heal: Healed");
    assert.equal(written.length, 1);
    assert.match(written[0], /ERROR - CLI - heal: Couldn't heal/);
    assert.deepEqual(shown, [], "the board shows it its own way (board.result)");
});

test("on exit the console gets its cursor back through stdout, where the old console keeps its place", (t) => {
    const out = fakeConsole(t, { rows: 24 });
    const handlers = {};
    patch(t, process, "on", (event, handler) => ((handlers[event] = handler), process));
    const board = loadCommonJs("src/modules/cli/board.js");
    board.start();
    board.ready();
    out.length = 0;
    handlers.exit();
    // A write that skipped stdout (fs.writeSync) let conhost put the cursor back under the cheat line (2026-12-21).
    assert.deepEqual(out, ["\x1b[r\x1b[0m\x1b[?25h\x1b[24;1H\n"]);
});

test("the stop screen: its text can change under the same keys, and it can ask again when Try again couldn't", async (t) => {
    const out = fakeConsole(t);
    const keys = [];
    patch(t, process.stdin, "on", (event, handler) => (keys.push(handler), process.stdin));
    const board = loadCommonJs("src/modules/cli/board.js");
    const screen = {
        word: "Didn't load",
        head: "The cheats didn't load.",
        hint: "Press Enter.",
        error: "",
        logFile: "",
    };
    const shows = () => esc(out.splice(0).join(""));
    board.start();
    assert.equal(board.isPlain(), false);
    board.part(0, "done");
    board.part(1, "done");

    const first = board.stop(screen);
    assert.match(shows(), /The cheats didn't load\.[\s\S]*Press Enter\.[\s\S]*Try again/);
    board.stopText(screen.head, "The game is closed.");
    assert.match(shows(), /The cheats didn't load\.[\s\S]*The game is closed\.[\s\S]*Try again/);
    keys.at(-1)("x");
    keys.at(-1)("\r");
    assert.equal(await first, "retry");
    board.stopText("Closing the game…");
    assert.doesNotMatch(shows(), /Try again/, "no key to press while the game closes");

    const second = board.stop({ ...screen, head: "The game is still open.", hint: "Close it, then press Enter." });
    const again = shows();
    assert.match(again, /The game is still open\.[\s\S]*Close it, then press Enter\.[\s\S]*Try again/);
    assert.match(again, /Didn't load/, "the failed part stays");
    keys.at(-1)("\x1b");
    assert.equal(await second, "close");
});
