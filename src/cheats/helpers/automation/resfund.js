/**
 * Resource Fund (Mr Pigibank, in the Stamps menu): every upgrade the account can pay for with its own ores is bought,
 * cheapest first, as the menu's buy does: the ores taken with removeitems (inventory, then chest), the row's flag set,
 * the owned-items map recounted, then the bonuses counted again (Stuff2 "ResFund_BonTOT"). Every tab the game fills is
 * covered; its stand-in tabs never are (their rows repeat one name, and the menu won't open them). It waits while the
 * Stamps menu is open (MenuType2 14), so it never buys under the player's cursor.
 *
 * Row: cList.ResourceFund[tab][row] = [name, resource item, cost tier, ...]; its cost is cList.ResourceFundInfo[5][tier]
 * of the resource; it is owned while gga.ResFund[tab][row] is 1. The buy sits inline in the menu's click handler
 * (ActorEvents_116 _event_STAMPS2), so its steps are copied here, minus its sound.
 *
 * Kept cheap (Lumi): the rows are sorted by cost once, and a tick walks the unowned ones, counting each ore at most
 * once; an ore that can't pay its cheapest row skips the rest of its rows. With everything owned a tick only reads the
 * flags.
 */

import { cList, events, gga } from "../../core/globals.js";
import { cheatState } from "../../core/state.js";
import { inMap, notate } from "./engine.js";
import { reachable } from "./construction.js";

const COSTS = 5; // ResourceFundInfo's cost tiers, after one bonus list per tab
const menuOpen = () => gga.MenuType2 === 14;
// The alchemy menu's behavior holds the owned-items map the menu's buy checks; "z" recounts it.
const storage = () => gga.PixelHelperActor[5].behaviors.getBehavior("ActorEvents_232");
const rowName = (name) => String(name).replace(/_/g, " ").trim();
const oreName = (item) =>
    String(gga.ItemDefinitionsGET.h[item]?.h.displayName ?? item)
        .replace(/_/g, " ")
        .replace(/ Ore$/, "")
        .trim();

let rows = null; // every live row, cheapest first: { tab, row, name, resource, cost }
let bought = 0; // upgrades bought since the automation turned on
let last = null; // the latest buy: { name, time }

// A tab the game hasn't opened yet holds stand-ins that share a name ("More_Ore"); a real tab's names all differ.
function liveRows() {
    return cList.ResourceFund.flatMap((tabRows, tab) =>
        new Set(tabRows.map((entry) => entry[0])).size === tabRows.length
            ? tabRows.map((entry, row) => ({
                  tab,
                  row,
                  name: rowName(entry[0]),
                  resource: String(entry[1]),
                  cost: Number(cList.ResourceFundInfo[COSTS][Number(entry[2])]),
              }))
            : []
    ).sort((a, b) => a.cost - b.cost);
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
        any = true;
    }
    if (!any) return;
    storage()._TRIGGERtext = "z";
    gga.PixelHelperActor[5].shout("_customEvent_PostOfficeIMG");
    events(579)._customBlock_Stuff2("ResFund_BonTOT", -1, 0);
}

export function resfundStatus() {
    if (!inMap()) return "Waiting for a character to be in game.";
    if (menuOpen()) return "Waiting for Stamps to close.";
    const [next] = unowned();
    if (last) {
        const minutes = Math.floor((Date.now() - last.time) / 60000);
        const ago = minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
        return `Bought ${last.name}, ${ago} ago (${bought} since it started).`;
    }
    if (!next) return "Every upgrade is owned.";
    return `Next: ${next.name} for ${notate(next.cost)} ${oreName(next.resource)}.`;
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
