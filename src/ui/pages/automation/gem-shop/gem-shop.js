/**
 * Automation › Gem shop: which daily and weekly gem shop items the gem shop automation buys, each up to its amount per
 * day or week (empty: the game's limit). There is no Enable all here (Lumi's pick), so no click spends a pile of gems.
 *
 * One tab per group of the game's own gem shop, so each item sits where players know it from: its pages (MTXinfo's
 * tab.page, named by MTXdescriptions) Cavern (0.0), Time skips (0.1), Time candy (1.0), Resets (1.2), and World 4 to 6
 * (2.2 to 2.4) as one Worlds tab with a section per world, since each of those pages has only two of these items.
 *
 * Reads readComputed("automation", "gemshop") (the gems, every row with today's or this week's buys, its limit, next
 * cost and lock) and saves cheatConfig.automation.gemshop, one { id, on, stopAt } per item.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { Said } from "../../../components/inPlace.js";
import {
    createStaticRowReconciler,
    getOrCreateState,
    normalCase,
} from "../../../components/views/account/accountShared.js";
import {
    AutomationPage,
    AutomationRow,
    AutomationStats,
    PickRow,
    automationColumns,
    createAutomationPicks,
    useAutomationTab,
} from "../../../components/views/account/automation.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";

const { div } = van.tags;

const CHEAT = "automation gemshop";
// Each tab's items by the game's ids, in the shop's order; a section's title is null where the tab is one shop page.
const TABS = [
    { id: "cavern", label: "Cavern", sections: [[null, ["2_HOUR_LANTERN", "OPAL"]]] },
    {
        id: "timeskips",
        label: "Time skips",
        sections: [
            [
                null,
                [
                    "BOTTLED_WIND",
                    "GAMING_FERTILIZER",
                    "SAND_OF_TIME",
                    "COMPOST_BAG",
                    "SUMMONER_STONE",
                    "STAMINA_BATTERY",
                ],
            ],
        ],
    },
    {
        id: "candy",
        label: "Time candy",
        sections: [[null, ["JUST_ONE,_PLEASE", "BABY'S_FIRST_LOLLY", "KID_IN_A_CANDY_STORE", "ABSOLUTE_SUGAR_MANIAC"]]],
    },
    {
        id: "resets",
        label: "Resets",
        sections: [[null, ["REGULAR_TALENT_RESET", "STAR_TALENT_RESET", "PANDORAS_OFFICE_BOX"]]],
    },
    {
        id: "worlds",
        label: "Worlds",
        sections: [
            ["World 4", ["CONSOLE_CHIP", "MAINFRAME_JEWEL"]],
            ["World 5", ["MIRACLE_CHEST", "ANCIENT_ARTIFACT"]],
            ["World 6", ["PRISTINE_CHARM", "LIFE_REFILL"]],
        ],
    },
];
// The Bought column names the period ("today 3/4", "week 1/10"), so one Amount column fits both; each field's own
// label says which, where the row folds on a narrow screen and for screen readers.
const COLUMNS = automationColumns({ values: ["Bought", "Cost"], stopAt: "Amount" });
const WORD = { day: "today", week: "week" };
const PER = { day: "Per day", week: "Per week" };

const GemShopAutomationTab = () => {
    const gems = van.state(null);
    const rows = new Map(); // id -> state of the game's row
    const lists = TABS.map(() => {
        const node = div();
        return { node, reconcile: createStaticRowReconciler(node), switchRow: div() };
    });

    const ItemRow = ({ id, name, period, limit }) => {
        const row = getOrCreateState(rows, id, {});
        return PickRow({
            picks,
            id,
            name: normalCase(name),
            stopAtTitle: PER[period],
            stopAtNamed: true,
            // Empty is the game's limit, as the last read has it (Opal's shrinks near its 60 in total).
            placeholder: () => String(row.val.limit ?? limit),
            values: [
                { name: "Bought", text: () => `${WORD[period]} ${row.val.bought ?? 0}/${row.val.limit ?? limit}` },
                {
                    name: "Cost",
                    quiet: true,
                    text: () => (row.val.locked ? "Locked" : formatNumber(row.val.cost ?? 0)),
                },
            ],
        });
    };

    const tab = useAutomationTab({
        label: "Gem shop automation",
        cheats: [CHEAT],
        switchColumn: COLUMNS.on,
        shownIn: lists.slice(1).map(({ switchRow }) => switchRow), // every other tab has its own copy of the switch
        read: async (saved) => {
            const data = await readComputed("automation", "gemshop");
            picks.sync(saved.gemshop);
            gems.val = data.gems;
            const byId = new Map(data.items.map((item) => [item.id, item]));
            TABS.forEach(({ sections }, i) => {
                // A row the game no longer has at its place (readRow) is left out.
                const shown = sections.map(([title, ids]) => [title, ids.filter((id) => byId.has(id))]);
                lists[i].reconcile(shown.flatMap(([, ids]) => ids).join("|"), () =>
                    shown.flatMap(([title, ids]) => {
                        const items = ids.map((id) => ItemRow(byId.get(id)));
                        return title === null ? items : [AccountSection({ title, body: items })];
                    })
                );
            });
            // Each copy reads after its click as the first tab's switch does: the switches only, not the items, so an
            // Off pressed right after never waits behind the gem shop's read.
            for (const { switchRow } of lists.slice(1))
                if (!switchRow.firstChild)
                    switchRow.append(
                        AutomationRow({ entry: automation, onSwitched: tab.readSwitches, column: COLUMNS.on })
                    );
            for (const item of data.items) setIfChanged(getOrCreateState(rows, item.id, {}), item);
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
        // Each tab is its own table, led by Gem shop's switch: the first tab's from the read, the others a copy.
        tabs: TABS.map(({ id, label }, i) => ({
            id,
            label,
            columns: COLUMNS,
            body: [
                AccountSection({ title: "Settings", body: i === 0 ? tab.switches : lists[i].switchRow }),
                COLUMNS.head("Item"),
                lists[i].node,
            ],
        })),
        wrap: true, // five tabs: on a phone the last ones go to a second row, as Farming's do
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        notices: Said({ said: tab.waiting.over(van.state(null)), className: "said--line" }),
        what: "the gem shop",
    });
};

export default definePage({
    id: "automation.gemshop",
    world: "automation",
    system: "Gem shop",
    description: "Daily and weekly gem shop items bought for you, each up to its amount.",
    keywords: ["Gem shop", "Gems", "Daily", "Weekly", "Lantern", "Time candy", "Bottled wind", "Talent reset"],
    tabs: TABS.map(({ id, label }) => ({ id, label })),
    component: GemShopAutomationTab,
});
