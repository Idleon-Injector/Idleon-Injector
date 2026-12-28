/**
 * W4 - Cooking › Meals
 *
 * Data sources:
 *   gga.Meals[0][n]          - meal n's level
 *   gga.Meals[2][n]          - how many of meal n are cooked
 *   gga.Ribbon[28 + n]       - meal n's ribbon
 *   gga.CookMaster[0][n]     - meal n's Cooking Mastery level
 *   cList.MealINFO[n][0, 3]  - the meal's name and its bonus in the game's words
 *   PtsLeftCook_Y            - the meal mastery points left (the game works them out)
 *
 * The meals as the game serves them, in its order, each with its level. A pressed one has its level, how many are
 * cooked, its ribbon and its mastery on the right (mastery here is Lumi's pick, with its points left beside the title).
 */

import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import {
    bonusText,
    cleanName,
    linesOf,
    toInt,
    toNum,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { usePointsLeft } from "../../../components/views/account/pointsLeft.js";

const RIBBON_OFFSET = 28;
const RIBBON_MAX = 25;
// Overflowing Ladle multiplies cooking speed by up to 1.012 for every level of all the meals together: with 74 meals that is
// 1e115 at level 300 and past what a number can hold at 800. A strong account's other bonuses make 1e100 more.
const LEVEL_LIMIT = 300;

const MealsTab = () => {
    const points = usePointsLeft({
        read: () => readComputed("cookingMastery", "PtsLeftCook_Y"),
        one: "mastery point",
        many: "mastery points",
    });

    const read = async () => {
        const [rawMeals, rawMealInfo, rawRibbons, rawMastery] = await Promise.all([
            gga("Meals"),
            readCList("MealINFO"),
            gga("Ribbon"),
            gga("CookMaster[0]"),
            points.refresh(),
        ]);
        const [levels, amounts] = [rawMeals?.[0], rawMeals?.[2]].map((raw) => toIndexedArray(raw ?? []));
        const ribbons = toIndexedArray(rawRibbons ?? []);
        const mastery = toIndexedArray(rawMastery ?? []);
        const things = toIndexedArray(rawMealInfo ?? []).flatMap((raw, index) => {
            const info = toIndexedArray(raw ?? []);
            const name = String(info[0] ?? "").trim();
            if (!name) return [];
            const bonus = bonusText(info[3]);
            const masteryPath = `CookMaster[0][${index}]`;
            return [
                {
                    id: String(index),
                    name: cleanName(name, `Meal ${index + 1}`),
                    picture: `meal:${index}`,
                    trim: 1.5,
                    lines: [bonus].filter(Boolean),
                    search: bonus,
                    fields: [
                        {
                            key: "level",
                            label: "Level",
                            path: `Meals[0][${index}]`,
                            value: toInt(levels[index], { min: 0 }),
                            limit: LEVEL_LIMIT,
                        },
                        {
                            key: "amount",
                            label: "Amount",
                            path: `Meals[2][${index}]`,
                            value: toNum(amounts[index], 0),
                            running: true,
                        },
                        {
                            key: "ribbon",
                            label: "Ribbon",
                            path: `Ribbon[${RIBBON_OFFSET + index}]`,
                            value: toInt(ribbons[RIBBON_OFFSET + index], { min: 0 }),
                            max: RIBBON_MAX,
                        },
                        {
                            key: "mastery",
                            label: "Mastery",
                            path: masteryPath,
                            value: toInt(mastery[index], { min: 0 }),
                            // The points left follow it.
                            write: async (next) => {
                                await writeVerified(masteryPath, next);
                                await points.refresh();
                                return next;
                            },
                        },
                    ],
                },
            ];
        });
        // Set all sets the levels, Max all the ribbons; how many are cooked and the mastery stay each meal's own.
        return [
            {
                id: "meals",
                columns: [8, 6, 5],
                box: [80, 48],
                sets: [
                    { field: "level", label: "Level" },
                    {
                        field: "ribbon",
                        label: "Ribbon",
                        word: (n) => `ribbon${n === 1 ? "" : "s"}`,
                    },
                ],
                things,
            },
        ];
    };

    return UpgradesPage({
        title: "Meals",
        automation: { page: "automation.cooking", tab: "meals" },
        description: "Each meal's level, how many are cooked, its ribbon and its mastery.",
        total: points.total,
        what: "Meal",
        word: (n) => `meal${n === 1 ? "" : "s"}`,
        read,
    });
};

// Its lines, for the menu's search.
const lines = async () => linesOf(await readCList("MealINFO"), (meal) => [cleanName(meal[0]), bonusText(meal[3])]);

export default definePage({
    id: "w4.cooking.meals",
    world: 4,
    system: "Cooking",
    tab: "Meals",
    description: "Meal levels, amounts, ribbons and meal mastery.",
    keywords: ["Ribbons", "Meal Mastery"],
    lines,
    component: MealsTab,
});
