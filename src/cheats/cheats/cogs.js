/**
 * Cog board command: arranges World 3's cogs for one rate (see helpers/cogBoard.js).
 */

import { defineCheat } from "../core/registration.js";
import { events } from "../core/globals.js";
import { arrangeCogs, undoArrangeCogs } from "../helpers/cogBoard.js";

const big = (value) => events(124)._customBlock_NotateNumber(value, "Big");

defineCheat({
    name: "cogs",
    category: "Tools",
    message: "Arrange your cogs for the best rate: cogs build, cogs flaggy or cogs exp. cogs undo puts them back",
    needsParam: true,
    fn: ([goal]) => {
        if (goal === "undo") {
            undoArrangeCogs();
            return "Every cog is back where it was.";
        }
        if (!["build", "flaggy", "exp"].includes(goal)) throw new Error("Use cogs build, flaggy, exp or undo.");
        const { label, before, after } = arrangeCogs(goal);
        return after > before
            ? `${label}: ${big(before)} to ${big(after)} per hour.`
            : `${label}: ${big(after)} per hour, no better layout found.`;
    },
});
