/**
 * W4 - Cape Vine
 *
 * Reverse-engineered from:
 *   gga.Spelunk[54] - cape ids on the vine, in vine order
 *   gga.Cards[1] - slab history item ids
 *   gga.OptionsListAccount[669] - Golden Vine milestones bought
 *   readComputed("stuff2", "GoldCapeVinesOwned") - Golden Vines owned, as the game counts them
 *   gga.ItemDefinitionsGET.h - item definitions map
 *
 * Golden Vines owned (game v146) = 1 + OLA[669] + 3 * ban_o (Cathie pack) + Event Shop item 69; the first that many
 * vine slots are golden. The page edits only OLA[669], so everything else in the game's count is its floor.
 * Eligible capes match the game's vine scan: typeGen === "aCape", lvReqToCraft !== 69420,
 * never "EquipmentCape1" (Lava Wings, the dev cape, which flags non-dev saves).
 *
 * The Golden Vines, then every cape with an On vine switch (Lumi's agreed design, now as pictures), in the game's item
 * order so a flip never moves one. Adding never touches the Slab; taking a cape off also takes it off the Slab, or the
 * game puts it back when Cathie's menu opens.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readComputed, readGgaEntries } from "../../../services/api.js";
import { cleanName, itemKeys, unwrapH, writeVerified } from "../../../components/views/account/accountShared.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { toIndexedArray } from "../../../utils/index.js";

const VINE_PATH = "Spelunk[54]";
const SLAB_HISTORY_PATH = "Cards[1]";
const MILESTONES_PATH = "OptionsListAccount[669]";
const ITEM_DEFS_PATH = "ItemDefinitionsGET.h";
const DEV_CAPE_ID = "EquipmentCape1";

const readIdList = async (path, label) => {
    const raw = await gga(path);
    if (!raw || typeof raw !== "object") throw new Error(`Couldn't read the ${label}. Enter the game and refresh.`);
    return toIndexedArray(raw)
        .map((entry) => String(entry ?? "").trim())
        .filter((entry) => entry.length > 0);
};

const readVine = () => readIdList(VINE_PATH, "cape vine");

const readMilestones = async () => {
    const raw = await gga(MILESTONES_PATH);
    // Untouched account options read as 0, null, undefined, or "".
    const value = raw === null || raw === undefined || raw === "" ? 0 : Number(raw);
    if (!Number.isInteger(value) || value < 0) throw new Error(`Unexpected Golden Vine milestone value: ${raw}`);
    return value;
};

// "EquipmentCape12" sorts after "EquipmentCape2": the game's own item order.
const itemNumber = (itemId) => Number(/\d+$/.exec(itemId)?.[0] ?? 0);

// The capes the vine takes, of the game's items.
const capesOf = (defs) =>
    Object.entries(defs)
        .map(([itemId, raw]) => ({ itemId, def: unwrapH(raw) }))
        .filter(
            ({ itemId, def }) =>
                itemId !== DEV_CAPE_ID && def?.typeGen === "aCape" && Number(def?.lvReqToCraft) !== 69420
        )
        .map(({ itemId, def }) => ({
            itemId,
            name: cleanName(def.displayName || itemId, "", { stripMarker: true }),
        }))
        .sort((a, b) => itemNumber(a.itemId) - itemNumber(b.itemId));

// Only the capes, and what decides about them: the game's whole item table is most of a megabyte.
// Capes count from 0.
const CAPE_KEYS = ["EquipmentCape0", ...itemKeys("EquipmentCape")];
const readCapes = async () =>
    capesOf(await readGgaEntries(ITEM_DEFS_PATH, CAPE_KEYS, ["displayName", "typeGen", "lvReqToCraft"]));

const CapeVineTab = () => {
    const vineIds = van.state([]);
    // Golden Vines that don't come from milestones: the free one, the Cathie pack's 3, the Event Shop's.
    const otherVines = van.state(1);
    const vineIndex = van.derive(() => new Map(vineIds.val.map((itemId, index) => [itemId, index]).reverse()));
    const onVine = (itemId) => vineIndex.val.has(itemId);

    // Each change starts from the vine the game holds (the page runs them one at a time), and the page shows the vine
    // after it: what the write put there at once, then what a read finds. A read that fails after a write that landed
    // says so at the switch.
    const change = async (task) => {
        let failed = null;
        try {
            await task(await readVine());
        } catch (caught) {
            failed = caught;
        }
        try {
            vineIds.val = await readVine();
        } catch {
            if (!failed) throw new Error("Saved, but couldn't read the vine again. Refresh.");
        }
        if (failed) throw failed;
    };

    const addCapes = (itemIds) =>
        change(async (vine) => {
            const toAdd = itemIds.filter((itemId) => !vine.includes(itemId));
            if (!toAdd.length) return;
            // The whole list in one write, so its change log holds the old list for Undo.
            const nextVine = [...vine, ...toAdd];
            await writeVerified(VINE_PATH, nextVine);
            vineIds.val = nextVine;
        });

    // The Slab first: the game puts a cape from the Slab back on the vine when Cathie's menu opens. If the vine write
    // then fails, the cape still shows on the vine and flipping it off again finishes the job.
    const removeCape = (itemId) =>
        change(async (vine) => {
            const slab = await readIdList(SLAB_HISTORY_PATH, "Slab");
            const nextSlab = slab.filter((entry) => entry !== itemId);
            if (nextSlab.length !== slab.length) await writeVerified(SLAB_HISTORY_PATH, nextSlab);
            const nextVine = vine.filter((entry) => entry !== itemId);
            if (nextVine.length === vine.length) return;
            await writeVerified(VINE_PATH, nextVine);
            vineIds.val = nextVine;
        });

    const read = async ({ held }) => {
        const [capes, vine, milestones, owned] = await Promise.all([
            readCapes(),
            readVine(),
            readMilestones(),
            readComputed("stuff2", "GoldCapeVinesOwned", [0, 0]),
        ]);
        if (!Number.isInteger(owned) || owned < 1 + milestones)
            throw new Error(`Unexpected Golden Vines count: ${owned}`);
        otherVines.val = owned - milestones;
        vineIds.val = vine;
        // The first capes on the vine hang on its golden ones.
        const isGolden = (itemId) => vineIndex.val.get(itemId) < held("golden", "owned");
        return [
            {
                id: "vine",
                small: true,
                things: [
                    {
                        id: "golden",
                        name: "Golden Vines",
                        picture: "item:EquipmentCape14",
                        lines: ["The first capes on the vine hang on them."],
                        fields: [
                            {
                                key: "owned",
                                label: "Vines",
                                path: MILESTONES_PATH,
                                value: owned,
                                min: () => otherVines.val,
                                max: capes.length,
                                write: async (next) => {
                                    await writeVerified(MILESTONES_PATH, next - otherVines.val);
                                    return next;
                                },
                            },
                        ],
                    },
                ],
            },
            {
                id: "capes",
                label: "Capes",
                columns: [6, 5, 4],
                // Adding only puts capes on.
                flip: {
                    on: "Add all",
                    did: "on the vine",
                    write: async (things) => {
                        await addCapes(things.map(({ id }) => id));
                        return things;
                    },
                },
                things: capes.map(({ itemId, name }) => ({
                    id: itemId,
                    name,
                    picture: `item:${itemId}`,
                    // Its line is kept, so no row grows once a cape in it hangs on a golden vine.
                    note: () => (isGolden(itemId) ? "Golden" : "\u00a0"),
                    on: {
                        label: "On vine",
                        off: "Off vine",
                        path: VINE_PATH,
                        is: () => onVine(itemId),
                        note: () => (onVine(itemId) ? "Off takes it off your Slab too." : ""),
                        write: (on) => (on ? addCapes([itemId]) : removeCape(itemId)),
                        takesMore: true, // off takes a cape off the Slab that was there before
                    },
                })),
            },
        ];
    };

    return UpgradesPage({
        title: "Cape Vine",
        description: "Capes on Cathie's vine. Taking one off also takes it off your Slab.",
        what: "Cape",
        word: (n) => `cape${n === 1 ? "" : "s"}`,
        read,
    });
};

// Its lines, for the menu's search.
const lines = async () => (await readCapes()).map(({ name }) => [name]);

export default definePage({
    id: "w4.capevine",
    world: 4,
    system: "Cape Vine",
    description: "Add or remove capes on the Cape Vine.",
    keywords: ["Cathie", "Golden Vine", "Capes"],
    lines,
    component: CapeVineTab,
});
