/**
 * W5 - Slab
 *
 * Data sources:
 *   gga.Cards[1]        - the items the Slab has registered
 *   gga.GreenStacks     - the items greenstacked (the game shows them on the Slab: "Added greenstack display to Slab")
 *   cList.SlabItemSort  - every item, in the Slab's order, also ones whose update isn't out yet: those (what Storage
 *                         can't add either) are left away, unless a list has one already
 *
 * One page, two tabs: the Slab's registrations and the Greenstacks, every item's own picture in the Slab's order, dark
 * while it is missing. The game holds each as one list of items, so one switch writes the whole list, read again first.
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { cleanName, writeVerified } from "../../../components/views/account/accountShared.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";

const TABS = [
    {
        id: "slab",
        label: "Slab",
        path: "Cards[1]",
        words: ["Registered", "Missing"],
        all: { on: "Register all", did: "registered", off: { label: "Unregister all", verb: "Unregister" } },
        keywords: ["Item Registration", "Registered Items", "Register"],
        listOf: (raw) =>
            toIndexedArray(raw)
                .map((itemId) => String(itemId ?? "").trim())
                .filter(Boolean),
    },
    {
        id: "greenstacks",
        label: "Greenstacks",
        path: "GreenStacks",
        words: ["Greenstacked", "Missing"],
        all: { on: "Greenstack all", did: "greenstacked", off: { label: "Clear all", verb: "Clear" } },
        keywords: ["Greenstack", "Greenstacks", "Green stack"],
        listOf: (raw) => {
            if (!Array.isArray(raw)) throw new Error("The Greenstack list looks wrong. Refresh.");
            return raw;
        },
    },
];

const readList = async ({ label, path, listOf }) => {
    const raw = await gga(path);
    if (raw === null || raw === undefined) throw new Error(`Couldn't read the ${label} list. Refresh.`);
    return listOf(raw);
};

/** Puts items in the game's list, or takes them out; what the game added to it meanwhile stays. */
const setItems = async (tab, itemIds, isIn) => {
    const list = await readList(tab);
    const [has, asked] = [new Set(list), new Set(itemIds)];
    const next = isIn
        ? list.concat(itemIds.filter((itemId) => !has.has(itemId)))
        : list.filter((itemId) => !asked.has(itemId));
    if (next.length === list.length) return;
    try {
        await writeVerified(tab.path, next);
    } catch (caught) {
        // One value (the whole list): it landed or it didn't, and reading it again says which.
        const now = await readList(tab).catch(() => {
            throw new Error("Not checked. Refresh.");
        });
        const holds = new Set(now);
        if (!itemIds.every((itemId) => holds.has(itemId) === isIn)) throw caught;
    }
};

const readItems = async () => {
    const ids = toIndexedArray((await readCList("SlabItemSort")) ?? [])
        .map((itemId) => String(itemId ?? "").trim())
        .filter(Boolean);
    if (!ids.length) throw new Error("Couldn't read the Slab items.");
    const itemIds = [...new Set(ids)];
    const [definitions, known] = await Promise.all([
        readGgaEntries("ItemDefinitionsGET.h", itemIds, ["displayName"]),
        readComputed("storage", "items"),
    ]);
    const notOut = new Set(known.filter(({ out }) => !out).map(({ item }) => item));
    return itemIds.map((itemId) => ({
        itemId,
        name: cleanName(definitions[itemId]?.displayName, itemId),
        isOut: !notOut.has(itemId),
    }));
};

const Slab = () =>
    UpgradesPage({
        title: "Slab",
        description: "Which items the Slab has registered, and which you've greenstacked.",
        page: "w5.slab",
        what: "Item",
        word: (n) => `item${n === 1 ? "" : "s"}`,
        tabs: TABS.map(({ id, label }) => ({ id, label })),
        read: async () => {
            const [items, ...lists] = await Promise.all([readItems(), ...TABS.map(readList)]);
            return TABS.map((tab, i) => {
                const { id, path, words, all } = tab;
                const has = new Set(lists[i]);
                return {
                    id,
                    tab: id,
                    missing: "Missing only",
                    flip: {
                        ...all,
                        write: async (things, isIn) => {
                            await setItems(
                                tab,
                                things.map(({ itemId }) => itemId),
                                isIn
                            );
                        },
                    },
                    things: items
                        .filter(({ itemId, isOut }) => isOut || has.has(itemId))
                        .map(({ itemId, name }) => ({
                            id: `${id}-${itemId}`,
                            itemId,
                            name,
                            picture: `item:${itemId}`,
                            on: {
                                label: words[0],
                                off: words[1],
                                path,
                                value: has.has(itemId),
                                write: (isIn) => setItems(tab, [itemId], isIn),
                            },
                        })),
                };
            });
        },
    });

export default definePage({
    id: "w5.slab",
    world: 5,
    system: "Slab",
    description: "Slab registrations and Greenstacks.",
    tabs: TABS.map(({ id, label, keywords }) => ({ id, label, keywords })),
    component: Slab,
});
