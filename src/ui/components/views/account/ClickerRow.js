import van from "../../../vendor/van-1.6.0.js";
import { Icons } from "../../../assets/icons.js";
import { formattedStep } from "../../../utils/numberFormat.js";
import { EditableNumberRow } from "./EditableNumberRow.js";
import {
    joinClasses,
    largeFormatter,
    largeParser,
    resolveNumberInput,
    resolveValue,
    writeVerified,
} from "./accountShared.js";

const { div, span } = van.tags;

/**
 * Shared EditableNumberRow adapter for clicker-style OptionsListAccount fields. What else it is given goes to the row, over
 * its own (ClickerPage's pressed upgrade: its own `renderInfo`).
 */
export const ClickerRow = ({ field, fieldState, onWrite, warnBadgeClass, rowClass = "", controlsClass, ...row }) => {
    const isFormatted = field.formatted || field.float;
    const isFloat = field.float;
    // A typed value below 0 is refused with the reason; −/+ stop at 0.
    const parseInputValue = (raw, strict = false) =>
        resolveNumberInput(raw, { formatted: isFormatted, float: isFloat, min: 0, strict });

    const node = EditableNumberRow({
        valueState: fieldState,
        normalize: (rawValue) => parseInputValue(rawValue, true),
        write: async (nextValue) => {
            return writeVerified(`OptionsListAccount[${field.index}]`, nextValue, {
                write: (_path, value) => onWrite(field.index, value),
            });
        },
        renderInfo: () => [
            resolveValue(field.leading), // the row's picture, as SimpleNumberRow's
            // A description sits under the name, as SimpleNumberRow's sub-label.
            field.description
                ? div(
                      { class: "account-row__name-group" },
                      span({ class: "account-row__name" }, field.label),
                      span({ class: "account-row__sub-label" }, field.description)
                  )
                : span({ class: "account-row__name" }, field.label),
            field.warn ? span({ class: warnBadgeClass }, Icons.Warning(), ` ${field.warn}`) : null,
        ],
        rowClass: () => joinClasses(field.warn ? "has-warning" : "", resolveValue(rowClass)),
        controlsClass,
        inputMode: isFloat ? "float" : "int",
        inputProps: isFormatted ? { formatter: largeFormatter, parser: largeParser } : {},
        // Set all saves through the row's own write (its page's).
        setAll: {},
        adjustInput: (rawValue, delta) => {
            const cur = parseInputValue(rawValue) ?? 0;
            const step = field.formatted ? formattedStep(cur) : isFloat ? 0.1 : 1;
            return Math.max(0, cur + step * delta);
        },
        ...row,
    });
    // Words the page's search finds it by, besides its name.
    if (field.search) node.setAttribute("data-search", field.search);
    return node;
};
