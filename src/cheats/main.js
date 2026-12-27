/**
 * Cheats Module - Main Entry Point
 *
 * This is the main entry point for the cheats module.
 * Functions and objects are exposed via window.* for runtime access.
 */

// Runtime-injected globals (defined by cheatInjection.js before this runs)

/* global startupCheats, cheatConfig, webPort, webKey, pinnedCheats */
if (!startupCheats || !cheatConfig || !webPort || !window) {
    throw new Error("cheatConfig, startupCheats, webPort and window must be defined!");
}

import {
    cheatState,
    setCheatConfig,
    setStartupCheats,
    setWebPort,
    setPinnedCheats,
    updateCheatConfig,
    readCheatConfig,
} from "./core/state.js";
import { getBEngine, getItemDefs, getMonsterDefs, getCList, getBehavior, getEvents, getGGA } from "./core/globals.js";
import { cheats, cheat as coreCheat } from "./core/registration.js";
import { setup as coreSetup } from "./core/setup.js";
// Every cheat file in src/cheats/cheats/, found by the build (rollup.config.mjs)
import "virtual:cheats";
import {
    getcheatStateList,
    readPath,
    readPaths,
    readEntries,
    readComputed,
    readComputedMany,
    onceReady,
    deletePath,
    writePath,
    writePaths,
} from "./api/stateAccessors.js";
import { getAutoCompleteSuggestions } from "./api/suggestions.js";
import { searchGga, getGgaKeys } from "./api/search.js";
import { getBundleCatalog, getBundlePicture } from "./helpers/bundles.js";
import { getGamePictures } from "./helpers/gamePictures.js";
import { getMonsterPicture, getPetPicture } from "./helpers/petPictures.js";
import { monitor } from "./core/valueMonitor.js";
import { getHookFailures, installEarlyHooks } from "./core/hooks.js";
// Every hook file in src/cheats/hooks/, found by the build (rollup.config.mjs)
import "virtual:hooks";
import { getAutomations } from "./core/automations.js";
import { cloudSaveTrouble, saveNow } from "./core/cloudSave.js";
import { checkSave, readSave, takeSaveCopy } from "./core/saveCopy.js";
import { gameStopped } from "./core/frameWatch.js";
import { picturesLost } from "./core/pictureWatch.js";
import { prepareRescue, rescueWords } from "./core/rescueWords.js";
import geist from "virtual:geist";
// Every automation file in src/cheats/automations/, found by the build (rollup.config.mjs)
import "virtual:automations";

// Sets the config, startup and webport from glob to internal state
setCheatConfig(cheatConfig);
setStartupCheats(startupCheats);
setWebPort(webPort, webKey);
if (typeof pinnedCheats !== "undefined") setPinnedCheats(pinnedCheats);
installEarlyHooks();

// Wrapper functions for global context binding

/**
 * Main cheat dispatcher - wraps coreCheat with proper context.
 * @param {string} action - The cheat command to execute
 * @param {boolean} [on] - Turn a toggle cheat on or off instead of flipping it
 * @returns {Promise<{ok: boolean, message: string}>} Result
 */
function cheat(action, on) {
    return coreCheat(action, this, on);
}

/**
 * Setup function - wraps coreSetup with proper context.
 * @returns {Promise<object>} Setup result, see core/setup.js
 */
async function setup() {
    return coreSetup.call(this);
}

// Global Exports
// These are assigned to window/global for access by CDP

// Core API
window.cheat = cheat;
window.setup = setup;
window.updateCheatConfig = updateCheatConfig;
window.readCheatConfig = readCheatConfig;
window.setPinnedCheats = setPinnedCheats;

// WebUI API
window.getAutoCompleteSuggestions = getAutoCompleteSuggestions;
window.cheatStateList = getcheatStateList;
window.getBundleCatalog = getBundleCatalog;
window.getBundlePicture = getBundlePicture;
window.getPetPicture = getPetPicture;
window.getMonsterPicture = getMonsterPicture;
window.getGamePictures = getGamePictures;
window.getHookFailures = getHookFailures;
window.getAutomations = getAutomations;

// Search API
window.searchGga = searchGga;
window.getGgaKeys = getGgaKeys;

// Game Data API
window.readGamePath = onceReady(readPath);
window.readGamePaths = onceReady(readPaths);
window.readGameEntries = onceReady(readEntries);
window.readComputedValue = onceReady(readComputed);
window.readComputedValues = onceReady(readComputedMany);
window.deleteGamePath = deletePath;
window.writeGamePath = writePath;
window.writeGamePaths = writePaths;

// Save copies API (the server pulls each cloud save's copy, and reads the save now for a compare)
window.takeSaveCopy = takeSaveCopy;
window.readSave = readSave;
// The help report's check of the save (#411)
window.checkSave = checkSave;
// Cloud saves that no longer get through, for the game page's own bar
window.cloudSaveTrouble = cloudSaveTrouble;

// For the crash rescue: whether the game's picture loop has ended or its pictures are gone, a save before a reload, and
// what the player reads meanwhile
window.gameStopped = gameStopped;
window.picturesLost = picturesLost;
window.saveNow = saveNow;
window.rescueWords = rescueWords;
prepareRescue(geist);

// Monitor API
window.monitorWrap = (id, path) => monitor.wrap(id, path);
window.monitorUnwrap = (id) => monitor.unwrap(id);
window.monitorUnwrapAll = () => monitor.unwrapAll();
window.monitorList = () => monitor.list();

// State objects
window.cheats = cheats;
window.cheatState = cheatState;

// Game references (for debugging/advanced use)
// Use getters so these reflect current values after game is ready
Object.defineProperty(window, "bEngine", { get: getBEngine, enumerable: true, configurable: true });
Object.defineProperty(window, "itemDefs", { get: getItemDefs, enumerable: true, configurable: true });
Object.defineProperty(window, "monsterDefs", { get: getMonsterDefs, enumerable: true, configurable: true });
Object.defineProperty(window, "cList", { get: getCList, enumerable: true, configurable: true });
Object.defineProperty(window, "behavior", { get: getBehavior, enumerable: true, configurable: true });
Object.defineProperty(window, "events", { get: getEvents, enumerable: true, configurable: true });
Object.defineProperty(window, "gga", { get: getGGA, enumerable: true, configurable: true });
