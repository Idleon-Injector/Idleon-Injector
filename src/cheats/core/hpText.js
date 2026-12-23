/**
 * HP and MP text: no double work.
 *
 * The text at the bottom works out the player's maximum HP and MP twice in every frame, through every bonus there is.
 * The bars beside it already do that every 100 ms, so the text takes the newest answer the game has. Only this text
 * does: healing, damage and everything else still work it out for themselves.
 */
import { cheatConfig } from "./state.js";
import { events, gga } from "./globals.js";
import { defineHook } from "./hooks.js";

// A bit more than the bars' 100 ms. Without the bars the text works it out itself, a few times a second.
const KEEP_MS = 150;

let drawing = false;
let gameAlone = false; // a game update made the text more than a text

// Around: the maximums have to know that it is the text that asks.
defineHook({ id: "hpText", target: () => events(29).prototype, method: "_event_All", around: true }, (callOriginal) => {
    if (gameAlone || !cheatConfig.fastHpText) return callOriginal();
    const { PlayerHP, PlayerMP } = gga;
    drawing = true;
    try {
        return callOriginal();
    } finally {
        drawing = false;
        if (!Object.is(gga.PlayerHP, PlayerHP) || !Object.is(gga.PlayerMP, PlayerMP)) {
            gameAlone = true;
            console.error("HP text: a game update lets it change HP or MP, it works out the maximums itself again");
        }
    }
});

for (const method of ["_customBlock_PlayerHPmax", "_customBlock_PlayerMPmax"]) {
    let value;
    let at = -Infinity;
    // Around: taking the newest answer means leaving the game's work out.
    defineHook({ id: "hpText", target: () => events(12), method, around: true }, (callOriginal, ...args) => {
        if (args.length) return callOriginal();
        const now = performance.now();
        if (drawing && now - at <= KEEP_MS) return value;
        value = callOriginal();
        at = now;
        return value;
    });
}
