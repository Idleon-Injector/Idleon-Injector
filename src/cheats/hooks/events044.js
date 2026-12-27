/**
 * ActorEvents_44 hooks: item drops
 *
 * - Auto loot (instant item pickup and chest management)
 * - Fewer items drawn on a crowded floor
 */

import { behavior, events, gameContext, gga, itemDefs } from "../core/globals.js";
import { cheatConfig, cheatState } from "../core/state.js";
import { lootableItemTypes } from "../constants.js";
import { defineHook } from "../core/hooks.js";

const MULTI_STACK_SLOT_LIMIT = 1050000000;

// Handle instant looting and chest transfer as a drop spawns
defineHook({ id: "wide.autoloot", target: () => events(44).prototype, method: "init" }, function (base) {
    if (processAutoLoot(this)) return;
    return base;
});

// A normal floor stays below this. Each item drawn costs about 15 µs a frame, so 250 of them take a fifth of the frames.
const DRAWN_ITEMS = 60;
const onFloor = new Map(); // the items lying there, oldest first, each with the time it fell
const drawn = new Set(); // those of them the player has seen
const hidden = new Set();
let failing = false;

function show(items) {
    for (const item of items) {
        item.set_visible(true);
        hidden.delete(item);
    }
}

/**
 * Draw only DRAWN_ITEMS of a crowded floor's items. The rest are only invisible: they lie there, get picked up under the
 * mouse and count in every search, and show as others go. Each pile (one kind on one platform) keeps at least one in
 * sight, even above DRAWN_ITEMS, and the piles with the fewest in sight get the free room first, so a rare drop isn't
 * lost among the common ones. An item once in sight stays there until it's picked up, so nothing flickers.
 */
function hideCrowd() {
    // The game's list decides: a map change empties it without marking the old map's items as gone.
    const items = behavior.getActorsOfType(behavior.getActorType(44));
    const lying = new Set(items.filter((item) => item && !item.dead && !item.recycled));
    for (const [item, time] of onFloor) {
        // Another time: picked up since the last frame, and its actor reused for a new drop.
        if (lying.has(item) && item.createTime === time) continue;
        onFloor.delete(item);
        drawn.delete(item);
    }
    for (const item of lying) if (!onFloor.has(item)) onFloor.set(item, item.createTime);
    const crowd = new Set();
    if (!cheatConfig.fewerDrops) drawn.clear();
    else if (onFloor.size <= DRAWN_ITEMS) for (const item of lying) drawn.add(item);
    else {
        const piles = new Map();
        let room = DRAWN_ITEMS;
        for (const item of onFloor.keys()) {
            const drop = item.behaviors.getBehavior("ActorEvents_44");
            // Always drawn: dungeon items (part of the room), one being picked up (it flies to the player), and what the
            // player dropped by hand (it would look lost).
            if (!drop || drop._DungItemStatus !== 0 || drop._CollectedStatus > 0 || drop._PlayerDroppedItem) {
                drawn.add(item);
                continue;
            }
            const name = `${drop._ItemNODE} ${drop._DropType}`;
            if (!piles.has(name)) piles.set(name, { seen: 0, waiting: [] });
            const pile = piles.get(name);
            if (drawn.has(item)) {
                pile.seen++;
                room--;
            } else pile.waiting.push(item);
        }
        for (let turn = 0; turn === 0 || (room > 0 && turn < DRAWN_ITEMS); turn++) {
            for (const { seen, waiting } of piles.values()) {
                if (seen > turn || !waiting.length || (turn > 0 && room <= 0)) continue;
                drawn.add(waiting.shift());
                room--;
            }
        }
        for (const { waiting } of piles.values()) for (const item of waiting) crowd.add(item);
    }
    // The game reuses a picked-up item's actor for the next drop, and never makes it visible itself.
    show([...hidden].filter((item) => !crowd.has(item)));
    for (const item of crowd) {
        if (hidden.has(item)) continue;
        item.set_visible(false);
        hidden.add(item);
    }
}

// Before each frame is painted. The game catches no error here: one would end its frames for good, so a game update that
// takes one of these names away only brings all items back.
defineHook(
    { id: "fewerDrops", target: () => gameContext["com.stencyl.Engine"].prototype, method: "draw" },
    function (base) {
        try {
            hideCrowd();
            failing = false;
        } catch (error) {
            if (!failing) console.error("All floor items are drawn:", error);
            failing = true;
            show(hidden);
            drawn.clear();
        }
        return base;
    }
);

/**
 * Processes auto-loot logic for an item drop.
 * Handles validation, pickup, currency processing, and chest transfer.
 *
 * @param {object} context - The `this` context from the ActorEvents_44.init method.
 * @returns {boolean} True if the item was processed/handled, False if it was ignored.
 */
function processAutoLoot(context) {
    const dropType = context._DropType;
    const itemDef = itemDefs[dropType];

    const itemType = itemDef.h.Type;
    const playerDropped = context._PlayerDroppedItem !== 0;
    const blockAutoLoot = context._BlockAutoLoot !== 0;
    const safeToLootItem = lootableItemTypes.includes(itemType) || dropType === "Quest110"; // Zenith Clusters

    // Dungeon check
    const actorEvents345 = events(345);
    const inDungeon = context._DungItemStatus !== 0 || (actorEvents345 && actorEvents345._customBlock_Dungon() !== -1);

    const autolootEnabled = !gga.OptionsListAccount[83];

    // Validation Pre-checks
    if (
        !cheatState.wide.autoloot ||
        inDungeon ||
        playerDropped ||
        blockAutoLoot ||
        !safeToLootItem ||
        !autolootEnabled
    ) {
        return false;
    }

    // Let ingame pickup run first; overflow can still go to chest.
    context._CollectedStatus = 0;
    gga.DummyNumber4 = 23.34;
    context._customEvent_ItemPickupInTheFirstPlace();

    const isCoin = dropType.includes("COIN");
    const isCard = dropType.startsWith("Cards");

    if (isCard) {
        recycleContextActor(context);
        return true;
    }

    if (isCoin) {
        const moneyKey = cheatConfig.wide.autoloot.moneytochest ? "MoneyBANK" : "Money";
        const currentMoney = gga[moneyKey] || 0;
        gga[moneyKey] = currentMoney + context._DropAmount;
        recycleContextActor(context);
        return true;
    }

    const toChest = cheatConfig.wide.autoloot.itemstochest;
    const zenithFarming = (itemType === "STATUE" || dropType === "Quest110") && cheatConfig.wide.autoloot.zenithfarm;
    const materialFarming = itemType === "MONSTER_DROP" && cheatConfig.wide.autoloot.materialfarm;

    // Move pickup overflow directly to chest, then transfer picked inventory stacks.
    if (toChest && !zenithFarming && !materialFarming) {
        if (context._DropAmount > 0) {
            transferDropRemainderToChest(context);
            if (context._DropAmount === 0) {
                context._CollectedStatus = 1;
            }
        }

        transferItemToChest(dropType);
    }

    // Overflow protection: if items remain (inventory or chest full),
    // we must NOT recycle the actor or the remaining items will be lost forever.
    if (context._DropAmount > 0) {
        context._CollectedStatus = 0; // Reset status so it remains on ground
        return true;
    }

    recycleContextActor(context);
    return true;
}

/**
 * Transfers a specific item type from Inventory to Chest.
 * Handles finding slots, stacking, and locked slots.
 *
 * @param {string} dropType - The internal ID of the item to move.
 */
function transferItemToChest(dropType) {
    const chestOrder = gga.ChestOrder;
    const chestQuantity = gga.ChestQuantity;
    const inventoryOrder = gga.InventoryOrder;
    const itemQuantity = gga.ItemQuantity;
    const lockedSlots = gga.LockedSlots;
    const multiStackLimit = getMultiStackLimit(dropType);

    for (let inventorySlot = 0; inventorySlot < inventoryOrder.length; inventorySlot++) {
        if (inventoryOrder[inventorySlot] !== dropType) continue;
        if (lockedSlots && lockedSlots[inventorySlot]) continue;

        const quantityInSlot = Number(itemQuantity[inventorySlot]) || 0;
        if (quantityInSlot <= 0) {
            inventoryOrder[inventorySlot] = "Blank";
            continue;
        }

        const remainingInSlot = moveAmountToChest(dropType, quantityInSlot, chestOrder, chestQuantity, multiStackLimit);
        itemQuantity[inventorySlot] = remainingInSlot;

        if (remainingInSlot === 0) {
            inventoryOrder[inventorySlot] = "Blank";
            continue;
        }

        // No chest room left for this drop type.
        break;
    }
}

/**
 * Moves the on-ground remainder from a drop directly into chest storage.
 *
 * @param {object} context - The drop context from ActorEvents_44.init.
 */
function transferDropRemainderToChest(context) {
    const chestOrder = gga.ChestOrder;
    const chestQuantity = gga.ChestQuantity;
    const multiStackLimit = getMultiStackLimit(context._DropType);

    if (context._DropAmount <= 0) return;

    context._DropAmount = moveAmountToChest(
        context._DropType,
        context._DropAmount,
        chestOrder,
        chestQuantity,
        multiStackLimit
    );
}

/**
 * Moves an amount of a single item type to chest and returns any remainder.
 */
function moveAmountToChest(dropType, amount, chestOrder, chestQuantity, multiStackLimit) {
    let remaining = Number(amount) || 0;

    while (remaining > 0) {
        const targetChestSlot = findChestSlotForDrop(dropType, chestOrder, chestQuantity, multiStackLimit);
        if (targetChestSlot === -1) break;

        if (chestOrder[targetChestSlot] === "Blank") {
            chestOrder[targetChestSlot] = dropType;
        }

        const currentQuantity = Number(chestQuantity[targetChestSlot]) || 0;
        const transferable = getTransferableChestAmount(remaining, currentQuantity, multiStackLimit);
        if (transferable <= 0) break;

        chestQuantity[targetChestSlot] = currentQuantity + transferable;
        remaining -= transferable;
    }

    return remaining;
}

/**
 * Resolves a chest slot for the given drop type.
 */
function findChestSlotForDrop(dropType, chestOrder, chestQuantity, multiStackLimit) {
    const blankSlot = chestOrder.indexOf("Blank");
    const existingSlot = chestOrder.indexOf(dropType);
    if (multiStackLimit === null || multiStackLimit === undefined) {
        return existingSlot !== -1 ? existingSlot : blankSlot;
    }

    return findMultiStackSlot(dropType, chestOrder, chestQuantity, multiStackLimit, blankSlot);
}

/**
 * Calculates how much can be inserted into the resolved chest slot.
 */
function getTransferableChestAmount(remaining, currentQuantity, multiStackLimit) {
    if (multiStackLimit === null || multiStackLimit === undefined) {
        return remaining;
    }

    const freeSpace = MULTI_STACK_SLOT_LIMIT - currentQuantity;
    if (freeSpace <= 0) return 0;

    return Math.min(remaining, freeSpace);
}

/**
 * Returns max stack count for multiplestack item, or null when item is not configured.
 */
function getMultiStackLimit(dropType) {
    const multiStackItems = cheatConfig.multiplestacks?.items;
    if (!multiStackItems || !multiStackItems.has(dropType)) {
        return null;
    }

    return multiStackItems.get(dropType);
}

/**
 * Finds the best slot for items that allow multiple stacks in the chest.
 */
function findMultiStackSlot(dropType, chestOrder, chestQuantity, maxStacks, blankSlot) {
    let stackCount = 0;
    const maxStackCount = Math.max(Number(maxStacks) || 1, 1);

    for (let i = 0; i < chestOrder.length; i++) {
        if (chestOrder[i] !== dropType) continue;

        stackCount++;
        // Check if stack is full (1.05B limit is standard safe max)
        if ((Number(chestQuantity[i]) || 0) < MULTI_STACK_SLOT_LIMIT) {
            return i;
        }
    }

    if (stackCount >= maxStackCount) {
        return -1;
    }

    return blankSlot;
}

/**
 * Recycles the actor associated with the context.
 */
function recycleContextActor(context) {
    context._DropAmount = 0;
    context._ImageInst = null;
    if (context.actor) {
        behavior.recycleActor(context.actor);
    }
}
