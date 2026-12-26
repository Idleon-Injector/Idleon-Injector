/**
 * Automation › Fountain: which W5 Hole Fountain upgrades the Fountain automation buys, one tab per water (Blue, Yellow,
 * Green). It also claims every full coin stack. In a water's tab stand the coins its upgrades cost (what is left, what
 * the automation is doing with it, its saving %), then the upgrades, in a part per coin, each with a stop-at level,
 * "Save for it" and a switch. A water mostly pays with its own three coins; a few upgrades cost another water's (Marble
 * Filling costs gold), and that coin stands in both tabs.
 *
 * Reads readComputed("automation", "fountain") ({ waiting, currencies, stacks, upgrades }) and saves
 * cheatConfig.automation.fountain (one { id, on, stopAt, save } per upgrade, id = 20 * water + upgrade) and
 * cheatConfig.automation.fountainSaving (one % per coin, in the order below).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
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
    costText,
    currencyThing,
    doingLine,
    heldText,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div } = van.tags;

const CHEAT = "automation fountain";
// The game's coins in Holes[9] order (30 on), which is also the order of fountainSaving.
const COINS = ["bronze", "silver", "gold", "dollar", "credit", "treasury", "moolah", "shilling", "greane"];
const WATERS = [
    { id: "blue", label: "Blue Water" },
    { id: "yellow", label: "Yellow Water" },
    { id: "green", label: "Green Water" },
];
const WORDS = ["Fountain upgrade", "Fountain upgrades"];
const capital = (word) => word[0].toUpperCase() + word.slice(1);

const lockText = ({ lock }) => {
    if (!lock) return "Not unlocked yet";
    const { cavern, name, level } = lock;
    if (cavern) return "Unlocks with the Fountain cavern";
    return level === 1
        ? `Unlocks once ${cleanName(name)} has a level`
        : `Unlocks once ${cleanName(name)} is level ${level}`;
};

const FountainAutomationTab = () => {
    const waiting = van.state(null);
    const coins = COINS.map(() => van.state({ owned: 0, goal: null }));
    const stacks = van.state(null);
    const upgrades = new Map(); // id -> state of the upgrade as the game last read it
    const page = useAutomationPress();
    // A water's coins, and its upgrades by the coin they cost.
    const waters = WATERS.map(({ id }) => {
        const top = page.group(`${id}-coins`, { small: true });
        const grids = COINS.map((coin) => page.group(`${id}-${coin}`));
        return { top, grids, bought: () => grids.flatMap((grid) => grid.things()), body: div(top.node) };
    });
    const bought = () => waters.flatMap((water) => water.bought());

    const tab = useAutomationTab({
        label: "Fountain automation",
        cheats: [CHEAT],
        shownIn: waters.map(({ body }) => body),
        read: async (automation) => {
            const data = await readComputed("automation", "fountain");
            await page.ready([
                ...COINS.map((_, c) => `hole:FountainCoin${c}`),
                ...data.upgrades.map(({ id }) => upgradePicture(id)),
            ]);
            picks.sync(automation.fountain);
            saving.sync(automation.fountainSaving);
            // The things read these states as they are made, so they hold the game's entries first.
            for (const upgrade of data.upgrades)
                setIfChanged(getOrCreateState(upgrades, String(upgrade.id), {}), {
                    ...upgrade,
                    unlocked: upgrade.open !== false,
                });
            COINS.forEach((coin, c) =>
                setIfChanged(coins[c], data.currencies.find(({ name }) => name === coin) ?? { owned: 0, goal: null })
            );
            setIfChanged(stacks, data.stacks);
            setIfChanged(waiting, data.waiting);
            waters.forEach(({ top, grids }, w) => {
                const rows = data.upgrades.filter((upgrade) => upgrade.water === w);
                top.show(
                    COINS.flatMap((coin, c) => (rows.some(({ currency }) => currency === coin) ? [coinThing(c)] : []))
                );
                grids.forEach((grid, c) =>
                    grid.show(rows.filter(({ currency }) => currency === COINS[c]).map(upgradeThing))
                );
            });
        },
    });
    const [automation] = tab.entries;
    // Switching an upgrade on switches Fountain on too (now and at start), in the same save. What each coin saves for
    // changes with every pick, so the page reads the game again after every save.
    const picks = createAutomationPicks("fountain", { cheat: CHEAT, entry: automation, afterSave: tab.afterSave });
    const saving = createAutomationSetting("fountainSaving", { afterSave: tab.afterSave });
    const things = pickThings({ picks, tab, save: true });

    // What coin c is doing while the automation runs: paused, nothing on, waiting for a locked upgrade, saving for its
    // goal, or buying.
    const statusLine = (c) => {
        const on = bought()
            .filter(({ id }) => picks.get(id).on.val)
            .map(({ id }) => upgrades.get(id).val)
            .filter(({ currency }) => currency === COINS[c]);
        // The Fountain has no max level, so a stop-at is the only end.
        const below = ({ id, level }) => level < (picks.get(String(id)).stopAt.val ?? Infinity);
        const open = on.filter((upgrade) => upgrade.open);
        const stuck = !open.length ? "Waiting for an unlock" : open.some(below) ? null : "All at their stop-at";
        const { goal } = coins[c].val;
        return doingLine({
            entry: automation,
            waiting: waiting.val ?? (on.length ? stuck : null),
            on: on.length,
            goal: goal && { name: cleanName(upgrades.get(String(goal.id))?.val.name ?? ""), cost: goal.cost },
        });
    };

    const upgradePicture = (id) => `hole:FountainUpg${Math.floor(id / 20)}_${id % 20}`;
    const upgradeThing = ({ id, name, currency }) =>
        things.upgrade({
            id: String(id),
            name: cleanName(name),
            picture: upgradePicture(id),
            state: upgrades.get(String(id)),
            price: (cost) => `${costText(cost)} ${currency}`,
            locked: lockText,
        });
    const coinThing = (c) =>
        currencyThing({
            tab,
            id: COINS[c],
            name: capital(COINS[c]),
            label: `${capital(COINS[c])} coins`,
            search: "coins saving %",
            picture: `hole:FountainCoin${c}`,
            owned: () => heldText(coins[c].val.owned),
            doing: () => statusLine(c),
            setting: saving,
            index: c,
        });

    for (const { body, grids } of waters)
        body.append(
            ...COINS.map((coin, c) =>
                GroupPart(
                    {
                        title: `${capital(coin)} coins`,
                        note: () => statusLine(c),
                        hidden: () => !grids[c].ids.val.length,
                    },
                    grids[c].node
                )
            )
        );

    const bulk = usePicksBulk({
        // In the game's order, not the coins'; bought() counts them again after a read.
        targets: () => [[things.picks, bought().length ? [...upgrades.keys()] : []]],
        // With every upgrade on it still has work while Fountain is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: WORDS,
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Fountain",
        id: "automation.fountain",
        description:
            "Claims full coin stacks and buys switched-on upgrades, each coin on its own. Pauses while the Fountain is open.",
        total: AutomationStats(() =>
            stacks.val === null ? [] : [[`${stacks.val.full} / ${stacks.val.spaces}`, "stacks full"]]
        ),
        what: "the Fountain",
        name: "Fountain upgrade",
        views: [{ tab, bulk, word: (n) => WORDS[n === 1 ? 0 : 1], things: bought, resave: picks.resave }],
        tabs: WATERS.map((water, w) => ({ ...water, body: waters[w].body })),
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.fountain",
    world: "automation",
    system: "Fountain",
    description:
        "W5 Hole Fountain upgrades bought with coins by the Fountain automation, and full coin stacks claimed.",
    keywords: [
        "Autobuy",
        "Auto buy",
        "Hole",
        "Fountain",
        "Coins",
        "Water",
        "Stacks",
        "Stop at",
        "Save for it",
        "Priority",
    ],
    tabs: WATERS,
    component: FountainAutomationTab,
});
