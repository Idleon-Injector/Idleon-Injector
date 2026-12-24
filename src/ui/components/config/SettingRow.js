/**
 * One of the injector's own settings on the Settings page: its plain name, a line under it when the name can't say it
 * all, and what it holds: a switch, a pick of a few words, a number or a text. A typed value saves on Enter or on
 * leaving the field, a switch or a pick at once (`useAutoSave` and its `SaveState`), through `saveConfigPart`: the
 * server writes config.custom.js, then sends it to the running game. The row then shows the setting as the config
 * reads back.
 *
 * The injector reads some of them only once, at start (`startedWith`): one that differs from that says "Restart to use
 * this" until the restart.
 */
import van from "../../vendor/van-1.6.0.js";
import { saveConfigPart } from "../../services/api.js";
import { NumberInput } from "../NumberInput.js";
import { withTooltip } from "../Tooltip.js";
import { RowTitles } from "../views/account/components/AccountRow.js";
import { StateSwitch } from "../views/account/components/StateSwitch.js";
import { StepPicker } from "../views/account/components/StepPicker.js";
import { SaveState, saveStateClass, useAutoSave } from "../views/account/autoSave.js";
import { joinClasses } from "../views/account/accountShared.js";

const { button, div, input, span } = van.tags;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Settings that take one of a few words, each as the player reads it.
const WORDS = {
    logLevel: { debug: "Everything", info: "Normal", warn: "Problems", error: "Errors only" },
    target: { steam: "Steam", web: "Browser" },
    barPlace: { left: "Left", middle: "Middle", right: "Right" },
    barColor: {
        black: "Black",
        game: "The game's own",
        lavender: "Lavender",
        red: "Red",
        brown: "Brown",
        blue: "Blue",
    },
};
// Settings that hold a whole number, or nothing: what nothing means, as their empty field says it.
const COUNTS = { barPins: "Automatic" };

/** The words a save's answer adds to its ✓: the file was saved, but something else didn't go as asked. */
export const saveWarning = (message = "") => {
    if (/kept its old settings/.test(message)) return "Saved. The game kept the old one.";
    const kept = message.match(/kept as (\S+)/);
    return kept ? `Saved. The broken file was kept as ${kept[1]}` : "";
};

const countFrom = (raw) => {
    const text = String(raw).trim();
    if (text && !/^\d{1,3}$/.test(text)) throw new Error("Needs a number up to 999");
    return text ? Number(text) : null;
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
 * @param {string} opts.name the setting's key in its part ("webPort")
 * @param {string} opts.label its plain name
 * @param {string|(() => string)} [opts.note] a line under its name
 * @param {string} [opts.placeholder] what the empty text field says ("Found by itself")
 * @param {{val: object}} opts.config the config as last read; a save puts the one read after it here
 * @param {{val: object|null}} [opts.startedWith] the settings the injector started with, for one it reads once
 */
export const SettingRow = ({ part, name, label, note = "", placeholder = "", config, startedWith = null }) => {
    const key = `${part}.${name}`;
    const stored = () => config.val?.[part]?.[name];
    const fallback = () => config.val?.defaultConfig?.[part]?.[name];
    const initial = stored();
    const kindOf = { boolean: "switch", number: "number" };
    const kind = COUNTS[name] ? "number" : WORDS[name] ? "words" : (kindOf[typeof initial] ?? "text");
    const typedNumber = COUNTS[name] ? countFrom : numberFrom;

    // The field's text follows the stored value until the player edits it (an edit not saved yet, or refused, stays
    // while other settings save). Escape and a save put the stored one back.
    const draft = van.state(String(initial ?? ""));
    let filled = draft.rawVal;
    const fill = (value) => (draft.val = filled = String(value ?? ""));
    van.derive(() => {
        const now = String(stored() ?? "");
        if (draft.rawVal === filled && now !== filled) fill(now);
    });

    // `typed` is what the field held when the save was asked for: it may wait its turn while the player types on.
    const write = async (value, typed = draft.rawVal) => {
        const { result, config: read } = await saveConfigPart(() => ({ [part]: { [name]: value } }));
        // The field shows what reads back, unless the player typed on meanwhile (that saves next).
        if (draft.rawVal === typed) fill(read?.[part]?.[name]);
        config.val = read;
        if (!same(stored(), value)) throw new Error("Not saved");
        const warning = saveWarning(result?.message);
        return warning ? { warning } : undefined;
    };

    const { status, reason, run, handlers, undo } = useAutoSave({
        prepare: () => {
            // A switch or a pick saves itself when used; leaving it has nothing to save.
            if (kind === "switch" || kind === "words") return { unchanged: true };
            const value = kind === "number" ? typedNumber(draft.val) : draft.val.trim();
            const typed = draft.val;
            return same(value, stored()) ? { unchanged: true } : { write: () => write(value, typed) };
        },
        revert: () => fill(stored()),
    });

    const picking = van.state(null);
    const control = {
        switch: () =>
            StateSwitch({
                checked: () => stored() === true,
                words: ["", ""],
                name: label,
                status,
                onFlip: (on) => run(() => write(on), "toggle"),
            }),
        number: () =>
            NumberInput({
                mode: "any",
                value: draft,
                placeholder: COUNTS[name] ?? "",
                "aria-label": label,
                onDecrement: () =>
                    (draft.val = String(Math.max(COUNTS[name] ? 0 : -Infinity, Number(draft.val || 0) - 1))),
                onIncrement: () => (draft.val = String(Number(draft.val || 0) + 1)),
            }),
        words: () => {
            // The newest pick shows while saves run, so picking back before one lands still saves it.
            const picked = () => picking.val ?? stored();
            const colours = name === "barColor";
            const picker = StepPicker({
                name: label,
                steps: Object.entries(WORDS[name]).map(([value, word]) => ({
                    value,
                    label: word,
                    ...(colours && { art: () => span({ class: `bar-colour bar-colour--${value}` }) }),
                })),
                picked,
                onPick: async (word) => {
                    picking.val = word;
                    await run(() => write(word), "toggle");
                    if (picking.rawVal === word) picking.val = null;
                },
            });
            if (!colours) return picker;
            for (const swatch of picker.children) withTooltip(swatch, swatch.getAttribute("aria-label"));
            return div(
                { class: "settings-row__colours" },
                span({ class: "settings-row__picked", "aria-hidden": "true" }, () => WORDS[name][picked()] ?? ""),
                picker
            );
        },
        text: () =>
            div(
                { class: "number-input-wrapper settings-row__text" },
                input({
                    type: "text",
                    // Words, not a number: the Fields check lets a text field through by this mark.
                    "data-name-field": "",
                    spellcheck: false,
                    placeholder,
                    value: draft,
                    "aria-label": label,
                    oninput: (e) => (draft.val = e.target.value),
                })
            ),
    }[kind];

    // A switch or a pick goes back the way it came; only a typed value has a Reset, out of reach until it differs.
    const differs = () => fallback() !== undefined && !same(stored(), fallback());
    const Reset = () =>
        button(
            {
                type: "button",
                class: () => joinClasses("account-btn btn-quiet btn-sm settings-row__reset", !differs() && "is-off"),
                tabindex: () => (differs() ? "0" : "-1"),
                "aria-hidden": () => String(!differs()),
                "aria-label": `Reset ${label}`,
                onclick: () => {
                    const typed = draft.val;
                    if (differs()) void run(() => write(fallback(), typed));
                },
            },
            "Reset"
        );
    const waits = () => Boolean(startedWith?.val) && !same(stored(), startedWith.val[name]);

    return div(
        {
            class: () =>
                joinClasses(
                    "account-row account-row--value settings-row",
                    `settings-row--${kind}`,
                    // What it holds takes most of the line, so what it says goes under the name.
                    (kind === "text" ||
                        (kind === "words" && name !== "barColor" && Object.keys(WORDS[name]).length > 2)) &&
                        "settings-row--long",
                    saveStateClass(status.val, undo)
                ),
            "data-config-key": key,
            "data-change-label": label,
        },
        div({ class: "account-row__info" }, RowTitles({ name: label, note })),
        div(
            { class: "account-row__controls", ...handlers },
            startedWith
                ? span({ class: "settings-row__restart", role: "status" }, () => (waits() ? "Restart to use this" : ""))
                : null,
            SaveState({ status, reason, undo }),
            // Before the value, so its room is the gap after the name and the values end in one column.
            kind === "number" || kind === "text" ? Reset() : null,
            control()
        )
    );
};
