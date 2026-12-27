import van from "../../../vendor/van-1.6.0.js";
import { currentPlace, reloadPlace, savesLogged } from "../../../services/changeLog.js";
import { configSaveCount, running } from "../../../services/api.js";
import { pagesReading } from "../../../services/gamePictures.js";
import { isRowField, rowSaving } from "./autoSave.js";

const RETRY_MS = 5000;
const TYPING_MS = 1000;

/**
 * Shared account-page load helpers.
 *
 * V1 scope is intentionally narrow:
 * - reads stay inline in each page
 * - any failed read fails the load
 * - this module only standardizes load-state transitions and page-level logging
 */

/**
 * Hook that owns account-page load state and runs a load task with standard
 * loading/error transitions and page-level logging.
 *
 * Loads run one after another, so the newest one answers last and its values stay. `busy()` (reactive) says a page
 * write is running, such as a bulk action: a reload waits for it, and for any row's save loop (`rowSaving`).
 * A load that failed is tried again every few seconds while the page is shown, with its reason standing until one works:
 * most fail because no one is logged in yet, and nothing tells the page when someone is.
 * `rereads`: read again each time the page is shown, for what the game or another page changes all the time.
 *
 * @param {{ label?: string, fallbackMessage?: string, busy?: () => boolean, rereads?: boolean }} [opts]
 * @returns {{
 *   loading: import('../../../vendor/van-1.6.0.js').State<boolean>,
 *   error: import('../../../vendor/van-1.6.0.js').State<string|null>,
 *   run: (task: () => Promise<any>) => Promise<any|undefined>,
 *   reload: () => void,
 *   pending: import('../../../vendor/van-1.6.0.js').State<boolean>,
 * }}
 */
export const useAccountLoad = ({
    label = "Account page",
    fallbackMessage,
    busy = () => false,
    rereads = false,
} = {}) => {
    const loading = van.state(true);
    const error = van.state(null);
    // A page mounts while it is open, so this is the page it loads for.
    const place = currentPlace();
    let lastTask = null;
    let queue = Promise.resolve();
    let queued = 0;
    // The config saves answered when the last load that worked started (configSaveCount).
    let readAt = configSaveCount();

    let shown = true;
    let retry = null;
    const tryAgainLater = () => {
        clearTimeout(retry);
        retry = setTimeout(() => {
            if (!shown || queued || !error.rawVal) return; // shown again, or loaded meanwhile: that reads
            if (busy() || rowSaving()) return tryAgainLater();
            // Not `run`: the page would blink between its reason and Loading.
            const again = () => load(lastTask);
            queue = queue.then(again, again);
        }, RETRY_MS);
    };

    const load = async (task) => {
        const said = error.rawVal;
        pagesReading.add(place);
        try {
            // A save that landed while this load ran may have been read before it landed: read again.
            // ponytail: at most three reads; a page saved into nonstop would show the third read.
            let result;
            let saves;
            let reads = 0;
            let started;
            do {
                saves = savesLogged;
                started = configSaveCount();
                result = await task();
            } while (savesLogged !== saves && ++reads < 3);
            readAt = started;
            error.val = null;
            return result;
        } catch (caughtError) {
            const fallback =
                fallbackMessage ||
                `Failed to load ${String(label ?? "account page")
                    .trim()
                    .toLowerCase()} data`;
            if (
                caughtError &&
                typeof caughtError === "object" &&
                typeof caughtError.message === "string" &&
                caughtError.message.trim()
            ) {
                error.val = caughtError.message;
            } else if (typeof caughtError === "string" && caughtError.trim()) {
                error.val = caughtError;
            } else {
                error.val = fallback;
            }
            // Once per reason: a page left open tries again and again.
            if (error.rawVal !== said) console.error(`[account-load] ${label} load failed:`, caughtError);
            tryAgainLater();
            return undefined;
        } finally {
            pagesReading.delete(place);
        }
    };

    // Loads run in turn. ponytail: a load task must not wait for another load of its page, which would wait for it.
    const run = (task) => {
        lastTask = task;
        queued++;
        loading.val = true;
        // After a load that failed in a way `load` didn't catch too, so one such failure can't stop every later load.
        queue = queue
            .then(
                () => load(task),
                () => load(task)
            )
            .finally(() => {
                if (--queued === 0) loading.val = false;
            });
        return queue;
    };

    // An undo made elsewhere (History, or a bulk Undo all) changed values this page shows: read them again. So does
    // `reload()`, which a page asks for after a write that landed in part. A reload waits for the page's writes still
    // running (`busy`), so it reads after they landed, and a load still running, as loads run in turn. `pending` is true
    // until it starts, so the page can hold actions that would use the values it shows.
    // ponytail: re-runs the page's last load; a load must only read, which is how every page loads today.
    let handled = reloadPlace.rawVal;
    const pending = van.state(false);
    // Late pictures came: nobody asked for this read, and a page that reads turns its fields off for a moment, so it waits
    // until the player has left the field they are in too, and no save or other request runs.
    let quiet = null;
    const readWhenQuiet = () => {
        if (isRowField(document.activeElement) || busy() || rowSaving() || running.requests)
            return void (quiet = setTimeout(readWhenQuiet, TYPING_MS));
        pending.val = true;
    };
    van.derive(() => {
        const target = reloadPlace.val;
        if (!target || target === handled) return;
        handled = target;
        if (target.view !== place.view || target.page !== place.page) return;
        if (!target.pictures) return void (pending.val = true);
        clearTimeout(quiet);
        quiet = setTimeout(readWhenQuiet);
    });
    // Started from a microtask: a derive that sets a state it reads stops listening to it (VanJS).
    const start = () => {
        if (!pending.rawVal || busy() || rowSaving() || !lastTask) return;
        pending.val = false;
        void run(lastTask);
    };
    van.derive(() => {
        if (pending.val && !busy() && !rowSaving()) queueMicrotask(start);
    });
    // Shown again after the config was saved elsewhere since it last read (a History undo, Settings, another page), or
    // after a read that failed: it reads again, so it never shows the settings from before. Otherwise it keeps what it read.
    // ponytail: only on showing; a page in view while a save lands elsewhere is the one saving, or reads on its next show.
    van.derive(() => {
        const here = currentPlace();
        const now = here.view === place.view && here.page === place.page;
        if (now && !shown && (rereads || error.rawVal || configSaveCount() !== readAt)) pending.val = true;
        shown = now;
    });

    return { loading, error, run, reload: () => (pending.val = true), pending };
};
