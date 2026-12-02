/**
 * Automation › Pets: the pets automation's switch, and its line saying what it is doing (the next free pull, the pet
 * it last pulled, or why a ready pull waits). It has no settings: the box is the one picked in the game.
 *
 * The line is the automation's status in readComputed("automation", "list"), as on the Overview.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { Said } from "../../../components/inPlace.js";
import { AutomationPage, useAutomationTab } from "../../../components/views/account/automation.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";

const DESCRIPTION = "Your daily free pet and the event wish, pulled when they're ready.";

const PetsAutomationTab = () => {
    const tab = useAutomationTab({ label: "Pets automation", cheats: ["automation pets"], read: () => {} });
    tab.load();
    return AutomationPage({
        title: "Pets",
        page: "automation.pets",
        description: DESCRIPTION,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        notices: Said({ said: tab.waiting.over(van.state(null)), className: "said--line" }),
        what: "Pets",
        body: [AccountSection({ title: "Settings", body: [tab.switches] })],
    });
};

export default definePage({
    id: "automation.pets",
    world: "automation",
    system: "Pets",
    description: DESCRIPTION,
    keywords: ["Pets", "Companions", "Free pull", "Daily pet", "Event wish"],
    component: PetsAutomationTab,
});
