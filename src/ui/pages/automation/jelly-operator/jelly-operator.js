/**
 * Automation › Jelly Operator: plays the daily operations with the layout in the dish, and which upgrades its planner may
 * buy for them with Bloodcells, each up to its stop-at (empty: its max). Locked ones can be switched on ahead. The layout
 * itself is set on World 7 › Jelly Operator › Planner.
 *
 * Reads readComputed("automation", "jelly") (Bloodcells, operations left, every upgrade with its text, level, max, next
 * cost and lock) and saves cheatConfig.automation.jelly, one { id: "18", on, stopAt } per upgrade.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { cleanName, getOrCreateState } from "../../../components/views/account/accountShared.js";
import { shortJellyName } from "../../../components/views/account/jellyWords.js";
import { upgradeWords } from "../../../components/views/account/components/UpgradesPage.js";
import {
    AutomationStats,
    createAutomationPicks,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    costText,
    heldText,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div } = van.tags;

const CHEAT = "automation jelly";
const WORDS = ["Jelly upgrade", "Jelly upgrades"];

// More slots and Viruses only help in a new layout, which the automation never makes: it buys their first level at most,
// to reach the upgrades after them.
const NEEDS_LAYOUT = [8, 15];

const lockedText = ({ unlockAt: { research, after } = {} }) =>
    after ? `Unlocks once ${cleanName(after)} has a level` : `Unlocks at Research LV ${formatNumber(research ?? 0)}`;

const JellyAutomationTab = () => {
    const stats = van.state(null);
    const upgrades = new Map(); // id -> state of the game's row
    const page = useAutomationPress();
    const grid = page.group("jelly");
    const body = div(grid.node);

    const tab = useAutomationTab({
        label: "Jelly Operator automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async (automation) => {
            const data = await readComputed("automation", "jelly");
            await page.ready(data.upgrades.map(({ id }) => `jelly:Upg${id}`));
            picks.sync(automation.jelly);
            setIfChanged(stats, { blood: data.blood, operations: data.operations });
            for (const upgrade of data.upgrades)
                setIfChanged(getOrCreateState(upgrades, String(upgrade.id), {}), upgrade);
            grid.show(
                data.upgrades.map(({ id, name }) =>
                    things.upgrade({
                        id: String(id),
                        name: shortJellyName(cleanName(name)),
                        label: cleanName(name),
                        picture: `jelly:Upg${id}`,
                        state: upgrades.get(String(id)),
                        bonus: ({ text, each, level }) => upgradeWords(text, (n) => n * each).now(level),
                        price: (cost) => `${costText(cost)} Bloodcells`,
                        locked: lockedText,
                        more: NEEDS_LAYOUT.includes(id)
                            ? [() => "Only helps with a new layout, so buy more levels yourself."]
                            : [],
                    })
                )
            );
        },
    });
    const [automation] = tab.entries;
    // After every save the page reads the game again.
    const picks = createAutomationPicks("jelly", { entry: automation, afterSave: tab.afterSave });
    const things = pickThings({ picks, tab });

    const bulk = usePicksBulk({
        targets: () => [[things.picks, grid.ids.val]],
        words: WORDS,
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Jelly Operator",
        description: "Plays your operations and buys the upgrades you switch on.",
        total: AutomationStats(() =>
            stats.val === null
                ? []
                : [
                      [heldText(stats.val.blood), "Bloodcells"],
                      [formatNumber(stats.val.operations), "operations left"],
                  ]
        ),
        what: "the Jelly Operator",
        name: "Jelly upgrade",
        views: [{ tab, bulk, word: (n) => WORDS[n === 1 ? 0 : 1], things: grid.things, resave: picks.resave }],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.jelly",
    world: "automation",
    system: "Jelly Operator",
    description: "Plays the daily operations and buys Jelly upgrades with Bloodcells, each up to its stop-at or max.",
    keywords: ["Jelly Operator", "Autoplay", "Auto play", "Operations", "Autobuy", "Auto buy", "Bloodcells", "Stop at"],
    component: JellyAutomationTab,
});
