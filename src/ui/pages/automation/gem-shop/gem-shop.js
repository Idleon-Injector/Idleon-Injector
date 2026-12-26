/**
 * Automation › Gem shop: which daily and weekly gem shop items the gem shop automation buys, each up to its amount per
 * day or week (empty: the game's limit). There is no Enable all here (Lumi's pick), so no click spends a pile of gems.
 *
 * One part per group of the game's own gem shop, so each item sits where players know it from: its pages (MTXinfo's
 * tab.page, named by MTXdescriptions) Cavern (0.0), Time skips (0.1), Time candy (1.0), Resets (1.2), and World 4 to 6
 * (2.2 to 2.4).
 *
 * Reads readComputed("automation", "gemshop") (the gems, every row with today's or this week's buys, its limit, next
 * cost and lock) and saves cheatConfig.automation.gemshop, one { id, on, stopAt } per item.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { getOrCreateState, normalCase } from "../../../components/views/account/accountShared.js";
import {
    AutomationStats,
    createAutomationPicks,
    useAutomationTab,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    GroupPart,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div, span } = van.tags;

const CHEAT = "automation gemshop";
// Each part's items by the game's ids, in the shop's order, with the picture the shop shows (MTXinfo's first column:
// most are items' own).
const PARTS = [
    ["Cavern", { "2_HOUR_LANTERN": "item:Quest90", OPAL: "page:GemP43" }],
    [
        "Time skips",
        {
            BOTTLED_WIND: "item:Quest72",
            GAMING_FERTILIZER: "item:Quest73",
            SAND_OF_TIME: "item:GemP30",
            COMPOST_BAG: "item:Quest81",
            SUMMONER_STONE: "item:Quest82",
            STAMINA_BATTERY: "item:Quest108",
        },
    ],
    [
        "Time candy",
        {
            "JUST_ONE,_PLEASE": "item:Timecandy1",
            "BABY'S_FIRST_LOLLY": "item:Timecandy2",
            KID_IN_A_CANDY_STORE: "item:Timecandy3",
            ABSOLUTE_SUGAR_MANIAC: "item:Timecandy4",
        },
    ],
    [
        "Resets",
        {
            REGULAR_TALENT_RESET: "item:ResetCompleted",
            STAR_TALENT_RESET: "item:ResetCompletedS",
            PANDORAS_OFFICE_BOX: "item:ResetBox",
        },
    ],
    ["World 4", { CONSOLE_CHIP: "item:GemQ12", MAINFRAME_JEWEL: "item:GemQ13" }],
    ["World 5", { MIRACLE_CHEST: "item:GemP20", ANCIENT_ARTIFACT: "page:GemP26" }],
    ["World 6", { PRISTINE_CHARM: "page:GemP28", LIFE_REFILL: "page:GemP32" }],
];
const PICTURES = Object.assign({}, ...PARTS.map(([, items]) => items));
const WORDS = { day: "today", week: "this week" };
const PER = { day: "Per day", week: "Per week" };

const GemShopAutomationTab = () => {
    const gems = van.state(null);
    const rows = new Map(); // id -> state of the game's row
    const page = useAutomationPress();
    const grids = PARTS.map(([title]) => page.group(title, { three: true }));
    const body = div(
        { class: "auto-threes" },
        ...PARTS.map(([title], i) => GroupPart({ title, hidden: () => !grids[i].ids.val.length }, grids[i].node))
    );

    const tab = useAutomationTab({
        label: "Gem shop automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async (saved) => {
            const data = await readComputed("automation", "gemshop");
            await page.ready(data.items.map(({ id }) => PICTURES[id]));
            picks.sync(saved.gemshop);
            gems.val = data.gems;
            for (const item of data.items) setIfChanged(getOrCreateState(rows, item.id, {}), item);
            // An item the game no longer has at its place (readRow) is left out.
            PARTS.forEach(([, items], i) =>
                grids[i].show(
                    Object.keys(items).flatMap((id) => data.items.filter((item) => item.id === id).map(itemThing))
                )
            );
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
    const things = pickThings({ picks, tab });

    const itemThing = ({ id, name, period }) => {
        const now = () => rows.get(id).val;
        const { stopAt } = picks.get(id);
        const word = WORDS[period];
        // Its amount, or the game's limit as the last read has it (Opal's shrinks near its 60 in total).
        const most = () => Math.min(stopAt.val ?? Infinity, now().limit);
        return things.thing({
            id,
            name: normalCase(name),
            picture: PICTURES[id],
            stopAt: PER[period],
            placeholder: () => (now().limit ? `Max ${now().limit}` : "None left"),
            shut: () => Boolean(now().locked),
            note: () => span(now().limit ? `${now().bought} / ${most()} ${word}` : "None left"),
            facts: [
                () => (now().limit ? `${now().bought} of ${now().limit} bought ${word}` : "None left to buy"),
                () =>
                    now().locked ? "Not unlocked yet" : now().cost ? `Next one ${formatNumber(now().cost)} gems` : "",
            ],
            waits: () => (now().limit && now().bought >= most() ? `Enough for ${word}.` : ""),
        });
    };

    tab.load();

    return AutomationPress({
        page,
        title: "Gem shop",
        description: "Buys switched-on daily and weekly items with gems, each up to its amount.",
        // In full, as the gem shop shows them.
        total: AutomationStats(() => (gems.val === null ? [] : [[Number(gems.val).toLocaleString("en-US"), "gems"]])),
        what: "the gem shop",
        name: "Gem shop item",
        views: [
            {
                tab,
                word: (n) => (n === 1 ? "gem shop item" : "gem shop items"),
                things: page.all,
                resave: picks.resave,
            },
        ],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.gemshop",
    world: "automation",
    system: "Gem shop",
    description: "Daily and weekly gem shop items bought for you, each up to its amount.",
    keywords: [
        "Gem shop",
        "Gems",
        "Daily",
        "Weekly",
        "Lantern",
        "Time candy",
        "Bottled wind",
        "Talent reset",
        "Cavern",
        "Time skips",
    ],
    component: GemShopAutomationTab,
});
