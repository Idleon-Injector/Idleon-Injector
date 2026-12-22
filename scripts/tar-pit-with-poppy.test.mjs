/**
 * The Tar Pit was an automation of its own in 3.0 ("automation tarpit"); "automation poppy" buys its upgrades now. A
 * config.custom.js from then is moved over once: nothing may be bought that wasn't before, and nobody loses a stop-at,
 * a "Save for it", a saving % or a pin.
 */
import assert from "node:assert/strict";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { captureLogger, loadCommonJs, requireFresh, useInstallDir } from "./known-bugs/index.mjs";

const realConfig = fileURLToPath(new URL("../config.js", import.meta.url));
const POPPY = "automation poppy";
const TAR_PIT = "automation tarpit";

const FISH = [
    { id: "0", on: true, stopAt: 40 },
    { id: "6", on: true, save: true },
    { id: "3", on: false, stopAt: 9 },
];
const TAR = [
    { id: "1", on: true, stopAt: 12, save: true },
    { id: "2", on: false, stopAt: 5 },
];
const off = (list) => list.map((item) => ({ ...item, on: false }));

const fileOf = ({ startup, automation, pins }) =>
    [
        startup && `exports.startupCheats = ${JSON.stringify(startup)};`,
        automation && `exports.cheatConfig = { automation: ${JSON.stringify(automation)} };`,
        pins && `exports.injectorConfig = { pinnedCheats: ${JSON.stringify(pins)} };`,
    ]
        .filter(Boolean)
        .join("\n");

/** Starts the injector in `dir`, as a player's next start does. */
function start(dir) {
    // Loading writes into what these files gave, so a restart in this process reads both again.
    for (const file of ["config.js", "config.custom.js"]) requireFresh(join(dir, file));
    const logger = captureLogger();
    const manager = loadCommonJs("src/modules/config/configManager.js", { "../utils/logger": logger });
    manager.loadConfiguration();
    assert.ok(!logger.lines.some((line) => /^(error|warn)/.test(line)), logger.lines.join("\n"));
    const { automation } = manager.getCheatConfig();
    return {
        manager,
        startup: manager.getStartupCheats(),
        fish: automation.poppy,
        tar: automation.poppyTarpit,
        automation,
        pins: manager.getInjectorConfig().pinnedCheats,
    };
}
function install(t, settings) {
    const dir = useInstallDir(t, { custom: typeof settings === "string" ? settings : fileOf(settings) });
    copyFileSync(realConfig, join(dir, "config.js"));
    return dir;
}
const save = ({ manager }, changes = {}) => manager.saveConfiguration(changes);

// What ran at start, and what is switched on then.
const CASES = [
    { name: "both on: nothing changes", startup: [POPPY, TAR_PIT], fish: FISH, tar: TAR, runs: true },
    { name: "both on, the Tar Pit first", startup: [TAR_PIT, POPPY], fish: FISH, tar: TAR, runs: true },
    { name: "both off: nothing changes", startup: [], fish: FISH, tar: TAR, runs: false },
    { name: "Poppy on, the Tar Pit off", startup: [POPPY], fish: FISH, tar: off(TAR), runs: true },
    { name: "the Tar Pit on, Poppy off", startup: [TAR_PIT], fish: off(FISH), tar: TAR, runs: true },
];

for (const { name, startup, fish, tar, runs } of CASES) {
    test(`a 3.0 config with ${name}`, async (t) => {
        const dir = install(t, {
            startup: ["wide autoloot", ...startup, "automation shops"],
            automation: { poppy: FISH, tarpit: TAR, poppySaving: 20, tarpitSaving: 35 },
        });
        const check = (read) => {
            const expected = ["wide autoloot", ...(runs ? [POPPY] : []), "automation shops"];
            assert.deepEqual(read.startup, expected, "Poppy starts once, in the same place");
            assert.deepEqual(read.fish, fish);
            assert.deepEqual(read.tar, tar);
            assert.equal(read.automation.poppySaving, 20);
            assert.equal(read.automation.poppyTarpitSaving, 35);
            assert.ok(!("tarpit" in read.automation) && !("tarpitSaving" in read.automation), "no old name is left");
        };
        const first = start(dir);
        check(first);
        check(start(dir)); // not saved: the same file reads the same again

        await save(first);
        assert.doesNotMatch(
            readFileSync(join(dir, "config.custom.js"), "utf8"),
            /"?tarpit(Saving)?"?:|automation tarpit/
        );
        check(start(dir));
    });
}

test("a config that was moved is never moved again: what the player switches on afterwards stays on", async (t) => {
    const dir = install(t, { startup: [POPPY], automation: { poppy: FISH, tarpit: TAR } });
    const first = start(dir);
    assert.deepEqual(first.tar, off(TAR));
    await save(first, { cheatConfig: { automation: { poppyTarpit: TAR } } }); // the player switches one on again
    const next = start(dir);
    assert.deepEqual(next.tar, TAR);
    assert.deepEqual(next.fish, FISH);
    await save(next);
    assert.deepEqual(start(dir).tar, TAR);
});

test("the old command typed into a moved config's start list is Poppy: her picks stay", async (t) => {
    const dir = install(t, { startup: [POPPY], automation: { poppy: FISH, poppyTarpit: TAR } });
    await save(start(dir), { startupCheats: [TAR_PIT] }); // Raw settings saves the list as typed
    const next = start(dir);
    assert.deepEqual([next.startup, next.fish, next.tar], [[POPPY], FISH, TAR]);
    await save(next);
    assert.deepEqual(start(dir).fish, FISH);
});

test("a moved config that only has a saving % for the Tar Pit counts as moved too", (t) => {
    const { startup, fish } = start(
        install(t, { startup: [TAR_PIT], automation: { poppy: FISH, poppyTarpitSaving: 35 } })
    );
    assert.deepEqual([startup, fish], [[POPPY], FISH]);
});

test("back on 3.0 with only the Tar Pit at start: Poppy's upgrades are switched off, as in any 3.0 config", (t) => {
    const dir = install(t, { startup: [TAR_PIT], automation: { poppy: FISH, poppyTarpit: TAR, tarpitSaving: 35 } });
    assert.deepEqual(start(dir).fish, off(FISH));
});

test("a new player's picks stay, with no old config to move", async (t) => {
    const dir = install(t, "");
    const first = start(dir);
    assert.deepEqual([first.startup, first.fish, first.tar], [[], [], []]);
    await save(first, { startupCheats: [POPPY], cheatConfig: { automation: { poppyTarpit: TAR } } });
    const next = start(dir);
    assert.deepEqual([next.startup, next.fish, next.tar], [[POPPY], [], TAR]);
});

test("only settings, no startup cheat: they stay as they are", (t) => {
    const { startup, fish, tar } = start(install(t, { automation: { poppy: FISH, tarpit: TAR } }));
    assert.deepEqual([startup, fish, tar], [[], FISH, TAR]);
});

test("only a startup cheat, no settings: Poppy starts, with nothing switched on", (t) => {
    const { startup, fish, tar } = start(install(t, { startup: [TAR_PIT] }));
    assert.deepEqual([startup, fish, tar], [[POPPY], [], []]);
});

test("picks for one of the two only, whichever ran", (t) => {
    const tarOnly = start(install(t, { startup: [POPPY], automation: { tarpit: TAR } }));
    assert.deepEqual([tarOnly.startup, tarOnly.fish, tarOnly.tar], [[POPPY], [], off(TAR)]);
});

test("an older draft's lists ({ saving, target, items }, a priority) are moved over too", (t) => {
    const { fish, tar, automation } = start(
        install(t, {
            startup: [TAR_PIT],
            automation: {
                poppy: { saving: 15, items: [{ id: "0", on: true, stopAt: 7, priority: 1 }] },
                tarpit: { saving: 30, items: [{ id: "1", on: true, priority: 2 }] },
            },
        })
    );
    assert.deepEqual(fish, [{ id: "0", on: false, stopAt: 7, save: true }]);
    assert.deepEqual(tar, [{ id: "1", on: true, save: true }]);
    assert.deepEqual([automation.poppySaving, automation.poppyTarpitSaving], [15, 30]);
});

test("a config from before the automations loads as it is", (t) => {
    const { startup, fish, tar } = start(install(t, { startup: ["wide autoloot"] }));
    assert.deepEqual([startup, fish, tar], [["wide autoloot"], [], []]);
});

test("back on 3.0 for a while: what it wrote is moved over again, over the older list", (t) => {
    // 3.0 keeps the setting it doesn't know and writes its own beside it.
    const { startup, tar } = start(
        install(t, { startup: [POPPY, TAR_PIT], automation: { poppyTarpit: off(TAR), tarpit: TAR } })
    );
    assert.deepEqual([startup, tar], [[POPPY], TAR]);
});

test("a hand-edited file with something else in the lists still loads", (t) => {
    const { startup, fish, tar } = start(
        install(t, {
            startup: [7, null, TAR_PIT],
            automation: { poppy: [null, 3, { id: "0", on: true }], tarpit: null },
        })
    );
    assert.deepEqual(startup, [7, null, POPPY]);
    assert.deepEqual(fish, [null, 3, { id: "0", on: false }]);
    assert.equal(tar, null);
});

test("a start command the game refuses doesn't count as having run", (t) => {
    const { fish, tar } = start(
        install(t, { startup: [POPPY, `${TAR_PIT} `], automation: { poppy: FISH, tarpit: TAR } })
    );
    assert.deepEqual([fish, tar], [FISH, off(TAR)]);
});

test("a pinned Tar Pit is a pinned Poppy", (t) => {
    assert.deepEqual(start(install(t, { pins: ["drop", TAR_PIT] })).pins, ["drop", POPPY]);
});

test("with both pinned, Poppy is pinned once", (t) => {
    assert.deepEqual(start(install(t, { pins: [TAR_PIT, "drop", POPPY] })).pins, [POPPY, "drop"]);
});

test("a config copy from 3.0 reads moved over, so History shows no change the player didn't make", (t) => {
    const dir = install(t, "");
    const { manager } = start(dir);
    const read = (name, settings) => {
        writeFileSync(join(dir, name), fileOf(settings));
        return manager.readSettingsFile(join(dir, name), manager.getDefaultConfig());
    };
    const before = read("before.js", { startup: [POPPY], automation: { poppy: FISH, tarpit: TAR } });
    const after = read("after.js", { startup: [POPPY], automation: { poppy: FISH, poppyTarpit: off(TAR) } });
    assert.deepEqual(before, after);
});
