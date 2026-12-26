/**
 * Crash rescue: a game whose page died comes back by itself, with the cheats, at character select.
 *
 * It acts in three cases. In the first two nothing can be saved any more, so a reload loses nothing that isn't lost already:
 * - The page's process died (the browser says so): a white window on Steam, a crash page in a browser.
 * - The page is alive, but the game's picture loop has ended (core/frameWatch.js says so twice, 10 s apart). Nothing
 *   starts that loop again, and the game's saves run in it.
 * - The game runs, but its pictures are gone: a black or white screen (core/pictureWatch.js says so twice, 10 s apart).
 *   The game saves first. Without a save through (offline, in a dungeon) it isn't loaded again: it plays on unseen, and
 *   the save is tried again every minute.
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
const SAVE_AGAIN_CHECKS = 6; // a save that didn't get through is tried again after a minute

// One question for both: true for an ended loop, "pictures" for lost pictures.
const QUESTION = `(async () => (await window.gameStopped?.()) || (window.picturesLost?.() && "pictures"))()`;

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
    let trouble = false; // the newest check's answer
    let stopped = 0; // checks in a row with that same trouble
    let page = 0; // counts the pages: a reload is for the page it was decided on
    let unsaved = false; // this page lost its pictures and couldn't save yet
    let asking = false;
    let closed = false;

    /** `before` runs first, on the page that is about to go; false from it means not now. */
    const bringBack = async (what, before) => {
        if (closed || !injectorConfig.crashRescue) return; // since the crash or the check
        if (Date.now() - lastReload > CALM_MS) reloads = 0;
        if (reloads === RELOADS_IN_A_ROW) {
            log.warn(`The game ${what} again. Close it and start the injector again.`);
            return;
        }
        const troubled = page;
        const ready = await before?.();
        if (ready === false || closed || page !== troubled || !injectorConfig.crashRescue) return; // meanwhile
        reloads++;
        lastReload = Date.now();
        log.warn(`The game ${what}. Loading it again.`);
        try {
            await Page.reload({ ignoreCache: true });
        } catch (error) {
            log.debug("The game couldn't be loaded again:", error.message); // closed meanwhile
        }
    };

    // The page still answers, and a reload would lose the copy. Not for longer than a moment.
    const keepCopy = () => atMost(keepSaveCopy(), COPY_MS);
    const saveFirst = async () => {
        const troubled = page;
        const saving = Runtime.evaluate({ expression: "window.saveNow()", awaitPromise: true, returnByValue: true });
        const through = (await atMost(saving, SAVE_MS))?.result?.value === true;
        if (closed || page !== troubled) return false;
        if (through) await keepCopy();
        else if (!unsaved)
            log.warn(
                "The game lost its pictures, but can't save right now. It's loaded again once a save gets through."
            );
        unsaved = !through;
        return through;
    };

    const check = async () => {
        // One question at a time: a page busy with something long answers late, and that is no freeze.
        if (asking || waiting || !injectorConfig.crashRescue) return;
        asking = true;
        try {
            const { result } = await Runtime.evaluate({
                expression: QUESTION,
                awaitPromise: true,
                returnByValue: true,
            });
            const found = result?.value || false;
            stopped = found && found === trouble ? stopped + 1 : Number(!!found);
            trouble = found;
        } catch {
            stopped = 0; // the page changed or closed under the question
        } finally {
            asking = false;
        }
        // Once for each page: `stopped` goes on counting until a new one loads. Only a save is tried again.
        const saveAgain = unsaved && trouble === "pictures" && stopped % SAVE_AGAIN_CHECKS === 2;
        if (stopped !== 2 && !saveAgain) return;
        if (trouble === "pictures") {
            if (!unsaved) noteGameError("The game lost its pictures: its canvases came back empty");
            await bringBack("lost its pictures", saveFirst);
        } else {
            noteGameError("The game froze: its picture loop ended");
            await bringBack("froze", keepCopy);
        }
    };
    const checks = setInterval(check, CHECK_MS);
    checks.unref();

    const pageIsNew = () => {
        clearTimeout(waiting);
        waiting = null;
        stopped = 0;
        unsaved = false;
        page++;
    };
    Inspector.targetCrashed(() => {
        page++;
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
        clearInterval(checks);
        clearTimeout(waiting);
    });
    return Inspector.enable();
}

module.exports = { watchForCrash };
