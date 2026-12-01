/**
 * ActorEvents_122 hooks: Killroy's room
 *
 * - wide mtx: the Airhorn (400 gems, redo this week's Killroy fights) costs nothing
 */

import { cheatState } from "../core/state.js";
import { events, gga } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";

// Around: the game checks for 400 gems and takes them inside this click handler, so the player's gems are topped up to
// 400 only while it runs and put back after. ponytail: put back unconditionally; the Airhorn is the only gem write here.
defineHook(
    { id: "wide.mtx", target: () => events(122).prototype, method: "_event_Click2", around: true },
    (callOriginal) => {
        // OptionsListAccount[115]: 1 once this week's Airhorn is used, so the game won't take gems then.
        if (!cheatState.wide.mtx || gga.OptionsListAccount[115] !== 0) return callOriginal();
        const gems = gga.GemsOwned;
        gga.GemsOwned = Math.max(gems, 400);
        try {
            return callOriginal();
        } finally {
            gga.GemsOwned = gems;
        }
    }
);
