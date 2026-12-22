// Cheat settings that were renamed, removed or turned into switches: a config.custom.js from before still loads, keeps
// what worked and loses only what broke the game.
import assert from "node:assert/strict";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { captureLogger, loadCommonJs, useInstallDir } from "./known-bugs/index.mjs";

const realConfig = fileURLToPath(new URL("../config.js", import.meta.url));

/** The config a start gives a player whose config.custom.js holds these cheat settings. */
function load(t, cheatConfig) {
    const dir = useInstallDir(t, { custom: `exports.cheatConfig = ${cheatConfig};` });
    copyFileSync(realConfig, join(dir, "config.js"));
    const logger = captureLogger();
    const manager = loadCommonJs("src/modules/config/configManager.js", { "../utils/logger": logger });
    manager.loadConfiguration();
    return { dir, manager, logger, config: manager.getCheatConfig(), defaults: manager.getDefaultConfig().cheatConfig };
}

test("a renamed setting takes the value saved under its old name", (t) => {
    const { config } = load(
        t,
        "{ w2: { alchemy: { sigilspeed: (t) => t * 3 } }, w4: { chipbonuses: { weappow: (t) => 40 } } }"
    );
    assert.equal(config.w4.chipbonuses.weppow(0), 40);
    assert.equal(config.w2.sigilspeed(2), 6);
    assert.ok(!("weappow" in config.w4.chipbonuses) && !("sigilspeed" in config.w2.alchemy));
});

test("a value already saved under the new name wins over the old one", (t) => {
    const { config } = load(t, "{ w4: { chipbonuses: { weappow: (t) => 40, weppow: (t) => 50 } } }");
    assert.equal(config.w4.chipbonuses.weppow(0), 50);
});

test("settings that are gone load without an error, and nothing of them is left", (t) => {
    const { config, logger, defaults } = load(
        t,
        `{
            w1: { owl: { OwlFeatherShinyGe: (t) => 1e6, OwlCost: (t) => t / 9 } },
            w3: { collider: { AtomsUnlocked: (t) => 10 } },
            w5: { sailing: { BoatUpgCostType: (t) => t * 2 } },
            w6: {
                farming: { MarketCostType: (t) => t * 2, StickersPerRow: (t) => t * 2 },
                arcane: { Arcane_HP: (t) => t * 9, ArcaneMultishotPCT: (t) => t * 9 },
            },
            w7: { gallery: { InitializeTrophyBonuses: (t) => t * 2, InitializeNametagBonuses: (t) => t * 2 } },
        }`
    );
    assert.equal(config.w1.owl.OwlCost(9), 1, "the settings beside them stay");
    for (const group of ["w1.owl", "w3.collider", "w5.sailing", "w6.farming", "w6.arcane", "w7.gallery"]) {
        const at = (tree) => Object.keys(group.split(".").reduce((node, key) => node[key], tree));
        assert.deepEqual(at(config), at(defaults), group);
    }
    assert.ok(!logger.lines.some((line) => line.startsWith("error")), "no error");
});

test("a switch saved as a multiplier goes back to the game's own answer; one that said yes stays on", (t) => {
    const { config } = load(
        t,
        "{ w5: { divinity: { Bonus_MAJOR: (t) => t * 2 } }, w6: { farming: { OGunlocked: (t) => 1, AttemptMegacropGrowth: (t) => t * 5 } } }"
    );
    assert.equal(config.w5.divinity.Bonus_MAJOR(1), 1);
    assert.equal(config.w5.divinity.Bonus_MAJOR(0), 0);
    assert.equal(config.w6.farming.AttemptMegacropGrowth(1), 1);
    assert.equal(config.w6.farming.OGunlocked(0), 1);
});

test("a hand-written yes-or-no formula stays as it is", (t) => {
    const { config } = load(
        t,
        `{ w5: { divinity: { Bonus_MAJOR: (t, args) => ({ Bonus_MAJOR: 1 })[args[0]] } },
           w6: { farming: { AttemptMegacropGrowth: () => (Math.random() < 0.5 ? 1 : 0), OGunlocked: (t, args) => args[9].x } } }`
    );
    assert.equal(config.w5.divinity.Bonus_MAJOR(0, ["Bonus_MAJOR", 0, 2]), 1);
    assert.match(String(config.w6.farming.AttemptMegacropGrowth), /random/);
    assert.match(String(config.w6.farming.OGunlocked), /args\[9\]/, "one that needs the game's arguments isn't judged");
});

test("a config without these settings, or with an odd value where a group should be, loads", (t) => {
    const { config } = load(t, "{ w2: { alchemy: 5 }, w4: { chipbonuses: { dmg: (t) => 7 } } }");
    assert.equal(config.w4.chipbonuses.dmg(0), 7);
    assert.equal(config.w2.sigilspeed(1), 10);
});

test("the next save writes the new names only", async (t) => {
    const { dir, manager } = load(
        t,
        "{ w4: { chipbonuses: { weappow: (t) => 40 } }, w7: { gallery: { InitializeTrophyBonuses: (t) => t * 2 } } }"
    );
    await manager.saveConfiguration({});
    const text = readFileSync(join(dir, "config.custom.js"), "utf8");
    assert.match(text, /weppow: \(t\) => 40/);
    assert.doesNotMatch(text, /weappow|InitializeTrophyBonuses/);
});
