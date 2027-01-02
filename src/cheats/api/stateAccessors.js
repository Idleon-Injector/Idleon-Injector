/**
 * State Accessors API
 *
 * Functions for accessing and modifying game state:
 * - Unified path-based read/write (readPath, writePath)
 * - Selective object-entry reads for large maps (readEntries)
 * - Small computed-value bridge for internal helper families
 * - cheatState access
 */

import { cheatState } from "../core/state.js";
import { getAutomations, withAutomations } from "../core/automations.js";
import { cloudSaveTrouble } from "../core/cloudSave.js";
import { events, gga } from "../core/globals.js";
import { getPlayerExpRequired } from "../helpers/player.js";
import { getPetTokens } from "../helpers/petTokens.js";
import { getFollowerId } from "../helpers/petFollower.js";
import { attireStatus } from "../helpers/attire/outfits.js";
import { voteBonusStatus } from "../helpers/voteBonus.js";
import { eventShopGifts, planEventShop, writeEventShop } from "../helpers/eventShop.js";
import { oreMunchFoods } from "../helpers/oreMunch.js";
import { jellyState } from "../helpers/jelly.js";
import { mapPlaces } from "../helpers/mapPlaces.js";
import { addableItems, planStorage, storageSlots, storageStatus } from "../helpers/storageSlots.js";
import { getAutomationBubba } from "../helpers/automation/bubba.js";
import { getAutomationBubbles } from "../helpers/automation/bubbles.js";
import { getAutomationClicker } from "../helpers/automation/clickers.js";
import { getAutomationCogs } from "../helpers/automation/cogs.js";
import { getAutomationConstruction } from "../helpers/automation/construction.js";
import { getAutomationCooking } from "../helpers/automation/cooking.js";
import { getAutomationGaming } from "../helpers/automation/gaming.js";
import { getAutomationJelly } from "../helpers/automation/jelly.js";
import { getAutomationRefinery } from "../helpers/automation/refinery.js";
import { getAutomationFarming } from "../helpers/automation/farming.js";
import { getAutomationFountain } from "../helpers/automation/fountain.js";
import { RESOURCES as ROYAL_RESOURCES, getAutomationArmory, outpostRules } from "../helpers/automation/armory.js";
import { compass } from "../helpers/automation/compass.js";
import { grimoire } from "../helpers/automation/grimoire.js";
import { tesseract } from "../helpers/automation/tesseract.js";
import { getAutomationShops } from "../helpers/automation/shops.js";
import { getAutomationGemShop } from "../helpers/automation/gemshop.js";
import { getAutomationSneaking } from "../helpers/automation/sneaking.js";
import { getAutomationSummoning } from "../helpers/automation/summoning.js";
import { adviceFish } from "../helpers/automation/advicefish.js";
import { getAutomationVault } from "../helpers/automation/vault.js";
import { getAutomationResfund } from "../helpers/automation/resfund.js";
import { getAutomationTraps } from "../helpers/automation/traps.js";
import { getAutomationOutposts } from "../helpers/automation/outposts.js";
import { getAutomationTalents } from "../helpers/automation/talents.js";
import {
    captureWardrobe,
    wardrobeCompare,
    wardrobeFood,
    wardrobeGain,
    wardrobePerfect,
    wardrobePerfectFood,
    wardrobePreview,
    wardrobeStatus,
} from "../helpers/wardrobe/index.js";
import { characterInPlay, NO_CHARACTER } from "../helpers/wardrobe/perfect.js";
export { readPath, readPaths, readEntries, deletePath, writePath } from "../utils/pathResolver.js";

/** A read for the WebUI that says why it fails while no one is logged in: the game has no save to read until then. */
export const onceReady =
    (read) =>
    (...args) => {
        const notReady = { error: "The game isn't ready. Log in if you haven't." };
        try {
            const answer = read(...args);
            const failed = answer?.error || (answer?.results ?? answer?.value)?.[0]?.ok === false;
            return failed && !gga ? notReady : answer;
        } catch (error) {
            if (!gga) return notReady;
            throw error;
        }
    };

/**
 * Write many game values (see pathResolver's writePaths). With `character`, the one the writes were planned for:
 * when another character is in play, nothing is written and the error (marked `refused`) says who is. The check and
 * the writes run in this one call, so the player can't switch characters between them. `restore`: they put a save copy
 * back.
 */
export function writePaths(writes, character, restore) {
    if (character !== undefined) {
        try {
            characterInPlay(character);
        } catch (error) {
            return { error: error.message, refused: true };
        }
    }
    return writeEventShop(writes, restore);
}

// The Wardrobe page's reads (#101): readComputed("wardrobe", name, [args]).
const WARDROBE = {
    status: wardrobeStatus,
    preview: wardrobePreview,
    compare: wardrobeCompare,
    gain: wardrobeGain,
    capture: ({ character } = {}) => {
        characterInPlay(character);
        return captureWardrobe();
    },
    food: wardrobeFood,
    perfect: wardrobePerfect,
    perfectFood: wardrobePerfectFood,
};

// What each automation tab reads (#92): readComputed("automation", name).
const AUTOMATION_TABS = {
    shops: getAutomationShops,
    gemshop: getAutomationGemShop,
    orion: () => getAutomationClicker("orion"),
    poppy: () => getAutomationClicker("poppy"),
    tarpit: () => getAutomationClicker("tarpit"),
    bubba: getAutomationBubba,
    // Also under the old Grimoire automation page's names (bones; an upgrade's bone and unlocked), until the
    // Masterclasses page replaces it; a follow-up drops them.
    grimoire: () => {
        const read = grimoire.read();
        return {
            ...read,
            bones: read.currencies,
            upgrades: read.upgrades.map((upgrade) => ({ ...upgrade, bone: upgrade.currency, unlocked: upgrade.open })),
        };
    },
    compass: compass.read,
    tesseract: tesseract.read,
    armory: getAutomationArmory,
    sneaking: getAutomationSneaking,
    summoning: getAutomationSummoning,
    farming: getAutomationFarming,
    fountain: getAutomationFountain,
    cooking: getAutomationCooking,
    gaming: getAutomationGaming,
    jelly: getAutomationJelly,
    refinery: getAutomationRefinery,
    bubbles: getAutomationBubbles,
    construction: getAutomationConstruction,
    cogs: getAutomationCogs,
    vault: getAutomationVault,
    advicefish: adviceFish.read,
    resfund: getAutomationResfund,
    traps: getAutomationTraps,
    outposts: getAutomationOutposts,
    talents: getAutomationTalents,
};

const COMPUTED_SOURCES = {
    menagerie: { eventId: 189, method: "_customBlock_MenagerieStuff" },
    workbench: { eventId: 345, method: "_customBlock_WorkbenchStuff" },
    breeding: { eventId: 345, method: "_customBlock_Breeding" },
    alchemy: { eventId: 189, method: "_customBlock_cauldronp2wbonuses" },
    summoning: { eventId: 579, method: "_customBlock_Summoning" },
    cookingMastery: { eventId: 579, method: "_customBlock_Summoning2" },
    atomCollider: { eventId: 579, method: "_customBlock_AtomCollider" },
    runCode: { eventId: 12, method: "_customBlock_RunCodeOfTypeXforThingY" },
    runCodeType: { eventId: 12, method: "_customBlock_RunCodeOfType" },
    ninja: { eventId: 579, method: "_customBlock_Ninja" },
    dream: { eventId: 579, method: "_customBlock_Dreamstuff" },
    skillStats: { eventId: 12, method: "_customBlock_SkillStats" },
    thingies: { eventId: 579, method: "_customBlock_Thingies" },
    // readComputed("stuff2", "ResFund_BonTOT", [-1, 0]) counts the Resource Fund's bonuses again, as its buy does.
    stuff2: { eventId: 579, method: "_customBlock_Stuff2" },
    minehead: { eventId: 579, method: "_customBlock_Minehead" },
    sailing: { eventId: 579, method: "_customBlock_Sailing" },
    divinity: { eventId: 579, method: "_customBlock_Divinity" },
    gaming: { eventId: 579, method: "_customBlock_GamingStatType" },
    holes: { eventId: 579, method: "_customBlock_Holes" },
    farming: { eventId: 579, method: "_customBlock_FarmingStuffs" },
    // The masterclasses' upgrades, what each gives now: ("windwalker", "CompassBonus", [n, 0]), and so on.
    windwalker: { eventId: 579, method: "_customBlock_Windwalker" },
    arcane: { eventId: 579, method: "_customBlock_ArcaneType" },
    royalGuard: { eventId: 579, method: "_customBlock_RoyalG" },
    // A talent's number as the game uses it: readComputed("talent", "1", [281]) is GetTalentNumber(1, 281).
    talent: { eventId: 124, method: "_customBlock_GetTalentNumber" },
};

/** Which cheats are on, running automations included, for the WebUI's active-cheats list. */
export function getcheatStateList() {
    return withAutomations(cheatState);
}

/**
 * Why the game couldn't answer, for the player. At character select most of the game's screens aren't there yet, so a
 * read that needs one fails with the game's own error; that no character is in play is the reason then.
 */
function reasonOf(error) {
    try {
        characterInPlay();
    } catch ({ message }) {
        if (message === NO_CHARACTER) return message;
    }
    return error;
}

/**
 * Read a computed value from a game helper family.
 * Uses the same injected ActorEvents access pattern as the minigame cheats:
 * events(345), events(579), etc. The UI never touches ActorEvents directly.
 *
 * @param {string} namespace
 * @param {string} name
 * @param {Array=} args
 * @returns {{ value: any } | { error: string }}
 */
export function readComputed(namespace, name, args = []) {
    if (!namespace || typeof namespace !== "string") return { error: "Missing or invalid namespace" };
    if (!name || typeof name !== "string") return { error: "Missing or invalid name" };
    if (!Array.isArray(args)) return { error: "args must be an array" };

    if (namespace === "player" && name === "expRequired") {
        try {
            return { value: getPlayerExpRequired(...args) };
        } catch (error) {
            return { error: error.message };
        }
    }

    // Who is in play, by the same check the game's writes for a character make: the WebUI's readCharacterInPlay.
    if (namespace === "player" && name === "inPlay") {
        try {
            return { value: characterInPlay(...args) };
        } catch (error) {
            return { error: error.message };
        }
    }

    // Cloud saves that no longer get through, for Home's line.
    if (namespace === "cloudSave" && name === "trouble") return { value: cloudSaveTrouble() };

    // The royal resources' names, the ones Automation's Armory uses, for Classes > Royal Armory.
    if (namespace === "royal" && name === "resourceNames") return { value: ROYAL_RESOURCES };
    // What building an outpost takes, for Classes > Royal Armory's Outposts.
    if (namespace === "royal" && name === "outpostRules") {
        try {
            return { value: outpostRules() };
        } catch (error) {
            return { error: error.message };
        }
    }

    // The Jelly Operator as the game works it out now, for the planner in World 7 > Jelly Operator.
    if (namespace === "jelly" && name === "state") {
        try {
            return { value: jellyState() };
        } catch (error) {
            return { error: error.message };
        }
    }

    if (namespace === "attire" && name === "status") {
        try {
            return { value: attireStatus() };
        } catch (error) {
            return { error: error.message };
        }
    }

    // The Ballot and Meritocracy bonuses with the week's one, for Account > Ballot & Meritocracy.
    if (namespace === "votebonus" && name === "status") {
        try {
            return { value: voteBonusStatus() };
        } catch (error) {
            return { error: error.message };
        }
    }

    // The Event Shop items that give something once, and the writes that own the items at args[0] with it, for
    // Account > Event Shop.
    if (namespace === "eventShop" && (name === "gifts" || name === "plan")) {
        try {
            return { value: name === "gifts" ? eventShopGifts() : planEventShop(args[0]) };
        } catch (error) {
            return { error: error.message };
        }
    }

    // One character's bags (args[0], else the one in play) and the storage chests, with the sizes they give, for
    // Account > Storage.
    if (namespace === "storage" && name === "status") {
        try {
            return { value: storageStatus(args[0]) };
        } catch (error) {
            return { error: error.message };
        }
    }

    // What one of Storage's changes would write (args: its name, then its own arguments).
    if (namespace === "storage" && name === "plan") {
        try {
            return { value: planStorage(...args) };
        } catch (error) {
            return { error: error.message };
        }
    }

    // Every item Storage can add; and the slots of the chest ("chests") or a character's inventory ("bags", args[1]).
    if (namespace === "storage" && (name === "items" || name === "slots")) {
        try {
            return { value: name === "items" ? addableItems() : storageSlots(args[0], args[1]) };
        } catch (error) {
            return { error: error.message };
        }
    }

    // One world's places (args[0], 1 to 7), open or locked for each character, for Account > Map.
    if (namespace === "map" && name === "places") {
        try {
            return { value: mapPlaces(args[0]) };
        } catch (error) {
            return { error: error.message };
        }
    }

    // Each Ore Muncher's foods with their bonus as the game's menu writes it, for World 1 > Ore Munchers.
    if (namespace === "oreMunch" && name === "foods") {
        try {
            return { value: oreMunchFoods() };
        } catch (error) {
            return { error: error.message };
        }
    }

    if (namespace === "wardrobe" && Object.prototype.hasOwnProperty.call(WARDROBE, name)) {
        try {
            return { value: WARDROBE[name](...args) };
        } catch (error) {
            return { error: error.message };
        }
    }

    // The Automation overview: its automations (the ones with a label) with their status; and what each system's
    // automation tab shows (the town shops, a system's currency and upgrades).
    if (
        namespace === "automation" &&
        (name === "list" || Object.prototype.hasOwnProperty.call(AUTOMATION_TABS, name))
    ) {
        try {
            if (name !== "list") return { value: AUTOMATION_TABS[name]() };
            return { value: getAutomations().filter(({ label }) => label) };
        } catch (error) {
            return { error: reasonOf(error.message) };
        }
    }

    if (namespace === "companions" && (name === "petTokens" || name === "follower")) {
        try {
            return { value: name === "follower" ? getFollowerId() : getPetTokens() };
        } catch (error) {
            return { error: error.message };
        }
    }

    const source = COMPUTED_SOURCES[namespace];
    if (!source) return { error: `Unsupported computed namespace: ${namespace}` };
    if (typeof events !== "function") return { error: "ActorEvents bridge unavailable" };

    try {
        const actorEvents = events(source.eventId);
        const fn = actorEvents?.[source.method];
        if (typeof fn !== "function") {
            return { error: `Computed helper unavailable: ${namespace}.${name}` };
        }
        return { value: Reflect.apply(fn, actorEvents, [name, ...args]) };
    } catch (e) {
        return { error: reasonOf(`Computed helper threw (${namespace}.${name}): ${e?.message ?? String(e)}`) };
    }
}

/**
 * Read many computed values from one game helper family.
 * Resolves ActorEvents and helper once, then preserves per-item failures.
 *
 * @param {string} namespace
 * @param {string} name
 * @param {Array[]=} argSets
 * @returns {{ value: Array<{ ok: boolean, value?: any, error?: string }> } | { error: string }}
 */
export function readComputedMany(namespace, name, argSets = []) {
    if (!namespace || typeof namespace !== "string") return { error: "Missing or invalid namespace" };
    if (!name || typeof name !== "string") return { error: "Missing or invalid name" };
    if (!Array.isArray(argSets)) return { error: "argSets must be an array" };
    if (!argSets.every(Array.isArray)) return { error: "argSets must contain arrays" };

    const source = COMPUTED_SOURCES[namespace];
    if (!source) return { error: `Unsupported computed namespace: ${namespace}` };
    if (typeof events !== "function") return { error: "ActorEvents bridge unavailable" };

    try {
        const actorEvents = events(source.eventId);
        const fn = actorEvents?.[source.method];
        if (typeof fn !== "function") {
            return { error: `Computed helper unavailable: ${namespace}.${name}` };
        }

        const value = argSets.map((args) => {
            try {
                return { ok: true, value: Reflect.apply(fn, actorEvents, [name, ...args]) };
            } catch (e) {
                return {
                    ok: false,
                    error: reasonOf(`Computed helper threw (${namespace}.${name}): ${e?.message ?? String(e)}`),
                };
            }
        });

        return { value };
    } catch (e) {
        return { error: reasonOf(`Computed helper threw (${namespace}.${name}): ${e?.message ?? String(e)}`) };
    }
}
