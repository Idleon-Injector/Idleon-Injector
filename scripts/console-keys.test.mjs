// The console's cheat line with real keys: the real Enquirer prompts under the real board, on a pretend terminal and game.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { screenOf } from "./console-screen.mjs";
import { loadCommonJs, until } from "./known-bugs/index.mjs";
import { createFakeGame } from "./page-shots/fake-game.mjs";

const Enquirer = createRequire(import.meta.url)("enquirer");
const quiet = { debug() {}, info() {}, warn() {}, error() {}, file() {} };

function patch(t, obj, key, value) {
    const before = Object.getOwnPropertyDescriptor(obj, key);
    Object.defineProperty(obj, key, { value, configurable: true, writable: true });
    t.after(() => (before ? Object.defineProperty(obj, key, before) : delete obj[key]));
}

const CHOICES = [
    { value: "automation orion", message: "buy upgrades" },
    { value: "godlike reach", message: "reach" },
    { value: "wide candy", message: "candy" },
    { value: "drop", message: "drop an item", needsParam: true },
];

/** The cheat line, open on a pretend terminal: `type` sends keys, `ran` is what the game was told to run. */
async function cheatLine(
    t,
    {
        run = async () => ({ ok: true, message: "Done." }),
        fakes = {},
        rows = 30,
        columns = 110,
        choices = CHOICES,
        env = {},
    } = {}
) {
    const raw = []; // off, the console itself writes what is typed, at its cursor
    const stdin = Object.assign(new PassThrough(), {
        isTTY: true,
        isRaw: false,
        setRawMode(on) {
            raw.push(on);
            stdin.isRaw = on;
            return stdin;
        },
    });
    const out = [];
    patch(t, process, "stdin", stdin);
    patch(t, process, "env", { ...process.env, TERM: "", NO_COLOR: "", ...env });
    patch(t, process, "on", () => process);
    patch(t, process.stdout, "isTTY", true);
    patch(t, process.stdout, "columns", columns);
    patch(t, process.stdout, "rows", rows);
    let onResize = null; // the board's
    patch(t, process.stdout, "on", (name, listener) => {
        if (name === "resize") onResize ??= listener;
        return process.stdout;
    });
    // Bytes are the test runner's own reports, which go through the same stream.
    const report = process.stdout.write.bind(process.stdout);
    patch(t, process.stdout, "write", (data, ...rest) =>
        typeof data === "string" ? out.push(data) > 0 : report(data, ...rest)
    );
    const seen = { ran: [], replies: [], errors: [], exits: [] };
    const shutdown = { exitAfterWrites: (code) => seen.exits.push(code) };
    const board = loadCommonJs("src/modules/cli/board.js", { "../shutdown": shutdown });
    const result = board.result;
    board.result = (command, text, ok) => (seen.replies.push([command, text]), result(command, text, ok));
    let prompt = null;
    const { startCliInterface } = loadCommonJs("src/modules/cli/cliInterface.js", {
        enquirer: Enquirer,
        "./board": board,
        "../shutdown": shutdown,
        "../server/wsServer": { broadcastCheatStates: async () => {} },
        "../config/configManager": {
            getInjectorConfig: () => ({}),
            getCheatConfig: () => ({}),
            pullGameConfig: async () => {},
        },
        "../utils/logger": {
            createLogger: () => ({ ...quiet, error: (...words) => seen.errors.push(words.join(" ")) }),
            setActivePrompt: (now) => {
                prompt = now;
                board.setPrompt(now);
            },
        },
        ...fakes,
    });
    const Runtime = {
        evaluate: async ({ expression }) => {
            if (expression.startsWith("getAutoComplete"))
                return { result: { type: "object", value: structuredClone(choices) } };
            const command = JSON.parse(expression.match(/, ("(?:[^"\\]|\\.)*"),/)[1]);
            seen.ran.push(command);
            return { result: { type: "object", value: await run(command) } };
        },
    };
    board.start();
    board.ready();
    void startCliInterface("window.x", { Runtime }, {});
    const opened = () => until(() => prompt?.stop && !prompt.state.submitted, "the prompt opens");
    await opened();
    t.after(() => {
        try {
            prompt?.stop?.();
        } catch {
            // Ctrl+C closed its readline already
        }
    });
    const size = { columns, rows };
    /** Another width; resolves with where the drawing for it starts in `out`. */
    const resize = async (now) => {
        size.columns = process.stdout.columns = now;
        const from = out.length;
        onResize();
        await until(() => out.length > from, "the window is drawn again");
        return from;
    };
    return { ...seen, board, raw, out, size, resize, opened, type: (keys) => stdin.write(keys), prompt: () => prompt };
}

/** The line at the update question. */
async function updateQuestion(t, { keys = "update\r", ...size } = {}) {
    patch(t, process, "pkg", {});
    const updates = [];
    const line = await cheatLine(t, {
        ...size,
        fakes: {
            "../updateService": {
                createUpdater: () => ({
                    check: async () => ({ updateAvailable: true, latestVersion: "9.9.9" }),
                    prepareAndExit: async () => updates.push("update"),
                }),
            },
        },
    });
    const before = line.prompt();
    line.type(keys);
    await until(() => line.prompt() && line.prompt() !== before && line.prompt().stop, "the question opens");
    return { ...line, updates };
}

test("Esc at the update question means no, and the cheat line is back", async (t) => {
    const line = await updateQuestion(t);
    line.type("\x1b");
    await until(() => line.replies.length || line.errors.length, "an answer");
    assert.deepEqual(line.errors, []);
    assert.deepEqual(line.replies, [["update", "Not updated."]]);
    assert.deepEqual([line.updates, line.exits], [[], []]);
    await line.opened();
});

test("Ctrl+C at the update question closes the injector, as at the cheat line", async (t) => {
    const line = await updateQuestion(t);
    line.type("\x03");
    await until(() => line.exits.length || line.errors.length, "it closes");
    assert.deepEqual([line.errors, line.exits, line.updates], [[], [130], []]);
});

test("Y at the update question updates", async (t) => {
    const line = await updateQuestion(t);
    line.type("y");
    await until(() => line.updates.length, "the update");
    assert.deepEqual(line.errors, []);
});

const MANY = Array.from({ length: 40 }, (_, i) => ({
    value: `reach ${String(i).padStart(2, "0")}`,
    message: `row ${i}`,
}));
const settle = () => new Promise((done) => setTimeout(done, 20));
/** What one key writes, and the window after it. */
async function press(line, key) {
    const from = line.out.length;
    line.type(key);
    await settle();
    return { writes: line.out.slice(from), screen: screenOf(line.out, line.size) };
}
const readable = (text) => text.replaceAll("\x1b", "ESC");
/** The suggestions a window shows. */
const listed = ({ lines }) => lines.filter((line) => /^ {5}(reach|automation|godlike|wide|drop)/.test(line)).length;

test("one key is one write, and only the rows that changed are in it", async (t) => {
    const line = await cheatLine(t, { choices: MANY });
    await settle();
    for (const key of ["r", "e", "\x1b[B", "\x1b[B", "\x7f", "\x1b[A"]) {
        const { writes } = await press(line, key);
        assert.equal(writes.length, 1, JSON.stringify(key));
        const bytes = readable(writes[0]);
        assert.match(bytes, /^ESC\[\?2026hESC\[\?25l.*ESC\[\?25hESC\[\?2026l$/s, "whole, with the cursor hidden");
        assert.doesNotMatch(bytes, /ESC\[[012]?J|ESC\[[12]K/, "no row is emptied before its text");
        for (const [, before] of bytes.matchAll(/(.{0,30})ESC\[K/gs))
            assert.match(before, /48;2;11;11;12m$/, "the rest of a row is cleared in the window's black");
    }
    const { writes, screen } = await press(line, "\x1b[B"); // the mark goes one row down: two rows
    assert.deepEqual(writes[0].match(/reach \d\d/g), ["reach 01", "reach 02"]);
    assert.equal(listed(screen), 14);
});

test("a shorter list leaves nothing behind, and a key that changes nothing writes nothing of the list", async (t) => {
    const line = await cheatLine(t, { choices: MANY });
    await settle();
    assert.equal(listed((await press(line, "reach")).screen), 14);
    const { screen } = await press(line, " 07");
    assert.equal(listed(screen), 1);
    assert.doesNotMatch(screen.text, /more\./);
    assert.equal(screen.lines.filter(Boolean).at(-1).trim(), "reach 07            row 7");
    const { writes } = await press(line, "\x1b[D"); // the cursor goes left
    assert.doesNotMatch(writes.join(""), /reach/);
});

test("keys that come in at once, as a held key's do, are one drawing", async (t) => {
    const line = await cheatLine(t, { choices: MANY });
    await settle();
    await press(line, "reach");
    const { writes, screen } = await press(line, "\x1b[B".repeat(5));
    assert.equal(writes.length, 1);
    assert.match(screen.text, /reach 05/);
});

test("near the window's bottom a longer list scrolls the lines above it, and the cursor stays in the line", async (t) => {
    const rows = 20;
    const line = await cheatLine(t, { choices: MANY, rows });
    await settle();
    for (let i = 0; i < 6; i++) line.board.log("warn", `Line ${i}`);
    const { writes, screen } = await press(line, "reach");
    assert.equal(writes.length, 1);
    const at = screen.lines.findIndex((row) => row.startsWith("   › reach"));
    assert.deepEqual(screen.cursor, { row: at, col: 10 });
    assert.match(screen.lines.at(-1), /more\. Keep typing/);
    assert.match(screen.text, /! {2}Line 5\n\n {3}› reach\n\n {5}reach 00/);
    const less = (await press(line, " 07")).screen;
    assert.equal(listed(less), 1);
    assert.match(less.text, /! {2}Line 5\n\n {3}› reach 07\n\n {5}reach 07/);
});

test("a line printed above the cheat line is one write, and so is the running command's answer", async (t) => {
    let answer;
    const line = await cheatLine(t, {
        run: () => new Promise((done) => (answer = () => done({ ok: true, message: "Done." }))),
    });
    await settle();
    await press(line, "candy");
    const from = line.out.length;
    line.board.log("warn", "Something to know");
    assert.equal(line.out.length, from + 1);
    let { text } = screenOf(line.out, line.size);
    assert.match(text, /! {2}Something to know\n\n {3}› candy\n\n {5}wide candy/);

    ({ text } = (await press(line, "\r")).screen);
    assert.match(text, /! {2}Something to know\n {3}› wide candy\n/, "the command stays while it runs");
    assert.doesNotMatch(text, / {5}wide candy/);
    answer();
    await line.opened();
    await settle();
    ({ text } = screenOf(line.out, line.size));
    assert.match(text, /Something to know\n {3}› wide candy {6}Done\.\n\n {3}› Type a cheat/);
});

test("in a narrow window the hints and the question fit, and nothing stays behind", async (t) => {
    const line = await cheatLine(t, { columns: 40, choices: [...MANY, CHOICES[3]] });
    await settle();
    const empty = screenOf(line.out, line.size).text;
    for (const key of "reach") assert.match((await press(line, key)).screen.text, /\d\d more\. Keep typing/);
    for (let i = 0; i < 5; i++) await press(line, "\x7f");
    assert.equal(screenOf(line.out, line.size).text, empty);
    await press(line, "drop");
    assert.match((await press(line, "\r")).screen.text, / {3}› drop\n\n {5}Type a value after it/);
    await press(line, "\x7f".repeat(4));
    assert.equal(screenOf(line.out, line.size).text, empty);
});

test("in a narrow window the update question wraps, whole", async (t) => {
    const line = await updateQuestion(t, { columns: 40 });
    await settle();
    const { text } = screenOf(line.out, line.size);
    assert.match(text, / {3}Update to 9\.9\.9\? The injector closes\n {3}for it\.\n\n {3}Y {2}Update/);
    line.type("n");
    await line.opened();
    await settle();
    const after = screenOf(line.out, line.size).text;
    assert.doesNotMatch(after, /for it|Y {2}Update/);
    assert.match(after, /Not updated\.\n\n {3}› Type a cheat/);
});

test("typed characters that take two columns stay on one row, with the cursor behind them", async (t) => {
    const line = await cheatLine(t, { columns: 60 });
    await settle();
    const empty = screenOf(line.out, line.size).text;
    for (const typed of ["漢", "あ", "😀"]) {
        for (let i = 1; i <= 40; i++) {
            const { screen } = await press(line, typed);
            assert.equal(screen.text.match(/›/g).length, 1, `${i} of ${typed}`);
            const shown = Math.min(i, 27); // 54 columns
            const at = screen.lines.findIndex((row) => row.includes("›"));
            assert.equal(screen.lines[at], `   › ${typed.repeat(shown)}`);
            assert.deepEqual(screen.cursor, { row: at, col: 5 + 2 * shown });
        }
        line.prompt().input = "";
        line.prompt().cursor = 0;
        await line.prompt().complete();
        await settle();
        assert.equal(screenOf(line.out, line.size).text, empty);
    }
});

test("a long command that runs while the window gets narrower leaves no copy", async (t) => {
    let answer;
    const line = await cheatLine(t, {
        run: () => new Promise((done) => (answer = () => done({ ok: true, message: "Done." }))),
    });
    await settle();
    await press(line, `${"word ".repeat(18)}end`);
    await press(line, "\r");
    const from = await line.resize(43);
    const shown = () => screenOf(line.out.slice(from), line.size).text;
    assert.equal(shown().match(/›/g).length, 1);
    answer();
    await line.opened();
    await settle();
    assert.equal(shown().match(/› word/g).length, 1);
    assert.match(shown(), / {3}› word [^\n]*…\n {5}Done\.\n\n {3}› Type a cheat/);
});

test("a line and an answer with characters of two columns wrap whole", async (t) => {
    const line = await cheatLine(t, { columns: 60, run: async () => ({ ok: true, message: "漢".repeat(40) }) });
    await settle();
    line.board.log("warn", `${"字".repeat(30)} ${"語".repeat(30)}`);
    await press(line, "漢字");
    line.type("\r");
    await line.opened();
    await settle();
    const { text } = screenOf(line.out, line.size);
    for (const [c, times] of [
        ["字", 31],
        ["語", 30],
        ["漢", 41],
    ])
        assert.equal(text.split(c).length - 1, times, c);
    assert.match(text, / {3}› 漢字 {12}漢/);
});

// Each batch comes in at once, as keys do that were typed while the console was busy.
for (const [what, keys, expected] of [
    ["the whole text", "reach\r", ["godlike reach"]],
    ["a text corrected on the way", "reacx\x7fh\r", ["godlike reach"]],
    ["a text with no match, as typed", "fail 0\r", ["fail 0"]],
    ["a row picked with the arrows", "a\x1b[B\x1b[B\r", ["wide candy"]],
    ["the last command again", "candy\r\x1b[1;5A\r", ["wide candy", "wide candy"]],
    ["two commands", "candy\rreach\r", ["wide candy", "godlike reach"]],
])
    test(`fast typing and Enter runs what the list shows for ${what}`, async (t) => {
        const line = await cheatLine(t);
        line.type(keys);
        await until(() => line.ran.length === expected.length, "the commands run");
        assert.deepEqual([line.ran, line.errors], [expected, []]);
    });

const LOOKALIKES = [
    { value: "unlock rifts", message: "rifts, and the portals to them" },
    { value: "unlock portals", message: "portals" },
    { value: "drop CopperBar", message: "Copper Bar", needsParam: true },
    { value: "drop Copper", message: "Copper Ore", needsParam: true },
    { value: "drop Hat17", message: "Copper Helmet 1", needsParam: true },
    { value: "bags on", message: "use a bag", needsParam: true },
    { value: "bags on InvBag1", message: "a bag" },
    CHOICES[2],
];
for (const [what, keys, expected] of [
    ["an exact command that an earlier one matches too", "unlock portals\r", "unlock portals"],
    ["one with a space behind it", "unlock portals \r", "unlock portals"],
    ["one with two spaces in it", "unlock  portals\r", "unlock portals"],
    ["a value with two spaces before it", "drop Copper  1 \r", "drop Copper 1"],
    ["one in other letters", "UNLOCK Portals\r", "unlock portals"],
    ["a command with a value that matches another one", "drop Copper 1\r", "drop Copper 1"],
    ["a value picked from the command's own list", "bags on 1\r", "bags on InvBag1"],
    ["a cheat that asked for its value, with one", "drop copper\r 1\r", "drop Copper 1"],
    ["a cheat that asked for its value, without one", "drop copper\r\r", "drop Copper"],
    ["a cheat that asked, with a space", "drop copper\r \r", "drop Copper"],
    ["a cheat that asked, after the arrows", "copper\r\x1b[B\x1b[B\t\x1b[A\x1b[6~\r", "drop CopperBar"],
])
    test(`Enter runs what is typed: ${what}`, async (t) => {
        const line = await cheatLine(t, { choices: LOOKALIKES });
        line.type(keys);
        await until(() => line.ran.length, "the command runs");
        assert.deepEqual([line.ran, line.errors], [[expected], []]);
    });

test("each cheat that takes a value asks for it, also after another one asked", async (t) => {
    const line = await cheatLine(t, { choices: LOOKALIKES });
    await press(line, "drop copper\r");
    const { screen } = await press(line, "bar\r");
    assert.match(screen.text, /› drop CopperBar\n\n {5}Type a value after it/);
    assert.deepEqual(line.ran, []);
    line.type(" 5\r");
    await until(() => line.ran.length, "it runs");
    assert.deepEqual(line.ran, ["drop CopperBar 5"]);
});

test("every command the injector has, typed in full, is the first in its list", async (t) => {
    const { runtime } = await createFakeGame();
    const { result } = await runtime.evaluate({ expression: "getAutoCompleteSuggestions()" });
    const line = await cheatLine(t, { choices: result.value });
    const { options, state } = line.prompt();
    assert.ok(state._choices.length > 2000);
    const wrong = state._choices.filter(({ value }) => options.suggest(value, state._choices)[0].value !== value);
    assert.deepEqual(
        wrong.map(({ value }) => value),
        []
    );
});

const CTRL = Object.fromEntries(
    [..."abcdefghijklmnopqrstuvwxyz"].map((letter, i) => [`Ctrl+${letter.toUpperCase()}`, String.fromCharCode(i + 1)])
);
const F = "OP OQ OR OS [15~ [17~ [18~ [19~ [20~ [21~ [23~ [24~"
    .split(" ")
    .map((code, i) => [`F${i + 1}`, `\x1b${code}`]);
const OTHERS = {
    Insert: "[2~",
    Delete: "[3~",
    Home: "[H",
    End: "[F",
    PageUp: "[5~",
    PageDown: "[6~",
    "Shift+Tab": "[Z",
};
const ARROWS = [..."ABCD"].flatMap((way) =>
    ["", "1;2", "1;3", "1;5"].map((held) => [`arrow ${held}${way}`, `\x1b[${held}${way}`])
);

test("no key locks the cheat line or changes its list unseen", async (t) => {
    const line = await cheatLine(t);
    const keys = { ...CTRL, ...Object.fromEntries(F), ...Object.fromEntries(ARROWS) };
    for (const [name, code] of Object.entries(OTHERS)) keys[name] = `\x1b${code}`;
    // These have a job: closing, Backspace, and Enter; the history has nothing to bring back but the same command.
    for (const name of ["Ctrl+C", "Ctrl+H", "Ctrl+J", "Ctrl+M"]) delete keys[name];
    for (const [name, key] of Object.entries(keys)) {
        await line.opened();
        const before = line.ran.length;
        line.type(`candy${key}`);
        await settle();
        line.type("\r");
        await until(() => line.ran.length > before, `${name}, then Enter`);
        if (name !== "arrow 1;5B") assert.equal(line.ran.at(-1), "wide candy", name); // Ctrl+Down: past the newest, empty
    }
    assert.deepEqual([line.errors, line.exits], [[], []]);
});

test("Ctrl+C right behind Enter closes the injector", async (t) => {
    const line = await cheatLine(t);
    line.type("candy\r\x03");
    await until(() => line.exits.length, "it closes");
    assert.deepEqual(line.exits, [130]);
});

test("End marks the last match and Home the first, in a long list and a short one", async (t) => {
    const line = await cheatLine(t, { choices: MANY });
    await press(line, "reach");
    const picked = () => line.prompt().focused.value;
    const end = (await press(line, "\x1b[F")).screen;
    assert.equal(picked(), "reach 39");
    assert.match(end.lines.filter((row) => / {5}reach/.test(row)).at(-1), /reach 39/);
    await press(line, "\x1b[H");
    assert.equal(picked(), "reach 00");
    await press(line, " 3\x1b[F");
    assert.equal(picked(), "reach 39");
    await press(line, "9\x1b[F");
    assert.equal(picked(), "reach 39");
});

for (const [name, key] of [
    ["down", "\x1b[B"],
    ["up", "\x1b[A"],
    ["Tab", "\t"],
    ["End", "\x1b[F"],
])
    test(`${name} while nothing matches leaves the next text's first match picked`, async (t) => {
        const line = await cheatLine(t);
        await press(line, `zzz${key}`);
        await press(line, `${"\x7f".repeat(3)}candy`);
        assert.equal(line.prompt().focused?.value, "wide candy");
        await press(line, `${"\x7f".repeat(5)}zzz${key}`);
        line.type(`${"\x7f".repeat(3)}drop\r 5\r`);
        await until(() => line.ran.length, "it runs");
        assert.deepEqual(line.ran, ["drop 5"]);
    });

test("Page Up and Page Down reach the whole last answer under the fixed board", async (t) => {
    const message = Array.from({ length: 64 }, (_, i) => `row-${i + 1}!`).join("\n");
    const line = await cheatLine(t, { rows: 24, run: async () => ({ ok: true, message }) });
    line.type("wide candy\r");
    await until(() => line.replies.length, "the answer");
    await line.opened();
    await settle();
    const bottom = screenOf(line.out, line.size);
    assert.match(bottom.text, /row-64!/);
    assert.match(bottom.text, /PgUp \/ PgDn/);
    const seen = new Set();
    for (let i = 0; i < 12; i++) {
        const screen = i ? (await press(line, "\x1b[5~")).screen : bottom;
        assert.deepEqual(screen.lines.slice(0, 6), bottom.lines.slice(0, 6));
        for (const match of screen.text.matchAll(/row-(\d+)!/g)) seen.add(Number(match[1]));
    }
    assert.equal(seen.size, 64);
    line.board.log("warn", "a later warning");
    assert.match(screenOf(line.out, line.size).text, /row-1!/);
    const down = (await press(line, "\x1b[6~".repeat(12))).screen;
    assert.match(down.text, /row-64!/);
    assert.match(down.text, /a later warning/);
    await press(line, "\x1b[5~");
    await press(line, "reach");
    assert.equal(line.prompt().input, "reach");
    assert.deepEqual(line.ran, ["wide candy"]);
});

test("clearing the suggestions brings back even an answer too short to page", async (t) => {
    const message = Array.from({ length: 11 }, (_, i) => `row-${i + 1}!`).join("\n");
    const line = await cheatLine(t, { rows: 24, choices: MANY, run: async () => ({ ok: true, message }) });
    line.type("reach 00\r");
    await until(() => line.replies.length, "the short answer");
    await line.opened();
    assert.match(screenOf(line.out, line.size).text, /row-1!/);
    assert.ok(listed((await press(line, "re")).screen) > 3);
    const cleared = (await press(line, "\x7f\x7f")).screen;
    assert.doesNotMatch(cleared.text, /PgUp/);
    assert.equal(cleared.text.match(/row-\d+!/g)?.length, 11);
});

test("a narrow resize wraps the whole answer, including wide characters at the edge", async (t) => {
    const value = "ABCDEFGHIJKLMNOPQR界!";
    const message = Array(25).fill(value).join("\n");
    const line = await cheatLine(t, { rows: 24, run: async () => ({ ok: true, message }) });
    line.type("wide candy\r");
    await until(() => line.replies.length, "the wide answer");
    await line.opened();
    await until(() => screenOf(line.out, line.size).text.includes("PgUp"), "the paging hint before resizing");
    const from = await line.resize(25);
    const shown = () => screenOf(line.out.slice(from), line.size).lines;
    const complete = () =>
        shown().some((row, i, rows) => row.trim() === value.slice(0, 18) && rows[i + 1]?.trim() === "界!");
    assert.ok(complete(), "the last row keeps its suffix");
    line.type("\x1b[5~".repeat(12));
    await until(() => shown().some((row) => row.includes("wide candy")), "the first page after resizing");
    assert.ok(complete(), "the first page keeps the same suffix");
});

test("Page Up and Page Down leave the list as it is, so the cheat line stays in the window", async (t) => {
    const line = await cheatLine(t, { choices: MANY, rows: 20 });
    const { text } = (await press(line, "reach")).screen;
    for (const key of ["\x1b[6~", "\x1b[5~"]) assert.equal((await press(line, key.repeat(14))).screen.text, text);
});

test("an emoji goes with one Backspace, and the arrows step over it whole", async (t) => {
    const line = await cheatLine(t);
    const typed = async (keys) => (await press(line, keys), line.prompt().input);
    assert.equal(await typed("a😀👍🏽b"), "a😀👍🏽b");
    assert.equal(await typed("\x7f\x7f"), "a😀");
    assert.equal(await typed("\x1b[Dx"), "ax😀");
    assert.equal(await typed("\x1b[3~"), "ax");
    assert.equal(await typed("😀\x1b[D\x1b[Cy"), "ax😀y");
});

for (const env of [{ NO_COLOR: "1" }, { TERM: "dumb" }]) {
    const name = Object.keys(env)[0];
    test(`without the board (${name}) the cheat line opens and runs what is typed`, async (t) => {
        const line = await cheatLine(t, { env });
        line.type("reach\rcandy\r");
        await until(() => line.ran.length === 2, "both run");
        assert.deepEqual([line.ran, line.errors], [["godlike reach", "wide candy"], []]);
        await line.opened();
        line.type("\x03");
        await until(() => line.exits.length, "Ctrl+C");
    });
}

test("without the board a Y typed early doesn't start the update either", async (t) => {
    const line = await updateQuestion(t, { keys: "update\ry", env: { NO_COLOR: "1" } });
    await settle();
    assert.deepEqual([line.updates, line.replies], [[], []]);
    line.type("y");
    await until(() => line.updates.length, "a Y at the question");
});

test("Enter with nothing typed runs nothing: no list shows", async (t) => {
    const line = await cheatLine(t);
    line.type("\r");
    await new Promise((done) => setTimeout(done, 30));
    line.type("candy\r");
    await until(() => line.ran.length, "the next command");
    assert.deepEqual(line.ran, ["wide candy"]);
});

test("Esc and then a letter types the letter; keys without a character type nothing", async (t) => {
    const line = await cheatLine(t);
    line.type("\x1bc"); // Esc and c within half a second: the terminal's Alt+C
    line.type("a\x1b[15~\x1b[2~\x07ndy"); // F5, Insert, Ctrl+G
    await until(() => /y$/.test(line.prompt().input), "the text is in");
    assert.equal(line.prompt().input, "candy");
});

test("keys typed while a cheat runs wait for the next line, and Ctrl+C still closes", async (t) => {
    let answer;
    const line = await cheatLine(t, {
        run: () => new Promise((done) => (answer = () => done({ ok: true, message: "Done." }))),
    });
    const first = line.prompt();
    line.type("candy\r");
    await until(() => answer, "the cheat runs");
    line.type("rea");
    line.type("ch");
    await new Promise((done) => setTimeout(done, 30));
    assert.ok(!line.raw.includes(false), "the console never writes the keys itself");
    answer();
    await until(() => line.prompt() && line.prompt() !== first && line.prompt().input === "reach", "the keys are in");
    line.type("\r");
    await until(() => line.ran.length === 2, "the second cheat");
    assert.deepEqual(line.ran, ["wide candy", "godlike reach"]);
    line.type("\x03");
    await until(() => line.exits.length, "Ctrl+C while the cheat runs");
    assert.deepEqual([line.exits, line.errors], [[130], []]);
});

test("keys typed ahead never answer the update question", async (t) => {
    const line = await updateQuestion(t, { keys: "update\ry" });
    await new Promise((done) => setTimeout(done, 30));
    assert.deepEqual([line.updates, line.replies], [[], []]);
    line.type("y");
    await until(() => line.updates.length, "a Y at the question");
});

test("the last command, brought back, is one drawing", async (t) => {
    const line = await cheatLine(t);
    line.type("candy\r");
    await until(() => line.ran.length, "the command");
    await line.opened();
    await settle();
    const { writes, screen } = await press(line, "\x1b[1;5A");
    assert.equal(writes.length, 1);
    assert.match(screen.text, / {3}› wide candy\n\n {5}wide candy/);
});
