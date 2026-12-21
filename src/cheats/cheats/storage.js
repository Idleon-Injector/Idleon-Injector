/**
 * Inventory bags and storage chests: use one without the item, or switch it off again (#527, see
 * helpers/storageSlots.js), and add an item to the chest or an inventory. Both commands have the same five: all, on, off,
 * add and status. A bag is the character in play's, or the one named after it (`bags on InvBag5 Name`,
 * `bags add StoneW1 5 Name`): Account > Storage names the character it shows.
 */

import { defineCheat } from "../core/registration.js";
import {
    addStorageItem,
    dropStorageItem,
    storageItems,
    storageStatus,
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
                message: `Use one ${one}. Usage: ${name} on [${one}]${name === "bags" ? " [character]" : ""}`,
                needsParam: true,
                suggestions: suggestions("on"),
                fn: (params) => {
                    const [item, character] = itemOf(params, "on");
                    return `${useStorageItem(name, item, character)} used. ${sizeNow(character)}`;
                },
            },
            {
                name: "off",
                message: `Un-use one ${one}. Its items move to free slots. Usage: ${name} off [${one}]${
                    name === "bags" ? " [character]" : ""
                }`,
                needsParam: true,
                suggestions: suggestions("off"),
                fn: (params) => {
                    const [item, character] = itemOf(params, "off");
                    return `${dropStorageItem(name, item, character)} switched off. ${sizeNow(character)}`;
                },
            },
            {
                name: "add",
                message: `Add an item to ${name === "bags" ? "an inventory" : "the chest"}. Usage: ${name} add [item] [amount]${
                    name === "bags" ? " [character]" : ""
                }`,
                needsParam: true,
                fn: ([, item, amount = "1", ...character]) => {
                    if (!item) throw new Error(`Say which item, like ${name} add StoneW1 5`);
                    const added = addStorageItem(name, item, Number(amount), character.join(" ") || undefined);
                    return `Added ${Number(amount).toLocaleString("en-US")} ${added.name} to ${added.where}.`;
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
