/**
 * W3 Cogs: the cog board stays arranged for one rate (see helpers/cogBoard.js, which also does the one-time "cogs"
 * command). One search is about half a second of work, so it runs a little at a time between the game's frames, and only
 * when something changed since the last one: the picked rate, the cogs, the unlocked spots, or a character's own speed or
 * EXP by more than a tenth. Those creep up all the time (salt owned, kills, levels), and small steps hardly change which
 * layout is best. A board that changes during a search is searched again.
 *
 * The board belongs to the account: a character switch loads the same cogs again, which is no change.
 * It waits while the player holds a cog or has deleting on, where a click would hit the cog just moved there.
 * Setting: cheatConfig.automation.cogsRate, "build", "flaggy" or "exp".
 */

import { logDone } from "../../core/automations.js";
import { events, gga } from "../../core/globals.js";
import { cheatConfig, cheatState } from "../../core/state.js";
import {
    boardText,
    canUndoCogs,
    characterStat,
    cogRates,
    deletesCogs,
    holdsCog,
    isCharacter,
    placeCogs,
    searchCogs,
} from "../cogBoard.js";
import { inMap } from "./engine.js";

const CHECK = 3; // ticks (seconds) between two looks at the board: a new cog is placed almost at once
const REST = 20; // ticks after a search before the next look: a run of board changes costs one search per 20 s at most
const DRIFT = 0.1; // how much a character's own stat moves before it counts
const NAMES = { build: "build rate", flaggy: "flaggy rate", exp: "construction EXP" };

let seen = null; // the board as of the last search: { rate, cogs, characters, failed }
let ticks = 0; // since the last look at the board
let arranged = null; // when it last moved cogs since it turned on

// Typed into the config file, it can be anything.
const picked = () =>
    Object.keys(NAMES).includes(cheatConfig.automation.cogsRate) ? cheatConfig.automation.cogsRate : "build";
// The game itself works the board out on arriving in a map only once the first building, the 3D Printer, has a level.
const unlocked = () => Number(gga.TowerInfo[0]) > 0;

const loaded = () => inMap() && cogRates() !== null;

/** Why no cog can be moved now, or null. */
export function blocker() {
    if (!loaded()) return "Waiting for a character to be in game";
    if (!unlocked()) return "Cogs aren't unlocked yet";
    if (holdsCog()) return "Paused while you hold a cog";
    if (deletesCogs()) return "Paused while deleting cogs is on";
    return null;
}

const look = (rate) => ({
    rate,
    cogs: boardText(),
    characters: gga.CogOrder.filter(isCharacter).map((name) => characterStat(name, rate)),
});

const changed = (now) =>
    !seen ||
    now.rate !== seen.rate ||
    now.cogs !== seen.cogs ||
    now.characters.some((stat, i) => Math.abs(stat - seen.characters[i]) > seen.characters[i] * DRIFT);

export const startCogs = () => {
    seen = null;
    ticks = 0;
    arranged = null;
};

/** One tick; a search is handed to the core, which runs it a little at a time (see core/automations.js). */
export function runCogs() {
    const rate = picked();
    ticks++;
    if (seen?.rate === rate && ticks < CHECK) return;
    if (blocker()) return; // and again next tick
    ticks = 0;
    const now = look(rate);
    return changed(now) ? arrange(rate, now) : undefined;
}

function* arrange(rate, now) {
    seen = null;
    try {
        const moves = yield* searchCogs(rate);
        // The game went on meanwhile: looked at again next tick when the board changed or can't be touched now.
        if (!moves || rate !== picked() || blocker()) return;
        const { before, after } = placeCogs(rate, moves, false);
        if (after > before) {
            arranged = Date.now();
            logDone("Moved", `cogs for ${NAMES[rate]}`);
        }
        seen = look(rate);
        ticks = CHECK - REST;
    } catch (error) {
        // Noted, so one that fails isn't tried again every second.
        seen = { ...now, failed: true };
        throw error;
    }
}

/** The last search failed for the picked rate: the reason it gives till the next one. */
export const cogsFailed = () =>
    seen?.failed && seen.rate === picked() ? "The search failed. It tries again when the cogs change" : null;

export function cogsStatus() {
    const reason = blocker();
    if (reason) return reason;
    const rate = picked();
    if (seen?.rate !== rate) return "Checking the board";
    if (seen.failed) return cogsFailed();
    const best = `Best layout found for ${NAMES[rate]}`;
    if (!arranged) return best;
    const minutes = Math.floor((Date.now() - arranged) / 60000);
    const ago = minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
    return `${best} · cogs moved ${ago} ago`;
}

/**
 * For Automation › Construction › Cogs. `rates` are what the game pays now, per hour, as it writes them (it rounds up,
 * the menu doesn't): { build: "179K", flaggy, exp }; they and `unlocked` are null until a character is in game. `undo`: "cogs undo" would work.
 */
export const getAutomationCogs = () => ({
    on: cheatState.automation.cogs,
    status: cheatState.automation.cogs ? cogsStatus() : "Off",
    rate: picked(),
    rates: loaded()
        ? Object.fromEntries(
              Object.entries(cogRates()).map(([rate, value]) => [
                  rate,
                  events(124)._customBlock_NotateNumber(value, "Big"),
              ])
          )
        : null,
    unlocked: loaded() ? unlocked() : null,
    undo: !cheatState.automation.cogs && loaded() && canUndoCogs(),
});
