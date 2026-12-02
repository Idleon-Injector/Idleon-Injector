/**
 * What has to happen before the injector exits because the game closed (main.js): an update that is under way
 * closes the game itself and exits once the updater has started, and a write still on its way to disk (a save copy
 * the game already handed over exists nowhere else) gets to finish.
 */
const pending = new Set();
let updating = false;

/** An update was prepared: from now on it closes the game and exits by itself. */
function startUpdating() {
    updating = true;
}

const isUpdating = () => updating;

/** Keep `promise` (a write) until it settles, and return it. */
function track(promise) {
    pending.add(promise);
    const done = () => pending.delete(promise);
    promise.then(done, done);
    return promise;
}

/** Wait for the tracked writes, at most `ms`. */
const settle = (ms) =>
    Promise.race([Promise.allSettled([...pending]), new Promise((resolve) => setTimeout(resolve, ms))]);

module.exports = { startUpdating, isUpdating, track, settle };
