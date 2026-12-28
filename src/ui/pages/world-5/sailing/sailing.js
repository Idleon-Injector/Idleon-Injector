/**
 * W5 - Sailing
 *
 * One page, the game's sailing screens as its tabs: Boats, Captains, Islands, Artifacts, Loot Pile.
 *
 * Data sources:
 *   gga.Boats[b][3], [5]          - boat b's Loot Value and Speed levels; [0] the captain on it
 *                                   _customBlock_Sailing "BoatFrame" - which of its looks it has at those levels
 *   gga.GemItemsPurchased[8]      - Davey Jones Training buys (gem shop, up to 8): each is +50% boat speed, loot value,
 *                                   artifact find chance and captain EXP, and 4 minutes off the shortest trip
 *                                   (_customBlock_Sailing "DaveyJonesBonus" and "Minimumtraveltime")
 *   gga.Captains[c]               - [0] rarity (0 to 6; -1 an empty slot), [1], [2] its two bonus kinds
 *                                   (cList.CaptainBonuses[k][3] in the game's words), [3] level, [4] EXP, [5], [6] the
 *                                   bonus amounts; slots 0-29 are hired, 30 and up the Recruitment pool. The game's
 *                                   discard sets [0] to -1, [3] to 1 and [4] to 0, not for a captain on a boat
 *                                   (gga.Boats[b][0]) or the last one
 *   gga.Sailing[0][i]             - island i's cloud progress; -1 once unlocked (cList.IslandInfo: one per island)
 *   gga.Sailing[3][n]             - artifact n's tier: 0 not found, 1 found, then Ancient up to Verisimilitude (7);
 *                                   cList.ArtifactInfo[n] [0] its name, [3] and [4] its bonus, [1 + 2t] what tier t adds
 *   gga.Sailing[1][n]             - how many of treasure n you have: 0 is Gold Bars, then two per island in the map's
 *                                   order (the game's item list has only placeholder names for them). An island's own
 *                                   mark in the game is its first one
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputedMany } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { noteLines, UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import {
    bonusText,
    cleanName,
    createIndexedStateGetter,
    linesOf,
    toInt,
    toNum,
    writeManyVerified,
} from "../../../components/views/account/accountShared.js";

const { p } = van.tags;

const plural = (word) => (n) => `${word}${n === 1 ? "" : "s"}`;
const rowsOf = (raw) => toIndexedArray(raw ?? []).map((row) => toIndexedArray(row ?? []));

// ---- Boats -------------------------------------------------------------------------------------------------------

const BOAT_LOOKS = Array.from({ length: 8 }, (_, frame) => `boat:${frame}`);

/** A boat's look goes by its levels together and by another world's unlock, so the game says which one it has. */
const boatLooks = () => {
    const look = createIndexedStateGetter(0);
    let count = 0;
    let turn = 0;
    // Only for the pictures: the page opens, and a save stands, without them.
    const read = async (boats = count) => {
        count = boats;
        const mine = ++turn;
        const frames = await readComputedMany(
            "sailing",
            "BoatFrame",
            Array.from({ length: boats }, (_, boat) => [boat, 0])
        ).catch(() => []);
        if (mine !== turn) return;
        frames.forEach((frame, boat) => frame?.ok && (look(boat).val = toInt(frame.value, { min: 0 })));
    };
    return { read, of: (boat) => `boat:${look(boat).val}` };
};

const DAVEY_GIVES = "1.50x Boat Speed, Loot Value, Artifact Find and Captain EXP each";
const readBoats = async ({ held, looks }) => {
    const [rawBoats, davey] = await Promise.all([gga("Boats"), gga("GemItemsPurchased[8]")]);
    const boats = rowsOf(rawBoats);
    await looks.read(boats.length);
    return [
        {
            id: "gems",
            tab: "boats",
            small: true,
            things: [
                {
                    id: "davey",
                    name: "Davey Jones Training",
                    picture: "page:GemP53",
                    lines: [DAVEY_GIVES, "From the gem shop."],
                    search: DAVEY_GIVES,
                    // The buys the game holds, above the shop's 8 too: the field brings them down.
                    fields: [
                        { label: "Bought", path: "GemItemsPurchased[8]", value: toInt(davey, { min: 0 }), max: 8 },
                    ],
                },
            ],
        },
        {
            id: "boats",
            tab: "boats",
            label: "Boats",
            word: plural("boat"),
            sets: [
                { field: "loot", label: "Loot Value" },
                { field: "speed", label: "Speed" },
            ],
            things: boats.map((boat, index) => {
                const id = `boat${index}`;
                return {
                    id,
                    name: `Boat ${index + 1}`,
                    picture: () => looks.of(index),
                    looks: BOAT_LOOKS,
                    note: () => noteLines(`Loot ${held(id, "loot")}`, `Speed ${held(id, "speed")}`),
                    fields: [
                        {
                            key: "loot",
                            label: "Loot Value",
                            path: `Boats[${index}][3]`,
                            value: toInt(boat[3], { min: 0 }),
                        },
                        { key: "speed", label: "Speed", path: `Boats[${index}][5]`, value: toInt(boat[5], { min: 0 }) },
                    ],
                };
            }),
        },
    ];
};

// ---- Captains ----------------------------------------------------------------------------------------------------

const OWNED_SLOTS = 30;
const MAX_RARITY = 6;
const CAPTAIN_LOOKS = Array.from({ length: MAX_RARITY + 1 }, (_, rarity) => `captain:${rarity}`);
// The most each rarity (0 to 6) rolls for each bonus kind, as the game rolls it.
const BONUS_MAX = [
    [4, 11, 18, 26, 33, 40, 47],
    [7, 19, 31, 43, 55, 67, 79],
    [7, 19, 31, 43, 55, 67, 79],
    [3, 9, 15, 21, 27, 33, 39],
    [3, 7, 12, 17, 22, 27, 31],
];

// Removing a hired captain, the way the game's own discard does it (its sailing screen): the slot's rarity goes to -1,
// its level back to 1 and its EXP to 0, and nothing else moves. Like the game it won't take a captain that is on a boat,
// or the last one.
const removeCaptain = async (slot) => {
    const [boats, captains] = (await Promise.all([gga("Boats"), gga("Captains")])).map(rowsOf);
    if (boats.some((boat) => toNum(boat[0], -1) === slot)) throw new Error("It's on a boat. Take it off first.");
    const hired = captains.slice(0, OWNED_SLOTS).filter((captain) => toNum(captain[0], -1) >= 0);
    if (hired.length < 2) throw new Error("Can't remove your last captain.");
    await writeManyVerified([
        {
            path: `Captains[${slot}][0]`,
            value: -1,
            says: { word: (rarity) => (rarity === -1 ? "Removed" : "Hired") },
        },
        { path: `Captains[${slot}][3]`, value: 1, says: { beside: true } },
        { path: `Captains[${slot}][4]`, value: 0, says: { beside: true } },
    ]);
};

const readCaptains = async ({ held }) => {
    const [rawCaptains, rawKinds] = await Promise.all([gga("Captains"), readCList("CaptainBonuses")]);
    // A kind in a word or two ("Boat Speed"), without its "%" and its trailing "Rate" or "Chance".
    const kinds = rowsOf(rawKinds).map((kind, index) =>
        (bonusText(kind[3]) || `Bonus ${index + 1}`).replace(/ %$/, "").replace(/ (Rate|Chance)$/, "")
    );
    // A low-rarity captain has one bonus: the game keeps -1 for the other.
    const steps = [{ value: -1, label: "None" }, ...kinds.map((label, value) => ({ value, label }))];
    // An empty slot (rarity -1) holds no captain.
    const captains = rowsOf(rawCaptains)
        .map((captain, slot) => ({ captain, slot }))
        .filter(({ captain }) => toNum(captain[0], -1) >= 0);
    const thingOf = ({ captain, slot }) => {
        const id = `captain${slot}`;
        const name = `Captain ${slot + 1}`;
        const bonuses = () =>
            [held(id, "kind1"), held(id, "kind2")]
                .filter((kind) => kind >= 0)
                .map((kind) => kinds[kind] ?? `Bonus ${kind + 1}`);
        const bonus = (n) => [
            {
                key: `kind${n}`,
                label: n === 1 ? "First bonus" : "Second bonus",
                path: `Captains[${slot}][${n}]`,
                value: toNum(captain[n], -1),
                steps,
            },
            {
                key: `amount${n}`,
                label: n === 1 ? "First amount" : "Second amount",
                path: `Captains[${slot}][${n + 4}]`,
                value: toInt(captain[n + 4], { min: 0 }),
                // No kind, or one this page doesn't know, has no most.
                max: () => BONUS_MAX[held(id, `kind${n}`)]?.[held(id, "rarity")] ?? Infinity,
            },
        ];
        return {
            id,
            name,
            picture: () => `captain:${held(id, "rarity")}`,
            looks: CAPTAIN_LOOKS,
            // Two lines for the bonuses either way: the levels stand on one line.
            note: () => noteLines(`Lv ${held(id, "level")}`, bonuses()[0] ?? "\u00a0", bonuses()[1] ?? "\u00a0"),
            search: () => bonuses().join(" "),
            bare: () => false,
            fields: [
                { key: "level", path: `Captains[${slot}][3]`, value: toInt(captain[3], { min: 0 }) },
                {
                    key: "exp",
                    label: "EXP",
                    path: `Captains[${slot}][4]`,
                    value: toNum(captain[4], 0),
                    running: true,
                },
                {
                    key: "rarity",
                    label: "Rarity",
                    path: `Captains[${slot}][0]`,
                    value: toInt(captain[0], { min: 0 }),
                    max: MAX_RARITY,
                },
                ...bonus(1),
                ...bonus(2),
            ],
            // A pool offer is the shop's, not yours to remove.
            ...(slot < OWNED_SLOTS && {
                remove: {
                    label: "Remove captain",
                    question: `Remove ${name}?`,
                    yes: "Remove it",
                    write: () => removeCaptain(slot),
                },
            }),
        };
    };
    const groupOf = (id, label, own) => ({
        id,
        tab: "captains",
        label,
        word: plural("captain"),
        fits: kinds,
        // Set all sets each captain's level; its EXP stays its own.
        sets: [{ field: "level", label: "Level" }],
        things: own.map(thingOf),
    });
    return [
        groupOf(
            "captains",
            "Captains",
            captains.filter(({ slot }) => slot < OWNED_SLOTS)
        ),
        groupOf(
            "pool",
            "Recruitment pool",
            captains.filter(({ slot }) => slot >= OWNED_SLOTS)
        ),
    ];
};

// ---- Islands -----------------------------------------------------------------------------------------------------

const UNLOCKED = -1;
const ISLAND_NAMES = [
    "Safari Island",
    "Beachy Coast",
    "Isolated Woods",
    "Rocky Peaks",
    "Stormy North",
    "Snowy South",
    "Toxic Bay Inc",
    "Candied Island",
    "Fungi Meadows",
    "Cloudy Quay",
    "Dungeon Cove",
    "Crystal Enclave",
    "Petulent Garage",
    "Isle Of Note",
    "The Edge",
    "Worlds End",
    "The Maw",
];
const islandName = (index) => ISLAND_NAMES[index] ?? `Island ${index + 1}`;

const readIslands = async () => {
    const [rawProgress, rawInfo] = await Promise.all([gga("Sailing[0]"), readCList("IslandInfo")]);
    const progress = toIndexedArray(rawProgress ?? []);
    return [
        {
            id: "islands",
            tab: "islands",
            word: plural("island"),
            // One on its way keeps its cloud progress: Lock all takes only the unlocked ones.
            flip: { on: "Unlock all", did: "unlocked", off: { label: "Lock all", verb: "Lock" } },
            things: toIndexedArray(rawInfo ?? []).map((_, index) => ({
                id: `island${index}`,
                name: islandName(index),
                picture: `treasure:${1 + 2 * index}`,
                on: {
                    label: "Unlocked",
                    off: "Locked",
                    path: `Sailing[0][${index}]`,
                    value: toNum(progress[index], 0) === UNLOCKED,
                    held: [0, UNLOCKED],
                    takesMore: true, // how far the way there was goes
                },
            })),
        },
    ];
};

// ---- Artifacts ---------------------------------------------------------------------------------------------------

// The game's tiers, in order (its patch note: "Ancient, Eldritch, Sovereign, Omnipotent, Transcendent, then
// Verisimilitude").
const TIERS = [
    "Not found",
    "Found",
    "Ancient",
    "Eldritch",
    "Sovereign",
    "Omnipotent",
    "Transcendent",
    "Verisimilitude",
];
const tierName = (tier) => TIERS[tier] ?? `Tier ${tier}`;

const readArtifacts = async ({ held }) => {
    const [rawTiers, rawInfo] = await Promise.all([gga("Sailing[3]"), readCList("ArtifactInfo")]);
    const tiers = toIndexedArray(rawTiers ?? []);
    return [
        {
            id: "artifacts",
            tab: "artifacts",
            word: plural("artifact"),
            reset: { label: "Reset all", verb: "Reset", to: "to not found" },
            things: rowsOf(rawInfo).map((info, index) => {
                const id = `artifact${index}`;
                const bonus = Number(info[3]);
                return {
                    id,
                    name: cleanName(info[0], `Artifact ${index + 1}`),
                    picture: `artifact:${index}`,
                    // "Total Bonus" is a number only the game's own screen has.
                    words: upgradeWords(String(info[4] ?? "").replace(/[\s_@]*Total[_ ]Bonus:.*$/i, ""), () =>
                        Number.isFinite(bonus) ? bonus : null
                    ),
                    note: tierName,
                    // The tier the game holds, above the max too: Max all brings it down.
                    fields: [
                        {
                            key: "tier",
                            label: "Tier",
                            path: `Sailing[3][${index}]`,
                            value: toInt(tiers[index], { min: 0 }),
                            max: TIERS.length - 1,
                        },
                    ],
                    // What the tier it has makes of it (the game says one line for each from Ancient on), under the field:
                    // its length changes with the tier.
                    more: () =>
                        p({ class: "press-under" }, () => {
                            const tier = held(id, "tier");
                            const adds = tier > 1 ? cleanName(info[1 + 2 * tier], "") : "";
                            return adds ? `${tierName(tier)}: ${adds}` : tierName(tier);
                        }),
                };
            }),
        },
    ];
};

// ---- Loot Pile ---------------------------------------------------------------------------------------------------

const readLootPile = async () => {
    const [rawAmounts, rawIslands] = await Promise.all([gga("Sailing[1]"), readCList("IslandInfo")]);
    const amounts = toIndexedArray(rawAmounts ?? []);
    // Each island has two treasures, after the Gold Bars. The game's item list holds no names for them (only
    // placeholders), so each is named by the island it comes from, as the Loot Pile groups them.
    const count = Math.max(amounts.length, 1 + toIndexedArray(rawIslands ?? []).length * 2);
    return [
        {
            id: "lootpile",
            tab: "lootpile",
            word: plural("treasure"),
            things: Array.from({ length: count }, (_, index) => {
                const island = islandName(Math.floor((index - 1) / 2));
                const n = ((index - 1) % 2) + 1;
                return {
                    id: `treasure${index}`,
                    // Its number stays with the last word where the name takes two lines.
                    name: index ? `${island}\u00a0${n}` : "Gold Bars",
                    full: index ? `${island} treasure ${n}` : "Gold Bars",
                    picture: `treasure:${index}`,
                    fields: [
                        {
                            label: "Amount",
                            path: `Sailing[1][${index}]`,
                            value: toNum(amounts[index], 0),
                            running: true,
                        },
                    ],
                };
            }),
        },
    ];
};

// ---- The page ----------------------------------------------------------------------------------------------------

// `inCards`: what stands on the right of a pressed one only, so the search opens the tab.
const TABS = [
    {
        id: "boats",
        label: "Boats",
        keywords: [
            "Davey Jones Training",
            "Davey Jones",
            "Gem shop",
            "Limited",
            "Fomo",
            "Loot Value",
            "Boat Speed",
            "Bought",
        ],
        inCards: ["Bought"],
    },
    {
        id: "captains",
        label: "Captains",
        keywords: [
            "Recruitment",
            "Captain bonus",
            "Captain level",
            "Captain EXP",
            "Captain rarity",
            "Remove captain",
            "Artifact Find",
            "Recruitment pool",
            "Rarity",
        ],
        inCards: ["Rarity"],
    },
    { id: "islands", label: "Islands", keywords: ["Clouds", "Sailing map"] },
    {
        id: "artifacts",
        label: "Artifacts",
        keywords: ["Ancient", "Eldritch", "Sovereign", "Omnipotent", "Transcendent", "Verisimilitude", "Tier"],
        inCards: ["Tier"],
    },
    { id: "lootpile", label: "Loot Pile", keywords: ["Currency", "Treasure", "Gold Bars", "Sailing currency"] },
];

const Sailing = () => {
    const looks = boatLooks();
    return UpgradesPage({
        title: "Sailing",
        description: "Boats, captains, islands, artifacts and the loot pile.",
        page: "w5.sailing",
        what: "Sailing",
        word: plural("thing"),
        tabs: TABS.map(({ id, label }) => ({ id, label })),
        // Five tabs: on a phone they take two rows instead of running off the side.
        tabbed: { wrap: true },
        read: async ({ held }) => {
            const parts = [readBoats, readCaptains, readIslands, readArtifacts, readLootPile];
            return (await Promise.all(parts.map((part) => part({ held, looks })))).flat();
        },
        // A save can give a boat its next look.
        gives: async () => {
            await looks.read();
            return [];
        },
    });
};

// Its lines, for the menu's search.
const lines = async () => [
    ...ISLAND_NAMES.map((name) => [name]),
    ...linesOf(await readCList("ArtifactInfo"), (artifact) => [cleanName(artifact[0]), bonusText(artifact[4])]),
];

export default definePage({
    id: "w5.sailing",
    world: 5,
    system: "Sailing",
    description: "Boats, captains, islands, artifacts and the loot pile.",
    // Each tab is found by its own name and words (tabs), and opens there.
    tabs: TABS,
    lines,
    component: Sailing,
});
