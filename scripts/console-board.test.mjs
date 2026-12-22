// The console window's status board (src/modules/cli/board.js): the cheat prompt under it survives a printed line
// and a smaller window, and a cheat that failed stays in the log at every log level without showing twice.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { importRepo, loadCommonJs, loadGame, until } from "./known-bugs/index.mjs";

const { version: VERSION } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

const patched = new WeakMap();
/** Set `obj[key]` for this test only. */
function patch(t, obj, key, value) {
    const before = Object.getOwnPropertyDescriptor(obj, key);
    Object.defineProperty(obj, key, { value, configurable: true, writable: true });
    const done = patched.get(t) ?? patched.set(t, new Map()).get(t);
    if (done.get(obj)?.has(key)) return; // patched again in the same test: the first one's undo is the real one
    done.set(obj, (done.get(obj) ?? new Set()).add(key));
    t.after(() => (before ? Object.defineProperty(obj, key, before) : delete obj[key]));
}

const WHITE = "38;2;242;242;244;1";
const MUTED = "38;2;154;154;163";
const FAINT = "38;2;136;136;145";
const DIM = "38;2;76;76;84";
const LAVENDER = "38;2;185;175;255";
const AMBER = "38;2;255;194;77";
const RED = "38;2;255;138;128";
const BLACK = "48;2;11;11;12";
const BLOCK = "48;2;17;17;19";

const CHEATS =
    "wide cardpassive,wide nogamingpop,wide guild,wide mtx,wide autoloot,wide candy,w1 companion,w3 bettercog";
const AUTOMATIONS = "Bubba,Gaming,Gem shop,Orion,Pets,Poppy,Refinery,Shops,Tar Pit,Upgrade Vault,Cogs,Cooking";
const lists = (cheats = CHEATS, automations = AUTOMATIONS) => ({
    cheats: cheats ? cheats.split(",") : [],
    automations: automations ? automations.split(",") : [],
});

/** A board that has started in a window of `size`, with `now` on; returns it and what its window shows. */
function readyBoard(t, size, now = lists()) {
    const out = fakeConsole(t, size);
    const board = loadCommonJs("src/modules/cli/board.js");
    board.start();
    board.part(0, "work");
    board.part(0, "done", { word: "Started" });
    board.part(1, "done", { word: "Connected" });
    board.setOn(now);
    board.part(2, "done", { word: "Loaded" });
    board.part(3, "done", { word: "http://localhost:8080", link: true });
    board.ready();
    return { board, out, screen: () => screenOf(out, size) };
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

/**
 * What a window of `columns` x `rows` shows after the writes in `out`: its rows as text, and `at(row, text)`, the
 * colours of a text in a row (the last SGR it was written with). Follows only what the board writes: cursor moves,
 * erases, the scroll region and line feeds. A cell the console fills by itself gets the colours set at that moment.
 */
function screenOf(out, { columns = 80, rows = 24 } = {}) {
    let sgr = "0";
    const blank = () => Array.from({ length: columns }, () => ({ c: " ", sgr }));
    const grid = Array.from({ length: rows }, blank);
    let [row, col, top, bottom, kept] = [0, 0, 0, rows - 1, [0, 0, "0"]];
    const tokens = /\x1b\[(\??)([\d;]*)([A-Za-z])|\x1b([78])|\x1b\].*?\x07|(\n)|([^\x1b])/gsu; // eslint-disable-line no-control-regex
    for (const [, priv, args, code, cursor, feed, c] of out.join("").matchAll(tokens)) {
        const [a = 0, b = 0] = (args ?? "").split(";").map(Number);
        if (cursor === "7") kept = [row, col, sgr];
        else if (cursor === "8") [row, col, sgr] = kept;
        else if (feed) {
            col = 0;
            if (row !== bottom) row = Math.min(row + 1, rows - 1);
            else grid.splice(bottom, 0, blank()) && grid.splice(top, 1);
        } else if (c) {
            assert.ok(col < columns, `a row is wider than the window: ${grid[row].map((cell) => cell.c).join("")}`);
            grid[row][col++] = { c, sgr };
        } else if (priv) continue;
        else if (code === "m") sgr = args || "0";
        else if (code === "H") [row, col] = [(a || 1) - 1, (b || 1) - 1];
        else if (code === "G") col = (a || 1) - 1;
        else if (code === "A") row = Math.max(0, row - (a || 1));
        else if (code === "r") [top, bottom, row, col] = [(a || 1) - 1, (b || rows) - 1, 0, 0];
        else if (code === "K") grid[row] = blank();
        else if (code === "J") grid.forEach((_, i) => (grid[i] = blank()));
    }
    const lines = grid.map((cells) =>
        cells
            .map((cell) => cell.c)
            .join("")
            .trimEnd()
    );
    const find = (text) => {
        const y = lines.findIndex((line) => line.includes(text));
        assert.notEqual(y, -1, `"${text}" is on the screen:\n${lines.join("\n")}`);
        return { y, x: lines[y].indexOf(text) };
    };
    return {
        lines,
        text: lines.join("\n"),
        find,
        style: (text) => (({ y, x }) => grid[y][x].sgr)(find(text)),
        cells: grid.flat(),
    };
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
    fakeConsole(t, { columns: 80, rows: 24 }); // room for 8 choices under the block, not 15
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
    assert.equal(prompt.limit, 8);
    assert.equal(prompt.focused.value, "c14", "the same cheat stays picked");
    assert.ok(prompt.visible.includes(prompt.focused), "and it is on the screen");
});

/** Escape codes readable for a regex (ESLint refuses control characters in one). */
const esc = (text) => text.replaceAll("\x1b", "ESC");

/** The cheat line with `input` typed and the cursor at `cursor`, as stylePrompt draws it; returns what it writes. */
function drawCheatLine(board, input, cursor, choices = []) {
    const lines = [];
    const prompt = { state: { size: 0, cursor }, input, options: {}, choices, index: 0 };
    Object.defineProperty(prompt, "limit", { get: () => prompt.options.limit });
    Object.defineProperty(prompt, "visible", { get: () => choices.slice(0, prompt.options.limit) });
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

test("one stop screen at a time, taken back by a load that got the cheats, but not once the player chose", async (t) => {
    const out = fakeConsole(t);
    const keys = [];
    patch(t, process.stdin, "on", (event, handler) => (keys.push(handler), process.stdin));
    const board = loadCommonJs("src/modules/cli/board.js");
    const screen = {
        word: "Didn't load",
        head: "The cheats didn't get into the game",
        hint: "",
        error: "",
        logFile: "",
    };
    board.start();
    board.part(0, "done");
    board.part(1, "done");

    const first = board.stop(screen);
    const heads = () => out.join("").split(screen.head).length - 1;
    const shown = heads();
    assert.ok(shown > 0);
    board.stop(screen); // another load without the cheats
    assert.equal(heads(), shown, "the screen shows once");

    assert.equal(board.resume(), true);
    assert.equal(await first, "resumed");
    out.length = 0;
    board.part(2, "done", { word: "Loaded" });
    assert.match(out.join(""), /Loaded/, "the start goes on");

    const second = board.stop(screen);
    keys.at(-1)("\r");
    assert.equal(await second, "retry");
    assert.equal(board.resume(), false, "Try again already started");
});

test("while it starts, each part says where it is; the lists come once the cheats are loaded", (t) => {
    const size = { columns: 112, rows: 30 };
    const out = fakeConsole(t, size);
    const board = loadCommonJs("src/modules/cli/board.js");
    const shows = () => screenOf(out, size);
    board.start();
    board.part(0, "work");
    board.setOn(lists()); // the game can tell before the board says the cheats are loaded
    assert.deepEqual(shows().lines.slice(0, 9), [
        "",
        `   Idleon Injector  ${VERSION}`,
        "",
        "   Steam   Starting",
        "   Game    Waiting",
        "   Cheats  Waiting",
        "   Menu    Waiting",
        "",
        "",
    ]);
    assert.equal(shows().style("Starting"), `0;${MUTED};${BLOCK}`);
    assert.equal(shows().style("Waiting"), `0;${DIM};${BLOCK}`);

    board.part(0, "done", { word: "Started" });
    assert.equal(shows().style("Started"), `0;${WHITE};${BLOCK}`);
    assert.match(shows().text, /Game {4}Connecting/);
    board.part(1, "done", { word: "Connected" });
    assert.match(shows().text, /Cheats {2}Loading/);
    assert.doesNotMatch(shows().text, /Cheats on/);
    board.part(2, "done", { word: "Loaded" });
    assert.match(shows().text, /Menu {4}Opening/);
    assert.match(shows().text, /Cheats on {2}8/);
    board.part(3, "done", { word: "http://localhost:8080", link: true });
    assert.equal(shows().style("http://localhost:8080"), `0;${LAVENDER};1;${BLOCK}`);

    board.platform(true);
    assert.match(shows().text, /Browser {2}Started/, "web mode names the browser");
});

test("a wide window shows the cheats and the automations side by side, with what is left over counted", (t) => {
    const { screen } = readyBoard(t, { columns: 112, rows: 30 });
    assert.deepEqual(screen().lines.slice(1, 9), [
        `   Idleon Injector  ${VERSION}`.padEnd(38) + "Cheats on  8".padEnd(40) + "Automations  12",
        "",
        "   Steam   Started".padEnd(38) + "wide cardpassive  wide candy".padEnd(40) + "Bubba         Poppy",
        "   Game    Connected".padEnd(38) + "wide nogamingpop  w1 companion".padEnd(40) + "Gaming        Refinery",
        "   Cheats  Loaded".padEnd(38) + "wide guild        w3 bettercog".padEnd(40) + "Gem shop      Shops",
        "   Menu    http://localhost:8080".padEnd(38) + "wide mtx".padEnd(40) + "Orion         Tar Pit",
        "".padEnd(38) + "wide autoloot".padEnd(40) + "Pets          3 more",
        "",
    ]);
    assert.equal(screen().style("3 more"), `0;${FAINT};${BLOCK}`);
    assert.equal(screen().style("wide guild"), `0;${MUTED};${BLOCK}`);
});

test("a cheat or automation switched on or off shows right away, without moving the line being typed", (t) => {
    const { board, out, screen } = readyBoard(t, { columns: 112, rows: 30 });
    board.setOn(lists(`${CHEATS},zz new`, "Pets"));
    assert.match(screen().text, /Cheats on {2}9/);
    assert.match(screen().text, /zz new/);
    assert.match(screen().text, /Automations {2}1\n/);
    assert.doesNotMatch(screen().text, /Bubba|more/, "what went off is gone");
    assert.match(esc(out.at(-1)), /^ESC7.*ESC8$/s, "the cursor stays where the player types");

    out.length = 0;
    board.setOn(lists(`${CHEATS},zz new`, "Pets"));
    assert.deepEqual(out, [], "nothing changed, nothing drawn");

    board.setOn(lists("", ""));
    assert.match(out.join(""), /None/);
});

test("nothing on says so, and very many on still fit the block", (t) => {
    const many = Array.from({ length: 140 }, (_, i) => `wide cheat${i}`).join(",");
    for (const columns of [58, 60, 80, 99, 100, 112, 160, 240]) {
        const none = readyBoard(t, { columns, rows: 24 }, lists("", "")).screen();
        assert.match(none.text, /Cheats on {2}0/);
        assert.match(none.text, /None/);

        const { lines, text } = readyBoard(t, { columns, rows: 24 }, lists(many, many)).screen();
        assert.match(text, /Cheats on {2}140/);
        // What is shown and the "N more" add up to the count.
        const cheats = lines
            .slice(3, 8)
            .map((line) => line.slice(38, columns >= 100 ? line.indexOf("Auto") : undefined));
        if (columns < 100) {
            const shown = cheats.join(" ").match(/cheat\d+/g).length;
            assert.equal(shown + Number(cheats.join(" ").match(/(\d+) more/)[1]), 140);
        }
    }
});

test("a narrower window lets the automations go first, under the cheats when it is tall enough", (t) => {
    const under = readyBoard(t, { columns: 80, rows: 30 }).screen();
    assert.ok(under.find("Automations").y > under.find("wide autoloot").y);
    assert.equal(under.find("Automations").x, 3);
    assert.match(under.text, /\d+ more/);

    const away = readyBoard(t, { columns: 99, rows: 24 }).screen();
    assert.match(away.text, /Cheats on/);
    assert.doesNotMatch(away.text, /Automations/);

    const alone = readyBoard(t, { columns: 50, rows: 24 }).screen();
    assert.match(alone.text, /http:\/\/localhost:8080/);
    assert.doesNotMatch(alone.text, /Cheats on/);
});

test("names are shown whole or cut after a word, at every width", (t) => {
    const names = "Summoning Autoplay,Sushi Auto Play,Resource Fund,Critter Traps,Construction";
    const cheats = "wide some very long cheat name that nobody has yet,wide a,unlock everything at once";
    const words = new Set(`${names},${cheats}`.split(/[ ,]/));
    for (let columns = 58; columns <= 180; columns++) {
        const { lines } = readyBoard(t, { columns, rows: 30 }, lists(cheats, names)).screen();
        const block = lines.slice(3, 13).map((line, i) => (i < 5 ? line.slice(38) : line));
        for (const word of block.join(" ").split(/\s+/).filter(Boolean)) {
            const known = words.has(word.replace("…", "")) || /^(\d+|more|Automations)$/.test(word);
            assert.ok(known, `"${word}" is whole at ${columns} columns`);
        }
    }
});

test("60 columns and 15 rows: the parts, the cheats and three suggestions fit", (t) => {
    const size = { columns: 60, rows: 15 };
    const { board, out, screen } = readyBoard(t, size);
    assert.match(screen().lines[4], /Menu {4}http:\/\/localhost:8080 {6}wide mtx/);
    board.result("godlike reach", "Activated reach set to 666.");
    const choices = Array.from({ length: 15 }, (_, i) => ({
        value: `reach${i}`,
        displayMessage: "makes the reach longer",
    }));
    out.push(drawCheatLine(board, "reach", 5, choices), "");
    const { text } = screen();
    for (const shown of ["Idleon Injector", "› reach", "reach0", "reach2", "12 more"])
        assert.ok(text.includes(shown), shown);
});

test("the picked suggestion is white and bold on its own row; a long description ends after a word", (t) => {
    const size = { columns: 80, rows: 24 };
    const { board, out, screen } = readyBoard(t, size);
    const about = "sets the reach of every character on this account to the number you give";
    out.push(
        drawCheatLine(board, "reach", 5, [{ value: "godlike reach", displayMessage: about }, { value: "reach b" }])
    );
    assert.equal(screen().style("godlike reach"), `0;${WHITE};48;2;30;30;33`);
    assert.equal(screen().style("sets the reach"), `0;${MUTED};48;2;30;30;33`);
    assert.match(screen().text, /sets the reach of every character on this account…\n/);
    assert.equal(screen().style("reach b"), `0;38;2;203;203;209;${BLACK}`);
});

test("a warning names its part in amber and says more under the block", (t) => {
    const size = { columns: 112, rows: 30 };
    const out = fakeConsole(t, size);
    const board = loadCommonJs("src/modules/cli/board.js");
    board.start();
    board.log("warn", "Steam didn't start the game. Start it yourself.");
    board.part(0, "warn", { word: "Start it yourself" });
    const waits = screenOf(out, size);
    assert.equal(waits.style("Start it yourself"), `0;${AMBER};1;${BLOCK}`);
    assert.match(waits.text, /Game {4}Connecting/, "the game is what it waits for");
    assert.match(waits.text, / {3}! {2}Steam didn't start the game/);

    board.part(0, "done", { word: "Started" });
    board.part(1, "done", { word: "Connected" });
    board.setOn(lists());
    board.part(2, "warn", { word: "2 didn't start" });
    board.part(3, "fail", { word: "Port 8080 is busy" });
    board.ready();
    const now = screenOf(out, size);
    assert.equal(now.style("2 didn't start"), `0;${AMBER};1;${BLOCK}`);
    assert.equal(now.style("Port 8080 is busy"), `0;${RED};1;${BLOCK}`);
    assert.match(now.text, /Cheats on/, "the cheats that did start are listed");
});

test("the menu turned off is quiet, and cheats that didn't load have no lists", (t) => {
    const size = { columns: 112, rows: 30 };
    const { board, screen } = readyBoard(t, size);
    board.part(3, "off", { word: "Off" });
    assert.equal(screen().style("Off"), `0;${MUTED};${BLOCK}`);
    board.part(2, "fail", { word: "Didn't load" });
    assert.doesNotMatch(screen().text, /Cheats on|Automations/);
});

test("a newer version gets a row under the menu's", (t) => {
    const { board, screen } = readyBoard(t, { columns: 60, rows: 24 });
    board.setUpdate("v3.10.12");
    assert.match(screen().lines[7], /^ {3}Update {2}Type update for 3\.10\.12 {4}4 more/);
});

test("the stop screen: the failed part red, the lists gone, what to do and the log file, at every size", (t) => {
    for (const size of [
        { columns: 112, rows: 30 },
        { columns: 80, rows: 24 },
        { columns: 60, rows: 15 },
        { columns: 40, rows: 15 },
        { columns: 40, rows: 10 },
    ]) {
        const { board, screen } = readyBoard(t, size);
        board.part(1, "work"); // as a start that hasn't got past the game
        void board.stop({
            word: "Didn't answer",
            head: "Can't reach the game",
            hint: "Close the game if it's open, then try again. The injector starts it for you.",
            error: "Timeout",
            logFile: "logs/idleon-injector-2026-12-22.log",
        });
        const { text, style } = screen();
        if (size.columns > 40) assert.equal(style("Didn't answer"), `0;${RED};1;${BLOCK}`);
        assert.equal(style("Can't reach the game"), `0;${WHITE};${BLACK}`);
        assert.doesNotMatch(text, /Cheats on|Automations|Loaded|localhost/);
        assert.match(text, /Enter {2}Try again {8}Esc {2}Close/);
        assert.match(text, /starts it\s+for\s+you\./, "the hint is there to its end");
        assert.match(text, /Still stuck\? Ask in #ask-lumbot/, "the support line from its start");
        if (size.rows > 10) assert.match(text, /logs\/idleon-injector-2026-12-22\.log/);
    }
});

test("a question waits in the board's look, and leaves its rows when it is answered", (t) => {
    const size = { columns: 80, rows: 24 };
    const { board, out, screen } = readyBoard(t, size);
    const prompt = { state: { size: 0 }, options: { message: "Update to 3.2.0? The injector closes for it." } };
    Object.assign(prompt, { clear() {}, write: (text) => out.push(text) });
    board.styleQuestion(prompt, { yes: "Update", no: "Not now" });
    prompt.render();
    assert.match(
        screen().text,
        / {3}Update to 3\.2\.0\? The injector closes for it\.\n\n {3}Y {2}Update {8}N {2}Not now/
    );
    out.length = 0;
    prompt.state.submitted = true;
    prompt.render();
    assert.deepEqual(out, []);
});

test("the whole window is painted: no cell keeps the player's own colours, whatever was printed or resized", (t) => {
    const size = { columns: 90, rows: 20 };
    const { board, out } = readyBoard(t, size);
    for (let i = 0; i < 40; i++)
        board.result(`cheat ${i}`, "an answer that is longer than one row of this window. ".repeat(3), i % 2);
    board.log("error", "Something failed in the background");
    out.push(drawCheatLine(board, "cheat", 5, [{ value: "cheat 1", displayMessage: "a cheat" }]));
    for (const { sgr } of screenOf(out, size).cells) assert.match(sgr, /48;2;(11;11;12|17;17;19|30;30;33)$/);
});

test("printed lines fit the window again after a resize", (t) => {
    const size = { columns: 112, rows: 30 };
    const out = fakeConsole(t, size);
    let resized;
    patch(t, process.stdout, "on", (event, handler) => ((resized = handler), process.stdout));
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const board = loadCommonJs("src/modules/cli/board.js");
    board.start();
    board.ready();
    board.result("wide autoloot", "Activated autoloot, and a long answer about everything it does for every item.");
    out.length = 0;
    process.stdout.columns = 60;
    resized();
    t.mock.timers.tick(100);
    const { text } = screenOf(out, { columns: 60, rows: 30 });
    assert.match(
        text,
        /› wide autoloot {3}Activated autoloot, and a long answer\n {21}about everything it does for every\n {21}item\./
    );
});

test("plain output names the parts and how many are on, without colours", (t) => {
    const out = fakeConsole(t, { tty: false });
    const board = loadCommonJs("src/modules/cli/board.js");
    board.start();
    board.part(0, "work");
    board.part(0, "done", { word: "Started" });
    board.part(1, "done", { word: "Connected" });
    board.setOn(lists("wide mtx", "Pets,Cogs"));
    board.part(2, "done", { word: "Loaded" });
    board.part(3, "off", { word: "Off" });
    board.ready();
    board.setOn(lists("", ""));
    board.setUpdate("v3.2.0");
    board.log("warn", "Careful");
    board.log("warn", "Careful");
    board.result("wide mtx", "Off now.");
    assert.equal(
        out.join(""),
        [
            "Steam: Started",
            "Game: Connected",
            "Cheats on: 1. Automations on: 2.",
            "Cheats: Loaded",
            "Menu: Off",
            "Ready",
            "3.2.0 is out. Type update to get it.",
            "   !  Careful",
            "   › wide mtx        Off now.",
            "",
        ].join("\n")
    );
});

test("every cheat change reaches the console's lists, with no menu open and none started", async () => {
    const shown = [];
    const states = {
        wide: { mtx: true, candy: false, buffs: true, buff: { a: true }, autoboss: true },
        automation: { pets: true, newone: true },
    };
    let failing = false;
    const runtime = {
        evaluate: async ({ expression }) => {
            if (failing) throw new Error("gone");
            const automations = [
                { label: "Pets", cheat: "automation pets", on: true },
                { label: "Cogs", cheat: "automation cogs", on: false },
                { cheat: "wide autoboss", on: true },
                { cheat: "automation newone", on: true },
            ];
            const value = /cheatStateList/.test(expression)
                ? states
                : /getAutomations/.test(expression)
                  ? automations
                  : [];
            return { result: { type: "object", value } };
        },
    };
    const ws = loadCommonJs("src/modules/server/wsServer.js", {
        "../cli/board": { on: () => true, setOn: (now) => shown.push(now) },
        "../utils/logger": { createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
    });
    await ws.broadcastCheatStates();
    assert.deepEqual(shown, [], "no game yet");
    ws.connectGame(runtime, "window.x");
    await ws.broadcastCheatStates();
    assert.deepEqual(shown, [
        { cheats: ["wide autoboss", "wide buff", "wide buff a", "wide mtx"], automations: ["newone", "Pets"] },
    ]);
    failing = true;
    await ws.broadcastCheatStates();
    assert.equal(shown.length, 1, "a game that doesn't answer leaves the lists as they are");
});

test("every automation the injector has, typed in the console, stands where the menu's Home shows it", async () => {
    const game = await loadGame();
    const { getAutomations } = await importRepo("src/cheats/core/automations.js");
    const { AUTOMATIONS } = await importRepo("src/ui/menu/automations.js"); // Home's "On" holds what is not in it
    let opened = null; // one that only starts in some places (Sushi Auto Play, at its board): on, as if it were there
    const runtime = {
        evaluate: async ({ expression }) => {
            if (/^getAutomations\(/.test(expression)) {
                const value = getAutomations().map((one) => (one.cheat === opened ? { ...one, on: true } : one));
                return { result: { type: "object", value } };
            }
            const answer = await game.runtime.evaluate({ expression });
            if (opened && /^cheatStateList/.test(expression)) {
                const words = opened.split(" ");
                const name = words.pop();
                words.reduce((states, word) => (states[word] ??= {}), answer.result.value)[name] = true;
            }
            return answer;
        },
    };
    let shown;
    const ws = loadCommonJs("src/modules/server/wsServer.js", {
        "../cli/board": { on: () => true, setOn: (now) => (shown = now) },
        "../utils/logger": { createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
    });
    ws.connectGame(runtime, "context");
    await game.cheat("godlike reach", true);

    const all = getAutomations();
    assert.ok(all.length >= 29, "the injector's real list");
    assert.deepEqual(
        all
            .filter(({ cheat }) => !AUTOMATIONS[cheat])
            .map(({ cheat }) => cheat)
            .sort(),
        ["w3 bookcap", "wide autoboss"],
        "cheats to the player"
    );
    for (const { cheat, label } of all) {
        const { ok } = await game.cheat(cheat, true);
        if (!ok) opened = cheat;
        await ws.broadcastCheatStates();
        const home = AUTOMATIONS[cheat]
            ? { cheats: ["godlike reach"], automations: [label] }
            : { cheats: ["godlike reach", cheat].sort(), automations: [] };
        assert.deepEqual(shown, home, cheat);
        opened = null;
        if (ok) await game.cheat(cheat, false);
    }
    await ws.broadcastCheatStates();
    assert.deepEqual(shown, { cheats: ["godlike reach"], automations: [] });
});

test("an automation switched with a button in the game shows in the console and in the open menu", async (t) => {
    const game = await loadGame();
    const { runCheat } = await importRepo("src/cheats/core/registration.js");
    const { getAutomations } = await importRepo("src/cheats/core/automations.js");
    let shown = [];
    const quiet = { createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    const ws = loadCommonJs("src/modules/server/wsServer.js", {
        "../cli/board": { on: () => true, setOn: (now) => shown.push(now) },
        "../utils/logger": quiet,
    });
    // The injector's own listener, on the console of the pretend game.
    let hear;
    const domain = (own = {}) => new Proxy(own, { get: (it, key) => it[key] ?? (async () => {}) });
    const { setupIntercept } = loadCommonJs("src/modules/game/cheatInjection.js", {
        "chrome-remote-interface": async () =>
            new Proxy(
                { Runtime: domain({ consoleAPICalled: (listener) => (hear = listener) }) },
                {
                    get: (client, key) => (key === "then" ? undefined : (client[key] ?? domain())),
                }
            ),
        "../server/wsServer": ws,
        "../utils/logger": quiet,
        fs: { promises: { readFile: async () => "" } },
    });
    await setupIntercept(undefined, { injectreg: "", interceptPattern: "" }, [], {}, 1);
    patch(t, console, "log", (...words) => hear({ type: "log", args: words.map((value) => ({ value })) }));

    // The game answers only while `open`; `asked` counts the questions for its states.
    let open = Promise.resolve();
    let asked = 0;
    const evaluate = async (question) => {
        if (/^cheatStateList/.test(question.expression)) asked++;
        await open;
        if (/^getAutomations\(/.test(question.expression))
            return { result: { type: "object", value: getAutomations() } };
        return game.runtime.evaluate(question);
    };
    // A menu that is open: a real page's connection.
    const http = (await import("node:http")).createServer();
    ws.initWebSocket(http, { evaluate }, "context", () => true);
    await new Promise((done) => http.listen(0, "127.0.0.1", done));
    const { WebSocket } = await import("ws");
    const page = new WebSocket(`ws://127.0.0.1:${http.address().port}`);
    t.after(() => {
        page.terminate();
        ws.closeWebSocket();
        http.close();
    });
    let menu = [];
    page.on("message", (data) => {
        const { type, data: states } = JSON.parse(data);
        if (type === "cheat-states") menu.push(states.automation.summonplay);
    });
    await until(() => menu.length, "the menu's first states");
    [menu, shown, asked] = [[], [], 0];

    assert.equal(runCheat("automation summonplay", {}).ok, true); // what the switch in the battle calls
    await until(() => menu.length && shown.length, "both lists");
    assert.deepEqual([menu, shown.map((now) => now.automations)], [[true], [["Summoning Autoplay"]]]);

    runCheat("automation summonplay", {}, true); // on already
    runCheat("godlike reach", {}, true); // the console and the menu tell of their own cheats
    await new Promise((done) => setTimeout(done, 50));
    assert.deepEqual([asked, menu.length, shown.length], [1, 1, 1], "nothing switched, nothing sent");

    let answer;
    open = new Promise((done) => (answer = done));
    for (let i = 0; i < 9; i++) runCheat("automation summonplay", {});
    await new Promise((done) => setTimeout(done, 50));
    assert.equal(asked, 2, "one question while the game doesn't answer");
    answer();
    await until(() => menu.length === 3 && shown.length === 3, "the last state");
    assert.deepEqual([menu.at(-1), shown.at(-1).automations, asked], [false, [], 3]);
});
