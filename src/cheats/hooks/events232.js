/**
 * ActorEvents_232 Hooks
 *
 * The alchemy menu: its recount of the owned items (inventory and storage) after a bubble upgrade.
 */

import { events } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";
import { buyingBubble } from "../helpers/automation/bubbles.js";

// Around: the recount walks the whole inventory and storage after every upgrade, up to 100 times in one tick of the
// Bubbles automation. That keeps count of what it pays and recounts once at the end, so the game's is left out there.
defineHook(
    {
        id: "automation.bubbles",
        target: () => events(232).prototype,
        method: "_customEvent_PostOfficeIMG",
        around: true,
    },
    (callOriginal) => (buyingBubble() ? undefined : callOriginal())
);
