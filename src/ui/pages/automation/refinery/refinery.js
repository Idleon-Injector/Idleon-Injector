/**
 * Automation › Refinery: which salts the refinery automation claims. While it runs, the full bar of every switched-on
 * salt is claimed so the salt ranks up, as the menu's claim button does, up to its stop-at rank, where its auto-refine is
 * switched on; a salt with auto-refine on is left alone.
 *
 * Reads readComputed("automation", "refinery") (every salt with its tab, rank, bar and lock) and saves
 * cheatConfig.automation.refinery, one { id: "Refinery1", on, stopAt } per salt.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { getOrCreateState } from "../../../components/views/account/accountShared.js";
import { createAutomationPicks, useAutomationTab, usePicksBulk } from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    GroupPart,
    levelNote,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div } = van.tags;

const CHEAT = "automation refinery";
const DESCRIPTION = "Claims full salt bars, so the salts rank up.";
// The refinery menu's three tabs, three salts each.
const TABS = ["Combustion", "Synthesis", "Polymerization"];
const WORDS = ["salt", "salts"];

const RefineryAutomationTab = () => {
    const salts = new Map(); // id -> state of the game's row
    const page = useAutomationPress();
    const grids = TABS.map((title) => page.group(title, { three: true }));
    const body = div(
        { class: "auto-threes" },
        ...TABS.map((title, n) => GroupPart({ title, hidden: () => !grids[n].ids.val.length }, grids[n].node))
    );

    const tab = useAutomationTab({
        label: "Refinery automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async (automation) => {
            const data = await readComputed("automation", "refinery");
            await page.ready(data.salts.map(({ id }) => `item:${id}`));
            picks.sync(automation.refinery);
            for (const salt of data.salts) setIfChanged(getOrCreateState(salts, salt.id, null), salt);
            grids.forEach((grid, n) => grid.show(data.salts.filter((salt) => salt.tab === n).map(saltThing)));
        },
    });
    const [automation] = tab.entries;
    // Switching a salt on switches Refinery on too (now and at start), in the same save; after every save the page
    // reads the game again.
    const picks = createAutomationPicks("refinery", {
        cheat: CHEAT,
        entry: automation,
        afterSave: tab.afterSave,
        item: "a salt",
    });
    const things = pickThings({ picks, tab, verb: "Claim it", stopAt: "Stop at rank" });

    const saltThing = ({ id, name }) => {
        const now = () => salts.get(id).val;
        const { stopAt } = picks.get(id);
        const shut = () => Boolean(now().locked);
        return things.thing({
            id,
            name,
            picture: `item:${id}`,
            shut,
            note: (width) => levelNote(now().rank, { stopAt: stopAt.val, width, word: "Rank" }),
            facts: [
                () => (shut() ? "Not unlocked yet" : `Rank ${formatNumber(now().rank)}`),
                () => (shut() ? "" : `Bar ${formatNumber(Math.floor(now().charge))} of ${formatNumber(now().cap)}`),
            ],
            waits: () =>
                stopAt.val !== null && now().rank >= stopAt.val
                    ? "At its stop rank it goes on auto-refine, until you turn that off in the game."
                    : "",
        });
    };

    const bulk = usePicksBulk({
        targets: () => [[things.picks, page.all().map(({ id }) => id)]],
        // With every salt on it still has work while Refinery is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: WORDS,
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    tab.load();

    return AutomationPress({
        page,
        title: "Refinery",
        description: DESCRIPTION,
        what: "the refinery",
        name: "Salt",
        views: [{ tab, bulk, word: (n) => WORDS[n === 1 ? 0 : 1], things: page.all, resave: picks.resave }],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: bulk.busy,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.refinery",
    world: "automation",
    system: "Refinery",
    description: DESCRIPTION,
    keywords: ["Refinery", "Salts", "Rank up", "Claim", "Auto-refine", "Stop at"],
    component: RefineryAutomationTab,
});
