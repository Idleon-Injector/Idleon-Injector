/**
 * W5 - Gaming
 *
 * One page, the game's gaming screens as its tabs: Garden, Imports, Rat King, Superbits, Palette. One read of the game
 * fills every tab; a tab's tools (Reclaim all, Unlock all, ...) show on that tab only.
 *
 * Data sources:
 *   gga.Gaming[0], [5]            - Bits, DNA
 *   gga.Gaming[1..3]              - the sprout upgrades' levels; cList.GamingUpgrades[n][0] their names
 *   gga.Gaming[4], [7]            - mutations unlocked (up to 8), the Evolve upgrade
 *   gga.Gaming[11]                - the Log Book: a letter per plant for how many of its 10 forms are found
 *                                   (Number2Letter: "_" none, "a" one ... "j" all ten); plants past the end have none
 *   gga.GamingSprout[25 + n][0]   - import n's level; cList.RandoListo2[1][n] its name ("Little_Sprinkler")
 *   gga.Gaming[8], OLA[192]       - Dirty Shovel: the highest gold nugget, gold nuggets dug
 *   gga.Gaming[9], [13]           - Autumn Squirrel's acorns, Immortal Snail's snail mail
 *   gga.Gaming[14]                - King Tokens; gga.GamingSprout[33][1..3] the King Rat's three upgrades
 *   gga.Research[11]              - reclaimed crowns: ids like "0_" (plant 1's base form) or "3c", kept in that order
 *   gga.Gaming[12]                - unlocked superbits, a letter each (Number2Letter[n] for superbit n);
 *                                   cList.GamingUpg[n] [0] its bonus, [3] its name ("Bits_Per|Achievement")
 *   gga.Spelunk[9][n], [49][n]    - palette colour n's level and Black Stars (0-2); cList.GamingPalette[n] [3] its
 *                                   name, [10] its bonus, [0] to [2] its red, green and blue (the game's hexagon). The
 *                                   game keeps the palette's bonuses in DNSM.h.PaletteBonz until it is rebuilt, so a
 *                                   star saved here clears it.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { deleteGga, gga, readCList, readGgaEntries } from "../../../services/api.js";
import { countWord } from "../../../services/changeWords.js";
import { art } from "../../../services/gamePictures.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage, upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import {
    bonusText,
    cleanName,
    linesOf,
    toInt,
    toNum,
    writeVerified,
} from "../../../components/views/account/accountShared.js";

const plural = (word) => (n) => `${word}${n === 1 ? "" : "s"}`;

// ---- Garden ------------------------------------------------------------------------------------------------------

const LETTERS = "_abcdefghij";
const PLANTS = 10;
const SPROUT_UPGRADES = [1, 2, 3];
// The game draws its plants and names none in the garden, but its achievements call them "Chemical-type", "Voraci-type"
// and "Bonsai-type" plants. These nine are the community wiki's names (idleon.wiki, Data:Gaming Notes, 2026-11-24), in
// the Log Book's order after its first: the plants a sprout mutates into, Fungi first, as the game's pictures of them
// show (GamingPlantb is a mushroom, j a crown). The wiki doesn't name the first, the leafy plant every sprout starts
// as, so Plant 1 keeps its number. A named plant keeps its number too, so "Plant 3" still finds it.
const PLANT_NAMES = [
    null,
    "Fungi",
    "Bonsai",
    "Cactus",
    "Blossom",
    "Voraci",
    "Berri Bush",
    "Evergreen",
    "Chemical",
    "Royale",
];
const plantNumber = (plant) => `Plant ${plant + 1}`;
const plantName = (plant) => PLANT_NAMES[plant] ?? plantNumber(plant);
const allPlants = Array.from({ length: PLANTS }, (_, plant) => plant);

// A plant's picture is a letter of its own ("a" for the first) and its form, 0 to 9.
const FORMS = "_abcdefghi".split("");
const plantPicture = (plant, form) => `plant:${LETTERS[plant + 1]}${form}`;

// A plant's forms found: its letter in the Log Book, rewritten from what the game holds now, so a plant found in the
// game since the page read it keeps its letter. Every plant lives in that one string; the page's saves take turns, so
// two plants saved together both land.
const writeFound = async (plant, found) => {
    const now = String((await gga("Gaming[11]")) ?? "")
        .padEnd(PLANTS, "_")
        .split("");
    now[plant] = LETTERS[found];
    await writeVerified("Gaming[11]", now.join("").replace(/_+$/, ""), {
        says: { word: (log) => `${Math.max(0, LETTERS.indexOf(String(log ?? "")[plant] ?? "_"))} found` },
    });
    return found;
};

const readGarden = async ({ held }) => {
    const [rawGaming, rawUpgrades] = await Promise.all([gga("Gaming"), readCList("GamingUpgrades")]);
    const gaming = toIndexedArray(rawGaming ?? []);
    const upgrades = toIndexedArray(rawUpgrades ?? []);
    const book = String(gaming[11] ?? "");
    const heldOf = ({ index, name }) => ({
        id: name.toLowerCase(),
        name,
        picture: `gaming:${name}`,
        fields: [{ label: "Amount", path: `Gaming[${index}]`, value: toNum(gaming[index], 0), running: true }],
    });
    const upgradeOf = ({ index, name, picture, max = null }) => ({
        id: `upgrade${index}`,
        name,
        picture: `garden:${picture}`,
        fields: [{ path: `Gaming[${index}]`, value: toInt(gaming[index], { min: 0 }), max }],
    });
    return [
        {
            id: "held",
            tab: "garden",
            small: true,
            things: [heldOf({ index: 0, name: "Bits" }), heldOf({ index: 5, name: "DNA" })],
        },
        {
            id: "upgrades",
            tab: "garden",
            label: "Upgrades",
            word: plural("upgrade"),
            columns: [10, 5],
            things: [
                ...SPROUT_UPGRADES.map((index, i) =>
                    upgradeOf({
                        index,
                        name: cleanName(toIndexedArray(upgrades[i] ?? [])[0], `Sprout upgrade ${i + 1}`),
                        picture: i,
                    })
                ),
                upgradeOf({ index: 4, name: "Mutations unlocked", picture: "mutation", max: 8 }),
                upgradeOf({ index: 7, name: "Evolve", picture: "evolve" }),
            ],
        },
        {
            id: "book",
            tab: "garden",
            label: "Log Book",
            word: plural("plant"),
            columns: [10, 5],
            things: allPlants.map((plant) => ({
                id: `plant${plant}`,
                name: plantName(plant),
                // The last form found; the first one until then.
                picture: () => plantPicture(plant, Math.max(0, held(`plant${plant}`, "found") - 1)),
                looks: FORMS.map((_, form) => plantPicture(plant, form)),
                lines: PLANT_NAMES[plant] ? [plantNumber(plant)] : [],
                search: plantNumber(plant),
                fields: [
                    {
                        key: "found",
                        label: "Found",
                        path: "Gaming[11]",
                        value: Math.max(0, LETTERS.indexOf(book[plant] ?? "_")),
                        max: LETTERS.length - 1,
                        write: (found) => writeFound(plant, found),
                    },
                ],
            })),
        },
    ];
};

// ---- Imports -----------------------------------------------------------------------------------------------------

const IMPORT_START = 25;
// The game's filler names past its last import.
const FILLER = new Set(["idk", ""]);
// What the imports dig up, gather and bring.
const FINDS = [
    { id: "nugget", from: "Dirty Shovel", name: "Highest gold nugget", picture: "Nugget", index: 8 },
    { id: "dug", from: "Dirty Shovel", name: "Gold nuggets dug", picture: "Nugget", option: 192 },
    { id: "acorns", from: "Autumn Squirrel", name: "Acorns", picture: "Acorn", index: 9 },
    { id: "mail", from: "Immortal Snail", name: "Snail Mail", picture: "Mail", index: 13 },
];
// Import 3's shell grows and has no picture of its own but one for each size it can have: this one.
const importPicture = (index) => `import:${index === 3 ? "3_9" : index}`;

const readImports = async () => {
    const [rawSprouts, rawNames, rawGaming, options] = await Promise.all([
        gga("GamingSprout"),
        readCList("RandoListo2[1]"),
        gga("Gaming"),
        readGgaEntries("OptionsListAccount", ["192"]),
    ]);
    const sprouts = toIndexedArray(rawSprouts ?? []);
    const gaming = toIndexedArray(rawGaming ?? []);
    return [
        {
            id: "finds",
            tab: "imports",
            small: true,
            things: FINDS.map(({ id, from, name, picture, index, option }) => ({
                id,
                name,
                picture: `gaming:${picture}`,
                lines: [from],
                search: from,
                fields: [
                    {
                        label: "Amount",
                        path: option ? `OptionsListAccount[${option}]` : `Gaming[${index}]`,
                        value: toNum(option ? options[option] : gaming[index], 0),
                        running: true,
                    },
                ],
            })),
        },
        {
            id: "imports",
            tab: "imports",
            label: "Imports",
            word: plural("import"),
            columns: [9, 5],
            things: toIndexedArray(rawNames ?? [])
                .map((raw, index) => ({ index, name: cleanName(raw) }))
                .filter(({ name }) => !FILLER.has(name))
                .map(({ index, name }) => ({
                    id: `import${index}`,
                    name,
                    picture: importPicture(index),
                    fields: [
                        {
                            path: `GamingSprout[${IMPORT_START + index}][0]`,
                            value: toInt(toIndexedArray(sprouts[IMPORT_START + index] ?? [])[0], { min: 0 }),
                        },
                    ],
                })),
        },
    ];
};

// ---- Rat King ----------------------------------------------------------------------------------------------------

const CROWNS_PATH = "Research[11]";
const crownsOf = (plant) => FORMS.map((form) => `${plant}${form}`);
const ALL_CROWNS = allPlants.flatMap(crownsOf);
const KING_UPGRADES = [
    { index: 1, name: "King Tokens per hour", picture: "gaming:KingToken" },
    { index: 2, name: "Palette Luck", picture: "garden:palette" },
    { index: 3, name: "Crown Chance", picture: "gaming:Crown" },
];
const formName = (form) => (form ? `Mutation ${form}` : "Base form");

const readCrowns = async () =>
    new Set(toIndexedArray((await gga(CROWNS_PATH)) ?? []).filter((id) => ALL_CROWNS.includes(id)));
// Changes the crowns the game holds now, and saves them in the game's order: any other crown stays as it is.
const writeCrowns = async (crowns, on) => {
    const next = await readCrowns();
    for (const crown of crowns) on ? next.add(crown) : next.delete(crown);
    await writeVerified(
        CROWNS_PATH,
        ALL_CROWNS.filter((id) => next.has(id)),
        { says: { word: (held) => countWord(held, "crowns") } }
    );
};

const readRatKing = async ({ held, flip }) => {
    const [tokens, sprout, crowns] = await Promise.all([gga("Gaming[14]"), gga("GamingSprout[33]"), readCrowns()]);
    const levels = toIndexedArray(sprout ?? []);
    const countOf = (plant) => crownsOf(plant).filter((crown) => held(crown, "on")).length;
    return [
        {
            id: "tokens",
            tab: "ratking",
            small: true,
            things: [
                {
                    id: "kingtokens",
                    name: "King Tokens",
                    picture: "gaming:KingToken",
                    fields: [{ label: "Amount", path: "Gaming[14]", value: toNum(tokens, 0), running: true }],
                },
            ],
        },
        {
            id: "king",
            tab: "ratking",
            label: "King Rat",
            word: plural("upgrade"),
            columns: [10, 5],
            things: KING_UPGRADES.map(({ index, name, picture }) => ({
                id: `king${index}`,
                name,
                picture,
                fields: [{ path: `GamingSprout[33][${index}]`, value: toInt(levels[index], { min: 0 }) }],
            })),
        },
        ...allPlants.map((plant) => ({
            id: `crowns${plant}`,
            tab: "ratking",
            label: plantName(plant),
            note: () => `${countOf(plant)} / ${FORMS.length}`,
            word: plural("crown"),
            columns: [10, 5],
            job: { id: "crowns", label: "Crowns" },
            flip: {
                on: "Reclaim all",
                did: "reclaimed",
                write: (things, on) =>
                    writeCrowns(
                        things.map(({ id }) => id),
                        on
                    ),
                off: { label: "Clear all", verb: "Clear" },
            },
            things: crownsOf(plant).map((crown, form) => ({
                id: crown,
                name: formName(form),
                full: `${plantName(plant)} ${formName(form)}`,
                picture: plantPicture(plant, form),
                search: `${plantName(plant)} ${plantNumber(plant)} crown`,
                on: {
                    label: "Reclaimed",
                    off: "Not reclaimed",
                    path: CROWNS_PATH,
                    value: crowns.has(crown),
                    write: (on) => writeCrowns([crown], on),
                },
                // The quick path: on reclaims the plant's ten crowns, off clears them.
                switches: [
                    {
                        label: `All of ${plantName(plant)}`,
                        note: () => `${countOf(plant)} of ${FORMS.length} reclaimed`,
                        checked: () => countOf(plant) === FORMS.length,
                        onFlip: (on) => flip(crownsOf(plant), on),
                    },
                ],
            })),
        })),
    ];
};

// ---- Superbits ---------------------------------------------------------------------------------------------------

const SUPERBITS_PATH = "Gaming[12]";
// The game's three boards.
const BOARDS = [
    { label: "Superbits", start: 0, end: 24 },
    { label: "Duperbits", start: 24, end: 48 },
    { label: "Zuperbits", start: 48, end: Infinity },
];
const superbitName = (raw) => {
    const words = cleanName(raw);
    // The game writes some in lower case ("obol stat booster").
    return words.charAt(0).toUpperCase() + words.slice(1);
};
// The game's own wording keeps its bits symbol and total line out: only the sentence with the bonus shows.
const superbitBonus = (raw) =>
    bonusText(String(raw ?? "").replace(/₣/g, " bits"))
        .replace(/\s*\(\s*\)/g, "")
        .replace(/^X(?=\d)/, "x");

// Puts the letters in or takes them out of the string the game holds now.
const writeSuperbits = async (letters, on) => {
    let next = String((await gga(SUPERBITS_PATH)) ?? "");
    for (const letter of letters) {
        next = next.split(letter).join("");
        if (on) next += letter;
    }
    await writeVerified(SUPERBITS_PATH, next, {
        says: { word: (held) => `${String(held ?? "").length} unlocked` },
    });
};

const readSuperbits = async () => {
    const [encoded, rawLetters, rawDefs] = await Promise.all([
        gga(SUPERBITS_PATH),
        gga("Number2Letter"),
        readCList("GamingUpg"),
    ]);
    const unlocked = String(encoded ?? "");
    const letters = toIndexedArray(rawLetters ?? []);
    const bits = toIndexedArray(rawDefs ?? [])
        .map((raw, index) => {
            const def = toIndexedArray(raw ?? []);
            return { index, letter: letters[index], name: superbitName(def[3]), bonus: superbitBonus(def[0]) };
        })
        .filter(({ letter, name }) => letter && name);
    return BOARDS.map(({ label, start, end }) => ({
        id: label,
        tab: "superbits",
        label,
        word: plural("superbit"),
        words: true,
        // They have no pictures: the game's sign for what they are bought with stands for them.
        picture: "gaming:Bits",
        job: { id: "superbits", label: "Superbits" },
        flip: {
            on: "Unlock all",
            did: "unlocked",
            write: (things, on) =>
                writeSuperbits(
                    things.map(({ letter }) => letter),
                    on
                ),
            off: { label: "Lock all", verb: "Lock" },
        },
        things: bits
            .filter(({ index }) => index >= start && index < end)
            .map(({ index, letter, name, bonus }) => ({
                id: `superbit${index}`,
                letter,
                name,
                lines: [bonus],
                search: bonus,
                on: {
                    label: "Unlocked",
                    off: "Locked",
                    path: SUPERBITS_PATH,
                    value: unlocked.includes(letter),
                    write: (on) => writeSuperbits([letter], on),
                },
            })),
    }));
};

// ---- Palette -----------------------------------------------------------------------------------------------------

const LEVELS_PATH = "Spelunk[9]";
const STARS_PATH = "Spelunk[49]";
const STARS = [
    { value: 0, label: "None" },
    { value: 1, label: "★" },
    { value: 2, label: "★★" },
];
// "#" marks a colour's number too ("+#%_Gold_Ball_gain").
const paletteText = (raw) => String(raw ?? "").replace(/#/g, "{");

/** A colour as the game shows it, a hexagon of it: drawn here, in the game's own pixels. */
const hexOf = (index, colour) => {
    const [width, height] = [26, 30];
    const image = document.createElement("canvas");
    Object.assign(image, { width, height });
    const pen = image.getContext("2d");
    pen.fillStyle = `rgb(${colour.join(", ")})`;
    for (let row = 0; row < height; row++) {
        const half = Math.min(width / 2, Math.round((Math.min(row, height - 1 - row) + 1) * 1.73));
        pen.fillRect(width / 2 - half, row, 2 * half, 1);
    }
    art.set(`hex:${index}`, { image, x: 0, width, height, drawn: true });
    return `hex:${index}`;
};

// The game keeps the palette's bonuses until it rebuilds them: a star saved here clears them. A clean-up that failed
// leaves the picks for all pressable, to clear them again (#250).
const cleanUpFailed = van.state(false);
const cleanUp = async () => {
    try {
        await deleteGga("DNSM.h.PaletteBonz");
        cleanUpFailed.val = false;
    } catch (error) {
        cleanUpFailed.val = true;
        throw error;
    }
};

const readPalette = async ({ held }) => {
    const [rawLevels, rawStars, rawDefs] = await Promise.all([
        gga(LEVELS_PATH),
        gga(STARS_PATH),
        readCList("GamingPalette"),
    ]);
    const levels = toIndexedArray(rawLevels ?? []);
    const stars = toIndexedArray(rawStars ?? []);
    return [
        {
            id: "palette",
            tab: "palette",
            word: plural("colour"),
            sets: [
                { field: "level", label: "Level" },
                { field: "stars", label: "Black Stars", after: cleanUp, behind: () => cleanUpFailed.val },
            ],
            things: toIndexedArray(rawDefs ?? []).map((raw, index) => {
                const def = toIndexedArray(raw ?? []);
                const id = `colour${index}`;
                return {
                    id,
                    name: cleanName(def[3], `Colour ${index + 1}`),
                    picture: hexOf(
                        index,
                        [0, 1, 2].map((part) => toInt(def[part], { min: 0 }))
                    ),
                    words: upgradeWords(paletteText(def[10])),
                    mark: () => "★".repeat(held(id, "stars")),
                    fields: [
                        { key: "level", path: `${LEVELS_PATH}[${index}]`, value: toInt(levels[index], { min: 0 }) },
                        {
                            key: "stars",
                            label: "Black Stars",
                            path: `${STARS_PATH}[${index}]`,
                            value: Math.min(2, toInt(stars[index], { min: 0 })),
                            steps: STARS,
                            write: async (value) => {
                                await writeVerified(`${STARS_PATH}[${index}]`, value);
                                await cleanUp();
                                return value;
                            },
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
        id: "garden",
        label: "Garden",
        keywords: ["General", "Bits", "DNA", "Sprout", "Mutations", "Log Book", "Evolve", "Forms found"],
        inCards: ["Forms found"],
    },
    {
        id: "imports",
        label: "Imports",
        keywords: [
            "Sprinkler",
            "Shovel",
            "Gold Nugget",
            "Squirrel",
            "Acorns",
            "Snail Mail",
            "Immortal Snail",
            "Gold nuggets dug",
        ],
    },
    { id: "ratking", label: "Rat King", keywords: ["King Rat of Olde", "Crowns", "Reclaimed crowns", "King Tokens"] },
    { id: "superbits", label: "Superbits", keywords: ["Duperbits", "Zuperbits"] },
    {
        id: "palette",
        label: "Palette",
        keywords: ["Black Stars", "Colours", "Colors", "Palette Hex"],
        inCards: ["Black Stars"],
    },
];

const Gaming = () =>
    UpgradesPage({
        title: "Gaming",
        description: "The garden, imports, the Rat King, superbits and the palette.",
        page: "w5.gaming",
        what: "Gaming",
        word: plural("thing"),
        automation: { page: "automation.gaming" },
        tabs: TABS.map(({ id, label }) => ({ id, label })),
        // Five tabs: on a phone they take two rows instead of running off the side.
        tabbed: { wrap: true },
        read: async (page) => {
            const parts = [readGarden, readImports, readRatKing, readSuperbits, readPalette];
            return (await Promise.all(parts.map((part) => part(page)))).flat();
        },
    });

// Its lines, for the menu's search.
const lines = async () => {
    const [sprouts, imports, superbits, palette] = await Promise.all([
        readCList("GamingUpgrades"),
        readCList("RandoListo2[1]"),
        readCList("GamingUpg"),
        readCList("GamingPalette"),
    ]);
    return [
        ...PLANT_NAMES.filter(Boolean).map((name) => [name, "", "garden"]),
        ...linesOf(sprouts, ([name], i) => i < SPROUT_UPGRADES.length && [cleanName(name)]),
        ...linesOf(imports, (_, i, name) => !FILLER.has(cleanName(name)) && [cleanName(name)]),
        ...linesOf(superbits, (bit) => [superbitName(bit[3]), superbitBonus(bit[0])]),
        ...linesOf(palette, (colour) => [cleanName(colour[3]), bonusText(paletteText(colour[10]))]),
    ];
};

export default definePage({
    id: "w5.gaming",
    world: 5,
    system: "Gaming",
    description: "The garden, imports, the Rat King, superbits and the palette.",
    // Each tab is found by its own name and words (tabs), and opens there.
    tabs: TABS,
    lines,
    component: Gaming,
});
