/**
 * Crash rescue: a game whose page died comes back by itself, with the cheats, at character select.
 *
 * It acts in two cases, both past saving, so a reload loses nothing that isn't lost already:
 * - The page's process died (the browser says so): a white window on Steam, a crash page in a browser.
 * - The page is alive, but the game's picture loop has ended (core/frameWatch.js says so twice, 10 s apart). Nothing
 *   starts that loop again, and the game's saves run in it.
 * It never judges by time: a game that is slow, loading or saving still has its loop, and a hidden one isn't judged. A
 * white picture with the loop running looks the same as loading, so that one is left alone.
 *
 * It gives up after two reloads in a row, says so, and leaves the game as it is. In a row: less than 10 minutes apart.
 */
const { createLogger } = require("../utils/logger");
const { noteGameError } = require("../supportReport");

const log = createLogger("Game");

const RELOADS_IN_A_ROW = 2;
const CALM_MS = 10 * 60 * 1000;
// A game being closed can lose its page first and its connection a moment later; and the player may reload it themselves.
const WAIT_MS = 3000;
const CHECK_MS = 10000;

/**
 * Watch the game behind `client` until its connection ends.
 * @param {Object} client - the game's CDP client, with Page and Runtime enabled
 * @param {{crashRescue?: boolean}} injectorConfig - read each time, so turning it off works at once
 */
function watchForCrash(client, injectorConfig) {
    const { Inspector, Page, Runtime } = client;
    let reloads = 0;
    let lastReload = 0;
    let waiting = null; // the timer between a crash and its reload
    let stopped = 0; // checks in a row that found the loop ended
    let asking = false;

    const bringBack = async (what) => {
        if (Date.now() - lastReload > CALM_MS) reloads = 0;
        if (reloads === RELOADS_IN_A_ROW) {
            log.warn(`The game ${what} again. Close it and start the injector again.`);
            return;
        }
        reloads++;
        lastReload = Date.now();
        log.warn(`The game ${what}. Loading it again.`);
        try {
            await Page.reload({ ignoreCache: true });
        } catch (error) {
            log.debug("The game couldn't be loaded again:", error.message); // closed meanwhile
        }
    };

    const check = async () => {
        // One question at a time: a page busy with something long answers late, and that is no freeze.
        if (asking || waiting || !injectorConfig.crashRescue) return;
        asking = true;
        try {
            const { result } = await Runtime.evaluate({
                expression: "window.gameStopped?.()",
                awaitPromise: true,
                returnByValue: true,
            });
            stopped = result?.value === true ? stopped + 1 : 0;
        } catch {
            stopped = 0; // the page changed or closed under the question
        } finally {
            asking = false;
        }
        if (stopped !== 2) return; // once for each page: `stopped` goes on counting until a new one loads
        noteGameError("The game froze: its picture loop ended");
        await bringBack("froze");
    };
    const checks = setInterval(check, CHECK_MS);
    checks.unref();

    const pageIsNew = () => {
        clearTimeout(waiting);
        waiting = null;
        stopped = 0;
    };
    Inspector.targetCrashed(() => {
        noteGameError("The game crashed: its page's process ended");
        if (!injectorConfig.crashRescue || waiting) return;
        waiting = setTimeout(() => {
            waiting = null;
            void bringBack("crashed");
        }, WAIT_MS);
    });
    Inspector.targetReloadedAfterCrash(pageIsNew);
    Page.loadEventFired(pageIsNew);
    client.on("disconnect", () => {
        clearInterval(checks);
        clearTimeout(waiting);
    });
    return Inspector.enable();
}

module.exports = { watchForCrash };
