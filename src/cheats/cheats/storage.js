/**
 * Inventory bags and storage chests: use one without the item, or switch it off again (#527, see
 * helpers/storageSlots.js), and change what the chest or an inventory holds: add an item, or empty, undo, fill and change
 * one slot. Both commands have the same. A bag or slot is the character in play's, or the one named last
 * (`bags on InvBag5 Name`, `bags add StoneW1 5 Name`): Account > Storage names the character it shows.
 */

import { defineCheat } from "../core/registration.js";
import {
    addStorageItem,
    changeSlotItem,
    dropStorageItem,
    fillSlot,
    openSlots,
    removeSlotItem,
    storageItems,
    storageStatus,
    undoRemove,
    useAllStorage,
    useStorageItem,
} from "../helpers/storageSlots.js";

const STORAGE = [
    { name: "bags", one: "bag", example: "InvBag5", all: "Use every inventory bag on every character" },
    { name: "chests", one: "chest", example: "InvStorage12", all: "Use every storage chest" },
];

const slotCount = (count) => `${count} slot${count === 1 ? "" : "s"}`;

for (const { name, one, example, all } of STORAGE) {
    const suggestions = (command) => () =>
        storageItems(name).map((row) => ({
            value: `${name} ${command} ${row.item}`,
            message: `${row.name} (${slotCount(row.slots)})`,
        }));
    const itemOf = ([, item, ...character], command) => {
        if (!item) throw new Error(`Say which ${one}, like ${name} ${command} ${example}`);
        return [item, character.join(" ") || undefined];
    };
    // `character`: whose inventory, the one in play when not given.
    const sizeNow = (character) => {
        const { size, uncapped = size } = storageStatus(character)[name];
        const where = name === "bags" ? "Inventory" : "Chest";
        return `${where}: ${slotCount(size)}${uncapped > size ? ` (${uncapped} without the game's cap)` : ""}.`;
    };

    const place = name === "bags" ? "an inventory" : "the chest";
    const whose = name === "bags" ? " [character]" : "";

    defineCheat({
        name,
        category: "Unlocks",
        message: `inventory ${name}`,
        registerParent: false,
        subcheats: [
            {
                name: "all",
                message: all,
                fn: () => {
                    const added = useAllStorage(name);
                    return `${added ? `${added} used.` : `Every ${one} is already used.`} ${sizeNow()}`;
                },
            },
            {
                name: "on",
                message: `Use one ${one}. Usage: ${name} on [${one}]${whose}`,
                needsParam: true,
                suggestions: suggestions("on"),
                fn: (params) => {
                    const [item, character] = itemOf(params, "on");
                    return `${useStorageItem(name, item, character)} used. ${sizeNow(character)}`;
                },
            },
            {
                name: "off",
                message: `Un-use one ${one}. Its items move to free slots. Usage: ${name} off [${one}]${whose}`,
                needsParam: true,
                suggestions: suggestions("off"),
                fn: (params) => {
                    const [item, character] = itemOf(params, "off");
                    return `${dropStorageItem(name, item, character)} switched off. ${sizeNow(character)}`;
                },
            },
            {
                name: "add",
                message: `Add an item to ${place}. Usage: ${name} add [item] [amount]${whose}`,
                needsParam: true,
                fn: ([, item, amount = "1", ...character]) => {
                    if (!item) throw new Error(`Say which item, like ${name} add StoneW1 5`);
                    const added = addStorageItem(name, item, Number(amount), character.join(" ") || undefined);
                    return `Added ${Number(amount).toLocaleString("en-US")} ${added.name} to ${added.where}.`;
                },
            },
            // The slot numbers count from 1, as the page does.
            {
                name: "remove",
                message: `Take the item out of one slot of ${place}. Usage: ${name} remove [slot] [item]${whose}`,
                needsParam: true,
                fn: ([, slot, item, ...character]) => {
                    if (!item) throw new Error(`Say which slot and what's in it, like ${name} remove 5 StoneW1`);
                    const from = removeSlotItem(name, Number(slot) - 1, item, character.join(" ") || undefined);
                    return `${from.name} removed from ${from.where}. ${name} undo puts it back.`;
                },
            },
            {
                name: "undo",
                message: "Put back the item removed last, with its amount and stats",
                // The page says which one (storageSlots' `undo`), so it never puts back another.
                fn: ([, id]) => {
                    const back = undoRemove(id ? Number(id) : undefined);
                    return `${back.name} is back in slot ${back.slot + 1} of ${back.where}.`;
                },
            },
            {
                name: "fill",
                message: `Put an item in one empty slot of ${place}. Usage: ${name} fill [slot] [item] [amount]${whose}`,
                needsParam: true,
                fn: ([, slot, item, amount = "1", ...character]) => {
                    if (!item) throw new Error(`Say which slot and item, like ${name} fill 5 StoneW1 10`);
                    const to = fillSlot(name, Number(slot) - 1, item, Number(amount), character.join(" ") || undefined);
                    return `Added ${Number(amount).toLocaleString("en-US")} ${to.name} to ${to.where}.`;
                },
            },
            {
                name: "change",
                message: `Put another item in the place of the one in a slot of ${place}. Usage: ${name} change [slot] [item] [new item] [amount]${whose}`,
                needsParam: true,
                fn: ([, slot, item, next, amount = "1", ...character]) => {
                    if (!next)
                        throw new Error(
                            `Say which slot, what's in it and what goes in, like ${name} change 5 StoneW1 Copper 10`
                        );
                    const of = character.join(" ") || undefined;
                    const to = changeSlotItem(name, Number(slot) - 1, item, next, Number(amount), of);
                    return `${to.from} changed to ${Number(amount).toLocaleString("en-US")} ${to.name} in ${to.where}. ${name} undo puts it back.`;
                },
            },
            {
                name: "sizes",
                message: `Work out the sizes again after the used ${name} changed (the Storage page runs this)`,
                fn: () => {
                    openSlots();
                    return sizeNow();
                },
            },
            {
                name: "status",
                message: `Show which ${name} are used`,
                fn: () => {
                    const rows = storageStatus()[name].items.map(
                        (row) => `${row.item}, ${row.name}, ${slotCount(row.slots)}, ${row.used ? "used" : "not used"}`
                    );
                    return [sizeNow(), ...rows].join("\n");
                },
            },
        ],
    });
}
