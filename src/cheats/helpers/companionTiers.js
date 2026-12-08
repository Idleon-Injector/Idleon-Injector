import { cList, firebase, gga, monsterDefs } from "../core/globals.js";
import { cheatConfig, cheatState } from "../core/state.js";

let readingOwned = false;

/** Whether the game's pet lists show the cheat's pets (w1.companion.showInGame); never inside getOwnedCompanions. */
export const showsCheatPets = () =>
    Boolean(cheatState.w1.companion && cheatConfig.w1.companion.showInGame) && !readingOwned;

/** The player's real pet entries, also while the game's pet lists show the cheat's pets. */
export function getOwnedCompanions() {
    readingOwned = true;
    try {
        return firebase.getCompanionInfoMe() || [];
    } finally {
        readingOwned = false;
    }
}

/**
 * The tier the companion cheat gives pet `id`: 1 (Pets+), 0 (Normal) or null (none: the cheat is off, the pet isn't
 * in the cheat's list, or it's a pet-token pick, whose bonus the token gives).
 * w1.companion.companions: empty = every pet with a monster name at Pets+; "none" = none; "3" or "3:1" = Pets+;
 * "3:0" = Normal. A pet listed twice takes its last tier.
 */
export function cheatTier(id) {
    if (!cheatState.w1.companion || !cList.CompanionDB[id]) return null;
    const tokens = gga.OptionsListAccount[606];
    const companions = cheatConfig.w1.companion.companions;
    // The game asks for pet bonuses ~40,000 times per Void Radius cast, so each value is parsed once, not per ask. The
    // config replaces an array whole (updateCheatConfig), so a new list is a new value.
    if (!parsed || parsed.tokens !== tokens || parsed.companions !== companions) parsed = parse(tokens, companions);
    if (parsed.tokenPicks.has(id)) return null;
    if (!parsed.tiers) return monsterDefs[cList.CompanionDB[id][0]]?.h.Name ? 1 : null;
    return parsed.tiers.get(id) ?? null;
}

let parsed = null;

/** The token picks (OptionsListAccount[606]) and the configured tiers by id; `tiers` is null for an empty config. */
function parse(tokens, companions) {
    // ponytail: an array config joins to the same string; a whole-entry item ("1,0,0,0,1") reads as several ids.
    const list = String(companions ?? "");
    let tiers = null;
    if (list) {
        tiers = new Map();
        // A pet listed twice takes its last tier.
        for (const [listed, listedTier] of list.split(",").map((entry) => entry.trim().split(":"))) {
            if (/^\d+$/.test(listed)) tiers.set(Number(listed), listedTier === "0" ? 0 : 1);
        }
    }
    return { tokens, companions, tokenPicks: new Set(tokens ? String(tokens).split(",").map(Number) : []), tiers };
}
