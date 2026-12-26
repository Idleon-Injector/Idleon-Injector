/**
 * The fields of a command that takes a value from a list (menu/valueCommands.js): one that suggests the values by name
 * as the player types, and an amount where the command takes one. Used by a cheat's row (SystemCheats' CheatRow), in a page's
 * cheats panel and the Cheats area; each runs what `read()` gives.
 */

import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { VALUE_COMMANDS, codeOf, isLeftover, valuesOf } from "../menu/valueCommands.js";
import { entriesOf } from "../menu/cheatIndex.js";

const { datalist, input, option, span } = van.tags;

const AMOUNT_WORDS = { Amount: "an amount", Level: "a level", Stacks: "a stack count" };
export const withArticle = (noun) => `${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun}`;

/** Why a typed number can't run ("Not a number.", "0 or more."), or "". The game's own commands cut "3abc" to 3. */
export const notANumber = (text) => {
    const number = Number(text);
    return !Number.isFinite(number) ? "Not a number." : number < 0 ? "0 or more." : "";
};

/**
 * @param {string} command - A key of VALUE_COMMANDS ("spawn")
 * @param {string} label - What the row is called, for screen readers
 * @param {string} [picked] - The value when it is already known (the menu search found it): only the amount is asked for
 * @returns {{ element: Element | null, read: () => ({ action: string } | { refuse: string, field: Element, empty?: boolean }) }}
 */
export const ValueFields = (command, label, picked = "") => {
    const spec = VALUE_COMMANDS[command];
    const listed = () => valuesOf(command, entriesOf(store.data.cheats, command));
    const listId = `values-${command.replace(/\W+/g, "-")}`;
    // What the fields hold. The fields stay put and show these, so typing keeps focus.
    const text = van.state(picked);
    const count = van.state("");

    const choices = datalist({ id: listId });
    // The cheat list may load after the row.
    const offered = () =>
        valuesOf(
            command,
            entriesOf(store.data.cheats, command).filter((cheat) => !isLeftover(cheat))
        );
    if (!picked) van.derive(() => choices.replaceChildren(...offered().map(({ name }) => option({ value: name }))));
    const choice = input({
        type: "text",
        class: "value-fields__choice",
        value: text,
        list: listId,
        autocomplete: "off",
        placeholder: spec.noun.charAt(0).toUpperCase() + spec.noun.slice(1),
        "aria-label": `${label}: ${spec.noun}`,
        oninput: (e) => (text.val = e.target.value),
        onclick: (e) => e.stopPropagation(),
    });
    const amount = spec.amount
        ? input({
              type: "text",
              inputmode: "decimal",
              class: "value-fields__amount",
              value: count,
              placeholder: spec.amount,
              "aria-label": `${label}: ${spec.amount.toLowerCase()}`,
              oninput: (e) => (count.val = e.target.value),
              onclick: (e) => e.stopPropagation(),
          })
        : null;

    const read = () => {
        const name = text.val.trim();
        if (!name) return { refuse: `Needs ${withArticle(spec.noun)}`, field: choice, empty: !count.val.trim() };
        const values = listed();
        // A name two values share ("Premium Stone") needs its code, which the list shows after it.
        const shared =
            values.filter((value) => value.name.toLowerCase() === `${name} (${value.code})`.toLowerCase()).length > 1;
        const code = codeOf(name, values) ?? (spec.anyText && !shared ? name : null);
        if (!code)
            return {
                refuse: shared
                    ? `More than one ${spec.noun} has that name. Pick one.`
                    : `Not ${withArticle(spec.noun)}.`,
                field: choice,
            };
        const number = count.val.trim();
        if (spec.amountNeeded && !number) return { refuse: `Needs ${AMOUNT_WORDS[spec.amount]}`, field: amount };
        if (number && notANumber(number)) return { refuse: notANumber(number), field: amount };
        return { action: [command, code, number].filter(Boolean).join(" ") };
    };
    const element = span(
        { class: amount ? "value-fields" : "value-fields value-fields--single" },
        ...(picked ? [] : [choice, choices]),
        amount
    );
    return { element: picked && !amount ? null : element, read };
};
