/**
 * Home's two lists of cheats, one under the other, small under the automations (HomeAutomations.js) and in their columns.
 * Each cheat shows once. Pinned: the cheats the player keeps close to turn on now and then (menu/pins.js), on or off, and
 * at the end of its title Pin a cheat, a search of every cheat. Cheats: every other cheat that is on now, however it was
 * turned on.
 *
 * Each row is a page's cheat row (`CheatRow`, SystemCheats.js) with the cheat's own picture before it. Each list is A to
 * Z by command. A row that loses its reason to be where it is stays in its place while the pointer is on Home's lists or
 * focus is in its own: nothing moves under the player's hand.
 */

import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { AUTOMATIONS } from "../menu/automations.js";
import { pageRowOf } from "../menu/pageCheats.js";
import { cheatOf, entriesOf, rowCommandsOf } from "../menu/cheatIndex.js";
import { cheatName } from "../menu/cheatNames.js";
import { cheatPicture } from "../menu/cheatPictures.js";
import { startup } from "../menu/autostart.js";
import { VALUE_COMMANDS } from "../menu/valueCommands.js";
import { pins, isPinned, setPinned } from "../menu/pins.js";
import { Icons } from "../assets/icons.js";
import { CheatRow, PIN_FAILED } from "./SystemCheats.js";
import { Said, useSaid } from "./inPlace.js";
import { buildNodes } from "./views/account/accountShared.js";
import { PickInPlace } from "./views/account/components/PickInPlace.js";

const { aside, button, div, p, span } = van.tags;

/** A command as the cheat rows take it: its short name, a hint when it takes a value, and whether it's dangerous. */
const rowOf = (command) => {
    const found = cheatOf(store.data.cheats, command);
    const page = pageRowOf(command);
    const { label, hint } = VALUE_COMMANDS[command]
        ? { label: VALUE_COMMANDS[command].label }
        : page?.cheat === command
          ? page
          : cheatName(found ?? { value: command });
    return {
        cheat: command,
        label,
        ...(found?.needsParam && !VALUE_COMMANDS[command] && { hint: hint ?? "value" }),
        // The list has some only by their values ("class Archer").
        ...((found ?? entriesOf(store.data.cheats, command)[0])?.dangerous && { dangerous: true }),
    };
};

// Names for sorting, once the cheat list is in (a command until then).
const labels = new Map();
const labelOf = (command) => {
    if (!labels.has(command) && store.data.cheats.length) labels.set(command, rowOf(command).label);
    return labels.get(command) ?? command;
};

const arrive = (el) => {
    el.classList.remove("is-arriving");
    void el.offsetWidth; // restart the wash
    el.classList.add("is-arriving");
    el.addEventListener("animationend", () => el.classList.remove("is-arriving"), { once: true });
};

/**
 * Places what floats over Home at its button (home.css): it ends with the button's column where the page ends beside it,
 * and stands over it where the window ends under it and there is room above.
 */
const fit = (panel) => {
    panel.classList.remove("is-above", "is-end");
    const page = panel.closest(".home-lists").getBoundingClientRect();
    const { right, bottom, height } = panel.getBoundingClientRect();
    if (right > page.right) panel.classList.add("is-end");
    if (bottom <= window.innerHeight) return;
    if (panel.parentElement.getBoundingClientRect().top - Math.max(0, page.top) > height)
        panel.classList.add("is-above");
    else panel.scrollIntoView({ block: "nearest" });
};

const SAVING = ".save-state--loading, .state-switch.is-saving";
const NOT_SAVED = ".save-state--error, .state-switch.is-failed";
/** Whether all in a cheat's settings is saved, once no save runs in them; the page says so 30 ms after a press at the latest. */
const allSaved = async (settings) => {
    do await new Promise((resolve) => setTimeout(resolve, 30));
    while (settings.querySelector(SAVING));
    return !settings.querySelector(NOT_SAVED);
};

/**
 * The cheat whose settings are open, for both lists: they float at its row (`rowOf`) until a press or the keyboard goes
 * elsewhere and what was typed in them is saved. A value that's refused or a save that fails keeps them open, saying
 * why, until the next press.
 */
const useOpenSettings = (rowOf) => {
    const openId = van.state(null);
    const row = () => rowOf(openId.rawVal);
    const settings = () => row()?.querySelector(".row-detail");
    van.derive(() => {
        if (openId.val) requestAnimationFrame(() => settings() && fit(settings()));
    });
    // How the save that the last press or key left behind ends (`allSaved`); null when there is none.
    let left = null;
    let asks = 0;
    /** `typed`: a field in them was just left. */
    const leave = (typed = false) => (left = typed || settings()?.querySelector(SAVING) ? allSaved(settings()) : null);
    const close = async (next = null) => {
        const ask = ++asks;
        if ((!left || (await left)) && ask === asks) openId.val = next;
    };
    document.addEventListener(
        "pointerdown",
        ({ target }) => {
            if (!settings() || settings().contains(target)) return;
            const typed = settings().contains(document.activeElement);
            if (typed) document.activeElement.blur(); // it saves as it's left; not every browser says so of one taken out
            leave(typed);
            if (!row().contains(target)) void close();
        },
        true
    );
    document.addEventListener("focusin", ({ target, relatedTarget }) => {
        if (!settings() || row().contains(target)) return;
        if (relatedTarget && settings().contains(relatedTarget)) leave(true);
        void close();
    });
    return {
        // As the rows' `openId`: their names open and close by the same rule.
        get val() {
            return openId.val;
        },
        set val(next) {
            void close(next);
        },
        /** A key on Home's lists; Escape closes them at once, as it takes back what was typed. */
        onkeydown: (e) => {
            leave();
            if (e.key !== "Escape" || !settings()) return;
            e.preventDefault();
            e.stopPropagation();
            row().querySelector(".row-opener").focus({ preventScroll: true });
            asks++;
            openId.val = null;
        },
    };
};

/**
 * One list. `wanted` gives the cheats it holds now; `pin` keeps the row's own pin (Pinned's unpin). A row that loses its
 * reason to be there (switched off, unpinned) stays in its place until the pointer has left all of Home's lists
 * (`resting`: they stand one under the other, so a row that goes moves the ones below) and keyboard focus this one. The
 * list's `held` says which cheats it shows only because of that.
 */
const CheatList = ({
    id,
    title,
    config,
    settings,
    meta = null,
    wanted,
    resting,
    pin = false,
    empty,
    top = null,
    tool = null,
    hidden = () => false,
}) => {
    // The cheats that stay while the player works on Home; they go when the pointer (or focus) leaves, but not before
    // the saves sent from their row answer (`saving`), so a failure is said on the row the player used.
    const lingering = van.state([]);
    const saving = new Map();
    const letGo = () => {
        const kept = lingering.rawVal.filter((cheat) => saving.has(cheat));
        if (kept.length !== lingering.rawVal.length) lingering.val = kept;
    };
    const linger = (cheat, save = null) => {
        if (!cheat) return;
        if (!lingering.val.includes(cheat)) lingering.val = [...lingering.val, cheat];
        if (!save) return;
        saving.set(cheat, (saving.get(cheat) ?? 0) + 1);
        const answered = () => {
            const left = saving.get(cheat) - 1;
            if (left) return saving.set(cheat, left);
            saving.delete(cheat);
            if (resting.val && !keyboardIn()) letGo();
        };
        save.then(answered, answered);
    };

    const hasRows = van.state(true);
    // One element per cheat, kept while it is listed, so a row keeps its state; a new one arrives in the accent.
    const rows = new Map();
    const rowsNode = div({ class: "home-list__rows home-grid" });
    let ready = false;
    let knowsCheats = false;
    const firstStates = store.data.activeCheatStates;
    van.derive(() => {
        store.data.cheats; // the rows' names and fields come with the cheat list
        const names = [...new Set([...wanted(), ...lingering.val])].sort((a, b) => a.localeCompare(b));
        // Rows made before the cheat list came in don't know their value field: they are made again, once.
        if (!knowsCheats && store.data.cheats.length) {
            knowsCheats = true;
            for (const el of rows.values()) el.remove();
            rows.clear();
        }
        for (const [name, el] of rows)
            if (!names.includes(name)) {
                el.remove();
                rows.delete(name);
            }
        names.forEach((name, i) => {
            let el = rows.get(name);
            if (!el) {
                // What the row follows ends with it.
                [el] = buildNodes(() =>
                    CheatRow(rowOf(name), {
                        openId: settings,
                        config,
                        pin,
                        onPin: linger,
                        art: cheatPicture(name),
                        rowClass: () => `my-cheat${store.isCheatOn(name) ? "" : " is-off"}`,
                    })
                );
                rows.set(name, el);
                if (ready) arrive(el);
            }
            // Moved only when out of place: moving a row that holds focus would drop it.
            if (rowsNode.children[i] !== el) rowsNode.insertBefore(el, rowsNode.children[i] ?? null);
        });
        hasRows.val = names.length > 0;
        // Not until the startup list and the game's first cheat states are in: what was on at start doesn't "arrive".
        if (startup.val !== null && store.data.activeCheatStates !== firstStates) ready = true;
    });

    const keyboardIn = () => panel.contains(document.activeElement) && document.activeElement.matches(":focus-visible");
    const panel = aside(
        {
            id,
            class: `system-cheats home-list ${id}`,
            "aria-label": title,
            hidden: () => !hasRows.val && hidden(),
            onkeydown: settings.onkeydown,
            // The row with focus keeps its part too: moved, it would drop the focus (#344).
            onfocusin: (e) => linger(e.target.closest("[data-cheat]")?.dataset.cheat),
            // A switch flipped here keeps its row in place until the player leaves (a pin pressed too: `onPin`).
            onchange: (e) =>
                e.target.matches("[role=switch]") && linger(e.target.closest("[data-cheat]")?.dataset.cheat),
            // Focus moving out by keyboard. Not a click inside, and not the whole window losing focus (the player went to
            // the game).
            onfocusout: (e) => {
                if (document.hasFocus() && resting.val && !panel.contains(e.relatedTarget)) letGo();
            },
        },
        div(
            { class: "account-section tabbed-list no-tabs" },
            div(
                { class: "account-section__header" },
                span({ class: "account-section__title" }, title),
                meta && span({ class: "account-section__meta system-cheats__count" }, meta),
                tool
            ),
            div(
                { class: "tabbed-list__body system-cheats__rows home-list__body" },
                top,
                rowsNode,
                div({ class: "home-list__empty", hidden: () => hasRows.val }, ...empty)
            )
        )
    );
    // Not while a control in it has keyboard focus: its row would go with the focus (focus-out lets it go).
    van.derive(() => {
        if (resting.val && !keyboardIn()) letGo();
    });
    panel.held = () => lingering.val;
    panel.rowOf = (cheat) => rows.get(cheat);
    return panel;
};

/**
 * At the end of Pinned's title: Pin a cheat opens a search of every cheat, which floats at it; a pick pins the cheat. A
 * pin that can't be saved is said beside it, and the next pin that saves takes that away.
 */
const PinACheat = () => {
    const { said, say, clear } = useSaid();
    const pick = PickInPlace({
        name: "Pin a cheat",
        opener: span({ class: "home-pin-add__words" }, Icons.Pin(), "Pin a cheat"),
        label: () => "find one by its name or command",
        look: "row",
        openerClass: "home-pin-add__opener",
        search: true,
        lazy: true,
        // A row per command, as the Cheats area has them: the values of one that takes a pick ("drop item0") are its one
        // row ("drop"). Asked again on every pin and page change, so from the index, not a walk of the list.
        options: () =>
            rowCommandsOf(store.data.cheats)
                .filter((command) => !isPinned(command))
                .map((command) => ({ id: command, label: labelOf(command), note: command })),
        onPick: (command) =>
            setPinned(command, true).then(
                () => said.val?.text === PIN_FAILED && clear(),
                () => say("failed", PIN_FAILED)
            ),
        panelClass: "settings-add__list home-pin-add__list",
    });
    const add = div(
        { class: "home-pin-add", onclick: () => requestAnimationFrame(() => pick.isOpen() && fit(pick.panel)) },
        Said({ said }),
        pick.opener,
        pick.panel
    );
    document.addEventListener("pointerdown", (e) => pick.isOpen() && !add.contains(e.target) && pick.close(), true);
    return add;
};

/** The cheats that are on, then Pinned. `cheats` is Home's read of the config (`useCheatsConfig`), `resting` whether no pointer is on Home. */
export const HomeLists = ({ config, loadFailed, load }, resting) => {
    const settings = useOpenSettings((cheat) => on.rowOf(cheat) ?? pinned.rowOf(cheat));
    const pinned = CheatList({
        id: "home-pinned",
        title: "Pinned",
        config,
        settings,
        resting,
        pin: true,
        wanted: () => pins.val,
        // Without the file, the pins aren't known: said here, as a page's cheats panel says it.
        top: div(
            { class: "system-cheats__failed", hidden: () => !loadFailed.val, role: "status" },
            span("Couldn't read the settings."),
            button({ type: "button", class: "btn-quiet btn-sm", onclick: load }, "Try again")
        ),
        empty: [p("Nothing pinned yet. Pin the cheats you use often.")],
        tool: PinACheat(),
    });
    // A cheat shows once: Pinned holds its own (and the ones it keeps while the player unpins), Cheats the rest.
    const inPinned = (cheat) => pins.val.includes(cheat) || pinned.held().includes(cheat);
    const active = () => store.getActiveCheats().filter((cheat) => !AUTOMATIONS[cheat]);
    const onNow = () => active().filter((cheat) => !inPinned(cheat));
    const on = CheatList({
        id: "home-active",
        title: "Cheats",
        config,
        settings,
        meta: () => (onNow().length ? `${onNow().length} on` : ""),
        resting,
        wanted: onNow,
        // The automations over it say that there is no game.
        hidden: () => !store.app.heartbeat,
        empty: [
            p(() => (active().length ? "No other cheat is on." : "No cheat is on.")),
            button(
                {
                    type: "button",
                    class: "btn-quiet btn-sm",
                    onclick: () => store.openMenu({ view: "CHEATS" }),
                },
                "Open Cheats"
            ),
        ],
    });
    return [on, pinned];
};
