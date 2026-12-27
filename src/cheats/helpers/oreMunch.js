/**
 * The Ore Munchers' foods (World 1, v145), as the game's muncher menu writes them (ActorEvents_112's `_event_5`): each
 * food's name, its line with the bonus filled in ("{" the bonus, "}" it as a multiplier, "$" the two foods with a
 * number of their own), the rank it needs and the ore it's paid with (an item's id, the menu's picture of it). The game works each bonus out in `_customBlock_OreMunch` (ActorEvents_189):
 * "UpgBonus" is the food's per-level bonus (cList.OreMunch[m][k][3]) times its level (Research[20][5m+k]).
 */

import { cList, events } from "../core/globals.js";
import { characterInPlay } from "./wardrobe/perfect.js";

export const oreMunchFoods = () => {
    characterInPlay(); // the menu's functions aren't there on the character screen
    const munch = (...args) => events(189)._customBlock_OreMunch(...args);
    const comma = (n) => events(189)._customBlock_CommaNotation(n);
    const notate = (n, how) => events(124)._customBlock_NotateNumber(n, how);
    const fill = (text, mark, value) => text.split(mark).join(value);
    return cList.OreMunch.map((foods, m) =>
        foods.map((food, k) => {
            const bonus = munch("UpgBonus", m, k);
            let text = fill(String(food[4]), "{", comma(bonus));
            text = fill(text, "}", fill(notate(1 + bonus / 100, "MultiplierInfo"), "#", ""));
            if (m === 0 && k === 1) text = fill(text, "$", notate(munch("EXP_perHR", 0, 0), "Small"));
            if (m === 1 && k === 1) text = fill(text, "$", comma(munch("CostReduxPerRank", 0, 0)));
            return {
                name: fill(String(food[0]), "_", " "),
                text: fill(text, "_", " "),
                rank: munch("RankREQ_forBonus", k, m),
                ore: `Ore${munch("CostType", m, k)}`,
            };
        })
    );
};
