/**
 * Automation › Sneaking: which Ninja Knowledge upgrades the sneaking automation buys with jade coins, by
 * the shared rule ("Save for it", saving %), each up to its stop-at.
 *
 * Reads readComputed("automation", "sneaking") (jade, every upgrade with its bonus, level, next cost and lock) and
 * saves cheatConfig.automation.sneaking, one { id: "row", on, stopAt, save } per upgrade, and sneakingSaving.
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
    SavingField,
    costText,
    heldText,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div } = van.tags;

const CHEAT = "automation sneaking";
const WORDS = ["Ninja Knowledge upgrade", "Ninja Knowledge upgrades"];

const lockedText = ({ unlockAt: { parent, reef } = {} }) => {
    if (reef) return `Unlocks at level ${reef} of the W7 Coral Reef's Ninja Knowledge upgrade`;
    return parent ? `Unlocks once ${cleanName(parent)} has a level` : "Unlocks with Sneaking mastery";
};

const SneakingAutomationTab = () => {
    const jade = van.state(null);
    const upgrades = new Map(); // id -> state of the game's row
    const page = useAutomationPress();
    const grid = page.group("sneaking");
    const body = div(grid.node);

    const tab = useAutomationTab({
        label: "Sneaking automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async (automation) => {
            const data = await readComputed("automation", "sneaking");
            await page.ready(data.upgrades.map(({ id }) => `ninja-upgrade:${id}`));
            picks.sync(automation.sneaking);
            saving.sync(automation.sneakingSaving);
            jade.val = data.jade;
            for (const upgrade of data.upgrades)
                setIfChanged(getOrCreateState(upgrades, String(upgrade.id), {}), upgrade);
            grid.show(
                data.upgrades.map(({ id, name }) =>
                    things.upgrade({
                        id: String(id),
                        name: cleanName(name).replace(/(h{5})h+$/, "$1"), // "Shhhhhhhhhhh" is wider than its tile
                        label: cleanName(name),
                        picture: `ninja-upgrade:${id}`,
                        state: upgrades.get(String(id)),
                        bonus: ({ bonus }) => cleanName(bonus ?? ""),
                        price: (cost) => `${costText(cost)} jade`,
                        locked: lockedText,
                    })
                )
            );
        },
    });
    const [automation] = tab.entries;
    // Switching an upgrade on switches Sneaking on too (now and at start), in the same save; after every save the tab
    // reads the game again.
    const picks = createAutomationPicks("sneaking", { cheat: CHEAT, entry: automation, afterSave: tab.afterSave });
    const saving = createAutomationSetting("sneakingSaving", { afterSave: tab.afterSave });
    const things = pickThings({ picks, tab, save: true });

    const bulk = usePicksBulk({
        targets: () => [[things.picks, grid.ids.val]],
        // With every upgrade on it still has work while Sneaking is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: WORDS,
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Sneaking",
        description: "Buys switched-on Ninja Knowledge with jade. They have no max, so set a stop-at.",
        total: AutomationStats(() => (jade.val === null ? [] : [[heldText(jade.val), "jade"]])),
        what: "Ninja Knowledge",
        name: "Ninja Knowledge upgrade",
        views: [
            {
                tab,
                bulk,
                word: (n) => WORDS[n === 1 ? 0 : 1],
                things: grid.things,
                settings: [SavingField({ setting: saving, thing: "Sneaking" })],
                resave: picks.resave,
            },
        ],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.sneaking",
    world: "automation",
    system: "Sneaking",
    description: "Ninja Knowledge upgrades bought with jade coins, each up to its stop-at.",
    keywords: ["Autobuy", "Auto buy", "Ninja Knowledge", "Jade", "Stop at", "Save for it", "Priority"],
    component: SneakingAutomationTab,
});
