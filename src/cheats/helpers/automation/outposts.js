/**
 * Outposts, the Royal Guardian's kingdom on the World Map: every resource node gets collected, though a world has fewer
 * depots than nodes, and each outpost's points are spent on the switched-on upgrades.
 *
 * An outpost is RoyalMaps[m] with 13 values: [0-2] its upgrades' levels, [8] and [9] its two links (-1 for none), [10]
 * its type (0 depot, 1 support camp, 2 savage), [11] its slots, a digit each. A depot may link to the nodes of its own
 * world (cList.RoyalResources, 20 a world: [x, y, base amount, resource], resource -1 for none) within its range. Node
 * n's collected amount is RoyalG[4][n], -1 once empty; the game refills the empty ones each day.
 *
 * Collecting is the game's own (_customEvent_CollectAll, what opening the World Map runs): the time since the last one,
 * RoyalG[3][0] in seconds, all goes to the nodes linked then. So it collects first, then moves the links. Nothing here
 * adds a resource. The rate counts the level of the character in play as the Royal Guardian's, so as in the game, where
 * only the Royal Guardian has the kingdom's map, it waits for that class to be in play.
 *
 * The links and the upgrades are set inline in the map's click handler (ActorEvents_201), so its steps are copied here.
 * Support camps and savages keep their links: what they boost or empty is the player's plan.
 * Settings: cheatConfig.automation.outposts, { id: "collect", on } and per upgrade { id: "0" to "2", on, stopAt, save }.
 */

import { logDone } from "../../core/automations.js";
import { cList, events, gga } from "../../core/globals.js";
import { cheatConfig } from "../../core/state.js";
import { belowStopAt, countOn, inMap } from "./engine.js";

const ROYAL_GUARDIAN = 16;
const WORLD_MAP = 4; // MenuType
const EVERY = 60; // seconds between two collections
const LINKS = [8, 9];
const NODES_A_WORLD = 20;
const UPGRADES = ["Expanded_Barracks", "Advanced_Logistics", "Greater_Education"];
const PICKS = ["collect", ...UPGRADES.keys()];

const royal = (name, a = 0, b = 0) => events(579)._customBlock_RoyalG(name, a, b);
const entryOf = (id) => cheatConfig.automation.outposts.find((entry) => String(entry.id) === String(id) && entry.on);
const collecting = () => Boolean(entryOf("collect"));
const spending = () => UPGRADES.some((_, id) => entryOf(id));
const canLink = () => royal("MapButtonsUnlock", 0) === 1;
const canUpgrade = () => royal("MapButtonsUnlock", 1) === 1;
const toolName = (id) => String(cList.ArmoryUpg[id][0]).replace(/_/g, " ");

/** The maps with an outpost, as the game counts them. */
const outposts = () =>
    [...cList.MapDetails.keys()].filter((map) => gga.RoyalMaps[map]?.length > 2 && royal("HasOutpost", map) === 1);
const isDepot = (map) => Number(gga.RoyalMaps[map][10]) === 0;
const worldOf = (map) => Math.floor(map / 50);

const isNode = (node) => Number(cList.RoyalResources[node]?.[3] ?? -1) >= 0;
const isEmpty = (node) => gga.RoyalG[4][node] < 0;
const nodesOf = (world) =>
    Array.from({ length: NODES_A_WORLD }, (_, i) => world * NODES_A_WORLD + i).filter((node) => isNode(node));

/** The map's own check when a link is dragged onto a node. */
const inReach = (map, range, node) => {
    const [x, y] = cList.MapDetails[map][2].map(Number);
    const [nodeX, nodeY] = cList.RoyalResources[node].map(Number);
    return range + 15 >= Math.hypot(x + 15 - (nodeX + 28), y + 13 - (nodeY + 26));
};

/** Each world that has depots: its nodes and, per depot, the ones in its reach. */
const worlds = () => {
    const byWorld = new Map();
    for (const map of outposts().filter(isDepot)) {
        const world = worldOf(map);
        if (!byWorld.has(world)) byWorld.set(world, { world, nodes: nodesOf(world), depots: [] });
        const range = Math.floor(royal("OutpostRange", map));
        const { nodes, depots } = byWorld.get(world);
        depots.push({ map, nodes: nodes.filter((node) => inReach(map, range, node)) });
    }
    return [...byWorld.values()];
};

// A depot or savage linked to what isn't a node (a support camp's 1000 + map) stops the game's collecting with an error.
const dropBrokenLinks = () => {
    for (const row of gga.RoyalMaps)
        if (row?.length > 2 && Number(row[10]) !== 1)
            for (const at of LINKS) if (row[at] >= 0 && !isNode(row[at])) row[at] = -1;
};

/**
 * Every depot's two links onto the nodes that aren't empty: first the node with the fewest links, of those the one with
 * the least of it collected. The depots with the least choice pick first. So with enough depots each node has one, and
 * with fewer they take turns. A depot with nothing left in reach stays as it is.
 */
function moveLinks() {
    for (const { nodes, depots } of worlds()) {
        const open = new Map(
            nodes
                .filter((node) => !isEmpty(node))
                .map((node) => [node, { links: 0, share: gga.RoyalG[4][node] / royal("ResNodeQTYmax", node) }])
        );
        const free = depots
            .map((depot) => ({ ...depot, nodes: depot.nodes.filter((node) => open.has(node)) }))
            .filter((depot) => depot.nodes.length)
            .sort((a, b) => a.nodes.length - b.nodes.length);
        for (const at of LINKS)
            for (const depot of free) {
                const next = depot.nodes.reduce((best, node) => {
                    const [a, b] = [open.get(node), open.get(best)];
                    return a.links < b.links || (a.links === b.links && a.share < b.share) ? node : best;
                });
                open.get(next).links++;
                gga.RoyalMaps[depot.map][at] = next;
            }
    }
}

let fresh = true; // just switched on: the links move now, not at the next minute

function collect() {
    if (!fresh && gga.RoyalG[3][0] < EVERY) return;
    fresh = false;
    dropBrokenLinks();
    const empty = () => gga.RoyalG[4].filter((amount) => amount < 0).length;
    const before = empty();
    gga.PixelHelperActor[3].shout("_customEvent_CollectAll");
    const emptied = empty() - before;
    if (emptied > 0) logDone("Emptied", `${emptied} resource ${emptied === 1 ? "node" : "nodes"}`);
    moveLinks();
}

/** The click on an outpost's upgrade. */
function buy(map, id) {
    const row = gga.RoyalMaps[map];
    row[id] = Math.round(Number(row[id]) + 1);
    // The game counts both totals again on their next read.
    delete gga.DNSM.h.TotKngdSt?.h["1"];
    if (id === 0) {
        // The Barracks open the first locked slot (a 1, never the first of the nine) with a Worker.
        const locked = String(row[11]).indexOf("1");
        if (locked > 0 && locked < 7) row[11] = Math.round(Number(row[11]) + 10 ** (8 - locked));
    }
    delete gga.DNSM.h.TotUnitzAllMapz?.h[String(map)];
    if (gga.RoyalG[3][3] === 3) gga.RoyalG[3][3] = 4; // the tutorial's step for the first one
    logDone("Bought", UPGRADES[id], { to: row[id], many: "upgrades" });
}

/**
 * Each outpost's points: a "Save for it" upgrade first, else the switched-on one with the fewest points in it, so they
 * grow evenly. When the points don't reach for that one, they wait for it.
 */
function spend() {
    const education = royal("GEDunlocked") === 1;
    const picks = [...UPGRADES.keys()].flatMap((id) => {
        const entry = entryOf(id);
        return entry && (id !== 2 || education) ? [{ id, stopAt: entry.stopAt, save: Boolean(entry.save) }] : [];
    });
    if (!picks.length) return;
    for (const map of outposts()) {
        const costs = picks.map(({ id }) => royal("OutpostCost", map, id));
        // Asked once: the game counts an outpost's ranks for it each time, and buying only takes the cost off.
        let points = royal("OutpostPTSleft", map);
        // ponytail: a cap per outpost and tick, so points that never run out can't hold up the game.
        for (let left = 100; left > 0; left--) {
            const level = (id) => Number(gga.RoyalMaps[map][id]);
            const [next] = picks
                .map((pick, i) => ({ ...pick, cost: costs[i], spent: costs[i] * level(pick.id) }))
                .filter(({ id, stopAt }) => belowStopAt(level(id), stopAt))
                .sort((a, b) => b.save - a.save || a.spent - b.spent || a.id - b.id);
            if (!next || !(points >= next.cost)) break;
            points -= next.cost;
            buy(map, next.id);
        }
    }
}

export const startOutposts = () => {
    fresh = true;
};

export function runOutposts() {
    if (outpostsWaiting()) return;
    if (collecting() && canLink()) collect();
    if (spending() && canUpgrade()) spend();
}

export function outpostsWaiting() {
    if (!collecting() && !spending()) return "Nothing is switched on";
    if (!inMap()) return "Waiting for a character to be in game";
    if (Number(gga.CharacterClass) !== ROYAL_GUARDIAN) return "Waiting for your Royal Guardian to be in game";
    if (gga.MenuType === WORLD_MAP) return "Waiting for the World Map to close";
    if (!(collecting() && canLink()) && !(spending() && canUpgrade()))
        return `Waiting for the Armory's ${toolName(collecting() ? 30 : 31)}`;
    return null;
}

export const outpostsPicks = () => [countOn("switch", PICKS, cheatConfig.automation.outposts)];

export function outpostsStatus() {
    const wait = outpostsWaiting();
    if (wait) return wait;
    if (!collecting() || !canLink()) return "Spending points as they come";
    const linked = new Set(
        outposts()
            .filter(isDepot)
            .flatMap((map) => LINKS.map((at) => gga.RoyalMaps[map][at]))
            .filter((node) => isNode(node) && !isEmpty(node))
    ).size;
    if (!linked) return "Every resource node in reach is empty";
    return `Collecting ${linked} resource ${linked === 1 ? "node" : "nodes"}`;
}

/** For Automation › Outposts: each world's nodes, the points left and each upgrade's lowest and highest level. */
export function getAutomationOutposts() {
    const built = outposts();
    const range = (id) => {
        const levels = built.map((map) => Number(gga.RoyalMaps[map][id]));
        return levels.length ? [Math.min(...levels), Math.max(...levels)] : [0, 0];
    };
    return {
        outposts: built.length,
        points: built.reduce((sum, map) => sum + Math.max(0, royal("OutpostPTSleft", map)), 0),
        collectTool: canLink() ? null : toolName(30),
        worlds: worlds().map(({ world, nodes, depots }) => {
            const reached = new Set(depots.flatMap((depot) => depot.nodes));
            return {
                world: world + 1,
                depots: depots.length,
                nodes: nodes.length,
                empty: nodes.filter(isEmpty).length,
                outOfReach: nodes.filter((node) => !reached.has(node)).length,
            };
        }),
        upgrades: UPGRADES.map((name, id) => ({
            id,
            name,
            levels: range(id),
            cost: royal("OutpostCost", 0, id),
            unlocks: id === 2 && royal("GEDunlocked") !== 1 ? toolName(57) : canUpgrade() ? null : toolName(31),
        })),
    };
}
