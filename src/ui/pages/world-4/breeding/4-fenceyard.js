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
import { labelOf, withAction } from "../../../services/changeLog.js";
import { shownBySearch } from "../../../menu/pageSearch.js";
import { toIndexedArray } from "../../../utils/index.js";
import { EditableNumberRow } from "../../../components/views/account/EditableNumberRow.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { SaveState, saveStateClass, useAutoSave } from "../../../components/views/account/autoSave.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { GamePicture, loadPictures } from "../../../components/views/account/components/GamePicture.js";
import { MobPicture } from "../../../components/views/account/components/MobPicture.js";
import { PickInPlace } from "../../../components/views/account/components/PickInPlace.js";
import {
    ACCOUNT,
    notSaved,
    pictureIn,
    PressHead,
    PressSide,
    PressTile,
    usePress,
} from "../../../components/views/account/components/PressPage.js";
import {
    BigPicture,
    BoxGrid,
    PressAllLine,
    PressBlank,
    PressFrame,
    PressList,
    PressRest,
    SetAllLevels,
    useFailures,
    useTiles,
} from "../../../components/views/account/components/PressParts.js";
import { readMobs } from "../../../components/views/account/mobs.js";
import {
    adjustFormattedIntInput,
    cleanName,
    largeFormatter,
    largeParser,
    oneAtATime,
    resolveNumberInput,
    toInt,
    toNum,
    useWriteStatus,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";

const { div, span } = van.tags;

const YARD_SLOTS = 27;
/** As the game's yard: nine to a line where there is room, every mob in the same box. */
const YARD = { per: 9, box: [92, 92], atLeast: 104 };
const MOB_SIZE = 64;
const mobWord = (n) => (n === 1 ? "mob" : "mobs");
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

// The game says of each gene where it works: the list's headings, so the lines under them needn't.
const PLACES = [
    ["In the Fenceyard", /^When in Fence Yard,\s*/i],
    ["In combat", /^When in combat,\s*/i],
    ["While foraging", /^When foraging,\s*/i],
    ["No bonus", /^No bonus[.,]\s*/i],
];
const IN_YARD = PLACES[0][0];
// The game's longer turns of phrase, shorter: its numbers stay its own, and a line it words anew shows as it is.
const SHORTER = [
    [/\bMob(s?)\b/g, "mob$1"],
    [/all mobs (?:on the team )?contribute (\S+) more Foraging Speed/i, "all mobs forage $1 as fast"],
    [/this mob contributes (\S+) (?:more )?Foraging Speed/i, "forages $1 as fast"],
    [
        /the mobs in the territory above and below contribute (\S+) Foraging Speed/i,
        "mobs in the territories above and below forage $1 as fast",
    ],
    [/if there aren't two mobs of the same type/i, "if no two are of the same type"],
    [/at least one Forager type \(the Green Leaf type\) mob/i, "a Forager"],
    [/this mob has (\S+) hp\. Big borger, big health\. @ When foraging, forages/i, "$1 HP. Forages"],
    [
        /randomly lays eggs which can be picked up and will appear in your incubator\. Egg laying time takes MANY hours, .* wait\./i,
        "lays eggs for your incubator. Takes many hours, and they wait until you visit the yard.",
    ],
    [
        /(\S+) chance to not reset trekking progress when claiming, essentially giving you FREE SPICE! Multiple converter mobs won't stack\./i,
        "$1 chance to keep the progress when claiming. Doesn't stack.",
    ],
    [
        /@ WARNING: Placing this mob in a territory will reset that territory's trekking progress\./i,
        "Placing it resets the territory's progress.",
    ],
    [/(?:the )?(Breedability Multiplier|Shiny Passive Bonus) of this mob species/i, "this mob's $1"],
    [/the mob in front of this one has ability reset/i, "the mob in front has its ability reset"],
    [/if mob is in Fence Yard before the start of the day/i, "if it is in the yard before the day starts"],
    [/^there is an? /i, ""],
];
const inShort = (text) => {
    const short = SHORTER.reduce((words, [from, to]) => words.replace(from, to), text);
    return short.charAt(0).toUpperCase() + short.slice(1);
};
const readGenes = async () =>
    toIndexedArray((await readCList("PetGenes")) ?? []).map((raw, index) => {
        const [name, , , , , , text] = toIndexedArray(raw ?? []);
        const does = cleanName(text ?? "", "");
        const [place, start] = PLACES.find(([, words]) => words.test(does)) ?? ["More genes", ""];
        return {
            index,
            name: cleanName(name, `Gene ${index}`),
            filler: name === "GeneName",
            place,
            works: place === IN_YARD,
            does: inShort(does.replace(start, "")),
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
            void loadPictures(
                "gene",
                nextGenes.filter((gene) => !gene.filler).map((gene) => String(gene.index)),
                genePictures
            );
            nextWorlds.flat().forEach((mob) => names.set(mob.id, mob.name));
            worlds.val = nextWorlds;
            await readYard();
            // Once, with the first mobs: the right side keeps the room they need.
            makeTiles({
                key: YARD_SLOTS,
                side,
                ids: slots.map((_, index) => index),
                make: () => yard.replaceChildren(BoxGrid(YARD, ...slots.map((_, index) => tile(index)))),
            });
        });

    /** For History: the mob that stands there now, or what of it changed. A storage slot only goes along with the yard's. */
    const saysOf = (path, [was, gene], [mob, nextGene]) => {
        if (path.startsWith("PetsStored")) return { beside: true };
        if (was !== mob) return null;
        const word = (entry) =>
            gene === nextGene ? `Power ${largeFormatter(toNum(entry?.[2], 0))}` : geneName(entry ?? EMPTY);
        return { name: nameOf(mob), picture: `mob:${mob}`, word };
    };
    /**
     * Writes places of the yard and the storage in one go: `plan()` gives `[path, what the page shows there, next]` for
     * each, or throws why it can't. All of them land, or none does when the game holds something else in one.
     */
    const change = (plan) =>
        inTurn(async () => {
            const writes = plan()
                .filter(([, seen, next]) => JSON.stringify(seen) !== JSON.stringify(next))
                .map(([path, seen, next]) => ({
                    path,
                    value: next,
                    expect: seen,
                    together: true,
                    says: saysOf(path, seen, next),
                }));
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
    /**
     * `asked`: the slots, each with its `tenant`, who stood in it when the player asked. Behind a move, the change
     * leaves the next one alone.
     */
    const setSlots = (asked, next) =>
        change(() =>
            asked.map(({ index, tenant }) => {
                if (tenant !== tenants[index]) throw new Error(YARD_CHANGED);
                const seen = slots[index].rawVal;
                const entry = next(seen, index);
                own.set(index, JSON.stringify(entry));
                return [yardPath(index), seen, entry];
            })
        ).finally(() => asked.forEach(({ index }) => own.delete(index)));
    const setSlot = (index, next, tenant) => setSlots([{ index, tenant }], next);
    /** The slot's mob with another gene. Only a Shiny mob has a colour. */
    const withGene = (gene) => (entry) => {
        const [mob, was, power] = entry;
        return toInt(was) === gene ? entry : [mob, gene, power, gene === SHINY ? shinyColour() : 0];
    };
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

    const press = usePress({ want: (ids) => loadArt("mob", ids), whose: ACCOUNT });
    const failures = useFailures(press);
    // Emptied while the game has it closed: nothing goes in where the game doesn't show it.
    const closed = (index) => index >= openSlots.val;
    const gone = (index) => closed(index) && !filled(index);
    // Only a Shiny mob has a colour of its own.
    const hue = (entry) => (toInt(entry[1]) === SHINY ? toNum(entry[3], 0) : 0);
    const genePicks = () =>
        [...PLACES.map(([place]) => place), "More genes"].flatMap((place) =>
            genes.val
                .filter((gene) => !gene.filler && gene.place === place)
                .map((gene) => ({
                    id: String(gene.index),
                    label: gene.name,
                    note: gene.does,
                    art: () => genePicture(gene.index, 44),
                    group: place,
                }))
        );
    const genePictures = van.state(false);
    const genePicture = (index, size) =>
        GamePicture({ kind: "gene", name: String(index), shown: genePictures, box: size, size });
    // The gene as its opener shows it: its picture and its name.
    const geneNow = (index) => () =>
        span({ class: "yard-gene__now" }, genePicture(index(), 22), genes.val[index()]?.name || "None");
    const GENE_PICK = {
        options: genePicks,
        search: true,
        placeholder: "Search genes",
        panelClass: "press-items",
    };

    // ---- The right side: the pressed slot ----
    const saves = slots.map(() => van.state([]));
    const detail = (index) => {
        const slot = slots[index];
        // The pick lists' pictures, the first time a slot opens.
        void loadArt("mob", [...worlds.val.flat().map((mob) => mob.id), ...stored.val.map((entry) => entry[0])]);
        const forMob = useSlotSave();
        const forGene = useSlotSave();
        // Its own, so a move asked for while a pick saves waits its turn instead of being lost.
        const forMove = useSlotSave();
        saves[index].val = [forMob.autoSave, forGene.autoSave, forMove.autoSave];
        const small = (id) => () => GamePicture({ kind: "mob", name: id, shown: { val: true }, box: 44, size: 36 });
        const mob = PickInPlace({
            name: `Slot ${index + 1} mob`,
            label: () => (filled(index) ? nameOf(slot.val[0]) : "Empty"),
            opener: () => (filled(index) ? "Change mob" : "Pick a mob"),
            openerClass: "account-btn",
            placeholder: "Search mobs",
            options: () =>
                gone(index)
                    ? []
                    : [
                          ...stored.val.flatMap((entry, at) =>
                              isMob(entry)
                                  ? {
                                        id: `stored:${at}`,
                                        label: nameOf(entry[0]),
                                        note: `${geneName(entry)} · Power ${largeFormatter(toNum(entry[2], 0))}`,
                                        art: small(entry[0]),
                                        group: filled(index) ? "Swap with storage" : "From storage",
                                    }
                                  : []
                          ),
                          ...worlds.val.flatMap((mobs, w) =>
                              mobs.map((each) => ({
                                  id: `mob:${each.id}`,
                                  label: each.name,
                                  art: small(each.id),
                                  group: `World ${w + 1}`,
                              }))
                          ),
                      ],
            picked: () => `mob:${slot.val[0]}`,
            onPick: (id) => {
                const [kind, what] = id.split(":");
                if (kind === "stored") {
                    const there = stored.rawVal[Number(what)];
                    return forMob.save(() => swap(index, () => Number(what), there));
                }
                const tenant = tenants[index];
                return forMob.save(() =>
                    setSlot(
                        index,
                        (entry) => (isMob(entry) ? [what, ...entry.slice(1)] : [what, BREEDER, 1, 0]),
                        tenant
                    )
                );
            },
            disabled: () => gone(index),
            search: true,
            // Every mob in storage and in the four worlds.
            limit: 300,
            startOpen: !filled(index) && !gone(index),
            panelClass: "press-items",
        });
        const gene = PickInPlace({
            ...GENE_PICK,
            name: `Slot ${index + 1} gene`,
            label: () => geneName(slot.val),
            opener: geneNow(() => toInt(slot.val[1])),
            openerClass: "press-pick-opener",
            picked: () => String(slot.val[1]),
            onPick: (id) => {
                const tenant = tenants[index];
                return forGene.save(() => setSlot(index, withGene(Number(id)), tenant));
            },
        });
        const full = () => !stored.val.some((entry, at) => at < storageRoom.val && !isMob(entry));
        const does = () => {
            const now = geneOf(slot.val);
            return now?.works === false ? "Does nothing in the Fenceyard." : (now?.does ?? "");
        };
        return div(
            { class: "press-lines yard-lines" },
            PressHead({
                art: () =>
                    filled(index)
                        ? span(
                              { class: "yard-hue", style: () => `--mob-hue: ${hue(slot.val)}deg` },
                              BigPicture(press, () => `mob:${slot.val[0]}`)
                          )
                        : PressBlank(gone(index) ? Icons.Lock : Icons.Plus),
                name: () => (filled(index) ? nameOf(slot.val[0]) : "Empty"),
                lines: [
                    `Slot ${index + 1}`,
                    () =>
                        !closed(index)
                            ? ""
                            : filled(index)
                              ? "This slot isn't open in the game. Its mob still works."
                              : "This slot isn't open in the game.",
                ],
            }),
            div(
                div(
                    { class: "yard-gene", hidden: () => !filled(index) || mob.isOpen() },
                    div(
                        {
                            class: () =>
                                `press-pick-line ${saveStateClass(forGene.autoSave.status.val, forGene.autoSave.undo)}`,
                        },
                        span({ class: "press-field__word", "aria-hidden": "true" }, "Gene"),
                        gene.opener,
                        SaveState(forGene.autoSave)
                    ),
                    div({ class: "yard-does", hidden: gene.isOpen }, does),
                    gene.panel
                ),
                div({ hidden: () => !filled(index) || mob.isOpen() || gene.isOpen() }, PowerRow(index)),
                div(
                    { class: "press-acts", hidden: () => gone(index) || mob.isOpen() || gene.isOpen() },
                    mob.opener,
                    span(
                        { hidden: () => !filled(index) },
                        ActionButton({
                            label: () => (full() ? "Storage is full" : "Move to storage"),
                            status: forMove.autoSave.status,
                            disabled: full,
                            keepEnabled: true,
                            onClick: () =>
                                forMove.autoSave.isBusy()
                                    ? undefined
                                    : forMove.save(() => swap(index, freeStorageSlot)),
                        })
                    )
                ),
                mob.panel,
                div(
                    { class: "press-outcome", hidden: () => mob.isOpen() || gene.isOpen() },
                    SaveState({ ...forMob.autoSave, className: "save-state--inline" }),
                    SaveState({ ...forMove.autoSave, className: "save-state--inline" })
                )
            )
        );
    };

    const PowerRow = (index) => {
        // Who the power in the field is for. Typing, Enter and − / + are for the mob on the page; leaving the field only
        // saves what was typed, so a power refused because another mob came never lands on that one.
        let typedFor = null;
        const row = EditableNumberRow({
            valueState: powers[index],
            failure: failures.of(index),
            more: false,
            rowClass: "press-values press-field",
            normalize: (raw) => resolveNumberInput(raw, { formatted: true, min: 0, fallback: null, strict: true }),
            write: async (power) => {
                const tenant = typedFor ?? tenants[index];
                await setSlot(index, ([mob, gene, , colour]) => [mob, gene, power, colour], tenant);
                return power;
            },
            renderInfo: () => span({ class: "press-field__word" }, "Power"),
            adjustInput: (raw, delta, now) => adjustFormattedIntInput(raw, delta, now ?? 0, { min: 0 }),
            inputProps: { formatter: largeFormatter, parser: largeParser, "aria-label": `Slot ${index + 1} power` },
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

    // ---- The yard ----
    const failed = (index) => {
        const why = saves[index].val.find(({ status }) => status.val === "error")?.reason.val;
        return why ? notSaved(why) : failures.on(index);
    };
    const tile = (index) => {
        const slot = slots[index];
        let picture = null;
        const node = PressTile({
            press,
            id: index,
            name: () => (filled(index) ? nameOf(slot.val[0]) : "Empty"),
            note: () => (filled(index) ? geneName(slot.val) : "\u00a0"),
            search: () => `Slot ${index + 1}`,
            drawn: span({ class: "yard-hue", style: () => `--mob-hue: ${hue(slot.val)}deg` }, () => {
                const entry = slot.val;
                if (!isMob(entry)) {
                    picture = null;
                    return span({ class: "yard-empty" }, gone(index) ? Icons.Lock() : Icons.Plus());
                }
                const still = art.get(`mob:${entry[0]}`);
                if (!still) void artReady.val;
                picture = still ? MobPicture(String(entry[0]), MOB_SIZE) : null;
                return picture?.box ?? span();
            }),
            failed: () => failed(index),
            bare: () => gone(index),
            hidden: () => index >= shownSlots(),
        });
        node.addEventListener("mouseenter", () => picture?.play());
        node.addEventListener("mouseleave", () => picture?.stop());
        return node;
    };
    const yard = div();
    const makeTiles = useTiles(press);

    // ---- Nothing pressed: every mob in the yard ----
    const bulk = useWriteStatus();
    const lines = () =>
        slots.flatMap((_, index) =>
            filled(index) && shownBySearch(press.tiles.get(index)?.node)
                ? [{ row: String(index), index, valueState: powers[index], max: null, tenant: tenants[index] }]
                : []
        );
    const saved = (result, all) => {
        if (result?.ok) all.forEach(({ index }) => failures.saved(index));
        return result;
    };
    const geneForAll = (ask) => {
        const common = () => {
            const all = lines().map(({ index }) => String(slots[index].val[1]));
            return all.length && all.every((id) => id === all[0]) ? all[0] : "";
        };
        const askFor = (id) => {
            const gene = Number(id);
            const changing = () => lines().filter(({ index }) => toInt(slots[index].val[1]) !== gene);
            const asked = changing();
            if (!asked.length) return undefined;
            return ask({
                question: `Change ${asked.length === 1 ? "1 mob's gene" : `the gene of ${asked.length} mobs`} to ${genes.val[gene].name}?`,
                confirmLabel: "Change",
                from: pick.opener,
                lowers: () => changing().map(({ row }) => row),
                again: () => askFor(id),
                // The change is the opener's: its Undo all comes up beside it.
                onConfirm: () =>
                    withAction({ label: labelOf(pick.opener), anchor: pick.opener }, async () =>
                        saved(await bulk.run(() => setSlots(asked, withGene(gene))), asked)
                    ),
            });
        };
        const pick = PickInPlace({
            ...GENE_PICK,
            name: "Gene for all",
            opener: () => (common() ? geneNow(() => toInt(common()))() : "Pick one"),
            label: () => (common() && geneName([null, common()])) || "Pick one",
            picked: common,
            onPick: askFor,
            disabled: () => bulk.status.val === "loading" || !lines().length,
            openerClass: "press-pick-opener",
        });
        return {
            isOpen: pick.isOpen,
            node: div(
                { class: "press-jobs__row press-all-pick" },
                div(
                    { class: "press-pick-line" },
                    span({ class: "press-values__label", "aria-hidden": "true" }, "Gene"),
                    pick.opener
                ),
                pick.panel
            ),
        };
    };
    const rest = PressRest({
        press,
        things: lines,
        word: mobWord,
        artOf: ({ index }, box) => pictureIn(`mob:${slots[index].val[0]}`, box, null, 3),
        busy: () => bulk.status.val === "loading",
        className: "has-pick",
        tools: (ask) => {
            const gene = geneForAll(ask);
            const power = SetAllLevels({
                press,
                ask,
                bulk,
                lines,
                word: mobWord,
                isLevel: () => false,
                big: true,
                disabled: () => loading.val || !lines().length,
                write: (plan) => {
                    const powerOf = new Map(plan.map(({ line, value }) => [line.index, value]));
                    return setSlots(
                        plan.map(({ line }) => line),
                        ([mob, gene, , colour], index) => [mob, gene, powerOf.get(index), colour]
                    );
                },
                onDone: saved,
            });
            // The genes stand in the power's place while one is picked, so nothing moves.
            van.derive(() => (power.hidden = gene.isOpen()));
            return [
                gene.node,
                span({ class: "press-values__label", "aria-hidden": "true", hidden: gene.isOpen }, "Power"),
                power,
            ];
        },
    });
    const list = PressList({ line: PressAllLine(press), body: yard });
    const side = PressSide({ press, list, name: "Slot", rest, detail });
    // Only the player's own Refresh takes back what failed.
    const refresh = () => {
        failures.clear();
        rest.clear();
        return load();
    };

    load();

    const usedSlots = () => slots.filter((_, i) => filled(i)).length;
    return PressFrame({
        title: "Fenceyard",
        description: "The mobs roaming in the Fenceyard. Their power only counts in territories and fights.",
        total: () =>
            span(
                { class: "amount-left" },
                `${usedSlots()} of ${openSlots.val} slots used · ${inStorage()} of ${storageRoom.val} in storage`
            ),
        reads: "the Fenceyard",
        load: refresh,
        busy: () => bulk.status.val === "loading",
        state: { loading, error },
        pictures: van.state(true),
        className: "yard-page",
        list,
        side,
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
