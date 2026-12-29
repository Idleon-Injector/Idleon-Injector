import van from "../vendor/van-1.6.0.js";
import { Icons } from "../assets/icons.js";
import { noCommas, parseNumber } from "../utils/numberFormat.js";

const { div, input, button, span } = van.tags;
const liveRawByState = new WeakMap();
const focusedValueSetters = new WeakMap();
// −/+ change the value without taking focus from the field being edited.
const keepFocus = (e) => e.preventDefault();

// How long the shown text is, for a field that can't grow: it gives a long number the room of its − and +, and which
// length is long goes by its width (number-input.css, tabbed-list.css). Four signs, six, eight, more.
const signs = (chars) => (chars > 8 ? "most" : chars > 6 ? "many" : chars > 4 ? "some" : "few");

let capIds = 0;
let unitIds = 0;

// A cap's number, or null for none: null, empty, Infinity and NaN are no cap.
const capValue = (cap) => {
    const raw = typeof cap === "function" ? cap() : cap;
    const value = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
    return Number.isFinite(value) ? value : null;
};

// A cap's text through the field's formatter, or "" for none.
const capText = (cap, formatter) => () => {
    const value = capValue(cap);
    return value === null ? "" : formatter ? formatter(String(value)) : String(value);
};

// A value above its cap (a level the game holds past its max): marked in the warning colour, never changed.
const overCap = (value, cap) => {
    const max = capValue(cap);
    return max !== null && Number(value) > max;
};

// The digits of a list end on one line whatever cap comes after them, so each field keeps room for the longest cap of its
// list (its open tab), or of its table's column: the lengths go on the list as --cap-0 (a row's own field) and --cap-1 on (a table's
// columns), which number-input.css reads. Counted once a frame, for the lists whose caps changed.
const capsChanged = new Set();
const countCaps = () => {
    const lists = new Set(
        [...capsChanged]
            .map(
                (node) => node.closest(".tabbed-list__body > .account-page-pane") ?? node.closest(".tabbed-list__body")
            )
            .filter(Boolean)
    );
    capsChanged.clear();
    for (const list of lists) {
        const longest = [];
        for (const cap of list.querySelectorAll(".number-input__cap:not([hidden]) > [aria-hidden]")) {
            const cell = cap.closest(".value-cells > *, .statue-cells > *");
            const column = cell ? [...cell.parentNode.children].indexOf(cell) + 1 : 0;
            longest[column] = Math.max(longest[column] ?? 0, cap.textContent.length);
        }
        longest.forEach((signs, column) => list.style.setProperty(`--cap-${column}`, signs));
    }
};
const capChanged = (node) => {
    if (!capsChanged.size) requestAnimationFrame(countCaps);
    capsChanged.add(node);
};
// Rows made outside their list (rowSlices.js) have no list to count for until they are put in it.
export const capsAdded = (container) => {
    const cap = container.querySelector(".number-input__cap > [aria-hidden]");
    if (cap) capChanged(cap);
};
const CapText = (text) => {
    const node = span({ "aria-hidden": "true" });
    return van.add(node, () => {
        const shown = text();
        capChanged(node);
        return `/ ${shown}`;
    });
};

/**
 * The cap ("/ 15") sits inside the field's box after the value, muted, and is never part of the typed text: Enter or
 * leaving the field saves only the number. Pressing the cap puts the caret in the field. `cap` is a number, a
 * function returning one, or null for none; it shows through the field's formatter (1.03K / 2.5M). Only a real cap
 * gets the slash: the value Max fills up to. A number that isn't a limit is left out.
 */
const Cap = (cap, formatter, inputRef, value) => {
    if (cap === null || cap === undefined) return { node: null, inputAttrs: {}, wrapperClass: "number-input-wrapper" };
    const id = `number-input-cap-${++capIds}`;
    const text = capText(cap, formatter);
    const node = span(
        {
            class: "number-input__cap",
            hidden: () => !text(),
            onmousedown: (e) => {
                e.preventDefault();
                inputRef().focus();
            },
        },
        CapText(text),
        span({ id, class: "sr-only" }, () => `of ${text()}`)
    );
    const over = () => overCap(value.val, cap);
    // A cap of five digits or more takes the room of the − and + where a field is narrow (press-page.css).
    const wrapperClass = () =>
        !text()
            ? "number-input-wrapper"
            : `number-input-wrapper number-input-wrapper--capped${text().length > 4 ? " has-long-cap" : ""}${over() ? " number-input-wrapper--over-max" : ""}`;
    return { node, inputAttrs: { "aria-describedby": id, title: () => (over() ? "over max" : "") }, wrapperClass };
};

/**
 * A capped value on a row with no field ("3 / 10"): the field's text without its box, the cap muted the same way.
 * `value` and `cap` are values or functions returning them.
 */
export const CappedValue = ({ value, cap, formatter = null }) => {
    const text = capText(cap, formatter);
    const current = () => (typeof value === "function" ? value() : value);
    const shown = () => (formatter ? formatter(String(current() ?? 0)) : String(current() ?? 0));
    const over = () => overCap(current(), cap);
    return span(
        {
            class: () =>
                over()
                    ? "capped-value capped-value--over-max"
                    : text()
                      ? "capped-value"
                      : "capped-value capped-value--no-cap",
            title: () => (over() ? "over max" : ""),
        },
        span(shown),
        span(
            { class: "number-input__cap", hidden: () => !text() },
            CapText(text),
            span({ class: "sr-only" }, () => ` of ${text()}`)
        )
    );
};

// The − before the number and the + after it.
const Step = (label, onclick, disabled) =>
    button(
        {
            type: "button",
            class: "btn-quiet btn-icon btn-sm number-input-btn",
            disabled,
            onclick,
            tabindex: -1,
            onmousedown: keepFocus,
            "aria-label": label,
        },
        label === "Lower" ? Icons.Minus() : Icons.Plus()
    );

export const getNumberInputLiveRaw = (state) => liveRawByState.get(state);

/** Explicit commits and cancellations also replace browser-owned formatted drafts. */
export const setNumberInputValue = (state, nextValue) => {
    state.val = nextValue;
    focusedValueSetters.get(state)?.(nextValue);
};

/**
 * Parse user input to a plain JS number. Handles:
 *   - Shorthand suffixes (case-insensitive): 2b, 1.5k, 10m, 5t
 *   - Caller-supplied parser (K/M/B/T/Q/QQ/QQQ, scientific E-notation, …)
 *   - Plain numbers
 *
 * Returns null if unparseable.
 *
 * @param {string}        raw
 * @param {Function|null} callerParser  - (string) => string|null
 * @returns {number|null}
 */
function parseInput(raw, callerParser = null) {
    if (!raw || raw.trim() === "") return null;
    const s = raw.trim();

    // 1. Shorthand suffixes — lowercase only so callerParser gets uppercase ones
    const suffixMap = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 };
    const suffixMatch = s.match(/^(-?[\d.]+)([kmbt])$/i);
    if (suffixMatch) {
        const n = parseFloat(suffixMatch[1]);
        const mult = suffixMap[suffixMatch[2].toLowerCase()];
        if (!isNaN(n) && mult) return n * mult;
    }

    // 2. Caller-supplied parser (handles K/M/B/T/Q/QQ/QQQ, 1e27, 1.31E27, …)
    if (callerParser) {
        const p = callerParser(s);
        if (p !== null && p !== undefined) {
            const n = Number(p);
            if (!isNaN(n)) return n;
        }
    }

    // 3. Plain number
    const n = Number(s);
    return isNaN(n) ? null : n;
}

/**
 * Reusable NumberInput component with optional +/- side controls.
 *
 * Props:
 *   value       {State}     VanJS state holding the current numeric value as a string.
 *   mode        {string}    "int" (default) | "float" — whether decimals are allowed | "any" — the text stays as
 *                           typed on leaving it too, so short forms like 5e50 stay; the caller checks it on save.
 *   formatter   {Function}  (rawString) → displayString. Enables formatted mode.
 *   parser      {Function}  (displayString) → rawString | null. Required with formatter.
 *   onDecrement {Function}  Called when the − button is clicked.
 *   onIncrement {Function}  Called when the + button is clicked.
 *   unit        {object}    `{ before, after, word }`, with a formatter: what stands fixed around the number in the box ("At least",
 *                           "× faster"), never in the typed text, and the word (raw) => "Normal" the field shows instead while
 *                           nobody edits it. A press anywhere in the box selects the number.
 *   cap         {number|Function|null} The most the value can be, shown muted after it ("2 / 15").
 *
 * Formatted mode behaviour:
 *   • The input shows formatter(value.val).
 *   • While the user is typing the browser owns the field entirely —
 *     no state is mutated, no reactive updates fire, cursor is never disrupted.
 *   • On blur the typed text is parsed; on success value.val is committed and
 *     the formatted display is restored; on failure the typed text stays
 *     (getNumberInputLiveRaw returns it) so the save can say why.
 *   • value.val changes update the DOM when not focused; −/+ and setNumberInputValue also while focused.
 *
 * Standard mode behaviour:
 *   • type="text"; nothing typed is dropped: without its point "1.2M" would be 12M, without its letters "abc" no number
 *     at all. What isn't a number stays as typed, so its save says why.
 *   • Suffix notation (2b, 1.5k) is expanded immediately on each keystroke.
 *   • value.val is kept in sync on every input event; Enter, −/+ and leaving the field turn the other short forms
 *     ("8.44Q", "12,345") into digits, and in "int" a fraction into the nearest whole number.
 */
export const NumberInput = ({
    value,
    mode = "int",
    onDecrement,
    onIncrement,
    formatter,
    parser,
    cap = null,
    unit = null,
    ...inputProps
}) => {
    const { oninput: userOninput, onfocus: userOnfocus, onblur: userOnblur, ...restInputProps } = inputProps;

    const allowDecimal = mode === "float" || mode === "any";

    const commit = (n) => String(allowDecimal ? n : Math.round(n));

    // ── Formatted mode ────────────────────────────────────────────────────────
    if (formatter) {
        let isFocused = false;
        let shownOnFocus = null;

        const tryParse = (raw) => {
            const n = parseInput(raw, parser);
            return n !== null ? commit(n) : null;
        };

        // Hold a direct DOM reference so we can write inputEl.value ourselves.
        // If we used a reactive `value:` VanJS prop, any state change would let
        // VanJS overwrite input.value mid-keystroke, resetting the cursor.
        const capped = Cap(cap, formatter, () => inputEl, value);
        // The shown text's length, for the wrapper's --chars: in a list the − stands close before the number, and in a
        // tile the value and its cap stand in the middle as one unit. Only this field's style reads it.
        const chars = van.state(1);
        const text = van.state("");
        // Typed with its unit ("8× faster") or a word, the text says it all itself until it is saved.
        const hasUnit = () => Boolean(unit) && /^[\d.,\s]*$/.test(text.val);
        const countChars = () => {
            text.val = inputEl.value;
            chars.val = Math.max(inputEl.value.length + (hasUnit() ? unit.before.length + unit.after.length : 0), 1);
        };
        const atRest = (raw) => unit?.word(raw) || formatter(raw);
        const selectAll = () => unit && inputEl.select?.();
        const unitId = unit && `number-input-unit-${++unitIds}`;
        const inputEl = input({
            type: "text",
            ...capped.inputAttrs,
            ...(unit && { "aria-describedby": `${unitId}-before ${unitId}-after` }),
            ...restInputProps,

            onfocus(e) {
                isFocused = true;
                // Text that didn't parse stays for the player to fix.
                if (!liveRawByState.has(value)) inputEl.value = formatter(value.val);
                liveRawByState.set(value, inputEl.value);
                shownOnFocus = inputEl.value;
                countChars();
                selectAll();
                if (userOnfocus) userOnfocus(e);
            },

            oninput(e) {
                // Do NOT mutate any VanJS state here. A synchronous state mutation
                // triggers all subscribers immediately, which can cause ancestor
                // reactive closures to rebuild their DOM subtrees — destroying this
                // input element, losing focus, and resetting scroll position.
                liveRawByState.set(value, e.target.value);
                countChars();
                if (userOninput) userOninput(e);
            },

            onblur(e) {
                isFocused = false;
                // Text left as it was shown ("1.03K") keeps the exact value behind it, not a rounded one.
                const parsed = e.target.value === shownOnFocus ? null : tryParse(e.target.value);
                // Text that doesn't parse stays as typed (and as the live draft) so its save can say why.
                if (parsed !== null) {
                    value.val = parsed;
                    inputEl.value = atRest(parsed);
                    countChars();
                    liveRawByState.delete(value);
                } else if (e.target.value === shownOnFocus) {
                    liveRawByState.delete(value);
                    if (unit && tryParse(shownOnFocus) !== null) {
                        inputEl.value = atRest(value.val);
                        countChars();
                    }
                }
                if (userOnblur) userOnblur(e);
            },
        });

        const show = (nextValue) => {
            inputEl.value = isFocused ? formatter(nextValue) : atRest(nextValue);
            countChars();
            if (isFocused) {
                selectAll();
                liveRawByState.set(value, inputEl.value);
                // Shown, not typed: leaving it as it is keeps the exact value behind it.
                shownOnFocus = inputEl.value;
            } else liveRawByState.delete(value);
        };
        // rawVal: a field made inside a reactive child doesn't rebuild that child with every new value.
        show(value.rawVal);
        focusedValueSetters.set(value, show);

        // Outside changes show only when the field isn't focused, so typing is never clobbered;
        // −/+ and setNumberInputValue show theirs while focused too.
        van.derive(() => {
            const v = value.val;
            if (!isFocused) show(v);
        });
        const step = (handler) => () => {
            handler?.();
            if (isFocused) show(value.val);
        };

        // The number is as wide as its text (a hidden copy of it), so it and its unit stand as one in the middle.
        const Unit = (which) =>
            span({ class: "number-input__unit", id: `${unitId}-${which}` }, () => (hasUnit() ? unit[which] : ""));
        const said =
            unit &&
            span(
                { class: "number-input__said" },
                Unit("before"),
                span(
                    { class: "number-input__number" },
                    span({ class: "number-input__size", "aria-hidden": "true" }, () => text.val),
                    inputEl
                ),
                Unit("after")
            );
        const pressed = (e) => {
            if (e.button || inputEl.disabled || e.target.closest(".number-input-btn")) return;
            // Its second press puts the caret where it is, as in any field.
            if (e.target === inputEl && isFocused) return;
            e.preventDefault();
            inputEl.focus();
            selectAll();
        };

        return div(
            {
                class: capped.wrapperClass,
                style: () => `--chars: ${chars.val}`,
                "data-signs": () => signs(chars.val),
                ...(unit && { onmousedown: pressed }),
            },
            Step("Lower", step(onDecrement), restInputProps.disabled),
            said ?? inputEl,
            capped.node,
            Step("Raise", step(onIncrement), restInputProps.disabled)
        );
    }

    // ── Standard mode ─────────────────────────────────────────────────────────
    let typed = false;
    const settle = () => {
        if (!typed || mode === "any") return;
        typed = false;
        const n = parseNumber(noCommas(value.rawVal));
        if (Number.isFinite(n)) value.val = inputEl.value = commit(n);
    };
    const handleInput = (e) => {
        const raw = e.target.value;
        typed = true;

        // Expand suffix notation as soon as the suffix letter is typed.
        const n = parseInput(raw);
        if (n !== null && raw.match(/[kmbt]$/i)) {
            const committed = commit(n);
            e.target.value = committed;
            value.val = committed;
            if (userOninput) userOninput(e);
            return;
        }

        value.val = raw;
        if (userOninput) userOninput(e);
    };

    const capped = Cap(cap, null, () => inputEl, value);
    const inputEl = input({
        type: "text",
        value,
        oninput: handleInput,
        onfocus: userOnfocus,
        ...capped.inputAttrs,
        ...restInputProps,
        // Before the row they stand in saves.
        onkeydown: (e) => {
            if (e.key === "Enter") settle();
            restInputProps.onkeydown?.(e);
        },
        onblur: (e) => {
            settle();
            userOnblur?.(e);
        },
    });
    const step = (handler) => () => {
        settle();
        handler?.();
    };

    const chars = () => Math.max(String(value.val ?? "").length, 1);
    return div(
        {
            class: capped.wrapperClass,
            style: () => `--chars: ${chars()}`,
            "data-signs": () => signs(chars()),
        },
        Step("Lower", step(onDecrement), restInputProps.disabled),
        inputEl,
        capped.node,
        Step("Raise", step(onIncrement), restInputProps.disabled)
    );
};
