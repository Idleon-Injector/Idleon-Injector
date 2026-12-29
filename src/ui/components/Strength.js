/**
 * How strong a cheat is, set at the cheat: its values in plain words, in small groups ("Garden", "Prices"). The rows are
 * the pages' own (`EditableNumberRow`, `AccountRow` with a `StateSwitch`); what a value reads as is in
 * config/strengthWords.js. Each change saves to the config file and the running game, and the row then shows the value
 * as it reads back.
 *
 * A long list (`isCalm`) is a calm one: Boost all and All normal on top, more air, and no − and + (the arrow keys step). Where
 * the names are the game's own, what a value does stands first and the name small under it.
 */
import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { saveConfigPart } from "../services/api.js";
import { configDescriptions } from "../config/configDescriptions.js";
import {
    NORMAL,
    STRENGTH_WORDS,
    codeState,
    hasGameNames,
    isCalm,
    isFloors,
    isLeast,
    meaningOf,
    normalOf,
    rawOf,
    rawOnly,
    readRaw,
    sayNumber,
    stepRaw,
    storedOf,
    unitOf,
    wordless,
    wordOf,
} from "../config/strengthWords.js";
import { FUNCTION_TYPES, generateFunctionString, parseFunction } from "../utils/functionParser.js";
import { Icons } from "../assets/icons.js";
import { saveWarning } from "./config/SettingRow.js";
import { AccountRow, RowTitles } from "./views/account/components/AccountRow.js";
import { StateSwitch } from "./views/account/components/StateSwitch.js";
import { EditableNumberRow } from "./views/account/EditableNumberRow.js";
import { ActionButton } from "./views/account/components/ActionButton.js";
import { useWriteStatus } from "./views/account/accountShared.js";
import { offerUndo } from "./views/account/UndoAllOffer.js";
import { settingLabel } from "../menu/menuModel.js";
import { Said, useSaid } from "./inPlace.js";
import { withTooltip } from "./Tooltip.js";

const { button, div, h4, p } = van.tags;

const at = (config, key) => key.split(".").reduce((node, part) => node?.[part], config);
const nest = (key, value) => key.split(".").reduceRight((inner, part) => ({ [part]: inner }), value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const merge = (into, part) => {
    for (const [name, value] of Object.entries(part))
        if (value && typeof value === "object" && into[name]) merge(into[name], value);
        else into[name] = value;
    return into;
};
const openRaw = (key) => store.openMenu({ view: "RAW", setting: key });

/**
 * What the injector gives a setting. One it only names in a comment (`SF_costo`) has no default: a player who put it in
 * config.custom.js starts from the game's own.
 */
const defaultOf = (file, key) => at(file.defaultConfig, key) ?? (typeof at(file, key) === "boolean" ? false : NORMAL);

// What a switch or All normal turned off, so On and Boost all bring back a value of the player's own, not the injector's.
const turnedOff = new Map();

/** `config`: the state holding the config as last read (`useCheatsConfig`); a save puts the one read after it there. */
export const Strength = ({ command, config }) => {
    const stored = (key) => at(config.val, key);
    const fallback = (key) => defaultOf(config.val, key);
    /** Saves what `plan(config)` gives, `[[key, value]...]`, in one go, from the config as it is when it's its turn. */
    const save = async (plan) => {
        let changes;
        const { result, config: read } = await saveConfigPart((now) => {
            changes = plan(now);
            return changes.reduce((part, [key, value]) => merge(part, nest(key, value)), {});
        });
        config.val = read;
        if (changes.some(([key, value]) => !same(at(read, key), value))) throw new Error("Not saved");
        const warning = saveWarning(result.message);
        if (warning) throw new Error(warning);
    };
    const write = (key, value) => save(() => [[key, value]]);

    const calm = isCalm(command);
    const gameNames = hasGameNames(command);
    const floors = calm && isFloors(command);
    const groups = [...(STRENGTH_WORDS[command] ?? [])];
    if (calm) {
        const more = wordless(command, Object.keys(configDescriptions));
        if (more.length) groups.push(["", more.map((key) => [key, settingLabel(key, configDescriptions[key])])]);
    }
    // What the list is made of is read once (`rawVal`): it must not be built anew by its own saves.
    const keys = groups
        .flatMap(([, rows]) => rows.map(([key]) => key))
        .filter((key) => at(config.rawVal, key) !== undefined);

    /** A row's words, and its name for a screen reader. */
    const info = ({ name, note }) =>
        RowTitles(gameNames && note ? { bonus: note.replace(/\.$/, ""), name } : { name, note });
    const spoken = ({ name, note }) => (gameNames && note ? `${note.replace(/\.$/, "")}, ${name}` : name);

    /**
     * On or off. A value that is code says "Boosted" or "Custom" before it (`state`), which opens its code; one that is
     * either on or off (`plain`) says only "Custom".
     */
    const SwitchRow = ({ key, name, note, isOn, on, off, state = null, plain = false }) =>
        AccountRow({
            rowClass: "strength__row strength__row--switch",
            rowProps: { "data-setting": key },
            info: info({ name, note }),
            controls: [
                state
                    ? withTooltip(
                          button(
                              {
                                  type: "button",
                                  class: () => `strength__word${state() ? "" : " is-normal"}`,
                                  "aria-label": () => `${spoken({ name, note })}: ${state() || "Normal"}, see the code`,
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
                    name: spoken({ name, note }),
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
        const [before, after] = unitOf(meaning);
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
                turnedOff.delete(key);
                return next;
            },
            inputProps: {
                formatter: (raw) => sayNumber(meaning, raw),
                // In a list of floors "At least" is said over it.
                unit: { before: floors ? "" : before, after, word: (raw) => wordOf(meaning, raw) },
                parser: (text) => readRaw(meaning, text),
                "aria-label": spoken({ name, note }),
                // At rest it can read "Free": a word, so the Fields check lets it through by this mark.
                "data-name-field": "",
                // A calm list shows no − and +: the arrow keys press them.
                ...(calm && {
                    onkeydown: (e) => {
                        const by = { ArrowDown: 0, ArrowUp: 1 }[e.key];
                        if (by === undefined) return;
                        e.preventDefault();
                        e.target.closest(".number-input-wrapper").querySelectorAll(".number-input-btn")[by].click();
                    },
                }),
            },
            renderInfo: () => info({ name, note }),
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
                    least && "is-floor",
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
                      // In a calm list its switch alone says it is the injector's own.
                      state: () => {
                          const word = codeState(stored(key), fallback(key));
                          return calm && word === "Boosted" ? "" : word;
                      },
                      plain: calm,
                  })
        );
    };

    /**
     * Boost all and All normal. Boost all gives every value that is at the game's own what the player had before All normal,
     * or the injector's boost; one the injector leaves alone stays so, and in a list where it leaves all of them alone
     * (Meals) each gets 2×. A value somebody set is boosted already and stays.
     */
    const own = (key) => defaultOf(config.rawVal, key);
    const normal = (key) => (typeof own(key) === "boolean" ? false : NORMAL);
    const isNormal = (key, now) => (typeof own(key) === "boolean" ? !at(now, key) : codeState(at(now, key), "") === "");
    const noneBoosted = keys.every((key) => same(own(key), normal(key)));
    const boost = (key) =>
        turnedOff.get(key) ?? (noneBoosted ? storedOf(meaningOf(key, configDescriptions[key], own(key)), 2) : own(key));
    const boosts = (now) =>
        keys.filter((key) => isNormal(key, now) && !same(boost(key), normal(key))).map((key) => [key, boost(key)]);
    const normals = (now) => keys.filter((key) => !isNormal(key, now)).map((key) => [key, normal(key)]);

    const bulk = useWriteStatus();
    const { said, say: tell, clear } = useSaid();
    const AllButton = (label, plan) => {
        const node = ActionButton({
            label,
            status: bulk.status,
            className: () => `strength__all${plan(config.val).length ? "" : " is-now"}`,
            // What is still being typed saves first: the press leaves its field.
            preventMouseDown: false,
            onClick: async () => {
                clear();
                let was = [];
                let set = [];
                const { cancelled } = await bulk.run(
                    async () => {
                        try {
                            await save((now) => {
                                set = plan(now);
                                was = set.map(([key]) => [key, at(now, key)]);
                                return set;
                            });
                        } finally {
                            // Saved, though the running game may have kept the old ones.
                            for (const [key, value] of was)
                                if (plan === normals && isNormal(key, config.rawVal) && !same(value, own(key)))
                                    turnedOff.set(key, value);
                        }
                        return { cancelled: !set.length };
                    },
                    {
                        onError: ({ message }) =>
                            tell("failed", /^Saved/.test(message) ? message : "Couldn't save. Try again."),
                    }
                );
                if (cancelled || said.rawVal) return;
                offerUndo(node, () =>
                    save((now) => {
                        if (set.some(([key, value]) => !same(at(now, key), value))) throw new Error("changed since");
                        return was;
                    })
                );
            },
        });
        return node;
    };

    const raw = rawOnly(command);
    return div(
        {
            class: `strength${calm ? " strength--calm" : ""}${gameNames ? " strength--game-names" : ""}${floors ? " strength--floors" : ""}`,
        },
        calm
            ? div(
                  { class: "strength__alls", "data-undo-at-end": "" },
                  AllButton("Boost all", boosts),
                  AllButton("All normal", normals),
                  Said({ said, className: "strength__said" })
              )
            : null,
        floors ? p({ class: "strength__lead" }, "If your own value is higher, it stays.") : null,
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
