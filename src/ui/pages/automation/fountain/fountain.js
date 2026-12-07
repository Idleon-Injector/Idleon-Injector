/**
 * Automation › Fountain: which W5 Hole Fountain upgrades the Fountain automation buys, a group per water. It also
 * claims every full coin stack. Switched-on upgrades are bought with the Fountain's coins, each coin saving and buying
 * on its own by the shared rule ("Save for it", the saving %), up to each stop-at.
 *
 * Reads readComputed("automation", "fountain") ({ waiting, currencies, stacks, upgrades }) and saves
 * cheatConfig.automation.fountain (one { id, on, stopAt, save } per upgrade, id = 20 * water + upgrade) and
 * cheatConfig.automation.fountainSaving.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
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
import { AccountRow } from "../../../components/views/account/components/AccountRow.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";

const { div, span } = van.tags;

const CHEAT = "automation fountain";
const WATERS = ["Blue Water", "Yellow Water", "Green Water"];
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
    const currencies = van.state([]); // [{ name, owned, goal }]
    const stacks = van.state(null);
    const upgrades = new Map(); // id -> state of the upgrade as the game last read it
    const lists = WATERS.map(() => div());
    const reconcilers = lists.map(createStaticRowReconciler);
    const currencyNode = div();
    const reconcileCurrencies = createStaticRowReconciler(currencyNode);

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
                    text: () =>
                        upgrade.val.open === false
                            ? "Locked"
                            : `${costText(upgrade.val.cost ?? 0)} ${upgrade.val.currency ?? ""}`,
                },
            ],
        });
    };

    // Coins a switched-on, unlocked upgrade buys with (Enable all switches on locked ones of every coin).
    const onWith = (name) =>
        ids.val.some((id) => {
            const upgrade = upgrades.get(Number(id))?.val;
            return upgrade?.currency === name && upgrade.open && picks.get(id).on.val;
        });

    // A line per coin a switched-on upgrade buys with, while the automation runs: what it is doing.
    const CurrencyRow = (name) => {
        const line = () => {
            if (!automation.val?.on || !onWith(name)) return "";
            if (waiting.val) return waiting.val;
            const goal = currencies.val.find((currency) => currency.name === name)?.goal;
            if (goal) return `Saving for ${cleanName(upgrades.get(goal.id)?.val.name ?? "")} (${costText(goal.cost)})`;
            return "Buying cheapest first";
        };
        return div(
            { hidden: () => !line() },
            AccountRow({
                rowClass: "automation-currency",
                info: div(
                    { class: "account-row__name-group" },
                    span({ class: "account-row__name" }, `${capital(name)} coins`),
                    span({ class: "automation-row__status", role: "status" }, line)
                ),
            })
        );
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
            for (const upgrade of data.upgrades) getOrCreateState(upgrades, upgrade.id, {}).val = upgrade;
            WATERS.forEach((_, w) => {
                const rows = data.upgrades.filter((upgrade) => upgrade.water === w);
                reconcilers[w](rows.map(({ id }) => id).join("|"), () =>
                    rows.map(({ id, name }) => UpgradeRow(id, name))
                );
            });
            reconcileCurrencies(data.currencies.map(({ name }) => name).join("|"), () =>
                data.currencies.map(({ name }) => CurrencyRow(name))
            );
            currencies.val = data.currencies;
            stacks.val = data.stacks;
            waiting.val = data.waiting;
            ids.val = data.upgrades.map(({ id }) => String(id));
        },
    });
    const [automation] = tab.entries;
    // Switching an upgrade on switches Fountain on too (now and at start), in the same save; after every save the page
    // reads the game again, so the coin lines follow.
    const picks = createAutomationPicks("fountain", { cheat: CHEAT, entry: automation, afterSave: tab.afterSave });
    const saving = createAutomationSetting("fountainSaving", { afterSave: tab.afterSave });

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

    return AutomationPage({
        title: "Fountain",
        page: "automation.fountain",
        description:
            "Claims full coin stacks and buys switched-on upgrades with coins. Pauses while the Fountain is open.",
        // The full stacks, then what it holds of each coin a switched-on upgrade buys with.
        total: AutomationStats(() =>
            stacks.val === null
                ? []
                : [
                      [`${stacks.val.full} / ${stacks.val.spaces}`, "stacks full"],
                      ...currencies.val
                          .filter(({ name }) => onWith(name))
                          .map(({ name, owned }) => [heldText(owned), name]),
                  ]
        ),
        columns: COLUMNS,
        bulk,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy,
        notices: Said({ said: tab.waiting.over(bulk.said), className: "said--line" }),
        what: "the Fountain",
        body: [
            AccountSection({
                title: "Settings",
                body: [
                    tab.switches,
                    currencyNode,
                    SettingRow({
                        setting: saving,
                        name: "While saving",
                        title: "% of goal",
                        detail: SAVING_DETAIL,
                        column: COLUMNS.stopAt,
                    }),
                ],
            }),
            COLUMNS.head("Upgrade"),
            ...WATERS.map((title, w) => AccountSection({ title, body: lists[w] })),
        ],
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
    component: FountainAutomationTab,
});
