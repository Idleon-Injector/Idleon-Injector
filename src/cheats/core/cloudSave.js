/**
 * Whether the game's cloud saves get through. The game saves every 4 minutes of play and keeps a status of each save,
 * but never looks at it: offline a save stays on its way and nobody hears of it. The menu's Home reads this with
 * readComputed("cloudSave", "trouble"); window.cloudSaveTrouble() answers it to the game page.
 */
import { firebase, gga } from "./globals.js";
import { cheatState } from "./state.js";
import { atSelect } from "./freezeGuard.js";

const TROUBLE_S = 600;
const SAVE_EVERY_S = 240; // CloudSaveCD goes past it only where the game holds its save back: in a dungeon

const SAVE_NOW_MS = 15000;

// The game's words for the newest save, 0 again as each one begins.
const ON_ITS_WAY = 0;
const SAVED = 1;
const REFUSED = 2;

// In seconds of play since the page loaded: now, when the newest save began, and when the last one that got through did.
let played = 0;
let begun = 0;
let saved = 0;

// Who shows the trouble in the game itself (the strip in its bar), and the minutes it was last told; 0 for none.
let listener = null;
let told = 0;
/** Runs `show` with the trouble each time its minutes change, and with null once a save got through. */
export const onCloudSaveTrouble = (show) => {
    listener = show;
    told = 0;
};

// The save asked for by saveNow: whether the game sent it, and who waits for it.
let asked = null;

// Whether the newest save is still on its way; the game's own word for that is also its word for "none yet".
let pending = false;

const status = () => {
    const now = firebase.saveStatus?.();
    if (now === SAVED) saved = begun;
    if (now !== ON_ITS_WAY) pending = false;
    if (asked?.sent && now !== ON_ITS_WAY) asked.done(now === SAVED);
    return now;
};

/** The game sent a save (hooks/firebase.js). */
export function cloudSaveBegun() {
    begun = played;
    pending = true;
    if (asked) asked.sent = true;
}

/**
 * Has the game make its regular save (cloud and PC) with its next second, as some of its own items do.
 * @returns {Promise<boolean>} true once it got through; false if it was refused or took longer than SAVE_NOW_MS, as it
 *   does offline and in a dungeon, where the game holds its saves back. At character select there is nothing new to
 *   save: true, unless the last one (a logout makes one) is still on its way
 */
export async function saveNow() {
    if (atSelect()) {
        status();
        return !pending;
    }
    if (!gga.CloudSaveCD || cheatState.cloudz || otherAccount()) return false;
    gga.CloudSaveCD[0] = SAVE_EVERY_S + 1;
    let late;
    const through = await new Promise((done) => {
        asked = { sent: false, done };
        late = setTimeout(done, SAVE_NOW_MS, false);
    });
    clearTimeout(late);
    asked = null;
    return through;
}

/**
 * The game wrote CloudsaveTimer (hooks/gameAttributes.js). It goes up by one for each second a character is in play:
 * not at character select, not while the PC sleeps. A load writes the cloud's count, a logout 0.
 */
export function cloudSaveTimer(value, before) {
    if (value === 0) played = begun = saved = 0;
    status();
    if (value === before + 1 && !(gga.CloudSaveCD?.[0] > SAVE_EVERY_S)) played++;
    const minutes = played - saved < TROUBLE_S ? 0 : Math.floor((played - saved) / 60);
    if (listener && minutes !== told) {
        told = minutes;
        listener(cloudSaveTrouble());
    }
    return value;
}

/** A second account signed in on this page: the game dims itself and drops every save from then on. */
const otherAccount = () => document.getElementById("openfl-content")?.style.opacity === "0.5";

/**
 * Null while saves get through, or while the last one that did is less than 10 minutes of play old.
 * @returns {{ minutes: number, why: "cheat" | "account" | "refused" | "internet" | "" } | null}
 */
export function cloudSaveTrouble() {
    const now = status();
    if (played - saved < TROUBLE_S || ![ON_ITS_WAY, SAVED, REFUSED].includes(now)) return null;
    let why = "";
    if (cheatState.cloudz) why = "cheat";
    else if (otherAccount()) why = "account";
    else if (now === REFUSED) why = "refused";
    else if (now === ON_ITS_WAY) why = "internet";
    return { minutes: Math.floor((played - saved) / 60), why };
}
