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
import { Said } from "../../../components/inPlace.js";
import { createStaticRowReconciler, getOrCreateState } from "../../../components/views/account/accountShared.js";
import {
    AutomationPage,
    PickRow,
    automationColumns,
    createAutomationPicks,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";

const { div } = van.tags;

const CHEAT = "automation refinery";
const DESCRIPTION =
    "Full salt bars claimed so the salts rank up. At its stop-at, a salt goes on auto-refine until you turn that off in the game.";
// The refinery menu's three tabs, three salts each.
const TABS = ["Combustion", "Synthesis", "Polymerization"];
const COLUMNS = automationColumns({ values: ["Rank", { name: "Bar", width: "9rem" }], stopAt: "Stop at rank" });

const RefineryAutomationTab = () => {
    const ids = van.state([]);
    const salts = new Map(); // id -> state of the game's row
    const listNode = div();
    const reconcile = createStaticRowReconciler(listNode);

    const SaltRow = (id, name) => {
        const salt = getOrCreateState(salts, id, null);
        const locked = () => Boolean(salt.val?.locked);
        return PickRow({
            picks,
            id,
            name,
            verb: "Claim",
            stopAtTitle: "Stop at rank",
            detail: () => (locked() ? "Locked" : ""),
            values: [
                { name: "Rank", text: () => (salt.val && !locked() ? formatNumber(salt.val.rank) : "") },
                {
                    name: "Bar",
                    text: () => {
                        if (!salt.val) return "";
                        if (locked()) return "Locked";
                        return `${formatNumber(Math.floor(salt.val.charge))} / ${formatNumber(salt.val.cap)}`;
                    },
                },
            ],
        });
    };

    const tab = useAutomationTab({
        label: "Refinery automation",
        cheats: [CHEAT],
        switchColumn: COLUMNS.on,
        read: async (automation) => {
            const data = await readComputed("automation", "refinery");
            picks.sync(automation.refinery);
            for (const salt of data.salts) setIfChanged(getOrCreateState(salts, salt.id, null), salt);
            reconcile(data.salts.map(({ id, name }) => `${id}:${name}`).join("|"), () =>
                TABS.map((title, n) =>
                    AccountSection({
                        title,
                        body: data.salts.filter((salt) => salt.tab === n).map(({ id, name }) => SaltRow(id, name)),
                    })
                )
            );
            setIfChanged(
                ids,
                data.salts.map(({ id }) => id)
            );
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

    const bulk = usePicksBulk({
        targets: () => [[picks, ids.val]],
        // With every salt on it still has work while Refinery is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: ["salt", "salts"],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });
    const busy = () => tab.loading.val || bulk.busy();

    tab.load();

    return AutomationPage({
        title: "Refinery",
        page: "automation.refinery",
        description: DESCRIPTION,
        columns: COLUMNS,
        bulk,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy,
        notices: Said({ said: tab.waiting.over(bulk.said), className: "said--line" }),
        what: "the refinery",
        body: [AccountSection({ title: "Settings", body: tab.switches }), COLUMNS.head("Salt"), listNode],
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
