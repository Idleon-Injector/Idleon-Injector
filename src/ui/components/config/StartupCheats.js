/**
 * Settings › Startup: the cheats that run by themselves each time the injector attaches to the game. A row is the
 * cheat's name with its command small under it, a field for its value when it takes one (saved on Enter or on leaving
 * the field) and Remove; Add cheat in the tray picks one in place, found by its name or its command. Each change saves
 * the list to config.custom.js (`saveConfigPart`), and the rows show the list as it reads back.
 */
import van from "../../vendor/van-1.6.0.js";
import store from "../../state/store.js";
import { saveConfigPart } from "../../services/api.js";
import { cheatName } from "../../menu/cheatNames.js";
import { startupEntry } from "../../menu/pageCheats.js";
import { RowTitles } from "../views/account/components/AccountRow.js";
import { PickInPlace } from "../views/account/components/PickInPlace.js";
import { SaveState, saveStateClass, useAutoSave } from "../views/account/autoSave.js";
import { createStaticRowReconciler, joinClasses } from "../views/account/accountShared.js";
import { clickAgain } from "../inPlace.js";

const { button, div, input, p } = van.tags;

/** `{ command, value, cheat }`: the value is split off only for a cheat that takes one. Remove takes any entry. */
const parse = (action) => startupEntry(action, store.data.cheats);

/**
 * @param {{val: object}} config the config as last read; a save puts the one read after it here
 * @returns {{ content: HTMLElement, tools: (ask: Function) => *, label: () => string }}
 */
export const StartupCheats = (config) => {
    if (store.data.cheats.length === 0) store.loadCheats();
    const list = () => config.val?.startupCheats ?? [];

    const save = async (change) => {
        const { config: read } = await saveConfigPart(change);
        config.val = read;
    };

    /**
     * Save `change(list, index)` at `entry`'s place, in the config's turn, only while the file holds the list as this
     * page last read it (its own saves keep that up to date) and the entry is still in it. Two entries can be the same
     * action, so the row's own place counts, never the first match; and a check of that place alone would pass after
     * another writer took out its twin (#333). `removals` is how many entries the row had taken out when the player
     * asked: a Remove confirmed again while its first one saved would otherwise take out the entry that took its place.
     * A refused change shows the list as it is, so trying again acts on that.
     */
    const saveAt = (entry, change, removals = entry.removals) =>
        save((file) => {
            const now = file.startupCheats ?? [];
            // By value: a hand-edited entry can be an object, read back as a new one each time.
            if (entry.gone || entry.removals !== removals || JSON.stringify(now) !== JSON.stringify(list())) {
                config.val = file;
                throw new Error("The list changed elsewhere. Try again.");
            }
            return { startupCheats: change(now, entry.index) };
        });

    /**
     * One entry: `entry.action` is the list's entry it stands for, kept up to date as the list reads back, and
     * `entry.gone` once that entry left the list (a save it asked for then changes nothing).
     */
    const Row = (entry) => {
        const action = () => entry.action.val;
        const { command, cheat } = parse(action());
        const takesValue = Boolean(cheat?.needsParam);
        const name = cheat ? cheatName(cheat).label : command;
        const draft = van.state(parse(action()).value ?? "");
        // The field follows the list until the player edits it.
        let filled = draft.rawVal;
        van.derive(() => {
            const now = parse(action()).value ?? "";
            if (draft.rawVal === filled) draft.val = filled = now;
        });

        const { status, reason, run, handlers, undo } = useAutoSave({
            prepare: () => {
                if (entry.gone) return { unchanged: true };
                const value = draft.val.trim();
                if (!value) throw new Error("Needs a value");
                const next = `${command} ${value}`;
                if (next === action()) return { unchanged: true };
                const typed = draft.val;
                return {
                    write: async () => {
                        await saveAt(entry, (all, at) => all.map((item, i) => (i === at ? next : item)));
                        // What reads back, unless the player typed on meanwhile (that saves next).
                        if (draft.rawVal === typed) filled = draft.val = parse(action()).value ?? "";
                    },
                };
            },
            revert: () => (draft.val = filled = parse(action()).value ?? ""),
        });

        return div(
            {
                class: () =>
                    joinClasses("account-row account-row--value settings-row", saveStateClass(status.val, undo)),
                "data-cheat": command,
            },
            div({ class: "account-row__info" }, RowTitles({ bonus: name, name: command })),
            div(
                { class: "account-row__controls", ...handlers },
                SaveState({ status, reason, undo }),
                takesValue
                    ? div(
                          { class: "number-input-wrapper settings-row__text" },
                          input({
                              type: "text",
                              // A cheat's value can be words (a skill): the Fields check lets it through by this mark.
                              "data-name-field": "",
                              placeholder: "Value",
                              "aria-label": `${name}: value`,
                              value: draft,
                              oninput: (e) => (draft.val = e.target.value),
                          })
                      )
                    : null,
                button(
                    {
                        type: "button",
                        class: "account-btn btn-danger btn-sm settings-row__reset",
                        "aria-label": `Remove ${name}`,
                        onclick: (e) => {
                            const fromKeys = e.detail === 0;
                            // Taking it out asks in place first.
                            if (!clickAgain(e.currentTarget, `remove ${name}`)) return;
                            const removals = entry.removals;
                            void run(async () => {
                                await saveAt(entry, (all, at) => all.filter((_, i) => i !== at), removals);
                                entry.removals++;
                                // From the keyboard, focus goes on to the row that took this one's place.
                                // After the list has redrawn without it.
                                if (fromKeys) setTimeout(() => focusAfter(entry.index), 50);
                            });
                        },
                    },
                    "Remove"
                )
            )
        );
    };

    // A row stays while its command stays in the list (the n-th "spawn" stays the n-th), so a value saved keeps focus
    // in its field; the cheat list loading names them all again.
    const rowsNode = div({ class: "settings-rows" });
    const reconcile = createStaticRowReconciler(rowsNode);
    let entries = new Map();
    let named = false;
    van.derive(() => {
        const actions = list();
        const known = store.data.cheats.length > 0;
        if (known !== named) {
            entries.forEach((entry) => (entry.gone = true));
            entries = new Map();
            named = known;
        }
        const seen = {};
        const next = new Map();
        actions.forEach((action, index) => {
            const { command } = parse(action);
            seen[command] = (seen[command] ?? 0) + 1;
            const key = `${command}#${seen[command]}`;
            const entry = entries.get(key) ?? { action: van.state(action), removals: 0 };
            entry.action.val = action;
            entry.index = index;
            next.set(key, entry);
        });
        entries.forEach((entry, key) => next.has(key) || (entry.gone = true));
        entries = next;
        reconcile(`${known}\n${[...next.keys()].join("\n")}`, () =>
            [...next.values()].map((entry) => (entry.node ??= Row(entry)))
        );
    });
    const content = div(
        { class: "settings-startup" },
        p({ class: "settings-empty", hidden: () => list().length > 0 }, "No startup cheats yet."),
        rowsNode
    );

    let opener = null;
    const focusAfter = (index) => {
        const rows = rowsNode.querySelectorAll(".settings-row");
        const next = (rows[index] ?? rows[index - 1])?.querySelector(".settings-row__reset") ?? opener;
        next?.focus();
    };

    const tools = () => {
        const pick = PickInPlace({
            name: "Add cheat",
            opener: "Add cheat",
            search: true,
            options: () =>
                store.data.cheats
                    .filter((cheat) => !list().includes(cheat.value))
                    .map((cheat) => ({ id: cheat.value, label: cheatName(cheat).label, note: cheat.value })),
            onPick: async (command) => {
                try {
                    await save((file) => ({ startupCheats: [...(file.startupCheats ?? []), command] }));
                } catch (error) {
                    failed.val = error.message;
                    return;
                }
                failed.val = "";
                // A cheat that takes a value: its new field, ready to type in.
                requestAnimationFrame(() => rowsNode.querySelector(".settings-row:last-child input")?.focus());
            },
            panelClass: "settings-add__list",
        });
        opener = pick.opener;
        return [pick.opener, pick.panel];
    };
    const failed = van.state("");
    const label = () => {
        if (failed.val) return `Couldn't add it: ${failed.val}`;
        const n = list().length;
        return n ? `${n} startup cheat${n === 1 ? "" : "s"}` : "Runs each time the injector attaches";
    };
    return { content, tools, label };
};
