/**
 * W4 - Cooking › Tables
 *
 * Data sources:
 *   gga.Cooking[k][6..8]   - kitchen k's Speed, Fire and Luck upgrade levels
 *   gga.Cooking[k][0, 1]   - 2 while it cooks, and the meal it cooks
 *   cList.MealINFO[n][0]   - the meal's name
 *
 * The kitchens, each in the meal on its stove, with its three levels under it.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { cleanName, toInt } from "../../../components/views/account/accountShared.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";

const { span } = van.tags;

const FIELDS = [
    { key: "speed", label: "Speed", index: 6, picture: "page:Cooking_x1" },
    { key: "fire", label: "Fire", index: 7, picture: "page:CookingF1" },
    { key: "luck", label: "Luck", index: 8, picture: "page:CookingNew" },
];

// The meal a kitchen cooks: its number while the game has it cooking (its state is 2), -1 otherwise.
const mealOf = ([state, meal]) => (Number(state) === 2 && Number(meal) >= 0 ? Number(meal) : -1);

const read = async ({ held }) => {
    const [rawKitchens, rawMeals] = await Promise.all([gga("Cooking"), readCList("MealINFO")]);
    const meals = toIndexedArray(rawMeals ?? []);
    const levels = (id) => () =>
        span(
            { class: "kitchen-levels" },
            ...FIELDS.map(({ key, label }) =>
                span(`${label} `, span({ class: "kitchen-levels__level" }, held(id, key).toLocaleString("en-US")))
            )
        );
    return [
        {
            id: "kitchens",
            columns: [5, 4, 3, 2],
            sets: FIELDS.map(({ key, label, picture }) => ({ field: key, label, picture })),
            things: toIndexedArray(rawKitchens ?? []).map((raw, k) => {
                const kitchen = toIndexedArray(raw ?? []);
                const meal = mealOf(kitchen);
                return {
                    id: String(k),
                    name: `Kitchen ${k + 1}`,
                    picture: meal < 0 ? "town:Kitchen" : `meal:${meal}`,
                    lines: [meal < 0 ? "Cooks nothing now." : `Cooks ${cleanName(meals[meal]?.[0], "a meal")}.`],
                    note: levels(String(k)),
                    bare: () => false,
                    fields: FIELDS.map(({ key, label, index }) => ({
                        key,
                        label,
                        path: `Cooking[${k}][${index}]`,
                        value: toInt(kitchen[index], { min: 0 }),
                    })),
                };
            }),
        },
    ];
};

export default definePage({
    id: "w4.cooking.tables",
    world: 4,
    system: "Cooking",
    tab: "Tables",
    description: "Kitchen table upgrade levels: speed, fire and luck.",
    keywords: ["Kitchens"],
    component: () =>
        UpgradesPage({
            title: "Tables",
            automation: { page: "automation.cooking", tab: "kitchens" },
            description: "Each kitchen's Speed, Fire and Luck levels.",
            what: "Kitchen",
            word: (n) => `kitchen${n === 1 ? "" : "s"}`,
            read,
        }),
});
