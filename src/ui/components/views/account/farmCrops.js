/**
 * The farm's crops and seeds, for the field and the Crop Depot.
 */
import { readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { normalCase, toInt } from "./accountShared.js";

// The game names no crop (a crop is its picture), so these are the community wiki's names, by crop id: idleon.wiki,
// Data:Farming Notes (2026-11-24), spelled as the wiki spells them. null: the wiki has only a number too, so the crop
// keeps its seed and place ("Sushi 9"). A named crop keeps that under its name, so "Basic 3" still finds it.
// prettier-ignore
const GLASSY_FIRST = [
    "Bananas", "Mango", "Mushroom", "Maki", "Broccoli", "Carrot", "Tomato", "Watermelon", "Shrimp", "Rose", "Lettuce",
    "Onigiri", "Corn",
];
// prettier-ignore
const GLASSY_KINDS = ["Bananas", "Mango", "Broccoli", "Carrot", "Tomato", "Watermelon", "Shrimp", "Rose", "Onigiri", "Corn"];
// prettier-ignore
const GLASSY_COLOURS = [
    "Red", "Green", "White", "Rainbow", "Yellow", "Bright Blue", "Dark", "Bright Green", "Light", "Blue", "Orange",
];
// prettier-ignore
export const CROP_NAMES = [
    "Apple", "Orange", "Lemon", "Pear", "Strawberry", "Bananas", "Blueberry", "Brown Grapes", "Red Pear", "Pineapple",
    "Lime", "Raspberry", "Fig", "Peach", "Purple Grapes", "Yellow Pear", "Watermelon", "Green Grapes", "Dragon Fruit",
    "Mango", "Gold Blueberry", "Carrot", "Potato", "Beat", "Tomato", "Artichoke", "Roma Tomato", "Butternut Squash",
    "Avocado", "Red Pepper", "Broccoli", "Radish", "Coconut", "Sliced Tomato", "Cashew", "Turnip", "Coffee Bean",
    "Pumpkin", "Sliced Cucumber", "Eggplant", "Lettuce", "Garlic", "Green Beans", "Bell Pepper", "Corn",
    "Gold Sliced Tomato", "Daisy", "Flour", "Stargazer Lily", "Rose", "Sunflower", "Blue Daisy", "Red Rose", "Tulip",
    "Pink Daisy", "Cauliflower", "Cape Marguerite Daisy", "Papua Black Orchid", "Muffin", "Black Rose", "Golden Tulip",
    "Sake Maki", "Salmon Nigiri", "Temaki", "Hamaguri", "Onigiri", "Ama-ebi", "Cup Ramen", "Dalkon Maki", null, null,
    "Ikura", null, null, null, "Abocado Maki", "Ebi Nigiri", null, null, "Tako Nigiri", "Soy Sauce", null, "Neko Rice",
    "Shrimp",
    // Mushie's 23 crops: the wiki numbers them too.
    ...Array(23).fill(null),
    // Glassy: 13 plain, then ten kinds in each colour, the colour first ("Red Glassy Corn").
    ...GLASSY_FIRST.map((kind) => `Glassy ${kind}`),
    ...GLASSY_COLOURS.flatMap((colour) => GLASSY_KINDS.map((kind) => `${colour} Glassy ${kind}`)),
    // Medal: numbers on the wiki too.
];

/** The game's seeds (cList.SeedInfo): [{ name, first, last, level }], the ids of the first and last crop each one grows. */
export const readSeeds = async () =>
    toIndexedArray((await readCList("SeedInfo")) ?? []).map((raw) => {
        const seed = toIndexedArray(raw ?? []);
        return {
            name: normalCase(seed[0] ?? "Seed"),
            first: toInt(seed[2], { min: 0 }),
            last: toInt(seed[3], { min: 0 }),
            level: toInt(seed[4], { min: 0 }), // the Farming level it asks for
        };
    });

/** Every crop of `seeds`, in the game's order: { id, seed, name, place }, `place` its number under its seed ("Basic 3"). */
export const cropsOf = (seeds) =>
    seeds.flatMap(({ name, first, last }, seed) =>
        Array.from({ length: Math.max(0, last - first + 1) }, (_, n) => ({
            id: first + n,
            seed,
            name: CROP_NAMES[first + n] ?? `${name} ${n + 1}`,
            place: `${name} ${n + 1}`,
        }))
    );
