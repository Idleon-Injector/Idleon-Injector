/**
 * ActorEvents_713 hooks (W7 spelunking)
 *
 * - InsideCavernStuff (build the next layer at a chosen depth)
 * - Bubbathings (Bubba's buy event, run by automation bubba with the menu closed)
 */

import { events, gga } from "../core/globals.js";
import { cheatConfig } from "../core/state.js";
import { defineHook } from "../core/hooks.js";

// Around: set the depth after entry or descent resets it, before the game places the rocks.
defineHook(
    {
        id: "w7.spelunkdepth",
        target: () => events(713).prototype,
        method: "_customEvent_InsideCavernStuff",
        around: true,
    },
    function (callOriginal) {
        const targetDepth = cheatConfig.w7.spelunkdepth;
        if (targetDepth > 0 && gga.MenuType2 === 82 && this._TRIGGEREDtext?.includes("q") && this._GenINFO) {
            this._GenINFO[70] = targetDepth - 1;
            cheatConfig.w7.spelunkdepth = 0;
        }
        return callOriginal();
    }
);

// Around: Open Gift's happiness gift bounces Bubba's figure in the menu (_GenINFO[153]), which only exists while the
// menu is open (0 otherwise); with it closed the event threw there and skipped the gifts after it. A stand-in takes
// the bounce for this call only; the slot gets its own value back at once, since closing the menu recycles it.
defineHook(
    { id: "automation.bubba", target: () => events(713).prototype, method: "_customEvent_Bubbathings", around: true },
    function (callOriginal) {
        const figure = this._GenINFO[153];
        if (typeof figure?.growTo === "function") return callOriginal();
        this._GenINFO[153] = { growTo() {} };
        try {
            return callOriginal();
        } finally {
            this._GenINFO[153] = figure;
        }
    }
);
