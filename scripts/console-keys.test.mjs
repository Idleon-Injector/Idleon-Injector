// The console's cheat line with real keys: the real Enquirer prompts under the real board, on a pretend terminal and game.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { loadCommonJs, until } from "./known-bugs/index.mjs";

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
async function cheatLine(t, { run = async () => ({ ok: true, message: "Done." }), fakes = {} } = {}) {
    const stdin = Object.assign(new PassThrough(), { isTTY: true, isRaw: false, setRawMode: () => stdin });
    const out = [];
    patch(t, process, "stdin", stdin);
    patch(t, process, "on", () => process);
    patch(t, process.stdout, "isTTY", true);
    patch(t, process.stdout, "columns", 110);
    patch(t, process.stdout, "rows", 30);
    // Bytes are the test runner's own reports, which go through the same stream.
    const report = process.stdout.write.bind(process.stdout);
    patch(t, process.stdout, "write", (data, ...rest) =>
        typeof data === "string" ? out.push(data) > 0 : report(data, ...rest)
    );
    const board = loadCommonJs("src/modules/cli/board.js");
    const seen = { ran: [], replies: [], errors: [], exits: [] };
    const result = board.result;
    board.result = (command, text, ok) => (seen.replies.push([command, text]), result(command, text, ok));
    let prompt = null;
    const { startCliInterface } = loadCommonJs("src/modules/cli/cliInterface.js", {
        enquirer: Enquirer,
        "./board": board,
        "../shutdown": { exitAfterWrites: (code) => seen.exits.push(code) },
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
                return { result: { type: "object", value: structuredClone(CHOICES) } };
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
    return { ...seen, out, opened, type: (keys) => stdin.write(keys), prompt: () => prompt };
}

/** The line at the update question. */
async function updateQuestion(t) {
    patch(t, process, "pkg", {});
    const updates = [];
    const line = await cheatLine(t, {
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
    line.type("update");
    await until(() => before.input === "update", "the text is in");
    line.type("\r");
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
