/**
 * Small save: the game's own tables stay out of the save it keeps in the browser.
 *
 * Every 30 seconds the game writes a save of about 5 million characters: a short freeze, and just under what a browser
 * stores for a site (5,242,880). More than nine tenths of it are two tables that are the same for everyone (item lists,
 * texts), and the game fills them itself at every start, before it reads the save. Without them the game's own code
 * reads the save as it does any other: a table that isn't in it stays as the game filled it. So the injector can go at
 * any time.
 *
 * The game also deletes the old save before it writes the new one, so a save that didn't fit left none at all. Here the
 * old one is put back.
 *
 * It only does this once the game was seen filling both tables in this run. Otherwise (a game update changed how), the
 * save is the game's own.
 */
import { cheatConfig } from "./state.js";
import { behavior, bEngine, gameContext } from "./globals.js";
import { defineHook, game } from "./hooks.js";

const TABLES = ["CustomLists", "CustomMaps"];

const rows = (table) => Object.keys(table?.h ?? {}).length;
const filled = new Set(); // the tables the game filled itself in this run

/** Notes the tables a scene's start fills. Never stops that start. */
function seeFilling(callOriginal) {
    const tables = () => game["com.stencyl.Engine"]?.engine?.gameAttributes?.h ?? {};
    const before = { ...tables() };
    const result = callOriginal();
    const now = tables();
    for (const name of TABLES) if (now[name] !== before[name] && rows(now[name])) filled.add(name);
    return result;
}
// Around: what the scene's start fills is told apart from what was there before it.
defineHook({ id: "smallSave", early: "scripts.SceneEvents_10", method: "init", around: true }, seeFilling);
// Around: as above.
defineHook({ id: "smallSave", early: "scripts.SceneEvents_20", method: "init", around: true }, seeFilling);

const told = new Set();
function tell(what) {
    if (!told.has(what)) console.error(`Small save: ${what}`);
    told.add(what);
}

/** Whether the tables can stay out: everything this relies on is as it was when it was written. */
function leavesOut() {
    if (!cheatConfig.smallSave) return false;
    const fits =
        TABLES.every((name) => filled.has(name)) &&
        bEngine.savableAttributes?.h &&
        typeof behavior.saveGame === "function" &&
        typeof gameContext["openfl.net.SharedObject"]?.prototype?.flush === "function";
    // A save before there are any tables (logging out) says nothing about the game.
    if (!fits && TABLES.some((name) => rows(bEngine.gameAttributes?.h?.[name])))
        tell("this version of the game saves in another way, so its save stays as it is.");
    return !!fits;
}

// Around: the game asks for each value whether it's saved while it saves.
defineHook({ id: "smallSave", target: () => behavior, method: "saveGame", around: true }, (callOriginal) => {
    if (!leavesOut()) return callOriginal();
    const saved = bEngine.savableAttributes.h;
    const before = { ...saved };
    for (const name of TABLES) saved[name] = 0;
    try {
        return callOriginal();
    } finally {
        for (const name of TABLES) {
            if (name in before) saved[name] = before[name];
            else delete saved[name];
        }
    }
});

// Around: the tables an older save brought along go before the write, and the save there is is kept for after it.
defineHook(
    {
        id: "smallSave",
        target: () => gameContext["openfl.net.SharedObject"].prototype,
        method: "flush",
        around: true,
    },
    function (callOriginal) {
        if (!leavesOut()) return callOriginal();
        for (const name of TABLES) if (this.data) delete this.data[name];
        const key = `${this.__localPath}:${this.__name}`;
        const before = stored(key);
        try {
            return callOriginal();
        } finally {
            if (before && !stored(key)) putBack(key, before);
        }
    }
);

function stored(key) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null; // a browser that blocks its store; the game's own write fails there too
    }
}

function putBack(key, text) {
    try {
        localStorage.setItem(key, text);
        tell("the game's save on this PC couldn't be written, so the one before it was kept.");
    } catch (error) {
        tell(`the game's save on this PC couldn't be written: ${error.message}`);
    }
}
