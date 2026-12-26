/**
 * Automation › Advice Fish: which of the Big Fish's advice the automation levels with the current character's coins, by
 * the shared rule ("Save for it", saving %), each up to its stop-at.
 *
 * Reads readComputed("automation", "advicefish") (the coins, every upgrade with its bonus, level, next cost and lock)
 * and saves cheatConfig.automation.advicefish, one { id: "row", on, stopAt, save } per upgrade, and advicefishSaving.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { setIfChanged } from "../../../utils/index.js";
import { cleanName, getOrCreateState } from "../../../components/views/account/accountShared.js";
import { fishName, fishPicture } from "../../../components/views/account/adviceFish.js";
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

const SCALES = { 0: 4, 3: 4, 6: 2 }; // small files, drawn on the tiles as big as the others

const CHEAT = "automation advicefish";
const WORDS = ["Advice Fish upgrade", "Advice Fish upgrades"];

const AdviceFishAutomationTab = () => {
    const coins = van.state(null);
    const upgrades = new Map(); // id -> state of the game's row
    const page = useAutomationPress();
    const grid = page.group("advicefish");
    const body = div(grid.node);

    const tab = useAutomationTab({
        label: "Advice Fish automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async (automation) => {
            const data = await readComputed("automation", "advicefish");
            await page.ready(data.upgrades.map(({ id }) => fishPicture(id)));
            picks.sync(automation.advicefish);
            saving.sync(automation.advicefishSaving);
            coins.val = data.currencies[0]?.owned ?? 0;
            for (const { open, ...upgrade } of data.upgrades)
                setIfChanged(getOrCreateState(upgrades, String(upgrade.id), {}), { ...upgrade, unlocked: open });
            grid.show(
                data.upgrades.map(({ id, name }) => ({
                    ...things.upgrade({
                        id: String(id),
                        name: fishName(name),
                        label: cleanName(name),
                        picture: fishPicture(id),
                        state: upgrades.get(String(id)),
                        price: (cost) => `${costText(cost)} coins`,
                        locked: ({ unlockAt }) =>
                            `Unlocks over ${unlockAt.toLocaleString("en-US")} levels, all characters together`,
                    }),
                    scale: SCALES[id] ?? null,
                }))
            );
        },
    });
    const [automation] = tab.entries;
    // Switching an upgrade on switches Advice Fish on too (now and at start), in the same save; after every save the tab
    // reads the game again.
    const picks = createAutomationPicks("advicefish", { cheat: CHEAT, entry: automation, afterSave: tab.afterSave });
    const saving = createAutomationSetting("advicefishSaving", { afterSave: tab.afterSave });
    const things = pickThings({ picks, tab, save: true });

    const bulk = usePicksBulk({
        targets: () => [[things.picks, grid.ids.val]],
        // With every upgrade on it still has work while Advice Fish is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: WORDS,
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Advice Fish",
        description:
            "Buys switched-on Advice Fish upgrades with this character's coins. They have no max, so set a stop-at.",
        total: AutomationStats(() => (coins.val === null ? [] : [[heldText(coins.val), "coins"]])),
        what: "the Advice Fish",
        name: "Advice Fish upgrade",
        views: [
            {
                tab,
                bulk,
                word: (n) => WORDS[n === 1 ? 0 : 1],
                things: grid.things,
                settings: [SavingField({ setting: saving, thing: "Advice Fish" })],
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
    id: "automation.advicefish",
    world: "automation",
    system: "Advice Fish",
    description: "Advice Fish upgrades bought with the character's coins, each up to its stop-at.",
    keywords: ["Autobuy", "Auto buy", "Big Fish", "Coins", "Stop at", "Save for it", "Priority"],
    component: AdviceFishAutomationTab,
});
