/**
 * W4 - Breeding › Fenceyard
 *
 * Data sources:
 *   gga.Pets[0 to 26]           - the yard's slots, each [mob, gene, power, colour]: the monster's key ("none": empty),
 *                                 its gene (a cList.PetGenes row), its power, and a Shiny one's colour in degrees
 *   gga.PetsStored[n]           - the mobs in storage, the same four values; 3 rows of 12 slots, 4 more a row for each
 *                                 GemItemsPurchased[124]
 *   FenceYardSlots              - how many slots are open: 5, the Fence Extension's levels and 2 per gem shop buy
 *   cList.PetGenes[n][0, 6]     - the gene's name and what it does, in the game's words
 *
 * The yard as the game shows it, 9 slots by 3, each mob standing in its place; a slot opens its mob, gene and power
 * under the yard. Every change writes the slot's four values as one, only while the game still holds what the page shows
 * there; a move writes both its places in one go or neither, as the game's own drag does (it swaps the two), so no mob
 * is lost or doubled.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { Icons } from "../../../assets/icons.js";
import { gga, readCList, readComputed } from "../../../services/api.js";
import { art, artReady, loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { withTooltip } from "../../../components/Tooltip.js";
import { EditableNumberRow } from "../../../components/views/account/EditableNumberRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { SaveState, saveStateClass, useAutoSave } from "../../../components/views/account/autoSave.js";
import { RefreshButton } from "../../../components/views/account/components/AccountPageChrome.js";
import { AccountRow, RowTitles } from "../../../components/views/account/components/AccountRow.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { createBoardEditor } from "../../../components/views/account/components/BoardEditor.js";
import { GamePicture } from "../../../components/views/account/components/GamePicture.js";
import { MobPicture } from "../../../components/views/account/components/MobPicture.js";
import { PersistentAccountListPage } from "../../../components/views/account/components/PersistentAccountListPage.js";
import { PickInPlace } from "../../../components/views/account/components/PickInPlace.js";
import { readMobs } from "../../../components/views/account/mobs.js";
import { ListPanel } from "../../../components/views/account/tabShared.js";
import {
    adjustFormattedIntInput,
    cleanName,
    largeFormatter,
    largeParser,
    oneAtATime,
    resolveNumberInput,
    toInt,
    toNum,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";

const { button, div, span } = van.tags;

const YARD_SLOTS = 27;
const NO_MOB = "none";
const EMPTY = [NO_MOB, 0, 0, 0];
const YARD_CHANGED = "The yard changed. Try again.";
const BREEDER = 4;
const SHINY = 5;
// The game's five Shiny colours, 60 to 300 degrees; it picks one at random as a Shiny mob hatches.
const shinyColour = () => 60 * (1 + Math.floor(Math.random() * 5));

const storageSize = (bought) => 3 * (12 + 4 * bought);
const isMob = (entry) => Boolean(entry) && String(entry[0] ?? NO_MOB) !== NO_MOB;
const listOf = (raw) => toIndexedArray(raw ?? []).map((entry) => toIndexedArray(entry ?? []));

// "When_in_Fence_Yard,_increases_...": the game says so of the genes that work here.
const IN_YARD = /^When in Fence Yard,\s*/i;
const readGenes = async () =>
    toIndexedArray((await readCList("PetGenes")) ?? []).map((raw, index) => {
        const [name, , , , , , text] = toIndexedArray(raw ?? []);
        const does = cleanName(text ?? "", "");
        const here = does.replace(IN_YARD, "");
        return {
            index,
            name: cleanName(name, `Gene ${index}`),
            filler: name === "GeneName",
            works: IN_YARD.test(does),
            does: here.charAt(0).toUpperCase() + here.slice(1),
        };
    });

const FenceyardTab = () => {
    // Changes run one after another, each from what the page shows when its turn comes. A reload waits for them.
    const inTurn = oneAtATime();
    const { loading, error, run } = useAccountLoad({ label: "Fenceyard", busy: inTurn.busy });
    const slots = Array.from({ length: YARD_SLOTS }, () => van.state(EMPTY));
    const powers = slots.map(() => van.state(0));
    const openSlots = van.state(0);
    const stored = van.state([]);
    const storageRoom = van.state(0);
    const genes = van.state([]);
    const worlds = van.state([]);
    const names = new Map();

    // Who stands in each slot: a new token once another mob does, so a change asked for one mob never lands on the next.
    // The page's own change of a slot (`own`, as it is being written) keeps it: a gene and then a power both save.
    const tenants = slots.map(() => ({}));
    const own = new Map();

    const nameOf = (id) => names.get(id) ?? cleanName(id);
    const geneOf = (entry) => genes.val[toInt(entry[1])];
    const geneName = (entry) => geneOf(entry)?.name ?? "";
    const filled = (index) => isMob(slots[index].val);
    const inStorage = () => stored.val.filter(isMob).length;
    // The slots the game has open, and up to the last one that still holds a mob: the game hides those once their slot
    // closes, yet they stay in the save and keep working.
    const shownSlots = () => Math.max(openSlots.val, 1 + slots.reduce((last, _, i) => (filled(i) ? i : last), -1));

    const readYard = async () => {
        const [pets, storage, bought, open] = await Promise.all([
            gga("Pets"),
            gga("PetsStored"),
            gga("GemItemsPurchased[124]"),
            readComputed("breeding", "FenceYardSlots", ["0", 0, 0]),
        ]);
        const yard = listOf(pets);
        // The stills come first, so a mob never pops in after its slot.
        await loadArt("mob", [
            ...new Set(
                yard
                    .slice(0, YARD_SLOTS)
                    .filter(isMob)
                    .map((entry) => String(entry[0]))
            ),
        ]);
        slots.forEach((slot, i) => {
            const next = yard[i]?.length ? yard[i] : EMPTY;
            // The same mob keeps its picture, and a field its draft.
            if (JSON.stringify(next) !== JSON.stringify(slot.rawVal)) {
                if (own.get(i) !== JSON.stringify(next)) tenants[i] = {};
                slot.val = next;
            }
            powers[i].val = toNum(next[2], 0);
        });
        stored.val = listOf(storage);
        storageRoom.val = Math.min(storageSize(toInt(bought, { min: 0 })), stored.val.length);
        openSlots.val = Math.min(YARD_SLOTS, toInt(open, { min: 0 }));
    };

    const load = async () =>
        run(async () => {
            const [nextGenes, nextWorlds] = await Promise.all([readGenes(), readMobs()]);
            genes.val = nextGenes;
            nextWorlds.flat().forEach((mob) => names.set(mob.id, mob.name));
            worlds.val = nextWorlds;
            await readYard();
        });

    /**
     * Writes places of the yard and the storage in one go: `plan()` gives `[path, what the page shows there, next]` for
     * each, or throws why it can't. All of them land, or none does when the game holds something else in one.
     */
    const change = (plan) =>
        inTurn(async () => {
            const writes = plan()
                .filter(([, seen, next]) => JSON.stringify(seen) !== JSON.stringify(next))
                .map(([path, seen, next]) => ({ path, value: next, expect: seen, together: true }));
            if (!writes.length) return { cancelled: true };
            let failed = null;
            try {
                await writeManyVerified(writes);
            } catch (caught) {
                failed = caught;
            }
            // Landed or not, the page shows what the game holds now.
            await readYard().catch(() => {
                if (!failed) throw new Error("Saved, but couldn't read the yard again. Refresh.");
            });
            if (failed?.results?.some((result) => result.error === "changed since")) throw new Error(YARD_CHANGED);
            if (failed) throw failed;
            return {};
        });

    const yardPath = (index) => `Pets[${index}]`;
    const storedPath = (at) => `PetsStored[${at}]`;
    /** `tenant`: who stood in the slot when the player asked. Behind a move, the change leaves the next one alone. */
    const setSlot = (index, next, tenant) =>
        change(() => {
            if (tenant !== tenants[index]) throw new Error(YARD_CHANGED);
            const seen = slots[index].rawVal;
            const entry = next(seen);
            own.set(index, JSON.stringify(entry));
            return [[yardPath(index), seen, entry]];
        }).finally(() => own.delete(index));
    /**
     * The yard's slot and a storage slot trade places, as the game's own drag does. `there` is the mob the player
     * picked: a swap that waited its turn moves that one or, when its place holds another by then, nothing.
     */
    const swap = (index, storageSlot, there = null) =>
        change(() => {
            const at = storageSlot();
            const here = slots[index].rawVal;
            there ??= stored.rawVal[at];
            return [
                [yardPath(index), here, there],
                [storedPath(at), there, here],
            ];
        });
    const freeStorageSlot = () => {
        const at = stored.rawVal.findIndex((entry, i) => i < storageRoom.rawVal && !isMob(entry));
        if (at < 0) throw new Error("Storage is full.");
        return at;
    };

    /**
     * A row's save on a pick; one picked while another saves waits for it. The row takes no `handlers`: only a pick
     * saves, never leaving its search field, which would do the last pick once more.
     */
    const useSlotSave = () => {
        let picked = null;
        const autoSave = useAutoSave({
            capture: () => picked,
            prepare: (task) => (task ? { write: task } : { unchanged: true }),
        });
        return {
            autoSave,
            save: (task) => {
                picked = task;
                return autoSave.save();
            },
        };
    };

    const MobRow = (index) => {
        const { autoSave, save } = useSlotSave();
        const slot = slots[index];
        // Emptied while the game has it closed: nothing goes in where the game doesn't show it.
        const gone = () => index >= openSlots.val && !filled(index);
        const small = (id) => () => GamePicture({ kind: "mob", name: id, shown: { val: true }, box: 40, size: 30 });
        const pick = PickInPlace({
            name: `Slot ${index + 1} mob`,
            look: "row",
            label: () => (filled(index) ? nameOf(slot.val[0]) : "Empty"),
            opener: RowTitles({
                bonus: () => (filled(index) ? nameOf(slot.val[0]) : gone() ? "Empty" : "Put a mob here"),
                name: () =>
                    filled(index) ? "Mob" : gone() ? "This slot isn't open in the game" : "From storage, or a new one",
                note: () =>
                    filled(index) && index >= openSlots.val
                        ? "This slot isn't open in the game. Its mob still works."
                        : "",
            }),
            options: () =>
                gone()
                    ? []
                    : [
                          ...stored.val.flatMap((entry, at) =>
                              isMob(entry)
                                  ? {
                                        id: `stored:${at}`,
                                        label: nameOf(entry[0]),
                                        note: `${geneName(entry)} · Power ${largeFormatter(toNum(entry[2], 0))}`,
                                        art: small(entry[0]),
                                        group: filled(index) ? "Swap with one in storage" : "From storage",
                                    }
                                  : []
                          ),
                          ...worlds.val.flatMap((mobs, w) =>
                              mobs.map((mob) => ({
                                  id: `mob:${mob.id}`,
                                  label: mob.name,
                                  art: small(mob.id),
                                  group: `${filled(index) ? "Change to" : "New"}, World ${w + 1}`,
                              }))
                          ),
                      ],
            picked: () => `mob:${slot.val[0]}`,
            onPick: (id) => {
                const [kind, what] = id.split(":");
                if (kind === "stored") {
                    const mob = stored.rawVal[Number(what)];
                    return save(() => swap(index, () => Number(what), mob));
                }
                const tenant = tenants[index];
                return save(() =>
                    setSlot(
                        index,
                        (entry) => (isMob(entry) ? [what, ...entry.slice(1)] : [what, BREEDER, 1, 0]),
                        tenant
                    )
                );
            },
            disabled: gone,
            search: true,
            // Every mob in storage and in the four worlds.
            limit: 300,
            startOpen: !filled(index),
            panelClass: "row-detail pick-in-place--pictures",
        });
        const row = AccountRow({
            rowClass: () => saveStateClass(autoSave.status.val, autoSave.undo),
            info: pick.opener,
            controls: SaveState(autoSave),
        });
        row.append(pick.panel);
        return row;
    };

    const GeneRow = (index) => {
        const { autoSave, save } = useSlotSave();
        const slot = slots[index];
        const pick = PickInPlace({
            name: `Slot ${index + 1} gene`,
            look: "row",
            label: () => geneName(slot.val),
            opener: RowTitles({
                bonus: () => geneName(slot.val) || "None",
                name: () => (geneOf(slot.val)?.works === false ? "Gene · Does nothing in the Fenceyard" : "Gene"),
            }),
            options: () =>
                [true, false].flatMap((works) =>
                    genes.val
                        .filter((gene) => !gene.filler && gene.works === works)
                        .map((gene) => ({
                            id: String(gene.index),
                            label: gene.name,
                            note: gene.does,
                            group: works ? "Work in the Fenceyard" : "For territories and fights",
                        }))
                ),
            picked: () => String(slot.val[1]),
            onPick: (id) => {
                const gene = Number(id);
                const tenant = tenants[index];
                // Only a Shiny mob has a colour.
                return save(() =>
                    setSlot(
                        index,
                        (entry) => {
                            const [mob, was, power] = entry;
                            if (toInt(was) === gene) return entry;
                            return [mob, gene, power, gene === SHINY ? shinyColour() : 0];
                        },
                        tenant
                    )
                );
            },
            search: true,
            panelClass: "row-detail pick-in-place--notes",
        });
        const row = AccountRow({
            rowClass: () => saveStateClass(autoSave.status.val, autoSave.undo),
            info: pick.opener,
            controls: SaveState(autoSave),
        });
        row.append(pick.panel);
        return row;
    };

    const PowerRow = (index) => {
        // Who the power in the field is for. Typing, Enter and − / + are for the mob on the page; leaving the field only
        // saves what was typed, so a power refused because another mob came never lands on that one.
        let typedFor = null;
        const row = EditableNumberRow({
            valueState: powers[index],
            normalize: (raw) => resolveNumberInput(raw, { formatted: true, min: 0, fallback: null, strict: true }),
            write: async (power) => {
                const tenant = typedFor ?? tenants[index];
                await setSlot(index, ([mob, gene, , colour]) => [mob, gene, power, colour], tenant);
                return power;
            },
            renderInfo: () => RowTitles({ bonus: "Power", name: "For territories and fights" }),
            adjustInput: (raw, delta, now) => adjustFormattedIntInput(raw, delta, now ?? 0, { min: 0 }),
            inputProps: { formatter: largeFormatter, parser: largeParser },
        });
        const node = div(row);
        const meant = (e) =>
            e.type === "input" ||
            /^(Enter|ArrowUp|ArrowDown)$/.test(e.key ?? "") ||
            Boolean(e.target.closest?.(".number-input-btn"));
        for (const type of ["input", "keydown", "click"])
            node.addEventListener(type, (e) => meant(e) && (typedFor = tenants[index]), true);
        return node;
    };

    const ToStorage = (index) => {
        const { autoSave, save } = useSlotSave();
        const full = () => !stored.val.some((entry, at) => at < storageRoom.val && !isMob(entry));
        return div(
            { class: "yard-storage" },
            SaveState(autoSave),
            span(
                { hidden: () => !filled(index) },
                ActionButton({
                    label: () => (full() ? "Storage is full" : "Move to storage"),
                    status: autoSave.status,
                    disabled: full,
                    keepEnabled: true,
                    onClick: () => (autoSave.isBusy() ? undefined : save(() => swap(index, freeStorageSlot))),
                })
            )
        );
    };

    const editor = createBoardEditor({
        id: "fenceyard-editor",
        title: (index) => `Slot ${index + 1}`,
        tool: ToStorage,
        row: (index) => {
            // The pick lists' pictures, the first time a slot opens.
            void loadArt("mob", [...worlds.val.flat().map((mob) => mob.id), ...stored.val.map((entry) => entry[0])]);
            const ofMob = (row) => div({ class: "yard-editor__part", hidden: () => !filled(index) }, row);
            return div(
                { class: "yard-editor" },
                div({ class: "yard-editor__part" }, MobRow(index)),
                ofMob(GeneRow(index)),
                ofMob(PowerRow(index))
            );
        },
    });

    const Slot = (index) => {
        const slot = slots[index];
        let picture = null;
        const closed = () => index >= openSlots.val;
        const says = () => {
            const entry = slot.val;
            return isMob(entry)
                ? `${nameOf(entry[0])}, ${geneName(entry)}, power ${largeFormatter(toNum(entry[2], 0))}`
                : "Empty";
        };
        const node = button(
            {
                ...editor.squareProps(index),
                class: () =>
                    [
                        "yard-slot",
                        filled(index) ? "is-filled" : "is-empty",
                        closed() && "is-closed",
                        editor.picked.val === index && "is-open",
                    ]
                        .filter(Boolean)
                        .join(" "),
                hidden: () => index >= shownSlots(),
                // A closed slot between two that hold a mob keeps its place and can't be used.
                disabled: () => closed() && !filled(index),
                "aria-label": () => `Slot ${index + 1}: ${says()}`,
                onmouseenter: () => picture?.play(),
                onmouseleave: () => picture?.stop(),
            },
            () => {
                const entry = slot.val;
                if (!isMob(entry)) {
                    picture = null;
                    return span({ class: "yard-slot__mob yard-slot__plus", "aria-hidden": "true" }, Icons.Plus());
                }
                // Without its picture the mob's name stands in its place, until the picture is in.
                const drawn = art.get(`mob:${entry[0]}`);
                if (!drawn) void artReady.val;
                picture = drawn ? MobPicture(String(entry[0]), 58) : null;
                const colour = toInt(entry[1]) === SHINY ? toNum(entry[3], 0) : 0;
                return span(
                    { class: "yard-slot__mob", style: `--mob-hue: ${colour}deg` },
                    picture?.box ?? span({ class: "yard-slot__name" }, nameOf(entry[0]))
                );
            },
            span({ class: "yard-slot__gene" }, () => (filled(index) ? geneName(slot.val) : ""))
        );
        withTooltip(
            node,
            () => `${nameOf(slot.val[0])} · Power ${largeFormatter(toNum(slot.val[2], 0))}`,
            "top",
            () => filled(index) && editor.picked.val !== index
        );
        return node;
    };

    load();

    const usedSlots = () => slots.filter((_, i) => filled(i)).length;
    return PersistentAccountListPage({
        rootClass: "tab-container scroll-container",
        title: "Fenceyard",
        description: "The mobs roaming in the Fenceyard. Pick one to change it, or an empty slot to put one in.",
        total: () =>
            span(
                { class: "amount-left" },
                `${usedSlots()} of ${openSlots.val} slots used · ${inStorage()} of ${storageRoom.val} in storage`
            ),
        actions: RefreshButton({ onRefresh: load, disabled: () => loading.val }),
        state: { loading, error },
        loadingText: "Reading the Fenceyard",
        errorTitle: "Couldn't read the Fenceyard",
        initialWrapperClass: "account-list",
        body: div(
            { class: "account-list account-list--tabbed" },
            ListPanel({
                body: editor.wrap(
                    div(
                        { class: "yard", role: "group", "aria-label": "Fenceyard" },
                        ...slots.map((_, index) => Slot(index))
                    )
                ),
            })
        ),
    });
};

export default definePage({
    id: "w4.breeding.fenceyard",
    world: 4,
    system: "Breeding",
    tab: "Fenceyard",
    description: "The mobs in the Fenceyard: which mob, its gene and its power.",
    keywords: ["Fence yard", "Breeder", "Shiny", "Mob storage"],
    component: FenceyardTab,
});
