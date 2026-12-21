/**
 * Closing the game closes the injector too (main.js calls closeWithGame on the game connection's disconnect), but
 * not before two things: an update under way (downloading, staging or handing off) closes the game on purpose and
 * exits by itself once the updater has started, and a write still on its way to disk (a save copy the game already
 * handed over exists nowhere else, a config save) gets to finish.
 */
const { createLogger } = require("./utils/logger");

const log = createLogger("Shutdown");

// ponytail: 5 s cap. Writes are a temporary file renamed into place (ms on a local disk), so an abandoned one leaves
// at most one missing copy or setting, never half a file; waiting without a cap would let a hung disk keep a dead
// injector holding its ports, and the next start couldn't open them.
const WRITE_WAIT_MS = 5000;

const pending = new Set();
let updating = 0; // updates being prepared or handed off; two can overlap (Update pressed twice)
let gameClosed = false;

/** An update starts preparing: from now on it closes the game and exits by itself. */
function startUpdating() {
    updating++;
}

/** The update failed before the updater started: the game closing ends the injector again, and if it closed meanwhile, now. */
function stopUpdating() {
    updating = Math.max(0, updating - 1);
    if (gameClosed && !updating) closeWithGame();
}

/** Keep `promise` (a write) until it settles, and return it. */
function track(promise) {
    pending.add(promise);
    const done = () => pending.delete(promise);
    promise.then(done, done);
    return promise;
}

/** Wait for the tracked writes, ones that start meanwhile too (a settings save sent late), at most `ms` in all. */
async function settle(ms) {
    let timer;
    let expired = false;
    const limit = new Promise((resolve) => (timer = setTimeout(() => resolve((expired = true)), ms)));
    try {
        while (pending.size && !expired) await Promise.race([Promise.allSettled([...pending]), limit]);
    } finally {
        clearTimeout(timer);
    }
}

/** The game closed: exit once the tracked writes are done, unless an update is under way (it exits by itself). */
async function closeWithGame() {
    gameClosed = true;
    if (updating) return;
    log.info("The game closed, so the injector closes too.");
    await settle(WRITE_WAIT_MS);
    // An update may have started during the wait: it closes and exits by itself, after starting the updater.
    // A start that already failed (main.js's fatal error) still exits as a failure.
    if (!updating) process.exit(process.exitCode ?? 0);
}

/** The player closed the injector (Ctrl+C, Close at a stop): exit with `code` once the tracked writes are done. */
async function exitAfterWrites(code) {
    await settle(WRITE_WAIT_MS);
    process.exit(code);
}

module.exports = { startUpdating, stopUpdating, track, closeWithGame, exitAfterWrites };
