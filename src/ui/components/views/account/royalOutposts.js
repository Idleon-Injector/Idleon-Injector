/**
 * The Royal Armory's Outposts as an UpgradesPage's groups: every map the kingdom knows, by world, with its monster. A
 * built outpost has its levels, type, slots, units and rank EXP; a map still being cleared its kills and Build. Nothing
 * pressed: how many units each outpost of World 1 to 4 gets (Populate), and the game's own units (Reset).
 *
 * Every save here runs in the page's turn (`inTurn`), so two of them never read the same list and write it over.
 */
import van from "../../../vendor/van-1.6.0.js";
import { deleteGga, gga, matchesVerifiedValue, readCList, readComputed } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { noCommas } from "../../../utils/numberFormat.js";
import { NumberInput } from "../../NumberInput.js";
import {
    cleanName,
    getOrCreateState,
    largeFormatter,
    resolveNumberInput,
    toInt,
    toNum,
    writeManyVerified,
    writeVerified,
} from "./accountShared.js";
import { ActionButton } from "./components/ActionButton.js";
import { PressRun } from "./components/PressLevels.js";
import { PressChoices } from "./components/PressPage.js";
import { PressSteps } from "./components/PressParts.js";
import { amountText } from "./components/UpgradesPage.js";
import { WORLD_PORTALS } from "./masterclassParts.js";
import {
    BUILT_OUTPOST_LENGTH,
    DEFAULT_OUTPOST,
    MAP_UNIT_ARRAYS,
    MAP_UNIT_ORDER,
    buildDistributedUnitArrays,
    buildVanillaUnitArrays,
    decodeSlots,
    encodeSlots,
    normalizeSlotsForCapacity,
    refreshRoyalGuardUnitCaches,
    resetRoyalGuardUnitsToVanilla,
    unlockedSlotCount,
    vanillaOutpostsToBuild,
    vanillaUnitsRemoved,
} from "./royalGuardDomain.js";

const { div, h3, p, span } = van.tags;

const RANKS = ["Trading", "Intel", "Command", "Military", "Purity"].map((label, i) => ({ index: 3 + i, label }));
const COMMAND = 5;
const TYPES = [
    { value: 0, label: "Depot", full: "Resource Depot" },
    { value: 1, label: "Camp", full: "Support Camp" },
    { value: 2, label: "Savage", full: "Savage" },
];
const SLOT_KINDS = [
    { value: 1, label: "Locked" },
    { value: 2, label: "Worker" },
    { value: 3, label: "Trader" },
    { value: 4, label: "Guard" },
    { value: 5, label: "Surveyor" },
];
// The most slots an outpost opens (one, and one a Barracks level up to five).
const SLOTS = 6;
const NO_SLOTS = 111111111;
const UNIT_NAMES = { 5: "Commander", 6: "Knight", 4: "Militia", 7: "Priest" };
const unitName = (type) => UNIT_NAMES[type] ?? `Unit ${type}`;
const DEFAULT_UNITS = { 5: 1, 6: 4, 4: 5, 7: 1 };
// The most units of one kind on an outpost: more would make the lists, and the save, huge.
const MAX_UNITS_EACH = 100;

const worldOfMap = (m) => Math.floor(m / 50) + 1;
const short = (n) => (n < 1e4 ? amountText(n) : largeFormatter(n));
const isMissing = (raw) => raw === null || raw === undefined;
const plural = (n, one) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

// A world's two unit lists, kind and map by place. Both must read back, and match in length, before one is changed.
const readUnitPair = async ({ typeArray, mapArray }) => {
    const [rawTypes, rawMaps] = await Promise.all([gga(`RoyalG[${typeArray}]`), gga(`RoyalG[${mapArray}]`)]);
    if ([rawTypes, rawMaps].some(isMissing)) throw new Error("Couldn't read the units. Try again.");
    const types = toIndexedArray(rawTypes).slice();
    const maps = toIndexedArray(rawMaps).slice();
    if (types.length !== maps.length) throw new Error("The unit lists don't match. Reset to the game's.");
    return { types, maps };
};

// A change the game's unit totals per map are built from: they go after it, so it counts them again. A failed one may
// have landed, so they go then too.
const withUnitTotals = async (task) => {
    try {
        await task();
    } catch (error) {
        await refreshRoyalGuardUnitCaches().catch(() => {});
        throw error;
    }
    await refreshRoyalGuardUnitCaches();
};

// How many units of one kind stand on a map: the ones missing are added to the lists the game holds then, the last ones
// too many taken away. Units of one kind on one map are alike.
const setUnits = (arrays, mapId, type, wanted) =>
    withUnitTotals(async () => {
        const { types, maps } = await readUnitPair(arrays);
        const here = types.flatMap((each, i) => (Number(each) === type && Number(maps[i]) === mapId ? [i] : []));
        if (here.length === wanted) return;
        const gone = new Set(here.slice(wanted));
        const added = Array.from({ length: Math.max(0, wanted - here.length) });
        await writeManyVerified([
            {
                path: `RoyalG[${arrays.typeArray}]`,
                value: [...types.filter((_, i) => !gone.has(i)), ...added.map(() => type)],
                // The list holds every unit of the world; the change is how many of this kind stand here.
                says: { word: (held) => String(held?.length === types.length ? here.length : wanted) },
            },
            {
                path: `RoyalG[${arrays.mapArray}]`,
                value: [...maps.filter((_, i) => !gone.has(i)), ...added.map(() => mapId)],
                says: { beside: true },
            },
        ]);
    });

// The slots the Barracks level opens, both as the game holds them now. Without either, the slots stay as they are.
const syncSlots = async (mapId, slots) => {
    const at = (index) => `RoyalMaps[${mapId}][${index}]`;
    const [raw, barracks] = await Promise.all([gga(at(11)), gga(at(0))]);
    if ([raw, barracks].some(isMissing)) throw new Error("Couldn't read the Barracks. Refresh.");
    const now = toInt(raw, { min: 0, fallback: NO_SLOTS });
    const next = normalizeSlotsForCapacity(now, toNum(barracks, 0));
    slots.val = now;
    if (next === now) return;
    await writeVerified(at(11), next, { says: { beside: true } });
    slots.val = next;
    await refreshRoyalGuardUnitCaches();
};

const writeBarracks = async (mapId, slots, level) => {
    try {
        await writeVerified(`RoyalMaps[${mapId}][0]`, level);
    } catch (error) {
        // It may have landed: the slots follow the level the game kept, and the save's own failure is the one said.
        await syncSlots(mapId, slots).catch(() => {});
        throw error;
    }
    await syncSlots(mapId, slots);
    return level;
};

const writeSlot = async (mapId, slots, slot, kind) => {
    const at = (index) => `RoyalMaps[${mapId}][${index}]`;
    // A Barracks lowered since the pick may have locked the slot: the pick goes no further.
    const [raw, barracks] = await Promise.all([gga(at(11)), gga(at(0))]);
    if (slot >= unlockedSlotCount(toNum(barracks, 0))) throw new Error(`Opens at Barracks ${slot}`);
    const next = decodeSlots(raw);
    next[slot] = String(kind);
    const value = encodeSlots(next);
    try {
        await writeVerified(at(11), value);
    } catch (error) {
        // It may have landed: the slots show what the game holds now.
        slots.val = await gga(at(11)).then(
            (now) => toInt(now, { min: 0, fallback: NO_SLOTS }),
            () => slots.val
        );
        await refreshRoyalGuardUnitCaches().catch(() => {});
        throw error;
    }
    slots.val = value;
    await refreshRoyalGuardUnitCaches();
};

// The links [8] and [9] are a node on a depot or savage and 1000 + a map on a support camp, so they go with the type, as
// in the game: a depot left on 1015 stops every collection after it. The game's support totals (DNSM RG_suppo) go too, so
// it counts the camps again. A failed delete leaves the save saved, so it isn't said.
const writeType = async (mapId, value) => {
    const at = (index) => `RoyalMaps[${mapId}][${index}]`;
    const writes = [
        { path: at(10), value },
        { path: at(8), value: -1, says: { beside: true } },
        { path: at(9), value: -1, says: { beside: true } },
    ];
    try {
        await writeManyVerified(writes).catch(async (error) => {
            // #191: an answer lost on its way back (no results) isn't a refusal: the pick counts as saved when the game
            // holds all of it.
            if (error.results) throw error;
            const now = await Promise.all(writes.map((entry) => gga(entry.path))).catch(() => {
                throw error;
            });
            if (!writes.every((entry, i) => matchesVerifiedValue(entry.value, now[i]))) throw error;
        });
    } finally {
        await deleteGga("DNSM.h.RG_suppo").catch(() => {});
    }
    return value;
};

// A map's kills. Once built, [0] is the Barracks level, so a kills save stops; a map the game added later is an empty row
// until its first kills, so those save as the whole row.
const writeKills = async (mapId, value) => {
    const record = await gga(`RoyalMaps[${mapId}]`);
    if (Array.isArray(record) && record.length >= BUILT_OUTPOST_LENGTH) throw new Error("Built here now. Refresh.");
    if (Array.isArray(record) && !record.length) await writeVerified(`RoyalMaps[${mapId}]`, [value]);
    else await writeVerified(`RoyalMaps[${mapId}][0]`, value);
    return value;
};

const build = async (mapId) => {
    // A second press, or a game that built it meanwhile: the outpost stays as it is.
    const record = await gga(`RoyalMaps[${mapId}]`);
    if (Array.isArray(record) && record.length >= BUILT_OUTPOST_LENGTH) throw new Error("Already built. Refresh.");
    await writeVerified(`RoyalMaps[${mapId}]`, [...DEFAULT_OUTPOST], {
        says: { word: (row) => (row?.length >= BUILT_OUTPOST_LENGTH ? "Built" : "Not built") },
    });
};

/** The six slots at once, and under them the kinds for the picked one. */
const Slots = ({ name, slots, barracks, failure, save, read }) => {
    const picked = van.state(0);
    const kindOf = (slot) => Number(decodeSlots(slots.val)[slot]);
    const isOpen = (slot) => slot < unlockedSlotCount(barracks());
    const all = Array.from({ length: SLOTS }, (_, slot) => slot);
    return div(
        { class: "press-kinds outpost-slots" },
        h3({ class: "press-kinds__title" }, "Slots"),
        PressChoices({
            name: `${name} slots`,
            className: "outpost-slots__all",
            options: all.map((slot) => ({
                id: slot,
                label: () =>
                    isOpen(slot)
                        ? (SLOT_KINDS.find(({ value }) => value === kindOf(slot))?.label ?? "?")
                        : `Barracks ${slot}`,
                note: `Slot ${slot + 1}`,
            })),
            picked: () => picked.val,
            onPick: (slot) => (picked.val = slot),
            disabled: (slot) => !isOpen(slot),
        }),
        ...all.map((slot) =>
            div(
                { hidden: () => picked.val !== slot },
                PressSteps({
                    thing: name,
                    label: `Slot ${slot + 1}`,
                    steps: SLOT_KINDS,
                    valueState: van.derive(() => kindOf(slot)),
                    failure,
                    disabled: () => !isOpen(slot),
                    save: (kind) => save(slot, kind),
                    read: async () => Number(decodeSlots(await read())[slot]),
                })
            )
        )
    );
};

/** One page's outposts: `groups(ctx, tab)` as UpgradesPage's `read` returns them. */
export const useOutposts = () => {
    const slotsOf = new Map(); // mapId -> the slot value, a digit each
    const needsOf = new Map(); // mapId -> the kills it asks for
    // What the page read last, for what Populate and Reset take away.
    let last = { royalG: [], order: [], maps: [], builtByWorld: {} };
    let ctx = null;
    const built = van.state(0);

    const builtThing = ({ mapId, world, row, units, ...shown }) => {
        const slots = getOrCreateState(slotsOf, mapId, NO_SLOTS);
        slots.val = toInt(row[11], { min: 0, fallback: NO_SLOTS });
        const at = (index) => `RoyalMaps[${mapId}][${index}]`;
        const { held, inTurn, reload, failureOf } = ctx;
        const arrays = MAP_UNIT_ARRAYS[world];
        const barracks = () => Number(held(shown.id, "barracks"));
        const kinds = arrays ? [...new Set([...MAP_UNIT_ORDER, ...units])] : [];
        const level = (index, label) => ({
            key: label.toLowerCase(),
            label,
            path: at(index),
            value: toInt(row[index], { min: 0 }),
        });
        return {
            ...shown,
            bare: () => false,
            note: () => `Barracks ${barracks()}`,
            search: "Outpost built",
            lines: [() => TYPES.find(({ value }) => value === held(shown.id, "type"))?.full ?? ""],
            fields: [
                { ...level(0, "Barracks"), write: (next) => writeBarracks(mapId, slots, next) },
                level(1, "Logistics"),
                level(2, "Education"),
                {
                    key: "type",
                    label: "Type",
                    path: at(10),
                    value: toInt(row[10], { min: 0 }),
                    steps: TYPES,
                    write: (value) =>
                        writeType(mapId, value).catch(async (error) => {
                            await reload();
                            throw error;
                        }),
                },
                ...kinds.map((type) => ({
                    key: `unit-${type}`,
                    label: unitName(type),
                    under: "Units",
                    path: `RoyalG[${arrays.typeArray}]`,
                    value: units.filter((each) => each === type).length,
                    limit: MAX_UNITS_EACH,
                    write: (n) => setUnits(arrays, mapId, type, n).then(() => n),
                })),
                ...RANKS.map(({ index, label }) => ({
                    key: `rank-${index}`,
                    label,
                    under: "Rank EXP",
                    path: at(index),
                    value: Math.max(0, toNum(row[index], 0)),
                    running: true,
                    // Command rank adds stationary units: the game counts them again.
                    ...(index === COMMAND && {
                        write: async (exp) => {
                            await writeVerified(at(index), exp);
                            await refreshRoyalGuardUnitCaches();
                            return exp;
                        },
                    }),
                })),
            ],
            on: {
                label: "Glorified",
                off: "",
                path: at(12),
                value: toInt(row[12], { min: 0 }) === 1,
                write: (on) => withUnitTotals(() => writeVerified(at(12), on ? 1 : 0)),
            },
            more: () =>
                Slots({
                    name: shown.name,
                    slots,
                    barracks,
                    failure: failureOf(shown.id, "slots"),
                    save: (slot, kind) => inTurn(() => writeSlot(mapId, slots, slot, kind)),
                    read: () => gga(at(11)),
                }),
        };
    };

    const killsThing = ({ mapId, kills, killReq, locked, ...shown }) => {
        const { held, inTurn, reload, failureOf } = ctx;
        const needs = getOrCreateState(needsOf, mapId, 0);
        needs.val = Math.ceil(killReq);
        return {
            ...shown,
            bare: () => true,
            note: () => {
                const now = Number(held(shown.id, "kills"));
                return now >= needs.val ? "Cleared" : `${short(now)} / ${short(needs.val)}`;
            },
            lines: [locked ?? "No outpost here yet"],
            fields: [
                {
                    key: "kills",
                    label: "Kills",
                    path: `RoyalMaps[${mapId}][0]`,
                    value: Math.floor(kills),
                    max: needs.val,
                    write: (value) => writeKills(mapId, value),
                },
            ],
            more: () =>
                PressRun({
                    thing: shown.name,
                    label: "Build an outpost here",
                    note: () => "No kills needed",
                    button: "Build",
                    failure: failureOf(shown.id, "build"),
                    run: async () => {
                        try {
                            await inTurn(() => build(mapId));
                        } finally {
                            await reload();
                        }
                    },
                }),
        };
    };

    // ---- What changes every outpost of World 1 to 4 at once. ----
    const counts = new Map(MAP_UNIT_ORDER.map((type) => [type, van.state(String(DEFAULT_UNITS[type]))]));
    // Null for a count that is no number from 0 on: Populate says so, as counting it as 0 would take units away.
    const countOf = (type) => {
        const n = resolveNumberInput(noCommas(counts.get(type).val), { formatted: true });
        return n >= 0 ? n : null;
    };
    const wanted = () => {
        const each = Object.fromEntries(MAP_UNIT_ORDER.map((type) => [type, countOf(type)]));
        return Object.fromEntries(Object.keys(MAP_UNIT_ARRAYS).map((world) => [world, each]));
    };
    // The built outposts of each world that has map units.
    const builtByWorldOf = (rawMaps) => {
        const byWorld = {};
        toIndexedArray(rawMaps ?? []).forEach((row, mapId) => {
            const world = worldOfMap(mapId);
            if (!Array.isArray(row) || row.length < BUILT_OUTPOST_LENGTH || !MAP_UNIT_ARRAYS[world]) return;
            (byWorld[world] ??= []).push(mapId);
        });
        return byWorld;
    };
    // What Populate would take away: units over the counts, and kinds it doesn't place. Counted without building the
    // lists (a huge count typed in would freeze the page).
    const unitsRemoved = (royalG, builtByWorld, each) =>
        Object.entries(builtByWorld).reduce((sum, [world, mapIds]) => {
            const types = toIndexedArray(royalG[MAP_UNIT_ARRAYS[world].typeArray] ?? []).map(Number);
            const kept = MAP_UNIT_ORDER.reduce(
                (n, type) => n + Math.min(types.filter((t) => t === type).length, each[world][type] * mapIds.length),
                0
            );
            return sum + types.length - kept;
        }, 0);
    const populate = async (each, confirmed) => {
        if (Object.values(each[1]).some((n) => n > MAX_UNITS_EACH)) throw new Error(`max ${MAX_UNITS_EACH} of each`);
        await withUnitTotals(async () => {
            // The outposts built when it runs (Build may have added one since the page read them).
            const [rawRoyalG, rawMaps] = await Promise.all([gga("RoyalG"), gga("RoyalMaps")]);
            if ([rawRoyalG, rawMaps].some(isMissing)) throw new Error("Couldn't read the outposts. Try again.");
            const royalG = toIndexedArray(rawRoyalG);
            const builtByWorld = builtByWorldOf(rawMaps);
            // Units the game added since the page read them would go without being asked.
            if (unitsRemoved(royalG, builtByWorld, each) > confirmed)
                throw new Error("Map units changed in game. Press Populate again.");
            const { rebuilt } = buildDistributedUnitArrays(royalG, each, builtByWorld);
            await writeManyVerified(
                Object.values(rebuilt).flatMap((entry) => [
                    { path: `RoyalG[${entry.typeArray}]`, value: entry.types },
                    { path: `RoyalG[${entry.mapArray}]`, value: entry.maps },
                ])
            );
        });
    };

    const UnitTools = (ask, { bulk, unread }) => {
        const { inTurn, reload } = ctx;
        const run = (task) =>
            bulk.run(async () => {
                try {
                    await inTurn(task);
                } finally {
                    await reload();
                }
            });
        const count = (type) => {
            const value = counts.get(type);
            const step = (by) =>
                (value.val = String(Math.min(MAX_UNITS_EACH, Math.max(0, toInt(value.val, { min: 0 }) + by))));
            return div(
                { class: "outpost-count" },
                span({ class: "press-field__word" }, unitName(type)),
                NumberInput({
                    value,
                    mode: "int",
                    cap: MAX_UNITS_EACH,
                    "aria-label": `${unitName(type)} per outpost`,
                    onDecrement: () => step(-1),
                    onIncrement: () => step(1),
                })
            );
        };
        const populateButton = ActionButton({
            label: "Populate",
            status: bulk.status,
            disabled: unread,
            onClick: (e) => {
                e.preventDefault();
                // The counts and the removal as pressed, while the save waits its turn.
                const wrong = MAP_UNIT_ORDER.find((type) => countOf(type) === null);
                if (wrong !== undefined)
                    return bulk.run(async () => {
                        throw new Error(`${unitName(wrong)} needs a number`);
                    });
                const each = wanted();
                const removed = unitsRemoved(last.royalG, last.builtByWorld, each);
                // Adding runs on one press; taking units away asks first.
                if (!removed) return run(() => populate(each, 0));
                return ask({
                    question: `Populate removes ${plural(removed, "map unit")}. Go on?`,
                    confirmLabel: "Populate",
                    from: populateButton,
                    onConfirm: () => run(() => populate(each, removed)),
                });
            },
        });
        const reset = ActionButton({
            label: "Reset to the game's",
            status: bulk.status,
            variant: "danger",
            disabled: unread,
            onClick: (e) => {
                e.preventDefault();
                // What it takes away; more by the time it runs, and it stops.
                const removed = vanillaUnitsRemoved(last.royalG, last.order);
                const built = vanillaOutpostsToBuild(
                    last.maps,
                    buildVanillaUnitArrays(last.royalG, last.order).rebuilt
                ).length;
                ask({
                    question: `Reset map units to the game's?${removed ? ` ${plural(removed, "unit")} will be removed.` : ""}${
                        built ? ` ${plural(built, "outpost")} will be built.` : ""
                    }`,
                    confirmLabel: "Reset them",
                    from: reset,
                    onConfirm: () => run(() => resetRoyalGuardUnitsToVanilla({ removesAtMost: removed })),
                });
            },
        });
        return div(
            { class: "press-kinds outpost-units" },
            p({ class: "press-kinds__title" }, "Units on each outpost of World 1 to 4"),
            ...MAP_UNIT_ORDER.map(count),
            div({ class: "outpost-units__run" }, populateButton, reset)
        );
    };
    const tools = { node: UnitTools, where: () => `${plural(built.val, "outpost")} built` };

    return async (pageCtx, tab) => {
        ctx = pageCtx;
        const [rawMaps, rawRoyalG, rawNames, order, rules, rawTargets] = await Promise.all([
            gga("RoyalMaps"),
            gga("RoyalG"),
            readCList("MapDispName"),
            // The shelves' order, which Reset to the game's builds the units from.
            readCList("Research[43]"),
            // The kills each map asks for, the worlds the kingdom reaches and the World Map's outpost button, as the
            // game works them out.
            readComputed("royal", "outpostRules"),
            readCList("MapAFKtarget"),
        ]);
        const [royalG, names, targets] = [rawRoyalG, rawNames, rawTargets].map((raw) => toIndexedArray(raw ?? []));
        last = { royalG, order, maps: toIndexedArray(rawMaps ?? []), builtByWorld: builtByWorldOf(rawMaps) };
        const unitsOn = (mapId) => {
            const arrays = MAP_UNIT_ARRAYS[worldOfMap(mapId)];
            const [types, maps] = arrays
                ? [arrays.typeArray, arrays.mapArray].map((i) => toIndexedArray(royalG[i] ?? []))
                : [[], []];
            return types.filter((_, i) => Number(maps[i]) === mapId).map(Number);
        };
        let n = 0;
        const things = toIndexedArray(rawMaps ?? []).flatMap((row, mapId) => {
            const world = worldOfMap(mapId);
            if (!Array.isArray(row) || world > WORLD_PORTALS.length) return [];
            const shown = {
                id: `outpost-${mapId}`,
                mapId,
                world,
                name: cleanName(names[mapId], `Map ${mapId}`) || `Map ${mapId}`,
                picture: `mob:${targets[mapId]}`,
                instead: WORLD_PORTALS[world - 1],
            };
            if (row.length >= BUILT_OUTPOST_LENGTH) {
                n++;
                return [builtThing({ ...shown, row, units: unitsOn(mapId) })];
            }
            // A map the game added later has no kills saved yet (an empty row): the game's rules give it a requirement.
            const isNew = !row.length && Number.isFinite(rules.killReq[mapId]);
            if (!isNew && !(row.length === 1 && Number.isFinite(Number(row[0])))) return [];
            const locked = world > rules.worlds ? `World ${world} locked` : rules.tool ? `Needs ${rules.tool}` : null;
            return [killsThing({ ...shown, kills: toNum(row[0], 0), killReq: toNum(rules.killReq[mapId], 0), locked })];
        });
        built.val = n;
        return WORLD_PORTALS.map((_, w) => ({
            id: `outposts-${w + 1}`,
            tab,
            label: `World ${w + 1}`,
            job: { id: "outposts", label: "Units" },
            word: (count) => (count === 1 ? "map" : "maps"),
            tools,
            things: things.filter(({ id }) => worldOfMap(Number(id.split("-")[1])) === w + 1),
        }));
    };
};
