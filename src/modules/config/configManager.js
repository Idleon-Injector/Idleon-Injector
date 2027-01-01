/**
 * Configuration Management Module
 *
 * Handles loading, merging, and accessing configuration data for the Idleon Cheat Injector.
 * Manages the hierarchy of base config and custom user overrides, providing a centralized
 * interface for all configuration-related operations throughout the application.
 */

const { deepClone, union, deepMerge } = require("../utils/objectUtils");
const {
    validateConfig,
    parseConfigFromJson,
    reviveRegExps,
    filterByTemplate,
    getDeepDiff,
    objToString,
} = require("../utils/helpers");
const { constants, existsSync, readFileSync, promises: fs } = require("fs");
const { createRequire } = require("module");
const { WRITTEN_BY_3, isFrom3, takeConfigCopy } = require("../configCopies");
const { getRuntimePath } = require("../utils/runtimePaths");
const os = require("os");
const { isDeepStrictEqual } = require("util");
const { createLogger } = require("../utils/logger");
const { track } = require("../shutdown");
const removedGroups = require("./removedGroups");

const log = createLogger("Config");

let config = null;
let defaultConfig = null;
let injectorConfig = null;
let startupCheats = null;
let cheatConfig = null;
// config.custom.js exists but couldn't be loaded; the next save keeps it under another name.
let customConfigBroken = false;
// A file an older injector wrote (isFrom3) and with no copy yet: the first save keeps it.
let keepFileBefore = false;
// cheatConfig as the config file gives it (over the defaults), as JSON: as loaded, then as each save wrote it.
let savedCheatConfig = null;
// The settings session updates sent ("automation.shops", "wide.votebonus" -> its path): the pages send a change to the
// game before the file, so these are what the file can lack (#421).
const sentToSession = new Map();
const valueAt = (values, path) => path.reduce((node, key) => node?.[key], values);

const CDP_PORT = 32123;
const WEB_PORT = 8080;

/**
 * Automation items used to carry a priority (1 High, 2 Low, none Balanced); they now carry one "Save for it" switch
 * (#205). High and Low were both saved for, so they become `save: true`; Balanced becomes off, which is left out. The
 * file keeps the old words until the next save writes the new ones.
 */
function migrateAutomationPriority(cheats) {
    for (const items of Object.values(cheats?.automation ?? {})) {
        if (!Array.isArray(items)) continue;
        for (const item of items) {
            if (!item || typeof item !== "object" || !("priority" in item)) continue;
            if ((item.priority === 1 || item.priority === 2) && item.save === undefined) item.save = true;
            delete item.priority;
        }
    }
}

/**
 * The draft builds before #104 kept each automation list as { saving, target, items }; it is now the list itself, with
 * the saving % beside it as `<key>Saving` (`kitchenSaving` for kitchens) and the bubbles target as `bubblesTarget`.
 */
function migrateAutomationShape(automation = {}) {
    for (const [key, value] of Object.entries(automation)) {
        if (!value || Array.isArray(value) || !Array.isArray(value.items)) continue;
        automation[key] = value.items;
        if (value.saving !== undefined)
            automation[key === "kitchens" ? "kitchenSaving" : `${key}Saving`] = value.saving;
        if (value.target !== undefined) automation[`${key}Target`] = value.target;
    }
}

/** `w5 collider` became `w3 collider` (#23): a file written before it keeps its collider settings under w5. */
function migrateColliderRename(cheats) {
    if (!cheats?.w5?.collider) return;
    cheats.w3 = { ...cheats.w3, collider: { ...cheats.w5.collider, ...cheats.w3?.collider } };
    delete cheats.w5.collider;
}

// Settings under another name now, the old one first: the game's own name for the weapon power chip is weppow, and the
// sigil speed sat under the alchemy cheat, which doesn't read it.
const RENAMED_SETTINGS = [
    ["w4.chipbonuses.weappow", "w4.chipbonuses.weppow"],
    ["w2.alchemy.sigilspeed", "w2.sigilspeed"],
];
// Settings that are gone: names the game never asks for, item numbers, bonuses any change turned off, and a picture's
// place. OwlFeatherShinyGe isn't renamed to the game's OwlFeatherShinyGen: that always answers 0 and is added to the
// feathers, so 2x would do nothing and a saved number would hand out feathers.
const REMOVED_SETTINGS = [
    "w1.owl.OwlFeatherShinyGe",
    "w3.collider.AtomsUnlocked",
    "w5.sailing.BoatUpgCostType",
    "w6.farming.MarketCostType",
    "w6.farming.StickersPerRow",
    "w6.arcane.Arcane_HP",
    "w6.arcane.ArcaneMultishotPCT",
    "w7.gallery.InitializeTrophyBonuses",
    "w7.gallery.InitializeNametagBonuses",
];
// Settings that are switches now: the game takes 1 as yes and anything else as no.
const SWITCH_SETTINGS = ["w5.divinity.Bonus_MAJOR", "w6.farming.OGunlocked", "w6.farming.AttemptMegacropGrowth"];

/**
 * Whether a saved formula gives the game a yes or no for both of its own answers. One that also reads the game's
 * arguments (hand-written: the menu's formulas take the value alone) can't be judged here, so it is kept.
 */
function answersYesOrNo(formula) {
    if (formula.length > 1) return true;
    try {
        return [0, 1].every((own) => [0, 1].includes(Number(formula(own))));
    } catch {
        return true;
    }
}

/**
 * Bring a config file's cheat settings to today's names, in place: a renamed one takes its saved value along, one that is
 * gone is dropped, and a switch saved as a multiplier (2x made the game's yes a no) goes back to the game's own answer.
 */
function migrateSettings(cheats) {
    const holderOf = (path) => {
        const holder = valueAt(cheats, path.slice(0, -1));
        return holder && typeof holder === "object" ? holder : {};
    };
    for (const [from, to] of RENAMED_SETTINGS) {
        const [oldPath, newPath] = [from.split("."), to.split(".")];
        const [oldKey, newKey] = [oldPath.at(-1), newPath.at(-1)];
        const [oldHolder, newHolder] = [holderOf(oldPath), holderOf(newPath)];
        if (oldKey in oldHolder && !(newKey in newHolder)) newHolder[newKey] = oldHolder[oldKey];
        delete oldHolder[oldKey];
    }
    for (const setting of REMOVED_SETTINGS) {
        const path = setting.split(".");
        delete holderOf(path)[path.at(-1)];
    }
    for (const setting of SWITCH_SETTINGS) {
        const path = setting.split(".");
        const holder = holderOf(path);
        const saved = holder[path.at(-1)];
        if (typeof saved === "function" && !answersYesOrNo(saved)) delete holder[path.at(-1)];
    }
}

/** Its startup list can hold `w5 collider` too, or both names: they run as one `w3 collider`, so it isn't flipped off. */
function migrateColliderStartup(list) {
    const renamed = list.map((command) =>
        typeof command === "string" ? command.replace(/^w5 collider(?= |$)/, "w3 collider") : command
    );
    return [...new Set(renamed)];
}

/** A list of commands with the Tar Pit's automation as Poppy's, which it is part of now, each command once. */
const tarPitAsPoppy = (list) => [
    ...new Set(list.map((command) => (command === "automation tarpit" ? "automation poppy" : command))),
];

/**
 * The Tar Pit was an automation of its own in 3.0; now "automation poppy" buys its upgrades too. A file from then moves
 * over as it is read, and any save writes it moved: "tarpit" becomes "poppyTarpit", so a file is only ever moved once.
 * Nothing may be bought that wasn't before, so with only one of the two in the startup cheats, the other's upgrades are
 * switched off (their stop-at and "Save for it" stay). In a file that was already moved, "automation tarpit" was typed
 * in later and only means Poppy: the picks stay. Run on the file's own settings, before the defaults go under.
 */
function moveTarPitToPoppy(file) {
    const automation = file.cheatConfig?.automation;
    const startup = Array.isArray(file.startupCheats) ? file.startupCheats : [];
    // The exact commands: with anything after its name ("automation poppy 1") the game refuses a switch.
    const poppyRan = startup.includes("automation poppy");
    const tarPitRan = startup.includes("automation tarpit");
    const switchOff = (key) => {
        if (!Array.isArray(automation?.[key])) return;
        automation[key] = automation[key].map((item) => (item?.on ? { ...item, on: false } : item));
    };
    if (automation && typeof automation === "object") {
        migrateAutomationShape(automation);
        const has = (...keys) => keys.some((key) => automation[key] !== undefined);
        const moved = has("poppyTarpit", "poppyTarpitSaving") && !has("tarpit", "tarpitSaving");
        if (poppyRan && !tarPitRan) switchOff("tarpit");
        if (tarPitRan && !poppyRan && !moved) switchOff("poppy");
        // An older version that ran on a moved file wrote "tarpit" again: what it wrote is the newer one.
        for (const [from, to] of [
            ["tarpit", "poppyTarpit"],
            ["tarpitSaving", "poppyTarpitSaving"],
        ]) {
            if (automation[from] !== undefined) automation[to] = automation[from];
            delete automation[from];
        }
    }
    if (tarPitRan) file.startupCheats = tarPitAsPoppy(startup);
    const pins = file.injectorConfig?.pinnedCheats;
    if (Array.isArray(pins)) file.injectorConfig.pinnedCheats = tarPitAsPoppy(pins);
}

/**
 * The family switches (w1-w7, wide, godlike, unlock, upstones) are gone (#23): a startup list that holds one gets the
 * cheats it turned on in its place, each once. Returns the new list, or null when there was nothing to replace.
 */
function expandRemovedGroups(list) {
    if (!list.some((command) => command in removedGroups)) return null;
    return [...new Set(list.flatMap((command) => removedGroups[command] ?? [command]))];
}

/** Startup nomore commands restore their own rules; persisting them too would toggle them off on launch. */
function omitStartupFilters(cheats, commands) {
    if (!Array.isArray(cheats.nomore?.items)) return;
    const startupPatterns = new Set();
    for (const command of commands) {
        const [name, pattern] = command.split(" ");
        if (name !== "nomore" || !pattern) continue;
        try {
            startupPatterns.add(String(new RegExp(pattern)));
        } catch {
            // Invalid startup commands are reported when they run.
        }
    }
    cheats.nomore.items = cheats.nomore.items.filter((regex) => !startupPatterns.has(String(regex)));
    if (!cheats.nomore.items.length && Object.keys(cheats.nomore).length === 1) delete cheats.nomore;
}

/**
 * The save that wrote a startup list without its family switches, while it runs (null when the load had none); tests
 * wait for it.
 */
let startupMigration = null;

/**
 * Put a config file's settings (`customConfig`, null for none) over `config` (the defaults), in place, as a start reads
 * config.custom.js: checked against the defaults, then moved to today's names and shapes. Returns the startup list
 * without its family switches when it had any, else null.
 */
function applyCustomConfig(config, customConfig) {
    if (customConfig) moveTarPitToPoppy(customConfig);
    if (customConfig?.injectorConfig) {
        validateConfig(config.injectorConfig, customConfig.injectorConfig, "injectorConfig");
        config.injectorConfig = deepMerge(config.injectorConfig, customConfig.injectorConfig);
    }

    if (customConfig?.startupCheats) {
        if (Array.isArray(customConfig.startupCheats)) {
            config.startupCheats = union(config.startupCheats, customConfig.startupCheats);
        } else {
            log.error("startupCheats must be an array, received '" + typeof customConfig.startupCheats + "'");
        }
    }

    if (customConfig?.cheatConfig) {
        migrateColliderRename(customConfig.cheatConfig);
        migrateSettings(customConfig.cheatConfig);
        // The caps are gone (2026-12-02): a file from before still has them, so they'd show as settings that
        // do nothing. Dropped here; the next save writes the file without them.
        delete customConfig.cheatConfig.maxval;
        // A pending cave layer used to leak into saves. Only an explicit Autostart command should replay it.
        if (customConfig.cheatConfig.w7) delete customConfig.cheatConfig.w7.spelunkdepth;
        validateConfig(config.cheatConfig, customConfig.cheatConfig, "");
        config.cheatConfig = deepMerge(config.cheatConfig, customConfig.cheatConfig);
    }

    config.startupCheats = migrateColliderStartup(config.startupCheats);
    const expanded = expandRemovedGroups(config.startupCheats);
    // Both old W7 group expansions and individual switches could include a depth without a value.
    // The menu already checks for releases at startup. The game cannot run that check.
    config.startupCheats = (expanded ?? config.startupCheats).filter(
        (entry) => entry !== "w7 spelunkdepth" && entry !== "update"
    );
    omitStartupFilters(config.cheatConfig, config.startupCheats);
    migrateAutomationShape(config.cheatConfig.automation);
    migrateAutomationPriority(config.cheatConfig);
    return expanded ? config.startupCheats : null;
}

/**
 * The settings a config file gives over `defaults` (config.js), read as a start reads config.custom.js; read afresh
 * each time. Used for config copies, which are JavaScript like the file itself.
 * @returns {{ startupCheats: string[], cheatConfig: Object, injectorConfig: Object }}
 */
function readSettingsFile(file, defaults) {
    const load = createRequire(file);
    delete load.cache[file];
    try {
        const settings = deepClone({
            startupCheats: defaults.startupCheats,
            cheatConfig: defaults.cheatConfig,
            injectorConfig: defaults.injectorConfig,
        });
        applyCustomConfig(settings, load(file));
        return settings;
    } finally {
        delete load.cache[file];
    }
}

// "D:\ungoogled..." in a config file reads as a broken \u code: single backslashes in a path are the usual cause.
const pathHint = (error) =>
    /escape/i.test(error.message) ? 'Write paths with / instead of \\, like "C:/Users/you/chrome.exe". ' : "";

/**
 * Load and merge configuration from base config and custom config files
 * @param {Object} [options]
 * @param {boolean} [options.readOnly] - Never write config.custom.js (the startup list's one-time rewrite is skipped)
 * @returns {Object} The loaded configuration object
 */
function loadConfiguration({ readOnly = false } = {}) {
    try {
        const configPath = getRuntimePath("config.js");
        const customConfigPath = getRuntimePath("config.custom.js");

        try {
            config = require(configPath);
        } catch (error) {
            const line = error.stack?.match(/config\.js:(\d+)/)?.[1];
            throw new Error(
                `${configPath} has an error${line ? ` on line ${line}` : ""}: ${error.message}. ` +
                    pathHint(error) +
                    "Put back config.js from the download: your own settings go in config.custom.js."
            );
        }

        defaultConfig = deepClone(config);

        let customConfig = null;
        customConfigBroken = false;
        keepFileBefore = false;
        if (!existsSync(customConfigPath)) {
            log.info(`No ${customConfigPath} found - using defaults`);
        } else {
            try {
                // Read first: a file that can't be read takes the broken-file path, like one that can't be loaded.
                const text = readFileSync(customConfigPath, "utf8");
                customConfig = require(customConfigPath);
                log.info(`Settings from ${customConfigPath}`);
                keepFileBefore = !isFrom3(text) && !existsSync(getRuntimePath("config.custom.backup.js"));
            } catch (error) {
                customConfigBroken = true;
                const line = error.stack?.match(/config\.custom\.js:(\d+)/)?.[1];
                log.error(
                    `${customConfigPath} has an error${line ? ` on line ${line}` : ""}: ${error.message}. ` +
                        pathHint(error) +
                        "Your settings in it are not loaded, so the injector is using the default settings. " +
                        "Fix the file and restart the injector. If you save settings in the WebUI first, your file " +
                        "is kept as config.custom.broken-<date and time>.js and a new config.custom.js is started."
                );
            }
        }

        const expanded = applyCustomConfig(config, customConfig);
        if (customConfig) log.debug("Loaded custom config overrides");

        injectorConfig = config.injectorConfig;
        startupCheats = config.startupCheats;
        cheatConfig = config.cheatConfig;
        savedCheatConfig = asJson(cheatConfig);

        // Once: the file gets the new list, so the next start reads it as it is.
        startupMigration =
            expanded && !customConfigBroken && !readOnly
                ? saveConfiguration({ startupCheats: [...startupCheats] })
                      .then(() => log.info("Startup cheats: the family switches were replaced by their cheats"))
                      .catch((error) => log.error(`Couldn't save the new startup cheats: ${error.message}`))
                : null;

        return config;
    } catch (error) {
        throw new Error(`Failed to load configuration: ${error.message}`);
    }
}

/**
 * Merge Session updates in place, then attempt game synchronization without writing to disk. It waits its turn with
 * the saves and the game reads (see pullGameConfig), so a read can't merge the game's old value over it.
 */
function updateSessionConfiguration(receivedFullConfig, live, gameBridge) {
    const update = () => applySessionConfiguration(receivedFullConfig, live, gameBridge);
    return (saving = saving.then(update, update));
}

async function applySessionConfiguration(
    receivedFullConfig,
    { cheatConfig, startupCheats, injectorConfig },
    gameBridge
) {
    if (receivedFullConfig.cheatConfig) {
        const parsedCheatConfig = reviveRegExps(parseConfigFromJson(receivedFullConfig.cheatConfig));
        deepMerge(cheatConfig, parsedCheatConfig);
        noteSent(parsedCheatConfig);
    }

    if (Array.isArray(receivedFullConfig.startupCheats)) {
        startupCheats.length = 0;
        startupCheats.push(...receivedFullConfig.startupCheats);
        log.debug("Updated server-side startupCheats");
    }

    if (receivedFullConfig.injectorConfig) {
        deepMerge(injectorConfig, receivedFullConfig.injectorConfig);
        log.debug("Updated server-side injectorConfig");
    }

    // Keep the submitted cheat values separate from shared live state during synchronization.
    const gameCheatConfig = receivedFullConfig.cheatConfig
        ? reviveRegExps(parseConfigFromJson(receivedFullConfig.cheatConfig))
        : cheatConfig;
    // A refused save's value is older than the one sent now: a read of the game no longer puts it back.
    if (receivedFullConfig.cheatConfig) dropHeld(refusedByGame, gameCheatConfig, sentAny);
    return applyToGame(gameBridge, gameCheatConfig);
}

/** Merge cheat settings into the running game's config. */
async function applyToGame(gameBridge, gameCheatConfig) {
    if (!(await gameBridge.isAttached())) {
        log.error("Cheat context not found in iframe. Cannot update config in game");
        return { gameApplied: false, contextLost: true };
    }

    const updateResult = await gameBridge.updateConfig(gameCheatConfig);
    if (updateResult.error) {
        log.error("Error updating config in game:", updateResult.error.text);
        return { gameApplied: false, details: `Failed to apply in game: ${updateResult.error.text}` };
    }

    const details = updateResult.value;
    log.debug(`In-game config update result: ${details}`);
    return { gameApplied: !details.startsWith("Error:"), details };
}

/**
 * Remove objects that are empty, in place. The game leaves out what has no JSON form, so an object can come
 * back empty (multiplestacks without its Map). Taken, it would be injected on the next reload, and the
 * cheat would find an empty object instead of creating its Map.
 */
const dropEmptyObjects = (value) => {
    for (const key of Object.keys(value)) {
        const item = value[key];
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        dropEmptyObjects(item);
        if (!Object.keys(item).length) delete value[key];
    }
    return value;
};

/**
 * Take the settings the game changed itself (nomore lists, `<cheat> <value>`) into the injector's config,
 * so the WebUI shows them, a save keeps them and a game reload gets them. Does nothing while the game
 * isn't reachable. It waits its turn with the saves: read while a save updates the game, it would merge the
 * game's old value over the one just saved.
 * @param {Object} gameBridge - The game bridge
 * @param {Object} cheatConfig - The injector's live cheat config, merged into in place
 * @returns {Promise<boolean>} Whether the game's config was read
 */
function pullGameConfig(gameBridge, cheatConfig) {
    const pull = () => readGameConfig(gameBridge, cheatConfig);
    return (saving = saving.then(pull, pull));
}

// What saves wrote that the running game refused to take: the game still holds its old values, which a read of the
// game would merge back over the saved ones. A value leaves once a later save or session update sends that setting
// (the newer value is the one to keep), or once the game holds the same value (injected again).
const refusedByGame = {};
// As JSON, but a RegExp by its text (JSON alone makes every pattern {}); a function, which the game never reports, is null.
const asJson = (value) =>
    JSON.parse(JSON.stringify(value ?? null, (_, v) => (v instanceof RegExp ? String(v) : v)) ?? "null");
const sentAny = (_, sent) => sent !== undefined;
const sameJson = (value, other) => isDeepStrictEqual(asJson(value), asJson(other));
// Drops from `values` each setting `same(value, held's value)` says `held` holds; returns whether any is left.
const dropHeld = (values, held, same = sameJson) => {
    for (const key of Object.keys(values)) {
        const value = values[key];
        const nested = value && typeof value === "object" && !Array.isArray(value) && !(value instanceof RegExp);
        if (nested ? !dropHeld(value, held?.[key], same) : same(value, held?.[key])) delete values[key];
    }
    return Object.keys(values).length > 0;
};

let followerUnsaved = false; // a follower pick a read of the game took, whose file write failed

async function readGameConfig(gameBridge, cheatConfig) {
    try {
        const result = await gameBridge.callHelper("readCheatConfig");
        if (result.error || typeof result.value !== "string") return false;
        const fromGame = reviveRegExps(dropEmptyObjects(JSON.parse(result.value)));
        const follower = cheatConfig.w1.companion.current;
        deepMerge(cheatConfig, fromGame);
        if (dropHeld(refusedByGame, fromGame)) deepMerge(cheatConfig, deepClone(refusedByGame));
        // A follower pick in the game's pet menu empties the injector's pick there (hooks/firebase.js). Saved now, as a
        // restart before the next save would bring the older pick back (#407). It already holds this turn of `saving`.
        // A write that failed is tried again on the next read; tracked, so the game closing waits for it (shutdown.js).
        if ((cheatConfig.w1.companion.current !== follower || followerUnsaved) && !customConfigBroken)
            followerUnsaved = await track(writeConfiguration({})).then(
                () => false,
                (error) => {
                    log.error(`Couldn't save the follower picked in the game: ${error.message}`);
                    return true;
                }
            );
        return true;
    } catch (error) {
        log.debug(`Could not read the game's config: ${error.message}`);
        return false;
    }
}

/**
 * Persist UI overrides, then update the loaded configuration only after the write succeeds.
 * What it's sent is merged into the current settings, so a partial save keeps the rest.
 * Saves run one at a time: they share one temporary file, and two at once could leave a config.custom.js
 * that doesn't load.
 * Given the game bridge, the saved cheat settings go to the game too; left with its old ones, the next
 * pullGameConfig would bring them back and the save after it would write them to the file.
 * Each save leaves a copy of the file in config-copies/ (configCopies.js), labelled `copyLabel` when an undo makes it.
 * `receivedFullConfig` can be a function that answers the save in this save's turn (null for none, which saves
 * nothing and answers null), so what it checks can't change before it is written.
 * @returns {Promise<{ brokenFileKeptAs?: string, game?: Object, copy: string|null }>} Where a config.custom.js that
 *   failed to load was kept, how the game took the settings (as updateSessionConfiguration answers), and the id of
 *   the copy this save left (null when it couldn't be kept)
 */
function saveConfiguration(receivedFullConfig, gameBridge, copyLabel = null) {
    const save = async () => {
        const received = typeof receivedFullConfig === "function" ? await receivedFullConfig() : receivedFullConfig;
        return received === null ? null : writeConfiguration(received, gameBridge, copyLabel);
    };
    // Tracked: a save still succeeds when the game is gone, so the game closing waits for it (shutdown.js).
    return track((saving = saving.then(save, save)));
}
let saving = Promise.resolve();

// The last failure to keep a copy of the file, for History › Config history; cleared by the next copy kept.
let copyWarning = null;

async function writeConfiguration(receivedFullConfig, gameBridge, copyLabel = null) {
    const cheatConfig = getCheatConfig();
    const startupCheats = getStartupCheats();
    const injectorConfig = getInjectorConfig();
    const defaultConfig = getDefaultConfig();

    const uiStartupCheats = receivedFullConfig.startupCheats || startupCheats;
    const uiInjectorConfig = receivedFullConfig.injectorConfig || injectorConfig;

    // Only settings the injector has are taken, and any key of a map a page fills (a setting whose default is {}).
    const parsedUiCheatConfig =
        filterByTemplate(
            reviveRegExps(parseConfigFromJson(receivedFullConfig.cheatConfig || {})),
            cheatConfig,
            defaultConfig?.cheatConfig
        ) || {};
    const mergedCheatConfig = deepMerge(deepClone(cheatConfig), parsedUiCheatConfig);

    // Keep loaded custom-only fields when a UI save omits them.
    const injectorTemplate = { ...defaultConfig?.injectorConfig, gameExePath: "", devtoolsBrowserPath: "" };
    const filteredInjectorConfig = deepMerge(
        deepClone(injectorConfig),
        filterByTemplate(uiInjectorConfig, injectorTemplate) || {}
    );

    const persistedCheatConfig = deepClone(mergedCheatConfig);
    omitStartupFilters(persistedCheatConfig, uiStartupCheats);
    const cheatConfigDiff = getDeepDiff(persistedCheatConfig, defaultConfig?.cheatConfig) || {};
    const injectorConfigDiff = getDeepDiff(filteredInjectorConfig, defaultConfig?.injectorConfig) || {};
    const startupCheatsDiff =
        JSON.stringify(uiStartupCheats) !== JSON.stringify(defaultConfig?.startupCheats) ? uiStartupCheats : [];

    const fileContentString = `
/****************************************************************************************************
 * This file is generated by the Idleon Cheat Injector UI.
${WRITTEN_BY_3}
 * Only user overrides are saved here - defaults are inherited from config.js.
 * Manual edits might be overwritten when saving from the UI.
 ****************************************************************************************************/

exports.startupCheats = ${JSON.stringify(startupCheatsDiff, null, "\t")};

exports.cheatConfig = ${objToString(cheatConfigDiff)};

exports.injectorConfig = ${objToString(injectorConfigDiff)};
`;
    const savePath = getRuntimePath("config.custom.js");

    // The file as it was, for Config history to tell this save's change from ("" for none; not a file that didn't load).
    const previous = customConfigBroken
        ? undefined
        : await fs.readFile(savePath, "utf8").then(
              (text) => text.trim(),
              (error) => (error.code === "ENOENT" ? "" : undefined)
          );
    // Write a temporary file and rename it over the old one, so a crash can't leave a half-written file.
    const tempPath = `${savePath}.tmp`;
    await fs.writeFile(tempPath, fileContentString.trim());
    let brokenFileKeptAs;
    if (customConfigBroken && existsSync(savePath)) {
        brokenFileKeptAs = `config.custom.broken-${new Date().toISOString().replace(/[:.]/g, "-")}.js`;
        await fs.copyFile(savePath, getRuntimePath(brokenFileKeptAs));
        log.warn(`config.custom.js couldn't be loaded, so it was kept as ${brokenFileKeptAs}`);
    }
    // Once: the file the player had before is kept, so going back to an older injector still has theirs.
    if (keepFileBefore && existsSync(savePath)) {
        const backupPath = getRuntimePath("config.custom.backup.js");
        // Never over a copy already there (another injector in this folder may have kept it first).
        await fs.copyFile(savePath, backupPath, constants.COPYFILE_EXCL).catch((error) => {
            if (error.code !== "EEXIST") throw error;
        });
        keepFileBefore = false;
        log.info(`Your config.custom.js from before is kept as ${backupPath}`);
    }
    await fs.rename(tempPath, savePath);
    customConfigBroken = false;
    followerUnsaved = false; // the file holds the live follower pick now
    savedCheatConfig = asJson(mergedCheatConfig);
    sentToSession.clear(); // the file holds them now, so a later change in the game alone isn't a page's unsaved edit
    log.info(`Configuration saved to ${savePath}`);
    // The save stands whatever happens to its copy; a copy that can't be kept is said on the History page.
    let copy = null;
    try {
        copy = await takeConfigCopy(
            getRuntimePath("config-copies"),
            fileContentString.trim(),
            Date.now(),
            copyLabel,
            previous
        );
        copyWarning = null;
    } catch (error) {
        copyWarning = `A copy of your settings couldn't be kept in ${getRuntimePath("config-copies")}: ${error.message}`;
        log.warn(copyWarning);
    }

    // Only a list the save sent replaces it: without one, uiStartupCheats is this same array, which clearing would empty.
    if (receivedFullConfig.startupCheats) {
        startupCheats.length = 0;
        startupCheats.push(...receivedFullConfig.startupCheats);
    }
    deepMerge(cheatConfig, parsedUiCheatConfig);
    // The file holds what this save sent, so an earlier refused save's value there is no longer the one to keep.
    dropHeld(refusedByGame, parsedUiCheatConfig, sentAny);
    if (filteredInjectorConfig) deepMerge(injectorConfig, filteredInjectorConfig);
    // The strip in the game's bar shows the pins too. A game that isn't there gets them when it's injected again.
    if (gameBridge && receivedFullConfig.injectorConfig?.pinnedCheats)
        await gameBridge.callHelper("setPinnedCheats", [injectorConfig.pinnedCheats]).catch(() => {});
    if (!gameBridge || !receivedFullConfig.cheatConfig) return { brokenFileKeptAs, copy };
    // The file is written, so a game that can't be reached doesn't fail the save. A closed or reloading game
    // throws instead of answering; like one that isn't attached, it gets the saved settings when injected again.
    const game = await applyToGame(gameBridge, parsedUiCheatConfig).catch((error) => {
        log.debug(`The game didn't take the saved settings: ${error.message}`);
        return { gameApplied: false, contextLost: true };
    });
    // What the game refused stays the saved value on the next read of the game. Not the lists the pages send to the
    // game first (automation.js: every automation list, and Ballot & Meritocracy's wide.votebonus; #408, #457): those
    // pages take a read of the game as what it runs and handle a refused edit themselves, and a pick the game took
    // first, refused when this save sent it again, would read back over the game's list.
    if (!game.gameApplied && !game.contextLost) {
        const held = deepClone(parsedUiCheatConfig);
        delete held.automation;
        if (held.wide) delete held.wide.votebonus;
        if (held.wide && !Object.keys(held.wide).length) delete held.wide;
        deepMerge(refusedByGame, held);
    }
    return { brokenFileKeptAs, game, copy };
}

// Notes each setting in `values` (a session update's cheatConfig) as sent: a list or a single value, by its path.
const noteSent = (values, path = []) => {
    for (const [key, value] of Object.entries(values)) {
        const nested = value && typeof value === "object" && !Array.isArray(value) && !(value instanceof RegExp);
        if (nested) noteSent(value, [...path, key]);
        else sentToSession.set([...path, key].join("."), [...path, key]);
    }
};

/**
 * The settings the pages save whose value in the session (which follows the game) the config file doesn't hold: a
 * change the game took while the file save after it failed. Those are every automation setting and every setting a
 * session update sent (Ballot & Meritocracy's `wide.votebonus`). Any save that works writes them all.
 * @param {Object} cheatConfig - The injector's live cheat config
 * @returns {string[]} Their paths, like "automation.shops"
 */
function unsavedSettings(cheatConfig) {
    if (!savedCheatConfig) return []; // no file loaded (the fake game's server)
    const paths = new Map(
        Object.keys(cheatConfig.automation ?? {}).map((key) => [`automation.${key}`, ["automation", key]])
    );
    for (const [name, path] of sentToSession) paths.set(name, path);
    return [...paths]
        .filter(
            ([, path]) =>
                !isDeepStrictEqual(asJson(valueAt(cheatConfig, path)), valueAt(savedCheatConfig, path) ?? null)
        )
        .map(([name]) => name);
}

/** What saves wrote that the running game refused, which the injector holds for it (see refusedByGame). */
const heldForGame = () => refusedByGame;

/**
 * Get the injector configuration
 * @returns {Object} The injector configuration object
 */
function getInjectorConfig() {
    if (!injectorConfig) {
        throw new Error("Configuration not loaded. Call loadConfiguration() first");
    }
    return injectorConfig;
}

/**
 * Get the startup cheats array
 * @returns {Array} The startup cheats array
 */
function getStartupCheats() {
    if (!startupCheats) {
        throw new Error("Configuration not loaded. Call loadConfiguration() first");
    }
    return startupCheats;
}

/**
 * Get the cheat configuration object
 * @returns {Object} The cheat configuration object
 */
function getCheatConfig() {
    if (!cheatConfig) {
        throw new Error("Configuration not loaded. Call loadConfiguration() first");
    }
    return cheatConfig;
}

/**
 * Get the default configuration object (as defined in config.js)
 * @returns {Object} The default configuration object
 */
function getDefaultConfig() {
    if (!defaultConfig) {
        throw new Error("Configuration not loaded. Call loadConfiguration() first");
    }
    return defaultConfig;
}

/**
 * Get the Chrome DevTools Protocol port
 * @returns {number} The CDP port number
 */
function getCdpPort() {
    return CDP_PORT;
}

/**
 * Get the web server port
 * @returns {number} The web server port number
 */
function getWebPort() {
    if (injectorConfig && injectorConfig.webPort) {
        return injectorConfig.webPort;
    }
    log.debug("Using fallback port: " + WEB_PORT);
    return WEB_PORT;
}

/**
 * Check if running on Linux platform
 * @returns {boolean} True if running on Linux
 */
function isLinux() {
    return os.platform() === "linux";
}

/**
 * Get the Linux timeout value from configuration
 * @returns {number} The Linux timeout in milliseconds
 */
function getLinuxTimeout() {
    if (!injectorConfig) {
        throw new Error("Configuration not loaded. Call loadConfiguration() first");
    }
    return injectorConfig.onLinuxTimeout;
}

module.exports = {
    loadConfiguration,
    updateSessionConfiguration,
    pullGameConfig,
    saveConfiguration,
    unsavedSettings,
    heldForGame,
    getInjectorConfig,
    getStartupCheats,
    getCheatConfig,
    getDefaultConfig,
    getCdpPort,
    getWebPort,
    isLinux,
    getLinuxTimeout,
    expandRemovedGroups,
    startupMigrationDone: () => startupMigration,
    readSettingsFile,
    configCopyWarning: () => copyWarning,
};
