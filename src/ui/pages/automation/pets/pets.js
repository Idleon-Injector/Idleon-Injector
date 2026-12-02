/**
 * Automation › Pets: the pets automation's switch, with its line saying what it is doing (the next free pull, the pet
 * it last pulled, or why a ready pull waits), then a switch each for the daily free pet and the event wish, and the
 * box the free pet comes from: the current set or Legacy, whatever the game's pet menu has picked.
 *
 * The line is the automation's status in readComputed("automation", "list"), as on the Overview. Saves
 * cheatConfig.automation.pets: { id: "daily", on, box } ("legacy" for Legacy, left out for the current set) and
 * { id: "wish", on }.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { Said } from "../../../components/inPlace.js";
import {
    AutomationPage,
    PickRow,
    automationColumns,
    createAutomationPicks,
    useAutomationTab,
} from "../../../components/views/account/automation.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";

const CHEAT = "automation pets";
const DESCRIPTION = "Your free pet and the event wish, pulled when they're ready.";
const BOX = {
    field: "box",
    title: "Box",
    options: [
        { value: null, label: "Current set" },
        { value: "legacy", label: "Legacy" },
    ],
};
const COLUMNS = automationColumns({ selects: [BOX], stopAt: null });

const PetsAutomationTab = () => {
    const tab = useAutomationTab({
        label: "Pets automation",
        cheats: [CHEAT],
        switchColumn: COLUMNS.on,
        read: (automation) => picks.sync(automation.pets),
    });
    const [automation] = tab.entries;
    // Switching one on switches Pets on too (now and at start), in the same save; after every save the page reads the
    // game again.
    const picks = createAutomationPicks("pets", {
        cheat: CHEAT,
        entry: automation,
        afterSave: tab.afterSave,
        item: "a pull",
    });

    tab.load();

    return AutomationPage({
        title: "Pets",
        page: "automation.pets",
        description: DESCRIPTION,
        columns: COLUMNS,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        notices: Said({ said: tab.waiting.over(van.state(null)), className: "said--line" }),
        what: "Pets",
        body: [
            AccountSection({ title: "Settings", body: [tab.switches] }),
            COLUMNS.head("Pulls"),
            PickRow({ picks, id: "daily", name: "Free pet", verb: "Pull", stopAtTitle: null, selects: [BOX] }),
            PickRow({ picks, id: "wish", name: "Event wish", verb: "Make", stopAtTitle: null, selects: [null] }),
        ],
    });
};

export default definePage({
    id: "automation.pets",
    world: "automation",
    system: "Pets",
    description: DESCRIPTION,
    keywords: ["Pets", "Companions", "Free pull", "Daily pet", "Event wish", "Legacy", "Current set"],
    component: PetsAutomationTab,
});
