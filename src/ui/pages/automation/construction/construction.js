/**
 * Automation › Construction, its two automations as tabs.
 *
 * Buildings: which buildings the construction automation builds, in the construction menu's rows. Empty slots take a
 * saved-for building first, then the rest, the one closest to done first; a finished build is completed at once and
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
import { plainReason } from "../../../components/inPlace.js";
import {
    cleanName,
    getOrCreateState,
    joinClasses,
    useWriteStatus,
} from "../../../components/views/account/accountShared.js";
import {
    AutomationStats,
    createAutomationPicks,
    createAutomationSetting,
    inTurn,
    useAutomationTab,
    usePicksBulk,
} from "../../../components/views/account/automation.js";
import {
    AutomationPress,
    GroupPart,
    SettingPick,
    costText,
    factThing,
    pickThings,
    useAutomationPress,
} from "../../../components/views/account/automationPress.js";
import { ActionButton } from "../../../components/views/account/components/ActionButton.js";
import { ignoreHeldKey } from "../../../components/views/account/autoSave.js";

const { div, p, span } = van.tags;

const PAGE_ID = "automation.construction";

const CHEAT = "automation construction";
// The construction menu's three rows of nine.
const SECTIONS = ["Buildings", "Towers", "Shrines"];
const WORDS = ["building", "buildings"];

// Where a building is in its build, "" for one that isn't started.
const buildLine = ({ unlocked, maxed, awaiting, slot, percent, hoursLeft }) => {
    if (!unlocked || maxed) return "";
    if (awaiting) return "Built, waiting for salt";
    if (slot >= 0) {
        const left = hoursLeft === null ? "" : `, ${formatTimeLeft(hoursLeft)} left`;
        return `In slot ${slot + 1}, ${Math.floor(percent)}%${left}`;
    }
    return percent > 0 ? `Not in a slot, ${Math.floor(percent)}%` : "";
};

// The queue, beside the title: [amount, words] pairs for AutomationStats.
const queueStats = ({ building, slots, jelly, rate }) => [
    [`${building} of ${slots}`, "slots building"],
    ...(jelly ? [["Slot 8", "kept for the jelly"]] : []),
    [formatNumber(rate), "build/hr"],
];

const useBuildings = (page) => {
    const seen = van.state(false); // a read has worked: before it there is nothing to show
    const queue = van.state(null);
    const buildings = new Map(); // id -> state of the game's row
    const grids = SECTIONS.map((title) => page.group(title, { nine: true }));
    const things = () => grids.flatMap((grid) => grid.things());
    const body = div(
        ...SECTIONS.map((title, n) => GroupPart({ title, hidden: () => !grids[n].ids.val.length }, grids[n].node))
    );

    const buildingThing = ({ id, name }) => {
        const state = buildings.get(String(id));
        return made.upgrade({
            id: String(id),
            name: cleanName(name),
            picture: `building:${id}`,
            state,
            price: (cost, { currency }) => `${costText(cost)} ${cleanName(currency)}`,
            locked: ({ previous }) => `Build ${cleanName(previous)} first`,
            more: [() => buildLine(state.val)],
        });
    };

    const tab = useAutomationTab({
        label: "Construction automation",
        cheats: [CHEAT],
        shownIn: [body],
        read: async (automation) => {
            const data = await readComputed("automation", "construction");
            await page.ready(data.buildings.map(({ id }) => `building:${id}`));
            picks.sync(automation.construction);
            setIfChanged(queue, data);
            for (const building of data.buildings)
                setIfChanged(getOrCreateState(buildings, String(building.id), null), building);
            grids.forEach((grid, n) => grid.show(data.buildings.slice(9 * n, 9 * n + 9).map(buildingThing)));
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
    const made = pickThings({ picks, tab, verb: "Build it", save: true });

    const bulk = usePicksBulk({
        targets: () => [[made.picks, things().map(({ id }) => id)]],
        // With every building on it still has work while Construction is off now or at start: switching it on.
        done: (on, total) => on === total && Boolean(automation.val?.on) && tab.atStart(CHEAT),
        words: WORDS,
        waiting: tab.waiting,
        loading: () => tab.loading.val,
    });

    tab.load();

    return {
        id: "buildings",
        label: "Buildings",
        description: "Builds switched-on buildings in free slots, then completes and pays them.",
        stats: () => (queue.val ? queueStats(queue.val) : []),
        view: { id: "buildings", tab, bulk, word: (n) => WORDS[n === 1 ? 0 : 1], things, resave: picks.resave },
        seen,
        busy: bulk.busy,
        clear: made.clear,
        errorTitle: "Couldn't read the buildings",
        body,
    };
};

const COGS_CHEAT = "automation cogs";
// The rates the board can be arranged for, as the cogs command and the setting name them.
const RATES = [
    { value: "build", label: "Build rate", short: "Build", picture: "cog:1A1" },
    { value: "flaggy", label: "Flaggy rate", short: "Flaggy", picture: "cog:FLflag" },
    { value: "exp", label: "Construction EXP", short: "EXP", picture: "class:49" },
];
// A request that failed on the way, not in the game: its own words say nothing to a player.
const NO_ANSWER = /^(Couldn't save\.|Internal server error|HTTP Error|Failed to fetch|NetworkError)/;

const useCogs = (page) => {
    const board = van.state(null); // the last read: { rates, unlocked, undo, ... }
    const result = van.state(null); // { kind, text }: the arrangement or undo running, then how it went
    const once = useWriteStatus(); // one arrangement or undo at a time
    const grid = page.group("rates");
    const body = div();

    const tab = useAutomationTab({
        label: "Cogs automation",
        cheats: [COGS_CHEAT],
        shownIn: [body],
        always: true,
        read: async (automation) => {
            const data = await readComputed("automation", "cogs");
            await page.ready(RATES.map(({ picture }) => picture));
            rate.sync(automation.cogsRate);
            setIfChanged(board, data);
            if (data.on) result.val = null; // the automation moves the cogs from here
            grid.show(RATES.map(rateThing));
        },
    });
    const [automation] = tab.entries;
    const rate = createAutomationSetting("cogsRate", { afterSave: tab.afterSave });
    const rateNow = () => (RATES.find(({ value }) => value === rate.get().value.val) ?? RATES[0]).value;

    const off = () => automation.val?.on === false;
    const canUndo = () => off() && Boolean(board.val?.undo);
    // Why there is nothing to arrange. While the automation runs, its switch's line says it.
    const why = () => {
        if (!board.val || !off()) return "";
        if (board.val.unlocked === null) return "Waiting for a character to be in game";
        return board.val.unlocked ? "" : "Cogs aren't unlocked yet. Build the 3D Printer first";
    };
    body.append(
        div({ class: "auto-why", role: "status", hidden: () => !why() }, () => span(why())),
        div({ hidden: () => !board.val?.rates || !board.val.unlocked }, grid.node)
    );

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

    // In short, so the three stand on one line: their pictures beside it have the whole names.
    const options = RATES.map(({ value, short }) => ({ value, label: short }));
    const pickRate = SettingPick({ setting: rate, word: "Arrange for", thing: "Cogs", options });

    /** Undo, and what the newest arrangement came to: under a pressed rate's button (`first`), and with none pressed. */
    const LastArranged = (first = null) => {
        const undo = ActionButton({
            label: "Undo",
            status: once.status,
            buttonProps: { hidden: () => !canUndo(), onkeydown: ignoreHeldKey },
            onClick: async () => {
                const byKeyboard = document.activeElement === undo;
                await move("undo", "Putting the cogs back…");
                // Undo goes with its focus: the button beside it (or the picked rate) takes it, once VanJS has shown it
                // free again.
                const next = () => first ?? pickRate.querySelector('[aria-checked="true"]');
                if (byKeyboard && !canUndo()) setTimeout(() => next()?.focus({ preventScroll: true }));
            },
        });
        return div(
            { class: "auto-act", hidden: () => !off() || !(first || result.val || canUndo()) },
            div({ class: "auto-act__buttons" }, first, undo),
            p(
                {
                    class: () => joinClasses("auto-act__says", result.val?.kind === "failed" && "is-failed"),
                    role: "status",
                },
                () => span(result.val?.text ?? (canUndo() ? "Undo puts every cog back where it was." : ""))
            )
        );
    };
    const rateThing = ({ value, label, picture }) => {
        const amount = () => board.val?.rates?.[value] ?? "0";
        return factThing({
            id: value,
            name: label,
            picture,
            bare: () => !automation.val?.on || rateNow() !== value,
            note: () => span(`${amount()}/hr`),
            facts: [
                () => `${amount()} an hour now`,
                () =>
                    off()
                        ? ""
                        : rateNow() === value
                          ? "The board is kept at its best for it"
                          : "Switch Cogs off to arrange for it once",
            ],
            lines: () => [
                LastArranged(
                    ActionButton({
                        label: "Arrange once",
                        status: once.status,
                        buttonProps: { "aria-label": `Arrange once for ${label}`, onkeydown: ignoreHeldKey },
                        onClick: () => move(value, "Arranging…"),
                    })
                ),
            ],
        });
    };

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
        view: {
            id: "cogs",
            tab,
            title: "Cog board",
            things: grid.things,
            where: () => RATES.find(({ value }) => value === rateNow()).label,
            settings: [pickRate, LastArranged()],
            resave: rate.resave,
        },
        seen: van.derive(() => board.val !== null),
        busy: () => once.status.val === "loading",
        clear: () => {},
        errorTitle: "Couldn't read the cogs",
        body,
    };
};

/** The page: a tab per automation. Both stay mounted; the title's line, its stats and the right side follow the open tab. */
const ConstructionAutomation = () => {
    const page = useAutomationPress();
    const tabs = [useBuildings(page), useCogs(page)];
    const activeId = van.state(tabs[0].id);
    const open = () => tabs.find(({ id }) => id === activeId.val) ?? tabs[0];
    // The page's own error only when neither part could be read; one part's is said on its tab.
    const errorOf = ({ view }) => view.tab.error.val;
    const error = () => (tabs.every(errorOf) ? errorOf(tabs[0]) : null);
    const partError = (part) => () =>
        errorOf(part) && !error()
            ? EmptyState({ failed: true, title: part.errorTitle, subtitle: errorOf(part) })
            : div({ hidden: true });
    return AutomationPress({
        page,
        title: "Construction",
        id: PAGE_ID,
        description: () => open().description,
        total: AutomationStats(() => open().stats()),
        what: "construction",
        name: "Building or rate",
        views: tabs.map(({ view }) => view),
        tabs: tabs.map((part) => ({
            id: part.id,
            label: part.label,
            body: [partError(part), div({ hidden: () => !part.seen.val }, part.body)],
        })),
        activeId,
        state: {
            loading: {
                get val() {
                    return tabs.some(({ view }) => view.tab.loading.val);
                },
            },
            error: {
                get val() {
                    return error();
                },
            },
        },
        load: () => tabs.forEach(({ view }) => view.tab.load()),
        busy: () => tabs.some(({ busy }) => busy()),
        clear: () => tabs.forEach(({ clear }) => clear()),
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
