/**
 * A system's own cheats, beside its page (#23). Lumi: "we have space on the right, cant we put a cheats menu in our
 * current design on the side?" On a wide window the list stands in the free room right of the page; where the page has
 * no room beside it (the overlay, a phone, a table page on a smaller screen) it folds into one line under the title
 * that opens the same list in place. A tabbed system shows the open tab's cheats and the ones for every tab
 * (menu/pageCheats.js).
 *
 * Built from the page's own pieces: the quiet group (`ListPanel` + the section header, like Stamps' "Gem shop"), a row
 * per cheat with its short label first and what it does small under it (`RowTitles`; menu/cheatWords.js, its command
 * until its world is written), the one on/off switch (`StateSwitch`). The arrow on a cheat's name opens its details,
 * all it does and how strong it is (Strength.js), in the list's place, the way the menu on the left opens a world:
 * "‹ Gaming boosts". A switch runs the cheat the way the Cheats area does
 * (`store.executeCheat`), so it is on until the injector restarts; the row's Autostart turns it on at every start (an
 * automation's switch does that too, as on its own page). A command (a reset, an unlock) gets a Run button instead, with a field when it takes a value.
 */

import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { VIEWS } from "../state/constants.js";
import { fetchConfig, inConfigTurn } from "../services/api.js";
import { hasStrength } from "../config/strengthWords.js";
import { cheatWordsOf } from "../menu/cheatWords.js";
import { cheatsOfPage } from "../menu/pageCheats.js";
import { cheatOf, entriesOf } from "../menu/cheatIndex.js";
import { VALUE_COMMANDS, valuesOf } from "../menu/valueCommands.js";
import { ValueFields, notANumber, withArticle } from "./ValueFields.js";
import { whenShown } from "../menu/menuModel.js";
import { searchHits } from "../menu/pageSearch.js";
import { revealFound } from "../utils/index.js";
import { Icons } from "../assets/icons.js";
import { AccountRow, RowMore, RowTitles } from "./views/account/components/AccountRow.js";
import { StateSwitch } from "./views/account/components/StateSwitch.js";
import { Strength } from "./Strength.js";
import { joinClasses } from "./views/account/accountShared.js";
import { switchedOutside } from "./views/account/automation.js";
import { Said, clickAgain, isSecondPress, plainReason, replay, useSaid } from "./inPlace.js";
import { PagePicture } from "./PagePicture.js";
import { withTooltip } from "./Tooltip.js";
import { isPinned, setPinned, takePins } from "../menu/pins.js";
import {
    autostarts,
    readStartup,
    setAutostart,
    startsOf,
    startsWithGroup,
    startup,
    startValueOf,
    takeStartup,
} from "../menu/autostart.js";

const { aside, button, code, div, input, p, span } = van.tags;

/** "toggle" for an on/off cheat, "run" for a command, "" until the cheat list has loaded. */
const kindOf = (command) => {
    if (VALUE_COMMANDS[command]) return "run";
    const row = cheatOf(store.data.cheats, command);
    return row ? (row.toggle ? "toggle" : "run") : "";
};

// The hints whose value is a number; any other value is words (a skill, an attribute).
const NUMBERS = ["1-25", "amount", "minutes", "number", "points", "size", "slot", "speed", "times"];
const isDepth = (cheat) => cheat.cheat === "w7 spelunkdepth";
const needsNumber = (cheat) => isDepth(cheat) || NUMBERS.includes(cheat.hint);

/** A command's value field (a ribbon level, a twin's number), for a value the panel has no list of. */
const ValueField = (cheat) =>
    input({
        type: "text",
        class: "system-cheats__value",
        ...(needsNumber(cheat) && { inputmode: isDepth(cheat) ? "numeric" : "decimal" }),
        placeholder: cheat.hint.charAt(0).toUpperCase() + cheat.hint.slice(1),
        "aria-label": `${cheat.label}: ${cheat.hint}`,
    });

/** What a pin says on its row when its save fails; the next pin that saves takes it away. */
export const PIN_FAILED = "Couldn't save the pin. Try again.";

/**
 * The pin that keeps a cheat in Home's Pinned list (menu/pins.js). It rests hidden in its own room before the switch
 * (nothing moves when it shows), shows while the row is pointed at or has keyboard focus, and stays once pinned.
 * On a touch screen it waits behind the row's "…", with its word (`data-word`). A save that fails is said on the row
 * (`say`). `onPin` hears a press and its save (Home's Pinned keeps the row in place until the save answers).
 */
const PinButton = (command, label, { said, say, clear }, onPin) =>
    withTooltip(
        button(
            {
                type: "button",
                class: () => `cheat-pin${isPinned(command) ? " is-pinned" : ""}`,
                "aria-pressed": () => String(isPinned(command)),
                "aria-label": `Pin ${label} to Home and the game bar`,
                "data-word": () => (isPinned(command) ? "Pinned" : "Pin"),
                onclick: () => {
                    const saved = setPinned(command, !isPinned(command)).then(
                        () => said.val?.text === PIN_FAILED && clear(),
                        () => say("failed", PIN_FAILED)
                    );
                    onPin?.(command, saved);
                },
            },
            Icons.Pin()
        ),
        () => (isPinned(command) ? "Unpin" : "Pin to Home and the game bar")
    );

/** What Autostart says on its row when its save fails; the next one that saves takes it away. */
export const AUTOSTART_FAILED = "Couldn't save. Try again.";

/**
 * Autostart: whether the cheat turns on by itself when the injector starts (menu/autostart.js). It stands before the pin
 * and shows like it: on pointing, and lavender and always in sight once it is on. `asked`
 * gives what a press of the cheat would run now ("multiply damage 3"), or why it can't yet, which `refuse` says. A
 * command that takes its value from a list can start with several: it is about the one in the fields, once they're filled.
 */
const AutostartButton = ({ cheat, label, dangerous }, { said, say, clear, asked, refuse }) => {
    // An entry's value by the name its field takes ("Lucky Whisker 5").
    const valueIn = (action) => {
        const value = action.slice(cheat.length + 1);
        const known = valuesOf(cheat, entriesOf(store.data.cheats, cheat)).find(({ code }) =>
            `${value} `.startsWith(`${code} `)
        );
        return known ? value.replace(known.code, () => known.name) : value;
    };
    const many = Boolean(VALUE_COMMANDS[cheat]);
    const isAuto = () => {
        const { action } = many ? asked() : {};
        return action ? startsOf(cheat).includes(action) : autostarts(cheat);
    };
    // What it last started with: off and on again, with nothing typed, starts it the same.
    let kept = "";
    const press = (e) => {
        const next = !isAuto();
        const starts = startsOf(cheat);
        const { action: typed, empty, ...refusal } = asked();
        let action = typed;
        if (!next && (empty || !many)) {
            if (many && starts.length > 1)
                return refuse({ ...refusal, reason: `Which one? ${starts.map(valueIn).join(", ")}` });
            action = starts[0];
        } else if (empty) action = kept;
        if (!action) return refuse(refusal);
        // Zero cancels a pending layer in this session. There is nothing to cancel at startup.
        if (next && /^w7 spelunkdepth 0+$/.test(action)) return say("refused", "Autostart needs a depth above 0.");
        if (!next) kept = action;
        setAutostart(cheat, next, action).then(
            () => said.val?.text === AUTOSTART_FAILED && clear(),
            () => say("failed", AUTOSTART_FAILED)
        );
        // A dangerous cheat's goes once it's out of the list: from the keyboard, focus stays on the row.
        if (dangerous && !next && e.detail === 0)
            e.currentTarget.closest("[data-cheat]").querySelector("[role=switch], .system-cheats__run")?.focus();
    };
    const auto = button(
        {
            type: "button",
            class: () => `auto-start${isAuto() ? " is-auto" : ""}`,
            "data-word": "Autostart",
            "aria-pressed": () => String(isAuto()),
            "aria-label": `Autostart ${label}`,
            // Started through its group ("w4" starts every W4 cheat): only the group's own row changes that.
            title: () => (startsWithGroup(cheat) ? `Starts with ${startsWithGroup(cheat)}` : ""),
            // Not before the cheat list: without it a value can't be told from a command.
            disabled: () => startup.val === null || !store.data.cheats.length || startsWithGroup(cheat) !== "",
            // The app checks for updates itself. Old entries can still be removed, like dangerous commands.
            hidden: () => (Boolean(dangerous) || cheat === "update") && !isAuto(),
            onclick: press,
        },
        Icons.Autostart()
    );
    return withTooltip(auto, () => (isAuto() ? "Autostart is on" : "Autostart: on at every start"));
};

/** Whether a cheat's name opens something: all it does in words, how strong it is, or both. */
const hasDetails = (command) => Boolean(cheatWordsOf(command)) || hasStrength(command);

/** A line whose second sentence starts on a line of its own where both don't fit on one. */
const sentences = (line) =>
    line
        .replace(/[.] /g, ".|")
        .split("|")
        .flatMap((each, i) => [i ? " " : "", span({ class: "cheat-words__sentence" }, each)]);

/** What a cheat's name opens: what it does in full, how strong it is (once the config is read), and its command. */
const Details = ({ command, config, ready }) => {
    const words = cheatWordsOf(command);
    return div(
        words &&
            div(
                { class: "cheat-words" },
                p({ class: "cheat-words__line" }, sentences(words.line)),
                words.stays && p({ class: "cheat-words__line" }, words.stays),
                words.more?.map((text) => p(text))
            ),
        hasStrength(command) ? () => (ready.val ? Strength({ command, config }) : div()) : null,
        words && div({ class: "cheat-words__command" }, span("Command"), code(command))
    );
};

/**
 * A cheat: its label and what it does (its command while it has no words, menu/cheatWords.js), then what it takes: a
 * switch for an on/off cheat, a Run button for a command, and a field first when it takes a value. A cheat with words or
 * a strength opens its details from its name: under the row in a list, or, beside a page (`drill`), in the list's place,
 * so no other row moves. What a press did, or why it couldn't, is said under the words. Before the controls come its Autostart and its pin,
 * on a touch screen behind the row's "…". Shared with the Cheats area (views/Cheats.js), where a `dangerous` cheat's Run
 * asks "Click again" first, and with Home's lists: On leaves out the pin (`pin`), Pinned hears its press (`onPin`), and
 * both add their own classes (`rowClass`) and the cheat's picture (`art`, from menu/cheatPictures.js). As an `answer` of the menu's search it has its control alone: its name is a button that
 * leads to the cheat (the answer hears the press), the line under it says where it is (`where`) and gives way to what a
 * press did, and a value the words named is `picked` already.
 */
export const CheatRow = (
    cheat,
    { openId, config, pin = true, onPin = null, rowClass = () => "", art = null, drill = false, answer = null }
) => {
    const { said, say, clear } = useSaid();
    const isOpen = () => openId.val === cheat.cheat;
    const words = answer ? null : cheatWordsOf(cheat.cheat);
    const titles = div(
        { class: "system-cheats__titles" },
        RowTitles({ bonus: cheat.label, name: words ? sentences(words.line) : cheat.cheat, note: words?.stays })
    );
    const leads = () =>
        div(
            { class: () => `system-cheats__titles${said.val ? " is-said" : ""}` },
            button({ type: "button", class: "answer__place" }, RowTitles({ bonus: cheat.label, name: answer.where })),
            line
        );
    const kind = van.derive(() => kindOf(cheat.cheat));
    // A command that takes a value from a list (a chip, a pack) suggests them; one with a plain value has a field.
    const fields = VALUE_COMMANDS[cheat.cheat] ? ValueFields(cheat.cheat, cheat.label, answer?.picked) : null;
    const field = cheat.hint ? ValueField(cheat) : null;
    const value = () => field?.value.trim() ?? "";
    // The field holds the value the cheat starts with ("multiply damage 3"), following it until the player types
    // something else. One that stops starting keeps its value, so Autostart on again starts it the same.
    if (field) {
        let filled = field.value;
        van.derive(() => {
            const now = startValueOf(cheat.cheat);
            if (field.value === filled && now) field.value = now;
            if (field.value === now) filled = now;
        });
    }

    // What a press runs now, with its value, or why it can't yet (the field to pulse, the reason, whether nothing is typed).
    const command = () => {
        if (field) {
            const number = needsNumber(cheat);
            if (!value())
                return {
                    at: field,
                    reason: `Needs ${withArticle(number ? "number" : cheat.hint.split(" ")[0])}`,
                    empty: true,
                };
            if (number && notANumber(value())) return { at: field, reason: notANumber(value()) };
            // Autostart saves the command without running it. Apply the same depth rule as the game here.
            if (isDepth(cheat) && (!/^\d+$/.test(value()) || !Number.isSafeInteger(Number(value()))))
                return { at: field, reason: "Enter a whole number above 0, or 0 to cancel." };
        }
        const read = fields?.read();
        if (read?.refuse) return { at: read.field, reason: read.refuse, empty: read.empty };
        return { action: read?.action ?? (field ? `${cheat.cheat} ${value()}` : cheat.cheat) };
    };
    const refuse = ({ at, reason }) => {
        replay(at, "refused");
        say("refused", reason);
    };

    // The game has no update handler. Use the version button's check and let its dialog handle installation.
    const runAction = async (action) => {
        if (action !== "update") return store.executeCheat(action);
        say("waiting", "Checking for updates…");
        try {
            const available = await store.openUpdateModal();
            return { ok: true, message: available ? "An update is available." : "You have the latest version." };
        } catch (error) {
            return { ok: false, message: `The update check failed: ${error.message}` };
        }
    };

    // A second press while it runs is let go: a command like "add chips" would run twice.
    let running = false;
    const run = async (e) => {
        const runButton = e.currentTarget;
        if (running) return;
        const asked = command();
        if (!asked.action) return refuse(asked);
        // One that wipes or changes the save for good asks on its own button first.
        if (cheat.dangerous && !clickAgain(runButton, `run ${asked.action}`, { event: e })) return;
        running = true;
        try {
            const result = await runAction(asked.action);
            if (!result.ok) return say("failed", plainReason(result.message));
            replay(runButton, "confirmed");
            say("done", result.message);
        } finally {
            running = false;
        }
    };

    const toggle = () =>
        StateSwitch({
            checked: () => store.isCheatOn(cheat.cheat),
            words: ["On", ""],
            name: cheat.label,
            ownStatus: true,
            onFlip: async (next) => {
                clear();
                // Turning a cheat off takes no value.
                const asked = next ? command() : { action: cheat.cheat };
                if (!asked.action) {
                    refuse(asked);
                    return { ok: false };
                }
                const result = await store.executeCheat(asked.action, next);
                let { ok } = result;
                if (!ok) say("failed", plainReason(result.message));
                // A pinned automation (Home): the rest of what its own switch does; its Autostart box follows.
                else if (cheat.cheat.startsWith("automation "))
                    await switchedOutside(cheat.cheat, next)
                        .catch(({ message }) => {
                            ok = false;
                            say("failed", message);
                        })
                        .then(readStartup);
                return { ok };
            },
        });

    // An answer's Enter: a key still held presses nothing, and in its field Enter does what its switch or Run would. On a
    // cheat that is on it sets the new value.
    const enter = (e) => {
        if (e.key !== "Enter") return;
        if (e.repeat) return e.preventDefault();
        if (!e.target.matches("input[type=text]")) return;
        if (kind.rawVal === "toggle" && value() && store.isCheatOn(cheat.cheat))
            return run({ currentTarget: e.target });
        e.currentTarget.querySelector('[role="switch"], .system-cheats__run')?.click();
    };

    // A row with nothing to open has no arrow.
    const opens = hasDetails(cheat.cheat);
    const ready = van.derive(() => Boolean(config.val));

    const line = Said({ said, className: "system-cheats__said" });
    line.setAttribute("data-command", cheat.cheat); // it stands beside the command where there is room (system-cheats.css)
    const buttons = answer ? null : RowMore({}, cheat.label);
    const row = AccountRow({
        rowClass: () =>
            joinClasses(
                "system-cheats__row",
                buttons && "has-more",
                words && "has-words",
                kind.val === "run" && "has-run",
                words?.stays && kind.val === "run" && !field && !fields && "has-save-note",
                fields && "system-cheats__row--value",
                field && "system-cheats__row--field",
                said.val && "is-said",
                isOpen() && "is-open",
                // The marks that stay in sight: a long name ends before them.
                pin && isPinned(cheat.cheat) && "has-pin",
                autostarts(cheat.cheat) && "has-auto",
                // Starts by itself but is off now: on a touch screen its Autostart stays in sight.
                autostarts(cheat.cheat) && !store.isCheatOn(cheat.cheat) && "is-waiting",
                buttons?.open() && "is-more",
                rowClass()
            ),
        // The page's search finds it by its command too.
        rowProps: { "data-cheat": cheat.cheat, ...(words && { "data-search": cheat.cheat }) },
        info: answer
            ? leads()
            : [
                  opens
                      ? button(
                            {
                                type: "button",
                                class: "row-opener",
                                "aria-expanded": () => String(isOpen()),
                                onclick: () => (openId.val = isOpen() ? null : cheat.cheat),
                            },
                            titles
                        )
                      : titles,
                  line,
                  AutostartButton(cheat, { said, say, clear, asked: command, refuse }),
              ],
        // Rebuilt only when the kind is first known, so a switch keeps its state as cheats turn on and off.
        controls: () =>
            div(
                { class: "system-cheats__controls", onkeydown: answer && enter },
                field,
                fields?.element,
                kind.val === "toggle"
                    ? toggle()
                    : kind.val === "run"
                      ? button(
                            {
                                type: "button",
                                class: `${cheat.dangerous ? "btn-danger" : "btn-quiet"} btn-sm system-cheats__run`,
                                ...(words?.stays && { "aria-label": `Run ${cheat.label}. ${words.stays}` }),
                                onclick: run,
                            },
                            "Run"
                        )
                      : null
            ),
    });
    const [info, controls] = row.children;
    if (art) row.insertBefore(span({ class: "row-art" }, PagePicture(art.picture, 42, art.drawing)), info);
    // With a picture (Home) it stands beside Autostart, at the end of the words' column.
    if (pin)
        (art ? info : row).insertBefore(
            PinButton(cheat.cheat, cheat.label, { said, say, clear }, onPin),
            art ? null : controls
        );
    if (buttons) row.append(buttons.button);
    if (opens && !drill && !answer)
        row.append(
            div({ class: "row-detail", hidden: () => !isOpen() }, () =>
                isOpen() ? Details({ command: cheat.cheat, config, ready }) : div()
            )
        );
    return row;
};

/** The cheats column beside a page: the gap before it, its narrowest and widest width, and a row's own room, in px. */
export const SIDE = { gap: 48, min: 280, max: 330, out: 14 };

// The newest search hit a panel showed, so a panel made later for another tab doesn't show it again.
let shownFocus = 0;

/**
 * The cheats' config, read on `load()`, with the pins and the startup list it holds; a failed read sets `loadFailed` until
 * one works. It waits for the saves asked for before it. Only the newest read's answer counts, so an older one that ends
 * last can't put back old numbers or a failure that no longer holds. `ask` reads the file: Home shares the pins' read.
 */
export const useCheatsConfig = (ask = () => inConfigTurn(fetchConfig)) => {
    const config = van.state(null);
    const loadFailed = van.state(false);
    let reads = 0;
    const load = () => {
        const read = ++reads;
        return ask().then(
            (file) => {
                if (read !== reads) return;
                config.val = file;
                takePins(file);
                takeStartup(file);
                loadFailed.val = false;
            },
            () => read === reads && (loadFailed.val = true)
        );
    };
    return { config, loadFailed, load };
};

/**
 * The panel for one page. It sits beside the page when the page leaves room for it, else under the page's title as one
 * line that opens it. Returns null for a page whose system has no cheats.
 */
export const SystemCheats = (page, content) => {
    const cheats = cheatsOfPage(page);
    if (!cheats.length) return null;

    const side = van.state(false);
    const open = van.state(false);
    const openId = van.state(null);
    // The config: how strong the cheats are, read again each time the page is shown (Raw settings may have changed it).
    // Each save reads its own back.
    const { config, loadFailed, load } = useCheatsConfig();
    load();
    whenShown(page.id, load);

    const LoadFailed = () =>
        div(
            { class: "system-cheats__failed", hidden: () => !loadFailed.val, role: "status" },
            span("Couldn't read the settings."),
            button({ type: "button", class: "btn-quiet btn-sm", onclick: load }, "Try again")
        );
    const onCount = () => cheats.filter((cheat) => store.isCheatOn(cheat.cheat)).length;
    const headWords = () => [
        span({ class: "account-section__title" }, "Cheats"),
        span({ class: "account-section__note" }, "until restart"),
        span({ class: "account-section__meta system-cheats__count" }, () => (onCount() ? `${onCount()} on` : "")),
    ];
    const rows = div(
        { class: "tabbed-list__body system-cheats__rows", hidden: () => !side.val && !open.val },
        // Without the config no strength can be shown: said here, with a way to read it again.
        LoadFailed(),
        ...cheats.map((cheat) => CheatRow(cheat, { openId, config, drill: true }))
    );

    // A cheat's strength in the list's place, with its switch by its name. Back, or Escape, returns to its row.
    const ready = van.derive(() => Boolean(config.val));
    const back = () => {
        const was = openId.val;
        openId.val = null;
        // Once the list shows again.
        setTimeout(() =>
            rows.querySelector(`[data-cheat="${CSS.escape(was)}"] .row-opener`)?.focus({ preventScroll: true })
        );
    };
    const pane = div({ class: "strength-pane", hidden: () => !openId.val }, () => {
        const cheat = cheats.find((row) => row.cheat === openId.val);
        if (!cheat) return div();
        return div(
            { class: "strength-pane__in" },
            div(
                { class: "strength-pane__head" },
                button(
                    {
                        type: "button",
                        class: "strength-pane__back",
                        "aria-label": `${cheat.label}, back to the cheats`,
                        onclick: back,
                    },
                    Icons.Chevron({ dir: "left" }),
                    span(cheat.label)
                ),
                // One that takes a value is switched in its row, beside its field.
                kindOf(cheat.cheat) === "toggle" && !cheat.hint
                    ? StateSwitch({
                          checked: () => store.isCheatOn(cheat.cheat),
                          words: ["", ""],
                          name: cheat.label,
                          ownStatus: true,
                          onFlip: async (next) => {
                              const { ok, message } = await store.executeCheat(cheat.cheat, next);
                              if (!ok) throw new Error(plainReason(message));
                              return { ok };
                          },
                      })
                    : null
            ),
            div(
                { class: "strength-pane__body" },
                hasStrength(cheat.cheat) ? LoadFailed() : null,
                Details({ command: cheat.cheat, config, ready })
            )
        );
    });
    // Opened from its name, which is gone now: the keyboard goes on from Back. Not after a press in the menu's search,
    // where the browser would ring it, as the player just typed.
    let byPress = false;
    van.derive(() => {
        if (!openId.val) return;
        const quiet = byPress;
        byPress = false;
        setTimeout(() => {
            if (quiet) return;
            if ([document.body, null].includes(document.activeElement) || panel.contains(document.activeElement))
                pane.querySelector(".strength-pane__back")?.focus({ preventScroll: true });
        });
    });
    const panel = aside(
        {
            class: () =>
                `system-cheats ${side.val ? "is-side" : "is-folded"}${open.val ? " is-open" : ""}${openId.val ? " is-deep" : ""}`,
            "aria-label": `${page.tab ?? page.system} cheats`,
            onkeydown: (e) => {
                if (e.key !== "Escape") return;
                // In a field Escape takes back what was typed.
                if (openId.val) return e.target.matches("input[type=text]") ? undefined : back();
                if (side.val || !open.val) return;
                open.val = false;
                panel.querySelector(".system-cheats__toggle")?.focus();
            },
        },
        // The group carries the panel's edge, so the top bar's search hides all of it when no cheat matches.
        div(
            { class: "account-section tabbed-list no-tabs" },
            () =>
                side.val
                    ? div({ class: "account-section__header" }, ...headWords())
                    : button(
                          {
                              type: "button",
                              class: "account-section__header system-cheats__toggle row-opener",
                              "aria-expanded": () => String(open.val),
                              onclick: () => (open.val = !open.val),
                          },
                          ...headWords()
                      ),
            rows
        ),
        pane
    );

    // The list and a cheat's strength take each other's place under the pointer: the second press of a double one is none
    // on what came up there.
    let changedAt = -Infinity;
    van.derive(() => {
        void openId.val;
        changedAt = performance.now();
    });
    for (const type of ["pointerdown", "mousedown", "click"])
        panel.addEventListener(
            type,
            (e) => {
                if (!isSecondPress(e, changedAt)) return;
                e.preventDefault();
                e.stopPropagation();
            },
            true
        );

    // A search hit that came before the panel was in the page; place() shows it once the panel is.
    let showWhenPlaced = null;
    // A search hit on one of these cheats: open the list where it folds, and show the row.
    van.derive(() => {
        const { cheat, setting, focus, fill, n } = store.app.cheatFocus;
        const hit = cheats.find((row) => row.cheat === cheat);
        // Every tab lists the system's cheats; only the hit's own tab shows it (search opens that tab), and only the page
        // the search opened, not another page of the system still kept hidden (#321).
        const elsewhere =
            store.app.activeTab !== VIEWS.PAGES.id || (store.app.menuPage && store.app.menuPage !== page.id);
        if (!n || n === shownFocus || !hit || (hit.tab && hit.tab !== page.tab) || elsewhere) return;
        shownFocus = n;
        // Once the panel has its place (on a page the hit opens, a frame or two later) and is seen.
        const show = () => {
            if (panel.hidden) return (showWhenPlaced = show);
            open.val = true;
            const row = rows.querySelector(`[data-cheat="${CSS.escape(cheat)}"]`);
            // A setting the search found opens its cheat's strength and shows it there.
            if (setting) {
                byPress = !focus && openId.rawVal !== cheat;
                openId.val = cheat;
                return revealFound(() => pane.querySelector(`[data-setting="${CSS.escape(setting)}"]`), focus);
            }
            openId.val = null;
            // A value the search found ("Copper Ore"): it waits in the row's field, to run.
            const choice = fill && row?.querySelector(".value-fields__choice");
            if (choice) {
                choice.value = fill;
                choice.dispatchEvent(new Event("input"));
            }
            revealFound(() => row);
            // Keyboard: focus goes to what the row is for (its name that opens it, its switch, its field or Run).
            if (focus)
                setTimeout(
                    () =>
                        row
                            ?.querySelector(
                                ".row-opener, [role=switch], .value-fields__choice, .system-cheats__value, .system-cheats__run"
                            )
                            ?.focus(),
                    120
                );
        };
        show();
    });

    // Under a pressed thing (PressPage.js) a cheat's strength stands in the cheats' place while the window has room for all
    // of it there; else it takes the whole side from its top, and what stood there is back once it closes.
    let taken = null; // the side it stands in now
    const fit = () => {
        const box = openId.rawVal && side.rawVal ? panel.closest(".press-side") : null;
        if (taken && taken !== box) taken.removeAttribute("data-cheat-over");
        taken = box;
        pane.style.cssText = "";
        if (!box) return;
        const room = box.clientHeight - 8;
        // A long list scrolled up begins over the side's top, where nobody could see it.
        const from = Math.max(0, panel.getBoundingClientRect().top - box.getBoundingClientRect().top);
        const isFull = from + pane.offsetHeight > room;
        const top = isFull ? 0 : from;
        // An attribute: the side writes its classes anew as its page reads the game.
        box.setAttribute("data-cheat-over", isFull ? "full" : "part");
        pane.style.top = `${box.scrollTop + top}px`;
        pane.style.maxHeight = `${room - top}px`;
    };
    const sized = new ResizeObserver(fit);
    sized.observe(pane);
    // Another thing pressed on the page shows where it stands, or over it out of sight: the side is that one's again.
    content.addEventListener("click", ({ target }) => {
        if (!taken || taken.contains(target)) return;
        if (taken.scrollTop || taken.getAttribute("data-cheat-over") === "full") openId.val = null;
    });

    // Beside the page when the room right of it holds the panel, else under its title. Measured, not a media query: the
    // sidebar may be open or folded. PageFrame.js balances the page and this column in the window; the panel starts
    // under the search, and stands still while the list scrolls.
    // Placed again when the window or the page's width changes.
    const watcher = new ResizeObserver(() => place());
    // Open where the cheats fold, it stands in the page's place: the page behind it isn't seen, pressed or tabbed into.
    van.derive(() => content.toggleAttribute("data-behind-cheat", !side.val && Boolean(openId.val)));
    // A search of the page shows the page. A world's first page opens without naming it (menuPage is "").
    van.derive(() => {
        const elsewhere = store.app.menuPage && store.app.menuPage !== page.id;
        if (searchHits.val && openId.rawVal && !side.rawVal && !elsewhere) openId.val = null;
    });
    const shown = () => {
        panel.hidden = false;
        if (showWhenPlaced) {
            const show = showWhenPlaced;
            showWhenPlaced = null;
            show();
        }
        return true;
    };
    const place = () => {
        const box = content.parentElement;
        const header = content.querySelector(".account-tab-header");
        if (!box || !header || !box.clientWidth) return false;
        watcher.observe(box);
        watcher.observe(header);
        // A page whose right side is taken (PressPage.js) has room for them under what stands there.
        // One whose tabs have a side each has it in the one that shows.
        const slots = [...content.querySelectorAll("[data-cheats-slot]")];
        slots.forEach((each) => watcher.observe(each));
        const slot = slots.find((each) => each.clientWidth) ?? slots[0];
        if (slot?.clientWidth) {
            side.val = true;
            if (panel.parentElement !== slot) slot.append(panel);
            fit();
            return shown();
        }
        // The column stands at the same place on every page, a narrower page's too (PageFrame).
        const listEnd = parseFloat(box.closest(".pages-frame")?.style.getPropertyValue("--list-end")) || 0;
        // A page that has a right side on another of its tabs (`slot`) is as wide as the bar: its list ends there too.
        const taken = slot && listEnd ? listEnd : Math.max(header.offsetWidth, listEnd);
        const room = box.clientWidth - taken - SIDE.gap;
        side.val = room >= SIDE.min;
        if (side.val) {
            if (panel.parentElement !== box) box.append(panel);
            const top = document.querySelector(".menu-top__row")?.getBoundingClientRect().bottom ?? 0;
            const left = box.getBoundingClientRect().left + taken + SIDE.gap;
            panel.style.setProperty("--cheats-left", `${left}px`);
            panel.style.setProperty("--cheats-top", `${top}px`);
            panel.style.setProperty("--cheats-width", `${Math.min(room, SIDE.max)}px`);
        } else {
            if (panel.previousElementSibling !== header) header.after(panel);
        }
        return shown();
    };
    // The page's header may come a frame or two after the page itself. A page not on screen by then (left at once, or
    // the menu hidden) stops asking every frame and is placed when it shows: its content grows from nothing.
    let frames = 60;
    // It waits in the page, not outside the document: VanJS drops what follows a state on a node that is outside it when
    // it cleans up (once a second), and the button then took every press and never opened.
    panel.hidden = true;
    content.append(panel);
    const tryPlace = () => place() || (--frames ? requestAnimationFrame(tryPlace) : watcher.observe(content));
    requestAnimationFrame(tryPlace);
    return panel;
};
