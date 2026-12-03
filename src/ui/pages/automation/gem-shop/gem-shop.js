/**
 * Automation › Gem shop: which daily and weekly gem shop items the gem shop automation buys, each up to its amount per
 * day or week (empty: the game's limit). There is no Enable all here (Lumi's pick), so no click spends a pile of gems.
 *
 * Reads readComputed("automation", "gemshop") (the gems, every row with today's or this week's buys, its limit, next
 * cost and lock) and saves cheatConfig.automation.gemshop, one { id, on, stopAt } per item.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { Said } from "../../../components/inPlace.js";
import {
    createStaticRowReconciler,
    getOrCreateState,
    normalCase,
} from "../../../components/views/account/accountShared.js";
import {
    AutomationPage,
    AutomationStats,
    PickRow,
    automationColumns,
    createAutomationPicks,
    useAutomationTab,
} from "../../../components/views/account/automation.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";

const { div } = van.tags;

const CHEAT = "automation gemshop";
const LISTS = [
    { period: "day", title: "Daily", columns: automationColumns({ values: ["Bought", "Cost"], stopAt: "Per day" }) },
    { period: "week", title: "Weekly", columns: automationColumns({ values: ["Bought", "Cost"], stopAt: "Per week" }) },
];
const WORD = { day: "today", week: "week" };

const GemShopAutomationTab = () => {
    const gems = van.state(null);
    const rows = new Map(); // id -> state of the game's row
    const nodes = LISTS.map(() => div());
    const reconcilers = nodes.map(createStaticRowReconciler);

    const tab = useAutomationTab({
        label: "Gem shop automation",
        cheats: [CHEAT],
        switchColumn: LISTS[0].columns.on,
        read: async (automation) => {
            const data = await readComputed("automation", "gemshop");
            picks.sync(automation.gemshop);
            gems.val = data.gems;
            LISTS.forEach(({ period, columns }, i) => {
                const items = data.items.filter((item) => item.period === period);
                reconcilers[i](items.map(({ id }) => id).join("|"), () =>
                    items.map(({ id, name, limit }) => {
                        const row = getOrCreateState(rows, id, {});
                        return PickRow({
                            picks,
                            id,
                            name: normalCase(name),
                            stopAtTitle: columns.names[columns.stopAt],
                            // Empty is the game's limit, as the last read has it (Opal's shrinks near its 60 in total).
                            placeholder: () => String(row.val.limit ?? limit),
                            values: [
                                {
                                    name: "Bought",
                                    text: () => `${WORD[period]} ${row.val.bought ?? 0}/${row.val.limit ?? limit}`,
                                },
                                {
                                    name: "Cost",
                                    quiet: true,
                                    text: () => (row.val.locked ? "Locked" : formatNumber(row.val.cost ?? 0)),
                                },
                            ],
                        });
                    })
                );
            });
            for (const item of data.items) getOrCreateState(rows, item.id, {}).val = item;
        },
    });
    const [automation] = tab.entries;
    // Switching an item on switches Gem shop on too (now and at start), in the same save; after every save the tab
    // reads the game again.
    const picks = createAutomationPicks("gemshop", {
        cheat: CHEAT,
        entry: automation,
        afterSave: tab.afterSave,
        item: "an item",
    });

    tab.load();

    return AutomationPage({
        title: "Gem shop",
        page: "automation.gemshop",
        description: "Buys switched-on daily and weekly items with gems, each up to its amount.",
        // In full, as the gem shop shows them.
        total: AutomationStats(() =>
            gems.val === null ? [] : [["", `Gems: ${Number(gems.val).toLocaleString("en-US")}`]]
        ),
        columns: LISTS[0].columns,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        notices: Said({ said: tab.waiting.over(van.state(null)), className: "said--line" }),
        what: "the gem shop",
        body: [
            AccountSection({ title: "Settings", body: tab.switches }),
            ...LISTS.flatMap(({ title, columns }, i) => [columns.head(title), nodes[i]]),
        ],
    });
};

export default definePage({
    id: "automation.gemshop",
    world: "automation",
    system: "Gem shop",
    description: "Daily and weekly gem shop items bought for you, each up to its amount.",
    keywords: ["Gem shop", "Gems", "Daily", "Weekly", "Lantern", "Time candy", "Bottled wind", "Talent reset"],
    component: GemShopAutomationTab,
});
