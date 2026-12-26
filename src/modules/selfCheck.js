/**
 * `--self-check`: loads what a start loads (the config, cheats.js and the menu's files) and exits, without the game,
 * a browser or a port. The release build runs each packaged binary this way, so no release ships a file nobody ran.
 */
const fs = require("fs");
const path = require("path");
const { loadConfiguration } = require("./config/configManager");
const { getRuntimePath } = require("./utils/runtimePaths");
const { listPageFiles } = require("./server/routes/pages");
const { createLogger } = require("./utils/logger");

const log = createLogger("SelfCheck");
const uiDir = path.join(__dirname, "../ui");
// The menu's own files a file names: imports, fetches, new URL(), href= and CSS url(); local paths only, not the server's /api/.
const IMPORT = /(?:\bfrom|\bimport|\bfetch|\bnew URL|\bhref=|\burl)\s*\(?\s*["'](?!\/api\/)([./][^"']*)["']/g;

/**
 * Reads the menu's entry page and every file it reaches through the paths files name, plus every page the menu lists.
 * @returns {Promise<number>} how many files were read
 */
async function readMenuFiles() {
    const { modules, styles } = await listPageFiles(path.join(uiDir, "pages"));
    if (!modules.length) throw new Error("No menu pages found");
    const todo = ["entry/index.html", ...[...modules, ...styles].map((file) => `pages/${file}`)];
    const read = new Set();
    while (todo.length) {
        const file = todo.pop();
        if (read.has(file)) continue;
        read.add(file);
        const text = fs.readFileSync(path.join(uiDir, file), "utf8");
        for (const [, spec] of text.matchAll(IMPORT)) {
            todo.push(spec.startsWith("/") ? spec.slice(1) : path.posix.join(path.posix.dirname(file), spec));
        }
    }
    return read.size;
}

async function runSelfCheck() {
    try {
        loadConfiguration({ readOnly: true });
        const cheats = fs.readFileSync(getRuntimePath("cheats.js"), "utf8");
        if (!cheats.includes("__idleon_cheats__")) throw new Error("cheats.js isn't the cheats bundle");
        const files = await readMenuFiles();
        log.info(`Self-check passed: config, cheats.js and ${files} menu files loaded`);
    } catch (error) {
        log.error("Self-check failed:", error);
        process.exitCode = 1;
    }
}

module.exports = { runSelfCheck };
