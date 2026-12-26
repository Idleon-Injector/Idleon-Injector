/**
 * The Jars cavern (ActorEvents_670, World 5 Hole)
 *
 * - w5 instantjars: Break all breaks every jar at once, and a broken jar leaves no flying shards or rupies
 */

import { behavior, events } from "../core/globals.js";
import { cheatState } from "../core/state.js";
import { defineHook } from "../core/hooks.js";

let nextBreak = null; // while the game handles a click: which jar of Break all it queues next
let breaking = false; // while the game breaks a jar whose shards never show

// Around: the runLater hook below has to know the click's handler is the one queueing.
defineHook(
    { id: "w5.instantjars", target: () => events(670).prototype, method: "_event_caverns617", around: true },
    (callOriginal) => {
        if (!cheatState.w5.instantjars) return callOriginal();
        nextBreak = 0;
        try {
            return callOriginal();
        } finally {
            nextBreak = null;
        }
    }
);

// Around: Break all queues a jar every 70 ms; the delay is an argument, so it must change before the game schedules it.
defineHook(
    { id: "w5.instantjars", target: () => behavior, method: "runLater", around: true },
    (callOriginal, ...args) => {
        if (nextBreak !== null && args[0] === 70 * nextBreak) {
            nextBreak++;
            args[0] = 0;
        }
        return callOriginal(args);
    }
);

// "j" breaks a jar: it pays the jar out, and queues pictures in _GenINFO[177] as [image, time left, .., kind].
// Shards (0) and rupies (1) go; the collectibles that show what was found or raised (2, 3) stay.
// Around: the game cuts four shards out of the jar's picture, most of the time a break takes; the hook below skips that.
defineHook(
    { id: "w5.instantjars", target: () => events(670).prototype, method: "_customEvent_CavernStuffz2", around: true },
    function (callOriginal) {
        if (!cheatState.w5.instantjars || this._TRIGGEREDtext !== "j") return callOriginal();
        breaking = true;
        let result;
        try {
            result = callOriginal();
        } finally {
            breaking = false;
        }
        const flying = this._GenINFO[177];
        for (let i = flying.length - 1; i >= 0; i--) {
            if (flying[i][6] !== 0 && flying[i][6] !== 1) continue;
            behavior.removeImage(flying[i][0]);
            flying.splice(i, 1);
        }
        return result;
    }
);

// Around: the point is that the game's method doesn't run.
defineHook(
    { id: "w5.instantjars", target: () => behavior, method: "clearImageUsingMask", around: true },
    (callOriginal) => (breaking ? undefined : callOriginal())
);
