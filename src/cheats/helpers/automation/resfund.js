/**
 * Resource Fund (Mr Pigibank, in the Stamps menu): every upgrade the account can pay for with its own ores is bought,
 * cheapest first, as the menu's buy does: the ores taken with removeitems (inventory, then chest), the row's flag set,
 * the owned-items map recounted, then the bonuses counted again (Stuff2 "ResFund_BonTOT"). Only the tabs the menu opens
 * are covered (OPEN_TABS). It waits while the Stamps menu is open (MenuType2 14), so it never buys under the player's
 * cursor.
 *
 * Row: cList.ResourceFund[tab][row] = [name, resource item, cost tier, ...]; its cost is cList.ResourceFundInfo[5][tier]
 * of the resource; it is owned while gga.ResFund[tab][row] is 1. The buy sits inline in the menu's click handler
 * (ActorEvents_116 _event_STAMPS2), so its steps are copied here, minus its sound.
 *
 * Kept cheap (Lumi): the rows are sorted by cost once, and a tick walks the unowned ones, counting each ore at most
 * once; an ore that can't pay its cheapest row skips the rest of its rows. With everything owned a tick only reads the
 * flags.
 */

import { logDone } from "../../core/automations.js";
import { cList, events, gga } from "../../core/globals.js";
import { cheatState } from "../../core/state.js";
import { inMap, notate } from "./engine.js";
import { reachable } from "./construction.js";

const COSTS = 5; // ResourceFundInfo's cost tiers, after one bonus list per tab
// The tabs the menu opens: its click (_event_STAMPS2) refuses 1 to 3 (popup 187), whose rows are stand-ins.
// ponytail: the menu's lock copied as a list; when the game opens another tab, add it here.
const OPEN_TABS = [0, 4];
const menuOpen = () => gga.MenuType2 === 14;

let rows = null; // every live row, cheapest first: { tab, row, name, resource, cost }
let bought = 0; // upgrades bought since the automation turned on
let last = null; // the latest buy: { name, time }

// A row whose cost isn't a number can't be bought in the menu either (its check `owned >= NaN` fails), so it's left.
function liveRows() {
    return OPEN_TABS.flatMap((tab) =>
        cList.ResourceFund[tab].map((entry, row) => ({
            tab,
            row,
            name: String(entry[0]).replace(/_/g, " ").trim(),
            resource: String(entry[1]),
            cost: Number(cList.ResourceFundInfo[COSTS][Number(entry[2])]),
        }))
    )
        .filter((entry) => Number.isFinite(entry.cost))
        .sort((a, b) => a.cost - b.cost);
}

const unowned = () => (rows ??= liveRows()).filter(({ tab, row }) => Number(gga.ResFund[tab][row]) !== 1);

export const startResfund = () => {
    rows = null; // sorted again on the first tick
    bought = 0;
    last = null;
};

export function runResfund() {
    if (!inMap() || menuOpen()) return;
    const left = new Map(); // ore -> what removeitems can still take this tick; 0 once its cheapest row can't be paid
    let any = false;
    for (const entry of unowned()) {
        if (!left.has(entry.resource)) left.set(entry.resource, reachable(entry.resource));
        const have = left.get(entry.resource);
        if (have < entry.cost) {
            left.set(entry.resource, 0); // its later rows cost as much or more
            continue;
        }
        events(189)._customBlock_removeitems(entry.resource, entry.cost, "InventoryStorage");
        gga.ResFund[entry.tab][entry.row] = 1;
        left.set(entry.resource, have - entry.cost);
        bought++;
        last = { name: entry.name, time: Date.now() };
        logDone("Bought", entry.name, { many: "upgrades" });
        any = true;
    }
    if (!any) return;
    // The alchemy menu's behavior holds the owned-items map the menu's buy checks; "z" recounts it.
    gga.PixelHelperActor[5].behaviors.getBehavior("ActorEvents_232")._TRIGGERtext = "z";
    gga.PixelHelperActor[5].shout("_customEvent_PostOfficeIMG");
    events(579)._customBlock_Stuff2("ResFund_BonTOT", -1, 0);
}

export function resfundWaiting() {
    if (!inMap()) return "Waiting for a character to be in game.";
    return menuOpen() ? "Waiting for Stamps to close." : null;
}

export function resfundStatus() {
    const wait = resfundWaiting();
    if (wait) return wait;
    const [next] = unowned();
    if (!next) return "Every upgrade is owned.";
    if (last) {
        const minutes = Math.floor((Date.now() - last.time) / 60000);
        const ago = minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
        return `Bought ${last.name}, ${ago} ago (${bought} since it started).`;
    }
    const ore = String(gga.ItemDefinitionsGET.h[next.resource].h.displayName)
        .replace(/_/g, " ")
        .replace(/ Ore$/, "")
        .trim();
    return `Next: ${next.name} for ${notate(next.cost)} ${ore}.`;
}

/** For Automation › Resource Fund: the status, and how many of the live upgrades are owned. */
export function getAutomationResfund() {
    const all = liveRows();
    return {
        status: cheatState.automation.resfund ? resfundStatus() : "Off",
        owned: all.filter(({ tab, row }) => Number(gga.ResFund[tab][row]) === 1).length,
        total: all.length,
    };
}
