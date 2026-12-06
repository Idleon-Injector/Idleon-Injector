/**
 * ActorEvents_340 hooks: worship tower defence
 *
 * - Late waves end (always on)
 */

import { defineHook } from "../core/hooks.js";

// Late waves end: GenINFO[53] is the HP still to spawn. It adds a wave's total and subtracts each mob, but past about
// wave 200 a mob has over 2^53 HP and the float sums leave a leftover. A boss wave then waits on it forever: 0
// enemies, no next wave, no save. Once no spawns are pending (GenINFO[54] empty) nothing is left to spawn.
defineHook({ id: "tdwaves", early: "scripts.ActorEvents_340", method: "_event_1sec" }, function (base) {
    const info = this._GenINFO;
    if (info[54]?.length === 0 && info[53] !== 0) info[53] = 0;
    return base;
});
