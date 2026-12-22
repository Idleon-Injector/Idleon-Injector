/**
 * The menu's one search: systems, pages, worlds and areas, including their old injector names, then every cheat
 * and cheat setting, then the commands the terminal suggests (drop an item, spawn a monster, ...).
 * Picking a cheat shows its row on the Cheats page; it never runs it. Picking a command turns the box into a
 * command box holding its text: Enter runs it (a dangerous one asks for a second Enter), Esc goes back.
 * What the command did shows in a short line under the box (#77): it lands in the game, out of sight.
 * The bar always searches the whole menu. On a page with rows, typing filters the rows (`createPageSearch`) and
 * nothing covers them: a slim line under the box says "4 more in the menu · Show", and Show or Down opens the whole
 * list, Esc folds it back. Pages without rows show the list as they type. In the list, what's on the open page comes
 * first, "On this page" (its rows, its tabs, and the cheats and settings of its Cheats panel). Settings go by their
 * panel names, never their config paths. The menu's search waits for a 120 ms pause in typing (`menuQuery`); the rows
 * follow every key.
 */

import van from "../vendor/van-1.6.0.js";
import vanX from "../vendor/van-x-0.6.3.js";
import store from "../state/store.js";
import { VIEWS } from "../state/constants.js";
import { Icons } from "../assets/icons.js";
import { menuSearchEntries, menuTree } from "../menu/pageRegistry.js";
import {
    cheatSearchEntries,
    commandHint,
    isDangerousCommand,
    optionSearchEntries,
    primeSearch,
    searchMenu,
} from "../menu/menuModel.js";
import { createPageSearch, searchHits } from "../menu/pageSearch.js";
import { pageRowOf } from "../menu/pageCheats.js";
import { revealFound } from "../utils/index.js";
import { configDescriptions } from "../config/configDescriptions.js";
import { titleOnBar } from "./PageFrame.js";
import { Said, plainReason, useSaid } from "./inPlace.js";
import { pageNow, worldNow } from "./views/Pages.js";
import { pickedSlot } from "./views/account/AccountOptionsTab.js";

const { div, input, span, button, kbd } = van.tags;

/** How long the menu's search waits for a pause in typing; the page's rows don't wait. */
export const MENU_WAIT_MS = 120;

// The results come in quiet groups, this page first: each group where its best result ranked, its results in order.
const GROUP_NAMES = {
    Here: "On this page",
    Page: "Pages",
    Cheat: "Cheats",
    Setting: "Settings",
    Option: "Account Options",
    Command: "Commands",
};
const groupOf = (result) => (result.here ? "Here" : (result.kind ?? "Page"));
const inGroups = (hits) => {
    const order = [...new Set(hits.map(groupOf))];
    return order.flatMap((group) => hits.filter((hit) => groupOf(hit) === group));
};

// Views outside the menu's pages whose rows the bar searches, by tab; each pane carries its id as `data-page`.
const VIEW_PAGES = {
    [VIEWS.CHEATS.id]: { id: "cheats", system: "Cheats" },
    [VIEWS.ACCOUNT_OPTIONS.id]: { id: "account-options", system: "Account Options" },
    [VIEWS.CONFIG.id]: { id: "settings", system: "Settings" },
    [VIEWS.RAW.id]: { id: "raw", system: "Raw settings" },
};

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
// "Cheat · Cheats › W1" -> "Cheats › W1": the group already says what it is.
const place = (result) => result.where.replace(/^\w+ · /, "");
/** A result's two lines: its name in the page's own words, then where it is or what it does, small. */
const resultLines = (result, showWord) => {
    // A setting by the name its cheat's panel gives it; under it, what it's about and where it sits, in words.
    if (result.kind === "Setting") return [result.label, result.note];
    // A row of the open page: its name, then the tab and section it's in. "12 more" closes the list onto the page.
    if (result.kind === "Row" || (result.here && result.note)) return [result.label, result.note];
    if (result.kind === "Command" && result.named) return [result.label, result.command];
    // A slot by its number and name, what it does under it; the rest in one line that opens the page searched.
    if (result.kind === "Option") return result.more ? [result.label, ""] : [result.label, result.description];
    if (result.kind) return [result.label, result.description ? capital(result.description) : place(result)];
    // A place (a part of the open page carries the page's name as its `where`).
    return [result.label, [result.where, showWord ? `matches "${result.matched}"` : ""].filter(Boolean).join(" · ")];
};

export const MenuSearch = () => {
    const query = van.state("");
    const open = van.state(false);
    const highlight = van.state(0);
    // The command being edited ({ command, message } from a Command result), or null while searching.
    const command = van.state(null);
    // A dangerous command waiting for its second Enter.
    const armed = van.state(false);
    // The last command run and what it did, said under the box until the player types again.
    const ran = van.state("");
    const { said, say, clear } = useSaid(6000);
    let runs = 0;
    // ponytail: the Cheats page's own list (loaded at start), so a cheat the game adds is found without a list here.
    const cheatEntries = van.derive(() => cheatSearchEntries(store.data.cheats, configDescriptions, menuTree.val));
    // Account Options' slots by the names the page shows (the slot list it reads too), never by reading the game.
    const optionEntries = van.derive(() => optionSearchEntries(store.data.accountSchema));
    const entries = van.derive(() => [...menuSearchEntries.val, ...cheatEntries.val, ...optionEntries.val]);
    // The slot list loads with the search's first use, once; the page then reuses it. A failed load tries again then.
    let optionsLoading = null;
    const loadOptionNames = () => {
        if (optionsLoading || Object.keys(store.data.accountSchema).length) return;
        optionsLoading = fetch("/config/optionsAccountSchema.json")
            .then((response) => (response.ok ? response.json() : null))
            .then((schema) => {
                if (schema && !Object.keys(store.data.accountSchema).length)
                    store.data.accountSchema = vanX.noreactive(schema);
            })
            .catch(() => {})
            .finally(() => (optionsLoading = null));
    };
    van.derive(() => {
        const list = entries.val;
        if (open.rawVal) setTimeout(() => primeSearch(list));
    });
    // The open page (null off the pages), whose rows the bar filters. The Cheats area and Account Options are searched
    // like a page.
    const openPage = van.derive(
        () =>
            VIEW_PAGES[store.app.activeTab] ??
            (store.app.activeTab === VIEWS.PAGES.id && menuTree.val ? (pageNow(worldNow(menuTree.val)) ?? null) : null)
    );
    const pageSearch = createPageSearch();
    const pageName = () => openPage.val && (openPage.val.tab ?? openPage.val.system);

    // What of the menu sits on the open page. A part of it (a tab, a cavern, a heading, a button), a cheat of its Cheats panel, or a
    // setting of one of those cheats; the page itself is where the player already is.
    // Kept per page: whether an entry is on it never changes while the page is open.
    let hereOf = new WeakMap();
    let herePage = null;
    const isHere = (entry) => {
        if (herePage !== openPage.rawVal) {
            hereOf = new WeakMap();
            herePage = openPage.rawVal;
        }
        if (!hereOf.has(entry)) hereOf.set(entry, isHereNow(entry));
        return hereOf.get(entry);
    };
    const isHereNow = (entry) => {
        const page = openPage.rawVal;
        if (!page || !page.world) return false;
        const target = entry.target ?? {};
        if (!entry.kind) return target.page === page.id && Boolean(target.tab || target.part);
        if (entry.kind !== "Cheat" && entry.kind !== "Setting") return false;
        const row = pageRowOf(entry.kind === "Setting" ? target.cheat : entry.command);
        return Boolean(row) && row.key === `${page.world}:${page.system}` && (!row.tab || row.tab === page.tab);
    };
    const ROWS_SHOWN = 3;
    // The page's rows the bar left on screen, as results: name first, then the tab and section they're in.
    const rowResults = (hits) => {
        if (!hits || !hits.size) return [];
        const q = query.val.trim().toLowerCase();
        // A list's panes and tabs are read once for all its rows.
        const lists = new Map();
        const tabOf = (list, pane) => {
            if (!lists.has(list))
                lists.set(list, {
                    panes: [...list.querySelectorAll(":scope > .tabbed-list__body > .account-page-pane")],
                    tabs: [...list.querySelectorAll(".tabbed-list__tabs [role=tab]")],
                });
            const { panes, tabs } = lists.get(list);
            return tabs[panes.indexOf(pane)];
        };
        const rows = [...hits].map((row) => {
            const name = (
                row.querySelector(".account-row__name") ??
                row.querySelector(".item-slot__name") ??
                row.querySelector(".account-row__info") ??
                row
            ).textContent
                .trim()
                .replace(/\s+/g, " ");
            // Its tab (or cavern, in a picker): by the page's own tab names, else the tab button's words.
            const pane = row.closest(".tabbed-list__body > .account-page-pane");
            const list = pane?.closest(".tabbed-list");
            const tab = list ? tabOf(list, pane) : undefined;
            const section = row
                .closest(".account-section")
                ?.querySelector(".account-section__title")
                ?.textContent.trim();
            const tabName =
                openPage.val?.tabs?.find((t) => t.id === pane?.dataset.tab)?.label ??
                tab?.textContent.replace(/\s*·.*$/, "").trim();
            return {
                kind: "Row",
                here: true,
                label: name,
                note: [tabName, section !== tabName ? section : ""].filter(Boolean).join(" · ") || pageName(),
                row,
                tab,
                paneTab: pane?.classList.contains("account-page-pane--hidden") ? pane.dataset.tab : "",
                byName: name.toLowerCase().includes(q),
            };
        });
        // By name before by bonus, then in the page's order.
        rows.sort((a, b) => Number(b.byName) - Number(a.byName));
        return rows;
    };
    // The words the menu is searched for: the typed words once typing pauses (120 ms), at once when the box empties.
    // Searching every entry is the slow part (about 20 ms a key on a slow machine); the rows still follow every key.
    const menuQuery = van.state("");
    let menuTimer = 0;
    const flushMenu = () => {
        clearTimeout(menuTimer);
        menuQuery.val = query.rawVal;
    };
    van.derive(() => {
        const text = query.val;
        clearTimeout(menuTimer);
        if (!text.trim() || command.rawVal) menuQuery.val = text;
        else menuTimer = setTimeout(flushMenu, MENU_WAIT_MS);
    });
    // On a page with rows the whole list shows only when the player asks (Show, or Down).
    const listOpen = van.state(false);
    const rowsPage = () => pageSearch.hasRows.val;
    // The menu's matches for the words, without the page's rows: kept per words, so Show and Down don't search again.
    // Kept per entries and page too, and read tracked, so a list that loads after the typing (Account Options' slots)
    // refreshes the results and the "more" count.
    let menuCache = new Map();
    let cachedFor = [];
    const menuMatches = (q) => {
        const list = entries.val;
        const page = openPage.val;
        if (cachedFor[0] !== list || cachedFor[1] !== page) {
            cachedFor = [list, page];
            menuCache = new Map();
        }
        if (!menuCache.has(q)) {
            const all = searchMenu(list, q);
            const parts = all.filter(isHere);
            const settingsHere = searchMenu(list, q, (e) => e.kind === "Setting" && isHere(e)).filter(
                (hit) => !parts.some((p) => p.target?.setting && p.target.setting === hit.target.setting)
            );
            // A part of the page by its page's name; a cheat of its panel by the panel's own name.
            const placesHere = parts.filter((p) => !p.kind).map((p) => ({ ...p, here: true, where: pageName() }));
            const cheatsHere = [...parts.filter((p) => p.kind), ...settingsHere].map((p) =>
                p.kind === "Setting"
                    ? { ...p, here: true, note: p.noteHere }
                    : { ...p, here: true, label: pageRowOf(p.command)?.label ?? p.label, note: `${p.command} · Cheats` }
            );
            const hereParts = [...placesHere, ...cheatsHere].slice(0, 4);
            const elsewhere = all.filter((hit) => !isHere(hit)).slice(0, Math.max(3, 8 - hereParts.length));
            menuCache.set(q, {
                placesHere: hereParts.filter((p) => !p.kind),
                cheatsHere: hereParts.filter((p) => p.kind),
                elsewhere,
            });
        }
        return menuCache.get(q);
    };
    // Without what the page's own rows already say.
    const offScreen = (hits) => {
        const names = new Set(
            [...(searchHits.val ?? [])].map((row) =>
                row.querySelector(".account-row__name")?.textContent.trim().toLowerCase()
            )
        );
        return hits.filter(
            ({ label, target }) => !target.part || target.page !== openPage.val?.id || !names.has(label.toLowerCase())
        );
    };
    // "4 more in the menu": what the whole list adds to the rows the page already shows.
    const moreInMenu = van.derive(() => {
        if (command.val || !rowsPage() || !menuQuery.val.trim()) return 0;
        const { placesHere, cheatsHere, elsewhere } = menuMatches(menuQuery.val);
        return offScreen(placesHere).length + cheatsHere.length + offScreen(elsewhere).length;
    });
    const showMore = () =>
        Boolean(open.val && query.val.trim() && rowsPage() && !listOpen.val && !command.val && moreInMenu.val);
    const NONE = [];
    // The list for the menu words `q`: what's on this page first, then the rest of the menu.
    const resultsFor = (q) => {
        if (command.val || !q.trim()) return NONE;
        if (rowsPage() && !listOpen.val) return NONE;
        const { placesHere, cheatsHere, elsewhere } = menuMatches(q);
        const rows = rowResults(searchHits.val);
        // Names first: the page's parts, rows by name, its cheats and settings; rows found by their bonus last.
        const named = rows.filter((r) => r.byName).slice(0, ROWS_SHOWN);
        const byBonus = rows.filter((r) => !r.byName).slice(0, Math.max(0, ROWS_SHOWN - named.length));
        const here = [...offScreen(placesHere), ...named, ...cheatsHere, ...byBonus];
        const more = rows.length - named.length - byBonus.length;
        // "5 more" opens the tab that holds most of them, so the page shows them, not "Nothing here matches".
        if (more > 0) {
            const counts = new Map();
            rows.forEach((r) => r.paneTab && counts.set(r.paneTab, (counts.get(r.paneTab) ?? 0) + 1));
            const most = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
            const shownHere = rows.some((r) => !r.paneTab);
            here.push({
                kind: "Row",
                here: true,
                more,
                paneTab: shownHere ? "" : (most ?? ""),
                tab: rows.find((r) => r.paneTab === most)?.tab,
                label: `${more} more on this page`,
                note: "Shows them on the page",
            });
        }
        return [...here, ...inGroups(offScreen(elsewhere))];
    };
    const results = van.derive(() => resultsFor(menuQuery.val));
    // The list as the keys see it: a key pressed before the pause searches the menu for the words typed so far at once,
    // so a fast "stamps" + Enter picks a stamp, not what "sta" found.
    const resultsNow = () => {
        if (menuQuery.rawVal === query.rawVal) return results.rawVal;
        flushMenu();
        return resultsFor(query.rawVal);
    };
    // Another page starts fresh, on its own rows; the page left behind shows all of them again. A slot picked in the
    // results opens Account Options searched for it (`searchOnOpen`).
    let searchOnOpen = "";
    van.derive(() => {
        pageSearch.follow(openPage.val?.id ?? "");
        listOpen.val = false;
        query.val = searchOnOpen;
        searchOnOpen = "";
    });
    // The rows always follow the bar.
    van.derive(() => pageSearch.search(command.val ? "" : query.val));

    const close = () => {
        open.val = false;
        listOpen.val = false;
        highlight.val = 0;
    };
    const showList = () => {
        flushMenu();
        listOpen.val = true;
        highlight.val = 0;
    };
    const startCommand = (target) => {
        const text = `${target.command} `;
        command.val = target;
        armed.val = false;
        query.val = text;
        field.value = text;
        field.focus();
        field.setSelectionRange(text.length, text.length);
        open.val = true;
        highlight.val = 0;
    };
    const leaveCommand = () => {
        command.val = null;
        armed.val = false;
        query.val = "";
        field.value = "";
    };
    const runCommand = async () => {
        const text = query.val.trim().replace(/\s+/g, " ");
        if (!text) return;
        if (!armed.val && isDangerousCommand(text, store.data.cheats)) {
            armed.val = true;
            return;
        }
        leaveCommand();
        // A slower command that started earlier doesn't say its result over a later one's.
        const run = ++runs;
        const result = await store.executeCheat(text);
        if (run !== runs) return;
        ran.val = text;
        say(result.ok ? "done" : "failed", result.ok ? result.message : plainReason(result.message));
    };
    const go = (result, byKeyboard = false) => {
        if (result.kind === "Command") return startCommand(result.target);
        // A row of this page. The list closes onto the page, still searched; the row's tab opens and it flashes.
        // "12 more on this page" only closes the list: the page already shows just those rows.
        if (result.kind === "Row") {
            close();
            field.blur();
            const page = openPage.val;
            // Cheats and Settings aren't menu pages: their own tab button opens the pane.
            if (result.paneTab && page.world) store.openMenu({ world: page.world, page: page.id, tab: result.paneTab });
            else if (result.paneTab) result.tab?.click();
            if (!result.more) revealFound(() => result.row, byKeyboard);
            return;
        }
        // A setting of this page's Cheats panel opens there, in its cheat's row, not in the Cheats area.
        if (result.kind === "Setting" && result.here) {
            const { world, id } = openPage.val;
            const { cheat, setting } = result.target;
            store.openMenu({ world, page: id, cheat, setting, focus: byKeyboard });
            query.val = "";
            close();
            field.blur();
            return;
        }
        // A slot: Account Options searched for it (or, for "12 more", for the typed words).
        // From the keyboard, focus stays in the field, which now searches the page for it.
        if (result.kind === "Option") {
            close();
            if (!byKeyboard) field.blur();
            // A picked slot shows even when Hide AI guesses would hide it.
            pickedSlot.val = result.target.slot ?? null;
            if (openPage.val?.id === "account-options") {
                query.val = result.target.query;
            } else {
                searchOnOpen = result.target.query;
                store.openMenu({ view: "ACCOUNT_OPTIONS" });
            }
            return;
        }
        store.openMenu({ ...result.target, focus: byKeyboard });
        query.val = "";
        close();
        field.blur();
    };

    const field = input({
        type: "text",
        class: "menu-search-input",
        // The page's name stands beside the field on a desktop window, so there the field says only what it does.
        placeholder: () => {
            if (!pageSearch.hasRows.val) return "Search pages and cheats";
            return titleOnBar.val ? "Search" : `Search ${pageName()} and the menu`;
        },
        autocomplete: "off",
        spellcheck: "false",
        role: "combobox",
        "aria-label": () => (command.val ? "Command to run" : "Search the menu"),
        "aria-describedby": () => (command.val ? "menu-command-hint" : ""),
        "aria-autocomplete": "list",
        "aria-controls": "menu-search-results",
        "aria-expanded": () => String(open.val && query.val.trim() !== "" && (!rowsPage() || listOpen.val)),
        "aria-activedescendant": () => (open.val && results.val.length ? `menu-search-${highlight.val}` : ""),
        value: query,
        oninput: (e) => {
            query.val = e.target.value;
            armed.val = false;
            clear();
            if (command.val && !e.target.value.trim()) command.val = null;
            if (!e.target.value.trim()) listOpen.val = false;
            highlight.val = 0;
            open.val = true;
        },
        onfocus: () => {
            open.val = true;
            pageSearch.prime();
            // The list loads at start; if that failed, opening search tries again (a loaded list isn't reloaded).
            if (!store.data.cheats.length) store.loadCheats();
            loadOptionNames();
            // Still loading: they are read ahead when they land (below), not twice.
            if (!optionsLoading) primeSearch(entries.val);
        },
        onblur: close,
        onkeydown: (e) => {
            // An IME's Enter confirms the typed characters, not the search or the command.
            if (e.isComposing || e.keyCode === 229) return;
            // A held Enter repeats: each pick, arm and run needs its own press, so one held key can't arm a
            // dangerous command and run it.
            if (e.key === "Enter" && e.repeat) {
                e.preventDefault();
                return;
            }
            if (command.val) {
                if (e.key === "Enter") {
                    e.preventDefault();
                    runCommand();
                } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    leaveCommand();
                }
                return;
            }
            // A page with rows: Down opens the whole list, Esc folds it back to the line.
            if (rowsPage() && !listOpen.val && e.key === "ArrowDown" && query.val.trim()) {
                e.preventDefault();
                showList();
                return;
            }
            if (rowsPage() && listOpen.val && e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                listOpen.val = false;
                return;
            }
            // Only the keys that use the list search before the pause; typing stays on the 120 ms wait.
            const list = ["ArrowDown", "ArrowUp", "Enter"].includes(e.key) ? resultsNow() : NONE;
            const count = list.length;
            if (e.key === "ArrowDown" && count) {
                e.preventDefault();
                open.val = true;
                highlight.val = (highlight.val + 1) % count;
                shownOptions[highlight.val]?.scrollIntoView({ block: "nearest" });
            } else if (e.key === "ArrowUp" && count) {
                e.preventDefault();
                highlight.val = (highlight.val - 1 + count) % count;
                shownOptions[highlight.val]?.scrollIntoView({ block: "nearest" });
            } else if (e.key === "Enter" && count) {
                e.preventDefault();
                go(list[Math.min(highlight.val, count - 1)], true);
            } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                if (query.val) query.val = "";
                else field.blur();
                close();
            }
        },
    });

    const showWord = (result) =>
        !result.kind && result.matched && !result.label.toLowerCase().includes(result.matched.toLowerCase());

    const Result = (result, i) => {
        const [name, note] = resultLines(result, showWord(result));
        return (shownOptions[i] = button(
            {
                type: "button",
                id: `menu-search-${i}`,
                role: "option",
                tabindex: "-1",
                class: () => `menu-search-result ${i === highlight.val ? "is-hi" : ""}`,
                "aria-selected": () => String(i === highlight.val),
                // mousedown, not click: the result must win before the field's blur closes the list.
                onmousedown: (e) => {
                    e.preventDefault();
                    go(result);
                },
                onmouseenter: () => (highlight.val = i),
            },
            span({ class: "menu-search-result__label" }, name),
            note ? span({ class: "menu-search-result__where" }, note) : null
        ));
    };

    // The rows on show, so the arrow keys can keep the picked one in view when the list scrolls.
    let shownOptions = [];
    const Results = () => {
        const list = results.val;
        shownOptions = [];
        if (!list.length)
            return div({ class: "menu-search-none" }, `Nothing in the menu matches "${query.val.trim()}".`);
        const groups = [];
        list.forEach((result, i) => {
            const group = groupOf(result);
            if (groups[groups.length - 1]?.group !== group) groups.push({ group, rows: [] });
            groups[groups.length - 1].rows.push(Result(result, i));
        });
        return div(
            ...groups.map(({ group, rows }) =>
                div(
                    { class: "menu-search-group", role: "group", "aria-label": GROUP_NAMES[group] },
                    div({ class: "menu-search-group__head", "aria-hidden": "true" }, GROUP_NAMES[group]),
                    ...rows
                )
            )
        );
    };

    // The command box's line under the field: what the command does, then what Enter and Esc do.
    const CommandHint = () => {
        const text = query.val.trim().replace(/\s+/g, " ");
        return div(
            { id: "menu-command-hint", class: "menu-search-results menu-command-hint", "aria-live": "polite" },
            span({ class: "menu-search-result__label" }, command.val.message || command.val.command),
            armed.val
                ? span({ class: "menu-command-hint__warning" }, `Press Enter again to run ${text} · Esc cancels`)
                : span(
                      { class: "menu-search-result__where" },
                      [commandHint(text), "Enter runs", "Esc cancels"].filter(Boolean).join(" · ")
                  )
        );
    };

    return div(
        {
            class: () =>
                `control-bar menu-bar${command.val ? " is-command" : ""}${armed.val ? " is-armed" : ""}${
                    showMore() ? " has-more" : ""
                }`,
        },
        div(
            { class: "search-wrapper" },
            span({ class: "search-icon" }, Icons.Search()),
            field,
            () =>
                open.val && command.val
                    ? CommandHint()
                    : open.val && menuQuery.val.trim() && (!rowsPage() || listOpen.val)
                      ? div({ id: "menu-search-results", class: "menu-search-results", role: "listbox" }, Results())
                      : span(),
            // The slim line on a page with rows. Made once; only its number and whether it shows change, so typing
            // never rebuilds it.
            div(
                {
                    class: "menu-search-results menu-search-more",
                    role: "status",
                    hidden: () => !showMore(),
                },
                span(
                    { class: "menu-search-more__count" },
                    () => `${moreInMenu.val} more`,
                    span({ class: "menu-search-more__where" }, " in the menu")
                ),
                span({ class: "menu-search-more__dot", "aria-hidden": "true" }, "·"),
                button(
                    {
                        type: "button",
                        class: "menu-search-more__show",
                        tabindex: "-1",
                        // mousedown, like the results: the box keeps focus, so the list stays open under it.
                        onmousedown: (e) => {
                            e.preventDefault();
                            showList();
                        },
                    },
                    "Show"
                )
            ),
            // Always in the page, so screen readers hear the result; shown while the box is open and empty.
            div(
                {
                    class: () =>
                        `menu-search-results menu-command-hint menu-command-result ${said.val ? `is-${said.val.kind}` : ""}`,
                    hidden: () => !(open.val && !command.val && !query.val.trim() && said.val),
                },
                span({ class: "menu-search-result__label menu-search-result__label--command" }, ran),
                Said({ said, className: "said--command" })
            )
        ),
        kbd({ class: "menu-bar__kbd" }, () => (command.val ? "Enter" : "Ctrl K"))
    );
};
