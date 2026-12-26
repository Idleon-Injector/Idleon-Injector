/**
 * Cog board command: arranges World 3's cogs for one rate (see helpers/cogBoard.js).
 */

import { defineCheat } from "../core/registration.js";
import { events } from "../core/globals.js";
import { cheatState } from "../core/state.js";
import { arrangeCogs, undoArrangeCogs } from "../helpers/cogBoard.js";

const big = (value) => events(124)._customBlock_NotateNumber(value, "Big");

defineCheat({
    name: "cogs",
    category: "Tools",
    message: "Arrange your cogs for the best rate: cogs build, cogs flaggy or cogs exp. cogs undo puts them back",
    needsParam: true,
    fn: ([goal]) => {
        if (!["build", "flaggy", "exp", "undo"].includes(goal)) throw new Error("Use cogs build, flaggy, exp or undo.");
        // The automation would arrange the board over again.
        if (cheatState.automation.cogs) throw new Error("Switch Cogs automation off first.");
        if (goal === "undo") {
            undoArrangeCogs();
            return "Every cog is back where it was.";
        }
        const { label, before, after } = arrangeCogs(goal);
        const [was, now] = [big(before), big(after)];
        // Also after a gain too small to see in the game's short numbers.
        return now === was ? `${label} is at its best: ${now} per hour.` : `${label}: ${was} to ${now} per hour.`;
    },
});
