/**
 * What the equipped obols add up to. The game keeps the total in the inventory's own list, [name, personal, family,
 * both] per stat, and reads every stat from there; it adds it up only as a map loads or as an obol is put on by hand,
 * in code that can't be run on its own. So after obols changed it is added up here, the same way.
 */

import { gga, itemDefs } from "../../core/globals.js";

const STATS = ["Weapon_Power", "STR", "AGI", "WIS", "LUK", "Reach", "Defence"];
const SPECIALS = [
    ["UQ1txt", "UQ1val"],
    ["UQ2txt", "UQ2val"],
];
/** An obol for a skill gives its Weapon Power to that skill (Mining_Power): the game tells by the item's name. */
const SKILLS = ["Mining", "Choppin", "Fishing", "Catching", "Trapping", "Worship"];

const inventory = () => gga.PixelHelperActor[0].behaviors.getBehavior("ActorEvents_29")._ScrollCircleINFO;
const TOTALS = 43;

export const readObolTotals = () => inventory()[TOTALS];

export function setObolTotals(totals) {
    inventory()[TOTALS] = totals;
}

/** Adds up what is equipped now, as a new list: one that was read before stays as it was. */
export function countObols() {
    const totals = readObolTotals().map(([name]) => [name, 0, 0, 0]);
    const add = (name, group, value) => {
        if (!(value > 0)) return;
        let row = totals.find((each) => each[0] === name);
        if (!row) totals.push((row = [name, 0, 0, 0]));
        row[group + 1] += value;
        row[3] = row[1] + row[2];
    };
    for (const group of [0, 1])
        gga.ObolEquippedOrder[group].forEach((id, slot) => {
            if (id === "Blank" || id.startsWith("ObolLocked")) return;
            const base = itemDefs[id].h;
            const rolled = gga.ObolEquippedMap[group][slot].h;
            const valueOf = (key) => Number(base[key]) + (Number(rolled[key]) || 0);
            const skill = SKILLS.find((name) => id.includes(name));
            for (const stat of STATS)
                add(stat === "Weapon_Power" && skill ? `${skill}_Power` : stat, group, valueOf(stat));
            for (const [name, value] of SPECIALS)
                if (String(base[name]) !== "0") add(base[name], group, valueOf(value));
        });
    setObolTotals(totals);
}
