/**
 * How strong a cheat is, set at the cheat: its values in plain words, in small groups ("Garden", "Prices"). The rows are
 * the pages' own (`EditableNumberRow`, `AccountRow` with a `StateSwitch`); what a value reads as is in
 * config/strengthWords.js. Each change saves to the config file and the running game, and the row then shows the value
 * as it reads back.
 */
import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { saveConfigPart } from "../services/api.js";
import { configDescriptions } from "../config/configDescriptions.js";
import {
    NORMAL,
    STRENGTH_WORDS,
    codeState,
    isLeast,
    meaningOf,
    normalOf,
    rawOf,
    rawOnly,
    readRaw,
    sayRaw,
    stepRaw,
    storedOf,
} from "../config/strengthWords.js";
import { FUNCTION_TYPES, generateFunctionString, parseFunction } from "../utils/functionParser.js";
import { Icons } from "../assets/icons.js";
import { saveWarning } from "./config/SettingRow.js";
import { AccountRow, RowTitles } from "./views/account/components/AccountRow.js";
import { StateSwitch } from "./views/account/components/StateSwitch.js";
import { EditableNumberRow } from "./views/account/EditableNumberRow.js";
import { withTooltip } from "./Tooltip.js";

const { button, div, h4 } = van.tags;

const at = (config, key) => key.split(".").reduce((node, part) => node?.[part], config);
const nest = (key, value) => key.split(".").reduceRight((inner, part) => ({ [part]: inner }), value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const openRaw = (key) => store.openMenu({ view: "RAW", setting: key });

// What a switch turned off, so On brings back a code of the player's own, not the injector's.
const turnedOff = new Map();

/** `config`: the state holding the config as last read (`useCheatsConfig`); a save puts the one read after it there. */
export const Strength = ({ command, config }) => {
    const stored = (key) => at(config.val, key);
    const fallback = (key) => at(config.val.defaultConfig, key);
    const write = async (key, value) => {
        const { result, config: read } = await saveConfigPart(() => nest(key, value));
        config.val = read;
        if (!same(at(read, key), value)) throw new Error("Not saved");
        const warning = saveWarning(result.message);
        if (warning) throw new Error(warning);
    };

    /**
     * On or off. A value that is code says "Boosted" or "Custom" before it (`state`), which opens its code; one that is
     * either on or off (`plain`) says only "Custom".
     */
    const SwitchRow = ({ key, name, note, isOn, on, off, state = null, plain = false }) =>
        AccountRow({
            rowClass: "strength__row strength__row--switch",
            rowProps: { "data-setting": key },
            info: RowTitles({ name, note }),
            controls: [
                state
                    ? withTooltip(
                          button(
                              {
                                  type: "button",
                                  class: () => `strength__word${state() ? "" : " is-normal"}`,
                                  "aria-label": () => `${name}: ${state() || "Normal"}, see the code`,
                                  hidden: () => plain && !state(),
                                  onclick: () => openRaw(key),
                              },
                              () => state() || "Normal"
                          ),
                          "See the code"
                      )
                    : null,
                StateSwitch({
                    checked: isOn,
                    words: ["", ""],
                    name,
                    ownStatus: true,
                    onFlip: async (next) => {
                        if (!next) turnedOff.set(key, stored(key));
                        await write(key, next ? (turnedOff.get(key) ?? on()) : off);
                        return { ok: true };
                    },
                }),
            ],
        });

    /** A number in words: "5× faster". */
    const NumberRow = ({ key, name, note, meaning }) => {
        const valueState = van.state(rawOf(meaning, at(config.rawVal, key)));
        van.derive(() => {
            const raw = rawOf(meaning, stored(key));
            if (raw !== null) valueState.val = raw;
        });
        const origin = () => rawOf(meaning, fallback(key));
        const changed = () => valueState.val !== origin();
        const free = meaning === "price";
        const isFree = () => valueState.val === 0;
        const least = isLeast(meaning);
        const isNormal = () => meaning !== "number" && valueState.val === normalOf(meaning);
        // Out of reach until there is something to do, in room of its own so nothing beside it moves.
        const RowButton = (word, label, shown, value, className, applyValue) =>
            button(
                {
                    type: "button",
                    class: () => `account-btn btn-quiet btn-sm ${className}${shown() ? "" : " is-off"}`,
                    tabindex: () => (shown() ? "0" : "-1"),
                    "aria-hidden": () => String(!shown()),
                    "aria-label": label,
                    onclick: () => shown() && void applyValue(value()),
                },
                word
            );
        const row = EditableNumberRow({
            valueState,
            inputMode: "float",
            more: false,
            adjustInput: (raw, delta) => stepRaw(meaning, readRaw(meaning, String(raw)) ?? valueState.val, delta),
            normalize: (raw) => {
                const typed = readRaw(meaning, String(raw));
                if (typed === null) return null;
                const n = Number(typed);
                if (n === 0 && !free && !least && meaning !== "number") throw new Error("Above 0");
                return n;
            },
            write: async (next) => {
                await write(key, storedOf(meaning, next));
                return next;
            },
            inputProps: {
                formatter: (raw) => sayRaw(meaning, raw),
                parser: (text) => readRaw(meaning, text),
                "aria-label": name,
                // It reads "5× faster": words, so the Fields check lets it through by this mark.
                "data-name-field": "",
            },
            renderInfo: () => RowTitles({ name, note }),
            renderExtraActions: ({ applyValue }) => [
                free
                    ? RowButton(
                          "Free",
                          `${name}: free`,
                          () => !isFree(),
                          () => 0,
                          "strength__free",
                          applyValue
                      )
                    : null,
                least
                    ? RowButton(
                          "Normal",
                          `${name}: the game's own`,
                          () => !isNormal(),
                          () => 0,
                          "strength__free",

                          applyValue
                      )
                    : null,
                RowButton("Reset", `Reset ${name}`, changed, origin, "strength__reset", applyValue),
            ],
            rowClass: () =>
                [
                    "strength__row strength__row--value",
                    isNormal() && "is-normal",
                    changed() && "is-changed",
                    ((free && !isFree()) || (least && !isNormal())) && "can-free",
                ]
                    .filter(Boolean)
                    .join(" "),
        });
        row.setAttribute("data-setting", key);
        return row;
    };

    const Row = ([key, name, note = "", onValue]) => {
        const first = at(config.rawVal, key);
        if (first === undefined) return null;
        const given = { key, name, note };
        if (typeof first === "boolean")
            return SwitchRow({ ...given, isOn: () => stored(key) === true, on: () => true, off: false });
        if (onValue !== undefined) {
            const on = generateFunctionString(FUNCTION_TYPES.FIXED, onValue);
            const says = () => {
                const { type, value } = parseFunction(stored(key));
                return type === FUNCTION_TYPES.FIXED && value === onValue ? "" : codeState(stored(key), on);
            };
            return SwitchRow({
                ...given,
                isOn: () => codeState(stored(key), on) !== "",
                on: () => on,
                off: NORMAL,
                state: says,
                plain: true,
            });
        }
        const meaning = meaningOf(key, configDescriptions[key], first);
        const speaks = van.derive(() => rawOf(meaning, stored(key)) !== null && rawOf(meaning, fallback(key)) !== null);
        // A value turned into code in Raw settings, or back, changes what its row is.
        return div({ class: "strength__slot" }, () =>
            speaks.val
                ? NumberRow({ ...given, meaning })
                : SwitchRow({
                      ...given,
                      isOn: () => codeState(stored(key), fallback(key)) !== "",
                      on: () => fallback(key),
                      off: NORMAL,
                      state: () => codeState(stored(key), fallback(key)),
                  })
        );
    };

    const groups = STRENGTH_WORDS[command] ?? [];
    const raw = rawOnly(command);
    return div(
        { class: "strength" },
        ...groups.map(([title, rows]) =>
            div(
                { class: "strength__group", ...(title && { role: "group", "aria-label": title }) },
                title ? h4({ class: "strength__title" }, title) : null,
                ...rows.map(Row)
            )
        ),
        raw.length
            ? button(
                  { type: "button", class: "strength__more", onclick: () => openRaw(raw[0]) },
                  groups.length ? "More in Raw settings" : "Set in Raw settings",
                  Icons.Arrow()
              )
            : null
    );
};
