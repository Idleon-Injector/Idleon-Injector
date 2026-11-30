/**
 * One setting on the Settings page and in the Config drawer beside Cheats: its plain name first, its key small under it
 * in the code font (as a cheat's command sits under its name), then what it holds. A typed value saves on Enter or on
 * leaving the field, a switch or a pick at once (`useAutoSave` and its `SaveState`), through `saveConfigPart`: the
 * server writes config.custom.js, then sends it to the running game, so a change works now and after a restart. The row
 * then shows the setting as the config reads back.
 *
 * What it holds decides the control: on/off is a switch; a number is the shared field; a formula on the game's value
 * ("(t) => t * 2") is a pick of what it does (Off, ×, ÷, =, At least, At most, Code) and its number, or its code; a list
 * or words are a text field, and a setting with a few known words (the log level) is a step pick.
 */
import van from "../../vendor/van-1.6.0.js";
import { saveConfigPart } from "../../services/api.js";
import { FUNCTION_TYPES, generateFunctionString, isFunction, parseFunction } from "../../utils/functionParser.js";
import { NumberInput } from "../NumberInput.js";
import { RowTitles } from "../views/account/components/AccountRow.js";
import { StateSwitch } from "../views/account/components/StateSwitch.js";
import { StepPicker } from "../views/account/components/StepPicker.js";
import { SaveState, saveStateClass, useAutoSave } from "../views/account/autoSave.js";
import { joinClasses } from "../views/account/accountShared.js";

const { button, div, input } = van.tags;
const { MULTIPLY, DIVIDE, FIXED, PASSTHROUGH, MIN, MAX, COMPLEX } = FUNCTION_TYPES;

export const at = (node, path) => path.reduce((value, key) => value?.[key], node);
const nest = (path, value) => path.reduceRight((inner, key) => ({ [key]: inner }), value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// What a formula does, in the order a player reads them: the game's own value first.
const FORMULA_STEPS = [
    { value: PASSTHROUGH, label: "Off" },
    { value: MULTIPLY, label: "×" },
    { value: DIVIDE, label: "÷" },
    { value: FIXED, label: "=" },
    { value: MAX, label: "At least" },
    { value: MIN, label: "At most" },
    { value: COMPLEX, label: "Code" },
];
// The number a pick starts from when the formula had none to keep.
const START_AT = { [FIXED]: 0, [MIN]: 1, [MAX]: 1 };
// Settings that take one of a few words.
const WORDS = {
    "injectorConfig.logLevel": ["debug", "info", "warn", "error"],
    "injectorConfig.target": ["steam", "web"],
};

/** The words a save's answer adds to its ✓: the file was saved, but something else didn't go as asked. */
const saveWarning = (message = "") => {
    if (/kept its old settings/.test(message)) return "Saved. The game kept the old one.";
    const kept = message.match(/kept as (\S+)/);
    return kept ? `Saved. The broken file was kept as ${kept[1]}` : "";
};

const numberFrom = (raw) => {
    const text = String(raw).trim();
    if (!text) throw new Error("Needs a number");
    const n = Number(text);
    if (!Number.isFinite(n)) throw new Error("Not a number");
    return n;
};

/**
 * @param {object} opts
 * @param {"cheatConfig"|"injectorConfig"} opts.part
 * @param {string[]} opts.path the setting's place in its part (["w1", "owl", "FeatherGen"])
 * @param {string} opts.label its plain name
 * @param {string} [opts.warning] what the setting can break, said in amber under its name
 * @param {{val: object}} opts.config the config as last read; a save puts the one read after it here
 */
export const SettingRow = ({ part, path, label, warning = "", config }) => {
    const key = `${part}.${path.join(".")}`;
    const stored = () => at(config.val?.[part], path);
    // The real server's defaults are the whole config.js; a test's may be only its cheat settings.
    const fallback = () => at(config.val?.defaultConfig?.[part], path);
    const initial = stored();
    const kind =
        typeof initial === "boolean"
            ? "switch"
            : typeof initial === "number"
              ? "number"
              : Array.isArray(initial)
                ? "list"
                : isFunction(initial)
                  ? "formula"
                  : WORDS[key]
                    ? "words"
                    : "text";

    // The field's text, and for a formula what it does: both follow the stored value until the player edits them (an
    // edit not saved yet, or refused, stays while other settings save). Escape and a save put the stored one back.
    const formula = van.state(null);
    const draft = van.state("");
    let filled = { text: null, type: null, value: undefined };
    const fill = (value) => {
        const parsed = kind === "formula" ? parseFunction(value) : null;
        const text = !parsed
            ? kind === "list"
                ? JSON.stringify(value)
                : String(value ?? "")
            : parsed.type === COMPLEX
              ? String(value)
              : String(parsed.value ?? "");
        filled = { text, type: parsed?.type ?? null, value: JSON.stringify(value) };
        formula.val = filled.type;
        draft.val = text;
    };
    const edited = () => draft.rawVal !== filled.text || formula.rawVal !== filled.type;
    const syncFromStored = (force = false) => {
        if (force || (!edited() && JSON.stringify(stored()) !== filled.value)) fill(stored());
    };
    fill(initial);
    van.derive(() => {
        config.val;
        syncFromStored();
    });

    /** What the drafts say to store, or why they can't be saved. */
    const next = () => {
        if (kind === "number") return numberFrom(draft.val);
        if (kind === "list") {
            let list;
            try {
                list = JSON.parse(draft.val);
            } catch {
                throw new Error("Not a list");
            }
            if (!Array.isArray(list)) throw new Error("Not a list");
            return list;
        }
        if (kind !== "formula") return draft.val;
        const type = formula.val;
        if (type === PASSTHROUGH) return generateFunctionString(PASSTHROUGH);
        if (type === COMPLEX) {
            if (!isFunction(draft.val)) throw new Error("Not a formula");
            return draft.val.trim();
        }
        const n = numberFrom(draft.val);
        if ((type === MULTIPLY || type === DIVIDE) && n <= 0) throw new Error("Above 0");
        return generateFunctionString(type, n);
    };

    // `sent`: the drafts as they were when the change was asked for (a Reset waiting its turn asks before it writes).
    const write = async (value, sent = { text: draft.rawVal, type: formula.rawVal }) => {
        const { result, config: read } = await saveConfigPart(() => ({ [part]: nest(path, value) }));
        // The field shows what reads back, unless the player typed on meanwhile (that saves next).
        if (draft.rawVal === sent.text && formula.rawVal === sent.type) fill(at(read?.[part], path));
        config.val = read;
        if (!same(stored(), value)) throw new Error("Not saved");
        const warning = saveWarning(result?.message);
        return warning ? { warning } : undefined;
    };

    const { status, reason, save, run, handlers, undo } = useAutoSave({
        prepare: () => {
            // A switch or a word pick saves itself when used; leaving it has nothing to save (its text draft would
            // save "false" as words).
            if (kind === "switch" || kind === "words") return { unchanged: true };
            const value = next();
            return same(value, stored()) ? { unchanged: true } : { write: () => write(value) };
        },
        revert: () => syncFromStored(true),
    });

    const numberField = () =>
        NumberInput({
            mode: "any",
            value: draft,
            "aria-label": label,
            onDecrement: () => (draft.val = String(Number(draft.val || 0) - 1)),
            onIncrement: () => (draft.val = String(Number(draft.val || 0) + 1)),
        });
    // Words or a list sit in the number field's shape, without − / +, so they rest the same way.
    const textField = (className = "") =>
        div(
            { class: joinClasses("number-input-wrapper settings-row__text", className) },
            input({
                type: "text",
                // Words, not a number: the Fields check lets a text field through by this mark.
                "data-name-field": "",
                spellcheck: false,
                value: draft,
                "aria-label": label,
                oninput: (e) => (draft.val = e.target.value),
            })
        );

    const pickFormula = (type) => {
        const was = formula.val;
        formula.val = type;
        if (type === COMPLEX) {
            draft.val = String(stored());
            // Code is typed, then saved like a field: nothing changes until it is.
            requestAnimationFrame(() => row.querySelector(".settings-row__code input")?.focus());
            return;
        }
        const keeps = was !== PASSTHROUGH && was !== COMPLEX && draft.val !== "";
        if (type !== PASSTHROUGH && !keeps) draft.val = String(START_AT[type] ?? 2);
        void save();
    };

    const picking = van.state(null);
    const control = () => {
        if (kind === "switch")
            return StateSwitch({
                checked: () => stored() === true,
                words: ["On", ""],
                name: label,
                status,
                onFlip: (on) => run(() => write(on), "toggle"),
            });
        if (kind === "number") return numberField();
        if (kind === "words")
            return StepPicker({
                name: label,
                steps: WORDS[key].map((word) => ({ value: word, label: word.charAt(0).toUpperCase() + word.slice(1) })),
                // The newest pick shows while saves run, so picking back before one lands still saves it.
                picked: () => picking.val ?? stored(),
                onPick: async (word) => {
                    picking.val = word;
                    await run(() => write(word), "toggle");
                    if (picking.rawVal === word) picking.val = null;
                },
            });
        if (kind !== "formula") return textField(kind === "list" ? "settings-row__list" : "");
        return [
            StepPicker({
                name: `${label}: what it does`,
                steps: FORMULA_STEPS,
                picked: () => formula.val,
                onPick: pickFormula,
            }),
            // The number keeps its room while Off, so the fields still line up down the list.
            div(
                {
                    class: () =>
                        joinClasses(
                            "settings-row__value",
                            formula.val === PASSTHROUGH && "is-off",
                            formula.val === COMPLEX && "is-code"
                        ),
                },
                numberField()
            ),
        ];
    };

    const differs = () => {
        const fallen = fallback();
        return fallen !== undefined && !same(stored(), fallen);
    };
    const reset = button(
        {
            type: "button",
            class: () => joinClasses("account-btn btn-danger btn-sm settings-row__reset", !differs() && "is-off"),
            tabindex: () => (differs() ? "0" : "-1"),
            "aria-hidden": () => String(!differs()),
            "aria-label": `Reset ${label}`,
            onclick: () => {
                if (!differs()) return;
                const asked = { text: draft.rawVal, type: formula.rawVal };
                void run(() => write(fallback(), asked));
            },
        },
        "Reset"
    );

    const row = div(
        {
            class: () =>
                joinClasses(
                    "account-row account-row--value settings-row",
                    `settings-row--${kind}`,
                    kind === "formula" && formula.val === COMPLEX && "settings-row--code",
                    saveStateClass(status.val, undo)
                ),
            "data-config-key": key,
            "data-change-label": label,
        },
        div(
            { class: "account-row__info" },
            RowTitles({ bonus: label, name: path.join("."), warning: warning ? () => warning : null })
        ),
        div(
            { class: "account-row__controls", ...handlers },
            SaveState({ status, reason, undo }),
            // Before the value, so its room is the gap after the name and the values end in one column.
            reset,
            control()
        ),
        // A formula as code takes the row's own line under its name.
        kind === "formula"
            ? div({ class: "settings-row__code", hidden: () => formula.val !== COMPLEX, ...handlers }, textField())
            : null
    );
    return row;
};
