/**
 * Automation › Upgrade Vault: which vault upgrades the vault automation buys with the current character's coins,
 * cheapest first, each up to its stop-at (empty: its max). Locked ones can be switched on ahead. The upgrades stand in
 * the parts Account › Upgrade Vault has: up to each of the game's three Vault Masteries.
 *
 * Reads readComputed("automation", "vault") (coins, the vault total, every upgrade with its bonus, level, max, next
 * cost and lock) and saves cheatConfig.automation.vault, one { id: "row", on, stopAt } per upgrade.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { getOrCreateState } from "../../../components/views/account/accountShared.js";
import {
    AutomationStats,
    createAutomationPicks,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    GroupPart,
    costText,
    heldText,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div } = van.tags;

const CHEAT = "automation vault";
const word = (n) => (n === 1 ? "vault upgrade" : "vault upgrades");
const isMastery = (name) => /^Vault Mastery/.test(name);
// An upgrade is 51 x 56 in the game: drawn one and a half times that, as on Account › Upgrade Vault.
const BOX = [77, 84];

const VaultAutomationTab = () => {
    const stats = van.state(null);
    const upgrades = new Map(); // id -> state of the game's row
    const page = useAutomationPress({ box: BOX, scale: 1.5 });
    const parts = []; // { grid, title }: the upgrades up to each Mastery
    const body = div();
    const partAt = (i) => {
        if (!parts[i]) {
            const grid = page.group(`part${i}`);
            const title = van.state("");
            const on = () => grid.things().filter((upgrade) => !upgrade.bare()).length;
            parts[i] = { grid, title };
            body.append(
                GroupPart(
                    { title, note: () => `${on()} of ${grid.ids.val.length} on`, hidden: () => !grid.ids.val.length },
                    grid.node
                )
            );
        }
        return parts[i];
    };

    const upgradeThing = ({ id, name }) =>
        things.upgrade({
            id: String(id),
            name,
            picture: `vault:${id}`,
            state: getOrCreateState(upgrades, String(id), null),
            price: (cost) => `${costText(cost)} coins`,
            locked: ({ unlockAt }) => `Unlocks at ${formatNumber(unlockAt)} total levels`,
        });

    const tab = useAutomationTab({
        label: "Upgrade Vault automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async (automation) => {
            const data = await readComputed("automation", "vault");
            await page.ready(data.upgrades.map(({ id }) => `vault:${id}`));
            picks.sync(automation.vault);
            setIfChanged(stats, { coins: data.coins, total: data.total });
            for (const upgrade of data.upgrades)
                setIfChanged(getOrCreateState(upgrades, String(upgrade.id), null), upgrade);
            const split = [[]];
            for (const upgrade of data.upgrades) {
                split[split.length - 1].push(upgrade);
                if (isMastery(upgrade.name)) split.push([]);
            }
            for (let i = 0; i < Math.max(split.length, parts.length); i++) {
                const list = split[i] ?? [];
                const last = list[list.length - 1]?.name ?? "";
                const part = partAt(i);
                part.title.val = isMastery(last) ? `Up to ${last}` : "Upgrades";
                part.grid.show(list.map(upgradeThing));
            }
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
    const things = pickThings({ picks, tab });

    const bulk = usePicksBulk({
        targets: () => [[things.picks, page.all().map(({ id }) => id)]],
        // With every upgrade on it still has work while Upgrade Vault is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: ["vault upgrade", "vault upgrades"],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
        retry: "It's lost at the next start.",
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Upgrade Vault",
        description: "Buys switched-on vault upgrades with this character's coins, cheapest first.",
        total: AutomationStats(() =>
            stats.val === null
                ? []
                : [
                      [heldText(stats.val.coins), "coins"],
                      [formatNumber(stats.val.total), "total levels"],
                  ]
        ),
        what: "the vault",
        name: "Vault upgrade",
        views: [{ tab, bulk, word, things: page.all, resave: picks.resave }],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: things.clear,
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
