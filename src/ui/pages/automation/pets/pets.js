/**
 * Automation › Pets: the daily free pet, with its switch and the box it comes from: the current set or Legacy, whatever
 * the game's pet menu has picked. The automation's own switch says what it is doing (the next free pull, or why a ready
 * pull waits).
 *
 * The line is the automation's status in readComputed("automation", "list"), as on the Overview. Saves
 * cheatConfig.automation.pets: { id: "daily", on, box } ("legacy" for Legacy, left out for the current set).
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { createAutomationPicks, useAutomationTab } from "../../../components/views/account/automation.js";
import { AutomationPress, pickThings, useAutomationPress } from "../../../components/views/account/automationPress.js";

const { div, span } = van.tags;

const CHEAT = "automation pets";
const DESCRIPTION = "Your daily free pet, pulled when it's ready.";
const BOX = {
    field: "box",
    title: "From the box",
    options: [
        { value: null, label: "Current set" },
        { value: "legacy", label: "Legacy" },
    ],
};

const PetsAutomationTab = () => {
    const page = useAutomationPress();
    const grid = page.group("pets");
    const body = div(grid.node);
    const tab = useAutomationTab({
        label: "Pets automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async (automation) => {
            await page.ready(["place:Pets"]);
            picks.sync(automation.pets);
            grid.show([freePet()]);
        },
    });
    const [automation] = tab.entries;
    // Switching it on switches Pets on too (now and at start), in the same save; after every save the page reads the
    // game again.
    const picks = createAutomationPicks("pets", {
        cheat: CHEAT,
        entry: automation,
        afterSave: tab.afterSave,
        item: "a pull",
    });
    const things = pickThings({ picks, tab, verb: "Pull it", stopAt: null, selects: [BOX] });
    const box = picks.field("daily", BOX.field);
    const freePet = () =>
        things.thing({
            id: "daily",
            name: "Free pet",
            picture: "place:Pets",
            bonus: "One free pull a day.",
            note: () => span(BOX.options.find(({ value }) => value === box.val)?.label ?? BOX.options[0].label),
        });

    tab.load();

    return AutomationPress({
        page,
        title: "Pets",
        description: DESCRIPTION,
        what: "Pets",
        name: "Free pet",
        single: true,
        views: [{ tab, title: "Daily free pet", things: grid.things, resave: picks.resave }],
        body,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy: () => tab.loading.val,
        clear: things.clear,
    });
};

export default definePage({
    id: "automation.pets",
    world: "automation",
    system: "Pets",
    description: DESCRIPTION,
    keywords: ["Pets", "Companions", "Free pull", "Daily pet", "Legacy", "Current set"],
    component: PetsAutomationTab,
});
