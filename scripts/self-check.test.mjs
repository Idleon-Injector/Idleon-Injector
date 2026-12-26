// `--self-check` (src/modules/selfCheck.js), which the release build runs on each packaged binary (release.mjs
// self-check): it loads the config, cheats.js and every menu file the menu names, then exits without the game, a
// browser or a port. Anything missing fails it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { captureLogger, loadCommonJs, useInstallDir } from "./known-bugs/index.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const CHEATS = "window.__idleon_cheats__ = {};";

/** Runs `node src/main.js --self-check` in a new install folder holding `files`; returns the run and the folder's files. */
function runIn(t, files) {
    const dir = fs.mkdtempSync(join(tmpdir(), "idleon-self-check-test-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(join(dir, name), text);
    const run = spawnSync(process.execPath, [join(root, "src/main.js"), "--self-check"], {
        cwd: dir,
        encoding: "utf8",
        timeout: 30_000,
    });
    return { ...run, dir, files: fs.readdirSync(dir).sort() };
}

const config = () => fs.readFileSync(join(root, "config.js"), "utf8");

test("the self-check passes in an install folder and exits by itself, without the setup or a saved config", (t) => {
    const run = runIn(t, { "config.js": config(), "cheats.js": CHEATS });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /Self-check passed: config, cheats\.js and \d+ menu files loaded/);
    assert.deepEqual(run.files, ["cheats.js", "config.js", "logs"]);
});

// A normal start rewrites a startup list that still holds a removed family switch (removedGroups.js); the check doesn't.
test("the self-check reads a player's config.custom.js without writing it", (t) => {
    const custom = 'exports.startupCheats = ["godlike"];\n';
    const run = runIn(t, { "config.js": config(), "cheats.js": CHEATS, "config.custom.js": custom });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(fs.readFileSync(join(run.dir, "config.custom.js"), "utf8"), custom);
    assert.deepEqual(run.files, ["cheats.js", "config.custom.js", "config.js", "logs"]);
});

for (const [what, files] of [
    ["no cheats.js", { "config.js": config() }],
    ["a cheats.js that isn't the bundle", { "config.js": config(), "cheats.js": "// empty" }],
    ["no config.js", { "cheats.js": CHEATS }],
    ["a config.js that throws", { "config.js": "throw new Error('broken');", "cheats.js": CHEATS }],
]) {
    test(`the self-check fails with ${what}`, (t) => {
        const run = runIn(t, files);
        assert.equal(run.status, 1, run.stdout + run.stderr);
        assert.match(run.stdout + run.stderr, /Self-check failed/);
    });
}

// One per way the menu names a file: an import, and the addresses made with new URL (a fetch, a worker).
for (const missing of ["van-1.6.0.js", "optionsAccountSchema.json", "landscapeWorker.js"])
    test(`the self-check fails when a file the menu names is missing: ${missing}`, async (t) => {
        const dir = useInstallDir(t);
        fs.writeFileSync(join(dir, "cheats.js"), CHEATS);
        const logger = captureLogger();
        const { runSelfCheck } = loadCommonJs("src/modules/selfCheck.js", {
            "./utils/logger": logger,
            fs: {
                ...fs,
                readFileSync: (path, ...rest) => {
                    if (String(path).endsWith(missing)) throw new Error(`ENOENT: ${path}`);
                    return fs.readFileSync(path, ...rest);
                },
            },
        });
        t.after(() => (process.exitCode = undefined));
        await runSelfCheck();
        assert.equal(process.exitCode, 1);
        const said = logger.lines.join("\n");
        assert.match(said, /error: Self-check failed: Error: ENOENT: /);
        assert.ok(said.includes(missing), said);
    });
