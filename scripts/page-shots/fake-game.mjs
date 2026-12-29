/**
 * A fake game for the page screenshots: the real game-side WebUI API (src/cheats/api, the path resolver,
 * the cheat list) running in Node over game data from fake-game-data.mjs, behind a fake CDP Runtime that the
 * server's real routes evaluate against. Same data every run, so the screenshots only change when the UI does.
 */
import { createRequire } from "node:module";
import vm from "node:vm";
import { importRepo } from "../known-bugs/index.mjs";
import { fakeGameData } from "./fake-game-data.mjs";

/**
 * Build the fake game from the data. Returns the CDP-shaped `runtime` and `misses`, the reads the
 * data couldn't answer (path -> error), so a page that shows little can be given more data.
 */
export async function createFakeGame(fixture = fakeGameData()) {
    // The resolver falls back to `window` for paths that don't start with gga.
    globalThis.window ??= {};
    const rollup = await importRepo("rollup.config.mjs");
    for (const file of rollup.cheatFiles()) await importRepo(`src/cheats/cheats/${file}`);
    for (const file of rollup.automationFiles()) await importRepo(`src/cheats/automations/${file}`);
    const globals = await importRepo("src/cheats/core/globals.js");
    // The game's live config: its own copy of config.js's defaults (the server keeps another), then what the WebUI
    // sends. Automations read it while they run; the server reads it back as the real game's.
    const require = createRequire(import.meta.url);
    const { deepClone } = require("../../src/modules/utils/objectUtils.js");
    const state = await importRepo("src/cheats/core/state.js");
    state.setCheatConfig(deepClone(require("../../config.js").cheatConfig));
    const paths = await importRepo("src/cheats/utils/pathResolver.js");
    const accessors = await importRepo("src/cheats/api/stateAccessors.js");
    const { getAutoCompleteSuggestions } = await importRepo("src/cheats/api/suggestions.js");
    const { getGgaKeys, searchGga } = await importRepo("src/cheats/api/search.js");
    const { getBundleCatalog } = await importRepo("src/cheats/helpers/bundles.js");
    const { getGamePictures } = await importRepo("src/cheats/helpers/gamePictures.js");
    const { getHookFailures } = await importRepo("src/cheats/core/hooks.js");
    const { checkSave, readSave, takeSaveCopy } = await importRepo("src/cheats/core/saveCopy.js");
    const { runCheat } = await importRepo("src/cheats/core/registration.js");

    const gga = fixture.gga;
    const computed = fixture.computed ?? {};
    // Every events(N) method answers from `computed` (a value, or a function of the call's other arguments; the method
    // itself a function where its first argument is no name), 0 when the fixture has nothing.
    const answer = (method, name, ...args) => {
        if (typeof computed[method] === "function") return computed[method](name, ...args);
        const value = computed[method]?.[name];
        return (typeof value === "function" ? value(...args) : value) ?? 0;
    };
    const actorEvents = new Proxy({}, { get: (_, method) => answer.bind(null, method) });
    const context = new Proxy(
        {
            // The scene a character plays in; automations buy only there.
            "com.stencyl.Engine": { engine: { gameAttributes: { h: gga }, scene: { name: fixture.scene ?? "" } } },
            // As in the game, the scene name is the engine scene's (getScene().name).
            "com.stencyl.behavior.Script": {
                getCurrentSceneName: () => context["com.stencyl.Engine"].engine.scene.name,
                // What stands in the scene, per type: nothing unless the fixture puts it there.
                getActorType: (id) => id,
                getActorsOfType: (id) => fixture.actors?.[id] ?? [],
            },
            "scripts.CustomMapsREAL": { GemPopupBundleMessages: () => ({ h: fixture.bundleMessages ?? {} }) },
            // The game's files have a banner for every pack but Robot Pack (game of 2026-11-21), which isn't sold yet,
            // and the three starter packs, whose picture is the offers menu's card. None is loaded, so the fake game
            // hands out no pictures: CI and the page shots never hold one.
            "lime.utils.Assets": {
                exists: (path) => !/^assets\/data\/(bon_q|bon_w|bon_x|bon_y)\.png$/.test(path),
                getLibrary: () => ({ cachedImages: { h: {} } }),
            },
            // The game's string map, which a longer chest fills its new slots with.
            "haxe.ds.StringMap": class {
                h = {};
            },
            // The pets the account owns, as the game's server copy lists them ("id,x,y,z,plus").
            // `messageQueue`: the messages sent to the game (addToMessageQueue) that it hasn't taken yet.
            // The follower is the server's entry; a new one (a place in the owned list) arrives a moment after it's asked
            // for, as the server's answer does. A test swaps setCompanionFollower to make the server fail.
            FirebaseStorage: {
                getCompanionInfoMe: () => structuredClone(fixture.companions ?? []),
                getCurrentCompanion: () => fixture.follower ?? null,
                setCompanionFollower: (place) => {
                    const entry = fixture.companions?.[place];
                    setTimeout(() => (fixture.follower = entry ?? fixture.follower), 20);
                },
                messageQueue: [],
                // What the server has of the account: 1 for a pack bought with money.
                getLoad: (key) => fixture.server?.[key] ?? -1,
                // Its copy of the save, as the account is unless a test says what it was at the load. 1: it loaded.
                getLoadMap: (key) => fixture.loaded?.[key] ?? fixture.gga[key],
                loadStatus: () => fixture.loadStatus ?? 1,
            },
        },
        {
            get: (target, key) =>
                target[key] ?? (String(key).startsWith("scripts.ActorEvents_") ? actorEvents : undefined),
        }
    );
    globals.registerCommonVariables(context);

    const misses = new Map();
    // A read that fails, or finds nothing where the game would have a value.
    const noteMiss = (path, result) => {
        if (result?.error || result?.value === undefined) misses.set(path, result?.error ?? "no value");
        return result;
    };
    const page = {
        ctx: {},
        readGamePath: (path) => noteMiss(path, paths.readPath(path)),
        readGamePaths: (list) => {
            const result = paths.readPaths(list);
            for (const entry of result.results ?? []) {
                if (!entry.ok || entry.value === undefined) misses.set(entry.path, entry.error ?? "no value");
            }
            return result;
        },
        readGameEntries: (rootPath, keys, fields) => noteMiss(rootPath, paths.readEntries(rootPath, keys, fields)),
        readComputedValue: (ns, name, args) => noteMiss(`${ns}.${name}`, accessors.readComputed(ns, name, args)),
        readComputedValues: (ns, name, argSets) =>
            noteMiss(`${ns}.${name}`, accessors.readComputedMany(ns, name, argSets)),
        writeGamePath: paths.writePath,
        writeGamePaths: accessors.writePaths,
        deleteGamePath: paths.deletePath,
        getAutoCompleteSuggestions,
        getBundleCatalog,
        getGamePictures,
        getGgaKeys,
        searchGga,
        getHookFailures,
        readSave,
        takeSaveCopy,
        checkSave,
        cheatStateList: () => structuredClone(fixture.cheatStates ?? {}),
        // Cheats answer without running, but for the ones that only read, which a page shows: Sushi's status says its
        // board is closed, as the game would. A switch is remembered ("godlike food" on), so the menu shows it as left.
        cheat: (action, on) => {
            if (action === "w7 sushitools status") return runCheat(action, {});
            // Setting the follower runs the real command, with the companion cheat as the fake game remembers it.
            if (action.startsWith("w1 follower")) {
                state.cheatState.w1.companion = Boolean(fixture.cheatStates?.w1?.companion);
                return runCheat(action, {});
            }
            // A gift code runs the real command: its rewards are writes to the fake game's lists. So do the bags,
            // chests and places the pages switch.
            if (/^(giftcode|bags|chests|map) /.test(action)) return runCheat(action, {});
            // Un-buy a pack as the game does: its received mark goes (the game also tidies the slots it gave).
            if (action.startsWith("unbuy ")) {
                const code = action.slice("unbuy ".length);
                gga.BundlesReceived.h[code] = 0;
                return { ok: true, message: `${code} un-bought.` };
            }
            const [group, name] = action.split(" ");
            if (typeof on === "boolean" && name) ((fixture.cheatStates ??= {})[group] ??= {})[name] = on;
            return { ok: true, message: `${action} (fake game)` };
        },
        readCheatConfig: state.readCheatConfig,
        updateCheatConfig: state.updateCheatConfig,
        monitorWrap: () => ({ ok: true }),
        monitorUnwrap: () => ({ ok: true }),
        monitorUnwrapAll: () => ({ ok: true }),
    };
    page.window = page;
    const sandbox = vm.createContext(page);

    // The game bridge sends `name(args)` / `name.call(ctx, args)` with awaitPromise and returnByValue.
    const runtime = {
        async evaluate({ expression }) {
            try {
                const value = await vm.runInContext(expression, sandbox);
                return { result: { value: value === undefined ? undefined : JSON.parse(JSON.stringify(value)) } };
            } catch (error) {
                return { result: {}, exceptionDetails: { text: String(error) } };
            }
        },
    };
    // `page` holds what the game exposes, so a test can make one of them fail.
    return { runtime, misses, gga, page, firebase: context.FirebaseStorage };
}
