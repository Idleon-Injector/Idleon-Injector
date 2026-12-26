/**
 * Advanced › Raw settings: every setting there is, as the config file has it, in one list the top bar searches. A picked
 * one opens beside the list, where the cheats stand beside a page: what it does, its value or code, Save, and Reset. The
 * list never moves. For people who read code; everything a player needs has a plain control elsewhere.
 */
import van from "../../vendor/van-1.6.0.js";
import store from "../../state/store.js";
import { VIEWS } from "../../state/constants.js";
import { saveConfigPart } from "../../services/api.js";
import { configDescriptions } from "../../config/configDescriptions.js";
import { headingOf, injectorLabel, settingLabel } from "../../menu/menuModel.js";
import { searchHits } from "../../menu/pageSearch.js";
import { placeOfSetting } from "../../menu/settingPlaces.js";
import { isFunction } from "../../utils/functionParser.js";
import { revealFound } from "../../utils/index.js";
import { Icons } from "../../assets/icons.js";
import { AccountTabHeader } from "./account/components/AccountTabHeader.js";
import { saveWarning } from "../config/SettingRow.js";
import { useShownConfig, WithConfig } from "./Config.js";

const { aside, button, code, div, h3, p, section, span, textarea, wbr } = van.tags;

const at = (config, key) => key.split(".").reduce((node, part) => node?.[part], config);
const nest = (key, value) => key.split(".").reduceRight((inner, part) => ({ [part]: inner }), value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isMap = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/**
 * Every setting's key under `node`, in the file's order. A map a page fills (its default is {}, like the Wardrobe's
 * golden food for each character) belongs to that page and is left out.
 */
const keysUnder = (node, defaults, prefix) =>
    Object.entries(node ?? {}).flatMap(([name, value]) => {
        const key = `${prefix}.${name}`;
        if (!isMap(value)) return placeOfSetting(key) ? [key] : [];
        const fallback = defaults?.[name];
        if (isMap(fallback) && !Object.keys(fallback).length) return [];
        return keysUnder(value, fallback, key);
    });

// Code copied out of the config file keeps the file's indent on every line but its first; shown without it.
const dedent = (text) => {
    const indents = text
        .split("\n")
        .slice(1)
        .filter((line) => line.trim())
        .map((line) => line.match(/^ */)[0].length);
    return indents.length ? text.replace(new RegExp(`\n {${Math.min(...indents)}}`, "g"), "\n") : text;
};
const textOf = (value) => (typeof value === "string" ? dedent(value) : JSON.stringify(value));

/** The typed text as the setting's value, of the kind its default is; throws why it can't be. */
const valueOf = (text, kind) => {
    const typed = text.trim();
    if (isFunction(kind)) {
        if (!isFunction(typed)) throw new Error("Needs code like (t) => t");
        return typed;
    }
    if (typeof kind === "string") return typed;
    const wrong = {
        number: "Needs a number",
        boolean: "Needs true or false",
    }[typeof kind];
    let value;
    try {
        value = JSON.parse(typed);
    } catch {
        throw new Error(wrong ?? "Not a list");
    }
    if (typeof value !== typeof kind || Array.isArray(value) !== Array.isArray(kind))
        throw new Error(wrong ?? "Not a list");
    if (typeof value === "number" && !Number.isFinite(value)) throw new Error(wrong);
    return value;
};

const PLACES = {
    wide: "Everywhere",
    minigame: "Minigames",
    godlike: "Godlike",
    unlock: "Unlocks",
    automation: "Automation",
};
/** The group a setting stands in: `{ id, title, from }`, where `from` is the path its rows leave out. */
const groupOf = (key) => {
    const [part, top, system, ...rest] = key.split(".");
    if (part === "injectorConfig") return { id: "injector", title: "The injector", from: part };
    if (!system) return { id: "general", title: "General", from: part === "cheatConfig" ? part : "" };
    const world = top.match(/^w(\d)$/)?.[1];
    const place = world ? `World ${world}` : (PLACES[top] ?? top);
    if (!rest.length) return { id: top, title: place, from: `cheatConfig.${top}` };
    const name = headingOf([top, system, ...rest], configDescriptions[key] ?? "");
    return { id: `${top}.${system}`, title: world ? `${place}, ${name}` : name, from: `cheatConfig.${top}.${system}` };
};
// The injector's own first, then the worlds in order; Automation's lists, set on its pages, come last.
const rank = ({ id }) => {
    if (/^w\d/.test(id)) return 1 + Number(id[1]);
    return { general: 0, injector: 1, automation: 20 }[id] ?? 10;
};

const labelOf = (key) => {
    if (key === "startupCheats") return "Cheats that start by themselves";
    const description = configDescriptions[key] ?? "";
    const name = key.split(".").pop();
    return key.startsWith("injectorConfig.")
        ? injectorLabel(name, description)
        : settingLabel(key, description) || name;
};

export const RawSettings = () => {
    const read = useShownConfig(VIEWS.RAW.id);
    const { config } = read;
    const picked = van.state(null);
    // What was typed and not saved yet stays with its setting while others are looked at.
    const drafts = new Map();
    const stored = (key) => at(config.val, key);
    // The defaults never change while the menu is open.
    const fallback = (key) => at(config.rawVal.defaultConfig, key);

    const Row = (key, from) =>
        button(
            {
                type: "button",
                class: () =>
                    `account-row raw-row${picked.val === key ? " is-picked" : ""}${same(stored(key), fallback(key)) ? "" : " is-changed"}`,
                "data-key": key,
                "data-search": `${key} ${textOf(at(config.rawVal, key))}`,
                "aria-pressed": () => String(picked.val === key),
                onclick: () => (picked.val = key),
            },
            span(
                { class: "account-row__info" },
                // A long key breaks after a dot, never inside a word (a phone).
                span(
                    { class: "raw-row__key" },
                    ...(from ? key.slice(from.length + 1) : key).split(/(?<=\.)/).flatMap((part) => [part, wbr()])
                ),
                span({ class: "account-row__name raw-row__name" }, labelOf(key))
            ),
            span({ class: "raw-row__value" }, () => textOf(stored(key)).replace(/\s+/g, " "))
        );

    const Editor = (key) => {
        const said = van.state("");
        const failed = van.state(false);
        const say = (text, isFailure = false) => {
            said.val = text;
            failed.val = isFailure;
        };
        const draft = van.state(drafts.get(key) ?? textOf(at(config.rawVal, key)));
        const edited = () => draft.val.trim() !== textOf(stored(key)).trim();
        const differs = () => fallback(key) !== undefined && !same(stored(key), fallback(key));
        // Another page may save the setting while it is open here: the field follows, unless it is typed in.
        let filled = textOf(at(config.rawVal, key));
        van.derive(() => {
            const now = textOf(stored(key));
            if (draft.rawVal === filled) draft.val = now;
            filled = now;
        });
        let saves = 0;
        const write = async (value) => {
            const turn = ++saves;
            const typed = draft.rawVal;
            say("Saving…");
            try {
                const { result, config: now } = await saveConfigPart(() => nest(key, value));
                // What reads back, unless the player typed on meanwhile.
                if (draft.rawVal === typed) {
                    drafts.delete(key);
                    draft.val = textOf(at(now, key));
                }
                config.val = now;
                if (turn !== saves) return;
                const warning = saveWarning(result.message);
                if (same(at(now, key), value)) say(warning || "Saved", Boolean(warning));
                else say("Couldn't save. Try again.", true);
            } catch (error) {
                // The server says where code has a mistake; it saved nothing then.
                const mistake = /^The code has a mistake/.test(error.message);
                if (turn === saves) say(mistake ? error.message : "Couldn't save. Try again.", true);
            }
        };
        const save = () => {
            if (!edited()) return;
            try {
                void write(valueOf(draft.val, fallback(key) ?? stored(key)));
            } catch (error) {
                say(error.message, true);
            }
        };
        const field = textarea({
            class: "raw-editor__code",
            spellcheck: false,
            "aria-label": `${key}: value`,
            rows: 1,
            value: draft,
            oninput: (e) => {
                draft.val = e.target.value;
                if (edited()) drafts.set(key, draft.val);
                else drafts.delete(key);
                say("");
            },
            onkeydown: (e) => {
                if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
                e.preventDefault();
                save();
            },
        });
        // As tall as its code, and only ever taller while it is typed in, so Save stays where it is.
        const grow = () => (field.style.minHeight = `${field.scrollHeight}px`);
        van.derive(() => {
            void draft.val;
            requestAnimationFrame(grow);
        });
        void document.fonts?.ready.then(grow);
        return div(
            { class: "raw-editor__in" },
            button(
                { type: "button", class: "strength-pane__back raw-editor__back", onclick: back },
                Icons.Chevron({ dir: "left" }),
                span("All settings")
            ),
            h3({ class: "raw-editor__title" }, labelOf(key)),
            code({ class: "raw-editor__key" }, key),
            p({ class: "raw-editor__about" }, configDescriptions[key] || ""),
            field,
            div(
                { class: "raw-editor__tools" },
                button(
                    { type: "button", class: "btn-main raw-editor__save", disabled: () => !edited(), onclick: save },
                    "Save"
                ),
                button(
                    {
                        type: "button",
                        class: () => `btn-quiet raw-editor__reset${differs() ? "" : " is-off"}`,
                        tabindex: () => (differs() ? "0" : "-1"),
                        "aria-hidden": () => String(!differs()),
                        onclick: () => differs() && void write(fallback(key)),
                    },
                    "Reset"
                ),
                span({ class: () => `raw-editor__said${failed.val ? " is-failed" : ""}`, role: "status" }, said)
            ),
            fallback(key) === undefined
                ? null
                : div(
                      { class: "raw-editor__default", hidden: () => !differs() && !edited() },
                      span("Default"),
                      code(textOf(fallback(key)) || "nothing")
                  )
        );
    };
    const rowOf = (key) => view.querySelector(`[data-key="${CSS.escape(key)}"]`);
    // On a narrow window the editor stands over the list, with a way back: to the setting's row, once the list shows.
    const coveringBack = () => {
        const button = view.querySelector(".raw-editor__back");
        return button?.offsetParent ? button : null;
    };
    const back = () => {
        const was = picked.val;
        picked.val = null;
        setTimeout(() => rowOf(was)?.focus({ preventScroll: true }));
    };
    // The row it was opened from is behind it now: the keyboard goes on from Back.
    van.derive(() => {
        if (!picked.val) return;
        setTimeout(() => {
            if ([document.body, null].includes(document.activeElement) || view.contains(document.activeElement))
                coveringBack()?.focus({ preventScroll: true });
        });
    });
    // A search shows the list. What was typed stays with its setting.
    van.derive(() => {
        if (searchHits.val && picked.rawVal && coveringBack()) picked.val = null;
    });

    const build = () => {
        const now = config.rawVal;
        const groups = new Map();
        for (const key of [
            "startupCheats",
            ...keysUnder(now.cheatConfig, now.defaultConfig?.cheatConfig, "cheatConfig"),
            ...keysUnder(now.injectorConfig, now.defaultConfig?.injectorConfig, "injectorConfig"),
        ]) {
            const group = groupOf(key);
            if (!groups.has(group.id)) groups.set(group.id, { ...group, keys: [] });
            groups.get(group.id).keys.push(key);
        }
        const list = div(
            { class: "tabbed-list__body raw-list" },
            ...[...groups.values()]
                .sort((a, b) => rank(a) - rank(b))
                .map(({ title, from, keys }) =>
                    section(
                        { class: "account-section raw-group" },
                        div(
                            { class: "raw-group__head" },
                            h3({ class: "account-section__title" }, title),
                            code({ class: "raw-group__from" }, from)
                        ),
                        ...keys.map((key) => Row(key, key.startsWith(`${from}.`) ? from : ""))
                    )
                )
        );
        // A place that asked for one setting opens it, and the list stands at it.
        let shown = 0;
        van.derive(() => {
            const { key, focus, n } = store.app.settingFocus;
            if (n === shown) return;
            shown = n;
            if (at(config.rawVal, key) === undefined) return;
            picked.val = key;
            revealFound(() => rowOf(key), focus);
        });
        return div(
            {
                class: "tabbed-list no-tabs raw",
                onkeydown: (e) => {
                    if (e.key === "Escape" && picked.val && !e.target.matches("textarea")) back();
                },
            },
            list,
            aside(
                { class: () => `raw-editor${picked.val ? " is-open" : ""}`, "aria-label": "The picked setting" },
                () =>
                    picked.val
                        ? Editor(picked.val)
                        : p(
                              { class: "raw-editor__none" },
                              "Pick a setting to change it. A mistake in the code can stop its cheat. Reset puts it back."
                          )
            )
        );
    };

    const view = div(
        {
            id: VIEWS.RAW.id,
            class: "tab-pane",
            "data-page": "raw",
            // Where the editor takes the list's place, the list behind it isn't seen, pressed or tabbed into.
            "data-picked": () => String(Boolean(picked.val)),
        },
        div(
            { class: "settings-view" },
            div(
                { class: "account-page-top" },
                AccountTabHeader({
                    title: "Raw settings",
                    description: "Every setting as it stands in the config file. For people who read code.",
                })
            ),
            WithConfig(read, build)
        )
    );
    return view;
};
