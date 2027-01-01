/**
 * ActorEvents_579 hooks (W5/W6/W7 content)
 *
 * - Summoning (owl, roo, endless, summoning, grimoire), Summoning2 (vote bonus)
 * - Thingies (hoops/darts shop, zenith, clam, reef, coral kid, sneak symbol; global shrines)
 * - Holes (W5 holes)
 * - Sailing (sailing cheats, global shrines, ender captains)
 * - GamingStatType, Divinity, AtomCollider (W5)
 * - Dreamstuff (instant dreams), TalentEnh (plunderous)
 * - The farm's growth, quicker to work out
 * - FarmingStuffs, Ninja, Windwalker, ArcaneType, RoyalG (W6)
 * - Bubbastuff, Minehead, ResearchStuff, Spelunk, Gallery, SushiStuff (W7)
 * - Companions, CompLV2 (W1 companion bonuses)
 */

import { cheatConfig, cheatState } from "../core/state.js";
import { behavior, cList, events, firebase, gga } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";
import { configLookup } from "../utils/configLookup.js";
import { MAX_MAGNIFIERS } from "../helpers/magnifiers.js";
import { cheatTier } from "../helpers/companionTiers.js";
import { voteAmount, votePicked } from "../helpers/voteBonus.js";

const summoningLookup = configLookup([
    { state: "w1.owl" },
    { state: "w2.roo" },
    { state: "w6.endless", fixedKey: "EndlessModifierID", value: 1 },
    { state: "w6.summoning" },
    { state: "w6.sumunit" },
    { state: "w6.grimoire" },
]);
defineHook(
    {
        id: "w1.owl, w2.roo, w6.endless, w6.summoning, w6.sumunit, w6.grimoire",
        target: () => events(579),
        method: "_customBlock_Summoning",
    },
    // RooShinyMulti from 0 on is one shiny's part of the total (below 0), which the game multiplies from all six: a
    // setting on the parts too would make 2x into 128x.
    (base, key, index, ...rest) =>
        key === "RooShinyMulti" && index >= 0 ? base : summoningLookup(base, key, index, ...rest)
);

// The Ballot's bonuses are Summoning("VotingBonusz", index), Meritocracy's Summoning2("MeritocBonusz", index): the game
// gives only the week's one. With wide votebonus on, each bonus the config picks gives its amount too, outside the gem
// shop, the tutorial and character select (as before #5); the others keep the game's value.
const voteBonus = (kind, key) =>
    function (base, asked, index) {
        if (asked !== key || !cheatState.wide.votebonus || !votePicked(`${kind}${index}`)) return base;
        const sceneName = behavior.getCurrentSceneName();
        if (sceneName === "GemShop" || sceneName.includes("Tutorial") || sceneName === "PlayerSelect") return base;
        return voteAmount(this, kind, index);
    };
defineHook(
    { id: "wide.votebonus", target: () => events(579), method: "_customBlock_Summoning" },
    voteBonus("ballot", "VotingBonusz")
);
defineHook(
    { id: "wide.votebonus", target: () => events(579), method: "_customBlock_Summoning2" },
    voteBonus("meritocracy", "MeritocBonusz")
);

const thingiesLookup = configLookup([
    { state: "wide.giant", fixedKey: "GuaranteedCrystalMobs", value: 0 },
    { state: "wide.hoopshop" },
    { state: "wide.dartshop" },
    { state: "w7.zenith" },
    { state: "w7.clam" },
    { state: "w7.reef" },
    { state: "w7.coralkid" },
    { state: "w6.sneaksymbol" },
]);
defineHook(
    {
        id: "wide.giant, wide.hoopshop, wide.dartshop, w7.zenith, w7.clam, w7.reef, w7.coralkid, w6.sneaksymbol",
        target: () => events(579),
        method: "_customBlock_Thingies",
    },
    // Clam_Cost with 1 is a Scurge upgrade's points. The game counts the points left from it, so upgrades bought at a
    // lower cost would overspend them once the cheat is off.
    (base, key, index, scurge) =>
        key === "Clam_Cost" && scurge === 1 ? base : thingiesLookup(base, key, index, scurge)
);

// Shrine World Order Bill: shrine EXP from every world. Wraps the lookup above.
defineHook(
    { id: "w3.globalshrines", target: () => events(579), method: "_customBlock_Thingies" },
    (base, key, index, bonusValue) => {
        if (cheatState.w3.globalshrines && key === "LegendPTS_bonus" && index === 38 && bonusValue === 0) {
            return Math.max(1, base);
        }
        return base;
    }
);

// Holes (W5): a name _customBlock_Holes doesn't know goes on to _customBlock_Holes2, which the game also calls itself.
// Settings for these names apply there only, or they would apply twice on the way through Holes.
const HOLES2_NAMES = new Set([
    "TempleTorchCost",
    "JarCollectibleBonus",
    "Cost_FountainUPG",
    "Fount_RoyalChance",
    "Fount_RoyalMulti",
    "Fount_MarblePerFill",
    "Fount_MarbleizeCost",
    "FountainBar_Speed",
]);
const holesLookup = configLookup([{ state: "w5.holes" }]);
defineHook({ id: "w5.holes", target: () => events(579), method: "_customBlock_Holes" }, (base, key, ...args) =>
    HOLES2_NAMES.has(key) ? base : holesLookup(base, key, ...args)
);
defineHook({ id: "w5.holes", target: () => events(579), method: "_customBlock_Holes2" }, (base, key, ...args) =>
    HOLES2_NAMES.has(key) ? holesLookup(base, key, ...args) : base
);

// Sailing (W5): kept manual due to complex side-effects and context usage in endercaptains
defineHook(
    { id: "w5.sailing, w3.globalshrines, w5.endercaptains", target: () => events(579), method: "_customBlock_Sailing" },
    function (base, key, index, bonusValue) {
        // Moai Head: shrine bonuses from every map
        const globalShrineBonus =
            cheatState.w3.globalshrines && key === "ArtifactBonus" && index === 0 && bonusValue === 0;

        if (cheatState.w5.sailing && cheatConfig.w5.sailing[key]) {
            const configured = cheatConfig.w5.sailing[key](base);
            return globalShrineBonus ? Math.max(1, configured) : configured;
        }

        if (globalShrineBonus) return Math.max(1, base);

        if (cheatState.w5.endercaptains && key === "CaptainPedastalTypeGen") {
            const hasEmporiumBonus = this._customBlock_Ninja("EmporiumBonus", 32, 0) === 1;
            const hasRequiredLevel = Number(gga.Lv0[13]) >= 50;
            if (hasEmporiumBonus && hasRequiredLevel) {
                gga.DNSM.h.SailzDN4 = 6;
                return 6;
            }
        }
        return base;
    }
);

// The game caps the original result, but a custom setting runs after that cap.
const researchLookup = configLookup([{ state: "w7.research" }]);
defineHook({ id: "w7.research", target: () => events(579), method: "_customBlock_ResearchStuff" }, (base, ...args) => {
    const value = researchLookup(base, ...args);
    if (args[0] !== "MagnifiersOwned" || !cheatState.w7.research) return value;
    return Number.isFinite(value) ? Math.min(MAX_MAGNIFIERS, Math.max(0, Math.floor(value))) : base;
});

// The remaining config lookups: [method, the cheats it answers for]. Each hook is reported under its cheats.
for (const [method, mappings] of [
    ["_customBlock_GamingStatType", [{ state: "w5.gaming" }]],
    ["_customBlock_Divinity", [{ state: "w5.divinity" }]],
    ["_customBlock_AtomCollider", [{ state: "w3.collider" }]],
    ["_customBlock_Dreamstuff", [{ state: "w3.instantdreams", fixedKey: "BarFillReq", value: 0 }]],
    ["_customBlock_FarmingStuffs", [{ state: "w6.farming" }]],
    ["_customBlock_Ninja", [{ state: "w6.ninja" }]],
    ["_customBlock_Windwalker", [{ state: "w6.windwalker" }]],
    ["_customBlock_ArcaneType", [{ state: "w6.arcane" }]],
    ["_customBlock_RoyalG", [{ state: "w6.royal" }]],
    ["_customBlock_Bubbastuff", [{ state: "w7.bubba" }]],
    ["_customBlock_Minehead", [{ state: "w7.minehead" }, { state: "w7.glimbo" }]],
    ["_customBlock_Spelunk", [{ state: "w7.spelunk" }, { state: "w7.bigfish" }, { state: "w7.spelunkmana" }]],
    ["_customBlock_Gallery", [{ state: "w7.gallery" }]],
    ["_customBlock_SushiStuff", [{ state: "w7.sushi" }]],
]) {
    const id = mappings.map((mapping) => mapping.state).join(", ");
    defineHook({ id, target: () => events(579), method }, configLookup(mappings));
}

// Talent enhancement (plunderous mob spawn rate)
defineHook({ id: "wide.plunderous", target: () => events(579), method: "_customBlock_TalentEnh" }, (base, key) => {
    if (cheatState.wide.plunderous && key === 318) return 100;
    return base;
});

// W1 companions: every pet bonus is read through these two, so the cheat's pets give theirs here while the game's pet
// lists stay the player's own. The game's own exceptions stay (its reader: pet 918 none, pet 0 only from Lv0[14] 2).
defineHook({ id: "w1.companion", target: () => events(579), method: "_customBlock_Companions" }, (base, id) => {
    const tier = cheatTier(id);
    if (tier === null || (id === 0 && Number(gga.Lv0[14]) < 2)) return base;
    // While the server's "abc" is 143 the game sends away a player whose pet 0 gives its bonus without being in their
    // list (ActorEvents_1.init); then pet 0 gives only the game's own value.
    if (id === 0 && Number(firebase.getServerVarLoad("abc")) === 143) return base;
    return Number(cList.CompanionDB[id][tier === 1 ? 11 : 2]);
});

defineHook({ id: "w1.companion", target: () => events(579), method: "_customBlock_CompLV2" }, (base, id) =>
    cheatTier(id) === 1 ? 1 : base
);

// Each second the farm grows ("g"), and each plot rolls for overgrowth once per growth it had: thousands of rolls on fast
// crops, each working out every farming bonus again, which froze the game for half a second. None of the bonuses change
// while the farm grows, so each answer is worked out once and kept until it has grown.
const SAME = {
    GrowthRate: () => 0,
    GrowthReq: (plot) => gga.FarmPlot[plot][0], // goes by the seed
    NextOGchance: (plot) => gga.FarmPlot[plot][5], // and this by the overgrowth
};
let answers = null;
defineHook(
    // Around: the answers are kept only while the game's method runs.
    { id: "w6.farmgrowth", early: "scripts.ActorEvents_623", method: "_customEvent_FarmingStuff", around: true },
    function (callOriginal) {
        const outer = answers;
        answers = String(this._TRIGGEREDtext).includes("g") ? new Map() : null;
        try {
            return callOriginal();
        } finally {
            answers = outer;
        }
    }
);
defineHook(
    // Around: a kept answer is given without the game working it out.
    { id: "w6.farmgrowth", target: () => events(579), method: "_customBlock_FarmingStuffs", around: true },
    (callOriginal, what, plot) => {
        if (!answers || !SAME[what]) return callOriginal();
        const key = `${what} ${SAME[what](plot)}`;
        if (!answers.has(key)) answers.set(key, callOriginal());
        return answers.get(key);
    }
);
