/**
 * Home's two lists, side by side, stacked when the window is narrow (Lumi, 2026-12-01). Each cheat shows once.
 * Pinned: the cheats the player keeps close to turn on now and then (menu/pins.js), on or off, and at its end Pin a
 * cheat, a search of every cheat. Active: every other cheat that is on now, however it was turned on, then under the
 * line "Autostart, off now" the ones set to start with the injector (the startup cheats, the list Settings › Startup
 * edits) that are off.
 *
 * Each row is a page's cheat row (`CheatRow`, SystemCheats.js): the short name with the command under it, its real
 * switch (or Run, or a value field) at the row's right edge. An Active row has a small Autostart checkbox at the end of
 * its command line; a Pinned row has the row's own pin, shown only while the row is pointed at or has keyboard focus, to
 * unpin it. Each part is A to Z by command. A row that loses its reason to be where it is stays in its place while the
 * pointer or focus is in its list: nothing moves under the player's hand. Stacked, Active is above Pinned, so it waits
 * while the player is in Pinned: a pinned cheat turned on there doesn't push the row under the pointer down.
 */

import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { fetchConfig, inConfigTurn, saveConfigPart, startupWith } from "../services/api.js";
import { pageRowOf, startupEntry, withNewNames } from "../menu/pageCheats.js";
import { cheatOf, rowCommandsOf } from "../menu/cheatIndex.js";
import { cheatName } from "../menu/cheatNames.js";
import { VALUE_COMMANDS } from "../menu/valueCommands.js";
import { pins, isPinned, setPinned, takePins } from "../menu/pins.js";
import { Icons } from "../assets/icons.js";
import { CheatRow, PIN_FAILED } from "./SystemCheats.js";
import { Said, useSaid } from "./inPlace.js";
import { PickInPlace } from "./views/account/components/PickInPlace.js";

const { aside, button, div, input, label, p, span } = van.tags;

/** What Autostart says on its row when its save fails; the next one that saves takes it away. */
export const AUTOSTART_FAILED = "Couldn't save Autostart. Try again.";

// The startup cheats as the config file holds them; null until read. The same read gives the rows their settings.
const startup = van.state(null);
const config = van.state(null);
// True when the last read of the file failed: Active says so at its top, with Try again.
const readFailed = van.state(false);
const loadStartup = () =>
    inConfigTurn(fetchConfig)
        .then((file) => {
            config.val = file;
            startup.val = withNewNames(file.startupCheats ?? []);
            takePins(file);
            readFailed.val = false;
        })
        .catch(() => (readFailed.val = true));
// Read again when the window comes back: the file may have changed in the other window (the in-game overlay and a
// browser both show the menu).
window.addEventListener("focus", loadStartup);

// The startup entries as commands with their values split off ("multiply damage 3": "multiply damage" with "3"), the
// way Settings › Startup reads them: a row is a command.
const entries = () => (startup.val ?? []).map((action) => startupEntry(action, store.data.cheats));
const startCommands = () => entries().map((entry) => entry.command);
const startValueOf = (cheat) => entries().find((entry) => entry.command === cheat)?.value ?? "";

const groupOf = (cheat) => cheat.split(" ")[0];
// "w4" in the startup cheats starts every W4 cheat: only "w4"'s own row can change that.
const throughGroup = (cheat) => groupOf(cheat) !== cheat && startCommands().includes(groupOf(cheat));
const autostarts = (cheat) => startCommands().includes(cheat) || throughGroup(cheat);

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
        ...(found?.dangerous && { dangerous: true }),
    };
};

// Names for sorting, once the cheat list is in (a command until then).
const labels = new Map();
const labelOf = (command) => {
    if (!labels.has(command) && store.data.cheats.length) labels.set(command, rowOf(command).label);
    return labels.get(command) ?? command;
};

/**
 * A row made in a binding of its own. VanJS lets go of a derive (a row's class, its switch, its kind) only when the node
 * of the binding that made it leaves the page; made in a list's derive, every row turned off and on again left its derives
 * listening for good, and redone on every cheat click. The binding hands back the same row each time it runs, so the row
 * keeps its DOM identity.
 */
const owned = (make) => {
    let row;
    van.add(span(), () => (row ??= make()));
    return row;
};

const arrive = (el) => {
    el.classList.remove("is-arriving");
    void el.offsetWidth; // restart the wash
    el.classList.add("is-arriving");
    el.addEventListener("animationend", () => el.classList.remove("is-arriving"), { once: true });
};

/**
 * Active's Autostart: a small checkbox, the menu's drawn box (Value search's keys). A press shows at once and saves the
 * startup cheats in the config file, in turn with the menu's other saves, one press at a time in order, the box showing
 * the newest press while they run. A failure is said on the row and the file read again, so the box shows what will
 * really start; the next press that saves takes the failure away.
 */
const AutostartBox = (command, linger) => (row) => {
    const want = van.state(null);
    const isAuto = () => want.val ?? autostarts(command);
    let queue = Promise.resolve();
    let runs = 0;
    // The value its startup entry last had: a row without a plain field (a pick, like "w4 chips") starts with it again.
    let kept = "";
    const flip = (next) => {
        kept = startValueOf(command) || kept;
        // The value the field shows at the press.
        const value = row.value ? row.value() : kept;
        want.val = next;
        runs++;
        queue = queue.then(async () => {
            try {
                const { config: file } = await saveConfigPart((current) => {
                    // Off takes the cheat with any value; on starts it with the row's value ("multiply damage 3").
                    const others = withNewNames(current.startupCheats ?? []).filter(
                        (action) => startupEntry(action, store.data.cheats).command !== command
                    );
                    return {
                        startupCheats: next
                            ? startupWith(others, value ? `${command} ${value}` : command, true)
                            : others,
                    };
                });
                startup.val = withNewNames(file.startupCheats ?? []);
                if (row.said.val?.text === AUTOSTART_FAILED) row.clear();
            } catch {
                row.say("failed", AUTOSTART_FAILED);
                await loadStartup();
            }
            if (--runs === 0) want.val = null;
        });
        // The row stays where it is until this save answers, so a failure is said on it.
        linger(command, queue);
    };
    return label(
        {
            class: () => `key-checkbox my-auto${isAuto() ? " checked" : ""}`,
            // Started through its group ("w4" starts every W4 cheat): only the group's own row changes that.
            title: () => (throughGroup(command) ? `Starts with ${groupOf(command)}` : ""),
        },
        input({
            type: "checkbox",
            checked: isAuto,
            // Not before the cheat list: without it a value can't be told from a command.
            disabled: () => startup.val === null || !store.data.cheats.length || throughGroup(command),
            onchange: (e) => flip(e.target.checked),
        }),
        span({ class: "key-checkbox-label" }, "Autostart")
    );
};

/**
 * One list, in sections (Active: on, then "Autostart, off now"; Pinned: one). `sections` gives each its key, its line
 * (none for the first) and the cheats it holds now; a cheat sits in the first section that holds it. `tag` is the row's
 * extra (Active's Autostart); `pin` keeps the row's own pin (Pinned's unpin). A row that loses its reason to be where it
 * is (switched off, unpinned, Autostart off) stays in its place while the pointer or keyboard focus is in the list.
 * `waits` holds the rows as they are; `inside` is kept true while the player (pointer or keyboard focus) is in the list. The list's
 * `held` says which cheats it shows only because the player is in it.
 */
const CheatList = ({
    id,
    title,
    meta = null,
    sections,
    tag = null,
    pin = false,
    empty,
    waits = () => false,
    inside = van.state(false),
    top = null,
    foot = null,
}) => {
    // Cheat -> the section it stays in while the player works in the list; they go when the pointer (or focus) leaves,
    // but not before the saves sent from their row answer (`saving`), so a failure is said on the row the player used.
    const lingering = van.state(new Map());
    const saving = new Map();
    const sectionNow = (cheat) => sections.find((section) => section.wanted().includes(cheat))?.key ?? null;
    const letGo = () => {
        const kept = [...lingering.val].filter(([cheat]) => saving.has(cheat));
        if (kept.length !== lingering.val.size) lingering.val = new Map(kept);
    };
    const linger = (cheat, save = null) => {
        if (!cheat) return;
        if (!lingering.val.has(cheat))
            lingering.val = new Map([...lingering.val, [cheat, sectionNow(cheat) ?? sections[0].key]]);
        if (!save) return;
        saving.set(cheat, (saving.get(cheat) ?? 0) + 1);
        const answered = () => {
            const left = saving.get(cheat) - 1;
            if (left) return saving.set(cheat, left);
            saving.delete(cheat);
            if (!inside.val) letGo();
        };
        save.then(answered, answered);
    };
    /** Each section's cheats, by command A to Z. */
    const placed = () => {
        const where = new Map();
        for (const section of sections)
            for (const cheat of section.wanted()) if (!where.has(cheat)) where.set(cheat, section.key);
        for (const [cheat, key] of lingering.val) where.set(cheat, key);
        return sections.map((section) =>
            [...where]
                .filter(([, key]) => key === section.key)
                .map(([cheat]) => cheat)
                .sort((a, b) => a.localeCompare(b))
        );
    };

    const openId = van.state(null);
    const hasRows = van.state(true);
    // One element per cheat, kept while it is listed, so a row keeps its state; a new one arrives in the accent.
    const rows = new Map();
    const parts = sections.map((section, i) => {
        const shown = van.state(false);
        const rowsNode = div({ class: "home-list__rows" });
        const node = div(
            { class: "home-list__part", hidden: () => !shown.val },
            i ? p({ class: "home-list__line" }, section.title) : null,
            rowsNode
        );
        return { shown, rowsNode, node };
    });
    let ready = false;
    let knowsCheats = false;
    const firstStates = store.data.activeCheatStates;
    van.derive(() => {
        if (waits()) return;
        store.data.cheats; // the rows' names and fields come with the cheat list
        const lists = placed();
        const names = lists.flat();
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
        lists.forEach((list, s) => {
            const { rowsNode, shown } = parts[s];
            list.forEach((name, i) => {
                let el = rows.get(name);
                if (!el) {
                    el = owned(() =>
                        CheatRow(rowOf(name), {
                            openId,
                            config,
                            pin,
                            onPin: linger,
                            extra: tag && tag(name, linger),
                            fill: () => startValueOf(name),
                            rowClass: () => `my-cheat${store.isCheatOn(name) ? "" : " is-off"}`,
                        })
                    );
                    rows.set(name, el);
                    if (ready) arrive(el);
                }
                // Moved only when out of place: moving a row that holds focus would drop it.
                if (rowsNode.children[i] !== el) rowsNode.insertBefore(el, rowsNode.children[i] ?? null);
            });
            shown.val = list.length > 0;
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
            onpointerenter: () => (inside.val = true),
            // Not while a control in it has keyboard focus: its row would go with the focus (focus-out lets it go).
            onpointerleave: () => {
                const keyboard = keyboardIn();
                if (!keyboard) letGo();
                inside.val = keyboard;
            },
            onfocusin: () => (inside.val = true),
            // A switch flipped here keeps its row in place until the player leaves the list (a pin pressed too: `onPin`).
            onchange: (e) =>
                e.target.matches("[role=switch]") && linger(e.target.closest("[data-cheat]")?.dataset.cheat),
            // Focus moving out by keyboard. Not a click inside, and not the whole window losing focus (the player went to
            // the game).
            onfocusout: (e) => {
                const stays = panel.matches(":hover") || panel.contains(e.relatedTarget);
                inside.val = stays;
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
                top,
                ...parts.map((part) => part.node),
                div({ class: "home-list__empty", hidden: () => hasRows.val }, ...empty),
                foot
            )
        )
    );
    panel.held = () => [...lingering.val.keys()];
    return panel;
};

/**
 * Pinned's last line: Pin a cheat opens a search of every cheat in place (the pick Settings › Startup's Add cheat uses);
 * a pick pins it. A pin that can't be saved is said under it, and the next pin that saves takes that away.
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
    return div({ class: "home-pin-add" }, pick.opener, Said({ said, className: "said--line" }), pick.panel);
};

/** Home's Active and Pinned lists, in one frame that puts them side by side where they fit (menu.css). */
export const HomeLists = () => {
    // Read now, and again when the player moves on: Settings › Startup may have changed the file. Again when the cheat
    // list comes in too: opened while the game loaded, the settings the game's cheats set weren't in yet.
    van.derive(() => {
        store.data.cheats;
        store.app.activeTab;
        store.app.menuPage;
        loadStartup();
    });

    // True while the pointer, or keyboard focus, is in Pinned.
    const inPinned = van.state(false);
    // A cheat shows once: Pinned holds its own (and the ones it keeps while the player unpins), Active the rest.
    const inPinnedList = (cheat) => pins.val.includes(cheat) || pinned.held().includes(cheat);
    const onNow = () => store.getActiveCheats().filter((cheat) => !inPinnedList(cheat));
    const pinned = CheatList({
        id: "home-pinned",
        title: "Pinned",
        pin: true,
        sections: [{ key: "pinned", wanted: () => pins.val }],
        inside: inPinned,
        empty: [p("Nothing pinned yet."), p("Pin a cheat on any page to keep it here.")],
        foot: PinACheat(),
    });
    const onCount = van.derive(() => onNow().length);
    const active = CheatList({
        id: "home-active",
        title: "Active",
        meta: () => (onCount.val ? `${onCount.val} on` : ""),
        sections: [
            { key: "on", wanted: onNow },
            {
                key: "off",
                title: "Autostart, off now",
                wanted: () => startCommands().filter((cheat) => !inPinnedList(cheat)),
            },
        ],
        tag: AutostartBox,
        // Without the file, Autostart and the pins aren't known: said here, as a page's cheats panel says it.
        top: div(
            { class: "system-cheats__failed", hidden: () => !readFailed.val, role: "status" },
            span("Couldn't read the settings."),
            button({ type: "button", class: "btn-quiet btn-sm", onclick: loadStartup }, "Try again")
        ),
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
    return div({ class: "home-lists" }, active, pinned);
};
