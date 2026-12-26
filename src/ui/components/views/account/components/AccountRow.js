import van from "../../../../vendor/van-1.6.0.js";
import { Icons } from "../../../../assets/icons.js";
import { joinClasses, resolveValue, toNodes } from "../accountShared.js";

const { button, div, span } = van.tags;

// One observer for every row's words; a row the page drops goes with its entry (a WeakMap).
let lineWatch = null;
const oneLineOf = new WeakMap();
// The words of a row that never take one line: a second line of them, also while it's hidden.
const SECOND_LINE = ".account-row__titles > :nth-child(2), .account-row__desc, .account-row__note";

// The row's own save mark, not one of a row inside it.
const markOf = (row) => {
    const mark = row.querySelector(".save-state");
    return mark?.closest(".account-row") === row ? mark : null;
};

/**
 * How far down a row's save mark (✓, Undo) goes to stand level with the small line under the row's name, so they never
 * lie over the name itself; null for a row without a small line, or whose mark is under its words already.
 */
const markDrop = (info) => {
    const mark = markOf(info.parentElement);
    const small = info.querySelector(".account-row__titles > :nth-child(2)")?.getBoundingClientRect();
    if (!small?.height || !mark) return null;
    const box = mark.getBoundingClientRect();
    if (!box.height) return null;
    const middle = box.top + box.height / 2 - (parseFloat(mark.style.getPropertyValue("--mark-drop")) || 0);
    if (middle > info.getBoundingClientRect().bottom) return null;
    return Math.round(small.top + Math.min(small.height, 18) / 2 - middle);
};

/**
 * Whether a row's words take one line, for the shorter desktop row (tabbed-list.css: account-row--one-line). A row with
 * a second line of words (a bonus and its name, a description, a note) stays as it is, also while that line is hidden,
 * and so does one whose words wrap or stand beside a picture, or whose controls are under them (a folded row). Returns
 * the state for the row's class; `info` is the row's account-row__info. The same watch places the save mark (markDrop).
 */
export const watchOneLine = (info) => {
    lineWatch ??= new ResizeObserver((entries) => {
        const drops = entries.map(({ target }) => markDrop(target));
        entries.forEach(({ target }, i) => {
            const row = target.parentElement;
            row.toggleAttribute("data-mark-low", drops[i] !== null);
            // On the mark, not the row: everything in a row inherits what is set on it, and is styled again.
            markOf(row)?.style.setProperty("--mark-drop", drops[i] === null ? "" : `${drops[i]}px`);
        });
        // Every row is measured before the first one changes, and the class goes on here, before the rows are painted: the
        // state's own turn comes after that.
        const lines = entries.map(({ target }) => {
            const height = target.getBoundingClientRect().height;
            if (!height) return null; // hidden (another tab's): measured when it shows
            return (
                height <= 26 &&
                [...target.parentElement.children].every((part) => part.offsetTop < target.offsetTop + height) &&
                !target.querySelector(SECOND_LINE)
            );
        });
        entries.forEach(({ target }, i) => {
            if (lines[i] === null) return;
            target.parentElement.classList.toggle("account-row--one-line", lines[i]);
            oneLineOf.get(target).val = lines[i];
        });
    });
    // Most rows are one line by their make, and start so: a page's rows would open tall and then shrink.
    const oneLine = van.state(!info.querySelector(`${SECOND_LINE}, .game-picture, .monster-picture`));
    oneLineOf.set(info, oneLine);
    lineWatch.observe(info);
    return oneLine;
};

// Whether the row opened last has its quiet buttons open: one at a time. Each row has a state of its own, so opening
// one doesn't redraw every row of every page.
let openRow = van.state(false);

/**
 * On a touch screen nothing can be pointed at, so what comes up beside a row's value (− and +, Max, Exalted) waits
 * behind this one: the field gets its − and +, the buttons a second line. CSS shows it there only (account-row, tabbed-list.css).
 * `info` is the row's account-row__info, or with `name` given anything that stands for the row alone; `open()` is for the
 * row's class.
 */
export const RowMore = (info, name = null) => {
    const open = van.state(false);
    return {
        open: () => open.val,
        button: button(
            {
                type: "button",
                class: "btn-quiet btn-icon row-more",
                "aria-expanded": () => String(open.val),
                "aria-label": `More for ${name ?? info.querySelector(".account-row__name")?.textContent ?? "this row"}`,
                onclick: () => {
                    if (openRow !== open) openRow.val = false;
                    openRow = open;
                    open.val = !open.val;
                },
            },
            Icons.More()
        ),
    };
};

/**
 * Shared non-numeric row shell for account feature tabs.
 */
export const AccountRow = ({
    info,
    badge = null,
    controls = null,
    rowClass = "",
    badgeClass = "",
    controlsClass = "",
    status = null,
    rowProps = {},
}) => {
    const infoNode = div({ class: "account-row__info" }, ...toNodes(info));
    const oneLine = watchOneLine(infoNode);
    return div(
        {
            ...rowProps,
            class: () => {
                const resolvedStatus = resolveValue(status);
                return joinClasses(
                    "account-row",
                    typeof rowClass === "function" ? rowClass() : rowClass,
                    resolvedStatus === "success" ? "account-row--success" : "",
                    resolvedStatus === "error" ? "account-row--error" : "",
                    oneLine.val && "account-row--one-line"
                );
            },
        },
        infoNode,
        badge !== null
            ? span(
                  {
                      class: () =>
                          joinClasses(
                              "account-row__badge",
                              typeof badgeClass === "function" ? badgeClass() : badgeClass
                          ),
                  },
                  ...toNodes(badge)
              )
            : null,
        controls !== null
            ? div(
                  {
                      class: () =>
                          joinClasses(
                              "account-row__controls",
                              typeof controlsClass === "function" ? controlsClass() : controlsClass
                          ),
                  },
                  ...toNodes(controls)
              )
            : null
    );
};

/**
 * A row's label when the thing has a bonus: what it does first, the line a player scans for ("Base HP"), then its name,
 * small and muted ("Heart Stamp"). The name keeps the row's name class, so it still names the row for its controls.
 * `note` is a quiet line under them, a fact a player reads once; `warning` an amber one, while its trouble is real.
 * `bonus` and `name` may be functions, for a row built before its page has read the game.
 */
export const RowTitles = ({ bonus, name, note, warning }) =>
    span(
        { class: "account-row__titles" },
        bonus ? span({ class: "account-row__bonus" }, bonus) : null,
        span({ class: "account-row__name" }, name),
        // A quiet fact about the thing ("Reenter town to see the new slots", "Next tier at 120"), under its name; a
        // function shows only while it returns text ("Rank 15" on a food its muncher's rank doesn't unlock yet).
        note
            ? span({ class: "account-row__note", ...(typeof note === "function" && { hidden: () => !note() }) }, note)
            : null,
        // A warning shows only while its trouble is real: `warning` returns the text, or nothing.
        warning ? span({ class: "account-row__warning", hidden: () => !warning() }, () => warning() ?? "") : null
    );
