/**
 * ActorEvents_189 hooks (its 1-second trap timer is in trapping.js)
 *
 * - AnvilProduceStats (anvil cost nullification, production speed; storagecap quick deposits)
 * - CauldronStats (alchemy cheats)
 * - chipBonuses (chip bonus modifications)
 * - MealBonus (meal bonus modifications)
 * - MenagerieStuff (Luminous Menagerie dispatch overrides)
 * - JellyOperation (Jelly Operator dispatch overrides)
 * - DropSomething (w6 bestdrops: best rolls on Wind Walker and Arcane Cultist drops)
 * - AFKgains (wide candy: a candy's gains on the map the player is on)
 */

import { cheatConfig, cheatState } from "../core/state.js";
import { events, gga } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";
import { configLookup } from "../utils/configLookup.js";
import { withStorageCapScope } from "../helpers/storageCap.js";
import { timeCandy } from "../helpers/timeCandy.js";
import { arcaneRoll, tempestRoll } from "../helpers/wardrobe/special.js";

// Anvil production stats (cost nullification, production speed)
defineHook({ id: "w1.anvil", target: () => events(189), method: "_customBlock_AnvilProduceStats" }, (base, key) => {
    if (cheatState.w1.anvil) {
        if (key === "Costs1" || key === "Costs2") return 0;
        if (key === "ProductionSpeed") return cheatConfig.w1.anvil.productionspeed(base);
    }
    return base;
});

// Around: the quick deposit runs as a storagecap deposit, which watches the chest writes the game makes while it runs.
// It wraps the anvil hook above.
defineHook(
    { id: "wide.storagecap", target: () => events(189), method: "_customBlock_AnvilProduceStats", around: true },
    (callOriginal, key) => {
        if (!cheatState.wide.storagecap || (key !== "QuickDespositALL" && key !== "QuickDespositALLautoALL")) {
            return callOriginal();
        }
        const sources =
            key === "QuickDespositALL"
                ? [gga.AnvilPA]
                : Object.values(gga.PlayerDATABASE.h).map((player) => player.h.AnvilPA);
        return withStorageCapScope(callOriginal, {
            giveAtoms: () => false,
            setQuantity(target, slot, value) {
                if (Number(value) !== 2e9 || Number(slot) !== Number(gga.DNSM.h.AnvilPAqd2)) return value;
                // The base clears each source row after its quantity write and experience award.
                const production = Number(gga.DNSM.h.AnvilPAqd3);
                const source = sources.find((rows) => rows[production] && Number(rows[production][0]) > 0);
                const incoming = Number(source[production][0]);
                return Number.isFinite(incoming) ? Number(target[slot]) + incoming : value;
            },
        });
    }
);

// Cauldron stats (alchemy cheats)
defineHook(
    { id: "w2.alchemy", target: () => events(189), method: "_customBlock_CauldronStats" },
    configLookup([{ state: "w2.alchemy" }])
);

// Chip bonuses
defineHook(
    { id: "w4.chipbonuses", target: () => events(189), method: "_customBlock_chipBonuses" },
    configLookup([{ state: "w4.chipbonuses" }])
);

// Meal bonuses
defineHook(
    { id: "w4.meals", target: () => events(189), method: "_customBlock_MealBonus" },
    configLookup([{ state: "w4.meals" }])
);

// Menagerie dispatch; identity defaults preserve every game result.
defineHook(
    { id: "w7.menagerie", target: () => events(189), method: "_customBlock_MenagerieStuff" },
    configLookup([{ state: "w7.menagerie" }])
);

// Jelly Operator dispatch; the original method must run before any configured override.
defineHook(
    { id: "w7.jelly", target: () => events(189), method: "_customBlock_JellyOperation" },
    configLookup([{ state: "w7.jelly" }])
);

// Around: wide candy has CurrentMap at 1 to get a candy past the map check, and AFKgains reads the map while it runs;
// the gains go back on the player's own map for this call only.
defineHook(
    { id: "wide.candy", target: () => events(189), method: "_customBlock_AFKgains", around: true },
    (callOriginal) => {
        if (timeCandy.realMap === null) return callOriginal();
        const forged = gga.CurrentMap;
        gga.CurrentMap = timeCandy.realMap;
        try {
            return callOriginal();
        } finally {
            gga.CurrentMap = forged;
        }
    }
);

// w6 bestdrops: a kill rolls the stats of a Tempest bow or ring, or an Arcane wand or ring, into DummyMap, then drops it.
// The best of each roll takes their place: what the game itself can roll with this drop quality, in this world.
// Around: the drop takes the stats from DummyMap while the game's method runs, so they must be there before.
defineHook(
    { id: "w6.bestdrops", target: () => events(189), method: "_customBlock_DropSomething", around: true },
    (callOriginal, item) => {
        const stats = gga.DummyMap?.h;
        // AwesomeStats marks stats a kill just rolled; an item from the bag has lost it.
        if (cheatState.w6.bestdrops && stats?.AwesomeStats === 1) {
            if (/^Equipment(Wands|Rings)Arc0$/.test(item)) {
                const quality = item === "EquipmentWandsArc0" ? "WepDropQuality" : "RingDropQuality";
                Object.assign(stats, arcaneRoll(item, Number(events(579)._customBlock_ArcaneType(quality, 0, 0))));
            } else if (/^Equipment(BowsTempest[0-4]|RingsTempest[0-8])$/.test(item)) {
                Object.assign(stats, tempestRoll(item, Math.floor(Number(gga.CurrentMap) / 50)));
            }
        }
        return callOriginal();
    }
);
