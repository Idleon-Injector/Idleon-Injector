/**
 * Drop On Character Helper
 *
 * Drops items directly onto the current character.
 */

import { itemDefs, events, gameContext, gga, behavior } from "../core/globals.js";
import { cheatConfig } from "../core/state.js";

/**
 * Get the current character's coordinates.
 *
 * @returns {{ y: number, x: number }} The character's coordinates
 */
export function getCharCords() {
    const OtherPlayer = gga.OtherPlayers.h;
    const character = OtherPlayer[gga.UserInfo[0]];
    const x = character.getXCenter();
    const y = character.getValue("ActorEvents_20", "_PlayerNode");
    return { y, x };
}

/**
 * The amount typed after a drop command: 1 when there is none, and "1,000" is 1000. Anything the game can't use as an
 * amount is refused, since a drop of NaN breaks what it's added to. For a recipe (SmithingRecipes…) the number is its
 * place in the tab, from 0.
 *
 * @param {string} [text] - The amount as typed
 * @param {string} [item] - The item ID it's for
 * @returns {number} The amount
 */
export function dropAmount(text, item) {
    if (!text) return 1;
    const amount = Number(/^\d{1,3}(,\d{3})+$/.test(text) ? text.replace(/,/g, "") : text);
    const least = item?.includes("SmithingRecipes") ? 0 : 1;
    if (!Number.isInteger(amount) || amount < least)
        throw new Error(`Give a whole number, ${least} or more, e.g. drop Copper 100`);
    return amount;
}

// Picked up, these turn into something else and never lie in a bag: the caverns' logs, and dust, bones and tachyons.
const TURNS_INTO = new Set(["CURRENCY", "DUNGEON_EVAPORATE"]);

/**
 * Whether an item can be dropped. One without a picture ends in the bag, where nothing after it is drawn any more; in
 * storage it would hide the game's own windows (checkWindows in core/saveCopy.js). Coins, what TURNS_INTO something, and
 * what a dungeon keeps for itself (Dung…) have no picture either, but never get there.
 *
 * @param {string} item - The item ID
 * @returns {boolean} Whether it can
 */
export const canDrop = (item) =>
    Boolean(itemDefs[item]) &&
    (gameContext["lime.utils.Assets"].exists(`assets/data/${item}.png`) ||
        item === "COIN" ||
        item.startsWith("Dung") ||
        TURNS_INTO.has(itemDefs[item].h.Type));

/**
 * Drop an item on the current character, bypassing the 2E9 cap.
 *
 * @param {string} item - The item ID to drop
 * @param {number} amount - The quantity to drop
 * @returns {string} Result message
 */
export function dropOnChar(item, amount) {
    const itemDefinition = itemDefs[item];

    if (canDrop(item)) {
        // Temporarily disable autoloot to chest
        const toChest = cheatConfig.wide.autoloot.itemstochest;
        if (cheatConfig.wide.autoloot) {
            cheatConfig.wide.autoloot.itemstochest = false;
        }

        const { y, x } = getCharCords();

        // SmithingRecipes uses old drop method
        const actorEvents189 = events(189);
        if (item.includes("SmithingRecipes")) {
            actorEvents189._customBlock_DropSomething(item, 0, amount, 0, 2, y, 0, x, y);

            // restore autoloot and return (keep behavior consistent)
            if (cheatConfig.wide.autoloot) cheatConfig.wide.autoloot.itemstochest = toChest;
            return `Dropped ${itemDefinition.h.displayName.replace(/_/g, " ")}. (x${amount})`;
        }

        // 'Normal' drop method bypassing 2E9 cap
        gga.dummyDisplayPopup = item;
        gga.DummyNumber = Math.round(amount);
        gga.DummyNumber2 = 0;

        // Save/replace dummyActor list
        const savedList = (gga.dummyActor || []).slice();
        gga.DummyList2 = savedList;

        gga.dummyActor = [];
        gga.dummyActor.push(0);
        gga.dummyActor.push(2);
        gga.dummyActor.push(y);
        gga.dummyActor.push(0);

        // TalentBook special case
        if ((gga.dummyDisplayPopup || "").indexOf("TalentBook") !== -1) {
            const numStr = "" + gga.DummyNumber;
            const firstChar = parseInt(numStr.charAt(0), 10);

            gga.DummyNumber2 = parseInt(numStr.substring(firstChar + 1), 10) || 0;

            const idx = parseInt(numStr.substring(1, firstChar + 1), 10) | 0;
            gga.DummyNumber = gga.CustomLists?.h?.TalentOrder?.[idx] | 0;
        }

        behavior.createRecycledActor(behavior.getActorType(44), x, gga.NodeY[y | 0] - 36, 0);

        // Restore dummyActor list
        gga.dummyActor = gga.DummyList2;

        // Restore autoloot to chest setting
        if (cheatConfig.wide.autoloot) {
            cheatConfig.wide.autoloot.itemstochest = toChest;
        }

        return `Dropped ${itemDefinition.h.displayName.replace(/_/g, " ")}. (x${amount})`;
    } else throw new Error(`No item found for '${item}'`);
}
