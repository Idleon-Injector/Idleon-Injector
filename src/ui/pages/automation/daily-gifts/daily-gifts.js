/**
 * Automation › Daily Gifts: the Daily Gifts automation's switch, with its line saying what it is doing (the next gift,
 * the boxes it last opened, or why it waits), then a switch for claiming today's gift box and one for opening unopened
 * boxes.
 *
 * The line is the automation's status in readComputed("automation", "list"), as on the Overview. Saves
 * cheatConfig.automation.dailygifts: { id: "claim" | "open", on }.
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

const CHEAT = "automation dailygifts";
const DESCRIPTION = "Claims your daily gift box and opens your gift boxes.";
const COLUMNS = automationColumns({ stopAt: null });

const DailyGiftsAutomationTab = () => {
    const tab = useAutomationTab({
        label: "Daily Gifts automation",
        cheats: [CHEAT],
        switchColumn: COLUMNS.on,
        read: (automation) => picks.sync(automation.dailygifts),
    });
    const [automation] = tab.entries;
    // Switching one on switches Daily Gifts on too (now and at start), in the same save; after every save the page reads
    // the game again.
    const picks = createAutomationPicks("dailygifts", {
        cheat: CHEAT,
        entry: automation,
        afterSave: tab.afterSave,
        item: "a gift switch",
    });

    tab.load();

    return AutomationPage({
        title: "Daily Gifts",
        page: "automation.dailygifts",
        description: DESCRIPTION,
        columns: COLUMNS,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        notices: Said({ said: tab.waiting.over(van.state(null)), className: "said--line" }),
        what: "Daily Gifts",
        body: [
            AccountSection({ title: "Settings", body: [tab.switches] }),
            COLUMNS.head("Gifts"),
            PickRow({
                picks,
                id: "claim",
                name: "Claim",
                label: "today's gift box",
                detail: "Today's box. A new one comes at 08:00 UTC.",
                verb: "Claim",
                stopAtTitle: null,
            }),
            PickRow({
                picks,
                id: "open",
                name: "Open",
                label: "gift boxes",
                detail: "Unopened boxes. With a full inventory, equipment waits in the gift menu.",
                verb: "Open",
                stopAtTitle: null,
            }),
        ],
    });
};

export default definePage({
    id: "automation.dailygifts",
    world: "automation",
    system: "Daily Gifts",
    description: DESCRIPTION,
    keywords: ["Daily Gifts", "Gift box", "Giftbox", "Claim", "Open", "Plushies"],
    component: DailyGiftsAutomationTab,
});
