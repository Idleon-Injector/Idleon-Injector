/**
 * Automation › Refinery: one switch. While it is on, every full salt bar is claimed so the salt ranks up, as the
 * menu's claim button does; salts with auto-refine on are left alone. The switch row's status line says what it did
 * last (the automation's own status), so the page reads nothing else.
 */

import { definePage } from "../../../menu/menuModel.js";
import { Said } from "../../../components/inPlace.js";
import { AutomationPage, automationColumns, useAutomationTab } from "../../../components/views/account/automation.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";

const CHEAT = "automation refinery";
const DESCRIPTION = "Full salt bars claimed so the salts rank up.";
const COLUMNS = automationColumns();

const RefineryAutomationTab = () => {
    const tab = useAutomationTab({ label: "Refinery automation", cheats: [CHEAT], read: async () => {} });
    tab.load();
    return AutomationPage({
        title: "Refinery",
        page: "automation.refinery",
        description: DESCRIPTION,
        columns: COLUMNS,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        // The page's own line only says when a read still waits for the game.
        notices: Said({ said: tab.waiting.over({ val: null }), className: "said--line" }),
        what: "the refinery",
        body: [AccountSection({ title: "Settings", body: tab.switches })],
    });
};

export default definePage({
    id: "automation.refinery",
    world: "automation",
    system: "Refinery",
    description: DESCRIPTION,
    keywords: ["Refinery", "Salts", "Rank up", "Claim", "Auto-refine"],
    component: RefineryAutomationTab,
});
