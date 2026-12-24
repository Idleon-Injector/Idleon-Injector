/**
 * W4 - Cooking › Mastery
 *
 * Data sources:
 *   gga.CookMaster[1]        - [rank - 1, mastery EXP, daily respec used, lifetime ladles]
 *   gga.CookMaster[2][n]     - mastery upgrade n's level; cList.RandoListo2[9][n] its name, [8][n] its number
 *   PtsLeftCook_P            - the points left for the upgrades (the game works them out)
 *
 * The rank, its EXP and the ladles over the upgrades, whose points left stand beside the title. Each meal's mastery is
 * on the Meals page, with its own points there (Lumi's pick).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { gga, readCList, readComputed, readComputedMany } from "../../../services/api.js";
import { toIndexedArray } from "../../../utils/index.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import {
    cleanName,
    linesOf,
    normalCase,
    toInt,
    toNum,
    writeVerified,
} from "../../../components/views/account/accountShared.js";
import { usePointsLeft } from "../../../components/views/account/pointsLeft.js";

const { span } = van.tags;

const RANK_PATH = "CookMaster[1][0]";
const EXP_PATH = "CookMaster[1][1]";
const LADLES_PATH = "CookMaster[1][3]";
const UPGRADES_PATH = "CookMaster[2]";
// Each upgrade is a taste, which the game shows as a word only: a meal that tastes like it stands for it.
const UPGRADES = [
    { picture: "meal:51", gives: (value) => `+${value}% EXP per power of 10 lifetime ladles` },
    { picture: "meal:62", gives: (value) => `+${value}% EXP per account Cooking level above 1000` },
    { picture: "meal:47", gives: (value) => `+${value}% EXP per Divorce Cake level above 75` },
    { picture: "meal:56", gives: () => "Raises the daily Cooking Ribbon rank-up chance" },
    { picture: "meal:50", gives: (value) => `+${value}% EXP per total meal Ribbon rank` },
    { picture: "meal:60", gives: (value) => `+${value}% EXP per displayed Mastery rank` },
];

const MasteryTab = () => {
    const unlocked = van.state(true);
    const respecUsed = van.state(false);
    const points = usePointsLeft({ read: () => readComputed("cookingMastery", "PtsLeftCook_P") });
    // A save the points left follow.
    const saved = async (path, value) => {
        await writeVerified(path, value);
        await points.refresh();
    };

    const read = async () => {
        const [rawCookMaster, rawNames, rawNumbers, isUnlocked, requirements] = await Promise.all([
            gga("CookMaster"),
            readCList("RandoListo2[9]"),
            readCList("RandoListo2[8]"),
            readComputed("cookingMastery", "isMasteryUnlocked"),
            readComputedMany(
                "cookingMastery",
                "RankREQcook",
                UPGRADES.map((_, index) => [index, 0])
            ),
            points.refresh(),
        ]);
        const cookMaster = toIndexedArray(rawCookMaster ?? []);
        const [rank, exp, respec, ladles] = toIndexedArray(cookMaster[1] ?? []);
        const levels = toIndexedArray(cookMaster[2] ?? []);
        const numbers = toIndexedArray(rawNumbers ?? []);
        unlocked.val = toNum(isUnlocked, 0) > 0;
        respecUsed.val = toInt(respec, { min: 0 }) > 0;
        return [
            {
                id: "progress",
                small: true,
                things: [
                    {
                        id: "rank",
                        name: "Mastery rank",
                        picture: "rift-bonus:11",
                        lines: ["Each rank brings points for the upgrades and the meals."],
                        note: (n) => n.toLocaleString("en-US"),
                        fields: [
                            {
                                label: "Rank",
                                path: RANK_PATH,
                                // The game counts from 0 and shows it from 1.
                                value: toInt(rank, { min: 0 }) + 1,
                                min: () => 1,
                                write: async (shown) => {
                                    await saved(RANK_PATH, shown - 1);
                                    return shown;
                                },
                            },
                        ],
                    },
                    {
                        id: "exp",
                        name: "Mastery EXP",
                        picture: "page:Cooking_x1",
                        fields: [{ label: "EXP", path: EXP_PATH, value: toNum(exp, 0), running: true }],
                    },
                    {
                        id: "ladles",
                        name: "Lifetime ladles used",
                        picture: "town:Kitchen",
                        fields: [{ label: "Ladles", path: LADLES_PATH, value: toNum(ladles, 0) }],
                    },
                    // The game sets the daily respec itself, so it only says where it stands.
                    {
                        id: "respec",
                        name: "Daily respec",
                        picture: "page:ClassSwap",
                        lines: ["Take the points back once a day, in the game."],
                        note: () => (respecUsed.val ? "Used today" : "Ready"),
                    },
                ],
            },
            {
                id: "upgrades",
                label: "Upgrades",
                columns: [6, 3],
                things: toIndexedArray(rawNames ?? []).map((rawName, index) => {
                    const number = toNum(numbers[index], 0);
                    const from = toInt(requirements[index]?.ok ? requirements[index].value : 0, { min: 0 }) + 1;
                    const path = `${UPGRADES_PATH}[${index}]`;
                    const gives = UPGRADES[index]?.gives(number) ?? `${number} per level`;
                    return {
                        id: String(index),
                        name: normalCase(cleanName(rawName, `Upgrade ${index + 1}`)),
                        picture: UPGRADES[index]?.picture ?? "page:Cooking_x1",
                        lines: [gives, `From rank ${from}.`],
                        search: gives,
                        fields: [
                            {
                                path,
                                value: toInt(levels[index], { min: 0 }),
                                write: async (level) => {
                                    await saved(path, level);
                                    return level;
                                },
                            },
                        ],
                    };
                }),
            },
        ];
    };

    return UpgradesPage({
        title: "Mastery",
        description: "Cooking Mastery's rank and upgrades.",
        // The points, or that mastery isn't unlocked yet.
        total: () => (unlocked.val ? points.total() : span({ class: "amount-left" }, "Not unlocked yet")),
        word: (n) => `upgrade${n === 1 ? "" : "s"}`,
        read,
    });
};

// Its lines, for the menu's search.
const lines = async () => linesOf(await readCList("RandoListo2[9]"), (_, i, name) => [normalCase(cleanName(name))]);

export default definePage({
    id: "w4.cooking.mastery",
    world: 4,
    system: "Cooking",
    tab: "Mastery",
    description: "Cooking Mastery rank, EXP and upgrade levels.",
    keywords: ["Cooking Mastery", "Salty", "Spicy", "Sweet", "Smoky", "Sour", "Savory"],
    lines,
    component: MasteryTab,
});
