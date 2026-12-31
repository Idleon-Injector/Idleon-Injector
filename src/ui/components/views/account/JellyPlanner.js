import van from "../../../vendor/van-1.6.0.js";
import { readComputed } from "../../../services/api.js";
import { formatNumber } from "../../../utils/numberFormat.js";
import { useWriteStatus, writeVerified } from "./accountShared.js";
import { ActionButton } from "./components/ActionButton.js";
import { AccountSection } from "./components/AccountSection.js";
import {
    FEVERS,
    SLOTS,
    bestGroups,
    bestLayout,
    betterDishes,
    cellsOf,
    layoutOf,
    openSlots,
    outcome,
    planOperations,
    winChance,
} from "./jellyPlan.js";

const { div, li, ol, p, span, strong, ul } = van.tags;

export const CELL_NAMES = [
    "Amoeba",
    "Plasmid",
    "Ribosome",
    "Organelle",
    "Immunoid",
    "Virus",
    "Mitochondria",
    "Gigacyst",
];
const CELL_LETTERS = ["A", "P", "R", "O", "I", "V", "M", "G"];
const DAMAGE_FEVERS = [1, 4, 5];

const percent = (share) => {
    const value = Math.round(share * 100);
    return value >= 99 ? "over 98%" : value <= 1 ? "under 2%" : `${value}%`;
};
const times = (ratio) => `${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(2)}x its HP`;
const operations = (n) => `${n} ${n === 1 ? "operation" : "operations"}`;
const breathe = () => new Promise((done) => setTimeout(done, 0));

/** Works the whole plan out from the game's state: the layout first, then the operations that use it. */
export async function workOut(state, { onProgress = null, steps } = {}) {
    const { level = 0, each = 0 } = state.upgrades.find(({ id }) => id === 16) ?? {};
    const feverCount = level * each;
    const fevers = DAMAGE_FEVERS.filter((id) => id < feverCount).map((id) => FEVERS[id]);
    const own = cellsOf(state);
    const strongest = (cells) =>
        (fevers.length ? fevers : [undefined])
            .map((fever) => ({ fever, ...outcome(state, cells, { fever }) }))
            .reduce((top, one) => (one.damage > top.damage ? one : top));
    const { fever } = strongest(own);
    const groups = state.groupsLeft > 0 ? bestGroups(state, own, state.groupsLeft, { fever }) : [];
    const { cells } = await bestLayout(
        state,
        { fever, slots: openSlots(state, groups) },
        { pause: breathe, onProgress: (share) => onProgress?.(share / 3), ...(steps ? { steps } : {}) }
    );
    const before = strongest(own).damage;
    const after = strongest(cells).damage;
    // The search starts from the player's layout, so a tie is the same dish or one as good.
    const better = after > before * 1.001;
    const used = better ? cells : own;
    const dishes = await betterDishes(state, used, groups, {
        fever,
        pause: breathe,
        onProgress: (share) => onProgress?.(1 / 3 + (share * 2) / 3),
        ...(steps ? { steps: Math.round(steps / 4) } : {}),
    });
    return {
        state,
        groups,
        better,
        gain: before > 0 ? after / before : null,
        cells: used,
        plan: await planOperations(state, used, { pause: breathe, dishes }),
    };
}

const Dish = ({ state, cells, groups, revive = [] }) => {
    const at = new Map(cells.flatMap((cell) => cell.slots.map((slot) => [slot, cell])));
    const fresh = openSlots(state, groups);
    return div(
        { class: "jelly-dish", role: "img", "aria-label": "Where each cell goes in the dish" },
        Array.from({ length: SLOTS }, (_, slot) => {
            const cell = at.get(slot);
            // A cell's own slots join: a border stands only where the next slot is another cell's.
            const joins = (next) => at.get(next) === cell;
            const edges = cell
                ? [
                      slot >= 18 && joins(slot - 18) && "joins-up",
                      joins(slot + 18) && "joins-down",
                      slot % 18 > 0 && joins(slot - 1) && "joins-left",
                      slot % 18 < 17 && joins(slot + 1) && "joins-right",
                  ]
                : [fresh[slot] ? "is-open" : "is-shut"];
            const classes = ["jelly-slot", cell && `jelly-slot--${cell.type}`, ...edges];
            if (fresh[slot] && !state.slots[slot]) classes.push("is-new");
            if (revive.includes(slot)) classes.push("is-revive");
            return div(
                { class: classes.filter(Boolean).join(" ") },
                cell?.core === slot ? CELL_LETTERS[cell.type] : ""
            );
        })
    );
};

const Legend = (cells) =>
    ul(
        { class: "jelly-legend" },
        CELL_NAMES.map((name, type) => ({ name, type, count: cells.filter((cell) => cell.type === type).length }))
            .filter(({ count }) => count)
            .map(({ name, type, count }) =>
                li(span({ class: `jelly-slot jelly-slot--${type}` }, CELL_LETTERS[type]), `${count} ${name}`)
            )
    );

const buyLine = ({ name, from, to, cost }) => li(`${name} ${from} to ${to}`, span(` ${formatNumber(cost)} Bloodcells`));

// Operations in a row that need nothing new read as one step.
const grouped = (steps) =>
    steps.reduce((rows, step, i) => {
        const last = rows[rows.length - 1];
        const same =
            last && !step.buy.length && !step.dish && !step.wins && step.fever === last.fever && step.day === last.day;
        if (same) last.until = i + 1;
        else rows.push({ ...step, from: i + 1, until: i + 1 });
        return rows;
    }, []);

const Step = (state, step) => {
    const ratio = step.damage / state.hp;
    const day = step.day ? ` (in ${step.day} ${step.day === 1 ? "day" : "days"})` : "";
    const number = step.from === step.until ? `Operation ${step.from}` : `Operations ${step.from} to ${step.until}`;
    return li(
        { class: "jelly-step" },
        strong(`${number}${day}: ${step.wins ? "beat it" : step.fever === 3 ? "train the cells" : "earn Bloodcells"}`),
        step.buy.length ? div("Buy first:", ul(step.buy.map(buyLine))) : null,
        step.dish
            ? div(
                  step.dish.groups.length ? "Unlock the slots with a bright edge, then lay out:" : "Then lay out:",
                  Dish({ state, ...step.dish, revive: step.revive })
              )
            : null,
        div(`Fever: ${FEVERS[step.fever]?.name ?? "none yet"}`),
        div(
            step.wins
                ? `About ${times(ratio)}, ${percent(winChance(ratio))} to win`
                : `About ${times(ratio)}, ${formatNumber(step.blood)} Bloodcells`
        )
    );
};

const summary = ({ state, plan }) => {
    const last = plan.steps[plan.steps.length - 1];
    const name = state.name.replace(/_/g, " ");
    if (!plan.wins)
        return `${name} is out of reach for now: after ${operations(plan.steps.length - 1)} of earning you'd do ${times(plan.ratio)}.`;
    const when = last.day ? `, in ${last.day} ${last.day === 1 ? "day" : "days"}` : ", today";
    return `${name} falls in ${operations(plan.steps.length)}${when}.`;
};

/** World 7 > Jelly Operator's Planner tab: the layout with the most damage, and the fewest operations to win. */
export const JellyPlanner = () => {
    const result = van.state(null);
    const progress = van.state(null);
    const placed = van.state(false);
    const working = useWriteStatus();
    const placing = useWriteStatus();
    const failure = van.state("");

    const work = () =>
        working.run(
            async () => {
                failure.val = "";
                progress.val = 0;
                try {
                    const state = await readComputed("jelly", "state");
                    if (!state.cellsOwned) throw new Error("Unlock the Amoeba cell first.");
                    if (state.boss >= state.bosses) throw new Error("Every obstruction is beaten.");
                    result.val = await workOut(state, { onProgress: (share) => (progress.val = share) });
                    placed.val = false;
                } finally {
                    progress.val = null;
                }
            },
            { onError: (error) => (failure.val = error.message) }
        );

    const place = () =>
        placing.run(
            async () => {
                failure.val = "";
                const found = result.val;
                const { state, cells } = found;
                // The dish may have changed since the plan: it is checked against the game as it is now.
                const now = await readComputed("jelly", "state");
                if (now.running) throw new Error("An operation is on. Place it when it ends.");
                if (String(now.layout) !== String(state.layout) || now.virusLimit < state.virusLimit)
                    throw new Error("The dish changed since this plan. Work it out again.");
                if (cells.some((cell) => cell.slots.some((slot) => !now.slots[slot])))
                    throw new Error("Unlock the marked slots in the game first, then work it out again.");
                await writeVerified("Research[14]", layoutOf(cells));
                if (result.val === found) placed.val = true;
            },
            { onError: (error) => (failure.val = error.message) }
        );

    const Result = () => {
        const found = result.val;
        if (!found) return div();
        const { state, cells, groups, better, gain, plan } = found;
        const soon = plan.now.ratio;
        return div(
            { class: "jelly-plan" },
            p({ class: "jelly-plan__summary" }, summary(found)),
            !(plan.wins && plan.steps.length === 1) && winChance(soon) > 0.05
                ? p(
                      `Or go now: with all your Bloodcells on damage you'd do about ${times(soon)}, ${percent(winChance(soon))} to win.`
                  )
                : null,
            AccountSection({
                title: "Operations",
                body: [
                    ol(
                        { class: "jelly-steps" },
                        grouped(plan.steps)
                            .slice(0, 12)
                            .map((step) => Step(state, step))
                    ),
                    p(
                        "Press Steroid right at the start. Once time is out, use Revival Shots on the ringed cores as they die. Work it out again after each operation or when a purchase unlocks a new kind of cell."
                    ),
                ],
            }),
            AccountSection({
                title: "Layout",
                note: better
                    ? gain
                        ? `${gain.toFixed(2)}x the damage of yours`
                        : "Your dish is empty"
                    : "Yours: the search found none with more damage",
                body: [
                    groups.length ? p("Unlock the slots with a bright edge first.") : null,
                    Dish({ state, cells, groups, revive: plan.steps[0].dish ? [] : plan.steps[0].revive }),
                    Legend(cells),
                    better
                        ? ActionButton({
                              label: "Place this layout",
                              status: placing.status,
                              variant: "main",
                              confirm: "Replaces every cell in your dish.",
                              disabled: () => placed.val,
                              onClick: place,
                          })
                        : null,
                    () => (placed.val ? p("Placed. Close and reopen Jelly Operator in the game to see it.") : span()),
                ],
            })
        );
    };

    return div(
        { class: "jelly-planner" },
        p("Finds the cell layout with the most damage, and what to buy and which fever to pick to win soonest."),
        ActionButton({
            label: () =>
                progress.val === null
                    ? result.val
                        ? "Work it out again"
                        : "Work it out"
                    : `Working it out, ${Math.round(progress.val * 100)}%`,
            status: working.status,
            variant: "main",
            onClick: work,
        }),
        () => div({ class: "jelly-planner__failure", role: "status" }, failure.val),
        Result
    );
};
