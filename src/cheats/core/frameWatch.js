/**
 * Whether the game's picture loop has ended, for the server's crash rescue (src/modules/game/crashRescue.js).
 */
import { gameContext } from "./globals.js";
import { setupDone } from "./state.js";

const REFRESHES = 60;
const HIDDEN_MS = 5000;

/**
 * The game asks for its next frame in each frame, so while the browser gives this page 60 screen refreshes and the game
 * none, its loop has ended for good; nothing starts it again. A slow, loading or saving game holds up both alike, and a
 * hidden page gets no refreshes at all: neither counts.
 * @returns {boolean|Promise<boolean>}
 */
export function gameStopped() {
    const app = setupDone && gameContext["lime.app.Application"]?.current?.__backend;
    if (!app) return false;
    const { currentUpdate } = app; // the time of the game's newest frame
    return new Promise((resolve) => {
        let refreshes = 0;
        const look = () => {
            if (app.currentUpdate !== currentUpdate) resolve(false);
            else if (++refreshes === REFRESHES) resolve(true);
            else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
        setTimeout(() => resolve(false), HIDDEN_MS);
    });
}
