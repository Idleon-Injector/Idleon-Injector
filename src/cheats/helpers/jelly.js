/**
 * What the Jelly Operator's planner needs (World 7 > Jelly Operator), as the game works it out now. Everything the
 * planner changes (upgrade and cell levels, the layout, the fever) comes as it is, with the game's own numbers beside it,
 * so what other systems and the w7.jelly settings add is counted. Reading changes nothing.
 *
 * Research: [7][9] obstructions beaten, [7][10] operations left, [7][11] Bloodcells, [7][12] best DPS, [7][13] the fever,
 * [7][14] most Bloodcells in one operation, [14] the layout (a slot's cell type, or -1), [15] cell EXP, [16] cell levels,
 * [17] upgrade levels, [18] slot groups unlocked.
 */

import { cList, events, gga } from "../core/globals.js";

const SLOTS = 180;
const CELLS = 8;

export function jellyState() {
    const jelly = (name, a = 0, b = 0) => Number(events(189)._customBlock_JellyOperation(name, a, b));
    const { Research } = gga;
    const [stats, layout, cellExp, cellLevels, levels, groups] = [7, 14, 15, 16, 17, 18].map((i) => Research[i]);
    const boss = Number(stats[9]);
    const menu = gga.PixelHelperActor?.[27]?.behaviors?.getBehavior("ActorEvents_741");
    const perCell = (read) => Array.from({ length: CELLS }, (_, t) => read(t));
    const order = cList.Research[44].map(Number).filter((id) => cList.JellyUPG[id]);
    return {
        boss,
        bosses: cList.Research[45].length,
        name: String(cList.Research[45][boss]),
        hp: jelly("BossHP", boss),
        seconds: jelly("BossTime", boss),
        killTicks: jelly("BossAtkCD", boss),
        // An operation is on: its cells and damage are already set.
        running: Number(gga.MenuType2) === 108 && Number(menu?._GenINFO?.[221]) === 1,
        operations: Number(stats[10]),
        dailyOperations: jelly("DailyTries"),
        blood: Number(stats[11]),
        bestDps: Number(stats[12]),
        bestBlood: Number(stats[14]),
        fever: Number(stats[13]),
        layout: Array.from({ length: SLOTS }, (_, slot) => Number(layout[slot] ?? -1)),
        slots: Array.from({ length: SLOTS }, (_, slot) => jelly("SlotUnlocked", slot)),
        groups: cList.Research[50].map((group) => String(group).split(",").map(Number)),
        ownedGroups: groups.map(Number),
        groupsLeft: jelly("SlotPurchasesLeft"),
        shapes: perCell((t) => String(cList.Research[49][t]).split(",").map(Number)),
        cellLevels: perCell((t) => Number(cellLevels[t])),
        cellExp: perCell((t) => Number(cellExp[t])),
        expNeeded: perCell((t) => jelly("CellExpREQ", t)),
        cellsOwned: jelly("UnitsOwned"),
        virusLimit: jelly("VirusesAllowed"),
        // The shelf in order: the price and research level go by the place on it.
        upgrades: order.map((id, place) => {
            const [name, max, growth, effect] = cList.JellyUPG[id];
            return {
                id,
                name: String(name).replace(/_/g, " "),
                level: Number(levels[id]),
                max: Number(max) > 998 ? null : Number(max),
                growth: Number(growth),
                each: Number(effect) * (gga.Spelunk[53].map(Number).includes(id) ? 2 : 1),
                cost: jelly("UpgCost", place),
                open: Number(gga.Lv0[20]) >= jelly("UpgLvREQ", place),
            };
        }),
        cellDamage: jelly("CellDMG"),
        cellSpeed: jelly("CellSPD"),
        bloodPerDamage: jelly("CurrencyMulti"),
        expPerHit: jelly("EXPMulti"),
        steroid: jelly("RoidMulti"),
        organelleSpeed: jelly("OrganelleSPD", 0, 99),
        paletteDamage: Number(events(579)._customBlock_GamingStatType("PaletteBonus", 1, 0)),
    };
}
