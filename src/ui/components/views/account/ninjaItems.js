/**
 * Sneaking's items as an UpgradesPage's group: the ninjas' shared inventory, a tile per item and one for the first empty
 * slot. A pressed item has its level and Remove; its slot stays then, with Undo. An empty one has the list of items to
 * put in.
 *
 * Slot n is gga.Ninja[n] = [item, level] from 60 on, "Blank" and 0 when empty, and the game puts what a ninja finds in
 * the first empty one. An item is gga.CustomMaps.h.NjEQ.h[item]: [0] its kind (0 hat, 1 weapon or gloves, 2 charm, 3
 * Pristine Charm, 4 gemstone, 5 symbol), [1] which of its kind, [2] name, [3] and [5] the numbers of its bonus, [4] its
 * line. The best level a ninja can find one at is Ninja("NLbonuses") of a Knowledge upgrade (LEVELS).
 *
 * Slot n's symbol level is gga.Spelunk[14][n - 36], up to 7: a charm there gives 50% more of its bonus a level (of the
 * inventory only the Gold ones give any). It is the slot's: the game moves, puts on and throws away items without
 * touching it, so whatever lands there next has it, and Remove and a new item here leave it as well.
 */
import van from "../../../vendor/van-1.6.0.js";
import { gga, readComputedMany, readGgaEntries } from "../../../services/api.js";
import { loadArt } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { cleanName, getOrCreateState, normalCase, toInt, useWriteStatus, writeManyVerified } from "./accountShared.js";
import { ActionButton } from "./components/ActionButton.js";
import { ItemPicture } from "./components/ItemSlot.js";
import { PickInPlace } from "./components/PickInPlace.js";
import { upgradeWords } from "./components/UpgradesPage.js";

const { div, p, span } = van.tags;

const FIRST = 60;
const EMPTY = "Blank";
const PICTURE = "ninja-item";

// The items the ninjas can find (game 146): how many of each the game drops, by the start of their code. One a game
// update only adds to its item list stays out until its number here goes up (scripts/game-assumptions.mjs says so).
const RELEASED = { NjTr: 25, NjTrP: 23, NjWep: 9, NjGl: 3, NjGem: 8, NjSym: 4, NjItem: 15 };
const KINDS = {
    NjTr: "Charms",
    NjTrP: "Pristine Charms",
    NjWep: "Weapons",
    NjGl: "Gloves",
    NjGem: "Gemstones",
    NjSym: "Symbols",
    NjItem: "Hats",
};
const ITEMS = Object.entries(RELEASED).flatMap(([start, count]) =>
    Array.from({ length: count }, (_, n) => ({ code: `${start}${n}`, kind: KINDS[start] }))
);
// The Knowledge upgrade whose bonus is the best level they find one at. The other kinds have no level.
const LEVELS = { nunchaku: 12, kunai: 7, gloves: 10, charm: 11, gemstone: 6 };
const levelKind = ([kind, type]) => {
    if (Number(kind) === 1) return ["gloves", "nunchaku", "kunai"][type];
    return { 2: "charm", 4: "gemstone" }[kind];
};
// A weapon's damage grows by 6% a level without an end: far over this the game can't hold it as a number.
const MOST = { nunchaku: 1e4, kunai: 1e4 };
const MOST_LEVEL = 1e9;
/** The most symbol levels the game gives a slot. */
export const SYMBOL_MOST = 7;

/** What a charm gives at a level, as the game counts it (Ninja "ItemStat"): both parts near the item's own most. */
const charmGives = (base, most) => (level) =>
    Math.min(base + (most * level) / (level + 50), most) + Math.min((most * level) / (level + 900), most);
const wordsOf = ([kind, , , base, line, most], symbol) => {
    const gives = charmGives(Number(base), Number(most));
    if (Number(kind) === 2) return upgradeWords(line, (level) => gives(level) * (1 + symbol() / 2));
    if (Number(kind) === 3) return upgradeWords(most, () => Number(base)); // its bonus is the last one
    return null;
};

const pictureOf = (code) => `${PICTURE}:${code.replace(/^Nj/, "")}`;
const symbolPath = (slot) => `Spelunk[14][${slot - 36}]`;
const isCharm = (def) => Number(def?.[0]) === 2;
const slotPath = (slot, at) => `Ninja[${slot}][${at}]`;

/** One of the page, made once: it keeps what was removed from each slot while the page is open. */
export const useNinjaItems = () => {
    const removed = new Map(); // slot -> [item, level]
    const saids = new Map(); // slot -> why the last press didn't work, until the page is read again after it
    const best = {}; // the best level they find each kind at, by the last read: a slot stays drawn over several

    const Slot = ({ slot, item, defs, inTurn, reload }) => {
        const said = getOrCreateState(saids, slot, "");
        const write = useWriteStatus();
        /** Puts [item, level] into the slot, if it still holds `from`; the page reads the game again either way. */
        const put = (from, [to, level], kept) => {
            said.val = "";
            return write.run(
                () =>
                    inTurn(async () => {
                        try {
                            const was = await gga(slotPath(slot, 1));
                            const held = [from, toInt(was, { min: 0 })];
                            await writeManyVerified([
                                { path: slotPath(slot, 0), value: to, expect: from, together: true },
                                { path: slotPath(slot, 1), value: level, together: true, ...(kept && { expect: was }) },
                            ]).catch((error) => {
                                const moved = error.results?.some((result) => result.error === "changed since");
                                throw moved ? new Error("The slot changed. Look again.") : error;
                            });
                            if (kept) removed.set(slot, held);
                            else removed.delete(slot);
                        } finally {
                            await reload();
                        }
                    }),
                { onError: (error) => (said.val = error.message) }
            );
        };
        const failure = p({ class: "ninja-said", role: "status" }, () => said.val);
        const act = (label, run, variant) =>
            ActionButton({
                label,
                variant,
                status: write.status,
                onClick: (e) => {
                    e.preventDefault();
                    return run();
                },
            });

        if (item !== EMPTY)
            return [
                div(
                    { class: "ninja-tools" },
                    act("Remove", () => put(item, [EMPTY, 0], true), "danger")
                ),
                failure,
            ];
        const was = removed.get(slot);
        const pick = PickInPlace({
            name: "Item",
            placeholder: "Search all items",
            startOpen: true,
            search: true,
            limit: ITEMS.length,
            opener: "Pick an item", // back once Escape or a pick that didn't save closed the list
            options: () =>
                ITEMS.filter(({ code }) => defs[code]).map(({ code, kind }) => ({
                    id: code,
                    label: normalCase(cleanName(defs[code][2])),
                    note: kind,
                    art: () => ItemPicture(code.replace(/^Nj/, ""), { box: 44, size: 34 }, PICTURE),
                })),
            picked: () => "",
            onPick: (code) => put(EMPTY, [code, best[levelKind(defs[code])] ?? 0], false),
            panelClass: "press-items",
        });
        return [
            was
                ? div(
                      { class: "ninja-removed" },
                      span(`${normalCase(cleanName(defs[was[0]]?.[2] ?? was[0]))} removed`),
                      act("Undo", () => put(EMPTY, was, false))
                  )
                : null,
            failure,
            div({ hidden: () => pick.isOpen() }, pick.opener),
            pick.panel,
        ].filter(Boolean);
    };

    return {
        read: async ({ held, inTurn, reload }) => {
            for (const said of saids.values()) said.val = "";
            const [rawSlots, rawSymbols, records, limits] = await Promise.all([
                gga("Ninja"),
                gga("Spelunk[14]"),
                readGgaEntries(
                    "CustomMaps.h.NjEQ.h",
                    ITEMS.map(({ code }) => code)
                ),
                readComputedMany("ninja", "InvSpace", [[0, 0]]),
            ]);
            const found = await readComputedMany(
                "ninja",
                "NLbonuses",
                Object.values(LEVELS).map((upgrade) => [upgrade, 0])
            );
            Object.assign(
                best,
                Object.fromEntries(
                    Object.keys(LEVELS).map((kind, i) => [
                        kind,
                        Math.min(
                            MOST[kind] ?? MOST_LEVEL,
                            Math.max(1, toInt(found[i]?.value, { min: 0, mode: "floor" }))
                        ),
                    ])
                )
            );
            const defs = Object.fromEntries(
                Object.entries(records).map(([code, record]) => [code, toIndexedArray(record ?? [])])
            );
            void loadArt(
                PICTURE,
                ITEMS.map(({ code }) => code.replace(/^Nj/, ""))
            );
            const symbols = toIndexedArray(rawSymbols ?? []);
            const all = toIndexedArray(rawSlots ?? []);
            const slots = Array.from({ length: toInt(limits[0]?.value, { min: 0 }) }, (_, i) => {
                const [item = EMPTY, level] = toIndexedArray(all[FIRST + i] ?? []);
                return { i, slot: FIRST + i, item, level };
            });
            const free = slots.filter(({ item }) => item === EMPTY);
            const shown = slots.filter(
                ({ slot, item }) => item !== EMPTY || slot === free[0].slot || removed.has(slot)
            );
            return shown.map(({ i, slot, item, level }) => {
                const def = defs[item];
                const id = `slot-${slot}`;
                const thing = {
                    id,
                    search: () => (item === EMPTY ? "" : `Sneaking item ${isCharm(defs[item]) ? "Symbol level" : ""}`),
                    bare: () => item === EMPTY,
                    sideClass: "ninja-slot",
                    more: () => Slot({ slot, item, defs, inTurn, reload }),
                };
                if (item === EMPTY)
                    return {
                        ...thing,
                        name: "Empty slot",
                        lines: [`${free.length} of ${slots.length} slots free`, "Pick what goes in."],
                        note: () => "",
                    };
                const kind = def && levelKind(def);
                const symbol = () => held(id, "symbol") ?? 0;
                const still = { path: slotPath(slot, 0), value: item };
                return {
                    ...thing,
                    name: def ? normalCase(cleanName(def[2])) : item,
                    picture: pictureOf(item),
                    words: def && wordsOf(def, symbol),
                    lines: [
                        `Slot ${i + 1}`,
                        ...(!isCharm(def)
                            ? []
                            : /Gold_/.test(def[2])
                              ? ["The symbol level stays with the slot."]
                              : ["The symbol level stays with the slot. Only Gold charms use it here."]),
                    ],
                    mark: () => (isCharm(def) && symbol() ? `· Symbol\u00a0${symbol()}` : ""),
                    note: kind ? undefined : () => "",
                    fields: kind
                        ? [
                              {
                                  key: "level",
                                  label: "Level",
                                  path: slotPath(slot, 1),
                                  value: toInt(level, { min: 0 }),
                                  still: [{ ...still, undo: true }],
                                  limit: MOST[kind] ?? MOST_LEVEL,
                              },
                              ...(isCharm(def)
                                  ? [
                                        {
                                            key: "symbol",
                                            label: "Symbol level",
                                            path: symbolPath(slot),
                                            value: toInt(symbols[slot - 36], { min: 0 }),
                                            max: SYMBOL_MOST,
                                            still: [still],
                                        },
                                    ]
                                  : []),
                          ]
                        : [],
                };
            });
        },
    };
};
