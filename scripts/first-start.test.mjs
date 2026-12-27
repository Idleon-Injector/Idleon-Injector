// The first start's two questions in the console, with real keys: the real Enquirer prompts under the real board.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import os, { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import vm from "node:vm";
import { screenOf } from "./console-screen.mjs";
import { captureLogger, loadCommonJs, until } from "./known-bugs/index.mjs";

function patch(t, obj, key, value) {
    const before = Object.getOwnPropertyDescriptor(obj, key);
    Object.defineProperty(obj, key, { value, configurable: true, writable: true });
    t.after(() => (before ? Object.defineProperty(obj, key, before) : delete obj[key]));
}

/** A first start in a window of `size`, up to its first question. `steam`: whether the Steam game is found. */
async function firstStart(t, { steam = true, platform = "win32", columns = 112, rows = 30, folder = "" } = {}) {
    const dir = mkdtempSync(join(tmpdir(), "first-start-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => stdin });
    const out = [];
    patch(t, process, "stdin", stdin);
    patch(t, process, "env", { ...process.env, TERM: "", NO_COLOR: "" });
    patch(t, process, "on", () => process);
    patch(t, process.stdout, "isTTY", true);
    patch(t, process.stdout, "columns", columns);
    patch(t, process.stdout, "rows", rows);
    patch(t, process.stdout, "on", () => process.stdout);
    // Bytes are the test runner's own reports, which go through the same stream.
    const report = process.stdout.write.bind(process.stdout);
    patch(t, process.stdout, "write", (data, ...rest) =>
        typeof data === "string" ? out.push(data) > 0 : report(data, ...rest)
    );
    const exits = [];
    const shutdown = { exitAfterWrites: (code) => exits.push(code) };
    const board = loadCommonJs("src/modules/cli/board.js", { "../shutdown": shutdown });
    let prompt = null;
    t.after(() => {
        try {
            prompt?.stop?.();
        } catch {
            // Ctrl+C closed its readline already
        }
    });
    const logger = captureLogger();
    const { runSetupWizard } = loadCommonJs("src/modules/config/setupWizard.js", {
        os: { ...os, platform: () => platform },
        "../cli/board": { ...board, setPrompt: (now) => board.setPrompt((prompt = now)) },
        "../game/gameAttachment": { findIdleonExe: () => (steam ? "LegendsOfIdleon.exe" : null) },
        "../shutdown": shutdown,
        "../utils/logger": logger,
    });
    const file = join(dir, folder, "config.custom.js");
    board.start();
    const done = runSetupWizard(file);
    const screen = () => screenOf(out, { columns, rows });
    // As much of the words as a row of this window holds.
    const shows = (words) =>
        until(() => screen().text.includes(words.slice(0, columns - 4)), `"${words}" on the screen`);
    await shows("Where do you play?");
    const type = async (...keys) => {
        for (const key of keys) {
            stdin.write(key);
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    };
    const saved = () => {
        const exports = {};
        vm.runInNewContext(readFileSync(file, "utf8"), { exports });
        return { target: exports.injectorConfig.target, ingameUI: exports.cheatConfig.ingameUI };
    };
    return { screen, shows, type, done, saved, file, exits, lines: logger.lines };
}

const [UP, DOWN, ENTER] = ["\x1b[A", "\x1b[B", "\r"];
const PICKED = /48;2;30;30;33/;

for (const [steam, first, second, target] of [
    [true, "Steam", "Browser", "steam"],
    [false, "Browser", "Steam", "web"],
])
    test(`${first} is first and picked where the Steam game is ${steam ? "" : "not "}found, and Enter twice saves it`, async (t) => {
        const start = await firstStart(t, { steam });
        const { lines, cells, text } = start.screen();
        const at = lines.findIndex((line) => line === `     ${first}`);
        assert.equal(lines[at + 1], `     ${second}`);
        assert.deepEqual(
            [at, at + 1].map((row) => PICKED.test(cells[row * 112 + 5].sgr)),
            [true, false]
        );
        assert.match(text, /Enter {2}Next {8}↑ ↓ {2}Change/);
        await start.type(ENTER);
        await start.shows("Show the menu in the game?");
        assert.doesNotMatch(start.screen().text, /Where do you play/);
        assert.match(start.screen().lines[3], new RegExp(`^ {3}${first} `), "the block names it too");
        await start.type(ENTER);
        await start.done;
        assert.deepEqual(start.saved(), { target, ingameUI: true });
        assert.doesNotMatch(start.screen().text, /Show the menu/);
    });

test("the arrows change the pick and N leaves the menu out of the game; other keys do nothing", async (t) => {
    const start = await firstStart(t);
    await start.type("x", "7", " ", "\x1b", "\x0e", "\x07", "\x1b[6~", "\x7f", DOWN, UP, UP);
    await start.type(ENTER);
    await start.shows("Show the menu in the game?");
    await start.type("x", "\x1b", DOWN, "\x0e");
    assert.equal(existsSync(start.file), false, "nothing is saved before the last answer");
    await start.type("n");
    await start.done;
    assert.deepEqual(start.saved(), { target: "web", ingameUI: false });
    assert.deepEqual(start.exits, []);
});

test("Ctrl+C closes the injector and saves nothing, so the next start asks again", async (t) => {
    const start = await firstStart(t);
    await start.type(ENTER, "\x03");
    assert.deepEqual([start.exits, existsSync(start.file)], [[130], false]);
});

test("small windows show the question and every answer, and nothing is wider than the window", async (t) => {
    for (const size of [
        { columns: 60, rows: 15 },
        { columns: 40, rows: 10 },
        { columns: 26, rows: 8 },
        { columns: 6, rows: 8 }, // no room for an answer's name: nothing throws
    ]) {
        const start = await firstStart(t, size);
        if (size.columns > 6) assert.match(start.screen().text, /Where do you play\?\n\n {5}Steam\n {5}Browser/);
        await start.type(ENTER);
        await start.shows("Show the menu");
        if (size.columns > 6) assert.match(start.screen().text, /Y {2}Yes {8}N {2}No/);
        await start.type("y");
        await start.done;
    }
});

test("a Mac has the browser alone, and answers that can't be saved say so", async (t) => {
    const start = await firstStart(t, { platform: "darwin", folder: "missing" });
    assert.doesNotMatch(start.screen().text, / {5}Steam/);
    await start.type(ENTER, ENTER);
    await start.done;
    assert.match(start.lines.at(-1), /^warn: Couldn't save your answers, so the default settings are used: ENOENT/);
});
