/**
 * Automation › Daily Gifts: the automation claims today's gift box and opens unopened ones, each switched on by itself.
 * Its own switch says what it is doing (the next gift, the boxes it last opened, or why it waits).
 *
 * That line is the automation's status in readComputed("automation", "list"), as on the Overview. Saves
 * cheatConfig.automation.dailygifts: { id: "claim" | "open", on }.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { createAutomationPicks, useAutomationTab } from "../../../components/views/account/automation.js";
import { AutomationPress, pickThings, useAutomationPress } from "../../../components/views/account/automationPress.js";

const { div, span } = van.tags;

const CHEAT = "automation dailygifts";
const DESCRIPTION = "Claims your daily gift box and opens your gift boxes.";
const GIFTS = [
    {
        id: "claim",
        name: "Today's box",
        verb: "Claim it",
        picture: "page:DG_Gift0",
        bonus: "A new one comes at 08:00 UTC.",
    },
    {
        id: "open",
        name: "Unopened boxes",
        verb: "Open them",
        picture: "pile:page:DG_Gift0",
        bonus: "With a full inventory, equipment waits in the gift menu.",
    },
];

const DailyGiftsAutomationTab = () => {
    const page = useAutomationPress();
    const grid = page.group("gifts");
    const body = div(grid.node);
    const tab = useAutomationTab({
        label: "Daily Gifts automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async (automation) => {
            await page.ready(GIFTS.map(({ picture }) => picture));
            picks.sync(automation.dailygifts);
            grid.show(GIFTS.map(giftThing));
        },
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
    const things = pickThings({ picks, tab, stopAt: null });
    const giftThing = (gift) => things.thing({ ...gift, note: () => span("On") });

    tab.load();

    return AutomationPress({
        page,
        title: "Daily Gifts",
        description: DESCRIPTION,
        what: "Daily Gifts",
        name: "Gift boxes",
        views: [{ tab, title: "Gift boxes", things: grid.things, resave: picks.resave }],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        clear: things.clear,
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
