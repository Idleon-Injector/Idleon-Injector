/**
 * Automation › Shops: which town shop items the shop automation buys, one tab per world. Switched-on items are bought
 * into the storage chest with chest coins whenever the shop has stock, cheapest first, until the chest holds the stop-at.
 *
 * Reads readComputed("automation", "shops") (every shop by world, with today's stock) and saves
 * cheatConfig.automation.shops, one { id: "shop:item", on, stopAt } per item.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { cleanName, getOrCreateState } from "../../../components/views/account/accountShared.js";
import { createAutomationPicks, useAutomationTab, usePicksBulk } from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    GroupPart,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div, span } = van.tags;

const CHEAT = "automation shops";
const WORLDS = [1, 2, 3, 4, 5, 6, 7].map((world) => ({ id: world, label: `World ${world}` }));

const ShopsPage = () => {
    const activeWorld = van.state(1);
    const stock = new Map(); // "shop:item" -> state of { stock, locked }: a shop of a world not reached sells nothing
    const page = useAutomationPress();
    const towns = new Map(); // shop -> { grid, world }, a part per town
    const bodies = WORLDS.map(() => div());
    const boughtIn = (world) =>
        [...towns.values()].filter((town) => town.world === world).flatMap(({ grid }) => grid.things());
    const shown = () => (page.all(), boughtIn(activeWorld.val));

    const townOf = ({ shop, world, town }) => {
        if (!towns.has(shop)) {
            const grid = page.group(`shop${shop}`);
            towns.set(shop, { grid, world });
            bodies[world - 1].append(
                GroupPart({ title: cleanName(town), hidden: () => !grid.ids.val.length }, grid.node)
            );
        }
        return towns.get(shop).grid;
    };

    const tab = useAutomationTab({
        label: "Shop automation",
        cheats: [CHEAT],
        shownIn: bodies,
        read: async (automation) => {
            const shops = await readComputed("automation", "shops");
            await page.ready(shops.flatMap(({ items }) => items.map(({ item }) => `item:${item}`)));
            picks.sync(automation.shops);
            for (const { shop, items, locked } of shops)
                for (const { item, stock: left } of items)
                    setIfChanged(getOrCreateState(stock, `${shop}:${item}`, null), { left, locked });
            for (const shop of shops) townOf(shop).show(shop.items.map((item) => itemThing(shop, item)));
        },
    });
    const [automation] = tab.entries;
    // Switching an item on switches Shops on too (now and at start), in the item's own save step, so buying starts
    // at once; after every save the page reads the game again.
    const picks = createAutomationPicks("shops", {
        cheat: CHEAT,
        entry: automation,
        afterSave: tab.afterSave,
        item: "an item",
    });
    const things = pickThings({ picks, tab, stopAt: "Stop at" });

    const itemThing = ({ shop }, { item, name }) => {
        const id = `${shop}:${item}`;
        const now = () => stock.get(id).val;
        const { stopAt } = picks.get(id);
        return things.thing({
            id,
            name: cleanName(name),
            picture: `item:${item}`,
            shut: () => now().locked,
            note: () =>
                span(
                    stopAt.val === null
                        ? now().left > 0
                            ? `${formatNumber(now().left)} left`
                            : "Sold out"
                        : `Up to ${formatNumber(stopAt.val)}`
                ),
            facts: [
                () =>
                    now().locked
                        ? "World not reached yet"
                        : now().left > 0
                          ? `${formatNumber(now().left)} left in the shop today`
                          : "Sold out for today",
                "Bought into the chest, with its coins",
            ],
        });
    };

    // Enable all and Disable all cover the open world's items (Lumi's pick, like every other page's tools).
    const bulk = usePicksBulk({
        targets: () => [[things.picks, shown().map(({ id }) => id)]],
        // With every item on it still has work while Shops is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: () => [`shop item in World ${activeWorld.val}`, `shop items in World ${activeWorld.val}`],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Shops",
        id: "automation.shops",
        description: "Buys switched-on items into the chest whenever the shop has them.",
        what: "the shops",
        name: "Shop item",
        views: [
            {
                tab,
                bulk,
                word: (n) => `${n === 1 ? "shop item" : "shop items"} in World ${activeWorld.val}`,
                things: shown,
                resave: picks.resave,
            },
        ],
        tabs: WORLDS.map(({ id, label }, i) => ({ id, label, body: bodies[i] })),
        activeId: activeWorld,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.shops",
    world: "automation",
    system: "Shops",
    description: "Town shop items bought into the chest with chest coins, by world, each up to its stop-at.",
    keywords: ["Autobuy", "Auto buy", "Vendor", "Town shop", "Stop at", "Automation"],
    component: ShopsPage,
});
