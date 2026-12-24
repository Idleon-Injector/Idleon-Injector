/**
 * Automation › Overview, the section's home: every automation declared with a label, with its switch and what it is
 * doing, so everything running can be seen and stopped in one place, as big as Home shows the ones that are on. A new
 * system shows here by declaring its automation; this page needs no edit. They stand in the sidebar's order. Each one's own page says what it buys.
 *
 * On the right, where every automation page has them, Enable all and Disable all and what was done last.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage, whenShown } from "../../../menu/menuModel.js";
import { inMenuOrder } from "../../../menu/automations.js";
import { fetchConfig } from "../../../services/api.js";
import { AutomationPicture } from "../../../components/PagePicture.js";
import { announce, useSaid } from "../../../components/inPlace.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { useAccountLoad } from "../../../components/views/account/accountLoadPolicy.js";
import { createStaticRowReconciler, useWriteStatus } from "../../../components/views/account/accountShared.js";
import {
    AutomationRow,
    inTurn,
    readAutomations,
    readWhileRunning,
    showAutomation,
    switchAll,
    useStillWaiting,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    automationPicture,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";

const { div } = van.tags;

const PAGE_ID = "automation.overview";
/** The width of an automation's picture, in px: as on Home. */
const PICTURE = 75;
const noun = (n) => (n === 1 ? "automation" : "automations");

const OverviewPage = () => {
    const page = useAutomationPress();
    const entries = new Map(); // cheat -> state of its entry
    const rows = new Map(); // cheat -> its row
    const list = van.state([]);
    const read = van.state(false); // the list has been read once
    const { loading, error, run } = useAccountLoad({ label: "Automation" });
    // The page's line says when a read or a bulk switch is still waiting for the game: a wait isn't a failure.
    const waiting = useStillWaiting();
    const bulk = useWriteStatus();
    const bulkSaid = useSaid();
    const rowsNode = div({ class: "auto-entries" });
    const reconcile = createStaticRowReconciler(rowsNode);

    // An automation's row: its picture steps back while it is off, as everywhere in this section.
    const Entry = (cheat) => {
        const entry = entries.get(cheat);
        const row = AutomationRow({ entry, onSwitched: load, art: AutomationPicture(cheat, PICTURE) });
        rows.set(cheat, row);
        return div({ class: () => `auto-entry${entry.val.on ? "" : " is-off"}` }, row);
    };

    // The page's read, as a step: it reads after every switch asked for before it.
    const readList = async () => {
        const [found, { startupCheats = [] }] = await Promise.all([readAutomations(), fetchConfig()]);
        const automations = inMenuOrder(found);
        for (const automation of automations) {
            if (!entries.has(automation.cheat)) entries.set(automation.cheat, van.state(automation));
            else showAutomation(entries.get(automation.cheat), automation);
        }
        reconcile(automations.map(({ cheat }) => cheat).join("|"), () => automations.map(({ cheat }) => Entry(cheat)));
        list.val = automations.map((automation) => ({
            ...automation,
            atStart: startupCheats.includes(automation.cheat),
        }));
        read.val = true;
        await page.ready(automations.map(({ cheat }) => automationPicture(cheat)));
        error.val = null; // this read, the newest to run, worked: an older one's failure goes
    };
    const load = () => run(() => inTurn(readList, waiting.onLate));

    // For the tools: off now or at start (a startup save that failed, say) still needs the switch. One that can't
    // start at launch (Sushi) is never wanted at start.
    // Each row's state as it shows now (a click shows at once, before its read), so a switch flipped while Disable all
    // asks changes what the answer stops, and it asks again (#323 review).
    const behind = (on) =>
        list.val.filter(
            (automation) =>
                (entries.get(automation.cheat)?.val?.on ?? automation.on) !== on ||
                automation.atStart !== (on && automation.startup)
        );
    // Which automations a tool switches is decided when its step runs; the list is read back after it, so each row
    // shows what runs, and a failure is said on the page's line, as on every automation page.
    // `only`: the automations the question named (Disable all), so one switched on after the answer keeps running.
    const setAll = (on, only = null) =>
        bulk.run(
            async () => {
                bulkSaid.clear();
                try {
                    await switchAll(on, (cheat) => entries.get(cheat), waiting.onLate, only);
                } finally {
                    await load();
                }
            },
            { onSuccess: () => bulkSaid.clear(), onError: (caught) => bulkSaid.say("failed", caught.message) }
        );
    const busy = () => loading.val || bulk.status.val === "loading";
    const running = () => behind(false).map(({ cheat }) => cheat);

    // Enable all runs on one press; Disable all asks first.
    // ponytail: the tools act on every automation, also while the top bar searches the page, and the title says so;
    // switchAll's `only` could take the rows the search shows, if that's wanted.
    const tools = (ask) => {
        const disableAll = ActionButton({
            label: "Disable all",
            variant: "danger",
            status: bulk.status,
            disabled: () => busy() || !running().length,
            onClick: (e) => {
                e.preventDefault();
                const question = () => {
                    const n = running().length;
                    ask({
                        question: `Disable ${n} ${noun(n)}, now and at start?`,
                        confirmLabel: n === 1 ? "Disable it" : "Disable them",
                        from: disableAll,
                        // A switch flipped while the question is open changes what the answer stops: it asks again.
                        lowers: running,
                        again: question,
                        // The answer isn't the Disable all button, so the outcome is said for screen readers here.
                        onConfirm: () =>
                            setAll(false, running()).then(({ ok }) =>
                                announce(`Disable all: ${ok ? "done" : "failed"}`)
                            ),
                    });
                };
                question();
            },
        });
        return div(
            { class: "tabbed-list__tool-group" },
            ActionButton({
                label: "Enable all",
                status: bulk.status,
                disabled: () => busy() || !behind(true).length,
                onClick: (e) => {
                    e.preventDefault();
                    return setAll(true);
                },
            }),
            disableAll
        );
    };

    load();
    // Shown again (back from a system's own page, which may have switched its automation since): read again.
    whenShown(PAGE_ID, load);
    // While one runs, the statuses follow the game; a failed read is said as the page's read error until one works.
    readWhileRunning({
        nodes: [rowsNode],
        running: () => list.val.some(({ on }) => on),
        busy,
        read: () => readList().catch((caught) => (error.val = caught.message)),
    });

    const known = () => list.val.map(({ cheat }) => entries.get(cheat));
    return AutomationPress({
        page,
        title: "Overview",
        className: "auto-overview",
        description:
            "Does what you'd do by hand, with your own resources. A switch turns one on now and at every start.",
        what: "automations",
        name: "Automation",
        sheetWord: "Enable or disable all",
        views: [
            {
                tab: { switches: null, waiting, entries: known },
                bulk: { said: bulkSaid.said, tools },
                word: noun,
                // The tools act on every automation, also while the page is searched.
                title: () => `All ${list.val.length} ${noun(list.val.length)}`,
                where: () => `${known().filter((entry) => entry.val.on).length} on`,
                things: () =>
                    list.val.map(({ cheat }) => ({
                        node: rows.get(cheat),
                        picture: automationPicture(cheat),
                        bare: () => !entries.get(cheat).val.on,
                    })),
            },
        ],
        body: div(
            rowsNode,
            div({ class: "auto-why", hidden: () => !read.val || list.val.length > 0 }, "No automations yet")
        ),
        state: { loading, error },
        load,
        busy,
    });
};

export default definePage({
    id: "automation.overview",
    world: "automation",
    system: "Overview",
    description: "Every automation with its switch and what it is doing, to see and stop them in one place.",
    keywords: ["Automation", "Autobuy", "Auto buy", "Enable all", "Disable all"],
    component: OverviewPage,
});
