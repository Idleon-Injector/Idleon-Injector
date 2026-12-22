/**
 * Account › Ballot & Meritocracy (#5): the `wide votebonus` switch, then which bonuses it gives, one switch per bonus,
 * on a tab per list. The game gives one bonus of each a week ("This week"); the cheat gives every switched-on one too.
 *
 * Reads readComputed("votebonus", "status") (each bonus in the game's words, and the week's one) and saves
 * cheatConfig.wide.votebonus, one { id: "ballot4", on } per bonus. Its default, { id: "all", on: true }, is every bonus
 * on, so the switches show that; the first save writes them out one by one.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage } from "../../../menu/menuModel.js";
import { fetchCheatStates, readComputed } from "../../../services/api.js";
import { Said } from "../../../components/inPlace.js";
import { createStaticRowReconciler } from "../../../components/views/account/accountShared.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";
import { tabPictures } from "../../../components/views/account/components/GamePicture.js";
import {
    AutomationPage,
    AutomationRow,
    PickRow,
    automationColumns,
    createAutomationPicks,
    inTurn,
    showAutomation,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";

const { div } = van.tags;

const CHEAT = "wide votebonus";
const DESCRIPTION = "Switched-on bonuses count every week, not just this week's.";
const TABS = [
    { id: "ballot", label: "Ballot" },
    { id: "meritocracy", label: "Meritocracy" },
];
const COLUMNS = automationColumns({ stopAt: null });
// "ballot4" has the Ballot's picture 4. The game has none for Meritocracy's first bonus: its row never gets a box.
const pictureOf = (list, id) => (id === "meritocracy0" ? "" : id.slice(list.kind.length));

const BallotMeritocracyPage = () => {
    // The cheat's switch, as its own row on top of each tab (like Shops' on each world). The cheat isn't an automation,
    // so its entry is the page's: what the cheat states say, read with the page.
    const main = van.state(null);
    const switchNodes = TABS.map(() => div());
    const activeId = van.state(TABS[0].id);
    const picturesOf = tabPictures(activeId);
    const texts = new Map(); // id -> the bonus's text, as the last read has it
    const lists = TABS.map(({ id: kind }) => {
        const node = div();
        return {
            kind,
            node,
            reconcile: createStaticRowReconciler(node),
            pictures: picturesOf(kind, { kind }),
            ids: van.state([]),
            active: van.state(null),
        };
    });

    const tab = useAutomationTab({
        label: "Ballot & Meritocracy",
        cheats: [],
        read: async (_, cheatConfig) => {
            const [status, states] = await Promise.all([readComputed("votebonus", "status"), fetchCheatStates()]);
            showAutomation(main, {
                cheat: CHEAT,
                label: "Ballot & Meritocracy",
                on: Boolean(states?.data?.wide?.votebonus),
                startup: true,
            });
            if (!switchNodes[0].firstChild)
                for (const node of switchNodes)
                    node.append(
                        AutomationRow({
                            entry: main,
                            // Queued, so it reads after every save asked for before it (a bonus save already calls
                            // tab.afterSave in turn).
                            onSwitched: () => inTurn(tab.afterSave, tab.waiting.onLate),
                            column: COLUMNS.on,
                            what: "bonuses",
                        })
                    );
            await Promise.all(
                lists.map((list) => list.pictures.load(status[list.kind].bonuses.map(({ id }) => pictureOf(list, id))))
            );
            for (const list of lists) list.ids.val = status[list.kind].bonuses.map(({ id }) => id);
            picks.sync(cheatConfig.wide.votebonus);
            for (const list of lists) {
                const { active, bonuses } = status[list.kind];
                // The Ballot's week is unknown (null) before its menu loads.
                list.active.val = active === null ? null : `${list.kind}${active}`;
                // Keyed by id: a bonus's amount follows the multipliers, which the switches change.
                list.reconcile(bonuses.map(({ id }) => id).join("|"), () =>
                    bonuses.map(({ id }) => {
                        const text = van.state("");
                        texts.set(id, text);
                        return PickRow({
                            picks,
                            id,
                            picture: pictureOf(list, id) && list.pictures.of(pictureOf(list, id)),
                            name: () => text.val,
                            label: bonuses.find((bonus) => bonus.id === id).text,
                            verb: "Give",
                            stopAtTitle: null,
                            detail: () => (list.active.val === id ? "This week" : ""),
                        });
                    })
                );
                for (const { id, text } of bonuses) texts.get(id).val = text;
            }
        },
    });
    // Switching a bonus on switches the cheat on too (now and at start), in the same save; after every save the page
    // reads the game again.
    const picks = createAutomationPicks("votebonus", {
        path: ["wide", "votebonus"],
        cheat: CHEAT,
        entry: main,
        afterSave: tab.afterSave,
        item: "a bonus",
        // Nothing picked yet ({ id: "all", on: true }): every bonus the last read listed is on.
        fromConfig: (held) =>
            held.some(({ id, on }) => id === "all" && on)
                ? lists.flatMap(({ ids }) => ids.val).map((id) => ({ id, on: true }))
                : held,
    });

    const tabs = lists.map((list, i) => ({
        id: list.kind,
        label: TABS[i].label,
        columns: COLUMNS,
        bulk: usePicksBulk({
            targets: () => [[picks, list.ids.val]],
            // With every bonus on it still has work while the cheat is off now or at start: switching it on.
            done: (on, total) => on === total && Boolean(main.val?.on) && tab.atStart(CHEAT),
            words: ["bonus", "bonuses"],
            waiting: tab.waiting,
            loading: () => tab.loading.val,
        }),
        body: [AccountSection({ title: "Settings", body: switchNodes[i] }), COLUMNS.head("Bonus"), list.node],
    }));
    const busy = () => tab.loading.val || tabs.some(({ bulk }) => bulk.busy());
    // A failed Enable all or Disable all, on either tab.
    const said = {
        get val() {
            return tabs.map(({ bulk }) => bulk.said.val).find(Boolean) ?? null;
        },
    };

    tab.load();

    return AutomationPage({
        title: "Ballot & Meritocracy",
        page: "account.votebonus",
        description: DESCRIPTION,
        tabs,
        activeId,
        state: { loading: tab.loading, error: tab.error },
        load: tab.load,
        busy,
        notices: Said({ said: tab.waiting.over(said), className: "said--line" }),
        what: "the bonuses",
        name: "Ballot & Meritocracy",
    });
};

// Its lines, for the menu's search.
const lines = async () => {
    const status = await readComputed("votebonus", "status");
    return TABS.flatMap(({ id }) => status[id].bonuses.map(({ text }) => [text]));
};

export default definePage({
    id: "account.votebonus",
    world: "account",
    system: "Ballot & Meritocracy",
    description: DESCRIPTION,
    keywords: ["Ballot", "Meritocracy", "Vote", "Bonus Ballot", "Guild GP", "Shiny", "wide votebonus"],
    tabs: TABS,
    lines,
    component: BallotMeritocracyPage,
});
