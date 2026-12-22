/**
 * W3 Refinery: the full bar of every switched-on salt is claimed the way the menu's claim button claims it, so the
 * salt ranks up. A salt with auto-refine on (the player's "don't rank this one") is left alone, and no power switch is touched. When the 8
 * storage slots all hold other salts, storage first goes to the chest as the menu's "send to chest" button sends it.
 * It waits while the refinery menu is open, so it never handles a salt the player is clicking. A salt at its stop-at
 * rank gets its auto-refine switched on, as the menu's auto-refine button does (0.01, nothing else set), so it keeps
 * making salt without ranking; from then on it is left alone like any auto-refine salt. Auto-refine is never switched
 * off: a stop-at raised later ranks the salt again only once the player turns auto-refine off in the game.
 *
 * Salt i: Refinery[3 + i] = [charge, rank, (unread), power, auto-refine], its product cList.RefineryInfo[i][12].
 * Refinery[0][0] is how many salts are unlocked; Refinery[1] and [2] are the storage slots' items and amounts.
 * Both buttons sit inline in the menu's mouse handler (ActorEvents_340 _event_8), so their steps are copied here,
 * minus the art they redraw; the owned-items recount they end with ("z") is kept.
 * Settings: cheatConfig.automation.refinery, one { id, on, stopAt } per salt; the id is the salt's item code ("Refinery1"),
 * stopAt the rank it stops at (none: no limit).
 */

import { logDone } from "../../core/automations.js";
import { cList, events, gga, itemDefs } from "../../core/globals.js";
import { cheatConfig, cheatState } from "../../core/state.js";
import { belowStopAt, countOn, inMap } from "./engine.js";

const refinery = (name, value) => events(345)._customBlock_Refinery(name, value);
// The refinery's actor; PixelHelperActor[7] is 0 until the game creates it.
const actor = () => gga.PixelHelperActor[7]?.behaviors?.getBehavior("ActorEvents_340");
const menuOpen = (building) => gga.MenuType === 0 && gga.MenuType2 === 26 && building._UIinventoryOn8[21] === 1;
const product = (i) => cList.RefineryInfo[i][12];
const saltName = (i) => String(itemDefs[product(i)].h.displayName).replace(/_/g, " ");
const picked = () =>
    new Map(cheatConfig.automation.refinery.filter((entry) => entry.on).map((entry) => [String(entry.id), entry]));
const hasRoom = (item) => gga.Refinery[1].includes("Blank") || gga.Refinery[1].includes(item);

let last = null; // the latest rank-up since it turned on: { name, rank, time }
let full = false; // the last tick left a full bar for want of storage room
let stopped = false; // the last tick found every switched-on salt at its stop-at or on auto-refine

/** "Send to chest": each slot the chest can take (it holds that item, or has a free slot) goes there. */
function sendToChest() {
    let moved = false;
    gga.Refinery[1].forEach((item, slot) => {
        const amount = Number(gga.Refinery[2][slot]);
        if (item === "Blank" || !(amount >= 1)) return;
        if (!gga.ChestOrder.includes(item) && !gga.ChestOrder.includes("Blank")) return;
        gga.DummyText2 = "YESputInChest8910nocap";
        gga.DummyText2 = "" + events(124)._customBlock_GiveItem(String(item), amount);
        gga.Refinery[1][slot] = "Blank";
        gga.Refinery[2][slot] = 0;
        moved = true;
    });
    return moved;
}

/** The claim button on a full bar, which the menu has already set to its cap: rank + 1, the salts to storage. */
function claim(i, cap) {
    const salt = gga.Refinery[3 + i];
    const reward = refinery("RewardPct", cap);
    salt[1] = Math.round(Number(salt[1]) + 1);
    const slot = gga.Refinery[1].indexOf(product(i));
    if (slot >= 0) gga.Refinery[2][slot] = Number(gga.Refinery[2][slot]) + reward;
    else {
        const blank = gga.Refinery[1].indexOf("Blank");
        gga.Refinery[1][blank] = product(i);
        gga.Refinery[2][blank] = reward;
    }
    // The bar empties before the task counts (the button does it after): a count that throws can't leave a full bar
    // to be claimed again.
    salt[0] = 0;
    logDone("Ranked up", saltName(i), { to: salt[1], many: "salts" });
    events(266)._customBlock_TaskProgress(2, 0, "add", reward);
    if (Number(gga.Tasks[5][2]) === 13) events(266)._customBlock_TaskProgress(2, 8, "add", 1);
    last = { name: saltName(i), rank: salt[1], time: Date.now() };
}

export const startRefinery = () => {
    last = null;
    full = false;
    stopped = false;
};

/** One tick: claim the full bar of each switched-on salt below its stop-at, in tab order. */
export function runRefinery() {
    const building = actor();
    if (!building || !inMap() || menuOpen(building)) return;
    full = false;
    const on = picked();
    let changed = false;
    let done = 0;
    let ranking = 0;
    for (let i = 0; i < Number(gga.Refinery[0][0]); i++) {
        const [charge, rank, , , autoRefine] = gga.Refinery[3 + i].map(Number);
        const entry = on.get(product(i));
        if (!entry) continue;
        if (autoRefine > 0 || !belowStopAt(rank, entry.stopAt)) {
            // The auto-refine button's "on" value.
            if (!(autoRefine > 0)) gga.Refinery[3 + i][4] = 0.01;
            done++;
            continue;
        }
        ranking++;
        const cap = refinery("PowerCAP", rank);
        // The menu shows a bar less than one cycle short of its cap as full and sets it there, since the cycle's
        // rounding can stall it short.
        if (!(charge + refinery("PowerPerCycle", rank) > cap)) continue;
        if (!hasRoom(product(i)) && sendToChest()) changed = true;
        if (!hasRoom(product(i))) {
            full = true;
            continue;
        }
        claim(i, cap);
        changed = true;
        // The claim that reaches the stop-at puts the salt on auto-refine at once, not a tick later.
        if (!belowStopAt(Number(gga.Refinery[3 + i][1]), entry.stopAt)) {
            gga.Refinery[3 + i][4] = 0.01;
            ranking--;
            done++;
        }
    }
    // Every switched-on salt counts: a locked one (switched on by Enable all) keeps this off.
    stopped = done > 0 && ranking === 0 && done === on.size;
    if (!changed) return;
    building._TRIGGEREDtext = "z";
    building._customEvent_RefineryStuff();
}

function blocker() {
    if (!picked().size) return "No salt is switched on.";
    return full ? "Refinery storage is full." : null;
}

// Not a bar still filling: that goes on by itself.
export function refineryWaiting() {
    const wait = blocker();
    if (wait) return wait;
    const building = actor();
    if (!building || !inMap()) return "Waiting for a character to be in game";
    return menuOpen(building) ? "Waiting for the refinery menu to close" : null;
}

export const refineryPicks = () => [
    countOn(
        "salt",
        cList.RefineryInfo.map((_, i) => product(i)),
        cheatConfig.automation.refinery
    ),
];

export function refineryStatus() {
    const wait = blocker();
    if (wait) return wait;
    if (stopped) return "Switched-on salts are at their stop-at or on auto-refine.";
    if (!last) return "Waiting for a full bar.";
    const minutes = Math.floor((Date.now() - last.time) / 60000);
    const ago = minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
    return `Ranked up ${last.name} to ${last.rank}, ${ago} ago.`;
}

/** For Automation › Refinery: the status, and every salt with its tab (0 Combustion, 1 Synthesis, 2 Polymerization). */
export const getAutomationRefinery = () => ({
    status: cheatState.automation.refinery ? refineryStatus() : "Off",
    salts: cList.RefineryInfo.map((_, i) => {
        const [charge, rank] = gga.Refinery[3 + i].map(Number);
        return {
            id: product(i),
            name: saltName(i),
            tab: Math.floor(i / 3),
            rank,
            charge,
            cap: refinery("PowerCAP", rank),
            locked: i >= Number(gga.Refinery[0][0]),
        };
    }),
});
