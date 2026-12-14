/**
 * Automation › Resource Fund: the automation's one switch, with its line saying what it is doing (the next upgrade, the
 * one it last bought, or why it waits), and how many of the Resource Fund's upgrades are owned beside the title. There
 * is nothing to pick: it buys every upgrade the account's ores pay for, cheapest first, on every tab the menu opens.
 *
 * Reads readComputed("automation", "resfund") ({ status, owned, total }).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { readComputed } from "../../../services/api.js";
import { Said } from "../../../components/inPlace.js";
import {
    AutomationPage,
    AutomationStats,
    automationColumns,
    useAutomationTab,
} from "../../../components/views/account/automation.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";

const CHEAT = "automation resfund";
const DESCRIPTION = "Buys the upgrades your ores pay for, cheapest first.";
const COLUMNS = automationColumns({ stopAt: null });

const ResourceFundAutomationTab = () => {
    const counts = van.state(null);
    const tab = useAutomationTab({
        label: "Resource Fund automation",
        cheats: [CHEAT],
        switchColumn: COLUMNS.on,
        read: async () => {
            const { owned, total } = await readComputed("automation", "resfund");
            counts.val = { owned, total };
        },
    });

    tab.load();

    return AutomationPage({
        title: "Resource Fund",
        page: "automation.resfund",
        description: DESCRIPTION,
        total: AutomationStats(() => (counts.val ? [[`${counts.val.owned} / ${counts.val.total}`, "owned"]] : [])),
        columns: COLUMNS,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        notices: Said({ said: tab.waiting.over(van.state(null)), className: "said--line" }),
        what: "the Resource Fund",
        body: [AccountSection({ title: "Settings", body: [tab.switches] })],
    });
};

export default definePage({
    id: "automation.resfund",
    world: "automation",
    system: "Resource Fund",
    description: "Resource Fund upgrades bought with your own ores, cheapest first.",
    keywords: ["Resource Fund", "Mr Pigibank", "Stamps", "Ores"],
    component: ResourceFundAutomationTab,
});
