/**
 * Freeze guard: one failing timer no longer stops the game for good.
 *
 * The game catches errors in its events, but not in its timers (Script.runLater, runPeriodically). One there, the game's
 * own or one of our hooks', ends the frame before the game asks for the next one, and no frame ever comes again. Guarded,
 * that timer's turn ends and the game goes on, as it already does after an error in an event.
 *
 * It only carries the game over a one-off. A timer that fails each time, or a save that breaks off, would leave a game
 * that looks fine and no longer saves: there the error stops it as before, and the server's crash rescue
 * (src/modules/game/crashRescue.js) loads it again.
 */
import { cheatConfig } from "./state.js";
import { bEngine, events, gameContext, gga } from "./globals.js";
import { defineHook } from "./hooks.js";

const TELL_AGAIN_MS = 5000;
const told = new Map(); // an error's stack -> when it was told last; many of the game's errors share their text

// Failures in a row that make a timer broken for good: 5 s of its turns, but never fewer than 3. The regular cloud save
// is the last thing a one-second timer does, so an error before it each time means it never runs.
const BROKEN_MS = 5000;
const BROKEN_TURNS = 3;
const STEP_MS = 10; // the game's step: no timer runs more often

let savingToCloud = false;
// Around: the game must be known to save before the save runs. A save that breaks off leaves lists emptied that it puts
// back at its end, and no later save gets through; the mark stays until one does.
defineHook(
    { id: "freezeGuard", target: () => events(266), method: "_customBlock_CloudSAVE", around: true },
    (callOriginal) => {
        savingToCloud = true;
        const result = callOriginal();
        savingToCloud = false;
        return result;
    }
);

/**
 * Whether a character is loaded and no save is half done. Loading and saving must not go on after an error: a half-loaded
 * character would be saved over the real one. The game stops there, as without the guard.
 * The game clears PixelHelperActor at character select and while it writes the local save; a map fills it.
 */
export const inPlay = () =>
    !savingToCloud && !!gga.PixelHelperActor?.[0] && gga.FamilyValuesMap?.h.SwapPlayerStatus === "Login";

export const atSelect = () => bEngine?.scene?.name === "PlayerSelect";

/**
 * Throw the error again outside the frame: it shows in the game's console, the injector's log and the help report as
 * any uncaught one, with its own stack. A timer can fail 100 times a second, so the same one is told every 5 s.
 */
function tell(error) {
    const stack = String(error?.stack ?? error);
    if (Date.now() - (told.get(stack) ?? 0) < TELL_AGAIN_MS) return;
    told.set(stack, Date.now());
    queueMicrotask(() => {
        throw error;
    });
}

// On the timer as it starts, not on TimedTask.update: the game has about 2,000 timers and updates each 100 times a second.
defineHook(
    { id: "freezeGuard", target: () => gameContext["com.stencyl.Engine"].prototype, method: "addTask" },
    (base, timer) => {
        const run = timer.toExecute;
        let failures = 0; // in a row
        timer.toExecute = function (...args) {
            try {
                run.apply(this, args);
                failures = 0;
            } catch (error) {
                failures++;
                const broken = failures >= BROKEN_TURNS && failures * Math.max(timer.interval, STEP_MS) >= BROKEN_MS;
                if (!cheatConfig.freezeGuard || !inPlay() || broken) throw error;
                tell(error);
            }
        };
        return base;
    }
);
