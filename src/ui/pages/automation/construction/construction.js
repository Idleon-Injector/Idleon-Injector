/**
 * Automation › Construction, its two automations as tabs.
 *
 * Buildings: which buildings the construction automation builds. Empty slots take a saved-for building first, then the rest, the one closest to done first; a finished build is completed at once and
 * paid as soon as its salt is there. Buildings queued by hand are completed and paid, never removed.
 *
 * Reads readComputed("automation", "construction") (the queue and every building's row) and saves
 * cheatConfig.automation.construction, one { id, on, stopAt, save } per building.
 *
 * Cogs: the cog board kept arranged for one rate (cheatConfig.automation.cogsRate), or arranged once for a rate with
 * the "cogs" command, whose answer says the old and new rate. Reads readComputed("automation", "cogs"), where `undo`
 * says whether "cogs undo" works now: the page never remembers that itself.
 */

import van from "../../../vendor/van-1.6.0.js";
import { definePage, whenLeft } from "../../../menu/menuModel.js";
import { executeCheatAction, readComputed } from "../../../services/api.js";
import { formatNumber, formatTimeLeft } from "../../../utils/numberFormat.js";
import { setIfChanged } from "../../../utils/index.js";
import { EmptyState } from "../../../components/EmptyState.js";
import { Said, plainReason } from "../../../components/inPlace.js";
import {
    cleanName,
    createStaticRowReconciler,
    getOrCreateState,
    toNodes,
    useWriteStatus,
} from "../../../components/views/account/accountShared.js";
import {
    AutomationPage,
    AutomationStats,
    PickRow,
    PickSettingRow,
    ValuesRow,
    automationColumns,
    createAutomationPicks,
    createAutomationSetting,
    fileBehindNotice,
    inTurn,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import { AccountRow } from "../../../components/views/account/components/AccountRow.js";
import { ValueTableHead } from "../../../components/views/account/EditableFieldsRow.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { AccountSection } from "../../../components/views/account/components/AccountSection.js";

const { div, span } = van.tags;

const PAGE_ID = "automation.construction";

// Like the game's own panels, small amounts show whole: a cost rounded up.
const costText = (value) => formatNumber(value < 1000 ? Math.ceil(value) : value);

const CHEAT = "automation construction";
// The construction menu's three rows of nine.
const SECTIONS = ["Buildings", "Towers", "Shrines"];
const COLUMNS = automationColumns({ values: ["Level", "Next level"], save: true, stopAt: "Stop at level" });

// What the next level is paid with and where the building is in its build.
const buildLine = (building) => {
    if (!building.unlocked) return `Build ${cleanName(building.previous)} first`;
    if (building.maxed) return "";
    const parts = [`Paid with ${cleanName(building.currency)}`];
    if (building.awaiting) parts.push("built, waiting for salt");
    else if (building.slot >= 0) {
        parts.push(`in slot ${building.slot + 1}`, `${Math.floor(building.percent)}%`);
        if (building.hoursLeft !== null) parts.push(`${formatTimeLeft(building.hoursLeft)} left`);
    } else if (building.percent > 0) parts.push(`not in a slot, ${Math.floor(building.percent)}%`);
    return parts.join(" · ");
};

// The queue, beside the title: [amount, words] pairs for AutomationStats.
const queueStats = ({ building, slots, jelly, rate }) => [
    [`${building} of ${slots}`, "slots building"],
    ...(jelly ? [["Slot 8", "kept for the jelly"]] : []),
    [formatNumber(rate), "build/hr"],
];

const useBuildings = () => {
    const seen = van.state(false); // a read has worked: before it there is nothing to show
    const ids = van.state([]);
    const queue = van.state(null);
    const buildings = new Map(); // id -> state of the game's row
    const listNode = div();
    const reconcileSections = createStaticRowReconciler(listNode);

    const BuildingRow = (id, name) => {
        const building = getOrCreateState(buildings, id, null);
        return PickRow({
            picks,
            id,
            name,
            save: true,
            stopAtTitle: "Stop at level",
            values: [
                {
                    name: "Level",
                    text: () => building.val?.level ?? "",
                    cap: () => building.val?.max ?? null,
                },
                {
                    name: "Next level",
                    quiet: true,
                    text: () => {
                        if (!building.val) return "";
                        if (!building.val.unlocked) return "Locked";
                        return building.val.maxed ? "Max" : costText(building.val.cost);
                    },
                },
            ],
            // The panel's bonus line (none before the first level) leads; the build's goes under the name.
            bonus: () => building.val?.bonus ?? "",
            detail: [
                span({ hidden: () => !building.val || !buildLine(building.val) }, () =>
                    building.val ? buildLine(building.val) : ""
                ),
            ],
        });
    };

    const tab = useAutomationTab({
        label: "Construction automation",
        cheats: [CHEAT],
        switchColumn: COLUMNS.on,
        read: async (automation) => {
            const data = await readComputed("automation", "construction");
            picks.sync(automation.construction);
            setIfChanged(queue, data);
            for (const building of data.buildings)
                setIfChanged(getOrCreateState(buildings, String(building.id), null), building);
            reconcileSections(data.buildings.map(({ id, name }) => `${id}:${name}`).join("|"), () =>
                SECTIONS.map((title, n) =>
                    AccountSection({
                        title,
                        body: data.buildings
                            .slice(9 * n, 9 * n + 9)
                            .map(({ id, name }) => BuildingRow(String(id), cleanName(name))),
                    })
                )
            );
            setIfChanged(
                ids,
                data.buildings.map(({ id }) => String(id))
            );
            seen.val = true;
        },
    });
    const [automation] = tab.entries;
    // Switching a building on switches Construction on too (now and at start), in the same save; after every save the
    // tab reads the game again, so the queue and build lines follow.
    const picks = createAutomationPicks("construction", {
        cheat: CHEAT,
        entry: automation,
        afterSave: tab.afterSave,
        item: "a building",
    });

    const bulk = usePicksBulk({
        targets: () => [[picks, ids.val]],
        // With every building on it still has work while Construction is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: ["building", "buildings"],
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });
    const busy = () => tab.loading.val || bulk.busy();

    tab.load();

    return {
        id: "buildings",
        label: "Buildings",
        description: "Builds switched-on buildings in free slots, then completes and pays them.",
        stats: () => (queue.val ? queueStats(queue.val) : []),
        columns: COLUMNS,
        bulk,
        tab,
        seen,
        busy,
        said: bulk.said,
        errorTitle: "Couldn't read the buildings",
        body: [AccountSection({ title: "Settings", body: tab.switches }), COLUMNS.head("Building"), listNode],
    };
};

const COGS_CHEAT = "automation cogs";
// The rates the board can be arranged for, as the cogs command and the setting name them.
const RATES = [
    { value: "build", label: "Build rate" },
    { value: "flaggy", label: "Flaggy rate" },
    { value: "exp", label: "Construction EXP" },
];
// The rates' list: what each pays now, then its button. The switch sits in the button's column.
const RATE_COLUMNS = {
    ...automationColumns({ values: ["Per hour"], stopAt: null }),
    widths: "6.5rem 8rem",
    action: true,
    head: (name) => ValueTableHead({ name, columns: [{ label: "Per hour", column: "number" }] }),
};
// A request that failed on the way, not in the game: its own words say nothing to a player.
const NO_ANSWER = /^(Couldn't save\.|Internal server error|HTTP Error|Failed to fetch|NetworkError)/;

const useCogs = () => {
    const board = van.state(null); // the last read: { rates, unlocked, undo, ... }
    const result = van.state(null); // { kind, text }: the arrangement or undo running, then how it went
    const once = useWriteStatus(); // one arrangement or undo at a time

    const tab = useAutomationTab({
        label: "Cogs automation",
        cheats: [COGS_CHEAT],
        switchColumn: RATE_COLUMNS.on,
        always: true,
        read: async (automation) => {
            const data = await readComputed("automation", "cogs");
            rate.sync(automation.cogsRate);
            setIfChanged(board, data);
            if (data.on) result.val = null; // the automation moves the cogs from here
        },
    });
    const [automation] = tab.entries;
    const rate = createAutomationSetting("cogsRate", { afterSave: tab.afterSave });

    const off = () => automation.val?.on === false;
    const canUndo = () => off() && Boolean(board.val?.undo);
    // Why there is nothing to arrange. While the automation runs, its switch's line says it.
    const why = () => {
        if (!board.val || !off()) return "";
        if (board.val.unlocked === null) return "Waiting for a character to be in game";
        return board.val.unlocked ? "" : "Cogs aren't unlocked yet. Build the 3D Printer first";
    };

    // The command and the read after it are one step, so the rates and Undo shown are those it left, also when it failed.
    const move = (command, doing) => {
        result.val = { kind: "waiting", text: doing };
        return once.run(
            () =>
                inTurn(async () => {
                    try {
                        return (await executeCheatAction(`cogs ${command}`)).message;
                    } finally {
                        await tab.afterSave();
                    }
                }, tab.waiting.onLate),
            {
                onSuccess: (text) => (result.val = { kind: "done", text }),
                onError: (error) => {
                    const reason = plainReason(error.message);
                    const text = NO_ANSWER.test(reason) ? "The game didn't answer. Try again." : reason;
                    result.val = { kind: "failed", text };
                },
            }
        );
    };

    const arrangeButtons = RATES.map(({ value, label }) =>
        ActionButton({
            label: "Arrange once",
            status: once.status,
            className: () => (off() ? "" : "is-away"),
            buttonProps: { "aria-label": `Arrange once for ${label}` },
            onClick: () => move(value, "Arranging…"),
        })
    );
    const undoButton = ActionButton({
        label: "Undo",
        status: once.status,
        className: () => (canUndo() ? "" : "is-away"),
        onClick: async () => {
            const byKeyboard = document.activeElement === undoButton;
            await move("undo", "Putting the cogs back…");
            // Undo goes with its focus: the first rate takes it, once VanJS has shown the buttons free again.
            if (byKeyboard && !canUndo()) setTimeout(() => arrangeButtons[0].focus({ preventScroll: true }));
        },
    });

    // The newest result and Undo, last in the list, so it never moves a rate.
    const lastArranged = div(
        { hidden: () => !off() || !(result.val || canUndo()) },
        ValuesRow({
            name: "Last arrangement",
            detail: [
                span({ role: "status", hidden: () => result.val?.kind === "failed" }, () =>
                    result.val ? result.val.text : "Undo puts every cog back where it was."
                ),
                Said({ said: result, kinds: ["failed"] }),
            ],
            values: [],
            action: undoButton,
        })
    );

    // Left, an old result is no news; Undo stays for as long as it works.
    whenLeft(PAGE_ID, () => {
        if (once.status.val !== "loading") result.val = null;
    });

    tab.load();

    return {
        id: "cogs",
        label: "Cogs",
        description: "Keeps your cogs and characters on the best spots for one rate.",
        stats: () => [],
        columns: RATE_COLUMNS,
        tab,
        seen: van.derive(() => board.val !== null),
        busy: () => tab.loading.val || once.status.val === "loading",
        said: fileBehindNotice("Press the picked rate to save it again."),
        errorTitle: "Couldn't read the cogs",
        body: [
            AccountSection({
                title: "Settings",
                body: [tab.switches, PickSettingRow({ setting: rate, name: "Arrange for", options: RATES })],
            }),
            div(
                { hidden: () => !why() },
                AccountRow({ info: span({ class: "automation-row__status", role: "status" }, why) })
            ),
            div(
                { hidden: () => !board.val?.rates || !board.val.unlocked },
                RATE_COLUMNS.head("Rate"),
                ...RATES.map(({ value, label }, i) =>
                    ValuesRow({
                        name: label,
                        values: [{ name: "Per hour", text: () => board.val?.rates?.[value] ?? "0" }],
                        action: arrangeButtons[i],
                    })
                ),
                lastArranged
            ),
        ],
    };
};

/** The page: a tab per automation. Both stay mounted; the title's line, its stats and what failed follow the open tab. */
const ConstructionAutomation = () => {
    const tabs = [useBuildings(), useCogs()];
    const activeId = van.state(tabs[0].id);
    const open = () => tabs.find(({ id }) => id === activeId.val) ?? tabs[0];
    // The page's own error only when neither part could be read; one part's is said on its tab.
    const error = () => (tabs.every(({ tab }) => tab.error.val) ? tabs[0].tab.error.val : null);
    const partError =
        ({ tab, errorTitle }) =>
        () =>
            tab.error.val && !error()
                ? EmptyState({ failed: true, title: errorTitle, subtitle: tab.error.val })
                : div({ hidden: true });
    return AutomationPage({
        title: "Construction",
        page: PAGE_ID,
        description: () => open().description,
        total: AutomationStats(() => open().stats()),
        tabs: tabs.map((part) => ({
            ...part,
            body: [partError(part), div({ hidden: () => !part.seen.val }, ...toNodes(part.body))],
        })),
        activeId,
        state: { loading: () => tabs.some(({ tab }) => tab.loading.val), error },
        load: () => tabs.forEach(({ tab }) => tab.load()),
        busy: () => tabs.some(({ busy }) => busy()),
        notices: div(
            ...tabs.map(({ id, tab, said }) =>
                div(
                    { hidden: () => activeId.val !== id },
                    Said({ said: tab.waiting.over(said), className: "said--line" })
                )
            )
        ),
        what: "construction",
    });
};

export default definePage({
    id: "automation.construction", // PAGE_ID written out: scripts/pr-summary.mjs reads it here
    world: "automation",
    system: "Construction",
    description:
        "Buildings built, completed and paid with salt, each up to its stop-at, and the cog board kept at its best.",
    keywords: ["Construction", "Automation", "Auto build", "Salt", "Stop at", "Save for it", "Priority"],
    tabs: [
        { id: "buildings", label: "Buildings", keywords: ["Towers", "Shrines"] },
        {
            id: "cogs",
            label: "Cogs",
            keywords: ["Cog board", "Arrange cogs", "Build rate", "Flaggy rate", "Construction EXP"],
        },
    ],
    component: ConstructionAutomation,
});
