/**
 * Automation › Cooking: which kitchen upgrades and meals the cooking automation levels.
 *
 * Kitchens: each kitchen's Speed, Fire and Luck, then the spices they are paid with (what is left, what the automation
 * is doing with it, its saving %): up to 21 of them, so they stand last. Meals: one tile per meal, levelled with its own quantity up to the max.
 *
 * Reads readComputed("automation", "cooking") and saves cheatConfig.automation.kitchens, kitchenSaving (one % per
 * spice) and meals, each a plain list like Shops.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { cleanName, getOrCreateState } from "../../../components/views/account/accountShared.js";
import {
    AutomationStats,
    createAutomationPicks,
    createAutomationSetting,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    GroupPart,
    currencyThing,
    doingLine,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";
import { SPICE_NAMES } from "../../../components/views/account/spiceNames.js";

const { div } = van.tags;

const CHEAT = "automation cooking";
const SLOTS = [
    { name: "Speed", picture: "page:Cooking_x1" },
    { name: "Fire", picture: "page:CookingF1", scale: 3 },
    { name: "Luck", picture: "page:CookingNew" },
];
const WORDS = { kitchens: ["kitchen upgrade", "kitchen upgrades"], meals: ["meal", "meals"] };
const spiceName = (spice) => SPICE_NAMES[spice] ?? `Spice ${spice + 1}`;
const kitchenName = (id) => `Kitchen ${Math.floor(id / 3) + 1} ${SLOTS[id % 3].name}`;
// Like the kitchen panel, small amounts show whole: what is held rounded down, costs up.
const whole = (value, round) => formatNumber(value < 1e5 ? round(value) : value);

const CookingAutomationTab = () => {
    const upgrades = new Map(); // id -> state of the game's upgrade
    const meals = new Map(); // id -> state of the game's meal
    const spices = van.state([]); // [{ spice, owned, goal }]
    const foodLust = van.state(0);
    const maxMeal = van.state(0);
    const activeTab = van.state("kitchens");

    const page = useAutomationPress();
    const spiceGrid = page.group("spices");
    const kitchens = []; // each kitchen's grid
    const kitchensNode = div({ class: "auto-threes" });
    const mealGrid = page.group("meals");
    const bought = {
        kitchens: () => kitchens.flatMap((grid) => grid.things()),
        meals: mealGrid.things,
    };
    const bodies = {
        kitchens: div(
            kitchensNode,
            GroupPart({ title: "Spices", hidden: () => !spiceGrid.ids.val.length }, spiceGrid.node)
        ),
        meals: div(mealGrid.node),
    };
    const kitchenAt = (k) => {
        if (!kitchens[k]) {
            kitchens[k] = page.group(`kitchen${k}`, { three: true });
            kitchensNode.append(
                GroupPart({ title: `Kitchen ${k + 1}`, hidden: () => !kitchens[k].ids.val.length }, kitchens[k].node)
            );
        }
        return kitchens[k];
    };

    const upgradeThing = ({ id }) => {
        const upgrade = upgrades.get(String(id));
        const slot = id % 3;
        return things.kitchens.upgrade({
            id: String(id),
            name: SLOTS[slot].name,
            label: kitchenName(id),
            picture: SLOTS[slot].picture,
            scale: SLOTS[slot].scale ?? null, // the flame is a small file
            state: upgrade,
            bonus: ({ bonus }) => (slot === 2 ? `${Math.round(100 * bonus) / 100}x luck` : `${formatNumber(bonus)}/hr`),
            price: (cost, { spice }) => `${whole(cost, Math.ceil)} ${spiceName(spice)}`,
            locked: () => "Kitchen not bought yet",
            search: `Kitchen ${Math.floor(id / 3) + 1}`,
        });
    };
    const mealThing = ({ id, name }) =>
        things.meals.upgrade({
            id: String(id),
            name: cleanName(name),
            picture: `meal:${id}`,
            state: meals.get(String(id)),
            // What the meal does, in the game's words with its value.
            bonus: ({ description, bonus }) =>
                cleanName(
                    String(description ?? "")
                        .split("{")
                        .join(formatNumber(bonus))
                ),
            price: (cost, { owned }) => `${formatNumber(cost)}, ${formatNumber(Math.max(0, owned))} held`,
            locked: () => "Not discovered yet",
        });
    const spiceThing = ({ spice }, n) => {
        const now = () => spices.val[n] ?? { owned: 0 };
        return currencyThing({
            tab,
            id: String(spice),
            name: spiceName(spice).replace(/ Spice$/, ""),
            label: spiceName(spice),
            picture: `spice:${spice}`,
            search: "spice saving %",
            owned: () => whole(Math.max(0, now().owned), Math.floor),
            doing: () => {
                const { goal } = now();
                return doingLine({
                    entry: automation,
                    on: true, // only the spices a switched-on upgrade pays with stand here
                    goal: goal && { name: kitchenName(goal.id), cost: goal.cost },
                });
            },
            setting: saving,
            index: spice,
        });
    };

    const tab = useAutomationTab({
        label: "Cooking automation",
        cheats: [CHEAT],
        shownIn: Object.values(bodies),
        read: async (saved) => {
            const data = await readComputed("automation", "cooking");
            await page.ready([
                ...SLOTS.map(({ picture }) => picture),
                ...data.spices.map(({ spice }) => `spice:${spice}`),
                ...data.meals.map(({ id }) => `meal:${id}`),
            ]);
            picks.kitchens.sync(saved.kitchens);
            picks.meals.sync(saved.meals);
            saving.sync(saved.kitchenSaving);
            setIfChanged(spices, data.spices);
            foodLust.val = data.foodLust;
            maxMeal.val = data.maxMeal;
            for (const upgrade of data.upgrades)
                setIfChanged(getOrCreateState(upgrades, String(upgrade.id), {}), {
                    ...upgrade,
                    unlocked: Boolean(upgrade.owned),
                });
            for (const meal of data.meals)
                setIfChanged(getOrCreateState(meals, String(meal.id), {}), {
                    ...meal,
                    max: data.maxMeal,
                    unlocked: meal.level > 0,
                });
            for (let k = 0; k < Math.max(kitchens.length, Math.ceil(data.upgrades.length / 3)); k++)
                kitchenAt(k).show(data.upgrades.slice(3 * k, 3 * k + 3).map(upgradeThing));
            mealGrid.show(data.meals.map(mealThing));
            // Only the spices a switched-on upgrade pays with.
            spiceGrid.show(
                data.spices
                    .map(spiceThing)
                    .filter(({ id }) =>
                        data.upgrades.some(
                            (upgrade) => String(upgrade.spice) === id && picks.kitchens.get(String(upgrade.id)).on.val
                        )
                    )
            );
        },
    });
    const [automation] = tab.entries;
    // Switching an item on switches Cooking on too (now and at start), in the same save; after every save the tab
    // reads the game again, so the spice lines follow.
    const picks = {
        kitchens: createAutomationPicks("kitchens", { cheat: CHEAT, entry: automation, afterSave: tab.afterSave }),
        meals: createAutomationPicks("meals", {
            cheat: CHEAT,
            entry: automation,
            afterSave: tab.afterSave,
            item: "a meal",
        }),
    };
    const saving = createAutomationSetting("kitchenSaving", { afterSave: tab.afterSave });
    const things = {
        kitchens: pickThings({ picks: picks.kitchens, tab, save: true }),
        meals: pickThings({ picks: picks.meals, tab, verb: "Level it" }),
    };

    // Enable all and Disable all cover the open tab; Disable all asks first.
    const bulk = usePicksBulk({
        targets: () => [[things[activeTab.val].picks, bought[activeTab.val]().map(({ id }) => id)]],
        // With every item on it still has work while Cooking is off now or at start: switching Cooking on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: () => WORDS[activeTab.val],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Cooking",
        id: "automation.cooking",
        description: "Levels switched-on kitchen upgrades with spice and meals with themselves.",
        // While Food Lust stacks are held, any meal level-up spends them all, so the priciest meal goes first.
        total: AutomationStats(() =>
            activeTab.val === "meals" && foodLust.val > 0
                ? [
                      [formatNumber(foodLust.val), `Food Lust ${foodLust.val === 1 ? "stack" : "stacks"}`],
                      ["", "priciest meal first"],
                  ]
                : []
        ),
        what: "cooking",
        name: "Kitchen or meal",
        views: [
            {
                tab,
                bulk,
                word: (n) => WORDS[activeTab.val][n === 1 ? 0 : 1],
                things: () => bought[activeTab.val](),
                resave: (onLate) => picks[activeTab.val].resave(onLate),
            },
        ],
        tabs: [
            { id: "kitchens", label: "Kitchens", body: bodies.kitchens },
            { id: "meals", label: "Meals", body: bodies.meals },
        ],
        activeId: activeTab,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: () => Object.values(things).forEach(({ clear }) => clear()),
    });
};

export default definePage({
    id: "automation.cooking",
    world: "automation",
    system: "Cooking",
    description: "Kitchen upgrades and meals levelled automatically, each up to its stop-at.",
    keywords: ["Autobuy", "Auto buy", "Kitchens", "Meals", "Spices", "Food Lust", "Stop at", "Save for it", "Priority"],
    component: CookingAutomationTab,
});
