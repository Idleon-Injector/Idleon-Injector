/**
 * Freeze guard: one failing timer no longer stops the game for good.
 *
 * The game catches errors in its events, but not in its timers (Script.runLater, runPeriodically). One there, the game's
 * own or one of our hooks', ends the frame before the game asks for the next one, and no frame ever comes again. Guarded,
 * that timer's turn ends and the game goes on, as it already does after an error in an event.
 */
import { cheatConfig } from "./state.js";
import { gameContext, gga } from "./globals.js";
import { defineHook } from "./hooks.js";

const TELL_AGAIN_MS = 5000;
const told = new Map(); // an error's message -> when it was told last

/**
 * Whether a character is loaded and no save is half done. Loading and saving must not go on after an error: a half-loaded
 * character would be saved over the real one. The game stops there, as without the guard.
 * The game clears PixelHelperActor at character select and while it writes the local save; a map fills it.
 */
const inPlay = () => !!gga.PixelHelperActor?.[0] && gga.FamilyValuesMap?.h.SwapPlayerStatus === "Login";

/**
 * Throw the error again outside the frame: it shows in the game's console, the injector's log and the help report as
 * any uncaught one, with its own stack. A timer can fail 100 times a second, so the same one is told every 5 s.
 */
function tell(error) {
    const message = String(error?.message ?? error);
    if (Date.now() - (told.get(message) ?? 0) < TELL_AGAIN_MS) return;
    told.set(message, Date.now());
    queueMicrotask(() => {
        throw error;
    });
}

// On the timer as it starts, not on TimedTask.update: the game has about 2,000 timers and updates each 100 times a second.
defineHook(
    { id: "freezeGuard", target: () => gameContext["com.stencyl.Engine"].prototype, method: "addTask" },
    (base, timer) => {
        const run = timer.toExecute;
        timer.toExecute = function (...args) {
            try {
                return run.apply(this, args);
            } catch (error) {
                if (!cheatConfig.freezeGuard || !inPlay()) throw error;
                tell(error);
            }
        };
        return base;
    }
);
