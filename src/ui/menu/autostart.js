/**
 * Autostart: the cheats that turn on by themselves each time the injector starts. The list is the config file's
 * `startupCheats`; every cheat row reads and changes it here (`AutostartButton`,
 * SystemCheats.js). It is kept and saved the way the pins are (menu/pins.js): a press shows at once, its save changes
 * only that one cheat in the list the file holds then, and once the last save answers the list is the file's again.
 */
import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { fetchConfig, inConfigTurn, saveConfigPart, startupWith } from "../services/api.js";
import { startupEntry, withNewNames } from "./pageCheats.js";
import { VALUE_COMMANDS, valueCommandOf } from "./valueCommands.js";

/** The startup list as the presses have it; null until the file was read. */
export const startup = van.state(null);

// Saves sent and not answered yet: while any runs, a read doesn't put back what the presses changed.
let saving = 0;
// The list as the file last said, to go back to when a save fails and the file can't be read either.
let confirmed = null;
const listOf = (file) => withNewNames(Array.isArray(file?.startupCheats) ? file.startupCheats : []);
/** Take the startup list from a config read. */
export const takeStartup = (file) => {
    confirmed = listOf(file);
    if (!saving) startup.val = confirmed;
};

/** Read the list again: an automation's own switch, and its pin in the game's bar, change it too. */
export const readStartup = () =>
    inConfigTurn(fetchConfig)
        .then(takeStartup)
        .catch(() => {});

/** An entry as the row it belongs to and the value it starts with ("multiply damage 3": "multiply damage" with "3"). */
const rowOf = (action) => {
    const { command, value } = startupEntry(action, store.data.cheats);
    // A command that takes its value from a list ("spawn rift2") is one row for all of them.
    const row = valueCommandOf(command);
    return row ? { command: row, value: action.slice(row.length + 1) } : { command, value: value ?? "" };
};
const rows = () => (startup.val ?? []).map(rowOf);
const groupOf = (cheat) => cheat.split(" ")[0];

/** The list's entries of `cheat`, as written ("lvl smithing 50", "lvl mining 50"). */
export const startsOf = (cheat) => (startup.val ?? []).filter((action) => rowOf(action).command === cheat);
/** The value `cheat` starts with, "" for none. */
export const startValueOf = (cheat) => rows().find((row) => row.command === cheat)?.value ?? "";
/** The group that starts `cheat` ("w4" starts every W4 cheat), or "": only the group's own row can change that. */
export const startsWithGroup = (cheat) => {
    const group = groupOf(cheat);
    return group !== cheat && (startup.val ?? []).includes(group) ? group : "";
};
export const autostarts = (cheat) => rows().some((row) => row.command === cheat) || startsWithGroup(cheat) !== "";

/**
 * Start `cheat` with the injector from now on, as `action` ("multiply damage 3"), or stop that. It has one entry, which
 * goes with any value; a command that takes its value from a list has one per value ("lvl mining 50"), and only `action`
 * comes or goes. Resolves once saved; rejects when the save failed (the list is then the file's again).
 */
export const setAutostart = (cheat, on, action = cheat) => {
    const changed = (list) => {
        const others = list.filter((entry) =>
            VALUE_COMMANDS[cheat] ? entry !== action : rowOf(entry).command !== cheat
        );
        return on ? startupWith(others, action, true) : others;
    };
    startup.val = changed(startup.val ?? []);
    saving++;
    return saveConfigPart((file) => ({ startupCheats: changed(listOf(file)) })).then(
        ({ config }) => {
            confirmed = listOf(config);
            if (--saving === 0) startup.val = confirmed;
        },
        async (error) => {
            if (--saving === 0) {
                startup.val = confirmed;
                await readStartup();
            }
            throw error;
        }
    );
};
