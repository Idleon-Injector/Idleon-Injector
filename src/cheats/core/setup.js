/**
 * Core Setup Module
 *
 * Contains the main setup function that initializes all cheats and game hooks.
 */

import "./quickStart.js";
import { markSetupDone, setupDone, cheatConfig, startupCheats } from "./state.js";
import { gameReady, gameContext } from "./globals.js";
import { runCheat } from "./registration.js";

// Imports for setup logic
import { getHookFailures, installHooks } from "./hooks.js";
import "./freezeGuard.js";
import "./actorParts.js";
import "./sharedTints.js";
import { injectWebUI, keepBarColour, onMenuMessage } from "../ui/overlay.js";
import { monitor } from "./valueMonitor.js";
import "./smallSave.js";
import "./fpsLimit.js";
import "./hpText.js";
import "./questList.js";

/** The setup run in progress, so calls that arrive while it waits for the game share it. */
let running = null;

/**
 * Startup cheats, the value monitor and the in-game UI start once, on the first setup that reaches them.
 * Set once setup has the game's data and has installed the game hooks; cheats wait for that.
 */
export let started = false;

/**
 * Main setup function - initializes all cheats and game hooks.
 *
 * This function:
 * 1. Waits for the game to be ready
 * 2. Installs every game hook (a hook whose target is missing is reported and tried again at character select)
 * 3. Runs startup cheats (first time only)
 * 4. Injects the web UI (if enabled, first time only)
 *
 * @returns {Promise<{message?: string, error?: string, hookFailures: string[], startup?: {cheat: string, ok: boolean, message: string}[]}>}
 *   Setup result; `startup` (each startup cheat and how it went) only from the setup that ran them
 */
export function setup() {
    if (setupDone) return Promise.resolve({ message: "Cheat setup complete", hookFailures: getHookFailures() });
    if (!running) running = runSetup(this).finally(() => (running = null));
    return running;
}

async function runSetup(context) {
    console.log("Entering setup function");

    try {
        await gameReady(context);

        installHooks();
        markSetupDone();

        const rtn = ["Cheat setup complete"];
        let startup;
        if (!started) {
            started = true;
            monitor.init();
            startup = runStartupCheats();
            rtn.unshift("--------------------", ...startup.map((run) => run.message));
            rtn.push(
                "--------------------",
                "Hit enter to list available cheats",
                "Cheats will find as you type, so if you're looking for eg gem cheats, or an item just type it and see what comes up",
                "--------------------"
            );
            // The Steam shell's X asks Electron's main process to close the window, and that close waits while a
            // DevTools session is attached, which the injector always is, so the X did nothing (checked 2026-12-02 on
            // Electron 11: it closes once nothing is attached). A close from the page goes through, so the X does that
            // too. The web game has no such button.
            document.addEventListener(
                "click",
                (event) => event.target instanceof Element && event.target.closest(".closeButton") && window.close(),
                true
            );
            if (cheatConfig.ingameUI) {
                injectWebUI();
                // The menu's Close is inside its frame, which can only ask the game page to slide it away.
                window.addEventListener("message", onMenuMessage);
            } else keepBarColour();
        }

        console.log("Exiting setup function successfully");
        return { message: rtn.join("\n"), hookFailures: getHookFailures(), ...(startup && { startup }) };
    } catch (setupError) {
        console.error("Error occurred during setup function:", setupError.stack || setupError);
        return { error: String(setupError.message || setupError), hookFailures: getHookFailures() };
    }
}

/**
 * Run startup cheats from config.
 *
 * @returns {{cheat: string, ok: boolean, message: string}[]} Each startup cheat and how it went
 */
export function runStartupCheats() {
    // A startup nomore turns its rule on, never off: two commands can make the same rule (nomore Copper and
    // nomore ^Copper$), and a saved setting can already hold it.
    return startupCheats.map((cheat) => ({
        cheat,
        ...runCheat(cheat, gameContext, cheat.startsWith("nomore ") ? true : undefined),
    }));
}
