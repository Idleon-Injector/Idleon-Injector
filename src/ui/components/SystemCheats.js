/**
 * A system's own cheats, beside its page (#23). Lumi: "we have space on the right, cant we put a cheats menu in our
 * current design on the side?" On a wide window the list stands in the free room right of the page; where the page has
 * no room beside it (the overlay, a phone, a table page on a smaller screen) it folds into one line under the title
 * that opens the same list in place. A tabbed system shows the open tab's cheats and the ones for every tab
 * (menu/pageCheats.js).
 *
 * Built from the page's own pieces: the quiet group (`ListPanel` + the section header, like Stamps' "Gem shop"), a row
 * per cheat with its short label first and its command small under it (`RowTitles`), the one on/off switch
 * (`StateSwitch`), and a cheat's settings in the row it opens (`row-opener`, `row-detail`) as the shared value rows
 * (`EditableNumberRow`), an on/off setting with the same switch. A switch runs the cheat the way the Cheats area does
 * (`store.executeCheat`), so it is on until the injector restarts; the row's Autostart turns it on at every start. A
 * command (a reset, an unlock) gets a Run button instead, with a field when it takes a value.
 */

import van from "../vendor/van-1.6.0.js";
import store from "../state/store.js";
import { VIEWS } from "../state/constants.js";
import { fetchConfig, inConfigTurn, saveConfigPart } from "../services/api.js";
import { hasPicture } from "../services/pagePictures.js";
import { parseFunction, generateFunctionString, FUNCTION_TYPES } from "../utils/functionParser.js";
import { configDescriptions, configSwitches } from "../config/configDescriptions.js";
import { cheatsOfPage } from "../menu/pageCheats.js";
import { cheatOf, entriesOf } from "../menu/cheatIndex.js";
import { VALUE_COMMANDS, valuesOf } from "../menu/valueCommands.js";
import { ValueFields, notANumber, withArticle } from "./ValueFields.js";
import { settingLabel, whenShown } from "../menu/menuModel.js";
import { revealFound } from "../utils/index.js";
import { Icons } from "../assets/icons.js";
import { AccountRow, RowMore, RowTitles } from "./views/account/components/AccountRow.js";
import { StateSwitch } from "./views/account/components/StateSwitch.js";
import { EditableNumberRow } from "./views/account/EditableNumberRow.js";
import { joinClasses } from "./views/account/accountShared.js";
import { Said, clickAgain, plainReason, replay, useSaid } from "./inPlace.js";
import { PagePicture } from "./PagePicture.js";
import { withTooltip } from "./Tooltip.js";
import { isPinned, setPinned, takePins } from "../menu/pins.js";
import {
    autostarts,
    setAutostart,
    startsOf,
    startsWithGroup,
    startup,
    startValueOf,
    takeStartup,
} from "../menu/autostart.js";

const { aside, button, div, input, span } = van.tags;

const { MULTIPLY, DIVIDE, FIXED, PASSTHROUGH } = FUNCTION_TYPES;
const SIGN = { [MULTIPLY]: "×", [DIVIDE]: "÷", [FIXED]: "=" };

const at = (config, path) => path.reduce((node, key) => node?.[key], config.cheatConfig);
const nest = (path, value) => path.reduceRight((inner, key) => ({ [key]: inner }), value);

/**
 * A cheat's settings, from the setting descriptions: every setting under its command's path ("w3 buildspd" ->
 * cheatConfig.w3.buildspd, "w3 worshipspeed" -> cheatConfig.w3.WorshipSpeed). Each is `{ path, label, on }` for an
 * on/off one (true/false, or `on` in its cheat row: the value the game checks for), `{ path, label, op }` when the
 * panel edits its number (× ÷ =, or a plain number), or counted in `more` for the Config page (lists, words, formulas).
 * ponytail: matched by name, so a setting kept under another name than its command shows only on the Config page.
 */
const settingsOf = (command, config) => {
    const words = command.toLowerCase().split(" ");
    const settings = [];
    let more = 0;
    for (const [key, description] of Object.entries(configDescriptions)) {
        const path = key.split(".").slice(1);
        if (!words.every((word, i) => path[i]?.toLowerCase() === word)) continue;
        const value = at(config, path);
        if (value === undefined) continue;
        const on = typeof value === "boolean" ? true : configSwitches[key];
        if (on !== undefined) {
            settings.push({ path, label: settingLabel(key, description), on });
            continue;
        }
        const parsed = typeof value === "number" ? null : parseFunction(value);
        const lowerIsBetter = description.includes("lower is better");
        const op =
            typeof value === "number"
                ? "number"
                : parsed.type === PASSTHROUGH
                  ? lowerIsBetter
                      ? DIVIDE
                      : MULTIPLY
                  : [MULTIPLY, DIVIDE, FIXED].includes(parsed.type)
                    ? parsed.type
                    : null;
        if (!op) {
            more++;
            continue;
        }
        settings.push({ path, label: settingLabel(key, description), op });
    }
    return { settings, more };
};

/** A setting's number as the panel shows it: what follows × ÷ =, or the number itself; 1 for "(t) => t". */
const shownNumber = (value) => (typeof value === "number" ? value : (parseFunction(value).value ?? 1));

/** One setting of a cheat: its number after × ÷ or =, saved to the config file on Enter or on leaving the field. */
const SettingRow = (setting, valueState) =>
    EditableNumberRow({
        valueState,
        inputMode: "float",
        normalize: (raw) => {
            const n = Number(raw);
            if (!Number.isFinite(n)) return null;
            if ((setting.op === MULTIPLY || setting.op === DIVIDE) && n <= 0) throw new Error("Above 0");
            if (n < 0) throw new Error("0 or more");
            return n;
        },
        write: async (next) => {
            const value = setting.op === "number" ? next : generateFunctionString(setting.op, next);
            const { config } = await saveConfigPart(() => ({ cheatConfig: nest(setting.path, value) }));
            return shownNumber(at(config, setting.path));
        },
        renderInfo: () => span({ class: "account-row__name" }, setting.label),
        renderBadge: () => SIGN[setting.op] ?? "",
        rowClass: "system-cheats__setting",
    });

/** Whether an on/off setting is on: true, or `(t) => on`; the game's own value (`(t) => t`) is off. */
const settingIsOn = (setting, value) => {
    if (setting.on === true) return value === true;
    const parsed = parseFunction(value);
    return parsed.type === FIXED && parsed.value === setting.on;
};

/** An on/off setting: the panel's one switch, saved to the config file on flip and read back. */
const SettingSwitch = (setting, onState) =>
    AccountRow({
        rowClass: "system-cheats__setting",
        info: span({ class: "account-row__name" }, setting.label),
        controls: StateSwitch({
            checked: () => onState.val,
            words: ["On", ""],
            name: setting.label,
            ownStatus: true,
            onFlip: async (next) => {
                const value =
                    setting.on === true ? next : generateFunctionString(next ? FIXED : PASSTHROUGH, setting.on);
                const { config } = await saveConfigPart(() => ({ cheatConfig: nest(setting.path, value) }));
                onState.val = settingIsOn(setting, at(config, setting.path));
                return onState.val === next ? { ok: true } : { ok: false, error: new Error("Not saved") };
            },
        }),
    });

/** "toggle" for an on/off cheat, "run" for a command, "" until the cheat list has loaded. */
const kindOf = (command) => {
    if (VALUE_COMMANDS[command]) return "run";
    const row = cheatOf(store.data.cheats, command);
    return row ? (row.toggle ? "toggle" : "run") : "";
};

// The hints whose value is a number; any other value is words (a skill, an attribute).
const NUMBERS = ["1-25", "amount", "minutes", "number", "points", "size", "slot", "speed", "times"];

/** A command's value field (a ribbon level, a twin's number), for a value the panel has no list of. */
const ValueField = (cheat) =>
    input({
        type: "text",
        class: "system-cheats__value",
        ...(NUMBERS.includes(cheat.hint) && { inputmode: "decimal" }),
        placeholder: cheat.hint.charAt(0).toUpperCase() + cheat.hint.slice(1),
        "aria-label": `${cheat.label}: ${cheat.hint}`,
    });

/** What a pin says on its row when its save fails; the next pin that saves takes it away. */
export const PIN_FAILED = "Couldn't save the pin. Try again.";

/**
 * The pin that keeps a cheat in Home's Pinned list (menu/pins.js). It rests hidden in its own room before the controls
 * (nothing moves when it shows), shows while the row is pointed at or the pin has keyboard focus, and stays once pinned.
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
                "aria-label": `Pin ${label} to Home`,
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
        () => (isPinned(command) ? "Unpin" : "Pin to Home")
    );

/** What Autostart says on its row when its save fails; the next one that saves takes it away. */
export const AUTOSTART_FAILED = "Couldn't save. Try again.";

/**
 * Autostart: whether the cheat turns on by itself when the injector starts (menu/autostart.js), a box with a tick and
 * the word. It shows like the pin, in room of its own; one that starts by itself but is off now stays in sight. `asked`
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
        if (!next) kept = action;
        setAutostart(cheat, next, action).then(
            () => said.val?.text === AUTOSTART_FAILED && clear(),
            () => say("failed", AUTOSTART_FAILED)
        );
        // A dangerous cheat's goes once it's out of the list: from the keyboard, focus stays on the row.
        if (dangerous && !next && e.detail === 0)
            e.currentTarget.closest("[data-cheat]").querySelector("[role=switch], .system-cheats__run")?.focus();
    };
    return button(
        {
            type: "button",
            class: () => `auto-start${isAuto() ? " is-auto" : ""}`,
            "aria-pressed": () => String(isAuto()),
            "aria-label": `Autostart ${label}`,
            // Started through its group ("w4" starts every W4 cheat): only the group's own row changes that.
            title: () => (startsWithGroup(cheat) ? `Starts with ${startsWithGroup(cheat)}` : ""),
            // Not before the cheat list: without it a value can't be told from a command.
            disabled: () => startup.val === null || !store.data.cheats.length || startsWithGroup(cheat) !== "",
            // One that can wipe the save isn't offered; one already in the list can be taken out.
            hidden: () => Boolean(dangerous) && !isAuto(),
            onclick: press,
        },
        span({ class: "auto-start__box", "aria-hidden": "true" }, Icons.Check()),
        "Autostart"
    );
};

/**
 * A cheat: its label and its command, then what it takes: a switch for an on/off cheat, a Run button
 * for a command, and a field first when it takes a value. A cheat with settings opens them under it from its name.
 * What a press did, or why it couldn't, is said under the command. Before the controls come its Autostart and its pin,
 * on a touch screen behind the row's "…". Shared with the Cheats area (views/Cheats.js), where a `dangerous` cheat's Run
 * asks "Click again" first, and with Home's lists: On leaves out the pin (`pin`), Pinned hears its press (`onPin`), and
 * both add their own classes (`rowClass`) and the picture of the cheat's page (`art`, "" for one without: its room
 * stays, so the names line up). As an `answer` of the menu's search it has its control alone: its name is a button that
 * leads to the cheat (the answer hears the press), the line under it says where it is (`where`) and gives way to what a
 * press did, and a value the words named is `picked` already.
 */
export const CheatRow = (
    cheat,
    { openId, config, pin = true, onPin = null, rowClass = () => "", art = null, answer = null }
) => {
    const { said, say, clear } = useSaid();
    const isOpen = () => openId.val === cheat.cheat;
    // Made again when the row learns it has settings (it then opens them), so the words never move between parents.
    const titles = () => div({ class: "system-cheats__titles" }, RowTitles({ bonus: cheat.label, name: cheat.cheat }));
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
            const number = NUMBERS.includes(cheat.hint);
            if (!value())
                return {
                    at: field,
                    reason: `Needs ${withArticle(number ? "number" : cheat.hint.split(" ")[0])}`,
                    empty: true,
                };
            if (number && notANumber(value())) return { at: field, reason: notANumber(value()) };
        }
        const read = fields?.read();
        if (read?.refuse) return { at: read.field, reason: read.refuse, empty: read.empty };
        return { action: read?.action ?? (field ? `${cheat.cheat} ${value()}` : cheat.cheat) };
    };
    const refuse = ({ at, reason }) => {
        replay(at, "refused");
        say("refused", reason);
    };

    // A second press while it runs is let go: a command like "add chips" would run twice.
    let running = false;
    const run = async (e) => {
        const runButton = e.currentTarget;
        if (running) return;
        const asked = command();
        if (!asked.action) return refuse(asked);
        // One that wipes or changes the save for good asks on its own button first.
        if (cheat.dangerous && !clickAgain(runButton, `run ${asked.action}`)) return;
        running = true;
        try {
            const result = await store.executeCheat(asked.action);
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
                if (!result.ok) say("failed", plainReason(result.message));
                return { ok: result.ok };
            },
        });

    // The settings this cheat has, once the config is read; a row with none has no opener.
    const found = () => (config.val ? settingsOf(cheat.cheat, config.val) : { settings: [], more: 0 });
    // A state, so a new read of the config redraws the opener only when the row gains or loses settings.
    const hasDetail = van.derive(() => found().settings.length > 0 || found().more > 0);
    const values = new Map();
    const valueOf = (setting) => {
        const key = setting.path.join(".");
        if (!values.has(key)) values.set(key, van.state(""));
        const state = values.get(key);
        const stored = at(config.rawVal, setting.path);
        state.val = "on" in setting ? settingIsOn(setting, stored) : String(shownNumber(stored));
        return state;
    };
    // The settings rows are made again only when which settings there are changes (#321): a new read of the config puts
    // its numbers in the rows' states, so a focused field keeps its focus and its save state.
    const shape = van.derive(() =>
        JSON.stringify([found().settings.map(({ path, on, op }) => [path, on, op]), found().more])
    );
    van.derive(() => found().settings.forEach(valueOf));

    const line = Said({ said, className: "system-cheats__said" });
    line.setAttribute("data-command", cheat.cheat); // it stands beside the command where there is room (system-cheats.css)
    const buttons = answer ? null : RowMore({}, cheat.label);
    const row = AccountRow({
        rowClass: () =>
            joinClasses(
                "system-cheats__row",
                buttons && "has-more",
                fields && "system-cheats__row--value",
                field && "system-cheats__row--field",
                art !== null && "has-art",
                isOpen() && "is-open",
                // Starts by itself but is off now: its Autostart stays in sight.
                autostarts(cheat.cheat) && !store.isCheatOn(cheat.cheat) && "is-waiting",
                buttons?.open() && "is-more",
                rowClass()
            ),
        rowProps: { "data-cheat": cheat.cheat },
        info: answer
            ? leads()
            : [
                  () =>
                      hasDetail.val
                          ? button(
                                {
                                    type: "button",
                                    class: "row-opener",
                                    "aria-expanded": () => String(isOpen()),
                                    onclick: () => (openId.val = isOpen() ? null : cheat.cheat),
                                },
                                titles()
                            )
                          : titles(),
                  line,
                  AutostartButton(cheat, { said, say, clear, asked: command, refuse }),
              ],
        // Rebuilt only when the kind is first known, so a switch keeps its state as cheats turn on and off.
        controls: () =>
            div(
                { class: "system-cheats__controls" },
                field,
                fields?.element,
                kind.val === "toggle"
                    ? toggle()
                    : kind.val === "run"
                      ? button(
                            {
                                type: "button",
                                class: `${cheat.dangerous ? "btn-danger" : "btn-quiet"} btn-sm system-cheats__run`,
                                onclick: run,
                            },
                            "Run"
                        )
                      : null
            ),
    });
    const [info, controls] = row.children;
    if (art !== null) row.insertBefore(span({ class: "row-art" }, hasPicture(art) ? PagePicture(art, 44) : null), info);
    if (pin) row.insertBefore(PinButton(cheat.cheat, cheat.label, { said, say, clear }, onPin), controls);
    if (buttons) row.append(buttons.button);
    row.append(
        div({ class: "row-detail", hidden: () => !isOpen() }, () => {
            void shape.val;
            const { settings, more } = config.rawVal
                ? settingsOf(cheat.cheat, config.rawVal)
                : { settings: [], more: 0 };
            return div(
                // Each carries its key, so a setting the menu search picked is found in its row.
                ...settings.map((setting) => {
                    const settingRow = ("on" in setting ? SettingSwitch : SettingRow)(setting, valueOf(setting));
                    settingRow.setAttribute("data-setting", `cheatConfig.${setting.path.join(".")}`);
                    return settingRow;
                }),
                more
                    ? button(
                          {
                              type: "button",
                              class: "system-cheats__more",
                              onclick: () => store.navigateToCheatConfig(cheat.cheat),
                          },
                          settings.length ? "More settings in Config" : "Settings in Config",
                          Icons.Arrow()
                      )
                    : null
            );
        })
    );
    return row;
};

/** The cheats column beside a page: the gap before it and its narrowest and widest width, in px. */
export const SIDE = { gap: 48, min: 280, max: 330 };

// The newest search hit a panel showed, so a panel made later for another tab doesn't show it again.
let shownFocus = 0;

/**
 * The cheats' config, read on `load()`, with the pins and the startup list it holds; a failed read sets `loadFailed` until
 * one works. It waits for the saves asked for before it. Only the newest read's answer counts, so an older one that ends
 * last can't put back old numbers or a failure that no longer holds.
 */
export const useCheatsConfig = () => {
    const config = van.state(null);
    const loadFailed = van.state(false);
    let reads = 0;
    const load = () => {
        const read = ++reads;
        return inConfigTurn(fetchConfig).then(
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
    // The config: the settings' numbers, read again each time the page is shown (the Config page may have changed
    // them). Each save reads its own back.
    const { config, loadFailed, load } = useCheatsConfig();
    load();
    whenShown(page.id, load);

    const onCount = () => cheats.filter((cheat) => store.isCheatOn(cheat.cheat)).length;
    const headWords = () => [
        span({ class: "account-section__title" }, "Cheats"),
        span({ class: "account-section__note" }, "until restart"),
        span({ class: "account-section__meta system-cheats__count" }, () => (onCount() ? `${onCount()} on` : "")),
    ];
    const rows = div(
        { class: "tabbed-list__body system-cheats__rows", hidden: () => !side.val && !open.val },
        // Without the config the settings aren't known: said here, with a way to read it again.
        div(
            { class: "system-cheats__failed", hidden: () => !loadFailed.val, role: "status" },
            span("Couldn't read the settings."),
            button({ type: "button", class: "btn-quiet btn-sm", onclick: load }, "Try again")
        ),
        ...cheats.map((cheat) => CheatRow(cheat, { openId, config }))
    );
    const panel = aside(
        {
            class: () => `system-cheats ${side.val ? "is-side" : "is-folded"}${open.val ? " is-open" : ""}`,
            "aria-label": `${page.tab ?? page.system} cheats`,
            onkeydown: (e) => {
                if (e.key !== "Escape" || side.val || !open.val) return;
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
        )
    );

    // A search hit that came before the panel was in the page; place() shows it once the panel is.
    let showWhenPlaced = null;
    // A search hit on one of these cheats: open the list where it folds, and show the row.
    van.derive(() => {
        const { cheat, setting, focus, fill, n } = store.app.cheatFocus;
        const hit = cheats.find((row) => row.cheat === cheat);
        // Every tab lists the system's cheats; only the hit's own tab shows it (search opens that tab), and only the page
        // the search opened, not another page of the system still kept hidden (#321).
        // A page cheat's setting opens in the Cheats area's drawer, not on its page.
        const elsewhere =
            store.app.activeTab !== VIEWS.PAGES.id || (store.app.menuPage && store.app.menuPage !== page.id);
        if (!n || n === shownFocus || !hit || (hit.tab && hit.tab !== page.tab) || elsewhere) return;
        shownFocus = n;
        // Once the panel is in the page (a page the hit opens places it a frame or two later): VanJS drops the bindings
        // of a panel that isn't in the page yet when a state changes.
        const show = () => {
            if (!panel.isConnected) return (showWhenPlaced = show);
            open.val = true;
            const row = rows.querySelector(`[data-cheat="${CSS.escape(cheat)}"]`);
            // A setting the search found opens its cheat's row and shows it there; one the panel doesn't list (Config
            // only) shows the opened row with its "Settings in Config".
            if (setting) {
                openId.val = cheat;
                revealFound(
                    () => row?.querySelector(`[data-setting="${CSS.escape(setting)}"]`) ?? (config.rawVal ? row : null),
                    focus
                );
                return;
            }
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

    // Beside the page when the room right of it holds the panel, else under its title. Measured, not a media query: the
    // sidebar may be open or folded. PageFrame.js balances the page and this column in the window; the panel starts
    // under the search, and stands still while the list scrolls.
    // Placed again when the window or the page's width changes.
    const watcher = new ResizeObserver(() => place());
    const place = () => {
        const pane = content.parentElement;
        const header = content.querySelector(".account-tab-header");
        if (!pane || !header || !pane.clientWidth) return false;
        watcher.observe(pane);
        watcher.observe(header);
        // The column stands at the same place on every page, a narrower page's too (PageFrame).
        const listEnd = pane.closest(".pages-frame")?.style.getPropertyValue("--list-end");
        const taken = Math.max(header.offsetWidth, parseFloat(listEnd) || 0);
        const room = pane.clientWidth - taken - SIDE.gap;
        side.val = room >= SIDE.min;
        if (side.val) {
            if (panel.parentElement !== pane) pane.append(panel);
            const top = document.querySelector(".menu-top__row")?.getBoundingClientRect().bottom ?? 0;
            const left = pane.getBoundingClientRect().left + taken + SIDE.gap;
            panel.style.setProperty("--cheats-left", `${left}px`);
            panel.style.setProperty("--cheats-top", `${top}px`);
            panel.style.setProperty("--cheats-width", `${Math.min(room, SIDE.max)}px`);
        } else if (panel.previousElementSibling !== header) header.after(panel);
        if (showWhenPlaced && panel.isConnected) {
            const show = showWhenPlaced;
            showWhenPlaced = null;
            show();
        }
        return true;
    };
    // The page's header may come a frame or two after the page itself. A page not on screen by then (left at once, or
    // the menu hidden) stops asking every frame and is placed when it shows: its content grows from nothing.
    let frames = 60;
    const tryPlace = () => place() || (--frames ? requestAnimationFrame(tryPlace) : watcher.observe(content));
    requestAnimationFrame(tryPlace);
    return panel;
};
