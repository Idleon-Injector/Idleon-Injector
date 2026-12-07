/**
 * #205: automation items had a priority (1 High, 2 Low, none Balanced); they now have one "Save for it" switch. A
 * config.custom.js written before keeps working: High and Low load as `save: true`, Balanced as off, and the next save
 * writes the new words.
 */
import assert from "node:assert/strict";
import fsModule, { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { captureLogger, loadCommonJs, requireFresh, useInstallDir } from "./known-bugs/index.mjs";

const OLD_FILE = `exports.cheatConfig = { automation: {
    orion: [
        { id: "8", on: true, priority: 1 },
        { id: "4", on: false, stopAt: 3, priority: 2 },
        { id: "0", on: true, priority: null },
        { id: "1", on: true },
    ],
    kitchens: [{ id: "2", on: true, stopAt: 40, priority: 2, save: false }],
    orionSaving: 25,
} };`;

const start = () => {
    const config = loadCommonJs("src/modules/config/configManager.js", { "../utils/logger": captureLogger() });
    config.loadConfiguration();
    return config;
};

test("High and Low load as Save for it, Balanced as off", (t) => {
    useInstallDir(t, { cheatConfig: { automation: { orion: [], kitchens: [], orionSaving: 10 } }, custom: OLD_FILE });
    const { automation } = start().getCheatConfig();
    assert.deepEqual(automation.orion, [
        { id: "8", on: true, save: true },
        { id: "4", on: false, stopAt: 3, save: true },
        { id: "0", on: true },
        { id: "1", on: true },
    ]);
    // A save switch already there wins over the old priority.
    assert.deepEqual(automation.kitchens, [{ id: "2", on: true, stopAt: 40, save: false }]);
    assert.equal(automation.orionSaving, 25, "settings beside the lists stay");
});

test("the next save writes the new words to the file", async (t) => {
    const dir = useInstallDir(t, {
        cheatConfig: { automation: { orion: [], kitchens: [], orionSaving: 10 } },
        custom: OLD_FILE,
    });
    const config = start();
    await config.saveConfiguration({
        startupCheats: config.getStartupCheats(),
        cheatConfig: config.getCheatConfig(),
        injectorConfig: config.getInjectorConfig(),
    });
    const file = join(dir, "config.custom.js");
    assert.doesNotMatch(readFileSync(file, "utf8"), /priority/);
    assert.deepEqual(requireFresh(file).cheatConfig.automation.orion[1], { id: "4", on: false, stopAt: 3, save: true });
});

// The draft builds before #104 kept each list as { saving, target, items }. A file one of them saved loads as the list,
// with its saving % as `<key>Saving` (`kitchenSaving` for kitchens) and the bubbles target as `bubblesTarget`.
const DRAFT_FILE = `exports.cheatConfig = { automation: {
    shops: [{ id: "0:CraftMat3", on: true }],
    orion: { saving: 5, items: [{ id: 8, on: true, priority: 1 }, { id: 0, on: true }] },
    poppy: { items: [{ id: 6, on: false, stopAt: 1 }] },
    kitchens: { saving: [20, 30], items: [{ id: 1, on: true }] },
    bubbles: { target: 75, items: [{ id: "0:1", on: true }] },
} };`;
const DRAFT_DEFAULTS = {
    cheatConfig: {
        automation: {
            shops: [],
            orion: [{ id: "8", on: false, save: true }],
            orionSaving: 10,
            poppy: [],
            poppySaving: 10,
            kitchens: [],
            kitchenSaving: [10, 10],
            bubbles: [],
            bubblesTarget: 90,
        },
    },
};

test("lists a draft build saved as { saving, items } load as lists", (t) => {
    useInstallDir(t, { ...DRAFT_DEFAULTS, custom: DRAFT_FILE });
    const { automation } = start().getCheatConfig();
    assert.deepEqual(automation.shops, [{ id: "0:CraftMat3", on: true }]);
    assert.deepEqual(automation.orion, [
        { id: 8, on: true, save: true },
        { id: 0, on: true },
    ]);
    assert.equal(automation.orionSaving, 5);
    assert.deepEqual(automation.poppy, [{ id: 6, on: false, stopAt: 1 }]);
    assert.equal(automation.poppySaving, 10, "no saving in the file keeps the default");
    assert.deepEqual(automation.kitchens, [{ id: 1, on: true }]);
    assert.deepEqual(automation.kitchenSaving, [20, 30]);
    assert.deepEqual(automation.bubbles, [{ id: "0:1", on: true }]);
    assert.equal(automation.bubblesTarget, 75);
});

test("the next save writes a draft build's lists in the new shape", async (t) => {
    const dir = useInstallDir(t, { ...DRAFT_DEFAULTS, custom: DRAFT_FILE });
    const config = start();
    await config.saveConfiguration({
        startupCheats: config.getStartupCheats(),
        cheatConfig: config.getCheatConfig(),
        injectorConfig: config.getInjectorConfig(),
    });
    const file = join(dir, "config.custom.js");
    assert.doesNotMatch(readFileSync(file, "utf8"), /items|saving:|target:/);
    const { automation } = requireFresh(file).cheatConfig;
    assert.deepEqual(automation.orion[0], { id: 8, on: true, save: true });
    assert.equal(automation.orionSaving, 5);
    assert.equal(automation.bubblesTarget, 75);
});

// #92: a change the game took while the file save after it failed is said again after a reload. The config read says
// which automation settings the game holds but config.custom.js doesn't, until a save that works writes them.
test("the config read says which automation settings the file lacks, until a save writes them", async (t) => {
    const dir = useInstallDir(t, {
        cheatConfig: { automation: { shops: [], orionSaving: 10 } },
        custom: `exports.cheatConfig = { automation: { shops: [{ id: "0:A", on: true }] } };`,
    });
    let diskFull = false;
    const fs = {
        ...fsModule,
        promises: {
            ...fsModule.promises,
            rename: (...args) =>
                diskFull ? Promise.reject(new Error("EPERM: read-only")) : fsModule.promises.rename(...args),
        },
    };
    const config = loadCommonJs("src/modules/config/configManager.js", { "../utils/logger": captureLogger(), fs });
    config.loadConfiguration();
    const live = {
        cheatConfig: config.getCheatConfig(),
        startupCheats: config.getStartupCheats(),
        injectorConfig: config.getInjectorConfig(),
    };
    const unsaved = () => config.unsavedSettings(live.cheatConfig);
    assert.deepEqual(unsaved(), [], "what the file loaded is saved");

    const shops = [{ id: "0:A", on: true, stopAt: 5 }];
    await config.updateSessionConfiguration({ cheatConfig: { automation: { shops } } }, live, {
        isAttached: async () => false,
    });
    assert.deepEqual(unsaved(), ["automation.shops"], "the game has it, the file doesn't");

    diskFull = true;
    await assert.rejects(config.saveConfiguration({ cheatConfig: { automation: { orionSaving: 20 } } }));
    assert.deepEqual(unsaved(), ["automation.shops"], "a failed save changes nothing");

    diskFull = false;
    await config.saveConfiguration({ cheatConfig: { automation: { orionSaving: 20 } } });
    assert.deepEqual(unsaved(), [], "any save that works writes it");
    assert.deepEqual(requireFresh(join(dir, "config.custom.js")).cheatConfig.automation.shops, shops);
});

test("a file the injector updated as it loaded (old words) isn't said as lacking anything", (t) => {
    useInstallDir(t, { cheatConfig: { automation: { orion: [], kitchens: [], orionSaving: 10 } }, custom: OLD_FILE });
    const config = start();
    assert.deepEqual(config.unsavedSettings(config.getCheatConfig()), []);
});

// #421: Ballot & Meritocracy saves its picks to wide.votebonus, outside automation. The game took a change whose file
// save then failed, and the next config read still said the file held everything.
test("a pick saved outside automation is said as unsaved too, until a save writes it", async (t) => {
    const dir = useInstallDir(t, {
        cheatConfig: { automation: { shops: [] }, wide: { votebonus: [{ id: "all", on: true }], gems: true } },
    });
    let diskFull = false;
    const fs = {
        ...fsModule,
        promises: {
            ...fsModule.promises,
            rename: (...args) =>
                diskFull ? Promise.reject(new Error("EPERM: read-only")) : fsModule.promises.rename(...args),
        },
    };
    const config = loadCommonJs("src/modules/config/configManager.js", { "../utils/logger": captureLogger(), fs });
    config.loadConfiguration();
    const live = {
        cheatConfig: config.getCheatConfig(),
        startupCheats: config.getStartupCheats(),
        injectorConfig: config.getInjectorConfig(),
    };
    const unsaved = () => config.unsavedSettings(live.cheatConfig);
    const game = { isAttached: async () => true, updateConfig: async () => ({ value: "ok" }) };

    // The page's step: the game takes the picks, then the file save fails.
    const votebonus = [{ id: "ballot4", on: true }];
    await config.updateSessionConfiguration({ cheatConfig: { wide: { votebonus } } }, live, game);
    diskFull = true;
    await assert.rejects(config.saveConfiguration({ cheatConfig: { wide: { votebonus } } }));
    assert.deepEqual(unsaved(), ["wide.votebonus"], "the game has it, the file doesn't");

    // A setting the game changed itself (its console) isn't one a page saves: the line doesn't name it.
    live.cheatConfig.wide.gems = false;
    assert.deepEqual(unsaved(), ["wide.votebonus"]);

    diskFull = false;
    await config.saveConfiguration({ cheatConfig: { automation: { shops: [] } } });
    assert.deepEqual(unsaved(), [], "any save that works writes it");
    assert.deepEqual(requireFresh(join(dir, "config.custom.js")).cheatConfig.wide.votebonus, votebonus);
});

// #454 review: a sent function or pattern doesn't break the line, and a page's edit a save wrote is no longer pending.
test("sent functions and patterns are compared safely, and a saved edit stops being pending", async (t) => {
    useInstallDir(t, {
        cheatConfig: { wide: { votebonus: [], gems: true }, godlike: { respawn: () => 1 }, nomore: { items: [] } },
    });
    let diskFull = false;
    const fs = {
        ...fsModule,
        promises: {
            ...fsModule.promises,
            rename: (...args) =>
                diskFull ? Promise.reject(new Error("EPERM: read-only")) : fsModule.promises.rename(...args),
        },
    };
    const config = loadCommonJs("src/modules/config/configManager.js", { "../utils/logger": captureLogger(), fs });
    config.loadConfiguration();
    const live = {
        cheatConfig: config.getCheatConfig(),
        startupCheats: config.getStartupCheats(),
        injectorConfig: config.getInjectorConfig(),
    };
    const unsaved = () => config.unsavedSettings(live.cheatConfig);
    const game = { isAttached: async () => false };

    await config.updateSessionConfiguration({ cheatConfig: { godlike: { respawn: "(t) => 2" } } }, live, game);
    assert.doesNotThrow(unsaved, "a function setting doesn't break the config read");

    await config.updateSessionConfiguration({ cheatConfig: { nomore: { items: ["/foo/"] } } }, live, game);
    diskFull = true;
    await assert.rejects(config.saveConfiguration({ cheatConfig: { wide: { gems: true } } }));
    assert.ok(unsaved().includes("nomore.items"), "a changed pattern the file lacks is named");

    await config.updateSessionConfiguration(
        { cheatConfig: { wide: { votebonus: [{ id: "all", on: true }] } } },
        live,
        game
    );
    diskFull = false;
    await config.saveConfiguration({ cheatConfig: { wide: { gems: true } } });
    assert.deepEqual(unsaved(), []);
    live.cheatConfig.wide.votebonus = [{ id: "ballot2", on: true }]; // the game's console changed it, not a page
    assert.deepEqual(unsaved(), [], "after a save, a change in the game alone isn't a page's unsaved edit");
});
