/**
 * Building blocks for the Automation section: its Overview and each system's automation page.
 *
 * An automation is an "automation <system>" toggle cheat; its picks are cheatConfig.automation[system]. The game
 * lists them in readComputed("automation", "list"); core/automations.js has what each entry holds.
 *
 * Everything these pages do with the game and the config file runs as steps in one queue, one at a time, in the order
 * the player asked: item saves, automation switches, startup changes, bulk actions and the pages' reads. Nothing runs
 * alongside anything else, so each step's own read-back is the truth when it lands. The pages keep what the game
 * accepted (its last read, or a change it took) apart from what the player clicked or typed: a click shows over the
 * accepted state until its step ends, and a step sends only the accepted state plus its own change.
 *
 * The plug-in API, for a system's automation tab:
 *
 *   const automation = van.state(null);                     // the system's entry from readAutomations()
 *   const picks = createAutomationPicks("sneaking", { entry: automation, afterSave: tab.afterSave });
 *       Its items, cheatConfig.automation.sneaking. Each save is a step: it sends the accepted list plus its own
 *       change to the game, then the file, and reads back what the game holds. It never starts the automation: only
 *       the automation's own switch does (Lumi, 2026-12-27).
 *       Returns { get(id), sync(entries), set(id, patch, onLate), setAll(ids, on, onLate), resave(onLate),
 *       fileBehind() }.
 *   pickThings({ picks, tab })                               // the items as tiles (automationPress.js)
 *   AutomationRow({ entry: automation, onSwitched: load })   // the system's own switch and status line
 *   const load = () => run(() => inTurn(async () => {        // a page's read is a step too (run: useAccountLoad)
 *       const [list, config] = await Promise.all([readAutomations(), readConfig()]);   // direct reads only
 *       showAutomation(automation, list.find(({ cheat }) => cheat === CHEAT) ?? null);
 *       picks.sync(config.cheatConfig.automation.sneaking);   // the accepted list; queued edits still show
 *       error.val = null;                                    // the newest read worked: an older failure goes
 *   }, waiting.onLate));   // waiting = useStillWaiting(): said on the page's line (waiting.over), not as a failure
 *   switchAutomation(cheat, on, onLate), switchAll(on, entryOf, onLate, only)   // for buttons
 *
 * Inside a step, call the game and the file directly (readAutomations, readComputed, fetchConfig, ...): never await
 * inTurn, switchAutomation, switchAll or a page's queued load, which would wait for the step itself and hold the queue
 * for good. A step still waiting for the game after `steps.timeoutMs` calls its `onLate(notice)`: the
 * caller says the notice where the step's outcome will show, and the outcome replaces it when it comes.
 */

import van from "../../../vendor/van-1.6.0.js";
import { getNumberInputLiveRaw, setNumberInputValue } from "../../NumberInput.js";
import {
    executeCheatAction,
    fetchConfig,
    inConfigTurn,
    readComputed,
    saveConfigFile,
    updateSessionConfig,
} from "../../../services/api.js";
import { saveFailureReason, useAutoSave } from "./autoSave.js";
import { allOnOf, hasThings } from "./automationThings.js";
import { AccountRow } from "./components/AccountRow.js";
import { ActionButton } from "./components/ActionButton.js";
import { joinClasses, useWriteStatus } from "./accountShared.js";
import { noCommas } from "../../../utils/numberFormat.js";
import { AllToTool } from "./BulkActionBar.js";
import { onScreen } from "../../../state/onScreen.js";
import { useAccountLoad } from "./accountLoadPolicy.js";
import { Said, announce, useSaid } from "../../inPlace.js";
import { isSearching, shownBySearch } from "../../../menu/pageSearch.js";

const { div, input, label, span } = van.tags;

/** Every automation, with its status while it runs. A direct read: inside a step it gives the settled answer. */
export const readAutomations = () => readComputed("automation", "list");

// The config file lacks a setting the pages saved that the game holds: a file save failed after the game took the
// change. It is one file, so any save that works writes it all again; the pages' reads (readConfig) and saves keep this
// up to date.
const fileBehind = van.state(false);
// What a page says of it. It follows the saves that ended, so it doesn't come and go with each one that works.
const fileBehindSaid = van.state(false);
/** The notice that the config file lacks a save, for a page's top line; `retry` says what saves it again there. */
export const fileBehindNotice = (retry) => ({
    get val() {
        return fileBehindSaid.val ? { kind: "failed", text: `Not saved to the config file. ${retry}` } : null;
    },
});

/** Read the config, and whether the file holds every setting the pages saved that the game does (also after a reload). */
export const readConfig = async () => {
    const config = await fetchConfig();
    fileBehind.val = fileBehindSaid.val = config.unsavedSettings.length > 0;
    return config;
};

/**
 * How long a step may wait for the game before its caller is told it is still waiting (`timeoutMs`), and how often an
 * open page reads a running automation again (`liveMs`, see readWhileRunning).
 */
export const steps = { timeoutMs: 30000, liveMs: 3000 };

let queue = Promise.resolve();

/**
 * Run `task` as the next step in the pages' one queue; resolves or rejects with it, however long that takes (each API
 * call gives up after `requestLimit.timeoutMs`, but a step can make several). The next step waits for it to end, so a
 * late answer can't land after a newer change. `onLate(notice)`, when given, is called once if the step hasn't ended `steps.timeoutMs` after it was
 * asked for (waiting behind an earlier step counts), and `onLate(null)` once that late step ends: a notice only, which
 * the step's own outcome replaces.
 */
export const inTurn = (task, onLate = null) => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    if (onLate) {
        const stop = deadline(onLate);
        run.then(stop, stop);
    }
    return run;
};

// Calls `onLate(notice)` once `steps.timeoutMs` from now, unless the returned stop comes first; a stop after it calls
// `onLate(null)`.
const deadline = (onLate) => {
    let late = false;
    const timer = setTimeout(() => {
        late = true;
        onLate("still waiting for the game"); // short, so it fits beside a field in two lines
    }, steps.timeoutMs);
    return () => {
        clearTimeout(timer);
        if (late) onLate(null);
    };
};

/**
 * While one of `nodes` is on screen (its page and tab open, the window shown) and `running()`, read the page again every
 * `steps.liveMs` (#214), so what the automation holds, its goal and the rows follow the game without Refresh. `read` is
 * a step's direct reads that says its own failure; it is queued like every other step, so it lands after every save
 * asked for before it, and a field the player is typing in keeps its text (the picks' and settings' show). One at a
 * time, and none while `busy()` (the page's own read is running).
 */
export const readWhileRunning = ({ nodes, running, busy, read }) => {
    let reading = false;
    const wanted = () => running() && onScreen() && nodes.some((node) => node.offsetParent);
    // ponytail: never cleared; a page's pane is kept for the session, and a hidden one skips every tick.
    setInterval(() => {
        if (reading || busy() || !wanted()) return;
        reading = true;
        // Asked again when its turn comes: the page may have been left while a save held the queue.
        void inTurn(() => (wanted() ? read() : undefined))
            .catch(() => {})
            .finally(() => (reading = false));
    }, steps.liveMs);
};

/**
 * One place on a page that says when its steps are still waiting for the game: pass `onLate` to each step's queued
 * call. `over(said)` is a said state for Said: the notice while any of those steps is still late, else `said`.
 */
export const useStillWaiting = () => {
    const notice = van.state(null);
    let late = 0; // steps that raised the notice and haven't ended
    const onLate = (text) => {
        if (text !== null) {
            late++;
            notice.val = text;
        } else if (--late === 0) notice.val = null;
    };
    const over = (said) => ({
        get val() {
            return notice.val === null ? said.val : { kind: "waiting", text: notice.val };
        },
    });
    return { notice, onLate, over };
};

// The server merges what a save sends into the rest of the file, so only the startup list is read and written back,
// in the config's turn: a restore or a Settings save can't land between the read and the write and be undone (#465).
const changeStartup = (cheat, on) =>
    inConfigTurn(async () => {
        const { startupCheats = [] } = await fetchConfig();
        if (startupCheats.includes(cheat) === on) return;
        await saveConfigFile({
            startupCheats: on ? [...startupCheats, cheat] : startupCheats.filter((command) => command !== cheat),
        });
    });

// An automation's entry state -> what the game last said about it (`accepted`), the clicks on its switch whose step
// hasn't ended (`clicks`), and what came with its being on (`why`: "with all 30 switched on" by its own switch, "since a
// bonus was switched on" by the Ballot's) until the player uses its own switch or a read finds it off; the entry shows
// the newest click over the accepted entry.
const switches = new WeakMap();
const WITH_ALL = "with all";
const switchesOf = (entry) => {
    if (!switches.has(entry)) switches.set(entry, { accepted: entry.val, clicks: [], why: null });
    return switches.get(entry);
};
const redraw = (entry) => {
    const { accepted, clicks } = switchesOf(entry);
    entry.val = clicks.length && accepted ? { ...accepted, on: clicks[clicks.length - 1].on } : accepted;
};

// How many of its things are on, in all its lists; none while the game can't say.
const countOf = (picks) => (picks ?? []).reduce((n, { on }) => n + on, 0);
// The ones the player picks from: Gaming counts its settings' switches beside its upgrades.
const pickedIn = ({ cheat, picks }) =>
    countOf(cheat === "automation gaming" ? picks?.filter(({ what }) => what !== "switch") : picks);

/** Show a read of an automation's entry; a click on its switch whose step hasn't ended still shows over it. */
export const showAutomation = (entry, found) => {
    const known = switchesOf(entry);
    known.accepted = found;
    // How many of its things are on, against the first read after they were to go on with it (`marked`): another page may
    // have switched some since, so what was said of that no longer holds.
    const count = countOf(found?.picks);
    known.marked ??= count;
    if (!found?.on || (count < known.marked && known.why?.startsWith(WITH_ALL))) known.why = null;
    if (count > known.marked && known.onFilled) {
        known.onFilled();
        known.onFilled = null;
    }
    redraw(entry);
};

// Run the cheat. With `entry`, the game's answer is what the entry accepts until a read; a cheat that failed may have
// switched before it failed, so its state is not known (`on: null`) until a read.
const toggle = async (cheat, on, entry) => {
    let answer = null;
    try {
        await executeCheatAction(cheat, on);
        answer = on;
    } finally {
        const known = entry && switchesOf(entry);
        if (known?.accepted) {
            known.accepted = { ...known.accepted, on: answer };
            redraw(entry);
        }
    }
};

// `startup` false (an automation that can't start at launch, its entry's `startup`): never in the startup cheats.
// Every caller is a press of the player's that says on or off: turned on with none of its things on, they all go on too.
// Resolves to whether they did.
const switchNow = async (cheat, on, entry = null, startup = true) => {
    await toggle(cheat, on, entry);
    await changeStartup(cheat, on && startup);
    return on && (await switchThingsOn(cheat, entry));
};

// The picks and settings of the pages that are open, by their key in cheatConfig.automation: each takes what
// switchThingsOn saved in the same step, or the page's next save would send its list from before; or it forgets its own
// while nobody knows what the game holds, so no save sends that until a read.
const holders = new Map(); // key -> Set of their { sync, forget }
const holdBy = (key, holder) => holders.set(key, (holders.get(key) ?? new Set()).add(holder));

// All of an automation's things on, in one save, as Enable all does it (automationThings.js says which and which
// automations not); nothing while at least one is on. It runs inside the step that turned the automation on.
const switchThingsOn = async (cheat, entry = null) => {
    if (!hasThings(cheat)) return false;
    try {
        const config = await readConfig();
        if (!config.gameRead) throw new Error(GAME_NOT_READ);
        const all = await allOnOf(cheat, config.cheatConfig.automation, (list, ids) =>
            toConfig(
                withEdits(
                    heldList(list),
                    ids.map((id) => [id, { on: true }])
                )
            )
        );
        if (!all) return false;
        fileBehind.val = true; // as for the picks: from here on the game may hold what the file doesn't
        const keys = Object.keys(all.settings);
        const each = (act) => keys.forEach((key) => holders.get(key)?.forEach((holder) => act(holder, key)));
        await sendToGame(["automation"], all.settings).catch(async (error) => {
            if (!error.unknown) throw error;
            // No answer, so the game may have taken it: what it holds now says.
            const read = await readConfig().catch(() => null);
            if (!read?.gameRead) {
                each(({ forget }) => forget());
                throw Object.assign(error, { message: `It's on. What is on in it isn't known: ${error.message}` });
            }
            const held = read.cheatConfig.automation;
            each(({ sync }, key) => sync(held[key]));
            if (await allOnOf(cheat, held, (list) => list)) throw Object.assign(error, { unknown: false });
            fileBehind.val = true;
        });
        each(({ sync }, key) => sync(all.settings[key]));
        const many = `${all.count.toLocaleString("en-US")} switched on`;
        if (entry) Object.assign(switchesOf(entry), { why: `${WITH_ALL} ${many}`, marked: null });
        announce(`All ${many}`);
        await sendToFile(["automation"], all.settings);
        fileBehind.val = fileBehindSaid.val = false;
        return true;
    } catch (error) {
        if (entry) switchesOf(entry).marked = null;
        if (!error.fileOnly && !error.unknown) error.message = `It's on, but nothing in it is: ${error.message}`;
        throw Object.assign(error, { isOn: true });
    }
};

/**
 * An automation the player switched elsewhere (a pinned cheat's row, a pin in the game's bar), which runs or stopped
 * already: the rest of what its own switch does, whether it starts with the game and its things. Only while the game has
 * it that way: a newer press does its own part, and any page can put the menu in a frame and say a pin was pressed.
 */
export const switchedOutside = (cheat, on) =>
    inTurn(async () => {
        const isSo = async () => (await findAutomation(cheat))?.on === on;
        const notSaved = () => {
            throw new Error(`It's ${on ? "on" : "off"} now, but couldn't be saved.`);
        };
        if (!(await isSo().catch(notSaved))) return false;
        try {
            await changeStartup(cheat, on).catch(notSaved);
            return on && (await switchThingsOn(cheat));
        } catch (error) {
            if (await isSo().catch(() => true)) throw error;
            return false;
        }
    });

const findAutomation = async (cheat) =>
    (await readAutomations()).find((automation) => automation.cheat === cheat) ?? null;

/**
 * Turn an automation on or off, now and at every start; `startup` as its entry says it (false: never at start). With
 * `entry` (a state, as AutomationRow's) the game's answer shows there before any read.
 */
export const switchAutomation = (cheat, on, onLate = null, startup = true, entry = null) =>
    inTurn(() => switchNow(cheat, on, entry, startup), onLate);

/**
 * A press on an automation's own switch: what the player asked for shows in `entry` until its step ends, then what the
 * game answered, or a newer press.
 */
export const pressAutomation = (entry, on, onLate = null) => {
    const { cheat } = entry.val;
    const known = switchesOf(entry);
    known.why = null; // the player's own choice now
    const click = { on };
    known.clicks.push(click);
    redraw(entry);
    return inTurn(() => {
        known.why = null; // an item's save queued before this click may have set it again
        return switchNow(cheat, on, entry, entry.val.startup).finally(() => {
            known.clicks.splice(known.clicks.indexOf(click), 1);
            redraw(entry);
        });
    }, onLate);
};

/**
 * Switch every automation on or off, now and at every start: those off now or at start (a startup save that failed,
 * say) for on, those on now or at start for off. Decided when the step runs, after every switch asked for before it.
 * One that fails doesn't stop the rest; the first failure is thrown once all were tried. `entryOf(cheat)` gives the
 * entry state a page shows for an automation, so it shows the game's answer even if the page's read after it fails.
 * `only`: the cheats a question named (Disable all's), so one switched on after the answer is left running.
 */
export const switchAll = (on, entryOf = () => null, onLate = null, only = null) =>
    inTurn(async () => {
        const [automations, { startupCheats = [] }] = await Promise.all([readAutomations(), fetchConfig()]);
        let failure = null;
        for (const { cheat, on: running, startup } of automations) {
            if (only && !only.includes(cheat)) continue;
            if (running === on && startupCheats.includes(cheat) === (on && startup)) continue;
            await switchNow(cheat, on, entryOf(cheat), startup).catch((error) => (failure ??= error));
        }
        if (failure) throw failure;
    }, onLate);

/**
 * One row per automation: its name, what it is doing, and its switch. `entry` is a state holding the game's
 * entry; `onSwitched(withThings)` reads it back after a switch (queue it: it then reads what the switch did), with true
 * when its things went on with it. `what` ends the switch's name for screen readers ("Refinery automation", "Ballot &
 * Meritocracy bonuses"). `art`: its picture, before its name. `picked()`: how many things its line says are picked while it
 * is off, where the page counts otherwise than the game (Talents, a character at a time).
 */
export const AutomationRow = ({
    entry,
    onSwitched = null,
    what = "automation",
    art = null,
    picked: countPicked = () => pickedIn(entry.val),
}) => {
    const { status, run } = useWriteStatus();
    const said = useSaid();
    // The notice while any of this row's clicks still waits for the game; then the newest outcome shows.
    const late = useStillWaiting();
    const name = () => entry.val.label ?? entry.val.cheat;
    const checkbox = input({
        type: "checkbox",
        role: "switch",
        "aria-label": () => `${name()} ${what}`,
        checked: () => entry.val.on,
        onchange: (e) => {
            const on = e.target.checked;
            said.clear(); // a new try: the last failure goes
            // Clicks finish in the order they were made, so the newest click's outcome is the one left showing.
            void run(
                async () => {
                    let failed = false;
                    let withThings = false;
                    try {
                        withThings = await pressAutomation(entry, on, late.onLate);
                    } catch (error) {
                        failed = true;
                        throw error;
                    } finally {
                        // A failed read-back doesn't hide why the switch failed.
                        await Promise.resolve(onSwitched?.(withThings)).catch((readError) => {
                            if (!failed) throw readError;
                        });
                    }
                },
                {
                    onSuccess: () => said.clear(),
                    onError: (caught) => {
                        said.say("failed", caught.message);
                        // "Nothing in it is on" goes with the first thing the player then switches on.
                        switchesOf(entry).onFilled = caught.isOn ? () => said.clear() : null;
                    },
                }
            ).then(() => (checkbox.checked = Boolean(entry.val.on)));
        },
    });
    const doing = () => {
        const { on, status: said, whenOff } = entry.val;
        if (!on) {
            // Picking things starts nothing: said here, so nobody wonders why (#412).
            const picked = countPicked();
            if (picked) return `Off. ${picked.toLocaleString("en-US")} picked, turn it on to start.`;
            return whenOff ? `Off. ${whenOff}` : "Off";
        }
        // Switched on with all its things (or by a Ballot bonus): say so, so it isn't a surprise.
        const { why } = switchesOf(entry);
        if (why) return said ? `On, ${why}. ${said}` : `On, ${why}`;
        return said ?? "On";
    };
    // What it's doing, and what went wrong; red only while it fails now, waiting is as grey as the rest.
    const line = () => {
        const { on, error, failed } = entry.val;
        // Not knowing whether it runs comes first: an older tick error says nothing about that.
        if (on === null) return span("Unknown: press Refresh");
        const now = String(doing());
        if (on && failed && failed === now) return span({ class: "is-failed" }, now);
        // A tick's error stays until the automation does something again or is switched on again, so it follows what
        // it's doing instead of hiding it (Lumi 2026-12-05: one Open Gift error hid "Saving for Fun Gifts", and Bubba looked stuck).
        const trouble = failed ?? error;
        if (!trouble) return span(now);
        return span(
            `${now.replace(/\.$/, "")}. `,
            span({ class: failed ? "is-failed" : "" }, `Last error: ${trouble}`)
        );
    };
    const row = AccountRow({
        rowClass: joinClasses("automation-row", art && "has-art"),
        status,
        info: div(
            { class: "account-row__name-group" },
            span({ class: "account-row__name" }, name),
            // Not a live region: it follows the game every few seconds (readWhileRunning). Failures are said in Said.
            span({ class: "automation-row__status" }, line),
            Said({ said: late.over(said.said), className: "said--line", kinds: ["failed", "waiting"] })
        ),
        controls: switchLabel(checkbox),
    });
    if (art) row.insertBefore(art, row.children[0]);
    return row;
};

// The setting at `path` in cheatConfig (["automation", "refinery"]), as a part of it to send, and as read from it.
const configPart = (path, value) => path.reduceRight((part, key) => ({ [key]: part }), value);
const configAt = (cheatConfig, path) => path.reduce((node, key) => node?.[key], cheatConfig);

// Send the setting at `path` to the game, then to the config file. A failure only at the file is marked
// `fileOnly`: the game has the value.
const sendToGame = async (path, value) => {
    // No answer at all (not a refusal): whether the game took it is unknown.
    const result = await updateSessionConfig({ cheatConfig: configPart(path, value) }).catch((error) => {
        throw Object.assign(error, { unknown: true });
    });
    if (result.message !== "Configuration updated successfully")
        throw new Error(result.details || result.message || "The game didn't take the change");
};
const sendToFile = (path, value) =>
    saveConfigFile({ cheatConfig: configPart(path, value) }).catch((error) => {
        throw Object.assign(new Error(`in the game, but not saved to the file: ${error.message}`), { fileOnly: true });
    });

// A save before the first read of what the game holds would replace it with the page's empty start.
const NOT_READ = "not read from the game yet: press Refresh";
const GAME_NOT_READ = "the game didn't answer with its settings: press Refresh";

// The page's own read at the end of a save step (direct reads only: it runs inside the step), so its levels, costs
// and status lines follow the save. Its failure is the page's to say, even one thrown at once; the save's outcome
// stands.
const readAfter = (afterSave) =>
    Promise.resolve()
        .then(() => afterSave?.())
        .catch(() => {});

// A list of picks as the config has it -> id -> { on, stopAt, ... }; the same with `edits` ([id, patch]) on top; and back.
const heldList = (held) =>
    new Map(held.map(({ id, on, stopAt = null, ...fields }) => [String(id), { ...fields, on: Boolean(on), stopAt }]));
const withEdits = (list, edits) => {
    const next = new Map(list);
    for (const [id, patch] of edits) next.set(id, { on: false, stopAt: null, ...next.get(id), ...patch });
    return next;
};
// Switched-off items stay while they carry a setting (a stop-at, Save for it, ...), so it survives. A setting that is
// null is the default, so it is left out.
const toConfig = (list) =>
    [...list]
        .map(([id, { on, ...fields }]) => ({
            id,
            on,
            ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null && value !== undefined)),
        }))
        .filter((item) => item.on || Object.keys(item).length > 2);

/**
 * A system's saved picks, cheatConfig.automation[group]: one { id, on, stopAt? } per item, plus any other setting the
 * system keeps per item (save, payWith, ...; null or missing is its default). What the game accepted (the
 * last read of the list, or a list it took) is kept apart from the edits still queued; each row shows the accepted item
 * with its queued edits on top. An edit queues a step that sends the accepted list plus only that edit to the game,
 * then the file, then reads back what the game holds: a taken edit joins the accepted list, a refused one is dropped,
 * and a read that works replaces the list. An edit never starts the automation or puts it in the startup cheats: only its
 * own switch does (Lumi, 2026-12-27; items clicked on to try them had Shops buying). `entry` is the automation's (a
 * state, for its AutomationRow, which says what is picked while it is off). With `afterSave`, the step ends with that
 * read of the page (see readAfter), saves and bulk saves alike. `path` puts the list elsewhere in cheatConfig
 * (["wide", "votebonus"]). `cheat` is for the Ballot, whose list belongs to a cheat that isn't an automation: an edit that
 * switches an item on first turns that cheat on (now and at start; the list isn't sent when that fails), and its line
 * says `item` did.
 * `fromConfig(held)` turns what the config holds into the list, on every read (a page's sync and a save's read-back):
 * Ballot & Meritocracy's "all" into each id. `forConfig(list)` is the way back, where the config has another shape
 * (Talents' numbers per character).
 */
export const createAutomationPicks = (
    group,
    {
        cheat = null,
        entry = null,
        afterSave = null,
        item = "",
        path = ["automation", group],
        editedInGame = false,
        fromConfig = (held) => held,
        forConfig = (list) => list,
    } = {}
) => {
    const items = new Map(); // id -> the states its row shows
    let accepted = new Map(); // id -> { on, stopAt }: what the game holds, as far as the page knows
    const queued = []; // [id, patch] of the edits whose step hasn't ended, oldest first
    let synced = false; // a read of the list has landed: before it, a save would send a list without the saved items

    const get = (id) => {
        if (!items.has(id))
            items.set(id, {
                on: van.state(false),
                stopAt: van.state(null),
                draft: van.state(""),
                fields: new Map(), // a setting beside the stop-at (save, payWith, ...) -> its state
            });
        return items.get(id);
    };
    /** The state of an item's other setting (`field` of its entry; null when the entry has none). */
    const field = (id, name) => {
        const { fields } = get(id);
        if (!fields.has(name)) fields.set(name, van.state(withEdits(accepted, queued).get(id)?.[name] ?? null));
        return fields.get(name);
    };

    // Show the accepted list with the queued edits on top. A field showing other text than the value it replaces
    // holds the player's typing: it stays.
    const show = () => {
        const shown = withEdits(accepted, queued);
        for (const id of shown.keys()) get(id);
        for (const [id, item] of items) {
            const untouched = (getNumberInputLiveRaw(item.draft) ?? item.draft.val) === valueText(item.stopAt.val);
            item.on.val = Boolean(shown.get(id)?.on);
            item.stopAt.val = shown.get(id)?.stopAt ?? null;
            for (const [name, state] of item.fields) state.val = shown.get(id)?.[name] ?? null;
            if (untouched) showStopAt(item);
        }
    };

    /** Take a read of the list (a step's, so it is newer than every step before it) as what the game holds. */
    const sync = (held) => {
        synced = true;
        accepted = heldList(fromConfig(held));
        show();
    };
    if (path[0] === "automation") holdBy(path[1], { sync, forget: () => (synced = false) });

    // Show `patches` ([id, { on } or { stopAt }]) and queue the step that saves them onto the accepted list.
    const save = (patches, onLate) => {
        const mine = patches.map(([id, patch]) => [id, patch]); // this step's own entries in `queued`
        queued.push(...mine);
        show();
        const switched = patches.filter(([, patch]) => patch.on).map(([id]) => id);
        return inTurn(async () => {
            if (!synced) {
                for (const edit of mine) queued.splice(queued.indexOf(edit), 1);
                show();
                throw new Error(NOT_READ);
            }
            let failure = null;
            let next;
            let list;
            try {
                // Market cards can change the list without going through this page's queue.
                // Apply only this edit to a fresh game read, never to the server's fallback.
                if (editedInGame) {
                    const read = await readConfig();
                    const held = configAt(read.cheatConfig, path);
                    if (!read.gameRead || !Array.isArray(held))
                        throw new Error("Couldn't read the marks from the game. Try again.");
                    sync(held);
                }
                next = withEdits(accepted, patches);
                // The cheat goes on, now and at start, before the list is saved: a step cut short then never leaves an
                // item picked with its cheat off, and the same click finishes it. A switch the player clicks after the
                // item still wins, as it queues after this step.
                if (cheat && switched.length) {
                    if (entry && !entry.val?.on) switchesOf(entry).why = `since ${item} was switched on`;
                    await toggle(cheat, true, entry);
                    await changeStartup(cheat, true);
                }
                list = forConfig(toConfig(next));
                // From here until the file is written, the game may hold what the file doesn't: even a failed answer
                // can come after the game applied the list. Enter on the same value then saves it again.
                fileBehind.val = true;
                await sendToGame(path, list);
                accepted = next;
                if (entry && switched.length) switchesOf(entry).onFilled?.();
                // "With all 30 switched on" ends with the first one switched off.
                if (entry && patches.some(([, { on }]) => on === false) && switchesOf(entry).why?.startsWith(WITH_ALL))
                    switchesOf(entry).why = null;
                await sendToFile(path, list);
                fileBehind.val = false;
            } catch (error) {
                failure = error;
            }
            // This step's edits are settled: a taken one is in the accepted list, a refused one goes. Then read back
            // what the game holds; if that read fails, the accepted list stands.
            for (const edit of mine) queued.splice(queued.indexOf(edit), 1);
            const before = accepted;
            const read = await readConfig().catch(() => null);
            if (!read) fileBehindSaid.val = fileBehind.val;
            const held = read && configAt(read.cheatConfig, path);
            if (held) sync(held);
            // The game didn't answer the save, so it may or may not have taken it, and the game itself couldn't be
            // read back (no read, or only the server's copy): until a read of the game, a save would send a list the
            // game may no longer hold.
            if (failure?.unknown && !read?.gameRead) synced = false;
            // A read of the game is the truth, even after a failed save (the game may have applied it before its
            // answer failed). A read that couldn't reach the game is the server's copy, which takes an edit before
            // the game does: there a refused edit stays refused.
            if (held && before !== next && !read.gameRead)
                for (const [id] of patches) before.has(id) ? accepted.set(id, before.get(id)) : accepted.delete(id);
            show();
            // The game runs none of the items: its row doesn't say an item switched it on.
            if (cheat && entry && switched.length && !switched.some((id) => accepted.get(id)?.on))
                switchesOf(entry).why = null;
            // Several switched one after another: the last one's step reads the page for all of them.
            const refreshed = queued.length ? null : await readAfter(afterSave);
            // Either read can confirm a lost answer. Only trust the game itself, never the server's fallback.
            const confirmed = refreshed?.gameRead ? refreshed : read;
            if (failure?.unknown && confirmed?.gameRead && list) {
                const actual = configAt(confirmed.cheatConfig, path);
                if (JSON.stringify(actual) === JSON.stringify(list)) {
                    if (!confirmed.unsavedSettings.includes(path.join("."))) return;
                    throw Object.assign(new Error("in the game, but not saved to the file"), { fileOnly: true });
                }
            }
            if (failure) throw failure;
        }, onLate);
    };

    /** Change one item's fields (`patch`: { on } or { stopAt }). `onLate` as for inTurn. */
    const set = (id, patch, onLate = null) => save([[id, patch]], onLate);
    // How many bulk changes of each item's switch ("on") or pick have been asked for, so a row's switch or pick
    // clicked before one can tell.
    const bulkAsks = new Map();
    const askedAll = (ids, name) => {
        for (const id of ids) bulkAsks.set(`${name}:${id}`, (bulkAsks.get(`${name}:${id}`) ?? 0) + 1);
    };
    /** Switch every item in `ids` on or off with one save. */
    const setAll = (ids, on, onLate = null) => {
        askedAll(ids, "on");
        return save(
            ids.map((id) => [id, { on }]),
            onLate
        );
    };
    /** Give every item in `ids` the same value of its other setting `name` (a pick: pay with), with one save. */
    const setFieldAll = (ids, name, value, onLate = null) =>
        save(
            ids.map((id) => [id, { [name]: value }]),
            onLate
        );
    /** Send the list again: after a file save failed, the field's Enter retries it. */
    const resave = (onLate = null) => save([], onLate);

    return {
        get,
        field,
        sync,
        set,
        setAll,
        setFieldAll,
        resave,
        fileBehind: () => fileBehind.val,
        bulkAsks: (id, name = "on") => bulkAsks.get(`${name}:${id}`) ?? 0,
        askedAll,
    };
};

/**
 * A system-wide setting kept beside its picks, cheatConfig.automation[key]: a number (index null), or a list of
 * numbers by index (one per currency, say; a gap is the game's default). Its saves are steps like the picks': each
 * sends what the game accepted plus its own change to the game, then the file, reads back what the game holds, and
 * ends with `afterSave` (see readAfter). Returns { get(index), sync(held), set(index, value, onLate), resave(onLate),
 * fileBehind() }; get(index) is { value, draft }, the states its field shows.
 */
export const createAutomationSetting = (key, { afterSave = null } = {}) => {
    let accepted = null; // what the game holds, as far as the page knows
    const queued = []; // [index, value] of the edits whose step hasn't ended, oldest first
    let synced = false; // as for the picks: before a read, a save would overwrite what the game holds
    const fields = new Map(); // index -> { value, draft }

    const at = (whole, index) => (index === null ? whole : whole?.[index]) ?? null;
    const withEdits = (whole, edits) =>
        edits.reduce(
            (next, [index, value]) => (index === null ? value : Object.assign([...(next ?? [])], { [index]: value })),
            whole
        );

    const show = () => {
        const shown = withEdits(accepted, queued);
        for (const [index, field] of fields) {
            const untouched = (getNumberInputLiveRaw(field.draft) ?? field.draft.val) === valueText(field.value.val);
            field.value.val = at(shown, index);
            if (untouched) setNumberInputValue(field.draft, valueText(field.value.val));
        }
    };
    const get = (index = null) => {
        if (!fields.has(index)) {
            fields.set(index, { value: van.state(null), draft: van.state("") });
            show();
        }
        return fields.get(index);
    };
    /** Take a read of the setting (a step's) as what the game holds. */
    const sync = (held) => {
        synced = true;
        accepted = held ?? null;
        show();
    };
    holdBy(key, { sync, forget: () => (synced = false) });

    const save = (edits, onLate) => {
        const mine = [...edits];
        queued.push(...mine);
        show();
        return inTurn(async () => {
            if (!synced) {
                for (const edit of mine) queued.splice(queued.indexOf(edit), 1);
                show();
                throw new Error(NOT_READ);
            }
            let failure = null;
            const next = withEdits(accepted, edits);
            try {
                fileBehind.val = true; // as for the picks: the game may hold what the file doesn't
                await sendToGame(["automation", key], next);
                accepted = next;
                await sendToFile(["automation", key], next);
                fileBehind.val = false;
            } catch (error) {
                failure = error;
            }
            for (const edit of mine) queued.splice(queued.indexOf(edit), 1);
            // As for the picks: a read of the game is the truth; the server's copy took a refused edit before the
            // game did, so there a refused edit stays refused.
            const read = await readConfig().catch(() => null);
            if (!read) fileBehindSaid.val = fileBehind.val;
            if (read && (read.gameRead || accepted === next)) accepted = read.cheatConfig.automation[key] ?? accepted;
            // As for the picks: an unanswered save without a read of the game leaves the game unknown until one.
            if (failure?.unknown && !read?.gameRead) synced = false;
            show();
            await readAfter(afterSave);
            if (failure) throw failure;
        }, onLate);
    };

    return {
        get,
        sync,
        set: (index, value, onLate = null) => save([[index, value]], onLate),
        resave: (onLate = null) => save([], onLate),
        fileBehind: () => fileBehind.val,
    };
};

const valueText = (value) => (value === null ? "" : String(value));
/** Put an item's saved stop-at back in its field ("" is no limit). */
const showStopAt = (item) => setNumberInputValue(item.draft, valueText(item.stopAt.val));

/** An item's typed stop-at as the number to save, null for none; throws the reason one can't be saved. */
export const parseStopAt = (raw) => {
    const text = noCommas(raw).trim();
    if (text === "") return null;
    // A number too big to store exactly would be saved as a different one.
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)))
        throw new Error("a whole number, or empty for no limit");
    return Number(text);
};

/**
 * The save state of a row whose number field saves on Enter or on leaving it. `value` is the state the field shows
 * once saved, `draft` its NumberInput's; `parse(typed)` gives the value to save or throws the reason, `write(next)`
 * saves it, and `resave()` sends it again while `fileBehind()`. The field's writes and the row's other writes
 * (`other(task)`: a switch, a pick) share one save state and take turns in the order the player made them, so what it
 * shows is the newest one's outcome; a failure of the field stays over the ✓ of another write (that write doesn't
 * save the field's value, as a Reset button would). `other(task, "switch")` is for a control that says its own outcome
 * (StateSwitch): the field's state then says none of it. Returns { save, other, status, reason, late }: `late` is the
 * notice that one of its writes still waits for the game, null for none.
 */
export const useQueuedField = ({ value, draft, parse, write, resave, fileBehind }) => {
    const showValue = () => setNumberInputValue(draft, valueText(value.val));
    let fileOnly = null; // the reason shown for the row's last failure that was only at the file
    // The notice while any of this row's writes still waits for the game, counted from the player's commit: a write
    // waiting its turn behind the row's earlier one is waiting too. Then the newest outcome shows.
    const late = useStillWaiting();
    // The commits not yet taken by a save, oldest first, each with its deadline's stop. The row's save takes the
    // newest one waiting, so older ones end there.
    let waitingCommits = [];
    const track = (task, stop) => () =>
        task()
            .catch((error) => {
                if (error.fileOnly) fileOnly = saveFailureReason(error);
                throw error;
            })
            .finally(stop);
    const save = useAutoSave({
        // The draft as the player committed it, with a deadline from that moment.
        capture: () => {
            const commit = { typed: getNumberInputLiveRaw(draft) ?? draft.val, stop: deadline(late.onLate) };
            waitingCommits.push(commit);
            return commit;
        },
        prepare: (commit) => {
            // Without a commit (leaving for the row's switch only checks the draft), the draft as it is now.
            let stop = () => {};
            if (commit) {
                const taken = waitingCommits.indexOf(commit);
                waitingCommits.slice(0, taken).forEach((older) => older.stop());
                waitingCommits = waitingCommits.slice(taken + 1);
                stop = commit.stop;
            }
            const typed = commit?.typed ?? getNumberInputLiveRaw(draft) ?? draft.val;
            // A value typed after this commit, while it waited its turn, stays in the field for the save after it.
            const stillTyped = () => (getNumberInputLiveRaw(draft) ?? draft.val) === typed;
            try {
                const next = parse(typed);
                if (next === value.val) {
                    if (stillTyped()) showValue();
                    // The game has it but the file may not: Enter saves it again.
                    if (fileBehind()) return { write: track(() => resave(), stop) };
                    stop();
                    return { unchanged: true };
                }
                return { write: track(() => write(next).finally(() => stillTyped() && showValue()), stop) };
            } catch (error) {
                stop();
                throw error;
            }
        },
        // Escape: commits still waiting won't save.
        revert: () => {
            waitingCommits.forEach((commit) => commit.stop());
            waitingCommits = [];
            showValue();
        },
    });
    const other = (task, by = "toggle") => save.run(track(task, deadline(late.onLate)), by);

    // A save still waiting for the game says so. A failure only at the file goes once a later save writes the file.
    const waiting = () => late.notice.val !== null;
    const status = {
        get val() {
            if (waiting()) return "loading"; // a wait isn't a failure: it keeps the saving look
            const shown = save.status.val === "error" && save.reason.val === fileOnly;
            return shown && !fileBehind() ? null : save.status.val;
        },
    };
    const reason = {
        get val() {
            return waiting() ? late.notice.val : save.reason.val;
        },
    };
    return { save, other, status, reason, late: late.notice };
};

/** A queued field's − and +: they move its draft by `delta`, within `min` to `max`. */
export const stepBy = ({ draft, parse, min = 0, max = Infinity }, delta) => {
    let current;
    try {
        current = parse(getNumberInputLiveRaw(draft) ?? draft.val);
    } catch {
        return; // a draft that isn't a number yet: the steppers wait for one
    }
    if (current === null && delta < 0) return;
    const next = Math.round(((current ?? 0) + delta) * 10) / 10;
    setNumberInputValue(draft, String(Math.min(max, Math.max(min, next))));
};

/**
 * A step picker whose saves take turns: the step pressed last shows at once, so a press back to the step before it, while
 * the first one still saves, is a press too and wins. Once the last save ends, what the game holds shows. `shown` is
 * that, `save(next)` saves a step (it never rejects). Returns a StepPicker's { picked, onPick }.
 */
export const lastPressWins = (shown, save) => {
    const pressed = van.state(null); // { value }: the step pressed last, while its save waits or runs
    return {
        picked: () => (pressed.val ? pressed.val.value : shown()),
        onPick: async (value) => {
            const press = (pressed.val = { value });
            await save(value);
            if (pressed.rawVal === press) pressed.val = null;
        },
    };
};

const switchLabel = (checkbox) =>
    label({ class: "toggle-switch" }, checkbox, span({ class: "slider", "aria-hidden": "true" }));

/** The words under a saving % (automationPress.js' SavingField). */
export const SAVING_DETAIL = "Others are bought first up to this % of the goal's price";

/** "Save for it": the engine saves for the cheapest item with it on, and buys the rest with what's left. */
export const SAVE_FOR_IT = "save";

/**
 * A setting's number field (see createAutomationSetting) from `min` to `max`, as useQueuedField's: { field, draft, parse }.
 * `mode` "float" allows one decimal; with `empty` it may be left empty, saved as null.
 */
export const useSettingField = ({ setting, index = null, min = 0, max = 100, mode = "int", empty = null }) => {
    const { value, draft } = setting.get(index);
    const range = max === Infinity ? (min ? ` from ${min}` : "") : ` from ${min} to ${max}`;
    const number = mode === "float" ? `a number${range}, with one decimal at most` : `a whole number${range}`;
    const words = empty === null ? number : `${number}, or empty`;
    const parse = (raw) => {
        const text = noCommas(raw).trim();
        if (text === "" && empty !== null) return null;
        const shape = mode === "float" ? /^\d+(\.\d)?$/ : /^\d+$/;
        // A number too big to store exactly would be saved as a different one.
        if (!shape.test(text) || !(Number(text) >= min && Number(text) <= Math.min(max, Number.MAX_SAFE_INTEGER)))
            throw new Error(words);
        return Number(text);
    };
    const field = useQueuedField({
        value,
        draft,
        parse,
        write: (next) => setting.set(index, next),
        resave: () => setting.resave(),
        fileBehind: setting.fileBehind,
    });
    return { field, draft, parse };
};

// Enable all and Disable all, in the words most pages have (usePicksBulk's `labels`).
const SWITCHES = {
    on: "Enable all",
    off: "Disable all",
    question: (n, noun) => `Disable ${n} ${noun}?`,
    confirm: (n) => (n === 1 ? "Disable it" : "Disable them"),
};

/**
 * Enable all and Disable all for a list's picks, as one tool in its tray: Enable all runs on one press, Disable all
 * asks in the tray first. `targets()` gives the [picks, ids] pairs they cover, saved one after another (a save ends with
 * the page's read when its picks have `afterSave`); while the top bar searches the page, only the rows it shows.
 * `done(on, total)` is true when Enable all has nothing left to do: with all of them on, unless the page says; `words`
 * names one and many items (["Orion upgrade", "Orion upgrades"], or a function giving them); `afterAll()`, when given,
 * is a queued read the page runs after every bulk save. `selects` are the rows' picks (automationPress.js' pickThings): each gets an All to
 * beside them ("All to Materials | Particles"). `retry` says what saves the config file again after its save failed, on a
 * page without values to press Enter on. `labels`: other words for the two buttons (Talents' Tick all and Tick none).
 * Returns { tools(ask, more), label(), said, busy }: `tools` (`more`: a button after the two) and `label` go to
 * the list's tray, `said` holds a bulk failure, for the page's top line.
 */
export const usePicksBulk = ({
    targets,
    done = (on, total) => on === total,
    words,
    waiting,
    loading = () => false,
    afterAll = null,
    selects = [],
    retry = "Press Enter on a value to save it again.",
    labels = SWITCHES,
}) => {
    const bulk = useWriteStatus();
    const bulkSaid = useSaid();
    const noun = (n) => (typeof words === "function" ? words() : words)[n === 1 ? 0 : 1];
    const shown = () => targets().map(([picks, ids]) => [picks, ids.filter((id) => shownBySearch(picks.get(id).row))]);
    const count = () => shown().reduce((n, [picks, ids]) => n + ids.filter((id) => picks.get(id).on.val).length, 0);
    const total = () => shown().reduce((n, [, ids]) => n + ids.length, 0);
    // A bulk save, said in the page's top line when it fails.
    const run = (task) =>
        bulk.run(task, {
            onSuccess: () => bulkSaid.clear(),
            onError: (caught) => bulkSaid.say("failed", caught.message),
        });
    // `each(picks, ids)` saves one target's part; `pairs` are the [picks, ids] it covers.
    const saveAll = async (pairs, each) => {
        bulkSaid.clear();
        // Every target's save is queued now, in order, so a row edit made after the press lands after them all. One
        // that fails doesn't stop the rest; the first failure is said once all have ended.
        const saves = await Promise.allSettled(pairs.map(([picks, ids]) => each(picks, ids)));
        // Whatever happened, the page's own follow-up read (a queued step), so Enable all knows what's left.
        await Promise.resolve(afterAll?.()).catch(() => {});
        const failed = saves.find(({ status }) => status === "rejected");
        if (failed) throw failed.reason;
    };
    // A group the search left with no rows sends nothing, unless the file still lacks its last save: then it saves
    // again, which is what Enable all and Disable all stay pressable for.
    const setAll = (on) =>
        run(() =>
            saveAll(
                shown().filter(([picks, ids]) => ids.length || picks.fileBehind()),
                (picks, ids) => picks.setAll(ids, on, waiting.onLate)
            )
        );
    const busy = () => bulk.status.val === "loading";
    // The game may hold a list the config file doesn't (a file save failed): the buttons stay, to save it again.
    const behind = () => targets().some(([picks]) => picks.fileBehind());
    const label = () => (isSearching() ? `${total()} matching ${noun(total())}` : `All ${total()} ${noun(total())}`);
    const tools = (ask, more = null) => {
        const disableAll = ActionButton({
            label: labels.off,
            variant: "danger",
            status: bulk.status,
            // No row on: nothing to switch off, unless a file save is still pending (even with every row hidden).
            disabled: () => loading() || busy() || (!count() && !behind()),
            onClick: (e) => {
                e.preventDefault();
                const n = count();
                // Only a resave of the file is left: nothing is switched off, so there is nothing to ask.
                if (!n) return void setAll(false);
                ask({
                    question: labels.question(n, noun(n)),
                    confirmLabel: labels.confirm(n),
                    from: disableAll,
                    // The answer isn't the Disable all button, so the outcome is said for screen readers here.
                    onConfirm: () =>
                        setAll(false).then(({ ok }) => announce(`${labels.off}: ${ok ? "done" : "failed"}`)),
                });
            },
        });
        // All to, per pick: the shown rows whose pick differs, each target's in one save.
        const allTos = selects.map(({ field, options }) =>
            AllToTool({
                ask,
                bulk,
                run,
                steps: options,
                lines: () => shown().flatMap(([picks, ids]) => ids.map((id) => ({ picks, id }))),
                pickedOf: ({ picks, id }) => picks.field(id, field).val ?? null,
                word: noun,
                disabled: () => loading() || busy(),
                behind,
                write: (lines, value) => {
                    // Every shown row's pick waiting behind its own save gives way, also a row already at `value`.
                    for (const [picks, ids] of shown()) picks.askedAll(ids, field);
                    return saveAll(
                        targets()
                            .map(([picks]) => [picks, lines.filter((line) => line.picks === picks).map(({ id }) => id)])
                            // A group with nothing to change saves only to write its file again.
                            .filter(([picks, ids]) => ids.length || picks.fileBehind()),
                        (picks, ids) => picks.setFieldAll(ids, field, value, waiting.onLate)
                    );
                },
            })
        );
        const switches = div(
            { class: joinClasses("tabbed-list__tool-group", more && "is-three") },
            ActionButton({
                label: labels.on,
                status: bulk.status,
                disabled: () => loading() || busy() || (!total() && !behind()) || (done(count(), total()) && !behind()),
                onClick: (e) => {
                    e.preventDefault();
                    void setAll(true);
                },
            }),
            disableAll,
            more
        );
        return allTos.length ? [switches, ...allTos] : switches;
    };
    // A bulk failure, else the file still lacking a save (after a reload too).
    const behindNotice = fileBehindNotice(retry);
    const said = {
        get val() {
            return bulkSaid.said.val ?? behindNotice.val;
        },
    };
    return { tools, label, said, busy };
};

/**
 * What the automation holds, beside the page's title like Anvil's points left: `parts()` gives [amount, words] pairs
 * ("4.2B", "feathers"; an amount of "" for words alone), joined by a dot.
 */
export const AutomationStats = (parts) =>
    // Not a live region: it follows the game every few seconds (readWhileRunning).
    span({ class: "amount-left automation-stats" }, () =>
        span(
            ...parts().flatMap(([amount, words], i) => [
                i ? " · " : "",
                ...(amount === "" ? [words] : [span({ class: "amount-left__value" }, amount), ` ${words}`]),
            ])
        )
    );

// Whether a cheat is on, as the game last told the menu. App.js hands it over: the pages load without the store.
let isCheatOn = () => false;
export const followCheats = (isOn) => (isCheatOn = isOn);

/**
 * What every system's automation tab shares: the entries of its automations (`cheats`, one state each, in `entries`)
 * with their switch rows in `switches`, and the tab's read as a step. `read(automation, cheatConfig)` is the tab's own
 * direct reads, handed the read of cheatConfig.automation (sync its picks and settings there) and of all cheatConfig. `load()` queues the read (the
 * tab calls it once, and Refresh calls it); `afterSave` is the same read for createAutomationPicks and
 * createAutomationSetting, so the tab follows every save and bulk save; a read that fails there is said as the tab's
 * read error until a read works. `atStart(cheat)` is whether the last read found it in the startup cheats. While the
 * tab is open (its `switches`, or one of `shownIn`, is on screen) and one of its automations runs, it reads again by
 * itself, as `afterSave` (readWhileRunning); with `always`, while they are off too (the cogs' rates and Undo follow
 * what the player does in the game). `apart` names the ones whose switch the page puts elsewhere: not in `switches`.
 * `picked` as for AutomationRow.
 */
export const useAutomationTab = ({
    label,
    cheats,
    read,
    shownIn = [],
    always = false,
    apart = [],
    picked = undefined,
}) => {
    const entries = cheats.map(() => van.state(null));
    const startup = van.state([]);
    const waiting = useStillWaiting();
    const { loading, error, run } = useAccountLoad({ label });
    const switches = div();
    // After a switch row's click: the automations, and the startup list it changed too (Enable all reads it).
    const readSwitches = () =>
        inTurn(async () => {
            const [list, config] = await Promise.all([readAutomations(), readConfig()]);
            cheats.forEach((cheat, i) =>
                showAutomation(entries[i], list.find((found) => found.cheat === cheat) ?? null)
            );
            startup.val = config.startupCheats ?? [];
        }, waiting.onLate);
    const readTab = async (afterSave = false) => {
        const [list, config] = await Promise.all([readAutomations(), readConfig()]);
        cheats.forEach((cheat, i) => showAutomation(entries[i], list.find((found) => found.cheat === cheat) ?? null));
        startup.val = config.startupCheats ?? [];
        if (!switches.firstChild && entries.every((entry) => entry.val))
            switches.append(
                ...entries
                    .filter((_, i) => !apart.includes(cheats[i]))
                    .map((entry) => AutomationRow({ entry, onSwitched: switched, picked }))
            );
        // Only a read of the game itself is taken. The server's copy may hold an edit the game refused (after a save,
        // its own read-back already kept that out), and taken as the first read it would let a later save overwrite
        // what the game holds.
        if (!config.gameRead) {
            if (afterSave) return;
            throw new Error(GAME_NOT_READ);
        }
        await read(config.cheatConfig.automation, config.cheatConfig);
        error.val = null; // this read, the newest to run, worked: an older one's failure goes
        if (afterSave) return config;
    };
    const afterSave = () =>
        readTab(true).catch((caught) => {
            error.val = caught.message;
        });
    // Turned on with all its things (`withThings`), the rest of the page follows at once.
    const switched = async (withThings) => {
        await readSwitches();
        if (withThings) await inTurn(afterSave);
    };
    readWhileRunning({
        nodes: [switches, ...shownIn],
        // One a pin turned on (the game's own bar) is on in the cheat states before this page has read it.
        running: () => always || entries.some((entry) => entry.val?.on) || cheats.some(isCheatOn),
        busy: () => loading.val,
        // Not afterSave's tolerant read: with no save to explain it, a game that didn't answer is said.
        read: () =>
            readTab().catch((caught) => {
                error.val = caught.message;
            }),
    });
    return {
        entries,
        switches,
        waiting,
        loading,
        error,
        atStart: (cheat) => startup.val.includes(cheat),
        // What a switch row reads after its click, for a copy of the switch elsewhere on the page (Gem shop's tabs).
        readSwitches,
        load: () => run(() => inTurn(() => readTab(), waiting.onLate)),
        afterSave,
    };
};
