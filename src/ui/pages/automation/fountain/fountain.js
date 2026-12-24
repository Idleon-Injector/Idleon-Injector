/**
 * Automation › Fountain: which W5 Hole Fountain upgrades the Fountain automation buys, one tab per water (Blue, Yellow,
 * Green). It also claims every full coin stack. In a water's tab each coin its upgrades cost has its own group, as
 * Summoning's essences do: what it holds and what it is doing while the automation runs, its saving %, and the
 * upgrades it buys, each with a stop-at level, "Save for it" and a switch. A water mostly pays with its own three coins;
 * a few upgrades cost another water's (Marble Filling costs gold), and that coin's group, saving % included, shows in
 * both tabs.
 *
 * Reads readComputed("automation", "fountain") ({ waiting, currencies, stacks, upgrades }) and saves
 * cheatConfig.automation.fountain (one { id, on, stopAt, save } per upgrade, id = 20 * water + upgrade) and
 * cheatConfig.automation.fountainSaving (one % per coin, in the order below).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { Said } from "../../../components/inPlace.js";
import {
    cleanName,
    createStaticRowReconciler,
    getOrCreateState,
} from "../../../components/views/account/accountShared.js";
import {
    AutomationPage,
    AutomationStats,
    PickRow,
    SAVING_DETAIL,
    SettingRow,
    automationColumns,
    createAutomationPicks,
    createAutomationSetting,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";

const { div, span } = van.tags;

const CHEAT = "automation fountain";
// The game's coins in Holes[9] order (30 on), which is also the order of fountainSaving.
const COINS = ["bronze", "silver", "gold", "dollar", "credit", "treasury", "moolah", "shilling", "greane"];
const WATERS = [
    { id: "blue", label: "Blue Water" },
    { id: "yellow", label: "Yellow Water" },
    { id: "green", label: "Green Water" },
];
const COLUMNS = automationColumns({
    values: ["Level", { name: "Next level", width: "9.5rem" }],
    save: true,
    stopAt: "Stop at level",
});
// Like the game's own panels, small amounts show whole: a cost rounded up, what is held rounded down.
const costText = (value) => formatNumber(value < 1000 ? Math.ceil(value) : value);
const heldText = (value) => formatNumber(value < 1000 ? Math.floor(value) : value);
const capital = (word) => word[0].toUpperCase() + word.slice(1);

const lockText = ({ cavern, name, level }) => {
    if (cavern) return "Unlocks with the Fountain cavern";
    return level === 1
        ? `Unlocks once ${cleanName(name)} has a level`
        : `Unlocks once ${cleanName(name)} is level ${level}`;
};

const FountainAutomationTab = () => {
    const waiting = van.state(null);
    const ids = van.state([]);
    const coins = COINS.map(() => van.state({ owned: 0, goal: null }));
    const stacks = van.state(null);
    const upgrades = new Map(); // id -> state of the upgrade as the game last read it
    // A water's coin groups, and each group's rows ("water:coin").
    const groups = WATERS.map(() => div());
    const groupReconcilers = groups.map(createStaticRowReconciler);
    const lists = new Map();
    const listOf = (key) => {
        if (!lists.has(key)) {
            const node = div();
            lists.set(key, { node, reconcile: createStaticRowReconciler(node) });
        }
        return lists.get(key);
    };

    const UpgradeRow = (id, name) => {
        const upgrade = getOrCreateState(upgrades, id, {});
        return PickRow({
            picks,
            id: String(id),
            name: cleanName(name),
            save: true,
            stopAtTitle: "Stop at level",
            bonus: () => upgrade.val.bonus ?? "",
            detail: () => (upgrade.val.lock ? lockText(upgrade.val.lock) : ""),
            values: [
                { name: "Level", text: () => upgrade.val.level ?? 0 },
                {
                    name: "Next level",
                    quiet: true,
                    text: () => (upgrade.val.open === false ? "Locked" : costText(upgrade.val.cost ?? 0)),
                },
            ],
        });
    };

    const tab = useAutomationTab({
        label: "Fountain automation",
        cheats: [CHEAT],
        switchColumn: COLUMNS.on,
        read: async (automation) => {
            const data = await readComputed("automation", "fountain");
            picks.sync(automation.fountain);
            saving.sync(automation.fountainSaving);
            // The rows read these states as they are made, so they hold the game's entries first.
            for (const upgrade of data.upgrades) setIfChanged(getOrCreateState(upgrades, upgrade.id, {}), upgrade);
            WATERS.forEach((_, w) => {
                const rows = data.upgrades.filter((upgrade) => upgrade.water === w);
                const used = COINS.flatMap((coin, c) => (rows.some((row) => row.currency === coin) ? [c] : []));
                for (const c of used) {
                    const list = rows.filter((row) => row.currency === COINS[c]);
                    listOf(`${w}:${c}`).reconcile(list.map(({ id }) => id).join("|"), () =>
                        list.map(({ id, name }) => UpgradeRow(id, name))
                    );
                }
                groupReconcilers[w](used.join("|"), () => used.map((c) => CoinGroup(w, c)));
            });
            COINS.forEach((coin, c) => {
                setIfChanged(coins[c], data.currencies.find(({ name }) => name === coin) ?? { owned: 0, goal: null });
            });
            setIfChanged(stacks, data.stacks);
            setIfChanged(waiting, data.waiting);
            setIfChanged(
                ids,
                data.upgrades.map(({ id }) => String(id))
            );
        },
    });
    const [automation] = tab.entries;
    // Switching an upgrade on switches Fountain on too (now and at start), in the same save. What each coin saves for
    // changes with every pick, so the page reads the game again after every save.
    const picks = createAutomationPicks("fountain", { cheat: CHEAT, entry: automation, afterSave: tab.afterSave });
    const saving = createAutomationSetting("fountainSaving", { afterSave: tab.afterSave });

    // What coin c is doing while the automation runs: paused, nothing on, waiting for a locked upgrade, saving for its
    // goal, or buying.
    const statusLine = (c) => {
        if (!automation.val?.on) return "";
        if (waiting.val) return waiting.val;
        const on = ids.val.flatMap((id) => {
            const upgrade = upgrades.get(Number(id))?.val;
            return upgrade?.currency === COINS[c] && picks.get(id).on.val ? [upgrade] : [];
        });
        if (!on.length) return "Nothing switched on";
        if (!on.some((upgrade) => upgrade.open)) return "Waiting for an unlock";
        // The Fountain has no max level, so a stop-at is the only end.
        const below = (upgrade) => upgrade.level < (picks.get(String(upgrade.id)).stopAt.val ?? Infinity);
        if (!on.some((upgrade) => upgrade.open && below(upgrade))) return "All at their stop-at";
        const { goal } = coins[c].val;
        if (!goal) return "Buying cheapest first";
        return `Saving for ${cleanName(upgrades.get(goal.id)?.val.name ?? "")} (${costText(goal.cost)})`;
    };

    const bulk = usePicksBulk({
        targets: () => [[picks, ids.val]],
        // With every upgrade on it still has work while Fountain is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: ["Fountain upgrade", "Fountain upgrades"],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });
    const busy = () => tab.loading.val || bulk.busy();

    tab.load();

    const CoinGroup = (w, c) =>
        AccountSection({
            title: `${capital(COINS[c])} coins`,
            // What it holds, and while the automation runs, what it is doing.
            meta: span({ class: "automation-group__meta", role: "status" }, () =>
                [`${heldText(coins[c].val.owned)} owned`, statusLine(c)].filter(Boolean).join(" · ")
            ),
            body: [
                SettingRow({
                    setting: saving,
                    index: c,
                    name: "While saving",
                    title: "% of goal",
                    detail: SAVING_DETAIL,
                    column: COLUMNS.stopAt,
                }),
                listOf(`${w}:${c}`).node,
            ],
        });

    return AutomationPage({
        title: "Fountain",
        page: "automation.fountain",
        description:
            "Claims full coin stacks and buys switched-on upgrades, each coin on its own. Pauses while the Fountain is open.",
        total: AutomationStats(() =>
            stacks.val === null ? [] : [[`${stacks.val.full} / ${stacks.val.spaces}`, "stacks full"]]
        ),
        columns: COLUMNS,
        bulk,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy,
        notices: Said({ said: tab.waiting.over(bulk.said), className: "said--line" }),
        what: "the Fountain",
        body: [AccountSection({ title: "Settings", body: tab.switches })],
        tabs: WATERS.map(({ id, label }, w) => ({
            id,
            label,
            columns: COLUMNS,
            body: [COLUMNS.head("Upgrade"), groups[w]],
        })),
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
