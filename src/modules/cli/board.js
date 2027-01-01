/**
 * The console window's status board (3.1, DESIGN.md "The console"): a grey block along the top of a black window shows
 * the four parts of the start (Steam or the browser, the game, the cheats, the menu), the cheats that are on and the
 * automations that are on. Under it a scroll region (DECSTBM) holds the cheat prompt, cheat results and the warnings
 * and errors a player should see; info lines go to the log file only (logger.js routes every console line here once
 * the board runs).
 *
 * Without a console that can do it (output piped or redirected, no keyboard, TERM=dumb, NO_COLOR) it prints plain
 * lines instead: one per part as it settles, plus warnings, errors and cheat results.
 */
const { PassThrough } = require("stream");
const { version } = require("../../../package.json");

// The menu's palette (DESIGN.md) as 24-bit colours: text, a command, muted, faint, accent, warning, danger, and what
// the start hasn't reached. Backgrounds: k the window, i the block, h a picked row.
const FG = {
    x: "242;242;244",
    body: "203;203;209",
    m: "154;154;163",
    f: "136;136;145",
    a: "185;175;255",
    w: "255;194;77",
    e: "255;138;128",
    q: "76;76;84",
};
const BG = { k: "11;11;12", i: "17;17;19", h: "30;30;33" };

// The style of a part's word. off: the menu, turned off in the config. skip: a part a stopped start never reached.
const LOOK = { wait: "q", work: "m", done: "x,b", off: "m", warn: "w,b", fail: "e,b", skip: "q" };

// Where the block's three groups start. The automations stand beside the cheats from 100 columns on; in a narrower
// window they go under them when it is tall enough, and away when it isn't. Under 58 the cheats go too.
const LEFT = 3;
const CHEATS = 38;

let mode = "off"; // off: not started (self-check, tests); tty: the board; plain: plain lines
let web = false;
let parts = [];
let state = "start"; // start, ready or stop
let stopHead = ""; // the stop screen's first line, for the window title
let on = null; // { cheats, automations }: the names of what is on, once the game has told
let update = null;
let prompt = null;
let history = []; // lines printed under the block, reprinted after a resize: text, or a function giving its rows
let lastResult = null; // the last command's wrapped rows, kept even when warnings follow it
let pinned = []; // [style, text] held at the window's bottom (the stop screen's support lines), wrapped to fit
let drawn = [];
let layout = null; // set by redraw()
let blockHeight = 0; // how many of the block's rows are on the screen: a short window cuts its lower ones
let resizeTimer = null;
let title = "";
let stopped = false;
let handedOff = false;
// The rows under the history, as the window shows them: the prompt's, or the command that is running. The cursor
// stands in row `at` of them, at column `col`; `cursor`: whether it shows.
const BLANK = { rows: [""], at: 0, col: 1, cursor: false };
let live = BLANK;
let drawing = null; // the prompt's next drawing, when it is due
let keys = null; // the typed keys on their way to the prompts, while the board reads them (holdKeys)

const cols = () => process.stdout.columns || 80;
const screenRows = () => process.stdout.rows || 24;
const write = (text) => process.stdout.write(text);

// Every style names its background, the window's black when nothing else: what the console fills by itself (a scrolled
// or erased row) takes the colours set last, so they are never left at the player's own while the board runs.
function sgr(style = "") {
    let code = "0";
    let bg = BG.k;
    for (const key of style.split(",").filter(Boolean)) {
        if (key === "b") code += ";1";
        else if (BG[key]) bg = BG[key];
        else code += `;38;2;${FG[key]}`;
    }
    return `\x1b[${code};48;2;${bg}m`;
}

/** `text` in a style ("x,b", "m"…), or plain without the board. */
const paint = (style, text) => (mode === "tty" ? sgr(style) + text + sgr() : text);

// Chinese, Japanese, Korean and emoji take two columns, all else one: what the old Windows console gives each (checked
// 2026-12-22). Windows Terminal puts an accent or a joined emoji in fewer, so there a row is never wider than counted.
const TWO =
    /[\p{Emoji_Presentation}\u1100-\u115f\u2e80-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]/u;
const size = (char) => (TWO.test(char) ? 2 : 1);
/** The columns `text` takes. */
const columnsOf = (text) => [...text].reduce((n, char) => n + size(char), 0);
/** The start of `text` that fits `room` columns. */
function beginning(text, room) {
    let end = 0;
    for (const char of text) {
        if ((room -= size(char)) < 0) break;
        end += char.length;
    }
    return text.slice(0, end);
}
/**
 * A painted row, no wider than the window: the board counts one screen row for each of its rows, and one that wraps
 * would leave old text behind.
 */
function fitRow(row) {
    let room = cols() - 1;
    // eslint-disable-next-line no-control-regex
    return row.replace(/\x1b\[[\d;]*m|./gsu, (part) => (part[0] === "\x1b" || (room -= size(part)) >= 0 ? part : ""));
}

// A row is cells, so every column is exact; it is written as runs of one style.
const cells = (n, bg = "") => Array.from({ length: n }, () => ({ c: " ", st: "", bg }));
function put(row, col, text, st = "") {
    for (const c of text) {
        if (row[col]) Object.assign(row[col], { c, st });
        if (size(c) === 2 && row[col + 1]) Object.assign(row[col + 1], { c: "", st });
        col += size(c);
    }
}
function serialize(row) {
    let out = "";
    let key = null;
    for (const cell of row) {
        const k = [cell.st, cell.bg].filter(Boolean).join(",");
        if (k !== key) out += sgr((key = k));
        out += cell.c;
    }
    return out + sgr();
}

const LABELS = () => [web ? "Browser" : "Steam", "Game", "Cheats", "Menu"];
const WORKING = () => [web ? "Opening" : "Starting", "Connecting", "Loading", "Opening"];

const longest = (names) => Math.max(...names.map(columnsOf));

/** `text` in at most `room` columns, cut after a whole word. */
function clip(text, room) {
    if (columnsOf(text) <= room) return text;
    const cut = beginning(text, room - 1);
    const end = text[cut.length] === " " ? cut.length : cut.lastIndexOf(" ");
    return `${(end > 0 ? cut.slice(0, end) : cut).replace(/[\s,.:;]+$/, "")}…`;
}

/** Names in columns of `height` rows, as many as `width` holds; the last place says how many more there are. */
function putNames(rows, y, x, names, { width, height, min }) {
    const fit = names.map((name) => clip(name, width));
    const places = [];
    let used = 0;
    while (places.length < fit.length && height > 0) {
        const column = fit.slice(places.length, places.length + height);
        if (used + longest(column) > width) break;
        column.forEach((name, i) => places.push({ row: y + i, col: x + used, name }));
        used += Math.max(min, longest(column) + 2);
    }
    const more = names.length - places.length;
    places.forEach(({ row, col, name }, i) => {
        const last = more && i === places.length - 1;
        put(rows[row], col, last ? `${more + 1} more` : name, last ? "f" : "m");
    });
}

/** What the window has room for: the block's height, where its rows are and where the automations go. */
function plan() {
    const n = cols();
    const free = screenRows() - pinnedRows().length;
    const tight = free < 20; // no empty rows in the block, so the cheat line keeps its list
    const beside = n >= 100;
    const under = !beside && n >= 58 && free >= 30 && !stopped;
    // A wide window shares what it has more of between the two lists.
    const automations = CHEATS + Math.max(40, Math.floor((n - CHEATS - LEFT) * 0.57));
    return {
        rows: tight ? 6 : under ? 14 : 9,
        head: tight ? 0 : 1,
        top: tight ? 1 : 3,
        cheats: n >= 58 ? (beside ? automations : n) - CHEATS - LEFT : 0,
        automations: beside
            ? { head: tight ? 0 : 1, top: tight ? 1 : 3, x: automations, width: n - automations - LEFT, height: 5 }
            : under && { head: 9, top: 11, x: LEFT, width: n - 2 * LEFT, height: 2 },
    };
}

function putList(rows, { head, top, x, width, height, min }, name, names) {
    put(rows[head], x, name, "x,b");
    put(rows[head], x + name.length + 2, String(names.length), "f");
    // A window too short for the whole block cuts its lower rows: the list ends above them.
    const room = Math.max(0, Math.min(height, blockHeight - top));
    if (names.length) putNames(rows, top, x, names, { width, height: room, min });
    else put(rows[top], x, "None", "f");
}

function blockRows() {
    const { head, top, cheats, automations } = layout;
    const r = Array.from({ length: layout.rows }, () => cells(cols(), "i"));
    put(r[head], LEFT, "Idleon Injector", "x,b");
    put(r[head], LEFT + 17, version, "f");
    const word = LEFT + longest(parts.map((p) => p.label)) + 2;
    parts.forEach((p, i) => {
        put(r[top + i], LEFT, p.label, p.st === "skip" ? "q" : "m");
        put(r[top + i], word, p.word, p.link && p.st === "done" ? "a,b" : LOOK[p.st]);
    });
    if (update) {
        const row = r[top + parts.length];
        put(row, LEFT, "Update", "m");
        if (state === "ready") {
            put(row, word, "Type ", "m");
            put(row, word + 5, "update", "x,b");
            put(row, word + 12, `for ${update}`, "m");
        } else put(row, word, `${update} is out`, "x,b");
    }
    if (on && !stopped && ["done", "warn"].includes(parts[2].st)) {
        if (cheats) putList(r, { head, top, x: CHEATS, width: cheats, height: 5, min: 18 }, "Cheats on", on.cheats);
        if (automations) putList(r, { ...automations, min: 14 }, "Automations", on.automations);
    }
    return r.map(serialize);
}

function windowTitle(text) {
    if (text === title) return;
    title = text;
    write(`\x1b]0;${text}\x07`);
}

/**
 * One change of the window, in one write: the cursor hides while it is drawn, and a terminal that knows synchronized
 * output (Windows Terminal) shows it only when it is complete; the old console skips those two codes.
 */
function send(out) {
    if (out) write(`\x1b[?2026h\x1b[?25l${out}${live.cursor ? "\x1b[?25h" : ""}\x1b[?2026l`);
}

/** The block's rows that changed, written over the old ones; the cursor stays where the prompt has it. */
function blockOut() {
    const rows = blockRows().slice(0, blockHeight);
    let out = "";
    rows.forEach((row, i) => row !== drawn[i] && (out += `\x1b[${i + 1};1H${row}`));
    drawn = rows;
    return out && `\x1b7${out}\x1b8`;
}

/** What stands under the history now: the open prompt as it is, or what stood there last. */
const liveNow = () => (prompt?.frame && !prompt.state.submitted ? prompt.frame() : live);

function drawBlock() {
    if (mode !== "tty" || handedOff) return;
    send(blockOut());
    windowTitle(`Idleon Injector · ${{ start: "Starting", ready: "Ready", stop: stopHead }[state]}`);
}

const move = (rows) => (rows ? `\x1b[${Math.abs(rows)}${rows < 0 ? "A" : "B"}` : "");
/**
 * Turns the live rows into `above` (lines that join the history) and `next` (the live rows from now on). A row is
 * written over the old one and only its rest is cleared, so no row is ever empty in between; one that stays the same
 * isn't written. Going down by line feeds makes the region scroll when it is full.
 */
function liveOut(above, next) {
    const from = live;
    next = { ...next, rows: next.rows.map(fitRow) };
    const rows = [...above.map(fitRow), ...next.rows];
    const last = Math.max(rows.length, from.rows.length) - 1;
    const at = above.length + next.at;
    let out = `${move(-from.at)}\r`;
    let changed = false;
    for (let i = 0; i <= last; i++) {
        if (i) out += "\r\n";
        const row = rows[i] ?? "";
        if (row === from.rows[i]) continue;
        changed = true;
        out += `${sgr()}${row}${sgr()}\x1b[K`;
    }
    live = next;
    if (changed) return `${out}${move(at - last)}\x1b[${next.col}G`;
    return at === from.at && next.col === from.col ? "" : `${move(at - from.at)}\x1b[${next.col}G`;
}

// Words onto lines of `room` columns; a word longer than a line (a file path) is cut where the line ends.
function wrap(text, room) {
    const lines = [""];
    for (const word of text.split(" ")) {
        const last = lines.at(-1);
        if (last && columnsOf(last) + 1 + columnsOf(word) > room) lines.push(word);
        else lines[lines.length - 1] = last ? `${last} ${word}` : word;
    }
    return lines.flatMap((line) => {
        const parts = [];
        for (let rest = line; rest || !parts.length; rest = rest.slice(parts.at(-1).length))
            parts.push(beginning(rest, room));
        return parts;
    });
}
/** Rows of `text`, wrapped to the window as it is now, under each other after `lead`. */
const hanging = (lead, indent, style, text) =>
    wrap(text, Math.max(20, cols() - 1 - indent)).map((l, i) => (i ? " ".repeat(indent) : lead) + paint(style, l));
const rowsOf = (line) => (typeof line === "function" ? line() : [line]);
/** The rows the stop screen's own lines need (what happened, what to do, the keys), with one free on each side. */
const stopRows = () => (stopped ? history.flatMap(rowsOf).length + 2 : 0);
/** The rows at the window's foot, as many as fit under the stop screen's lines: the keys always show. */
const pinnedRows = () =>
    pinned
        .flatMap(([style, text]) => wrap(text, Math.max(20, cols() - 4)).map((l) => `   ${paint(style, l)}`))
        .slice(0, Math.max(0, screenRows() - stopRows()));

function pinnedOut() {
    const rows = pinnedRows();
    const first = screenRows() - rows.length + 1;
    return rows.length ? `\x1b7${rows.map((l, i) => `\x1b[${first + i};1H\x1b[2K${fitRow(l)}`).join("")}\x1b8` : "";
}

/** Draw everything again: at the start and after a resize (the block may fold or unfold, and the region moves). */
function redraw() {
    if (mode !== "tty" || handedOff) return;
    layout = plan();
    const rows = screenRows();
    // Under the block at least five rows stay for the cheat line and its list, or what the stop screen's lines need.
    blockHeight = Math.min(layout.rows, Math.max(0, rows - Math.max(6, stopRows()) - pinnedRows().length));
    const top = blockHeight ? blockHeight + 2 : 1; // no room for the block at all: the whole window scrolls
    drawn = [];
    const next = liveNow();
    const room = Math.max(0, rows - top + 1 - pinnedRows().length - next.rows.length);
    // Older answers can be thousands of rows. Stop wrapping once the visible area is full.
    const lines = [];
    for (let i = history.length - 1; !next.paging && i >= 0 && lines.length < room; i--)
        lines.unshift(...rowsOf(history[i]).slice(lines.length - room));
    live = BLANK;
    const out = [
        `\x1b[r${sgr()}\x1b[2J`,
        blockOut(),
        `\x1b[${top};${rows}r\x1b[${top};1H`,
        ...lines.map((line) => `${fitRow(line)}\r\n`),
        pinnedOut(),
        liveOut([], next),
    ];
    send(out.join(""));
    drawBlock(); // the window's title
}

function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(redraw, 60);
}

/**
 * The block's last words on the way out: no scroll region left behind, the cursor visible and on the last row.
 * Through process.stdout like every other write: in the old console (conhost) a write that skips it (fs.writeSync)
 * leaves Node's writer with the old cursor spot, and its next write (Enquirer's at exit) puts the cursor back there,
 * so the shell's next line landed under the cheat line (checked 2026-12-21). A console write finishes at once.
 */
function restoreTerminal() {
    if (handedOff) return;
    try {
        write(`\x1b[r\x1b[0m\x1b[?25h\x1b[${screenRows()};1H\n`);
    } catch {
        // the window is gone already
    }
}

// Ctrl+C closes the injector once a write on its way to disk is done (shutdown.js). Required here, not at the top:
// shutdown.js loads the logger, which loads this file.
const closeByCtrlC = () => require("../shutdown").exitAfterWrites(130);

// The board reads the keys itself for as long as it runs, so the console never writes them into the window, and keeps
// raw mode on: switching it off and on between two prompts lost keys on Windows (checked 2026-12-20 in Windows Terminal:
// 1 batch in 5 lost). The prompts read `keys`: what is typed while none is open waits in it for the next one. During the
// start keys go nowhere, except to the first start's questions. With no prompt open, Ctrl+C, which a raw console sends as a key, closes the injector here.
function onKeys(data) {
    if (!prompt && String(data).includes("\x03")) closeByCtrlC();
    else if (prompt || state === "ready") keys.write(data);
}
function holdKeys() {
    if (keys) return;
    keys = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => keys });
    process.stdin.setRawMode(true);
    process.stdin.on("data", onKeys).resume();
}
function releaseKeys() {
    if (!keys) return;
    keys = null;
    process.stdin.off("data", onKeys);
    process.stdin.pause();
}

/** Start the board; `isWeb` names the first part (Steam or Browser). Info lines go to the log file from now on. */
function start({ isWeb = false } = {}) {
    web = isWeb;
    parts = LABELS().map((label) => ({ label, st: "wait", word: "Waiting" }));
    state = "start";
    on = null;
    live = BLANK;
    history = [];
    lastResult = null;
    pinned = [];
    stopped = handedOff = false;
    const tty = process.stdout.isTTY && process.stdin.isTTY && process.env.TERM !== "dumb" && !process.env.NO_COLOR;
    mode = tty ? "tty" : "plain";
    if (!tty) return;
    process.on("exit", restoreTerminal);
    // After a hand-off (Try again) the new copy owns the window: its Ctrl+C reaches this one too, which waits for it.
    process.on("SIGINT", () => handedOff || closeByCtrlC());
    process.stdout.on("resize", onResize);
    holdKeys();
    redraw();
}

/** Name the first part once the config says Steam or web. */
function platform(isWeb) {
    web = isWeb;
    if (!parts.length) return;
    LABELS().forEach((label, i) => (parts[i].label = label));
    drawBlock();
}

/**
 * Set part `i` (0 Steam/browser, 1 game, 2 cheats, 3 menu) to work, done, off, warn or fail. A part that settles passes
 * the work to the next one still waiting.
 */
function part(i, st, { word, link } = {}) {
    if (mode === "off" || stopped) return;
    Object.assign(parts[i], { st, word: word ?? WORKING()[i], link });
    if (st !== "work" && parts[i + 1]?.st === "wait")
        Object.assign(parts[i + 1], { st: "work", word: WORKING()[i + 1] });
    if (mode === "plain") return st !== "work" && print(`${parts[i].label}: ${word}`);
    drawBlock();
}

/** The cheats and the automations that are on now, by the names the player knows (wsServer.js, on every change). */
function setOn(now) {
    if (mode === "off" || handedOff) return;
    const first = !on;
    on = now;
    if (mode === "plain")
        return first && print(`Cheats on: ${now.cheats.length}. Automations on: ${now.automations.length}.`);
    drawBlock();
}

/** The start is done: the keys go to the cheat line. */
function ready() {
    if (mode === "off" || stopped) return;
    state = "ready";
    if (mode === "plain") return print("Ready");
    drawBlock();
}

/** A newer version is out: the block gets a row for it under the menu's. */
function setUpdate(latest) {
    if (mode === "off" || handedOff) return;
    update = String(latest).replace(/^v/, "");
    // Plain lines stay ASCII: a pipe (| more) shows them in the console's old code page.
    if (mode === "plain") return print(`${update} is out. Type update to get it.`);
    drawBlock();
}

/**
 * Print a line under the block, above the cheat line: text, or a function giving its rows for the window's width.
 * `next`: what stands under it from now on, by default what stands there now.
 */
function print(text = "", next = null) {
    if (mode === "off" || handedOff) return;
    history.push(text);
    if (history.length > 200) history.shift();
    // Keep new warnings in history without moving the page being read.
    if (live.paging) return;
    if (mode === "tty") return send(liveOut(rowsOf(text).slice(-screenRows()), next ?? liveNow()));
    // The cheat prompt moves below the line, plain lines too (NO_COLOR, TERM=dumb); redirected output gets no controls.
    const p = process.stdout.isTTY ? prompt : null;
    if (p) {
        p.clear(p.state.size);
        p.state.size = 0;
    }
    write(`${rowsOf(text).join("\n")}\n`);
    if (p) p.render();
}

/** From logger.js: a warning or an error gets one short line; info and debug lines stay in the log file. */
function log(level, message) {
    if ((level !== "warn" && level !== "error") || stopped) return;
    const text = String(message).split("\n")[0];
    if (mode === "plain") return history.at(-1) !== `   !  ${text}` && print(`   !  ${text}`);
    const line = () => hanging(`   ${paint(level === "warn" ? "w" : "e", "!")}  `, 6, "body", text);
    line.key = `${level} ${text}`;
    // The same line again (a page retrying, seen 2026-12-20: nine refused WebSockets in a row) shows once.
    if (line.key !== history.at(-1)?.key) print(line);
}

/** A cheat's answer, on its own line under the cheat line: the command, then what it did (red when it failed). */
function result(command, text, ok = true) {
    const lines = String(text).split("\n");
    const name = command + " ".repeat(Math.max(2, 16 - columnsOf(command)));
    const indent = 5 + columnsOf(name);
    if (mode !== "tty") {
        print(`   › ${name}${lines[0]}`);
        return lines.slice(1).forEach((more) => print(" ".repeat(indent) + more));
    }
    const wrapAnswer = () => {
        const lead = `   ${paint("f", "›")} `;
        const style = ok ? "m" : "e";
        // Beside the command, or under it when that leaves too little room.
        if (cols() - 1 - indent >= 24)
            return lines.flatMap((line, i) =>
                hanging(i ? " ".repeat(indent) : lead + paint("body", name), indent, style, line)
            );
        // A result must be readable in full. Shrink the indent before clipping a two-column character.
        const pad = " ".repeat(Math.max(0, Math.min(5, cols() - 3)));
        const room = Math.max(2, cols() - 1 - pad.length);
        const answer = lines.flatMap((line) => wrap(line, room).map((part) => pad + paint(style, part)));
        return [lead + paint("body", clip(command, cols() - 6)), ...answer];
    };
    // It takes the place of the command, which stood there while it ran.
    const rows = () => (lastResult?.rows === rows && lastResult.width === cols() ? lastResult.lines : wrapAnswer());
    lastResult = { rows, width: cols(), lines: wrapAnswer() };
    print(rows, live.running ? BLANK : null);
}

/** The stop screen's lines under the block, and its keys unless `askKey` is false. Without the board, nothing. */
function stopText(head, hint = "", askKey = !!hint) {
    if (mode !== "tty") return;
    stopHead = head.replace(/\.$/, "");
    history = [
        () => hanging("   ", 3, "x,b", head),
        () => hanging("   ", 3, "m", hint),
        "",
        askKey ? `   ${paint("x,b", "Enter")}  ${paint("x", "Try again")}        ${paint("m", "Esc  Close")}` : "",
    ];
    redraw();
}

/**
 * The start failed: the part that was working turns red and the ones after it go dim. Under the block: what happened,
 * what to do, Enter Try again and Esc Close; at the bottom, the log file.
 * Resolves "retry" or "close"; called again when Try again couldn't, with what to do now. Without the board: plain
 * lines and "Press Enter to close", which resolves "close".
 */
function stop({ word, head, hint, error, logFile }) {
    if (mode === "off") mode = "plain";
    const at = parts.findIndex((p) => p.st === "work");
    if (at >= 0) {
        Object.assign(parts[at], { st: "fail", word });
        parts.forEach((p, i) => i > at && Object.assign(p, { st: "skip", word: "" }));
    }
    state = "stop";
    stopped = true;
    const support = `Still stuck? Ask in #ask-lumbot on Discord and send this file: ${logFile}`;

    if (mode === "plain") {
        if (at >= 0) print(`${parts[at].label}: ${word}`);
        // The error itself is the "Fatal error" line just above.
        [head, hint, support, "Press Enter to close."].forEach((line) => print(line));
        return new Promise((resolve) => {
            const rl = require("readline").createInterface({ input: process.stdin, output: process.stdout });
            const close = () => {
                rl.removeAllListeners("close").close();
                resolve("close");
            };
            rl.once("line", close).once("close", close);
        });
    }

    prompt?.stop?.();
    prompt = null;
    live = BLANK;
    releaseKeys();
    pinned = [
        ["m", support],
        ["f", error],
    ];
    stopText(head, hint);
    return new Promise((resolve) => {
        const onKey = (data) => {
            const key = String(data);
            const choice = key === "\r" || key === "\n" ? "retry" : key === "\x1b" || key === "\x03" ? "close" : null;
            if (!choice) return;
            process.stdin.off("data", onKey).setRawMode(false);
            process.stdin.pause();
            write("\x1b[?25h");
            resolve(choice);
        };
        process.stdin.setRawMode(true);
        process.stdin.on("data", onKey).resume();
    });
}

/** Try again started a new copy in this window: from now on this one leaves the screen to it. */
function handoff() {
    handedOff = true;
    clearTimeout(resizeTimer);
}

/**
 * Let the board draw an Enquirer prompt: `frame` gives its rows, `answered` what stands there once it is answered.
 * Enquirer may ask twice for one key, and a held key comes in faster than a window draws: all that is asked in one go is
 * one drawing.
 */
function drawBy(p, frame, answered) {
    p.frame = frame;
    p.render = async function () {
        Object.assign(this.state, { prompt: "", buffer: "", size: 0 }); // nothing of Enquirer's own on the screen
        if (this.state.submitted) {
            clearImmediate(drawing);
            drawing = null;
            return send(liveOut([], answered.call(this)));
        }
        drawing ??= setImmediate(() => {
            drawing = null;
            if (this.state.submitted || stopped || handedOff) return;
            const next = this.frame();
            // Suggestions can scroll away even a short answer that has no paging hint.
            if (next.showingResult && live.rows.length > 2) redraw();
            else send(liveOut([], next));
        });
    };
}

/** A row of a list to pick from: its name and, `column` further on, what it does. The picked one stands out. */
function choiceRow(picked, name, column = 0, about = "") {
    const n = cols() - 1;
    const row = cells(n);
    const end = Math.min(n - 1, Math.max(80, 7 + column + columnsOf(about)));
    if (picked) for (let c = 2; c < end; c++) row[c].bg = "h";
    put(row, 5, name, picked ? "x,b" : "body");
    put(row, 5 + column, about, "m");
    while (row.at(-1)?.c === " " && !row.at(-1).bg) row.pop();
    return serialize(row);
}

/** Give the cheat prompt (an Enquirer autocomplete) the board's look; without the board it keeps Enquirer's. */
function stylePrompt(p) {
    if (mode !== "tty") return;
    // The prompt and the paging hint take one row each. Count wrapped rows so a single
    // long value is just as readable as a multi-line listing. Only the newest answer is cached.
    const capacity = () => Math.max(1, screenRows() - blockHeight - 3);
    let following = null;
    const answer = () => {
        if (!lastResult) return [];
        if (lastResult.width !== cols()) {
            lastResult.lines = lastResult.rows();
            lastResult.width = cols();
        }
        // Include warnings that pushed the end of the answer off screen. Freeze them while paging.
        const after = following ?? history.slice(history.lastIndexOf(lastResult.rows) + 1);
        return after.length ? lastResult.lines.concat(after.flatMap(rowsOf)) : lastResult.lines;
    };
    let offset = 0; // rows back from the end, zero follows normal output
    const keypress = p.keypress;
    p.keypress = function (char, key) {
        if (!this.answered && !this.input && (key?.name === "pageup" || key?.name === "pagedown")) {
            const step = capacity();
            const next = Math.max(0, Math.min(answer().length - step, offset + (key.name === "pageup" ? step : -step)));
            if (next === offset) return;
            if (!offset) following = history.slice(history.lastIndexOf(lastResult.rows) + 1);
            if (!next) following = null;
            offset = next;
            return redraw();
        }
        if (offset) {
            offset = 0;
            following = null;
            redraw();
            if (key?.name === "escape") return;
        }
        return keypress.call(this, char, key);
    };
    const frame = function () {
        const input = this.input || "";
        const n = cols() - 1;
        const rows = [];
        const hint = (text) => rows.push(`     ${paint("f", clip(text, n - 5))}`);
        if (this.asking) {
            hint("Type a value after it, then press Enter.");
        } else if (input) {
            // Fits the scroll region, so Enquirer's moves up and down never reach past it.
            const room = screenRows() - blockHeight - 1;
            this.options.limit = Math.max(1, Math.min(15, Math.max(room - 6, Math.min(3, room - 4))));
            // A smaller window (a resize) scrolls the picked choice into view: Enter runs it (focused) even when hidden.
            const over = this.index - this.limit + 1;
            if (over > 0) {
                this.choices = [...this.choices.slice(over), ...this.choices.slice(0, over)];
                this.index -= over;
            }
            const shown = this.visible;
            const named = shown.map((choice) => clip(`${choice.value}${choice.needsParam ? " …" : ""}`, n - 8));
            const column = Math.max(20, longest(named) + 3);
            const left = n - 7 - column;
            shown.forEach((choice, i) => {
                const about = left >= 10 ? clip(choice.displayMessage || "", left) : "";
                rows.push(choiceRow(i === this.index, named[i], column, about));
            });
            const more = this.choices.length - shown.length;
            if (!shown.length) hint("Press Enter to run it as typed.");
            else if (more > 0) hint(`${more} more. Keep typing to narrow it down.`);
        }
        // A long command stays on one row: the part around the cursor shows.
        const { cursor } = this.state;
        const before = [...input.slice(0, cursor)];
        let from = cursor;
        for (let room = n - 5; before.length && (room -= size(before.at(-1))) >= 0; ) from -= before.pop().length;
        const view = beginning(input.slice(from), n - 5);
        const line = `   ${paint("a", "›")} ${input ? paint("x", view) : paint("f", "Type a cheat")}`;
        const lead = history.length ? [""] : [];
        if (!input && lastResult) {
            const lines = answer();
            const room = capacity();
            offset = Math.max(0, Math.min(offset, lines.length - room));
            if (!offset) following = null;
            if (lines.length > room) {
                const end = lines.length - offset;
                const range = `${end - room + 1}–${end} of ${lines.length}`;
                lead[0] = paint("m", clip(`   PgUp / PgDn   ${range}${offset ? "   Esc to return" : ""}`, n));
                if (offset) return { ...BLANK, paging: true, rows: [...lines.slice(end - room, end), ...lead, line] };
            }
        }
        return {
            rows: [...lead, line, ...(rows.length ? ["", ...rows] : [])],
            showingResult: !input && Boolean(lastResult),
            at: lead.length,
            col: 6 + columnsOf(input.slice(from, cursor)),
            cursor: true,
        };
    };
    // The command stays while it runs; its answer comes beside it.
    drawBy(p, frame, function () {
        this.format(); // Enquirer takes the picked choice as the value here
        const command = `   ${paint("f", "›")} ${paint("body", clip(this.focused?.value ?? this.input, cols() - 6))}`;
        return { ...BLANK, rows: [command], running: true };
    });
}

/** Give a question with a few answers (an Enquirer select) the board's look: the question, its answers, the keys. */
function styleChoices(p) {
    if (mode !== "tty") return;
    const frame = function () {
        const answers = this.visible.map((choice, i) => choiceRow(i === this.index, choice.message));
        const rows = [...hanging("   ", 3, "x,b", this.options.message), "", ...answers];
        // The lowest windows leave the keys out, so the question and its answers show.
        if (rows.length + 2 < screenRows() - blockHeight)
            rows.push("", `   ${paint("x,b", "Enter")}  ${paint("x", "Next")}        ${paint("m", "↑ ↓  Change")}`);
        return { ...BLANK, rows, at: rows.length - 1 };
    };
    drawBy(p, frame, () => BLANK);
}

/** Give a yes-or-no question (an Enquirer confirm) the board's look: the question, then what each key does. */
function styleQuestion(p, { yes, no }) {
    if (mode !== "tty") return;
    const frame = function () {
        const keys = `   ${paint("x,b", "Y")}  ${paint("x", yes)}        ${paint("m", `N  ${no}`)}`;
        const question = hanging("   ", 3, "x,b", this.options.message);
        const rows = [...(history.length ? [""] : []), ...question, "", keys];
        return { ...BLANK, rows, at: rows.length - 1 };
    };
    drawBy(p, frame, () => BLANK);
}

module.exports = {
    on: () => mode !== "off",
    start,
    platform,
    part,
    ready,
    setUpdate,
    setOn,
    print,
    log,
    result,
    isPlain: () => mode !== "tty",
    stop,
    stopText,
    handoff,
    stylePrompt,
    styleChoices,
    styleQuestion,
    setPrompt: (p) => (prompt = p),
    /** Where a prompt reads its keys; undefined without the board: the console's own input. */
    keys: () => keys ?? undefined,
};
