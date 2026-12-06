/**
 * Dungeon start hooks: wide dungeonx20
 *
 * - ActorEvents_498 DungeonStuffsZ (a dungeon starts)
 * - ActorEvents_345 DungeonStat (PartySize, only while a dungeon starts)
 *
 * The game counts a run x20 when the party has 3 or more players, happy hour is on (ActorEvents_481 _GenINFO[60])
 * and this week's first happy hour run is left (OptionsListAccount[93]). It then takes 20 passes (OptionsListAccount[76]),
 * or 1 less than the player has. x20 multiplies dungeon credits, flurbos and keychain fragments.
 */

import { cheatConfig, cheatState } from "../core/state.js";
import { events, gga } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";

let starting = false;

// Around: the game reads party size, happy hour and the weekly x20 flag while the start runs, so they are set for
// that call only and put back after; the weekly flag stays the player's own. Free also puts the passes back.
defineHook(
    { id: "wide.dungeonx20", target: () => events(498).prototype, method: "_customEvent_DungeonStuffsZ", around: true },
    (callOriginal) => {
        if (!cheatState.wide.dungeonx20) return callOriginal();
        const happyHour = gga.PixelHelperActor[8].behaviors.getBehavior("ActorEvents_481")._GenINFO;
        const options = gga.OptionsListAccount;
        const [hour, weekly, passes] = [happyHour[60], options[93], options[76]];
        const free = cheatConfig.wide.dungeonx20.free;
        happyHour[60] = 1;
        options[93] = 1;
        // The game takes 1 less than the player has; free lends the passes for the start only.
        if (free) options[76] = Math.max(passes, 21);
        starting = true;
        try {
            return callOriginal();
        } finally {
            starting = false;
            happyHour[60] = hour;
            options[93] = weekly;
            // At 0 passes (and no OptionsListAccount[77] days) dungeon kills give XP only, so a free run keeps 1.
            if (free) options[76] = Math.max(passes, 1);
        }
    }
);

// Only the start's party check sees 3 players: boss HP and drop rate keep the real party size.
defineHook({ id: "wide.dungeonx20", target: () => events(345), method: "_customBlock_DungeonStat" }, (base, key) =>
    starting && key === "PartySize" ? Math.max(3, base) : base
);
