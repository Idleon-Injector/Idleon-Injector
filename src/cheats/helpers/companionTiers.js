import { cList, gga, monsterDefs } from "../core/globals.js";
import { cheatConfig, cheatState } from "../core/state.js";

/**
 * The tier the companion cheat gives pet `id`: 1 (Pets+), 0 (Normal) or null (none: the cheat is off, the pet isn't
 * in the cheat's list, or it's a pet-token pick, whose bonus the token gives).
 * w1.companion.companions: empty = every pet with a monster name at Pets+; "none" = none; "3" or "3:1" = Pets+;
 * "3:0" = Normal. A pet listed twice takes its last tier.
 */
export function cheatTier(id) {
    if (!cheatState.w1.companion || !cList.CompanionDB[id]) return null;
    const tokenPicks = gga.OptionsListAccount[606] ? String(gga.OptionsListAccount[606]).split(",").map(Number) : [];
    if (tokenPicks.includes(id)) return null;
    // ponytail: an array config joins to the same string; a whole-entry item ("1,0,0,0,1") reads as several ids.
    const companions = String(cheatConfig.w1.companion.companions ?? "");
    if (!companions) return monsterDefs[cList.CompanionDB[id][0]]?.h.Name ? 1 : null;
    let tier = null;
    for (const [listed, listedTier] of companions.split(",").map((entry) => entry.trim().split(":"))) {
        if (/^\d+$/.test(listed) && Number(listed) === id) tier = listedTier === "0" ? 0 : 1;
    }
    return tier;
}
