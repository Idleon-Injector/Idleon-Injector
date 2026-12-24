/**
 * Automation › Clickers: one page for the three clickers, a tab each. What the open clicker holds sits beside the title,
 * and the right side has its switch, its saving % and its Enable all and Disable all.
 *
 * Orion and Poppy use useClickerAutomation: which Orion upgrades "automation orion" buys with feathers, and which of
 * Poppy's and the Tar Pit's upgrades "automation poppy" buys with fish and tartar fish.
 *
 * Bubba: which Bubba upgrades the Bubba automation buys with meat, by the shared rule ("Save for it", saving %), each
 * up to its stop-at.
 *
 * Reads readComputed("automation", "bubba") (meat, the goal, every upgrade) and saves cheatConfig.automation.bubba,
 * one { id, on, stopAt, save } per upgrade, and cheatConfig.automation.bubbaSaving.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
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
import { useClickerAutomation } from "../../../components/views/account/ClickerAutomationTab.js";

const CHEAT = "automation bubba";
const WORDS = ["Bubba upgrade", "Bubba upgrades"];

/** Bubba's tab: every upgrade with what it does, its level and next cost, its switch and the saving %. */
const useBubbaAutomation = (page) => {
    const data = van.state(null); // the game's read: { waiting, meat, goal, upgrades }
    const upgrades = new Map(); // id -> state of the upgrade's read
    const grid = page.group("bubba");

    const tab = useAutomationTab({
        label: "Bubba automation",
        cheats: [CHEAT],
        shownIn: [grid.node],
        read: async (automation) => {
            const read = await readComputed("automation", "bubba");
            await page.ready(read.upgrades.map(({ id }) => `clicker:Bubba${id}`));
            picks.sync(automation.bubba);
            saving.sync(automation.bubbaSaving);
            for (const upgrade of read.upgrades) setIfChanged(getOrCreateState(upgrades, upgrade.id, {}), upgrade);
            grid.show(
                read.upgrades.map(({ id, name }) =>
                    things.upgrade({
                        id: String(id),
                        name: cleanName(name),
                        picture: `clicker:Bubba${id}`,
                        state: upgrades.get(id),
                        price: (cost) => `${costText(cost)} meat`,
                        locked: ({ unlockAt }) => `Unlocks at ${formatNumber(unlockAt)} meat made`,
                    })
                )
            );
            setIfChanged(data, read);
        },
    });
    const [automation] = tab.entries;
    // Switching an upgrade on switches the Bubba automation on too (now and at start), in the same save; after every
    // save the tab reads the game again, so its switch's line follows the picks.
    const picks = createAutomationPicks("bubba", { cheat: CHEAT, entry: automation, afterSave: tab.afterSave });
    const saving = createAutomationSetting("bubbaSaving", { afterSave: tab.afterSave });
    const things = pickThings({ picks, tab, save: true });

    const bulk = usePicksBulk({
        targets: () => [[things.picks, grid.ids.val]],
        // With every upgrade on it still has work while the automation is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: WORDS,
        waiting: tab.waiting,
        loading: () => tab.loading.val,
        retry: "It's lost at the next start.",
    });

    tab.load();

    return {
        id: "bubba",
        label: "Bubba",
        description: "Buys switched-on upgrades with meat once the run's gift is picked.",
        body: grid.node,
        view: {
            id: "bubba",
            tab,
            bulk,
            word: (n) => WORDS[n === 1 ? 0 : 1],
            things: grid.things,
            settings: [SavingField({ setting: saving, thing: "Bubba" })],
            resave: picks.resave,
        },
        stats: () => (data.val ? [[heldText(data.val.meat), "meat"]] : []),
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: things.clear,
    };
};

const useOrionAutomation = (page) =>
    useClickerAutomation({
        page,
        id: "orion",
        label: "Orion",
        description: "Buys switched-on upgrades with feathers.",
        words: ["Orion upgrade", "Orion upgrades"],
        groups: [
            {
                key: "orion",
                name: "Orion",
                art: "Orion",
                currency: "feathers",
                lockedText: ({ unlockAt }) => `Unlocks at ${formatNumber(unlockAt)} feathers produced`,
            },
        ],
    });

const usePoppyAutomation = (page) =>
    useClickerAutomation({
        page,
        id: "poppy",
        label: "Poppy",
        description:
            "Buys switched-on upgrades with fish and tartar fish. While Poppy's menu is closed, it also plays her shiny catch.",
        words: ["upgrade", "upgrades"],
        groups: [
            {
                key: "poppy",
                name: "Poppy",
                art: "Poppy",
                currency: "fish",
                lockedText: ({ unlockAt }) => `Unlocks at ${formatNumber(unlockAt)} fish caught`,
            },
            {
                key: "tarpit",
                name: "Tar Pit",
                art: "TarPit",
                currency: "tartar fish",
                lockedText: () => "Needs more megafish",
            },
        ],
    });

/**
 * The page: a tab per clicker. Every tab stays mounted, so its saves and Undo stay; the title's stats, the line under it
 * and the right side follow the open tab. Refresh reads all three, and a read that fails says so for the page.
 */
const ClickersAutomation = () => {
    const page = useAutomationPress();
    const tabs = [useOrionAutomation(page), usePoppyAutomation(page), useBubbaAutomation(page)];
    const activeId = van.state(tabs[0].id);
    const open = () => tabs.find(({ id }) => id === activeId.val) ?? tabs[0];
    return AutomationPress({
        page,
        title: "Clickers",
        id: "automation.clickers",
        description: () => open().description,
        total: AutomationStats(() => open().stats()),
        what: "the clickers",
        name: "Upgrade",
        tabs,
        activeId,
        views: tabs.map(({ view }) => view),
        state: {
            loading: {
                get val() {
                    return tabs.some(({ state }) => state.loading.val);
                },
            },
            error: {
                get val() {
                    return tabs.map(({ state }) => state.error.val).find(Boolean) ?? null;
                },
            },
        },
        load: () => tabs.forEach(({ load }) => load()),
        busy: () => tabs.some(({ busy }) => busy()),
        clear: () => tabs.forEach(({ clear }) => clear()),
    });
};

export default definePage({
    id: "automation.clickers",
    world: "automation",
    system: "Clickers",
    description:
        "What the Orion, Poppy and Bubba automations buy, each upgrade up to its stop-at, and what they save for.",
    keywords: [
        "Autoclicker",
        "Auto clicker",
        "Clicker",
        "Owl",
        "Orion",
        "Kangaroo",
        "Poppy",
        "Tar Pit",
        "Bubba",
        "Autobuy",
        "Auto buy",
        "Feather Restart",
        "Mega Reset",
        "Stop at",
        "Save for it",
        "Priority",
    ],
    component: ClickersAutomation,
});
