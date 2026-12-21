/**
 * The console window's status board (3.1, "concept I" in .scratch/cmd-concepts): a fixed block at the top of the
 * window shows the four parts of the start (Steam or the browser, the game, the cheats, the menu) and a status line.
 * Under it a scroll region (DECSTBM) holds the cheat prompt, cheat results and the warnings and errors a player
 * should see; info lines go to the log file only (logger.js routes every console line here once the board runs).
 *
 * Without a console that can do it (output piped or redirected, no keyboard, TERM=dumb, NO_COLOR) it prints plain
 * lines instead: one per part as it settles, plus warnings, errors and cheat results.
 */
const { version } = require("../../../package.json");

// The menu's palette (DESIGN.md) as 24-bit colours: text, muted, faint, accent, warning, danger, and the dim label of
// a part the start never reached. Backgrounds: the block is the menu's raised control shade (--c-btn), h a picked row.
const FG = {
    x: "243;241;255",
    body: "227;224;246",
    m: "170;166;200",
    f: "154;150;188",
    a: "176;167;255",
    w: "255;194;77",
    e: "255;138;128",
    q: "93;89;131",
};
const BG = { i: "29;27;51", h: "38;34;68" };

// Wide: the name and four parts side by side in seven rows. Under 116 columns the parts fold into two rows of two
// beside the name, in eleven rows. x is a part's mark column (its text starts two further), tw where a time ends.
const WIDE = { rows: 7, foot: 5, x: [24, 47, 70, 93], y: [1, 1, 1, 1], tw: 18 };
const FOLD = { rows: 11, foot: 9, x: [24, 52, 24, 52], y: [1, 1, 5, 5], tw: 23 };
// mark, mark colour, word style. skip: a part the start never reached, after a stop: dim label, no mark, no word.
const LOOK = {
    wait: ["○", "f", "f"],
    work: ["○", "a", "x"],
    done: ["●", "m", "x,b"],
    warn: ["●", "w", "x,b"],
    fail: ["●", "e", "e,b"],
    skip: ["", "q", "q"],
};
const FOOT = { work: ["○", "a", "STARTING"], done: ["●", "m", "READY"], fail: ["●", "m", "STOPPED"] };

let mode = "off"; // off: not started (setup wizard, self-check, tests); tty: the board; plain: plain lines
let web = false;
let t0 = 0;
let startedAt = null;
let parts = [];
let foot = { st: "work", ms: 0 };
let update = null;
let prompt = null;
let history = []; // lines printed under the block, reprinted after a resize
let pinned = []; // [style, text] held at the window's bottom (the stop screen's support lines), wrapped to fit
let drawn = [];
let layout = WIDE;
let blockHeight = WIDE.rows; // how many of the block's rows are on the screen: a short window cuts its lower ones
let ticker = null;
let resizeTimer = null;
let title = "";
let stopped = false;
let endStop = null; // ends the stop screen's wait for a key with a choice, while it waits
let handedOff = false;
let listening = false;

const cols = () => process.stdout.columns || 80;
const screenRows = () => process.stdout.rows || 24;
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const write = (text) => process.stdout.write(text);

function sgr(style = "") {
    let code = "0";
    for (const key of style.split(",").filter(Boolean)) {
        if (key === "b") code += ";1";
        else if (key === "u") code += ";4";
        else if (BG[key]) code += `;48;2;${BG[key]}`;
        else code += `;38;2;${FG[key]}`;
    }
    return `\x1b[${code}m`;
}

/** `text` in a style ("x,b", "m"…), or plain without the board. */
const paint = (style, text) => (mode === "tty" ? sgr(style) + text + "\x1b[0m" : text);

// A row is cells, so every column is exact; it is written as runs of one style.
const cells = (n, bg = "") => Array.from({ length: n }, () => ({ c: " ", st: "", bg }));
function put(row, col, text, st = "") {
    [...text].forEach((c, i) => row[col + i] && Object.assign(row[col + i], { c, st }));
}
function serialize(row) {
    let out = "";
    let key = null;
    for (const cell of row) {
        const k = [cell.st, cell.bg].filter(Boolean).join(",");
        if (k !== key) out += sgr((key = k));
        out += cell.c;
    }
    return out + "\x1b[0m";
}

const LABELS = () => [web ? "BROWSER" : "STEAM", "GAME", "CHEATS", "MENU"];
const WORKING = () => [web ? "Opening…" : "Starting…", "Attaching…", "Loading…", "Starting…"];
const DETAILS = () => [web ? "" : "Legends of Idleon", web ? "Web version" : "Steam version", "", ""];

function footNote() {
    const at = `started ${startedAt.toTimeString().slice(0, 8)}`;
    if (foot.st === "done") return `${at} · ready in ${secs(foot.ms)}`;
    if (foot.st === "fail") return `${at} · stopped after ${Math.round(foot.ms / 1000)}s`;
    return at;
}

function blockRows() {
    const G = layout;
    const n = cols();
    const r = Array.from({ length: G.rows }, () => cells(n, "i"));
    put(r[1], 3, "IDLEON", "x,b");
    put(r[2], 3, "I N J E C T O R", "a");
    put(r[3], 3, `v${version}`, "m");
    parts.forEach((p, i) => {
        const x = G.x[i];
        const y = G.y[i];
        const [mark, markFg, wordStyle] = LOOK[p.st];
        put(r[y], x + 2, p.label, p.st === "skip" ? "q" : "f");
        const time = p.st === "work" ? secs(Date.now() - t0) : p.time;
        if (time) put(r[y], x + 2 + G.tw - time.length, time, p.st === "work" ? "a" : "f");
        put(r[y + 1], x, mark, markFg);
        put(r[y + 1], x + 2, p.word, p.link && p.st === "done" ? "a,b,u" : wordStyle);
        put(r[y + 2], x + 2, p.detail, p.dfg || "m");
    });
    const [mark, markFg, word] = FOOT[foot.st];
    const note = footNote();
    put(r[G.foot], 3, mark, markFg);
    put(r[G.foot], 5, word, "m");
    put(r[G.foot], 26, note, "f");
    if (update) {
        // On the status line's right; a narrow window that can't fit it beside the note gets it on the row below.
        const a = `${update} is out · type `;
        const b = "update";
        const start = n - 4 - b.length - a.length;
        const row = start < 26 + note.length + 3 ? r[G.foot + 1] : r[G.foot];
        put(row, start, a, "m");
        put(row, n - 4 - b.length, b, "x,b");
    }
    return r.map(serialize);
}

function windowTitle(text) {
    if (text === title) return;
    title = text;
    write(`\x1b]0;${text}\x07`);
}

/** Rewrite the block's rows that changed, keeping the cursor where the prompt has it. */
function drawBlock() {
    if (mode !== "tty" || handedOff) return;
    const rows = blockRows().slice(0, blockHeight);
    let out = "";
    rows.forEach((row, i) => row !== drawn[i] && (out += `\x1b[${i + 1};1H${row}`));
    drawn = rows;
    if (out) write(`\x1b7${out}\x1b8`);
    windowTitle(`Idleon Injector · ${foot.st === "done" ? "Ready" : foot.st === "fail" ? foot.head : "Starting"}`);
}

// Words onto lines of `width`; a word longer than a line (a file path) is cut where the line ends.
function wrap(text, width) {
    const lines = [""];
    for (const word of text.split(" ")) {
        const last = lines.at(-1);
        if (last && last.length + 1 + word.length > width) lines.push(word);
        else lines[lines.length - 1] = last ? `${last} ${word}` : word;
    }
    return lines.flatMap((line) => line.match(new RegExp(`.{1,${width}}`, "g")) || [""]);
}
const pinnedRows = () =>
    pinned.flatMap(([style, text]) => wrap(text, Math.max(20, cols() - 4)).map((l) => `   ${paint(style, l)}`));

function drawPinned() {
    const rows = pinnedRows();
    if (!rows.length) return;
    const first = screenRows() - rows.length + 1;
    write(`\x1b7${rows.map((l, i) => `\x1b[${first + i};1H\x1b[2K${l}`).join("")}\x1b8`);
}

/** Draw everything again: at the start and after a resize (the block may fold or unfold, and the region moves). */
function redraw() {
    if (mode !== "tty" || handedOff) return;
    layout = cols() >= 116 ? WIDE : FOLD;
    const rows = screenRows();
    // Under the block at least five rows stay for the cheat line and its list, more for the stop screen's lines.
    blockHeight = Math.min(layout.rows, Math.max(0, rows - 6 - pinnedRows().length));
    const top = blockHeight ? blockHeight + 2 : 1; // no room for the block at all: the whole window scrolls
    drawn = [];
    // The cursor shows once the cheat line opens (Enquirer shows it), not while the start runs or after a stop.
    write(`\x1b[r\x1b[0m\x1b[2J${foot.st === "done" ? "" : "\x1b[?25l"}`);
    drawBlock();
    write(`\x1b[${top};${rows}r\x1b[${top};1H`);
    const room = Math.max(0, rows - top + 1 - pinnedRows().length - (prompt ? 3 : 1));
    if (room)
        write(
            history
                .slice(-room)
                .map((l) => `${l}\n`)
                .join("")
        );
    drawPinned();
    if (prompt) {
        prompt.state.buffer = "";
        prompt.state.size = 0;
        prompt.render();
    }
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

// Before the cheat line opens, keys are swallowed (the console would echo them into the board), and Ctrl+C, which a
// raw console sends as a key, closes the injector.
function swallowKey(data) {
    if (String(data).includes("\x03")) closeByCtrlC();
}
function holdKeys() {
    if (listening) return;
    listening = true;
    process.stdin.setRawMode(true);
    process.stdin.on("data", swallowKey).resume();
}
// Raw mode stays on: switching it off here, just before Enquirer's prompt turns it on, lost the keys typed into the
// second prompt on Windows (checked 2026-12-20 in Windows Terminal: 1 batch in 5 lost; none with raw mode kept).
function releaseKeys() {
    if (!listening) return;
    listening = false;
    process.stdin.off("data", swallowKey);
    process.stdin.pause();
}

function tick() {
    const working = parts.some((p) => p.st === "work");
    if (working && !ticker) ticker = setInterval(drawBlock, 100).unref();
    if (!working && ticker) ticker = clearInterval(ticker);
}

/** Start the board; `isWeb` names the first part (STEAM or BROWSER). Info lines go to the log file from now on. */
function start({ isWeb = false } = {}) {
    web = isWeb;
    t0 = Date.now();
    startedAt = new Date();
    parts = LABELS().map((label) => ({ label, st: "wait", word: "Waiting", detail: "", time: "" }));
    foot = { st: "work", ms: 0 };
    history = [];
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

function plainLine(p) {
    const label = p.label[0] + p.label.slice(1).toLowerCase();
    return `${label}: ${p.word}${p.detail ? `, ${p.detail}` : ""} (${p.time})`;
}

/**
 * Set part `i` (0 Steam/browser, 1 game, 2 cheats, 3 menu) to wait, work, done, warn or fail. A part that settles
 * passes the work to the next one still waiting.
 */
function part(i, st, { word, detail, dfg, link } = {}) {
    if (mode === "off" || stopped) return;
    const p = parts[i];
    Object.assign(p, {
        st,
        word: word ?? (st === "work" ? WORKING()[i] : ""),
        detail: detail ?? "",
        dfg,
        link,
        time: st === "work" || st === "wait" ? "" : secs(Date.now() - t0),
    });
    const settled = st !== "work" && st !== "wait";
    if (settled && parts[i + 1]?.st === "wait")
        Object.assign(parts[i + 1], { st: "work", word: WORKING()[i + 1], detail: "" });
    if (mode === "plain") return settled && print(plainLine(p));
    tick();
    drawBlock();
}

/** The start is done: the status line says Ready, and the keys go to the cheat line. */
function ready() {
    if (mode === "off" || stopped) return;
    foot = { st: "done", ms: Date.now() - t0 };
    if (mode === "plain") return print(`Ready in ${secs(foot.ms)}`);
    write("\x1b[?25h");
    releaseKeys();
    tick();
    drawBlock();
}

/** A newer version is out: the status line says so on its right. */
function setUpdate(latest) {
    if (mode === "off" || handedOff) return;
    update = String(latest).replace(/^v/, "");
    // Plain lines stay ASCII: a pipe (| more) shows them in the console's old code page.
    if (mode === "plain") return print(`${update} is out. Type update to get it.`);
    drawBlock();
}

/** Print a line under the block, above the cheat line. */
function print(text = "") {
    if (mode === "off" || handedOff) return;
    history.push(text);
    if (history.length > 200) history.shift();
    // The cheat prompt moves below the line, plain lines too (NO_COLOR, TERM=dumb); redirected output gets no controls.
    const p = process.stdout.isTTY ? prompt : null;
    if (p) {
        p.clear(p.state.size);
        p.state.size = 0;
    }
    write(`${text}\n`);
    if (p) p.render();
}

/** From logger.js: a warning or an error gets one short line; info and debug lines stay in the log file. */
function log(level, message) {
    if ((level !== "warn" && level !== "error") || stopped) return;
    const line = `   ${paint(level === "warn" ? "w" : "e", "!")}  ${paint("body", String(message).split("\n")[0])}`;
    // The same line again (a page retrying, seen 2026-12-20: nine refused WebSockets in a row) shows once.
    if (line !== history.at(-1)) print(line);
}

/** A cheat's answer, on its own line under the cheat line: the command, then what it did (red when it failed). */
function result(command, text, ok = true) {
    const [first, ...rest] = String(text).split("\n");
    const width = Math.max(16, command.length + 2);
    const style = ok ? "m" : "e";
    print(`   ${paint("f", "›")} ${paint("x", command.padEnd(width))}${paint(style, first)}`);
    for (const more of rest) print(`${" ".repeat(5 + width)}${paint(style, more)}`);
}

/**
 * The start failed: the part that was working turns red, the ones after it go dim, and the status line says
 * Stopped. Under the block: what happened, what to do, Enter Try again and Esc Close; at the bottom, the log file.
 * Resolves "retry" or "close", or "resumed" from resume(). Without the board: plain lines and "Press Enter to close",
 * which resolves "close".
 */
function stop({ word, detail, head, hint, error, logFile }) {
    // One stop screen: a second error while it shows (another load without the cheats) leaves it as it is.
    if (handedOff || stopped) return new Promise(() => {});
    if (mode === "off") mode = "plain";
    stopped = true;
    const at = parts.findIndex((p) => p.st === "work");
    if (at >= 0) {
        const time = secs(Date.now() - t0);
        Object.assign(parts[at], { st: "fail", word, detail: detail ?? DETAILS()[at], dfg: undefined, time });
        parts.forEach((p, i) => i > at && Object.assign(p, { st: "skip", word: "", detail: "", time: "" }));
    }
    foot = { st: "fail", ms: Date.now() - t0, head };
    const support = `Still stuck? Ask in #ask-lumbot on Discord and send this file: ${logFile}`;

    if (mode === "plain") {
        if (at >= 0) print(plainLine(parts[at]));
        // The error itself is the "Fatal error" line just above.
        [head, hint, support, "Press Enter to close."].forEach((line) => print(line));
        return new Promise((resolve) => {
            const rl = require("readline").createInterface({ input: process.stdin, output: process.stdout });
            endStop = (choice) => {
                endStop = null;
                rl.removeAllListeners("close").close();
                resolve(choice);
            };
            rl.once("line", () => endStop("close")).once("close", () => endStop("close"));
        });
    }

    if (ticker) ticker = clearInterval(ticker);
    releaseKeys();
    prompt?.stop?.();
    prompt = null;
    history = [];
    pinned = [
        ["m", support],
        ["f", error],
    ];
    redraw();
    print(`   ${paint("x,b", head)}`);
    print(`   ${paint("m", hint)}`);
    print();
    print(`   ${paint("x,b", "Enter")}  ${paint("x", "Try again")}        ${paint("m", "Esc  Close")}`);
    return new Promise((resolve) => {
        const onKey = (data) => {
            const key = String(data);
            const choice = key === "\r" || key === "\n" ? "retry" : key === "\x1b" || key === "\x03" ? "close" : null;
            if (choice) endStop(choice);
        };
        endStop = (choice) => {
            endStop = null;
            process.stdin.off("data", onKey).setRawMode(false);
            process.stdin.pause();
            write("\x1b[?25h");
            resolve(choice);
        };
        process.stdin.setRawMode(true);
        process.stdin.on("data", onKey).resume();
    });
}

/**
 * A page load got the cheats after a stop: the stop screen goes, its wait resolves "resumed", and the start goes on
 * from the part that failed.
 * @returns {boolean} false when the player already chose Try again or Close; true when it went or there was none
 */
function resume() {
    if (!stopped) return true;
    if (!endStop) return false;
    endStop("resumed");
    stopped = false;
    parts.forEach((p, i) => {
        if (p.st === "fail") Object.assign(p, { st: "work", word: WORKING()[i], detail: "", dfg: undefined, time: "" });
        if (p.st === "skip") Object.assign(p, { st: "wait", word: "Waiting", detail: "", time: "" });
    });
    foot = { st: "work", ms: 0 };
    if (mode === "plain") return true;
    history = [];
    pinned = [];
    holdKeys();
    tick();
    redraw();
    return true;
}

/** Try again started a new copy in this window: from now on this one leaves the screen to it. */
function handoff() {
    handedOff = true;
    clearTimeout(resizeTimer);
    if (ticker) ticker = clearInterval(ticker);
}

/** Give the cheat prompt (an Enquirer autocomplete) the board's look; without the board it keeps Enquirer's. */
function stylePrompt(p) {
    if (mode !== "tty") return;
    p.render = async function () {
        this.clear(this.state.size);
        this.state.size = 0;
        this.state.prompt = "";
        // Submitted: the prompt leaves its rows, and the cheat's answer takes its place.
        if (this.state.submitted) return void this.format();
        const input = this.input || "";
        const n = cols() - 1;
        const rows = [];
        if (this.askValue && input.trim() === this.askValue) {
            rows.push(`     ${paint("f", "Type a value after it, then press Enter.")}`);
        } else if (input) {
            // Fits the scroll region, so Enquirer's moves up and down never reach past it.
            this.options.limit = Math.max(1, Math.min(15, screenRows() - blockHeight - 7));
            // A smaller window (a resize) scrolls the picked choice into view: Enter runs it (focused) even when hidden.
            const over = this.index - this.limit + 1;
            if (over > 0) {
                this.choices = [...this.choices.slice(over), ...this.choices.slice(0, over)];
                this.index -= over;
            }
            const shown = this.visible;
            shown.forEach((choice, i) => {
                const row = cells(n);
                const name = `${choice.value}${choice.needsParam ? " …" : ""}`;
                const command = name.padEnd(Math.max(20, name.length + 2));
                const about = choice.displayMessage || "";
                if (i === this.index) {
                    for (let c = 3; c < Math.min(n, 77); c++) row[c].bg = "h";
                    put(row, 5, command, "a,b");
                    put(row, 5 + command.length, about, "x");
                } else {
                    put(row, 5, command, "x");
                    put(row, 5 + command.length, about, "m");
                }
                while (row.length && row.at(-1).c === " " && !row.at(-1).st && !row.at(-1).bg) row.pop();
                rows.push(serialize(row));
            });
            const more = this.choices.length - shown.length;
            if (!shown.length) rows.push(`     ${paint("f", "Press Enter to run it as typed.")}`);
            else if (more > 0) rows.push(`     ${paint("f", `${more} more. Keep typing to narrow it down.`)}`);
        }
        const lead = history.length ? "\n" : "";
        // A long command stays on one row: the part around the cursor shows.
        const from = Math.max(0, this.state.cursor - (n - 5));
        const view = input.slice(from, from + n - 5);
        const line = `   ${paint("a", "›")} ${input ? paint("body", view) : paint("f", "Type a cheat")}`;
        this.write(lead + line + (rows.length ? `\n\n${rows.join("\n")}` : ""));
        const below = rows.length ? rows.length + 1 : 0;
        this.state.size = below;
        write(`${below ? `\x1b[${below}A` : ""}\x1b[${6 + this.state.cursor - from}G`);
    };
}

module.exports = {
    on: () => mode !== "off",
    start,
    platform,
    part,
    ready,
    setUpdate,
    print,
    paint,
    log,
    result,
    stop,
    resume,
    handoff,
    stylePrompt,
    setPrompt: (p) => (prompt = p),
};
