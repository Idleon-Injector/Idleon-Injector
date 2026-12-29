/**
 * W6 - Sneaking
 *
 * One page, the game's sneaking screens as its tabs: Ninja Knowledge (with Omni Jade on each upgrade that can have it, and
 * the flowers on each floor on Funeral Flowers), the ninjas' inventory (ninjaItems.js), the symbol level of each charm slot
 * they wear, Jade Emporium and Charms, each thing a picture. The sneaking automation is its own page in the Automation
 * section (automation/sneaking).
 *
 * Data sources:
 *   gga.Ninja[103][n]           - Ninja Knowledge upgrade n's level (cList.NinjaUpg: [4] name, [6] bonus; row 9 is the
 *                                 game's placeholder)
 *   gga.Ninja[102][9]           - the Jade Emporium upgrades bought, one letter each (gga.Number2Letter[n]); the
 *                                 emporium shows them in the order cList.NinjaInfo[24] lists (cList.JadeUpg: [0] name,
 *                                 [6] what it does; UNDER_CONSTRUCTION rows are still to come)
 *   gga.Ninja[107][c]           - Pristine Charm c unlocked (1) or not; its record is gga.CustomMaps.h.NjEQ.h.NjTrP<c>:
 *                                 [2] name, [5] bonus
 *   gga.Menagerie[6][n], [7][n] - Omni Jade on Ninja Knowledge upgrade n (the first 17), and the bonus levels it earned
 *
 *   gga.Spelunk[15][f]          - Funeral Flowers on floor f, one per knock-out there
 *   gga.Spelunk[14][2n + s]     - the symbol level, up to 7, of ninja n's charm slot s (0 or 1), whose charm is
 *                                 gga.Ninja[14 + 4n + s][0]: each gives it 50% more of its bonus. Ninja n is character n's,
 *                                 in play once Ninja("PlayerUntied", n) is 1. The game keeps each ninja's charm bonuses
 *                                 (DNSM NJbonusMap<n>), which a save clears (cachedTotals.js). From 24 on the numbers are
 *                                 the shared inventory's slots (ninjaItems.js).
 *
 * Pictures: NjUpgI<n>, NjJupg<JadeUpg[n][3]>, NjTrP<c>.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputedMany, readGgaEntries } from "../../../services/api.js";
import { countWord } from "../../../services/changeWords.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import { SYMBOL_MOST, useNinjaItems } from "../../../components/views/account/ninjaItems.js";
import {
    bonusText,
    cleanName,
    linesOf,
    normalCase,
    toInt,
    toNum,
    useWriteStatus,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const KNOWLEDGE_PATH = "Ninja[103]";
const JADE_PATH = "Ninja[102][9]";
const CHARMS_PATH = "Ninja[107]";
// Omni Jade goes on the first 17 upgrades: each one with it on gets bonus levels every day, kept when it comes off.
const OMNI_COUNT = 17;
// The upgrade whose bonus is per flower on a floor, and the sneaking floors.
const FLOWERS_UPGRADE = 21;
const FLOORS = 12;
// The ninjas, each with two charm slots.
const NINJAS = 12;
const SYMBOL_WORDS = {
    short: "Charms here give more of their bonus",
    more: "",
    also: () => "",
    now: (level) => (level ? `Charms here give ${1 + level / 2}x their bonus` : "Charms here give their normal bonus"),
};
const CHARM_KEYS = Array.from({ length: 23 }, (_, n) => `NjTrP${n}`);

const listOf = async (asked) => toIndexedArray((await asked) ?? []);
const word = (one, many) => (n) => (n === 1 ? one : many);
// The game's placeholder rows ("Name", "UNDER_CONSTRUCTION").
const isPlaceholder = (raw) => !raw || raw === "Name" || raw === "UNDER_CONSTRUCTION";
const textOf = (raw) => String(raw ?? "").trim();

const readCharms = async () => {
    const records = await readGgaEntries("CustomMaps.h.NjEQ.h", CHARM_KEYS);
    return CHARM_KEYS.map((key, n) => {
        const record = toIndexedArray(records[key] ?? []);
        return { n, name: cleanName(record[2], `Charm ${n + 1}`), bonus: record[5] };
    });
};

/** The charm slots of the ninjas in play: { id: its place in Spelunk[14], name, worn: the item's code or null }. */
const readCharmSlots = async () => {
    const [ninja, names, untied] = await Promise.all([
        listOf(gga("Ninja")),
        listOf(gga("GetPlayersUsernames")),
        readComputedMany(
            "ninja",
            "PlayerUntied",
            Array.from({ length: NINJAS }, (_, n) => [n, 0])
        ),
    ]);
    return names.slice(0, NINJAS).flatMap((name, n) =>
        untied[n]?.value === 0
            ? []
            : [0, 1].map((s) => {
                  const [item] = toIndexedArray(ninja[14 + 4 * n + s] ?? []);
                  return {
                      id: 2 * n + s,
                      name: `${name}, slot ${s + 1}`,
                      worn: item && item !== "Blank" ? item : null,
                  };
              })
    );
};

const TABS = [
    {
        id: "knowledge",
        label: "Ninja Knowledge",
        keywords: ["Upgrades", "Sneaking Upgrades", "Ninja", "Omni Jade", "Omnijade", "Bonus levels"],
    },
    {
        id: "items",
        label: "Inventory",
        keywords: ["Sneaking items", "Ninja items", "Gemstones", "Kunai", "Gold charms", "Inventory symbols"],
    },
    { id: "symbols", label: "Symbols", keywords: ["Symbol levels", "Charm slots"] },
    { id: "jade", label: "Jade Emporium", keywords: ["Jade"] },
    { id: "charms", label: "Charms", keywords: ["Pristine Charms"] },
];

const SneakingPage = () => {
    const items = useNinjaItems();
    // Omni Jade on an upgrade, by its number: whether it is on, and its save.
    const omni = new Map();
    const omniOf = (n) => {
        if (!omni.has(n)) omni.set(n, { on: van.state(false), save: useWriteStatus() });
        return omni.get(n);
    };
    const omniSwitch = (n) => {
        const { on, save } = omniOf(n);
        return {
            label: "Omni Jade",
            note: () => "Gives it bonus levels every day. They stay when it goes off.",
            checked: () => on.val,
            onFlip: (next) =>
                save.run(async () => {
                    await writeVerified(`Menagerie[6][${n}]`, Number(next));
                    on.val = next;
                }),
        };
    };

    const knowledge = async (held) => {
        const [levels, isOn, earned, info, flowers] = await Promise.all([
            listOf(gga(KNOWLEDGE_PATH)),
            listOf(gga("Menagerie[6]")),
            listOf(gga("Menagerie[7]")),
            listOf(readCList("NinjaUpg")),
            listOf(gga("Spelunk[15]")),
        ]);
        const floors = Array.from({ length: FLOORS }, (_, floor) => ({
            key: `flowers-${floor}`,
            label: `Floor ${floor + 1}`,
            under: "Flowers",
            path: `Spelunk[15][${floor}]`,
            value: toInt(flowers[floor], { min: 0, mode: "floor" }),
        }));
        return info
            .map((raw, n) => ({ n, def: toIndexedArray(raw ?? []) }))
            .filter(({ def }) => !isPlaceholder(textOf(def[4])))
            .map(({ n, def }) => {
                const id = `knowledge-${n}`;
                const thing = {
                    id,
                    name: cleanName(def[4]),
                    picture: `ninja-upgrade:${n}`,
                    words: upgradeWords(def[6]),
                    fields: [{ key: "level", path: `${KNOWLEDGE_PATH}[${n}]`, value: toInt(levels[n], { min: 0 }) }],
                };
                if (n === FLOWERS_UPGRADE) thing.fields.push(...floors);
                if (n >= OMNI_COUNT) return thing;
                omniOf(n).on.val = toNum(isOn[n], 0) >= 1;
                return {
                    ...thing,
                    search: "Omni Jade",
                    mark: () => (held(id, "omni") ? `+${held(id, "omni").toLocaleString("en-US")}` : ""),
                    fields: [
                        ...thing.fields,
                        {
                            key: "omni",
                            label: "Omni levels",
                            path: `Menagerie[7][${n}]`,
                            value: toInt(earned[n], { min: 0 }),
                        },
                    ],
                    switches: [omniSwitch(n)],
                };
            });
    };

    const symbols = async () => {
        const [levels, slots] = await Promise.all([listOf(gga("Spelunk[14]")), readCharmSlots()]);
        const codes = [...new Set(slots.flatMap(({ worn }) => worn ?? []))];
        const items = codes.length ? await readGgaEntries("CustomMaps.h.NjEQ.h", codes) : {};
        const nameOf = (code) => normalCase(cleanName(toIndexedArray(items[code] ?? [])[2], code));
        return slots.map(({ id, name, worn }) => ({
            id: `symbol-${id}`,
            name: name.replace(/ (?=\d$)/, "\u00a0"), // the slot's number stays by its word
            full: name,
            // Without a charm, the game's own empty charm slot.
            picture: `ninja-item:${worn ? worn.replace(/^Nj/, "") : "ItemB2"}`,
            words: SYMBOL_WORDS,
            lines: [worn ? `${nameOf(worn)} is in it` : "No charm in it"],
            search: `Symbol ${worn ? nameOf(worn) : ""}`,
            fields: [
                {
                    key: "level",
                    path: `Spelunk[14][${id}]`,
                    value: toInt(levels[id], { min: 0 }),
                    max: SYMBOL_MOST,
                    missing: 0,
                },
            ],
        }));
    };

    // The upgrades bought are one string in the game: each save starts from the one the game holds now.
    const saveJade = async (letters, on) => {
        const now = String((await gga(JADE_PATH)) ?? "");
        const without = [...now].filter((letter) => !letters.includes(letter)).join("");
        // One letter for each upgrade bought, without commas: History counts them.
        const word = (list) => countWord([...String(list ?? "")], "bought");
        await writeVerified(JADE_PATH, on ? `${without}${letters.join("")}` : without, { says: { word } });
    };
    const jade = async () => {
        const [bought, info, order, letters] = await Promise.all([
            gga(JADE_PATH),
            listOf(readCList("JadeUpg")),
            listOf(readCList("NinjaInfo[24]")),
            listOf(gga("Number2Letter")),
        ]);
        return order
            .map((raw) => ({ n: Number(raw), def: toIndexedArray(info[Number(raw)] ?? []), letter: letters[raw] }))
            .filter(({ n, def, letter }) => Number.isInteger(n) && letter && !isPlaceholder(textOf(def[0])))
            .map(({ n, def, letter }) => ({
                id: `jade-${n}`,
                letter,
                name: cleanName(def[0]),
                picture: `jade-upgrade:${def[3]}`,
                lines: [cleanName(def[6], "")],
                search: cleanName(def[6], ""),
                on: {
                    label: "Bought",
                    off: "Not bought",
                    path: JADE_PATH,
                    value: String(bought ?? "").includes(letter),
                    write: (on) => saveJade([letter], on),
                },
            }));
    };

    const charms = async () => {
        const [unlocked, all] = await Promise.all([listOf(gga(CHARMS_PATH)), readCharms()]);
        return all.map(({ n, name, bonus }) => ({
            id: `charm-${n}`,
            name,
            picture: `charm:${n}`,
            words: upgradeWords(bonus),
            on: { label: "Unlocked", off: "Locked", path: `${CHARMS_PATH}[${n}]`, value: toNum(unlocked[n], 0) >= 1 },
        }));
    };

    return UpgradesPage({
        title: "Sneaking",
        automation: { page: "automation.sneaking" },
        description: "Ninja Knowledge, the ninjas' items and symbols, the Jade Emporium and charms.",
        page: "w6.sneaking",
        tabs: TABS,
        word: word("upgrade", "upgrades"),
        read: async ({ held, picked, inTurn, reload }) => {
            const [upgrades, slots, charmSlots, emporium, pristine] = await Promise.all([
                knowledge(held),
                items.read({ held, inTurn, reload }),
                symbols(),
                jade(),
                charms(),
            ]);
            return [
                { id: "knowledge", tab: "knowledge", things: upgrades, sets: [{ field: "level", label: "Level" }] },
                {
                    id: "items",
                    tab: "items",
                    things: slots,
                    // What a tool for all changes, of all that show.
                    word: (n) =>
                        (picked() === "symbol"
                            ? word("charm", "charms")
                            : word("item with a level", "items with a level"))(n),
                    sets: [
                        { field: "level", label: "Level", word: word("item", "items") },
                        { field: "symbol", label: "Symbol level", word: word("charm", "charms") },
                    ],
                    wraps: true,
                },
                {
                    id: "symbols",
                    tab: "symbols",
                    things: charmSlots,
                    word: word("charm slot", "charm slots"),
                    columns: [6, 4, 2], // a ninja's two beside each other
                },
                {
                    id: "jade",
                    tab: "jade",
                    things: emporium,
                    flip: {
                        on: "Buy all",
                        did: "bought",
                        write: (things, on) =>
                            saveJade(
                                things.map(({ letter }) => letter),
                                on
                            ),
                    },
                },
                {
                    id: "charms",
                    tab: "charms",
                    word: word("charm", "charms"),
                    things: pristine,
                    flip: { on: "Unlock all", off: { label: "Lock all", verb: "Lock" }, did: "unlocked" },
                },
            ];
        },
    });
};

// Its lines, for the menu's search.
const lines = async () => {
    const [knowledge, jade, shown, charms, slots] = await Promise.all([
        readCList("NinjaUpg"),
        readCList("JadeUpg"),
        readCList("NinjaInfo[24]"),
        readCharms(),
        readCharmSlots(),
    ]);
    const inShop = new Set(toIndexedArray(shown ?? []).map(Number));
    return [
        ...linesOf(
            knowledge,
            (upgrade) => !isPlaceholder(upgrade[4]) && [cleanName(upgrade[4]), bonusText(upgrade[6]), "knowledge"]
        ),
        ...linesOf(jade, ([name], i) => inShop.has(i) && !isPlaceholder(name) && [cleanName(name), "", "jade"]),
        ...charms.map(({ name, bonus }) => [name, bonusText(bonus), "charms"]),
        ...slots.map(({ name }) => [name, "Symbol level", "symbols"]),
    ];
};

export default definePage({
    id: "w6.sneaking",
    world: 6,
    system: "Sneaking",
    description: "Ninja Knowledge, funeral flowers, the ninjas' items and symbols, the Jade Emporium and charms.",
    // Each tab is found by its own name and words (tabs), and opens there.
    tabs: TABS,
    lines,
    component: SneakingPage,
});
