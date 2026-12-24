/**
 * Automation › Upgrade Vault: which vault upgrades the vault automation buys with the current character's coins,
 * cheapest first, each up to its stop-at (empty: its max). Locked ones can be switched on ahead.
 *
 * Reads readComputed("automation", "vault") (coins, the vault total, every upgrade with its bonus, level, max, next
 * cost and lock) and saves cheatConfig.automation.vault, one { id: "row", on, stopAt } per upgrade.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { Said } from "../../../components/inPlace.js";
import { createStaticRowReconciler, getOrCreateState } from "../../../components/views/account/accountShared.js";
import {
    AutomationPage,
    AutomationStats,
    PickRow,
    automationColumns,
    createAutomationPicks,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";
import { rowPictures } from "../../../components/views/account/components/GamePicture.js";

const { div } = van.tags;

// Like the game's own panels, small amounts show whole: a cost rounded up, what is held rounded down.
const costText = (value) => formatNumber(value < 1000 ? Math.ceil(value) : value);
const heldText = (value) => formatNumber(value < 1000 ? Math.floor(value) : value);

const CHEAT = "automation vault";
const DESCRIPTION = "Buys switched-on vault upgrades with this character's coins, cheapest first.";
const COLUMNS = automationColumns({ values: ["Level", "Next level"], stopAt: "Stop at level" });

const VaultAutomationTab = () => {
    const ids = van.state([]);
    const stats = van.state(null);
    const upgrades = new Map(); // id -> state of the game's row
    const listNode = div();
    const reconcile = createStaticRowReconciler(listNode);
    const pictures = rowPictures({ kind: "vault" });

    const UpgradeRow = (id, name) => {
        const upgrade = getOrCreateState(upgrades, id, null);
        const locked = () => upgrade.val?.unlocked === false;
        return PickRow({
            picks,
            id,
            picture: pictures.of(id),
            name,
            stopAtTitle: "Stop at level",
            // Empty is the upgrade's max, as the last read has it.
            placeholder: () => (upgrade.val ? String(upgrade.val.max) : "Max"),
            bonus: () => upgrade.val?.bonus ?? "",
            detail: () => (locked() ? `Unlocks at ${formatNumber(upgrade.val.unlockAt)} total levels` : ""),
            values: [
                { name: "Level", text: () => upgrade.val?.level ?? "", cap: () => upgrade.val?.max ?? null },
                {
                    name: "Next level",
                    quiet: true,
                    text: () => {
                        if (!upgrade.val) return "";
                        if (locked()) return "Locked";
                        return upgrade.val.level >= upgrade.val.max ? "Max" : costText(upgrade.val.cost);
                    },
                },
            ],
        });
    };

    const tab = useAutomationTab({
        label: "Upgrade Vault automation",
        cheats: [CHEAT],
        switchColumn: COLUMNS.on,
        read: async (automation) => {
            const data = await readComputed("automation", "vault");
            await pictures.load(data.upgrades.map(({ id }) => String(id)));
            picks.sync(automation.vault);
            setIfChanged(stats, { coins: data.coins, total: data.total });
            for (const upgrade of data.upgrades)
                setIfChanged(getOrCreateState(upgrades, String(upgrade.id), null), upgrade);
            reconcile(data.upgrades.map(({ id, name }) => `${id}:${name}`).join("|"), () =>
                data.upgrades.map(({ id, name }) => UpgradeRow(String(id), name))
            );
            setIfChanged(
                ids,
                data.upgrades.map(({ id }) => String(id))
            );
        },
    });
    const [automation] = tab.entries;
    // Switching an upgrade on switches Upgrade Vault on too (now and at start), in the same save; after every save the
    // page reads the game again.
    const picks = createAutomationPicks("vault", {
        cheat: CHEAT,
        entry: automation,
        afterSave: tab.afterSave,
        item: "an upgrade",
    });

    const bulk = usePicksBulk({
        targets: () => [[picks, ids.val]],
        // With every upgrade on it still has work while Upgrade Vault is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: ["vault upgrade", "vault upgrades"],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });
    const busy = () => tab.loading.val || bulk.busy();

    tab.load();

    return AutomationPage({
        title: "Upgrade Vault",
        page: "automation.vault",
        description: DESCRIPTION,
        total: AutomationStats(() =>
            stats.val === null
                ? []
                : [
                      [heldText(stats.val.coins), "coins"],
                      [formatNumber(stats.val.total), "total levels"],
                  ]
        ),
        columns: COLUMNS,
        bulk,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy,
        notices: Said({ said: tab.waiting.over(bulk.said), className: "said--line" }),
        what: "the vault",
        body: [AccountSection({ title: "Settings", body: tab.switches }), COLUMNS.head("Upgrade"), listNode],
    });
};

export default definePage({
    id: "automation.vault",
    world: "automation",
    system: "Upgrade Vault",
    description: "Vault upgrades bought with the character's coins, each up to its stop-at or max.",
    keywords: ["Upgrade Vault", "Vault", "Autobuy", "Auto buy", "Coins", "Stop at"],
    component: VaultAutomationTab,
});
