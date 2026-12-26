/**
 * Crash rescue: a game whose page died comes back by itself, with the cheats, at character select.
 *
 * It acts in three cases. In the first two nothing can be saved any more, so a reload loses nothing that isn't lost already:
 * - The page's process died (the browser says so): a white window on Steam, a crash page in a browser.
 * - The page is alive, but the game's picture loop has ended (core/frameWatch.js says so twice, 10 s apart). Nothing
 *   starts that loop again, and the game's saves run in it.
 * - The game runs, but its pictures are gone: a black or white screen (core/pictureWatch.js says so twice, 2 s apart).
 *   The game saves first. Without a save through (offline, in a dungeon) it isn't loaded again: it plays on unseen, and
 *   the save is tried again every minute.
 * The player reads what happens on the page itself (src/cheats/core/rescueWords.js) from the first sign of lost pictures on.
 * In the other two there is nothing to write on, so the game says it once it is back.
 * It never judges by time: a game that is slow, loading or saving still has its loop, and a hidden one isn't judged.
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
const COPY_MS = 5000;
const SAVE_MS = 20000; // the game's side (saveNow in core/cloudSave.js) gives up earlier
const PICTURES_MS = 2000;
const SAVE_AGAIN_MS = 60000;
const ONLINE_AGAIN_MS = 10000; // sooner while the internet is what's missing
const READ_MS = 1500; // "Saved" stands this long before the reload takes it away

/** Waits for `promise`, but not for longer than `ms`, and not for its success: undefined then. */
const atMost = (promise, ms) =>
    Promise.race([Promise.resolve(promise).catch(() => {}), new Promise((resolve) => setTimeout(resolve, ms))]);

/**
 * Watch the game behind `client` until its connection ends.
 * @param {Object} client - the game's CDP client, with Page and Runtime enabled
 * @param {{crashRescue?: boolean}} injectorConfig - read each time, so turning it off works at once
 * @param {() => Promise<void>} keepSaveCopy - store the copy of its last save that a page may still hold
 */
function watchForCrash(client, injectorConfig, keepSaveCopy) {
    const { Inspector, Page, Runtime } = client;
    let reloads = 0;
    let lastReload = 0;
    let waiting = null; // the timer between a crash and its reload
    let stopped = 0; // checks in a row that found the loop ended
    let lost = 0; // looks in a row that found the pictures gone; after the second they are, until a new page
    let nextSave = 0;
    let unsaved = false; // this page lost its pictures and couldn't save yet
    let showing = false; // the player reads something on this page
    let gaveUp = false; // this page's player was told to start again
    let restarted = false; // the game came back from a crash, and the player doesn't know yet
    let page = 0; // counts the pages: a reload is for the page it was decided on
    let asking = false;
    let looking = false;
    let leaving = false; // a reload was sent, its page isn't there yet
    let closed = false;

    const ask = async (expression) => {
        const { result } = await Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true });
        return result?.value;
    };
    const say = (words) => {
        showing = words !== "";
        return atMost(ask(`window.rescueWords?.("${words}")`), 1000);
    };

    const over = (troubled) => closed || leaving || page !== troubled || !injectorConfig.crashRescue;
    const tooMany = () => {
        if (Date.now() - lastReload > CALM_MS) reloads = 0;
        return reloads === RELOADS_IN_A_ROW;
    };
    const giveUp = (what) => log.warn(`The game ${what} again. Close it and start the injector again.`);
    const reload = async (what) => {
        reloads++;
        lastReload = Date.now();
        leaving = true;
        log.warn(`The game ${what}. Loading it again.`);
        try {
            await Page.reload({ ignoreCache: true });
        } catch (error) {
            leaving = false;
            log.debug("The game couldn't be loaded again:", error.message); // closed meanwhile
        }
    };

    // The page still answers, and a reload would lose the copy. Not for longer than a moment.
    const keepCopy = () => atMost(keepSaveCopy(), COPY_MS);

    /** The page's process died or its loop ended: nothing left to save. */
    const bringBack = async (what, before) => {
        if (closed || leaving || !injectorConfig.crashRescue) return; // since the crash or the check
        if (tooMany()) {
            giveUp(what);
            return;
        }
        const troubled = page;
        await before?.();
        if (over(troubled)) return; // meanwhile
        restarted = true;
        await reload(what);
    };

    const check = async () => {
        // One question at a time: a page busy with something long answers late, and that is no freeze.
        if (asking || waiting || leaving || !injectorConfig.crashRescue) return;
        asking = true;
        try {
            stopped = (await ask("window.gameStopped?.()")) ? stopped + 1 : 0;
        } catch {
            stopped = 0; // the page changed or closed under the question
        } finally {
            asking = false;
        }
        if (stopped !== 2) return; // once for each page: `stopped` goes on counting until a new one loads
        noteGameError("The game froze: its picture loop ended");
        if (tooMany()) void say("stopped");
        await bringBack("froze", keepCopy);
    };

    /** The pictures are gone: save, and only then load the game again. */
    const bringPicturesBack = async () => {
        const troubled = page;
        const answer = await atMost(ask("window.saveNow()"), SAVE_MS);
        if (over(troubled)) return;
        if (answer !== "saved" && answer !== "nothing") {
            if (!unsaved)
                log.warn(
                    "The game lost its pictures, but can't save right now. It's loaded again once a save gets through."
                );
            unsaved = true;
            if (answer === "internet") nextSave = Date.now() + ONLINE_AGAIN_MS;
            // Too many reloads: it won't restart by itself, so the page goes on saying that it saves.
            if (!tooMany()) await say(answer === "internet" ? "internet" : "later");
            return;
        }
        await keepCopy(); // with nothing to save, too: a logout's copy may still wait in the page
        if (over(troubled)) return;
        if (tooMany()) {
            gaveUp = true;
            giveUp("lost its pictures");
            await say("stopped");
            return;
        }
        await say(answer === "saved" ? "saved" : "restarting");
        await new Promise((resolve) => setTimeout(resolve, READ_MS));
        if (!over(troubled)) await reload("lost its pictures");
    };

    const look = async () => {
        if (looking || waiting || leaving) return;
        if (!injectorConfig.crashRescue) {
            if (showing) void say("");
            lost = 0;
            gaveUp = false;
            return;
        }
        if (gaveUp) return;
        looking = true;
        const looked = page;
        try {
            if (restarted && (await ask('window.rescueWords?.("restarted")'))) restarted = false;
            if (lost < 2) {
                const gone = await ask("window.picturesLost?.()");
                if (over(looked)) return;
                if (!gone) {
                    if (lost) await say("");
                    lost = 0;
                    return;
                }
                if (++lost === 1) {
                    await say("saving");
                    return;
                }
                noteGameError("The game lost its pictures: its canvases came back empty");
            }
            if (Date.now() < nextSave) return;
            nextSave = Date.now() + SAVE_AGAIN_MS;
            await bringPicturesBack();
        } catch {
            // the page changed or closed under the question
        } finally {
            looking = false;
        }
    };
    const checks = [setInterval(check, CHECK_MS), setInterval(look, PICTURES_MS)];
    for (const timer of checks) timer.unref();

    const pageIsNew = () => {
        clearTimeout(waiting);
        waiting = null;
        stopped = 0;
        lost = nextSave = 0;
        unsaved = showing = gaveUp = leaving = false;
        asking = looking = false; // a dead page may never have answered
        page++;
    };
    Inspector.targetCrashed(() => {
        page++;
        leaving = false;
        noteGameError("The game crashed: its page's process ended");
        if (!injectorConfig.crashRescue || waiting) return;
        waiting = setTimeout(() => {
            waiting = null;
            void bringBack("crashed");
        }, WAIT_MS);
    });
    // A new page is on its way (the player reloaded): what was decided about the old one is off before it has loaded.
    Page.frameNavigated(({ frame }) => {
        if (!frame.parentId) page++;
    });
    Inspector.targetReloadedAfterCrash(pageIsNew);
    Page.loadEventFired(pageIsNew);
    client.on("disconnect", () => {
        closed = true;
        checks.forEach(clearInterval);
        clearTimeout(waiting);
    });
    return Inspector.enable();
}

module.exports = { watchForCrash };
