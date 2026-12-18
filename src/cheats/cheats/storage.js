/**
 * Inventory bags and storage chests: use one without the item, or switch it off again (#527, see
 * helpers/storageSlots.js). Both commands have the same four: all, on, off and status. A bag is the character in play's,
 * or the one named after it (`bags on InvBag5 Name`): Account > Storage names the character it shows.
 */

import { defineCheat } from "../core/registration.js";
import {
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
