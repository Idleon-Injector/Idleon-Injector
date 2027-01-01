// Sneaking's per-find work, including the batch the game runs when the player opens Sneaking.
import { behavior, events, gga } from "../core/globals.js";
import { defineHook } from "../core/hooks.js";
import { cheatConfig, cheatState } from "../core/state.js";
import { configLookup } from "../utils/configLookup.js";

const FIRST_SLOT = 60;
const SLOTS = 39;
const FIRST_GEM = 233;
const DOUBLE_GEMSTONES = 22;
const ninja = (key, index = 0) => events(579)._customBlock_Ninja(key, index, 0);

// Use the same amount as holding the gem or hovering it with Insta Use. Only the item and its level
// leave the slot. The symbol upgrade belongs to the slot itself.
function collect(slot) {
    if (!Array.isArray(slot)) return false;
    const [item, level] = slot;
    const gem = typeof item === "string" && item.match(/^NjGem([0-7])$/);
    if (!gem || !Number.isFinite(level) || level < 0) return false;
    const index = FIRST_GEM + Number(gem[1]);
    const held = gga.OptionsListAccount[index];
    if (!Number.isFinite(held) || held < 0) return false;
    const amount = (level + 1) * Math.floor(1 + (behavior.randomFloat() + ninja("NLbonuses", DOUBLE_GEMSTONES) / 100));
    const total = Math.round(held + amount);
    if (!(amount > 0) || !Number.isFinite(total)) return false;
    gga.OptionsListAccount[index] = total;
    if (gga.OptionsListAccount[index] !== total) return false;
    slot[0] = "Blank";
    slot[1] = 0;
    return true;
}

defineHook(
    { id: "w6.ninja", target: () => events(579), method: "_customBlock_Ninja" },
    configLookup([{ state: "w6.ninja" }])
);

// GenerateItem fills the slot, then reads the roll once for the level and again for Auto Trash.
// Only boost the first read for weapons, gloves and charms. Keep the stored roll untouched.
let levelSlot = null;
defineHook(
    { id: "w6.bettersneaking", target: () => gga.DNSM.h, property: "NjaDN2" },
    {
        get(value) {
            if (!levelSlot) return value;
            const [item] = levelSlot;
            levelSlot = null;
            if (!/^Nj(?:Wep|Gl|Tr)\d+$/.test(item)) return value;
            if (cheatState.rngF || !Number.isFinite(value) || value < 0 || value > 1) return value;
            const boost = cheatConfig.w6.bettersneaking;
            if (!Number.isFinite(boost) || boost <= 0) return value;
            return value + (1 - value) * Math.min(1, boost / 100);
        },
    }
);

// The game takes the first empty slot and returns 1 even if it found none.
// Around: free a slot before GenerateItem if needed, then collect only what landed in it.
defineHook(
    { id: "w6.bettersneaking", target: () => events(579), method: "_customBlock_Ninja", around: true },
    (callOriginal, key) => {
        if (!cheatState.w6.bettersneaking || key !== "GenerateItem") return callOriginal();
        // The rows beyond the bag hold progression and other save data.
        if (ninja("InvSpace") !== SLOTS) return callOriginal();
        const end = FIRST_SLOT + SLOTS;
        let slot = FIRST_SLOT;
        while (slot < end && gga.Ninja[slot][0] !== "Blank") slot++;
        if (slot === end) {
            // With no space the game skips even the item roll. Leave stored gems alone until needed.
            slot = FIRST_SLOT;
            while (slot < end && !collect(gga.Ninja[slot])) slot++;
        }
        const previous = levelSlot;
        levelSlot = slot < end ? gga.Ninja[slot] : null;
        let result;
        try {
            result = callOriginal();
        } finally {
            levelSlot = previous;
        }
        if (slot < end) collect(gga.Ninja[slot]);
        return result;
    }
);
