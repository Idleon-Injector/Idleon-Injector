/**
 * Advice Fish (the Big Fish of World 7): switched-on upgrades are bought with the current character's coins (gga.Money,
 * never the chest's) by the shared rule ("Save for it", saving %), each up to its stop-at. They have no max level.
 *
 * Row i: cList.Spelunky[18][i] = "name,its advice_@_its bonus,the bonus's most,how dear"; its level Spelunk[11][i]. The
 * price, the lock (every character's levels together) and the bonus are the game's own Spelunk blocks. The buy sits
 * inline in the fish's click (_event_Bigfish2), so its steps are copied here.
 * Settings: cheatConfig.automation.advicefish, one { id: "i", on, stopAt, save } per upgrade, and advicefishSaving.
 */

import { cList, events, gga } from "../../core/globals.js";
import { bonusPart, masterclass } from "./masterclass.js";
import { reached } from "./shops.js";

const spelunk = (name, i) => events(579)._customBlock_Spelunk(name, i, 0);
const partsOf = (i) => String(cList.Spelunky[18][i]).split(",");
const levelOf = (i) => Number(gga.Spelunk[11][i]) || 0;
const cost = (i) => spelunk("BigFishCost", i);

export const adviceFish = masterclass({
    key: "advicefish",
    currencies: ["coins"],
    upgrades: () => [...cList.Spelunky[18].keys()],
    name: (i) => partsOf(i)[0],
    level: levelOf,
    max: () => Infinity,
    cost,
    currency: () => 0,
    owned: () => gga.Money,
    // The game's own lock leaves the first one open to everybody: only who can walk to the fish may pay it.
    paused: () => (reached(7) ? null : "Waiting for a character who has reached World 7"),
    open: () => (i) => spelunk("isBigFishUpgUnlocked", i) === 1,
    buy: (i) => {
        const price = cost(i);
        if (!(gga.Money >= price)) return false;
        gga.Money -= price;
        gga.Spelunk[11][i] = Math.round(levelOf(i) + 1);
        spelunk("BigFishBonuses", -1); // counts the cached bonuses again
        return true;
    },
    bonus: (i) => bonusPart(partsOf(i)[1], spelunk("BigFishBonuses", i)),
    extra: (i) => ({ unlockAt: spelunk("BigFishUpgLVREQ", i) }),
});
