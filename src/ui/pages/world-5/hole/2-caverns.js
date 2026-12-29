/**
 * W5 - Hole › Caverns
 *
 * The Hole's caverns, picked by a row of their pictures in the game's order. A cavern that has parts of its own
 * (Fountain's coins, water and three waters' upgrades) shows them as groups, never as tabs in a tab. One read of the
 * game fills every cavern.
 *
 * Data sources (gga.Holes is one list per system):
 *   Holes[9]            - resources: layer resources [0..9], harp notes [10..19], rupies [20..29], fountain coins [30..]
 *   Holes[7][c]         - opals found in cavern c, by its place in CAVERNS; the game counts them apart from the layers,
 *                         runs and kills that give one, and the Villagers' Opals tab has the same numbers
 *   Holes[8]            - the Well's bars filled
 *   Holes[11]           - counters: Motherlode [0, 1], Hive [2, 3], Evertree [4, 5], Trench [6, 7], Den [8],
 *                         monument runs [11..13], lamp bonuses [24], Grotto [26..28], white/black rupies [38, 39],
 *                         jars broken [40..49], Temple [55..63], Gambit [65..70], fountain [80, 81, 84]
 *   Holes[14][2m]       - monument m's AFK hours; Holes[15][10m + n] its bonus n (cList.HolesInfo[32] says what)
 *   Holes[16], [17]     - the Bell's improvement methods (HolesInfo[60]) and random bonuses (HolesInfo[59], pairs)
 *   Holes[19][2s]       - harp string s's level; [2s + 1] its EXP
 *   Holes[21]           - lamp wishes (cList.LampWishes names them)
 *   Holes[24]           - jar collectibles (cList.HolesInfo[67]: "NAME|base|Filler|bonus")
 *   Holes[30], [33]     - fountain lucky coins (-1 while locked) and each water's fill bar
 *   Holes[31][w], [32][w] - water w's upgrade levels and marbles (cList.HoleFountUPG[w][n]: [0] name, [7] bonus)
 *   Spelunk[18][29]     - the legend talent that raises what every jar collectible gives (LegendTalents[29][2] a level)
 *   OptionsListAccount  - [355] Rupie Slugs (a past gem shop buy: each is 1.5x Jar Rupie value,
 *                         _customBlock_Holes Math.pow(1.5, OLA[355])), [601] rubber duckies, and the Cove:
 *                         [630 + n] Crystal Glunko upgrades (RandoListo2[11] names, [12] bonuses), [654 + s] shapes
 *                         (ItemDefinitionsGET.h.HoleGshape{s}), [666], [667] the shapes in focus, [604] bought
 *                         today, [668] Glunko kills
 *
 * Pictures: the game's "Hole" files, by the number of the thing in its own list. What the game only counts or writes
 * down (a monument's bonuses, the Bell's, layers completed) has none: its name and number stand alone, and the cavern's
 * own picture is on the right.
 */

import { definePage } from "../../../menu/menuModel.js";
import van from "../../../vendor/van-1.6.0.js";
import { gga, readCList, readGgaEntries } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { GamePicture, loadPictures } from "../../../components/views/account/components/GamePicture.js";
import { ROW_PICTURE } from "../../../components/views/account/components/PictureRow.js";
import {
    amountText,
    noteLines,
    UpgradesPage,
    upgradeWords,
} from "../../../components/views/account/components/UpgradesPage.js";
import {
    bonusText,
    cleanName,
    normalCase,
    toInt,
    toNum,
    unwrapH,
} from "../../../components/views/account/accountShared.js";

const { p } = van.tags;

const plural = (word) => (n) => `${word}${n === 1 ? "" : "s"}`;

const RESOURCES = [
    "Gravel",
    "Goldust",
    "Redstone",
    "Mythril",
    "Cobaltine",
    "Bruntine",
    "Freezium",
    "Sweetium",
    "Rad Coral",
    "Hyper Coral",
];
const NOTES = [
    "Crotchet Note",
    "Natural Note",
    "Bass Note",
    "Treble Note",
    "Eighth Note",
    "Quaver Note",
    "Sharp Note",
    "(F)Clef Note",
    "(G)Clef Note",
    "Sixteenth Note",
];
const STRINGS = ["C", "D", "E", "F", "G", "A"];
const JAR_TALENT = 29;
const JARS = ["Simple", "Tall", "Ornate", "Great", "Enchanted", "Artisan", "Epic", "Gilded", "Ceremony", "Heirloom"];
// The game draws its rupies and names none: these are the community wiki's names (idleon.wiki, Module:Caverns
// RUPIE_NAMES, 2026-11-24), rupie 1 first. Each keeps its number under its name, so "Rupie 3" still finds it.
const RUPIES = [
    "Basic Red Rupie",
    "Basic Green Rupie",
    "Basic Blue Rupie",
    "Decent Yellow Rupie",
    "Decent Pink Rupie",
    "Decent Green Rupie",
    "Elegant Orange Rupie",
    "Elegant Blue Rupie",
    "Elegant Purple Rupie",
    "Master Rupie",
];
const COINS = ["Bronze", "Silver", "Gold", "Dollar", "Credit", "Treasury", "Moolah", "Shilling", "Greane"];
const WATERS = ["Blue", "Yellow", "Green"];
const COVE_UPGRADES = 630;
const COVE_SHAPES = 654;
const SHAPES = 12;
const PER_COLOUR = 6;
const COVE_OPTIONS = [355, 601, 604, 666, 667, 668];

// A number the game keeps, as a thing's field: a counter in Holes[11], or one by its own path.
const amount = (path, value, more = {}) => ({ label: "Amount", path, value: toNum(value, 0), ...more });
const counter = (data, index, name, more = {}) => ({
    id: `c${index}`,
    name,
    fields: [amount(`Holes[11][${index}]`, data.holes[11]?.[index], more)],
});
const option = (data, index) => data.options[String(index)] ?? 0;

/** What a cavern only counts: names and numbers, its own picture on the right. */
const counts = (label, things) => ({
    id: label,
    label,
    word: plural("number"),
    words: true,
    things,
    // One alone is changed where it is pressed: there is no "all".
    ...(things.length < 2 && { sets: [] }),
});
// One that runs into the millions says so ({ running }): its − and + move it by a step one can see.
const RUNNING = { running: true };
const counters = (list) => (data) => [
    {
        ...counts(
            "counts",
            list.map(([index, name, more]) => counter(data, index, name, more))
        ),
        label: "",
    },
];

const named = (name, number) => ({ name, full: name === number ? name : `${name} (${number})` });

/** A bonus is named by what it gives, and keeps its number (a few give the same). */
const bonusThing = (id, number, raw, path, value) => ({
    id,
    ...named(normalCase(bonusText(raw)).replace(/ %$/, "") || number, number),
    search: number,
    fields: [{ path, value: toNum(value, 0) }],
});
const bonuses = (n) => (n === 1 ? "bonus" : "bonuses");

const monument = (m, name) => (data) => [
    {
        ...counts(`Monument of ${name}`, [
            {
                id: "afk",
                name: "AFK hours",
                fields: [amount(`Holes[14][${2 * m}]`, data.holes[14]?.[2 * m], { label: "Hours", running: true })],
            },
            counter(data, 11 + m, "Time since the last run"),
        ]),
        // Hours and a run's clock are no "all": each is changed where it is pressed.
        sets: [],
    },
    {
        id: "bonuses",
        label: "Bonuses",
        word: bonuses,
        words: true,
        things: Array.from({ length: 10 }, (_, n) => {
            const index = 10 * m + n;
            return bonusThing(
                `bonus${index}`,
                `Bonus ${n + 1}`,
                data.monuments[index],
                `Holes[15][${index}]`,
                data.holes[15]?.[index]
            );
        }),
    },
];

const CAVERNS = [
    {
        id: "well",
        label: "The Well",
        groups: (data, { held }) => [
            {
                id: "resources",
                word: plural("resource"),
                sets: [
                    { field: "amount", label: "Amount" },
                    { field: "bars", label: "Bars filled" },
                ],
                things: RESOURCES.map((name, n) => {
                    const id = `resource${n}`;
                    return {
                        id,
                        name,
                        picture: `hole:WellFill${n + 1}`,
                        note: (now) =>
                            noteLines(amountText(now), `${held(id, "bars")} ${plural("bar")(held(id, "bars"))}`),
                        fields: [
                            amount(`Holes[9][${n}]`, data.holes[9]?.[n], { key: "amount", running: true }),
                            amount(`Holes[8][${n}]`, data.holes[8]?.[n], { key: "bars", label: "Bars filled" }),
                        ],
                    };
                }),
            },
        ],
    },
    {
        id: "motherlode",
        label: "Motherlode",
        groups: counters([
            [0, "Ore mined this layer", RUNNING],
            [1, "Layers completed"],
        ]),
    },
    { id: "den", label: "The Den", groups: counters([[8, "Highscore", RUNNING]]) },
    { id: "bravery", label: "Bravery", groups: monument(0, "Bravery") },
    {
        id: "bell",
        label: "The Bell",
        groups: (data) => [
            {
                id: "methods",
                label: "Improvement methods",
                word: plural("method"),
                words: true,
                // Four of the six give the same: their numbers tell them apart.
                things: data.bellMethods.map((raw, n) => ({
                    ...bonusThing(`method${n}`, `Method ${n + 1}`, raw, `Holes[16][${n}]`, data.holes[16]?.[n]),
                    note: (level) => noteLines(`Method ${n + 1}`, `Lv ${amountText(level)}`),
                })),
            },
            {
                id: "random",
                label: "Random bonuses",
                word: bonuses,
                words: true,
                things: data.bellRandom.map((raw, n) =>
                    bonusThing(`random${n}`, `Bonus ${n + 1}`, raw, `Holes[17][${n}]`, data.holes[17]?.[n])
                ),
            },
        ],
    },
    {
        id: "harp",
        label: "The Harp",
        groups: (data) => [
            {
                id: "notes",
                label: "Notes",
                word: plural("note"),
                columns: [10, 5],
                things: NOTES.map((name, n) => ({
                    id: `note${n}`,
                    name,
                    picture: `hole:HarpNote${n}`,
                    fields: [amount(`Holes[9][${10 + n}]`, data.holes[9]?.[10 + n], RUNNING)],
                })),
            },
            {
                id: "strings",
                label: "Strings",
                word: plural("string"),
                columns: [10, 5],
                // Set all sets each string's level; its EXP stays its own.
                sets: [{ field: "level", label: "Level" }],
                things: STRINGS.map((note, s) => ({
                    id: `string${s}`,
                    name: `${note} string`,
                    picture: `hole:String${s}`,
                    fields: [
                        {
                            key: "level",
                            path: `Holes[19][${2 * s}]`,
                            value: toInt(data.holes[19]?.[2 * s], { min: 0 }),
                            spends: "exp",
                        },
                        amount(`Holes[19][${2 * s + 1}]`, data.holes[19]?.[2 * s + 1], {
                            key: "exp",
                            label: "EXP",
                            running: true,
                        }),
                    ],
                })),
            },
        ],
    },
    {
        id: "lamp",
        label: "The Lamp",
        groups: (data) => [
            {
                id: "lamp",
                small: true,
                things: [
                    {
                        ...counter(data, 24, "Bonuses unlocked", { label: "Unlocked", max: 11 }),
                        picture: "hole:LampWish",
                    },
                ],
            },
            {
                id: "wishes",
                label: "Wishes",
                word: (n) => (n === 1 ? "wish" : "wishes"),
                things: data.wishes
                    .map((raw, n) => ({
                        id: `wish${n}`,
                        name: cleanName(toIndexedArray(raw ?? [])[0]),
                        picture: `hole:LampUpg${n}`,
                        fields: [amount(`Holes[21][${n}]`, data.holes[21]?.[n], { label: "Wished" })],
                    }))
                    .filter(({ name }) => name),
            },
        ],
    },
    {
        id: "hive",
        label: "The Hive",
        groups: counters([
            [2, "Bugs caught this harvest", RUNNING],
            [3, "Harvests completed"],
        ]),
    },
    {
        id: "grotto",
        label: "Grotto",
        groups: counters([
            [26, "Colonies cleared"],
            [27, "Gloomies killed this colony", RUNNING],
            [28, "Gloomies killed in all", RUNNING],
        ]),
    },
    { id: "justice", label: "Justice", groups: monument(1, "Justice") },
    {
        id: "jars",
        label: "The Jars",
        groups: (data) => [
            {
                id: "rupies",
                label: "Rupies",
                word: plural("rupie"),
                things: [
                    ...RUPIES.map((name, n) => ({
                        id: `rupie${n}`,
                        name,
                        picture: `hole:JarR${n}`,
                        lines: [`Rupie ${n + 1}`],
                        search: `Rupie ${n + 1}`,
                        fields: [amount(`Holes[9][${20 + n}]`, data.holes[9]?.[20 + n], RUNNING)],
                    })),
                    { ...counter(data, 38, "White rupies found", RUNNING), picture: "hole:JarR10" },
                    { ...counter(data, 39, "Black rupies found", RUNNING), picture: "hole:JarR11" },
                ],
            },
            {
                id: "collectibles",
                label: "Collectibles",
                word: plural("collectible"),
                // The legend talent "What's in your Jar?" makes each of them give more.
                things: data.collectibles.map((raw, n) => {
                    const [name, each, , bonus] = String(raw ?? "").split("|");
                    return {
                        id: `collectible${n}`,
                        name: normalCase(name || `Collectible ${n + 1}`),
                        picture: `hole:JarC${n}`,
                        words: upgradeWords(bonus, (level) => Number(each) * level * data.jarBoost),
                        fields: [{ path: `Holes[24][${n}]`, value: toNum(data.holes[24]?.[n], 0) }],
                    };
                }),
            },
            {
                id: "broken",
                label: "Jars broken",
                word: plural("jar"),
                things: JARS.map((jar, n) => ({
                    ...counter(data, 40 + n, `${jar} Jars`),
                    picture: `hole:Jar${n}`,
                })),
            },
            counts("From the gem shop", [
                {
                    id: "slugs",
                    name: "Rupie Slugs",
                    lines: ["1.5x Jar Rupie value each"],
                    search: "Jar Rupie value",
                    fields: [amount("OptionsListAccount[355]", option(data, 355), { label: "Bought" })],
                },
            ]),
        ],
    },
    {
        id: "evertree",
        label: "Evertree",
        groups: counters([
            [4, "Everlog chopped this trunk", RUNNING],
            [5, "Trunks whittled"],
        ]),
    },
    { id: "wisdom", label: "Wisdom", groups: monument(2, "Wisdom") },
    {
        id: "gambit",
        label: "Gambit",
        groups: counters([
            [65, "King's Gambit"],
            [66, "Horsey's Gambit"],
            [67, "Bishop's Gambit"],
            [68, "Queen's Gambit"],
            [69, "Castle's Gambit"],
            [70, "Noob's Gambit"],
        ]),
    },
    {
        id: "temple",
        label: "Temple",
        groups: counters([
            [56, "Torches"],
            [57, "Illuminate upgrades bought"],
            [58, "Search upgrade level"],
            [59, "Amplify upgrades bought"],
            [55, "Centurions killed"],
            [63, "Golems killed"],
        ]),
    },
    {
        id: "fountain",
        label: "Fountain",
        groups: (data, { held }) => [
            {
                id: "coins",
                label: "Coins",
                word: plural("coin"),
                columns: [9, 5],
                sets: [
                    { field: "coins", label: "Coins" },
                    { field: "lucky", label: "Lucky coins" },
                ],
                things: COINS.map((coin, c) => {
                    const id = `coin${c}`;
                    const isLocked = () => held(id, "lucky") === -1;
                    return {
                        id,
                        name: `${coin} coins`,
                        picture: `hole:FountainCoin${c}`,
                        note: (now) => noteLines(amountText(now), isLocked() ? "\u00a0" : `Lucky ${held(id, "lucky")}`),
                        search: "Lucky coin",
                        fields: [
                            amount(`Holes[9][${30 + c}]`, data.holes[9]?.[30 + c], { key: "coins", running: true }),
                            {
                                key: "lucky",
                                label: "Lucky coin",
                                path: `Holes[30][${c}]`,
                                value: toNum(data.holes[30]?.[c], -1),
                                min: -1,
                                locked: -1,
                            },
                        ],
                        more: () =>
                            p({ class: "press-under" }, () => (isLocked() ? "At -1 its lucky coin is locked." : "")),
                    };
                }),
            },
            {
                id: "water",
                label: "Water",
                word: plural("water"),
                columns: [9, 5],
                things: WATERS.map((water, w) => ({
                    id: `water${w}`,
                    name: `${water} Water`,
                    picture: `hole:FountainBar${w}`,
                    search: "Fill bar",
                    fields: [amount(`Holes[33][${w}]`, data.holes[33]?.[w], { label: "Fill bar", running: true })],
                })),
            },
            {
                id: "fountain",
                label: "The Fountain",
                word: plural("number"),
                words: true,
                // A water, marbles, lanterns and duckies are no "all".
                sets: [],
                things: [
                    {
                        id: "use",
                        name: "Water in use",
                        note: (water) => `${WATERS[water] ?? WATERS[0]} Water`,
                        bare: () => false,
                        fields: [
                            {
                                label: "Water",
                                path: "Holes[11][80]",
                                value: toInt(data.holes[11]?.[80], { min: 0 }),
                                steps: WATERS.map((label, value) => ({ label, value })),
                            },
                        ],
                    },
                    counter(data, 81, "Marbles"),
                    counter(data, 84, "Lanterns used", { max: 12 }),
                    {
                        id: "duckies",
                        name: "Rubber duckies",
                        fields: [amount("OptionsListAccount[601]", option(data, 601))],
                    },
                ],
            },
            ...WATERS.map((water, w) => ({
                id: `upgrades${w}`,
                label: `${water} Water upgrades`,
                word: plural("upgrade"),
                job: { id: "upgrades" },
                sets: [
                    { field: "level", label: "Upgrade levels" },
                    { field: "marbles", label: "Marbles" },
                ],
                things: toIndexedArray(data.fountain[w] ?? []).map((raw, n) => {
                    const def = toIndexedArray(raw ?? []);
                    const id = `upgrade${w}-${n}`;
                    const number = (group) => ({
                        path: `Holes[${group}][${w}][${n}]`,
                        value: toInt(toIndexedArray(data.holes[group]?.[w] ?? [])[n], { min: 0 }),
                    });
                    return {
                        id,
                        name: cleanName(def[0], `${water} Water upgrade ${n + 1}`),
                        picture: `hole:FountainUpg${w}_${n}`,
                        words: upgradeWords(def[7]),
                        note: (level) =>
                            noteLines(`Lv ${level}`, `${held(id, "marbles")} ${plural("marble")(held(id, "marbles"))}`),
                        fields: [
                            { key: "level", ...number(31) },
                            { key: "marbles", label: "Marbles", ...number(32) },
                        ],
                    };
                }),
            })),
        ],
    },
    {
        id: "trench",
        label: "Trench",
        groups: counters([
            [6, "Fish caught this layer", RUNNING],
            [7, "Layers completed"],
        ]),
    },
    {
        id: "cove",
        label: "The Cove",
        groups: (data, { held }) => {
            const shapeName = (s) => cleanName(unwrapH(data.shapes[`HoleGshape${s}`])?.displayName, `Shape ${s + 1}`);
            const shapes = Array.from({ length: SHAPES }, (_, s) => ({
                id: `shape${s}`,
                name: shapeName(s),
                picture: `hole:Gshape${s}`,
                fields: [amount(`OptionsListAccount[${COVE_SHAPES + s}]`, option(data, COVE_SHAPES + s), RUNNING)],
            }));
            const shapesOf = (label, own) => ({ id: label, label, word: plural("shape"), things: own });
            // 0 is none; 1 to 6 pick a shape of that colour.
            const focusOf = (index, colour, own) => {
                const id = `focus${index}`;
                const inFocus = () => own[held(id, "focus") - 1];
                return {
                    id,
                    name: `${colour} in focus`,
                    search: "Shape in focus",
                    picture: () => (inFocus() ?? own[0]).picture,
                    looks: own.map(({ picture }) => picture),
                    note: () => inFocus()?.name ?? "None",
                    bare: () => !inFocus(),
                    fields: [
                        {
                            key: "focus",
                            label: "Shape",
                            path: `OptionsListAccount[${index}]`,
                            value: toInt(option(data, index), { min: 0 }),
                            steps: [
                                { value: 0, label: "None" },
                                ...own.map(({ name }, s) => ({ value: s + 1, label: name })),
                            ],
                        },
                    ],
                };
            };
            const [blue, purple] = [shapes.slice(0, PER_COLOUR), shapes.slice(PER_COLOUR)];
            return [
                { id: "focus", small: true, things: [focusOf(666, "Blue", blue), focusOf(667, "Purple", purple)] },
                shapesOf("Blue shapes", blue),
                shapesOf("Purple shapes", purple),
                {
                    id: "upgrades",
                    label: "Upgrades",
                    word: plural("upgrade"),
                    words: true,
                    things: data.coveNames
                        .map((raw, n) => ({
                            id: `cove${n}`,
                            name: cleanName(raw),
                            words: upgradeWords(data.coveBonuses[n]),
                            fields: [
                                {
                                    path: `OptionsListAccount[${COVE_UPGRADES + n}]`,
                                    value: toInt(option(data, COVE_UPGRADES + n), { min: 0 }),
                                },
                            ],
                        }))
                        // The game's placeholder for an upgrade still to come ("... my man, not yet").
                        .filter(({ name }, n) => name && !/not yet/i.test(String(data.coveBonuses[n] ?? ""))),
                },
                counts("Counts", [
                    {
                        id: "today",
                        name: "Upgrades bought today",
                        fields: [amount("OptionsListAccount[604]", option(data, 604))],
                    },
                    {
                        id: "kills",
                        name: "Crystal Glunko kills",
                        fields: [amount("OptionsListAccount[668]", option(data, 668), RUNNING)],
                    },
                ]),
            ];
        },
    },
];

const readCaverns = async () => {
    const [rawHoles, lists, options, jarTalent] = await Promise.all([
        gga("Holes"),
        Promise.all(
            // game names: clist
            [
                "HolesInfo[32]",
                "HolesInfo[59]",
                "HolesInfo[60]",
                "LampWishes",
                "HolesInfo[67]",
                "HoleFountUPG",
                "RandoListo2[11]",
                "RandoListo2[12]",
                "LegendTalents",
            ].map((path) => readCList(path))
        ),
        readGgaEntries(
            "OptionsListAccount",
            [
                ...COVE_OPTIONS,
                ...Array.from({ length: 24 }, (_, n) => COVE_UPGRADES + n),
                ...Array.from({ length: SHAPES }, (_, s) => COVE_SHAPES + s),
            ].map(String)
        ),
        gga(`Spelunk[18][${JAR_TALENT}]`),
    ]);
    const [monuments, bellRandom, bellMethods, wishes, collectibles, fountain, coveNames, coveBonuses, talents] =
        lists.map((list) => toIndexedArray(list ?? []));
    const shapeIds = Array.from({ length: SHAPES }, (_, s) => `HoleGshape${s}`);
    return {
        holes: toIndexedArray(rawHoles ?? []).map((part) => toIndexedArray(part ?? [])),
        monuments,
        bellRandom: bellRandom.filter((_, i) => i % 2 === 0),
        bellMethods,
        wishes,
        collectibles: collectibles.slice(0, 40),
        jarBoost: 1 + (toNum(jarTalent, 0) * toNum(toIndexedArray(talents[JAR_TALENT] ?? [])[2], 0)) / 100,
        fountain,
        coveNames,
        coveBonuses,
        options,
        shapes: await readGgaEntries("ItemDefinitionsGET.h", shapeIds, ["displayName"]),
    };
};

// A cavern as it stands in the Hole, by its place there (HolePOI<n>); the Jars by how many of them stand, 10_0 the first.
const doorOf = (_, n) => `POI${n === 10 ? "10_0" : n}`;

// The opals found in the cavern, over what else it has: raising its layers or runs here gives none (Lumi, 2026-12-29).
const opals = (data, n, label) => ({
    id: "opals",
    small: true,
    things: [
        {
            id: "opals",
            name: "Opals",
            search: label,
            picture: "page:Opal",
            fields: [amount(`Holes[7][${n}]`, data.holes[7]?.[n])],
        },
    ],
});

// A cavern's groups as the page takes them: on its own tab, each id its own, its picture where a thing has none.
const groupsOf = (data, page) =>
    CAVERNS.flatMap(({ id, label, groups }, n) => {
        const own = (key) => `${id}-${key}`;
        const holds = (thing, key) => page.held(own(thing), key);
        return [opals(data, n, label), ...groups(data, { ...page, held: holds })].map((group) => ({
            ...group,
            id: own(group.id),
            tab: id,
            picture: `hole:${doorOf(null, n)}`,
            ...(group.job && { job: { ...group.job, id: own(group.job.id) } }),
            things: group.things.map((thing) => ({ ...thing, id: own(thing.id) })),
        }));
    });

const Caverns = () => {
    const doors = van.state(false);
    return UpgradesPage({
        title: "Caverns",
        description: "Every cavern of the Hole, in the game's order.",
        page: "w5.hole.caverns",
        what: "Caverns",
        word: plural("number"),
        tabs: CAVERNS.map((cavern, n) => ({
            id: cavern.id,
            label: cavern.label,
            art: GamePicture({ kind: "hole", name: doorOf(cavern, n), shown: doors, ...ROW_PICTURE }),
        })),
        tabbed: { pick: "Cavern" },
        read: async (page) => {
            const data = await readCaverns();
            await loadPictures("hole", CAVERNS.map(doorOf), doors);
            return groupsOf(data, page);
        },
    });
};

// Its lines, for the menu's search.
const lines = async () =>
    groupsOf(await readCaverns(), { held: () => 0 }).flatMap(({ tab, things }) =>
        things.map(({ name, words, search }) => [name, words?.short ?? search ?? "", tab])
    );

export default definePage({
    id: "w5.hole.caverns",
    world: 5,
    system: "Hole",
    tab: "Caverns",
    tabs: CAVERNS.map(({ id, label }) => ({ id, label })),
    description:
        "Every Hole cavern: the Well, Motherlode, the Den, the monuments, the Bell, Harp, Lamp, Jars and more.",
    keywords: [
        "Dawg Den",
        "Skill",
        "Monument",
        "Crystal Cove",
        "Crystal Glunko Cove",
        "Lucky Coins",
        "Rupie Slugs",
        "Rupie Slug",
        "Gem shop",
        "Limited",
        "Fomo",
    ],
    lines,
    component: Caverns,
});
