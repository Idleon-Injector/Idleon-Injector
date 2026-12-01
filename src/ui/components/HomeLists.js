/**
 * Home's two lists, side by side, stacked when the window is narrow (Lumi, 2026-12-01). Active: every cheat that is on
 * now, however it was turned on, and the ones set to start with the injector (the startup cheats, the list Settings ›
 * Startup edits) even while they are off. Pinned: the cheats the player keeps close to turn on now and then
 * (menu/pins.js). A pinned cheat that is on is in both.
 *
 * Each row is a page's cheat row (`CheatRow`, SystemCheats.js): the short name with the command under it, its real
 * switch (or Run, or a value field) at the row's right edge, and one tag, a plain word at the end of the command line:
 * Autostart in Active, Pin in Pinned. A list is A to Z by name. A row that loses its reason to be there (switched off,
 * unpinned, Autostart off) stays while the pointer or focus is in its list: nothing moves under the player's hand.
 * Stacked, Active is above Pinned, so it waits while the player is in Pinned: a pinned cheat turned on there doesn't
 * push the row under the pointer down.
 */

import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { fetchConfig, inConfigTurn, saveConfigPart, startupWith } from "../services/api.js";
import { pageRowOf, withNewNames } from "../menu/pageCheats.js";
import { cheatName } from "../menu/cheatNames.js";
import { VALUE_COMMANDS } from "../menu/valueCommands.js";
import { pins, isPinned, setPinned, takePins } from "../menu/pins.js";
import { Icons } from "../assets/icons.js";
import { CheatRow, PIN_FAILED } from "./SystemCheats.js";

const { aside, button, div, p, span } = van.tags;

/** What an Autostart tag says on its row when its save fails; the next one that saves takes it away. */
export const AUTOSTART_FAILED = "Couldn't save Autostart. Try again.";

// The startup cheats as the config file holds them; null until read. The same read gives the rows their settings.
const startup = van.state(null);
const config = van.state(null);
const loadStartup = () =>
    inConfigTurn(fetchConfig)
        .then((file) => {
            config.val = file;
            startup.val = withNewNames(file.startupCheats ?? []);
            takePins(file);
        })
        .catch(() => {});
// Read again when the window comes back: the file may have changed in the other window (the in-game overlay and a
// browser both show the menu).
window.addEventListener("focus", loadStartup);

const groupOf = (cheat) => cheat.split(" ")[0];
// "w4" in the startup cheats starts every W4 cheat: only "w4"'s own row can change that.
const throughGroup = (cheat) => groupOf(cheat) !== cheat && (startup.val ?? []).includes(groupOf(cheat));
const autostarts = (cheat) => (startup.val ?? []).includes(cheat) || throughGroup(cheat);

/** A command as the cheat rows take it: its short name, a hint when it takes a value, and whether it's dangerous. */
const rowOf = (command) => {
    const found = store.data.cheats.find((cheat) => cheat.value === command);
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
        ...(found?.dangerous && { dangerous: true }),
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
 * Active's tag. A press shows at once and saves the startup cheats in the config file, in turn with the menu's other
 * saves, one press at a time in order, the tag showing the newest press while they run. A failure is said on the row and
 * the file read again, so the tag shows what will really start; the next press that saves takes the failure away.
 */
const AutostartTag = (command, linger) => (row) => {
    const want = van.state(null);
    const isAuto = () => want.val ?? autostarts(command);
    let queue = Promise.resolve();
    let runs = 0;
    const flip = () => {
        const next = !isAuto();
        linger(command);
        want.val = next;
        runs++;
        queue = queue.then(async () => {
            try {
                const { config: file } = await saveConfigPart((current) => ({
                    startupCheats: startupWith(withNewNames(current.startupCheats ?? []), command, next),
                }));
                startup.val = withNewNames(file.startupCheats ?? []);
                if (row.said.val?.text === AUTOSTART_FAILED) row.clear();
            } catch {
                row.say("failed", AUTOSTART_FAILED);
                await loadStartup();
            }
            if (--runs === 0) want.val = null;
        });
    };
    return button(
        {
            type: "button",
            class: "my-tag my-tag--auto",
            "aria-pressed": () => String(isAuto()),
            // Started through its group ("w4" starts every W4 cheat): only the group's own row changes that.
            title: () => (throughGroup(command) ? `Starts with ${groupOf(command)}` : ""),
            disabled: () => startup.val === null || throughGroup(command),
            onclick: flip,
        },
        "Autostart"
    );
};

/** Pinned's tag: unpins (and pins again). A failure is said on the row; the pins are then the file's again. */
const PinTag = (command, linger) => (row) =>
    button(
        {
            type: "button",
            class: "my-tag my-tag--pin",
            "aria-pressed": () => String(isPinned(command)),
            onclick: () => {
                linger(command);
                setPinned(command, !isPinned(command)).then(
                    () => row.said.val?.text === PIN_FAILED && row.clear(),
                    () => row.say("failed", PIN_FAILED)
                );
            },
        },
        Icons.Pin(),
        "Pin"
    );

/**
 * One list. `wanted` gives the cheats it holds now; `tag` the row's tag; `waits` holds its rows as they are (Active,
 * stacked, while the player is in Pinned); `inside`, when given, is kept true while the pointer or keyboard focus is in
 * the list.
 */
const CheatList = ({
    id,
    title,
    meta = null,
    wanted,
    tag,
    empty,
    waits = () => false,
    lingerOnSwitch = false,
    inside,
}) => {
    // Cheats that lost their last reason to be here while the player works in the list; they go when the pointer (or
    // focus) leaves it.
    const lingering = van.state([]);
    const linger = (cheat) => {
        if (!lingering.val.includes(cheat)) lingering.val = [...lingering.val, cheat];
    };
    const letGo = () => lingering.val.length && (lingering.val = []);
    const shown = () => {
        store.data.cheats; // the names come with the cheat list
        return [...new Set([...wanted(), ...lingering.val])].sort((a, b) => labelOf(a).localeCompare(labelOf(b)));
    };

    const list = div({ class: "home-list__rows" });
    const hasRows = van.state(true);
    const openId = van.state(null);
    // One element per cheat, kept while it is listed, so a row keeps its state; a new one arrives in the accent.
    const rows = new Map();
    let ready = false;
    let knowsCheats = false;
    const firstStates = store.data.activeCheatStates;
    van.derive(() => {
        if (waits()) return;
        const names = shown();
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
                el = CheatRow(rowOf(name), {
                    openId,
                    config,
                    pin: false,
                    extra: tag(name, linger),
                    rowClass: () => `my-cheat${store.getActiveCheats().includes(name) ? "" : " is-off"}`,
                });
                rows.set(name, el);
                if (ready) arrive(el);
            }
            // Moved only when out of place: moving a row that holds focus would drop it.
            if (list.children[i] !== el) list.insertBefore(el, list.children[i] ?? null);
        });
        hasRows.val = names.length > 0;
        // Not until the startup list and the game's first cheat states are in: what was on at start doesn't "arrive".
        if (startup.val !== null && store.data.activeCheatStates !== firstStates) ready = true;
    });

    const panel = aside(
        {
            id,
            class: "system-cheats home-list",
            "aria-label": title,
            onpointerenter: () => inside && (inside.val = true),
            // Not while a control in it has keyboard focus: its row would go with the focus (focus-out lets it go).
            onpointerleave: () => {
                const keyboard =
                    panel.contains(document.activeElement) && document.activeElement.matches(":focus-visible");
                if (!keyboard) letGo();
                if (inside) inside.val = keyboard;
            },
            onfocusin: () => inside && (inside.val = true),
            // A switch flipped off here keeps its row until the pointer leaves.
            onchange: (e) =>
                lingerOnSwitch &&
                e.target.matches("[role=switch]") &&
                linger(e.target.closest("[data-cheat]")?.dataset.cheat),
            // Focus moving out by keyboard. Not a click inside, and not the whole window losing focus (the player went to
            // the game).
            onfocusout: (e) => {
                const stays = panel.matches(":hover") || panel.contains(e.relatedTarget);
                if (inside) inside.val = stays;
                if (document.hasFocus() && !stays) letGo();
            },
        },
        div(
            { class: "account-section tabbed-list no-tabs" },
            div(
                { class: "account-section__header" },
                span({ class: "account-section__title" }, title),
                meta && span({ class: "account-section__meta system-cheats__count" }, meta)
            ),
            div(
                { class: "tabbed-list__body system-cheats__rows home-list__body" },
                list,
                div({ class: "home-list__empty", hidden: () => hasRows.val }, ...empty)
            )
        )
    );
    return panel;
};

/** Home's Active and Pinned lists, in one frame that puts them side by side where they fit (menu.css). */
export const HomeLists = () => {
    // Read now, and again when the player moves on: Settings › Startup may have changed the file.
    van.derive(() => {
        store.app.activeTab;
        store.app.menuPage;
        loadStartup();
    });

    // True while the pointer, or keyboard focus, is in Pinned.
    const inPinned = van.state(false);
    const onCount = van.derive(() => store.getActiveCheats().length);
    const active = CheatList({
        id: "home-active",
        title: "Active",
        meta: () => (onCount.val ? `${onCount.val} on` : ""),
        wanted: () => [...store.getActiveCheats(), ...(startup.val ?? [])],
        tag: AutostartTag,
        lingerOnSwitch: true,
        // Stacked (Active's top above Pinned's), rows added or taken here would move Pinned under the player's hand.
        waits: () => inPinned.val && active.offsetTop < pinned.offsetTop,
        empty: [
            p("Nothing on yet."),
            button(
                { type: "button", class: "btn-quiet btn-sm", onclick: () => store.openMenu({ view: "CHEATS" }) },
                "Open Cheats"
            ),
        ],
    });
    const pinned = CheatList({
        id: "home-pinned",
        title: "Pinned",
        wanted: () => pins.val,
        tag: PinTag,
        inside: inPinned,
        empty: [p("Nothing pinned yet."), p("Pin a cheat on any page to keep it here.")],
    });
    return div({ class: "home-lists" }, active, pinned);
};
